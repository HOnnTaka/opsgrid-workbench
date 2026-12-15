import type { Workbook, Worksheet, Fill, Font, Borders, Row } from 'exceljs';

type ExcelJsModule = typeof import('exceljs');
let cachedExcelModule: ExcelJsModule | null = null;
async function getExcel(): Promise<ExcelJsModule> {
  if (!cachedExcelModule) {
    const mod = await import('exceljs');
    cachedExcelModule =
      'default' in mod &&
      typeof (mod as { default?: ExcelJsModule }).default === 'object' &&
      (mod as { default?: ExcelJsModule }).default !== null
        ? (mod as { default: ExcelJsModule }).default
        : mod;
  }
  return cachedExcelModule;
}
import type { CountryScope, Item } from './types';
import { getActiveLocale, tdStatic, tfStatic, translateCountryScope, tStatic, type AppLocale } from '@/i18n';
import { getRawColumnFullLabel } from './raw-data/raw-data-schema';
import { normalizeDecisionCountry, type DecisionCountryCode, type DecisionCountryName } from '@shared/daily-inventory-v2';
import { logger } from '@/platform-kit/logger';
import { DAILY_INVENTORY_COLUMNS, INVENTORY_SCOPE_FIELDS } from '@shared/daily-inventory-fields';
import {
  resolveV9CellDecision,
  wideGlobalKey,
  type V9DecisionScope,
} from '@shared/four-country-replenishment-wide-fields';
import {
  deriveInTransitStatus,
  getItemDisplayInTransitQty,
  getItemReceivedQty,
  getItemTmsInTransitQty,
  type Table4InTransitItem,
  type Table5APurchaseSummaryItem,
  type Table5BPurchaseDetailItem,
} from '@shared/daily-inventory-v3-assembler';
import {
  allocateSkuPurchasePoolFifo,
  formatPurchasePoolDeductionNote,
  parseOptionalFiniteNumber,
  type PurchasePoolDeductionTrace,
} from '@shared/purchase-pool-deduction';
import { fetchPipelineDetails, getPipelineSnapshotVersion } from './pipeline-details-service';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import {
  buildExcelImageFormula,
  canUseServerThumbnail,
  getClientBasePath,
  SERVER_THUMBNAIL_ENDPOINT,
  SERVER_THUMBNAIL_HOSTS,
} from './inventory-image-source';
export { getClientBasePath };
import {
  getImageFromDb,
  putImageToDb,
  getBatchImagesFromDb,
  isValidImageBase64,
} from './inventory-image-cache-db';
import {
  fetchPersistedTargets,
  getSavedTargets,
  buildTargetMatrix,
  DEFAULT_TARGET_MONTHS,
} from './target-monthly-service';
import type { TargetSeedItem } from './target-monthly-service';
import {
  fetchStylePositionsFromBackend,
  getSavedStylePositions,
  buildSpuPositionGroups,
  type ColorPositionRow,
  type StyleColorPositionItem,
} from './style-position-service';
import { loadAllocationMaintenanceData } from './allocation-maintenance-data';
import { buildMaintenanceAllocationOverrides } from './maintenance-allocation-read';
import {
  ALLOCATION_COUNTRIES,
  buildSpuAllocationGroups,
} from './allocation-config-service';
import {
  calculateSpuColorMetrics,
  type SpuColorMetricItem,
} from '@shared/daily-inventory-semantics';
export function parseCategory(rawCat: string): { gender: string; leaf: string } {
  const normalized = (rawCat || '').trim();
  if (!normalized || normalized === '未分类') {
    return { gender: '其他', leaf: '未分类' };
  }
  const parts = normalized.split('/').map((p) => p.trim()).filter(Boolean);
  let gender = '其他';
  const first = parts[0] || '';
  if (first.includes('女') || first.startsWith('女')) {
    gender = '女鞋';
  } else if (first.includes('男') || first.startsWith('男')) {
    gender = '男鞋';
  } else if (first.includes('童') || first.startsWith('童')) {
    gender = '童鞋';
  } else {
    gender = '其他';
  }
  const leaf = parts.length > 0 ? parts[parts.length - 1] : '未分类';
  return { gender, leaf };
}

export type ResolutionTier = 'original' | 'formula' | 'none' | 'thumb';

export type ExportTableKey =
  | 'spuAnalysis'
  | 'wideTable'
  | 'inTransit'
  | 'purchase'
  | 'targetMonthly'
  | 'styleColorPosition'
  | 'reorderAllocation';

export interface ExportProgressInfo {
  stage: string;
  current: number;
  total: number;
  currentTable?: string;
}

export interface ExportOptions {
  snapshotVersion?: string;
  tables: ExportTableKey[];
  resolution: ResolutionTier;
  countryScope: CountryScope;
  scopeLabel: string;
  items: Item[];
  allSheetItems?: Item[];
  dateStr?: string;
  imagePool?: ImageCompressionPool;
  onProgress?: (info: ExportProgressInfo) => void;
}

export const TABLE_CONFIGS: Record<
  ExportTableKey,
  { name: string; desc: string }
> = {
  spuAnalysis: {
    get name() { return tStatic('款色码分析汇总表', 'Style-Color-Size Summary'); },
    get desc() { return tStatic('款/色/码明细、主图与色图、库存分布及建议', 'SPU/Color/Size breakdown, images, stock levels, and reorder guidance'); },
  },
  wideTable: {
    get name() { return tStatic('原始数据', 'Raw Data'); },
    get desc() { return tStatic('单品全字段底表及多国指标', 'Full SKU-level wide table and site metrics'); },
  },
  inTransit: {
    get name() { return tStatic('海外在途明细表', 'Overseas In-Transit'); },
    get desc() { return tStatic('在途流水与物流轨迹状态', 'In-transit shipments and logistics tracking status'); },
  },
  purchase: {
    get name() { return tStatic('采购生产明细表', 'PO & Production Details'); },
    get desc() { return tStatic('采购订单流水与工厂交期进度', 'Purchase orders, production progress, and factory lead times'); },
  },
  targetMonthly: {
    get name() { return tStatic('月度目标维护表', 'Monthly Sales Targets'); },
    get desc() { return tStatic('款号多国月度销售目标、近30天动销及客价', 'Monthly targets by style & site, 30d sales, and unit prices'); },
  },
  styleColorPosition: {
    get name() { return tStatic('款式定位维护表', 'Site Positioning Matrix'); },
    get desc() { return tStatic('各站点款式与款色定位矩阵、产品状态及淘汰标记', 'Site positioning matrix, product status, and weed-out flags'); },
  },
  reorderAllocation: {
    get name() { return tStatic('分货比例维护表', 'Allocation Ratios'); },
    get desc() { return tStatic('款色分货确认比例、7d/30d/90d参考比例及尺码模板', 'Confirmed color ratios, 7d/30d/90d sales shares, and size curves'); },
  },
};

export const EXPORT_RESOLUTION_OPTIONS: ResolutionTier[] = [
  'original',
  'formula',
  'none',
];

export const RESOLUTION_CONFIGS: Record<
  ResolutionTier,
  {
    maxDimension: number;
    quality: number;
    label: string;
    tag: string;
    speedTag: string;
    estTimeHint: string;
  }
> = {
  original: {
    maxDimension: 0,
    quality: 0.92,
    get label() { return tStatic('原图 (高清内嵌)', 'Original (HD Embedded)'); },
    get tag() { return tStatic('原图内嵌；首次导出需网络下载并缓存较慢，后续秒级完成', 'Embeds full images; slower on first download, instant once cached'); },
    get speedTag() { return tStatic('高清内嵌', 'HD Embed'); },
    get estTimeHint() { return tStatic('首次需缓存', 'Caches first run'); },
  },
  formula: {
    maxDimension: 0,
    quality: 0,
    get label() { return tStatic('链接图', 'Image Formula'); },
    get tag() { return tStatic('使用 Excel 原生 =IMAGE() 公式，秒级直出且文件轻巧', 'Uses native Excel =IMAGE() formula for lightweight instant export'); },
    get speedTag() { return tStatic('秒级直出', 'Instant'); },
    get estTimeHint() { return tStatic('约 1~2 秒', '~1–2s'); },
  },
  none: {
    maxDimension: 0,
    quality: 0,
    get label() { return tStatic('无图 (极速)', 'No Images (Fastest)'); },
    get tag() { return tStatic('不含图片，秒级极速导出，文件体积极小，适合纯数据分析', 'Data-only export with minimal file size for rapid analysis'); },
    get speedTag() { return tStatic('极速秒下', 'Ultra Fast'); },
    get estTimeHint() { return tStatic('约 1 秒', '~1s'); },
  },
  thumb: {
    maxDimension: 160,
    quality: 0.72,
    get label() { return tStatic('快速', 'Fast'); },
    get tag() { return tStatic('160P 缩略图', '160px Thumbnail'); },
    get speedTag() { return tStatic('快速', 'Fast'); },
    get estTimeHint() { return tStatic('约 5 秒', '~5s'); },
  },
};

interface CompressedImageResult {
  base64: string;
  width: number;
  height: number;
}

/**
 * 已知在浏览器 HTTPS 环境下会 302 重定向到 HTTP 协议明文地址的域名。
 * 这类域名在浏览器端会被内核以 Mixed Content (混合内容) 策略强制拦截，
 * 直接跳过直连秒入服务端代理通道，避免白白消耗 8~16 秒的无效直连超时等待。
 */
const MIXED_CONTENT_REDIRECT_HOSTS = new Set([
  'cdn.opsgrid.invalid',
  'assets.opsgrid.invalid',
  'img.opsgrid.invalid',
  'example.invalid',
]);
const SERVER_THUMBNAIL_TIMEOUT_MS = 35000;
/** 连续失败达到该次数即判定代理不可用，本轮导出不再重复等待。 */
const SERVER_THUMBNAIL_FAILURE_LIMIT = 25;

function buildServerThumbnailUrl(
  url: string,
  config: { maxDimension: number; quality: number },
): string | null {
  if (typeof window === 'undefined') return null;
  if (!canUseServerThumbnail(url)) return null;
  const params = new URLSearchParams({
    src: url,
    w: String(config.maxDimension),
    q: String(Math.round(config.quality * 100)),
  });
  const basePath = getClientBasePath();
  return basePath + SERVER_THUMBNAIL_ENDPOINT + '?' + params.toString();
}
/**
 * 检测 Base64 图片是否为 WebP 格式 (以 RIFF...WEBP 头部标识开头)
 */
/**
 * 极速从 Base64 图片二进制中解析原始宽高 (支持 PNG, JPEG, GIF, WebP)
 * 同步微秒级纯算，零 DOM 依赖，确保在 Excel 中按原比例等比渲染防变形
 */
export function getImageDimensions(base64: string): { width: number; height: number } {
  if (!base64 || typeof base64 !== 'string') return { width: 0, height: 0 };
  const clean = base64.includes(',') ? base64.slice(base64.indexOf(',') + 1) : base64;
  const prefixLength = Math.min(clean.length, 32768);
  let binaryStr = '';
  try {
    if (typeof atob === 'function') {
      const safeLen = prefixLength - (prefixLength % 4);
      binaryStr = atob(clean.slice(0, safeLen));
    } else if (typeof Buffer !== 'undefined') {
      binaryStr = Buffer.from(clean.slice(0, prefixLength), 'base64').toString('binary');
    }
  } catch {
    return { width: 0, height: 0 };
  }
  if (!binaryStr || binaryStr.length < 16) return { width: 0, height: 0 };

  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }

  // 1. PNG: 89 50 4E 47 0D 0A 1A 0A
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    if (bytes.length >= 24) {
      const width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
      const height = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
      return { width, height };
    }
  }

  // 2. GIF: GIF87a 或 GIF89a
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    if (bytes.length >= 10) {
      const width = bytes[6] | (bytes[7] << 8);
      const height = bytes[8] | (bytes[9] << 8);
      return { width, height };
    }
  }

  // 3. WebP: RIFF ... WEBP
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    if (bytes.length >= 30) {
      if (bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38 && bytes[15] === 0x20) {
        const width = ((bytes[27] & 0x3f) << 8) | bytes[26];
        const height = ((bytes[29] & 0x3f) << 8) | bytes[28];
        return { width, height };
      }
      if (bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38 && bytes[15] === 0x4c) {
        const b1 = bytes[21], b2 = bytes[22], b3 = bytes[23], b4 = bytes[24];
        const width = 1 + (((b2 & 0x3f) << 8) | b1);
        const height = 1 + (((b4 & 0xf) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6));
        return { width, height };
      }
      if (bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38 && bytes[15] === 0x58) {
        const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
        const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
        return { width, height };
      }
    }
  }

  // 4. JPEG: FF D8 ... SOF0/SOF2
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset < bytes.length - 8) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = bytes[offset + 1];
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
        const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
        return { width, height };
      }
      if (marker === 0xd8 || marker === 0xd9) {
        offset += 2;
      } else {
        const len = (bytes[offset + 2] << 8) | bytes[offset + 3];
        offset += 2 + len;
      }
    }
  }

  return { width: 0, height: 0 };
}

export function isWebpImage(base64: string): boolean {
  if (!base64 || typeof base64 !== 'string') return false;
  const clean = base64.includes(',') ? base64.slice(base64.indexOf(',') + 1) : base64;
  return clean.startsWith('UklGR');
}

/**
 * 极简转换 WebP 为 JPEG Base64 格式，确保 ExcelJS 与 Office 客户端渲染稳定性
 * 仅对检测为 WebP 的少数图片介入，JPEG/PNG 100% 保持纯二进制零开销
 */
export async function convertWebpToJpeg(base64: string): Promise<string> {
  if (typeof document === 'undefined') return base64;
  try {
    return await new Promise<string>((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || img.width || 120;
          canvas.height = img.naturalHeight || img.height || 120;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(base64);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
          const comma = dataUrl.indexOf(',');
          resolve(comma !== -1 ? dataUrl.slice(comma + 1) : base64);
        } catch {
          resolve(base64);
        }
      };
      img.onerror = () => resolve(base64);
      img.src = base64.startsWith('data:') ? base64 : `data:image/webp;base64,${base64}`;
    });
  } catch {
    return base64;
  }
}

export function detectImageExtension(base64: string): 'jpeg' | 'png' | 'gif' {
  if (!base64) return 'jpeg';
  if (base64.startsWith('iVBORw0KGgo') || base64.startsWith('iVBORw')) {
    return 'png';
  }
  if (base64.startsWith('R0lGOD')) {
    return 'gif';
  }
  return 'jpeg';
}

export async function blobToBase64(blob: Blob | null): Promise<string> {
  if (!blob) return '';
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = dataUrl.indexOf(',');
        resolve(commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : dataUrl);
      };
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  }
  if (typeof blob.arrayBuffer === 'function') {
    try {
      const ab = await blob.arrayBuffer();
      if (typeof Buffer !== 'undefined') {
        return Buffer.from(ab).toString('base64');
      }
      const bytes = new Uint8Array(ab);
      let binary = '';
      const chunkSize = 8192;
      for (let i = 0; i < bytes.byteLength; i += chunkSize) {
        const chunk = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode(...chunk);
      }
      return typeof btoa !== 'undefined' ? btoa(binary) : '';
    } catch {
      // ignore
    }
  }
  return '';
}

/**
 * 高清图片压缩与内存缓存池
 */
export class ImageCompressionPool {
  private cache = new Map<string, Promise<CompressedImageResult | null>>();
  private failedUrls = new Set<string>();
  private aborted = false;
  /** 服务端缩略图代理连续失败后置位。 */
  private serverThumbnailDisabled = false;
  private serverThumbnailFailures = 0;

  abortRemaining() {
    this.aborted = true;
  }

  isAborted(): boolean {
    return this.aborted;
  }

  recommendedConcurrency(_tier: ResolutionTier): number {
    return 6;
  }

  async getImage(
    url: string,
    tier: ResolutionTier = 'original',
  ): Promise<CompressedImageResult | null> {
    if (tier === 'none' || tier === 'formula' || this.aborted) return null;

    const cleanUrl = String(url || '').trim();
    if (!cleanUrl || !cleanUrl.startsWith('http')) return null;
    if (this.failedUrls.has(cleanUrl)) return null;

    const cacheKey = tier + ':' + cleanUrl;
    if (this.cache.has(cacheKey)) {
      return this.cache.get(cacheKey)!;
    }

    // 1. 优先从 IndexedDB 本地持久化缓存中查询 (免网络请求，毫秒级读取)
    try {
      const local = await getImageFromDb(cleanUrl);
      if (local && isValidImageBase64(local.base64)) {
        const res: CompressedImageResult = {
          base64: local.base64,
          width: local.width || 0,
          height: local.height || 0,
        };
        if (!res.width || !res.height) {
          const dims = getImageDimensions(res.base64);
          res.width = dims.width;
          res.height = dims.height;
        }
        this.cache.set(cacheKey, Promise.resolve(res));
        return res;
      }
    } catch {
      // 降级继续走网络
    }

    // 2. 原图二进制拉取管线 (优先原生直连 -> 失败降级同源代理 -> 异步入库)
    const promise = this.fetchImageBinary(cleanUrl, tier).then((res) => {
      if (!res) {
        this.failedUrls.add(cleanUrl);
      } else if (res.base64) {
        // c. 拉取成功后异步写入 putImageToDb 沉淀至本地缓存
        if (!res.width || !res.height) {
          const dims = getImageDimensions(res.base64);
          res.width = dims.width;
          res.height = dims.height;
        }
        putImageToDb(cleanUrl, res.base64, res.width, res.height).catch(() => { });
      }
      return res;
    });

    this.cache.set(cacheKey, promise);
    return promise;
  }

  /**
   * 原图二进制拉取管线：
   * 1. 优先通道：浏览器端原生直连 (毫秒级直取原图，纯二进制无 Canvas 消耗)
   *    支持 CORS 的 CDN 资源可直连拉取；受限或示例域名平滑切换后端/本地代理通道，并沉淀至 IndexedDB 缓存。
   * 2. 降级通道：若直连受限或协议阻断，平滑降级走服务端微前端代理 (自动解决老网关 302 Mixed Content 与未开放 CORS 的域名)；
   * 3. 纯 I/O 透传，获得 Base64 后异步沉淀至极简 IndexedDB 缓存。
   */
  private async fetchImageBinary(url: string, tier: ResolutionTier): Promise<CompressedImageResult | null> {
    if (this.aborted || tier === 'none') return null;
    const config = RESOLUTION_CONFIGS[tier] || RESOLUTION_CONFIGS['original'];

    const hostMatch = url.match(/^https?:\/\/([^/?#]+)/i);
    const host = hostMatch ? hostMatch[1].toLowerCase() : '';
    const skipDirectFetch =
      host.endsWith('.invalid') ||
      (typeof window !== 'undefined' &&
        window.location?.protocol === 'https:' &&
        MIXED_CONTENT_REDIRECT_HOSTS.has(host));

    // 1. 优先通道：浏览器端原生直连 (毫秒级直取原图，纯二进制无 Canvas 消耗)
    // 若已知为代理/示例域名或混合内容重定向域名，则跳过直连直接走代理通道
    if (typeof fetch === 'function' && !skipDirectFetch) {
      for (let attempt = 0; attempt < 2; attempt++) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          if (attempt > 0) {
            await new Promise((r) => setTimeout(r, 200));
          }
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          timer = setTimeout(() => {
            controller?.abort();
          }, 8000);

          const response = await fetch(url, {
            mode: 'cors',
            signal: controller?.signal ?? null,
          });

          if (response.ok) {
            const blob = await response.blob();
            const base64 = await blobToBase64(blob);
            if (isValidImageBase64(base64)) {
              return { base64, width: 0, height: 0 };
            }
          }
        } catch {
          // 当前直连尝试失败，循环重试或降级走下方服务端代理通道
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
    }

    // 2. 降级通道：走服务端微前端代理 (自动解决老网关 302 Mixed Content 与未开放 CORS 的域名)
    const isServerHost = SERVER_THUMBNAIL_HOSTS.has(host);

    if ((isServerHost || !this.serverThumbnailDisabled) && !this.serverThumbnailDisabled) {
      const serverResult = await this.fetchServerThumbnail(url, config);
      if (serverResult.status === 'ok' && serverResult.data) {
        return serverResult.data;
      }
      if (serverResult.status === 'not_found') {
        return null;
      }
    }

    return null;
  }

  private async fetchServerThumbnail(
    url: string,
    config: { maxDimension: number; quality: number },
  ): Promise<{ status: 'ok' | 'not_found' | 'error'; data?: CompressedImageResult }> {
    if (this.serverThumbnailDisabled || this.aborted) {
      return { status: 'error' };
    }

    // 优先通道：走微前端官方 axiosForBackend，自动携带微前端网关鉴权与上下文头
    // 采用紧凑的 12s 超时；针对偶发网络瞬断只重试 1 次 (带 300ms 退避)
    // 遇到 ECONNABORTED/timeout 则立刻释放连接槽位，避免排队雪崩连环超时
    if (typeof axiosForBackend !== 'undefined' && typeof axiosForBackend.get === 'function') {
      let isTimeout = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (attempt > 0) {
            await new Promise((r) => setTimeout(r, 300));
          }
          const res = await axiosForBackend.get<Blob>(SERVER_THUMBNAIL_ENDPOINT, {
            params: {
              src: url,
              w: String(config.maxDimension),
              q: String(Math.round(config.quality * 100)),
            },
            responseType: 'blob',
            timeout: SERVER_THUMBNAIL_TIMEOUT_MS,
          });
          if (res && res.data) {
            const base64 = await blobToBase64(res.data);
            if (isValidImageBase64(base64)) {
              return { status: 'ok', data: { base64, width: 0, height: 0 } };
            }
          }
        } catch (err: any) {
          const status = err?.response?.status;
          if (status === 404) {
            return { status: 'not_found' };
          }
          if (status === 405 || status === 501) {
            this.noteServerThumbnailFailure(status);
            return { status: 'error' };
          }
          if (err?.code === 'ECONNABORTED' || String(err?.message || '').includes('timeout')) {
            isTimeout = true;
            break;
          }
          if (attempt < 1 && !err?.response) {
            continue;
          }
          break;
        }
      }
      if (isTimeout) {
        return { status: 'error' };
      }
    }

    if (typeof fetch !== 'function') return { status: 'error' };
    const endpoint = buildServerThumbnailUrl(url, config);
    if (!endpoint) return { status: 'error' };

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      timer = setTimeout(() => {
        controller?.abort();
      }, 8000);

      const response = await fetch(endpoint, {
        signal: controller?.signal ?? null,
        credentials: 'include',
      });
      if (!response.ok) {
        this.noteServerThumbnailFailure(response.status);
        return { status: response.status === 404 ? 'not_found' : 'error' };
      }

      const base64 = await blobToBase64(await response.blob());
      if (!isValidImageBase64(base64)) {
        this.noteServerThumbnailFailure(0);
        return { status: 'error' };
      }

      this.serverThumbnailFailures = 0;
      return { status: 'ok', data: { base64, width: 0, height: 0 } };
    } catch {
      this.noteServerThumbnailFailure(0);
      return { status: 'error' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private noteServerThumbnailFailure(status: number) {
    if (status === 404) {
      return;
    }
    // 仅当服务端明确返回 405/501 (接口未实现或显式禁用) 时才判定代理彻底不可用
    // 严禁因偶发网络抖动或网关超时将后续成百上千张商品图一刀切熔断
    if (status === 405 || status === 501) {
      if (this.serverThumbnailDisabled) return;
      this.serverThumbnailDisabled = true;
      logger.warn('服务端代理接口不支持，已回退为本地直连处理');
    }
  }

  setCache(key: string, result: CompressedImageResult | null) {
    this.cache.set(key, Promise.resolve(result));
  }

  clear() {
    this.cache.clear();
    this.failedUrls.clear();
    this.aborted = false;
    this.serverThumbnailDisabled = false;
    this.serverThumbnailFailures = 0;
  }
}

class WorkbookMediaManager {
  private urlToImageId = new Map<string, number>();
  private urlToDimensions = new Map<string, { width: number; height: number }>();

  constructor(
    private workbook: Workbook,
    private imagePool: ImageCompressionPool,
    private tier: ResolutionTier,
  ) { }

  async embedImage(
    url: string,
    worksheet: Worksheet,
    colIndex: number,
    rowIndex: number,
    boxWidth = 62,
    boxHeight = 62,
  ): Promise<boolean> {
    if (this.tier === 'none') return false;
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl || !cleanUrl.startsWith('http')) return false;

    if (this.tier === 'formula') {
      const formula = buildExcelImageFormula(cleanUrl);
      if (!formula) return false;
      const cell = worksheet.getCell(rowIndex, colIndex);
      cell.value = { formula };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      return true;
    }

    let imageId = this.urlToImageId.get(cleanUrl);
    if (imageId === undefined) {
      const compressed = await this.imagePool.getImage(cleanUrl, this.tier);
      if (!compressed || !compressed.base64) return false;

      let cleanBase64 = compressed.base64;
      const commaIdx = cleanBase64.indexOf(',');
      if (commaIdx !== -1) {
        cleanBase64 = cleanBase64.slice(commaIdx + 1);
      }
      if (!isValidImageBase64(cleanBase64)) return false;

      // 防御 WebP 格式直接伪装为 JPEG 导致 Excel 客户端打不开或报错
      if (isWebpImage(cleanBase64)) {
        cleanBase64 = await convertWebpToJpeg(cleanBase64);
      }

      let dims = { width: compressed.width || 0, height: compressed.height || 0 };
      if (!dims.width || !dims.height) {
        dims = getImageDimensions(cleanBase64);
      }
      this.urlToDimensions.set(cleanUrl, dims);

      const extension = detectImageExtension(cleanBase64);
      try {
        imageId = this.workbook.addImage({
          base64: cleanBase64,
          extension,
        });
        this.urlToImageId.set(cleanUrl, imageId);
      } catch {
        return false;
      }
    }

    const dims = this.urlToDimensions.get(cleanUrl);
    let renderWidth = boxWidth;
    let renderHeight = boxHeight;
    let colOffset = 0.08;
    let rowOffset = 0.08;

    // 维持原始宽高比（等比缩放并在单元格内水平垂直居中对齐，彻底告别正方形强制压扁/拉伸）
    if (dims && dims.width > 0 && dims.height > 0) {
      const aspect = dims.width / dims.height;
      if (aspect > boxWidth / boxHeight) {
        // 宽图：宽度铺满容器边界，高度等比收缩
        renderWidth = boxWidth;
        renderHeight = Math.max(1, Math.round(boxWidth / aspect));
      } else {
        // 高图（如 3:4 服装模特主图）：高度铺满容器边界，宽度等比收缩
        renderHeight = boxHeight;
        renderWidth = Math.max(1, Math.round(boxHeight * aspect));
      }
      // 在单元格容器内水平垂直居中（Excel 15字符宽约 112px，70磅行高约 93px）
      colOffset = 0.08 + Math.max(0, (boxWidth - renderWidth) / 2) / 112;
      rowOffset = 0.08 + Math.max(0, (boxHeight - renderHeight) / 2) / 93;
    }

    try {
      worksheet.addImage(imageId, {
        tl: { col: colIndex - 1 + colOffset, row: rowIndex - 1 + rowOffset },
        ext: { width: renderWidth, height: renderHeight },
        editAs: 'oneCell',
      });
      return true;
    } catch {
      return false;
    }
  }
}

const HEADER_FILL: Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FF1F497D' },
};

function getHeaderFont(locale: AppLocale = getActiveLocale()): Partial<Font> {
  return {
    name: locale === 'en' ? 'Calibri' : '微软雅黑',
    size: 10,
    bold: true,
    color: { argb: 'FFFFFFFF' },
  };
}

function getDataFont(locale: AppLocale = getActiveLocale()): Partial<Font> {
  return {
    name: locale === 'en' ? 'Calibri' : '微软雅黑',
    size: locale === 'en' ? 10 : 9.5,
  };
}

function resolveScopeDisplay(
  countryScope: CountryScope | undefined,
  rawScopeLabel: string | undefined,
  locale: AppLocale = getActiveLocale(),
): string {
  if (rawScopeLabel) {
    return translateCountryScope(rawScopeLabel, locale);
  }
  return translateCountryScope(countryScope || 'summary', locale);
}

function translateCellString(raw: string, locale: AppLocale): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '—' || trimmed === '-' || trimmed === '/') return trimmed;
  if (locale !== 'en') return trimmed;
  if (trimmed.includes('、')) {
    return trimmed
      .split('、')
      .map((part) => tdStatic(part.trim(), locale))
      .filter(Boolean)
      .join(', ');
  }
  return tdStatic(trimmed, locale);
}

const BORDER_THIN: Partial<Borders> = {
  top: { style: 'thin', color: { argb: 'FFD9D9D9' } },
  left: { style: 'thin', color: { argb: 'FFD9D9D9' } },
  bottom: { style: 'thin', color: { argb: 'FFD9D9D9' } },
  right: { style: 'thin', color: { argb: 'FFD9D9D9' } },
};

function styleHeaderRow(row: Row, colCount: number, locale: AppLocale = getActiveLocale()) {
  const headerFont = getHeaderFont(locale);
  row.height = 28;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.fill = HEADER_FILL;
    cell.font = headerFont;
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center',
      wrapText: true,
    };
    cell.border = BORDER_THIN;
  }
}

function textVal(item: Item, key: string): string {
  const v = item.cells ? item.cells[key] : Reflect.get(item as object, key);
  if (v !== undefined && v !== null && v !== '') return String(v).trim();
  const direct = Reflect.get(item as object, key);
  return direct !== undefined && direct !== null ? String(direct).trim() : '';
}
function numVal(item: Item, key: string): number {
  const v = item.cells[key];
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}




async function runConcurrent<T>(
  items: T[],
  concurrency: number,
  task: (item: T) => Promise<void>,
  shouldStop?: () => boolean,
): Promise<void> {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length > 0) {
      if (shouldStop?.()) break;
      const item = queue.shift();
      if (item !== undefined) {
        await task(item);
      }
    }
  });
  await Promise.all(workers);
}

async function triggerDownload(
  workbook: Workbook,
  filename: string,
  onProgress?: (info: ExportProgressInfo) => void,
  tableName?: string,
  locale: AppLocale = getActiveLocale(),
): Promise<void> {
  const displayTable = tableName || tStatic('报表', 'Workbook', locale);
  onProgress?.({
    stage: tfStatic('正在封装并打包【{table}】Excel 文件...', 'Packaging [{table}] Excel file...', { table: displayTable }, locale),
    current: 95,
    total: 100,
  });
  await new Promise((resolve) => setTimeout(resolve, 15));
  const buffer = await workbook.xlsx.writeBuffer();
  onProgress?.({
    stage: tfStatic('【{table}】封装完成，准备触发下载...', '[{table}] packaged, starting download...', { table: displayTable }, locale),
    current: 100,
    total: 100,
  });
  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
}

function resolveItemImageUrl(item: Item): string {
  const candidates = [
    'image',
    'colorImage',
    'skuImage',
    'imageUrl',
    'spuImage',
    'img',
  ];
  for (const key of candidates) {
    const raw = item.cells ? item.cells[key] : Reflect.get(item as object, key);
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
    if (raw && typeof raw === 'object' && 'url' in raw) {
      const rawUrl = (raw as { url?: unknown }).url;
      if (typeof rawUrl === 'string' && rawUrl.trim()) {
        return rawUrl.trim();
      }
    }
  }
  return '';
}

function buildItemImageLookup(items: Item[]): {
  spuImageMap: Map<string, string>;
  spuColorImageMap: Map<string, string>;
} {
  const spuImageMap = new Map<string, string>();
  const spuColorImageMap = new Map<string, string>();

  for (const item of items) {
    const img = resolveItemImageUrl(item);
    if (!img) continue;
    const spu = (textVal(item, 'appSpu') || textVal(item, 'spuCode') || textVal(item, 'spu')).toUpperCase();
    const color = textVal(item, 'color').toUpperCase();
    if (spu && !spuImageMap.has(spu)) {
      spuImageMap.set(spu, img);
    }
    if (spu && color) {
      const spuColorKey = `${spu}|${color}`;
      if (!spuColorImageMap.has(spuColorKey)) {
        spuColorImageMap.set(spuColorKey, img);
      }
    }
  }

  return { spuImageMap, spuColorImageMap };
}

async function prefetchImageUrls(
  urls: Iterable<string>,
  options: {
    resolution: ResolutionTier;
    imagePool: ImageCompressionPool;
    tableName: string;
    stageLabel: string;
    onProgress?: (info: ExportProgressInfo) => void;
  },
): Promise<void> {
  const { resolution, imagePool, tableName, stageLabel, onProgress } = options;
  if (resolution === 'none' || resolution === 'formula' || imagePool.isAborted()) {
    return;
  }

  const imageUrls = new Set<string>();
  for (const raw of urls) {
    const clean = String(raw || '').trim();
    if (clean && clean.startsWith('http')) {
      imageUrls.add(clean);
    }
  }

  const urlList = Array.from(imageUrls);
  if (urlList.length === 0) return;

  let loadedCount = 0;
  const locale = getActiveLocale();
  await runConcurrent(
    urlList,
    imagePool.recommendedConcurrency(resolution),
    async (url) => {
      await imagePool.getImage(url, resolution);
      loadedCount++;
      onProgress?.({
        stage: tfStatic(
          '正在生成【{table}】：处理商品图片 ({loaded}/{total})',
          'Generating [{table}]: processing product images ({loaded}/{total})',
          { table: stageLabel, loaded: loadedCount, total: urlList.length },
          locale,
        ),
        current: loadedCount,
        total: urlList.length,
        currentTable: tableName,
      });
    },
    () => imagePool.isAborted(),
  );
}

function buildSkuMetaMap(items: Item[]) {
  const { spuImageMap, spuColorImageMap } = buildItemImageLookup(items);
  const metaMap = new Map<
    string,
    {
      spu: string;
      color: string;
      size: string;
      category: string;
      image: string;
      spuImage: string;
      productStatus: string;
    }
  >();

  for (const item of items) {
    const sku = (textVal(item, 'skuCode') || item.id).toUpperCase();
    if (!sku) continue;
    const spu = textVal(item, 'appSpu') || textVal(item, 'spuCode') || textVal(item, 'spu');
    const color = textVal(item, 'color');
    const directImg = resolveItemImageUrl(item);
    const spuUpper = spu.toUpperCase();
    const colorUpper = color.toUpperCase();
    const colorFallbackImg =
      spuUpper && colorUpper ? spuColorImageMap.get(`${spuUpper}|${colorUpper}`) || '' : '';
    const spuFallbackImg = spuUpper ? spuImageMap.get(spuUpper) || '' : '';
    metaMap.set(sku, {
      spu,
      color,
      size: textVal(item, 'size'),
      category: textVal(item, 'category'),
      image: directImg || colorFallbackImg,
      spuImage: spuFallbackImg,
      productStatus: textVal(item, 'productStatus'),
    });
  }

  return metaMap;
}

/**
 * 1. 导出款色码分析汇总表
 */
export async function exportSpuAnalysisExcel(
  items: Item[],
  options: {
    countryScope: CountryScope;
    scopeLabel: string;
    resolution: ResolutionTier;
    imagePool: ImageCompressionPool;
    dateStr: string;
    onProgress?: (info: ExportProgressInfo) => void;
  },
): Promise<void> {
  const { countryScope, scopeLabel, resolution, imagePool, dateStr, onProgress } =
    options;
  const locale = getActiveLocale();
  const localizedScope = resolveScopeDisplay(countryScope, scopeLabel, locale);
  const scopeConfig =
    INVENTORY_SCOPE_FIELDS[countryScope] || INVENTORY_SCOPE_FIELDS.summary;

  await prefetchImageUrls(items.map((item) => resolveItemImageUrl(item)), {
    resolution,
    imagePool,
    tableName: TABLE_CONFIGS.spuAnalysis.name,
    stageLabel: tStatic('款色码分析汇总', 'Style-Color-Size Summary', locale),
    onProgress,
  });

  const Excel = await getExcel();
  const wb = new Excel.Workbook();
  wb.creator = tStatic('AetherStep OpsGrid 每日库存智能决策系统', 'AetherStep OpsGrid Inventory Intelligence Workbench', locale);
  wb.created = new Date();
  const sheetTitle = (locale === 'en' ? `Style Analysis - ${localizedScope}` : `款色码分析-${localizedScope}`).slice(0, 31);
  const ws = wb.addWorksheet(sheetTitle);
  const mediaMgr = new WorkbookMediaManager(wb, imagePool, resolution);
  const dataFont = getDataFont(locale);

  const columnsDef = [
    { header: tStatic('款号', 'Style (SPU)', locale), key: 'spu', width: 14 },
    { header: tStatic('商品图', 'Image', locale), key: 'image', width: 15 },
    { header: tStatic('品类', 'Category', locale), key: 'category', width: 16 },
    { header: tStatic('性别', 'Gender', locale), key: 'gender', width: 10 },
    { header: tStatic('颜色', 'Color', locale), key: 'color', width: 14 },
    { header: tStatic('尺码', 'Size', locale), key: 'size', width: 10 },
    { header: tStatic('SKU编码', 'SKU Code', locale), key: 'sku', width: 18 },
    { header: tStatic('定位', 'Positioning', locale), key: 'position', width: 10 },
    { header: locale === 'en' ? `${localizedScope} Available Stock` : `${localizedScope}可用库存`, key: 'available', width: 15 },
    { header: locale === 'en' ? `${localizedScope} In-Transit` : `${localizedScope}海外在途`, key: 'transit', width: 14 },
    { header: locale === 'en' ? `${localizedScope} In Production` : `${localizedScope}采购生产`, key: 'production', width: 15 },
    { header: locale === 'en' ? `${localizedScope} Total Stock` : `${localizedScope}总库存`, key: 'totalInventory', width: 14 },
    { header: locale === 'en' ? `${localizedScope} Available S/S Ratio` : `${localizedScope}可用库销比`, key: 'availableRatio', width: 16 },
    { header: locale === 'en' ? `${localizedScope} 90d Sales` : `${localizedScope}90天销`, key: 'sales90d', width: 13 },
    { header: locale === 'en' ? `${localizedScope} 30d Sales` : `${localizedScope}30天销`, key: 'sales30d', width: 13 },
    { header: locale === 'en' ? `${localizedScope} 7d Sales` : `${localizedScope}7天销`, key: 'sales7d', width: 12 },
    { header: locale === 'en' ? `${localizedScope} Daily Sales` : `${localizedScope}日均销`, key: 'dailySales', width: 13 },
    { header: tStatic('断货预警日', 'Stockout Alert Date', locale), key: 'stockoutDate', width: 15 },
    { header: tStatic('建议下单量', 'Suggested Order Qty', locale), key: 'order', width: 15 },
    { header: tStatic('库存状态', 'Inventory Status', locale), key: 'status', width: 16 },
    { header: tStatic('决策动作', 'Decision Action', locale), key: 'action', width: 13 },
  ];

  ws.columns = columnsDef;
  styleHeaderRow(ws.getRow(1), columnsDef.length, locale);

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    const spu = textVal(item, 'appSpu') || textVal(item, 'spuCode');
    const sku = textVal(item, 'skuCode') || item.id;
    const cat = textVal(item, 'category');
    const { gender } = parseCategory(cat);
    const v9 = resolveV9CellDecision(item.cells, countryScope as V9DecisionScope);
    const hasV9StatusCell = Boolean(
      textVal(item, wideGlobalKey('Status')),
    );
    const useV9 = !v9.supported || v9.ready || hasV9StatusCell;
    const orderQty = useV9
      ? v9.supported && v9.ready
        ? v9.orderQuantity
        : 0
      : numVal(item, scopeConfig.reorderQuantity);
    const availableQty = numVal(item, scopeConfig.available);
    const transitQty = numVal(item, scopeConfig.overseasTransit);
    const prodQty = numVal(item, scopeConfig.productionTransit);
    const totalQty = numVal(item, scopeConfig.totalInventory);
    const s90 = numVal(item, scopeConfig.sales90d);
    const s30 = numVal(item, scopeConfig.sales30d);
    const s7 = numVal(item, scopeConfig.sales7d);
    const daily = useV9
      ? v9.supported && v9.ready
        ? v9.realDaily
        : numVal(item, scopeConfig.dailySales)
      : numVal(item, scopeConfig.dailySales);
    const rawRatio = numVal(item, scopeConfig.availableRatio);
    const availableRatioVal = rawRatio > 0 ? rawRatio : (s30 > 0 ? availableQty / s30 : 0);
    const position = textVal(item, 'productPosition') || textVal(item, 'spuPosition') || '保留';
    const v9WarningTokens = [
      v9.currentStockout ? tStatic('当前缺货', 'Out of Stock Now', locale) : '',
      ...v9.warnings.map((w) => (locale === 'en' ? tdStatic(w, locale) : w)),
    ].filter(Boolean);
    const rawStatus = useV9
      ? v9.supported && v9.ready
        ? v9WarningTokens.length > 0
          ? v9WarningTokens.join(locale === 'en' ? ', ' : '、')
          : tdStatic(v9.primaryStatus, locale)
        : tdStatic(v9.shortStatus, locale)
      : tdStatic(textVal(item, scopeConfig.inventoryStatus), locale);
    const status = rawStatus;
    const stockout = useV9
      ? v9.supported && v9.ready
        ? v9.firstStockoutDate
        : ''
      : textVal(item, scopeConfig.stockoutDate);
    const imgUrl = resolveItemImageUrl(item);

    const rowNumber = idx + 2;
    const row = ws.addRow({
      spu,
      image: '',
      category: cat ? tdStatic(cat, locale) : '',
      gender: gender ? tdStatic(gender, locale) : '',
      color: textVal(item, 'color') ? tdStatic(textVal(item, 'color'), locale) : '',
      size: textVal(item, 'size'),
      sku,
      position: tdStatic(position, locale),
      available: availableQty,
      transit: transitQty,
      production: prodQty,
      totalInventory: totalQty,
      availableRatio: availableRatioVal > 0 ? availableRatioVal : '',
      sales90d: s90,
      sales30d: s30,
      sales7d: s7,
      dailySales: daily,
      stockoutDate: stockout || '—',
      order: orderQty > 0 ? `+${orderQty}` : orderQty,
      status: status || '—',
      action: orderQty > 0 ? tStatic('下单', 'Order', locale) : tStatic('观察', 'Monitor', locale),
    });

    row.height = resolution === 'none' ? 26 : 70;
    for (let c = 1; c <= columnsDef.length; c++) {
      const colDef = columnsDef[c - 1];
      const cell = row.getCell(c);
      cell.font = dataFont;
      cell.border = BORDER_THIN;
      if (colDef.key === 'image') {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colDef.key === 'availableRatio') {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '#,##0.00';
      } else if (colDef.key === 'dailySales') {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '#,##0.00';
      } else if (['available', 'transit', 'production', 'totalInventory', 'sales90d', 'sales30d', 'sales7d', 'order'].includes(colDef.key)) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '#,##0';
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
    }

    if (resolution !== 'none' && imgUrl && !imagePool.isAborted()) {
      await mediaMgr.embedImage(imgUrl, ws, 2, rowNumber, 62, 62);
    }
  }

  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: columnsDef.length },
  };

  const filename = locale === 'en'
    ? `Style_Color_Size_Summary_${localizedScope}_${dateStr}.xlsx`
    : `款色码分析汇总_${localizedScope}_${dateStr}.xlsx`;
  await triggerDownload(wb, filename, onProgress, tStatic('款色码分析汇总', 'Style-Color-Size Summary', locale), locale);
}

/**
 * 2. 导出原始数据 (全字段底表)
 */
export async function exportWideTableExcel(
  items: Item[],
  options: {
    resolution: ResolutionTier;
    imagePool: ImageCompressionPool;
    dateStr: string;
    onProgress?: (info: ExportProgressInfo) => void;
  },
): Promise<void> {
  const { resolution, imagePool, dateStr, onProgress } = options;
  const locale = getActiveLocale();

  await prefetchImageUrls(items.map((item) => resolveItemImageUrl(item)), {
    resolution,
    imagePool,
    tableName: TABLE_CONFIGS.wideTable.name,
    stageLabel: tStatic('原始数据', 'Raw Data', locale),
    onProgress,
  });

  const Excel = await getExcel();
  const wb = new Excel.Workbook();
  wb.creator = tStatic('AetherStep OpsGrid 每日库存智能决策系统', 'AetherStep OpsGrid Inventory Intelligence Workbench', locale);
  wb.created = new Date();
  const ws = wb.addWorksheet(tStatic('原始数据', 'Raw Data', locale));
  const mediaMgr = new WorkbookMediaManager(wb, imagePool, resolution);
  const dataFont = getDataFont(locale);

  // 基础身份字段排在最前
  const baseOrder = [
    'skuCode',
    'appSpu',
    'image',
    'color',
    'size',
    'category',
    'appReorderTypePmcCategory',
    'cost',
    'productStatus',
    'enabledStatus',
    'firstOrderDate',
    'appOrderJudgment',
  ];

  function getColHeader(key: string, label: string, group: string, type = 'Text'): string {
    if (locale === 'en') {
      if (key === 'skuCode') return 'SKU Code';
      if (key === 'appSpu') return 'Style (SPU)';
      if (key === 'image') return 'Image';
      if (key === 'cost') return 'Unit Cost (CNY)';
      if (key === 'appReorderTypePmcCategory') return 'Craft (PMC)';
      return getRawColumnFullLabel({ key, label, group, type }, 'en');
    }
    if (label.startsWith('四国补货')) return label;
    if (key === 'skuCode') return 'SKU编码';
    if (key === 'appSpu') return '款号';
    if (key === 'image') return '商品图';
    if (key === 'cost') return '成本(元)';
    if (key === 'appReorderTypePmcCategory') return 'PMC工艺';
    if (group === '汇总数据') {
      if (baseOrder.includes(key)) return label;
      const cleanLabel = label.replace(/^[0-9]+月/, '当月');
      return '汇总' + cleanLabel;
    }
    const prefix =
      group === '印度尼西亚' ? '印尼' : group === '马来西亚' ? '马来' : group;
    const cleanLabel = label.replace(/^[0-9]+月/, '当月');
    return prefix + cleanLabel;
  }

  const baseCols: Array<{
    key: string;
    header: string;
    group: string;
    type: string;
    width: number;
  }> = [];

  baseOrder.forEach((k) => {
    const c = DAILY_INVENTORY_COLUMNS.find((x) => x.key === k);
    if (c) {
      let width = 14;
      if (k === 'skuCode') width = 18;
      else if (k === 'image') width = 15;
      else if (k === 'category') width = 16;
      else if (k === 'color') width = 12;
      else if (k === 'size') width = 10;
      else if (k === 'cost') width = 12;
      else if (k === 'productStatus' || k === 'enabledStatus') width = 12;
      baseCols.push({
        key: c.key,
        header: getColHeader(c.key, c.label, c.group, c.type || 'Text'),
        group: c.group,
        type: c.type || 'Text',
        width,
      });
    }
  });

  const otherCols: Array<{
    key: string;
    header: string;
    group: string;
    type: string;
    width: number;
  }> = DAILY_INVENTORY_COLUMNS.filter((c) => !baseOrder.includes(c.key)).map(
    (c) => {
      const header = getColHeader(c.key, c.label, c.group, c.type || 'Number');
      let width = 14;
      if (header.length > 8) {
        width = Math.min(28, Math.max(16, Math.round(header.length * (locale === 'en' ? 1.15 : 2))));
      }
      return {
        key: c.key,
        header,
        group: c.group,
        type: c.type || 'Number',
        width,
      };
    },
  );

  // 动态扫描 items 中是否存在未包含在 DAILY_INVENTORY_COLUMNS 中的额外字段（如 dataDate 等）
  const knownKeys = new Set(DAILY_INVENTORY_COLUMNS.map((c) => c.key));
  knownKeys.add('id');
  knownKeys.add('spuCode');
  knownKeys.add('appPmcCategory');

  const extraKeys = new Set<string>();
  for (const item of items) {
    if (item.cells) {
      for (const k of Object.keys(item.cells)) {
        if (!knownKeys.has(k)) {
          extraKeys.add(k);
        }
      }
    }
  }

  const extraCols: Array<{
    key: string;
    header: string;
    group: string;
    type: string;
    width: number;
  }> = Array.from(extraKeys).map((k) => {
    let header = tdStatic(k, locale) || k;
    if (k === 'dataDate') header = tStatic('数据日期', 'Data Date', locale);
    else if (k === 'costPrice') header = tStatic('成本价', 'Cost Price', locale);
    else if (k === 'replenishType') header = tStatic('补货类型', 'Replenish Type', locale);
    else if (k === 'dailySalesSpeed') header = tStatic('日销量速度', 'Daily Sales Velocity', locale);
    return {
      key: k,
      header,
      group: '其他字段',
      type: 'Text',
      width: Math.max(14, Math.min(28, header.length * (locale === 'en' ? 1.2 : 2))),
    };
  });

  const allColumns = [...baseCols, ...otherCols, ...extraCols];

  ws.columns = allColumns.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));

  styleHeaderRow(ws.getRow(1), allColumns.length, locale);

  const imageColIndex = allColumns.findIndex((c) => c.key === 'image') + 1;

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx];
    const rowNumber = idx + 2;
    const imgUrl = resolveItemImageUrl(item);

    const rowObj: Record<string, any> = {};
    for (const col of allColumns) {
      const k = col.key;
      const isCodeOrDateKey =
        k === 'skuCode' ||
        k === 'appSpu' ||
        k === 'spuCode' ||
        k === 'spu' ||
        k === 'id' ||
        col.type === 'Date' ||
        /date/i.test(k);
      if (k === 'image') {
        rowObj[k] = '';
      } else if (k === 'skuCode') {
        rowObj[k] = textVal(item, 'skuCode') || item.id;
      } else if (k === 'appSpu') {
        rowObj[k] = textVal(item, 'appSpu') || textVal(item, 'spuCode');
      } else if (k === 'appReorderTypePmcCategory') {
        const rawCraft =
          textVal(item, 'appReorderTypePmcCategory') ||
          textVal(item, 'appPmcCategory');
        rowObj[k] = rawCraft ? translateCellString(rawCraft, locale) : '';
      } else {
        const raw = item.cells ? item.cells[k] : undefined;
        if (raw === undefined || raw === null || raw === '') {
          rowObj[k] = '';
        } else if (typeof raw === 'number') {
          rowObj[k] = raw;
        } else if (typeof raw === 'string') {
          const trimmed = raw.trim();
          if (trimmed === '') {
            rowObj[k] = '';
          } else {
            const lowerK = k.toLowerCase();
            const lowerHeader = (col.header || '').toLowerCase();
            const isNumericField =
              col.type === 'Number' ||
              lowerK.includes('ratio') ||
              lowerK.includes('sr') ||
              lowerK.includes('trend') ||
              lowerK.includes('share') ||
              lowerK.includes('daily') ||
              lowerK.includes('cost') ||
              lowerK.includes('price') ||
              lowerHeader.includes('库销比') ||
              lowerHeader.includes('趋势') ||
              lowerHeader.includes('占比') ||
              lowerHeader.includes('日均') ||
              lowerHeader.includes('ratio') ||
              lowerHeader.includes('trend') ||
              lowerHeader.includes('share') ||
              lowerHeader.includes('daily');
            if (isNumericField && !isNaN(Number(trimmed)) && !trimmed.startsWith('202') && trimmed.length <= 15) {
              rowObj[k] = Number(trimmed);
            } else if (isCodeOrDateKey || /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(trimmed)) {
              rowObj[k] = trimmed;
            } else {
              rowObj[k] = translateCellString(trimmed, locale);
            }
          }
        } else {
          rowObj[k] = String(raw);
        }
      }
    }

    const row = ws.addRow(rowObj);
    row.height = resolution === 'none' ? 26 : 70;

    for (let c = 1; c <= allColumns.length; c++) {
      const cell = row.getCell(c);
      const colDef = allColumns[c - 1];
      cell.font = dataFont;
      cell.border = BORDER_THIN;

      const val = rowObj[colDef.key];

      if (c === imageColIndex) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (typeof val === 'number') {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        const lowerKey = colDef.key.toLowerCase();
        const header = colDef.header || '';
        const lowerHeader = header.toLowerCase();
        const isRatio =
          lowerKey.includes('ratio') ||
          lowerKey.includes('sr') ||
          header.includes('库销比') ||
          header.includes('配比') ||
          lowerHeader.includes('s/s ratio') ||
          lowerHeader.includes('stock/sales');
        const isTrend =
          lowerKey.includes('trend') ||
          header.includes('变化趋势') ||
          header.includes('趋势') ||
          lowerHeader.includes('trend');
        const isShare =
          lowerKey.includes('share') ||
          header.includes('占比') ||
          header.includes('比例') ||
          lowerHeader.includes('share');
        const isDaily =
          lowerKey.includes('daily') ||
          header.includes('日均') ||
          header.includes('动销') ||
          lowerHeader.includes('daily');
        const isCostOrPrice =
          lowerKey.includes('cost') ||
          lowerKey.includes('price') ||
          header.includes('成本') ||
          header.includes('价') ||
          header.includes('金额') ||
          lowerHeader.includes('cost') ||
          lowerHeader.includes('price') ||
          lowerHeader.includes('value') ||
          lowerHeader.includes('amount');
        if (isTrend) {
          // 变化趋势：在 Excel 中显示为带正负号百分比格式，保留 1 位小数（如 +3.5%、-2.1%）
          cell.numFmt = '+0.0%;-0.0%;0.0%';
        } else if (isShare) {
          // 销量/目标占比：显示为百分比格式（如 12.5%）
          cell.numFmt = '0.0%';
        } else if (isRatio) {
          // 库销比：统一保留 2 位小数，绝对不要因为是整数显示为整数库销比（如 2.00、1.50）
          cell.numFmt = '#,##0.00';
        } else if (isDaily || isCostOrPrice) {
          // 日均动销与金额单价：统一保留 2 位小数（如 38.33、25.00）
          cell.numFmt = '#,##0.00';
        } else {
          // 普通数量（库存件数、销量等）：整数为千分位整数，有小数位则保留 2 位小数
          cell.numFmt = Number.isInteger(val) ? '#,##0' : '#,##0.00';
        }
      } else {
        const isCenter =
          colDef.type === 'Date' ||
          colDef.key.includes('Date') ||
          colDef.key.includes('date') ||
          colDef.key.includes('Day') ||
          colDef.key.includes('day') ||
          colDef.key.includes('Status') ||
          colDef.key.includes('status') ||
          colDef.key === 'size';
        cell.alignment = {
          vertical: 'middle',
          horizontal: isCenter ? 'center' : 'left',
        };
      }
    }

    if (resolution !== 'none' && imgUrl && imageColIndex > 0 && !imagePool.isAborted()) {
      await mediaMgr.embedImage(imgUrl, ws, imageColIndex, rowNumber, 62, 62);
    }
  }

  ws.views = [{ state: 'frozen', ySplit: 1, xSplit: 2 }];
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: allColumns.length },
  };

  const filename = locale === 'en'
    ? `OpsGrid_Raw_Data_${dateStr}.xlsx`
    : `每日库销原始数据_${dateStr}.xlsx`;
  await triggerDownload(wb, filename, onProgress, tStatic('原始数据', 'Raw Data', locale), locale);
}

/**
 * 3. 导出海外在途明细表
 */

const SCOPE_TO_DECISION_COUNTRY: Partial<Record<CountryScope, DecisionCountryCode>> = {
  thai: 'TH',
  philippines: 'PH',
  indonesia: 'ID',
  malaysia: 'MY',
  vietnam: 'VN',
};

function matchInTransitCountry(rawCountry: unknown, targetScope?: CountryScope): boolean {
  if (!targetScope || targetScope === 'summary') return true;
  const targetCode = SCOPE_TO_DECISION_COUNTRY[targetScope];
  if (!targetCode) return true;

  if (Array.isArray(rawCountry)) {
    return rawCountry.some((c) => normalizeDecisionCountry(c)?.code === targetCode);
  }
  return normalizeDecisionCountry(rawCountry)?.code === targetCode;
}

export async function exportInTransitExcel(
  items: Item[],
  options: {
    snapshotVersion?: string;
    countryScope?: CountryScope;
    scopeLabel?: string;
    resolution: ResolutionTier;
    imagePool: ImageCompressionPool;
    dateStr: string;
    allSheetItems?: Item[];
    onProgress?: (info: ExportProgressInfo) => void;
  },
): Promise<void> {
  const { countryScope, scopeLabel, resolution, imagePool, dateStr, allSheetItems = items, onProgress } = options;
  const locale = getActiveLocale();
  const localizedScope = scopeLabel ? translateCountryScope(scopeLabel, locale) : '';

  onProgress?.({
    stage: tStatic('正在获取海外在途流水数据...', 'Fetching overseas in-transit pipeline data...', locale),
    current: 0,
    total: 100,
    currentTable: TABLE_CONFIGS.inTransit.name,
  });

  const pipeline = await fetchPipelineDetails({ version: options.snapshotVersion });
  const rawList: Table4InTransitItem[] = pipeline.inTransit || [];

  const validSkus = new Set(
    items.map((it) => (textVal(it, 'skuCode') || it.id).toUpperCase()),
  );
  const targetRecords = rawList.filter(
    (r) => validSkus.has(String(r.sku || '').trim().toUpperCase()) && matchInTransitCountry(r.country, countryScope),
  );

  const skuMeta = buildSkuMetaMap(allSheetItems.length > 0 ? allSheetItems : items);
  const { spuImageMap } = buildItemImageLookup(allSheetItems.length > 0 ? allSheetItems : items);
  const resolveTransitImage = (sku: string): string => {
    const skuUpper = String(sku || '').trim().toUpperCase();
    const meta = skuMeta.get(skuUpper);
    if (meta?.image) return meta.image;
    if (meta?.spuImage) return meta.spuImage;
    const derivedSpu = (meta?.spu || (skuUpper.includes('-') ? skuUpper.split('-')[0] : skuUpper)).toUpperCase();
    return spuImageMap.get(derivedSpu) || '';
  };

  await prefetchImageUrls(
    targetRecords.map((r) => resolveTransitImage(r.sku)),
    {
      resolution,
      imagePool,
      tableName: TABLE_CONFIGS.inTransit.name,
      stageLabel: tStatic('海外在途明细', 'Overseas In-Transit', locale),
      onProgress,
    },
  );

  const Excel = await getExcel();
  const wb = new Excel.Workbook();
  wb.creator = tStatic('AetherStep OpsGrid 每日库存智能决策系统', 'AetherStep OpsGrid Inventory Intelligence Workbench', locale);
  wb.created = new Date();
  const ws = wb.addWorksheet(tStatic('海外在途物流流水', 'Overseas In-Transit Logistics', locale));
  const mediaMgr = new WorkbookMediaManager(wb, imagePool, resolution);
  const dataFont = getDataFont(locale);

  const columnsDef = [
    { header: tStatic('款号', 'Style (SPU)', locale), key: 'spu', width: 14 },
    { header: tStatic('SKU编码', 'SKU Code', locale), key: 'sku', width: 18 },
    { header: tStatic('商品图', 'Image', locale), key: 'image', width: 15 },
    { header: tStatic('颜色', 'Color', locale), key: 'color', width: 12 },
    { header: tStatic('尺码', 'Size', locale), key: 'size', width: 10 },
    { header: tStatic('目的国', 'Destination Site', locale), key: 'country', width: 14 },
    { header: tStatic('单据号/订单号', 'Order No.', locale), key: 'orderNo', width: 18 },
    { header: tStatic('货柜号', 'Container No.', locale), key: 'cabinetNo', width: 16 },
    { header: tStatic('运输方式', 'Shipping Method', locale), key: 'shippingMethod', width: 14 },
    { header: tStatic('出库状态', 'Outbound Status', locale), key: 'outboundStatus', width: 14 },
    { header: tStatic('接收状态', 'Receive Status', locale), key: 'receiveStatus', width: 14 },
    { header: tStatic('物流轨迹状态', 'Logistics Status', locale), key: 'logisticsStatus', width: 16 },
    { header: tStatic('货代物流状态', 'Forwarder Tracking', locale), key: 'forwarderTrackingStatus', width: 24 },
    { header: tStatic('物流备注', 'Logistics Remarks', locale), key: 'logisticsRemark', width: 28 },
    { header: tStatic('已计划发货数', 'Planned Ship Qty', locale), key: 'plannedQty', width: 15 },
    { header: tStatic('TMS在途数', 'TMS In-Transit', locale), key: 'tmsQty', width: 14 },
    { header: tStatic('接收数', 'Received Qty', locale), key: 'receivedQty', width: 12 },
    { header: tStatic('总海外在途数', 'Total In-Transit Qty', locale), key: 'totalInTransit', width: 16 },
    { header: tStatic('装柜日期', 'Loading Date', locale), key: 'zhuangGuiDate', width: 14 },
    { header: tStatic('出运日期', 'Departure Date', locale), key: 'chuYunDate', width: 14 },
    { header: tStatic('到港日期', 'Port Arrival Date', locale), key: 'portArrivalDate', width: 15 },
    { header: tStatic('预计到货日', 'Est. Arrival Date', locale), key: 'estimatedArrivalDate', width: 15 },
    { header: tStatic('实际到货日', 'Actual Arrival Date', locale), key: 'actualArrivalDate', width: 15 },
  ];

  const numericColumns = new Set<number>(
    columnsDef
      .map((col, index) => (['plannedQty', 'tmsQty', 'receivedQty', 'totalInTransit'].includes(col.key) ? index + 1 : 0))
      .filter((colIndex) => colIndex > 0),
  );
  const imageColumnIndex = columnsDef.findIndex((col) => col.key === 'image') + 1;

  ws.columns = columnsDef;
  styleHeaderRow(ws.getRow(1), columnsDef.length, locale);

  for (let idx = 0; idx < targetRecords.length; idx++) {
    const item = targetRecords[idx];
    const skuCode = String(item.sku || '').trim().toUpperCase();
    const meta = skuMeta.get(skuCode);
    const rowNumber = idx + 2;

    const plannedQty = Number(item.plannedShipmentQty) || 0;
    const tmsQty = getItemTmsInTransitQty(item);
    const receivedQty = getItemReceivedQty(item);
    const totalQty = getItemDisplayInTransitQty(item);
    const logisticsStatus = deriveInTransitStatus(item);
    const countryStr = Array.isArray(item.country)
      ? item.country.map((c) => translateCountryScope(String(c), locale)).join(', ')
      : item.country
        ? translateCountryScope(String(item.country), locale)
        : '—';

    const row = ws.addRow({
      spu: meta?.spu || (skuCode.includes('-') ? skuCode.split('-')[0] : skuCode),
      sku: skuCode,
      image: '',
      color: meta?.color ? tdStatic(meta.color, locale) : '—',
      size: meta?.size || '—',
      country: countryStr,
      orderNo: item.orderNo || '—',
      cabinetNo: item.cabinetNo || '—',
      shippingMethod: item.shippingMethod ? tdStatic(item.shippingMethod, locale) : '—',
      outboundStatus: item.outboundStatus ? tdStatic(item.outboundStatus, locale) : '—',
      receiveStatus: item.receiveStatus ? tdStatic(item.receiveStatus, locale) : '—',
      logisticsStatus: logisticsStatus ? tdStatic(logisticsStatus, locale) : '—',
      forwarderTrackingStatus: item.forwarderTrackingStatus ? tdStatic(item.forwarderTrackingStatus, locale) : '—',
      logisticsRemark: item.logisticsRemark ? tdStatic(item.logisticsRemark, locale) : '—',
      plannedQty,
      tmsQty,
      receivedQty,
      totalInTransit: totalQty,
      zhuangGuiDate: item.zhuangGuiDate || '—',
      chuYunDate: item.chuYunDate || '—',
      portArrivalDate: item.portArrivalDate || '—',
      estimatedArrivalDate: item.estimatedArrivalDate || '—',
      actualArrivalDate: item.actualArrivalDate || '—',
    });

    row.height = resolution === 'none' ? 26 : 70;
    for (let c = 1; c <= columnsDef.length; c++) {
      const cell = row.getCell(c);
      cell.font = dataFont;
      cell.border = BORDER_THIN;
      cell.alignment = {
        vertical: 'middle',
        horizontal: c === imageColumnIndex ? 'center' : numericColumns.has(c) ? 'right' : 'left',
      };
      if (numericColumns.has(c)) {
        cell.numFmt = '#,##0';
      }
    }

    const transitImageUrl = resolveTransitImage(item.sku);
    if (resolution !== 'none' && transitImageUrl && !imagePool.isAborted()) {
      await mediaMgr.embedImage(transitImageUrl, ws, 3, rowNumber, 62, 62);
    }
  }

  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: columnsDef.length },
  };

  const labelSuffix =
    countryScope && countryScope !== 'summary' && localizedScope
      ? `_${localizedScope}`
      : localizedScope && scopeLabel !== '汇总' && localizedScope !== 'All Sites'
        ? `_${localizedScope}`
        : '';
  const filename = locale === 'en'
    ? `Overseas_In_Transit${labelSuffix}_${dateStr}.xlsx`
    : `海外在途明细表${labelSuffix}_${dateStr}.xlsx`;
  await triggerDownload(wb, filename, onProgress, TABLE_CONFIGS.inTransit.name, locale);
}

function formatPurchaseDeductionNote(
  trace?: PurchasePoolDeductionTrace | null,
  locale: AppLocale = getActiveLocale(),
): string {
  const formatted = formatPurchasePoolDeductionNote(trace, {
    occupiedLabel: tStatic('SKU占用', 'SKU Allocated', locale),
    emptyFallback: '—',
  });
  return locale === 'en' && formatted !== '—' ? tdStatic(formatted, locale) : formatted;
}

export interface PurchaseExcelExportRowData {
  spu: string;
  sku: string;
  image: string;
  color: string;
  size: string;
  purchaseOrderNo: string;
  demandOrderNo: string;
  supplier: string;
  status: string;
  overdueJudgment: string;
  orderDate: string;
  estimatedShipmentDate: string;
  productionAwaiting: number | string;
  inProduction: number | string;
  passedAwaiting: number | string;
  deductedOccupied: number | string;
  preDeductedInTransit: number | string;
  preDeductedPassed: number | string;
  receivedQty: number | string;
  deductionNote: string;
  actualShipmentDate: string;
  feedback: string;
  /** 本单分摊到的待发货数量（等于 FIFO 扣减占用） */
  allocatedToShip: number | string;
  /** 收货进度 = (PMC收货 + 本单分摊待发) / 下单数，缺少有效下单或收货时为'待核' */
  receiveProgress: number | string;
  imageUrl?: string;
}

export function buildPurchaseExcelExportRows(params: {
  rawDetails: readonly Table5BPurchaseDetailItem[];
  rawSummary: readonly Table5APurchaseSummaryItem[];
  validSkus: ReadonlySet<string>;
  resolveMeta?: (skuCode: string) => { spu?: string; color?: string; size?: string; image?: string; spuImage?: string } | undefined;
  locale?: AppLocale;
}): PurchaseExcelExportRowData[] {
  const { rawDetails, rawSummary, validSkus, resolveMeta, locale = getActiveLocale() } = params;
  const checkPendingLabel = tStatic('待核', 'Check', locale);
  // 先对全量未筛选明细执行 SKU 级 FIFO 扣减，再按 validSkus 过滤，确保筛选不改变单据净值
  const { items: deductedFull } = allocateSkuPurchasePoolFifo(rawDetails, rawSummary);
  const filtered = deductedFull.filter((r) =>
    validSkus.has(String(r.sku || '').trim().toUpperCase()),
  );

  if (filtered.length === 0 && rawSummary.length > 0) {
    return rawSummary
      .filter((r) => validSkus.has(String(r.sku || '').trim().toUpperCase()))
      .map((s) => {
        const skuCode = String(s.sku || '').trim().toUpperCase();
        const meta = resolveMeta?.(skuCode);
        const prodAwait = parseOptionalFiniteNumber(s.productionAwaiting);
        const inProd = parseOptionalFiniteNumber(s.inProduction);
        const passedAwait = parseOptionalFiniteNumber(s.passedAwaiting ?? s.factoryUsable);
        const preInTransit = parseOptionalFiniteNumber(s.preDeductedInTransit);
        const prePassed = parseOptionalFiniteNumber(s.preDeductedPassed);
        const occupied = parseOptionalFiniteNumber(s.factoryOccupied);
        return {
          spu: meta?.spu || (skuCode.includes('-') ? skuCode.split('-')[0] : skuCode),
          sku: skuCode,
          image: '',
          color: meta?.color ? tdStatic(meta.color, locale) : '—',
          size: meta?.size || '—',
          purchaseOrderNo: tStatic('汇总待分配', 'Summary Unallocated', locale),
          demandOrderNo: '—',
          supplier: '—',
          status: tStatic('生产待分配', 'Awaiting Production', locale),
          overdueJudgment: '—',
          orderDate: '—',
          estimatedShipmentDate: '—',
          productionAwaiting: prodAwait ?? checkPendingLabel,
          inProduction: inProd ?? checkPendingLabel,
          passedAwaiting: passedAwait ?? checkPendingLabel,
          deductedOccupied: occupied ?? 0,
          preDeductedInTransit: preInTransit ?? checkPendingLabel,
          preDeductedPassed: prePassed ?? checkPendingLabel,
          receivedQty: checkPendingLabel,
          deductionNote: tStatic('表5A汇总待分配（无表5B明细行）', 'Table 5A Summary Unallocated (no Table 5B PO detail rows)', locale),
          actualShipmentDate: '—',
          feedback: '—',
          allocatedToShip: occupied ?? 0,
          receiveProgress: checkPendingLabel,
          imageUrl: meta?.image || meta?.spuImage,
        };
      });
  }

  return filtered.map((item) => {
    const skuCode = String(item.sku || '').trim().toUpperCase();
    const meta = resolveMeta?.(skuCode);
    const trace = item.deductionTrace;
    const rawPurchase = trace?.rawPurchase ?? parseOptionalFiniteNumber(item.purchaseQtyRaw);
    const rawReceived = trace?.rawReceived ?? parseOptionalFiniteNumber(item.receivedQtyRaw);
    const rawInTransit =
      trace?.rawInTransit ??
      parseOptionalFiniteNumber(item.inTransitQtyRaw ?? item.preDeductedInTransit);
    const rawPassed =
      trace?.rawPassed ??
      parseOptionalFiniteNumber(item.passedQtyRaw ?? item.preDeductedPassed);
    const allocatedToShip = Number.isFinite(item.deductedOccupiedQty)
      ? item.deductedOccupiedQty
      : 0;
    const receiveProgress =
      rawPurchase !== null &&
      rawPurchase > 0 &&
      rawReceived !== null &&
      rawReceived >= 0
        ? (rawReceived + allocatedToShip) / rawPurchase
        : checkPendingLabel;
    const rawColor = meta?.color || item.colorName;
    const rawFeedback = item.weeklyFeedback || item.eventRecord;

    return {
      spu: meta?.spu || (skuCode.includes('-') ? skuCode.split('-')[0] : skuCode),
      sku: skuCode,
      image: '',
      color: rawColor ? tdStatic(rawColor, locale) : '—',
      size: meta?.size || item.sizeName || '—',
      purchaseOrderNo: item.purchaseOrderNo || '—',
      demandOrderNo: item.demandOrderNo || '—',
      supplier: item.supplier || '—',
      status: tdStatic(item.status || '生产中', locale),
      overdueJudgment: item.overdueJudgment ? tdStatic(item.overdueJudgment, locale) : '—',
      orderDate: item.orderDate || '—',
      estimatedShipmentDate: item.estimatedShipmentDate || item.promisedDate || '—',
      productionAwaiting: item.postDeductedProductionAwaiting ?? checkPendingLabel,
      inProduction: item.postDeductedInProduction ?? checkPendingLabel,
      passedAwaiting: item.postDeductedPassedAwaiting ?? checkPendingLabel,
      deductedOccupied: allocatedToShip,
      preDeductedInTransit: rawInTransit ?? checkPendingLabel,
      preDeductedPassed: rawPassed ?? checkPendingLabel,
      receivedQty: rawReceived ?? checkPendingLabel,
      deductionNote: formatPurchaseDeductionNote(trace, locale),
      actualShipmentDate:
        item.actualShipmentDate || item.actualShipmentTime || item.actualArrivalDate || '—',
      feedback: rawFeedback ? tdStatic(rawFeedback, locale) : '—',
      allocatedToShip,
      receiveProgress,
      imageUrl: meta?.image || item.colorImageUrl || item.spuImageUrl || meta?.spuImage || undefined,
    };
  });
}

/**
 * 4. 导出采购与生产在途明细表
 */
export async function exportPurchaseExcel(
  items: Item[],
  options: {
    snapshotVersion?: string;
    resolution: ResolutionTier;
    imagePool: ImageCompressionPool;
    dateStr: string;
    allSheetItems?: Item[];
    onProgress?: (info: ExportProgressInfo) => void;
  },
): Promise<void> {
  const { resolution, imagePool, dateStr, allSheetItems = items, onProgress } = options;
  const locale = getActiveLocale();

  onProgress?.({
    stage: tStatic('正在获取采购生产流水数据...', 'Fetching procurement & production data...', locale),
    current: 0,
    total: 100,
    currentTable: TABLE_CONFIGS.purchase.name,
  });

  const pipeline = await fetchPipelineDetails({ version: options.snapshotVersion });
  const rawDetails: Table5BPurchaseDetailItem[] = pipeline.purchaseDetails || [];
  const rawSummary = pipeline.purchaseSummary || [];

  const validSkus = new Set(
    items.map((it) => (textVal(it, 'skuCode') || it.id).toUpperCase()),
  );

  const skuMeta = buildSkuMetaMap(allSheetItems.length > 0 ? allSheetItems : items);
  const { spuImageMap } = buildItemImageLookup(allSheetItems.length > 0 ? allSheetItems : items);
  const exportRows = buildPurchaseExcelExportRows({
    rawDetails,
    rawSummary,
    validSkus,
    locale,
    resolveMeta: (sku) => {
      const m = skuMeta.get(sku);
      const derivedSpu = (m?.spu || (sku.includes('-') ? sku.split('-')[0] : sku)).toUpperCase();
      const spuImage = m?.spuImage || spuImageMap.get(derivedSpu) || '';
      return m ? { ...m, spuImage } : spuImage ? { spuImage } : undefined;
    },
  });

  await prefetchImageUrls(exportRows.map((r) => r.imageUrl || ''), {
    resolution,
    imagePool,
    tableName: TABLE_CONFIGS.purchase.name,
    stageLabel: tStatic('采购生产明细', 'PO & Production Details', locale),
    onProgress,
  });

  const Excel = await getExcel();
  const wb = new Excel.Workbook();
  wb.creator = tStatic('AetherStep OpsGrid 每日库存智能决策系统', 'AetherStep OpsGrid Inventory Intelligence Workbench', locale);
  wb.created = new Date();
  const ws = wb.addWorksheet(tStatic('采购生产在途流水', 'PO & Production Pipeline', locale));
  const mediaMgr = new WorkbookMediaManager(wb, imagePool, resolution);
  const dataFont = getDataFont(locale);

  const columnsDef = [
    { header: tStatic('款号', 'Style (SPU)', locale), key: 'spu', width: 14 },
    { header: tStatic('SKU编码', 'SKU Code', locale), key: 'sku', width: 18 },
    { header: tStatic('商品图', 'Image', locale), key: 'image', width: 15 },
    { header: tStatic('颜色', 'Color', locale), key: 'color', width: 12 },
    { header: tStatic('尺码', 'Size', locale), key: 'size', width: 10 },
    { header: tStatic('采购单号', 'PO No.', locale), key: 'purchaseOrderNo', width: 18 },
    { header: tStatic('需求单号', 'Demand No.', locale), key: 'demandOrderNo', width: 16 },
    { header: tStatic('供应商', 'Supplier', locale), key: 'supplier', width: 16 },
    { header: tStatic('单据状态', 'PO Status', locale), key: 'status', width: 14 },
    { header: tStatic('逾期判定', 'Overdue Status', locale), key: 'overdueJudgment', width: 14 },
    { header: tStatic('下单日期', 'Order Date', locale), key: 'orderDate', width: 14 },
    { header: tStatic('预计出货日期', 'Est. Ship Date', locale), key: 'estimatedShipmentDate', width: 14 },
    { header: tStatic('生产待分配', 'Awaiting Production', locale), key: 'productionAwaiting', width: 15 },
    { header: tStatic('生产中', 'In Production', locale), key: 'inProduction', width: 13 },
    { header: tStatic('合格待分配', 'QC Passed (Unalloc.)', locale), key: 'passedAwaiting', width: 16 },
    { header: tStatic('本单扣占用', 'FIFO Allocated Qty', locale), key: 'deductedOccupied', width: 15 },
    { header: tStatic('扣减前在途数', 'Pre-Deduct In-Transit', locale), key: 'preDeductedInTransit', width: 16 },
    { header: tStatic('扣减前合格数', 'Pre-Deduct QC Passed', locale), key: 'preDeductedPassed', width: 16 },
    { header: tStatic('PMC收货数', 'PMC Received Qty', locale), key: 'receivedQty', width: 15 },
    { header: tStatic('顺延占用说明', 'Rollover Allocation Note', locale), key: 'deductionNote', width: 28 },
    { header: tStatic('实际出货日期', 'Actual Ship Date', locale), key: 'actualShipmentDate', width: 15 },
    { header: tStatic('周度反馈与记录', 'Weekly Feedback & Notes', locale), key: 'feedback', width: 22 },
    { header: tStatic('本单分摊待发', 'Allocated to Ship', locale), key: 'allocatedToShip', width: 15 },
    { header: tStatic('收货进度', 'Receiving Progress', locale), key: 'receiveProgress', width: 14 },
  ];

  ws.columns = columnsDef;
  styleHeaderRow(ws.getRow(1), columnsDef.length, locale);

  const numericColIndices = new Set([13, 14, 15, 16, 17, 18, 19, 23]);
  const percentColIndex = 24;
  for (let idx = 0; idx < exportRows.length; idx++) {
    const r = exportRows[idx];
    const rowNumber = idx + 2;

    const row = ws.addRow({
      spu: r.spu,
      sku: r.sku,
      image: r.image,
      color: r.color,
      size: r.size,
      purchaseOrderNo: r.purchaseOrderNo,
      demandOrderNo: r.demandOrderNo,
      supplier: r.supplier,
      status: r.status,
      overdueJudgment: r.overdueJudgment,
      orderDate: r.orderDate,
      estimatedShipmentDate: r.estimatedShipmentDate,
      productionAwaiting: r.productionAwaiting,
      inProduction: r.inProduction,
      passedAwaiting: r.passedAwaiting,
      deductedOccupied: r.deductedOccupied,
      preDeductedInTransit: r.preDeductedInTransit,
      preDeductedPassed: r.preDeductedPassed,
      receivedQty: r.receivedQty,
      deductionNote: r.deductionNote,
      actualShipmentDate: r.actualShipmentDate,
      feedback: r.feedback,
      allocatedToShip: r.allocatedToShip,
      receiveProgress: r.receiveProgress,
    });

    row.height = resolution === 'none' ? 26 : 70;
    for (let c = 1; c <= columnsDef.length; c++) {
      const cell = row.getCell(c);
      cell.font = dataFont;
      cell.border = BORDER_THIN;
      const isNumCol = numericColIndices.has(c);
      const isPctCol = c === percentColIndex && typeof cell.value === 'number';
      cell.alignment = {
        vertical: 'middle',
        horizontal:
          c === 3
            ? 'center'
            : (isNumCol || isPctCol) && typeof cell.value === 'number'
              ? 'right'
              : 'left',
      };
      if (isNumCol && typeof cell.value === 'number') {
        cell.numFmt = '#,##0';
      } else if (isPctCol) {
        cell.numFmt = '0.0%';
      }
    }

    if (resolution !== 'none' && r.imageUrl && !imagePool.isAborted()) {
      await mediaMgr.embedImage(r.imageUrl, ws, 3, rowNumber, 62, 62);
    }
  }

  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: columnsDef.length },
  };

  const filename = locale === 'en'
    ? `PO_Production_Details_${dateStr}.xlsx`
    : `采购生产明细表_${dateStr}.xlsx`;
  await triggerDownload(wb, filename, onProgress, TABLE_CONFIGS.purchase.name, locale);
}

/**
 * 导出月度销售目标维护表
 */
export async function exportTargetMonthlyExcel(
  items: Item[] = [],
  options: {
    dateStr?: string;
    country?: string;
    resolution?: ResolutionTier;
    imagePool?: ImageCompressionPool;
    allSheetItems?: Item[];
    onProgress?: (info: ExportProgressInfo) => void;
  } = {},
): Promise<void> {
  const {
    dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, ''),
    country,
    resolution = 'formula',
    imagePool = new ImageCompressionPool(),
    allSheetItems = items,
    onProgress,
  } = options;
  const locale = getActiveLocale();

  onProgress?.({
    stage: tStatic('正在读取月度销售目标数据...', 'Loading monthly sales target data...', locale),
    current: 10,
    total: 100,
    currentTable: TABLE_CONFIGS.targetMonthly.name,
  });

  let persistedTargets: Record<string, TargetSeedItem> = {};
  try {
    persistedTargets = await fetchPersistedTargets(country);
  } catch (err) {
    logger?.warn?.('Failed to fetch persisted targets for export, falling back to local cache', err);
    persistedTargets = getSavedTargets();
  }

  onProgress?.({
    stage: tStatic('正在构建目标矩阵...', 'Building monthly target matrix...', locale),
    current: 40,
    total: 100,
    currentTable: TABLE_CONFIGS.targetMonthly.name,
  });

  const matrixRows = buildTargetMatrix(items, persistedTargets, {}, country);
  const { spuImageMap } = buildItemImageLookup(allSheetItems.length > 0 ? allSheetItems : items);
  const rowImages = matrixRows.map((r) =>
    String(r.image || spuImageMap.get(String(r.spu || '').trim().toUpperCase()) || '').trim(),
  );

  await prefetchImageUrls(rowImages, {
    resolution,
    imagePool,
    tableName: TABLE_CONFIGS.targetMonthly.name,
    stageLabel: TABLE_CONFIGS.targetMonthly.name,
    onProgress,
  });

  const months = DEFAULT_TARGET_MONTHS;

  const ExcelJS = await getExcel();
  const wb: Workbook = new ExcelJS.Workbook();
  wb.creator = tStatic('AetherStep OpsGrid 每日库存智能决策系统', 'AetherStep OpsGrid Inventory Intelligence Workbench', locale);
  wb.created = new Date();
  const ws: Worksheet = wb.addWorksheet(tStatic('月度销售目标', 'Monthly Sales Targets', locale));
  const mediaMgr = new WorkbookMediaManager(wb, imagePool, resolution);
  const dataFont = getDataFont(locale);

  const headers = [
    tStatic('款号 (SPU)', 'Style (SPU)', locale),
    tStatic('销售国家', 'Site / Country', locale),
    tStatic('商品图', 'Image', locale),
    tStatic('客价', 'Unit Price', locale),
    tStatic('品类 / 工艺', 'Category / Craft', locale),
    tStatic('近30天动销(件)', '30d Sales (pcs)', locale),
    tStatic('加权日均销量', 'Weighted Daily Sales', locale),
    ...months.map((m) => (locale === 'en' ? `${m} Target` : `${m}目标`)),
  ];

  ws.columns = [
    { header: headers[0], key: 'spu', width: 18 },
    { header: headers[1], key: 'country', width: 14 },
    { header: headers[2], key: 'image', width: 15 },
    { header: headers[3], key: 'customerPrice', width: 12 },
    { header: headers[4], key: 'craft', width: 22 },
    { header: headers[5], key: 'sales30d', width: 15 },
    { header: headers[6], key: 'dailySales30d', width: 17 },
    ...months.map((m, idx) => ({ header: headers[7 + idx], key: `month_${m}`, width: 14 })),
  ];

  styleHeaderRow(ws.getRow(1), headers.length, locale);

  for (let idx = 0; idx < matrixRows.length; idx++) {
    const r = matrixRows[idx];
    const imgUrl = rowImages[idx];
    const rowNumber = idx + 2;
    const rawCraft = r.craft || r.category || '';

    const rowObj: Record<string, any> = {
      spu: r.spu,
      country: translateCountryScope(String(r.country || ''), locale),
      image: '',
      customerPrice: r.customerPrice ?? '',
      craft: rawCraft ? tdStatic(rawCraft, locale) : '',
      sales30d: r.sales30d,
      dailySales30d: r.dailySales30d,
    };
    for (const m of months) {
      rowObj[`month_${m}`] = r.monthlyTargets[m] ?? '';
    }
    const added = ws.addRow(rowObj);
    added.height = resolution === 'none' ? 20 : 70;
    added.font = dataFont;
    added.eachCell((cell, colNum) => {
      cell.border = BORDER_THIN;
      if (colNum === 1 || colNum === 2 || colNum === 3) {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      } else if (colNum === 5) {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      }
    });

    if (resolution !== 'none' && imgUrl && !imagePool.isAborted()) {
      await mediaMgr.embedImage(imgUrl, ws, 3, rowNumber, 62, 62);
    }
  }

  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const filename = locale === 'en'
    ? `AetherStep_OpsGrid_Monthly_Targets_${dateStr}.xlsx`
    : `AetherStep_OpsGrid_月度销售目标维护表_${dateStr}.xlsx`;
  await triggerDownload(
    wb,
    filename,
    onProgress,
    TABLE_CONFIGS.targetMonthly.name,
    locale,
  );
}

/**
 * 导出款式定位维护表
 */
export async function exportStylePositionExcel(
  items: Item[] = [],
  options: {
    dateStr?: string;
    countryScope?: CountryScope;
    resolution?: ResolutionTier;
    imagePool?: ImageCompressionPool;
    allSheetItems?: Item[];
    onProgress?: (info: ExportProgressInfo) => void;
  } = {},
): Promise<void> {
  const {
    dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, ''),
    countryScope = 'summary',
    resolution = 'formula',
    imagePool = new ImageCompressionPool(),
    allSheetItems = items,
    onProgress,
  } = options;
  const locale = getActiveLocale();

  onProgress?.({
    stage: tStatic('正在读取款式定位配置...', 'Loading style positioning configuration...', locale),
    current: 15,
    total: 100,
    currentTable: TABLE_CONFIGS.styleColorPosition.name,
  });

  let savedPositions: Record<string, StyleColorPositionItem> = {};
  try {
    savedPositions = await fetchStylePositionsFromBackend();
  } catch (err) {
    logger?.warn?.('Failed to fetch backend style positions for export, falling back to local cache', err);
    savedPositions = getSavedStylePositions();
  }

  onProgress?.({
    stage: tStatic('正在聚合款色定位分组...', 'Aggregating style & color positioning groups...', locale),
    current: 45,
    total: 100,
    currentTable: TABLE_CONFIGS.styleColorPosition.name,
  });

  const spuGroups = buildSpuPositionGroups(
    items,
    savedPositions,
    {},
    {},
    {},
    {},
    allSheetItems,
    countryScope,
  );
  const { spuImageMap, spuColorImageMap } = buildItemImageLookup(
    allSheetItems.length > 0 ? allSheetItems : items,
  );

  const flatRows: Array<{ rowObj: Record<string, any>; imageUrl: string }> = [];
  for (const group of spuGroups) {
    const tPos = (v?: string) => (v ? tdStatic(v, locale) : '');
    const spuTiers = `${tPos(group.spuPositions.thailand)}/${tPos(group.spuPositions.philippines)}/${tPos(group.spuPositions.indonesia)}/${tPos(group.spuPositions.malaysia)}/${tPos(group.spuPositions.vietnam)}`;
    const spuUpper = String(group.spu || '').trim().toUpperCase();
    type ExportColorRow = Omit<
      Partial<ColorPositionRow>,
      'thailandStatus' | 'philippinesStatus' | 'indonesiaStatus' | 'malaysiaStatus' | 'vietnamStatus'
    > & {
      color: string;
      thailandStatus?: string;
      philippinesStatus?: string;
      indonesiaStatus?: string;
      malaysiaStatus?: string;
      vietnamStatus?: string;
      isEliminated?: boolean;
      malayStatus?: string;
    };
    const colors: ExportColorRow[] =
      group.colors.length > 0 ? group.colors : [{
      color: '全款通用',
      thailand: group.spuPositions.thailand,
      philippines: group.spuPositions.philippines,
      indonesia: group.spuPositions.indonesia,
      malaysia: group.spuPositions.malaysia,
      vietnam: group.spuPositions.vietnam,
      thailandStatus: '',
      philippinesStatus: '',
      indonesiaStatus: '',
      malaysiaStatus: '',
      vietnamStatus: '',
      productStatus: group.productStatus,
      isEliminated: false,
    }];

    for (const c of colors) {
      const colorName = String(c.color || '').trim();
      const imageUrl = String(
        c.colorImage ||
          group.image ||
          spuColorImageMap.get(`${spuUpper}|${colorName.toUpperCase()}`) ||
          spuImageMap.get(spuUpper) ||
          '',
      ).trim();
      const catPart = group.category ? tdStatic(group.category, locale) : '';
      const leafPart = group.leafCategory ? tdStatic(group.leafCategory, locale) : '';
      const formattedCategory = `${catPart} / ${leafPart}`.replace(/^ \/ | \/ $/g, '');
      const displayColor = colorName === '全款通用'
        ? tStatic('全款通用', 'Style-wide', locale)
        : (colorName ? tdStatic(colorName, locale) : '');

      flatRows.push({
        imageUrl,
        rowObj: {
          spu: group.spu,
          category: formattedCategory,
          productStatus: tdStatic(c.productStatus || group.productStatus || '在售', locale),
          spuTiers,
          color: displayColor,
          image: '',
          thaiStatus: tPos(c.thailandStatus),
          philStatus: tPos(c.philippinesStatus),
          indoStatus: tPos(c.indonesiaStatus),
          malayStatus: tPos(c.malayStatus || c.malaysiaStatus),
          vietnamStatus: tPos(c.vietnamStatus),
          effThai: tPos(c.thailand),
          effPhil: tPos(c.philippines),
          effIndo: tPos(c.indonesia),
          effMalay: tPos(c.malaysia),
          effVietnam: tPos(c.vietnam),
          sales30d: c.sales30d ?? group.sales30d ?? 0,
          isEliminated: Boolean(c.isEliminated) || Boolean(c.hasEliminated) || group.hasEliminated
            ? tStatic('是', 'Yes', locale)
            : tStatic('否', 'No', locale),
        },
      });
    }
  }

  await prefetchImageUrls(
    flatRows.map((r) => r.imageUrl),
    {
      resolution,
      imagePool,
      tableName: TABLE_CONFIGS.styleColorPosition.name,
      stageLabel: TABLE_CONFIGS.styleColorPosition.name,
      onProgress,
    },
  );

  const ExcelJS = await getExcel();
  const wb: Workbook = new ExcelJS.Workbook();
  wb.creator = tStatic('AetherStep OpsGrid 每日库存智能决策系统', 'AetherStep OpsGrid Inventory Intelligence Workbench', locale);
  wb.created = new Date();
  const ws: Worksheet = wb.addWorksheet(tStatic('各站点款式定位矩阵', 'Site Positioning Matrix', locale));
  const mediaMgr = new WorkbookMediaManager(wb, imagePool, resolution);
  const dataFont = getDataFont(locale);

  const headers = [
    tStatic('新商品款号 (SPU)', 'Style (SPU)', locale),
    tStatic('款式品类', 'Category', locale),
    tStatic('商品状态', 'Product Status', locale),
    tStatic('SPU款级定位(泰/菲/印/马/越)', 'SPU Tier (TH/PH/ID/MY/VN)', locale),
    tStatic('颜色 (SKC)', 'Color (SKC)', locale),
    tStatic('商品图', 'Image', locale),
    tStatic('泰国产品定位', 'Thailand Positioning', locale),
    tStatic('菲律宾产品定位', 'Philippines Positioning', locale),
    tStatic('印尼产品定位', 'Indonesia Positioning', locale),
    tStatic('马来产品定位', 'Malaysia Positioning', locale),
    tStatic('越南产品定位', 'Vietnam Positioning', locale),
    tStatic('有效泰国定位', 'Effective TH Tier', locale),
    tStatic('有效菲律宾定位', 'Effective PH Tier', locale),
    tStatic('有效印尼定位', 'Effective ID Tier', locale),
    tStatic('有效马来定位', 'Effective MY Tier', locale),
    tStatic('有效越南定位', 'Effective VN Tier', locale),
    tStatic('近30天销量(件)', '30d Sales (pcs)', locale),
    tStatic('是否包含淘汰', 'Has Weed-Out', locale),
  ];

  ws.columns = [
    { header: headers[0], key: 'spu', width: 18 },
    { header: headers[1], key: 'category', width: 22 },
    { header: headers[2], key: 'productStatus', width: 14 },
    { header: headers[3], key: 'spuTiers', width: 26 },
    { header: headers[4], key: 'color', width: 14 },
    { header: headers[5], key: 'image', width: 15 },
    { header: headers[6], key: 'thaiStatus', width: 16 },
    { header: headers[7], key: 'philStatus', width: 16 },
    { header: headers[8], key: 'indoStatus', width: 16 },
    { header: headers[9], key: 'malayStatus', width: 16 },
    { header: headers[10], key: 'vietnamStatus', width: 16 },
    { header: headers[11], key: 'effThai', width: 15 },
    { header: headers[12], key: 'effPhil', width: 15 },
    { header: headers[13], key: 'effIndo', width: 15 },
    { header: headers[14], key: 'effMalay', width: 15 },
    { header: headers[15], key: 'effVietnam', width: 15 },
    { header: headers[16], key: 'sales30d', width: 16 },
    { header: headers[17], key: 'isEliminated', width: 14 },
  ];

  styleHeaderRow(ws.getRow(1), headers.length, locale);

  for (let idx = 0; idx < flatRows.length; idx++) {
    const item = flatRows[idx];
    const rowNumber = idx + 2;
    const added = ws.addRow(item.rowObj);
    added.height = resolution === 'none' ? 20 : 70;
    added.font = dataFont;
    added.eachCell((cell, colNum) => {
      cell.border = BORDER_THIN;
      if (colNum === 17) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }
    });

    if (resolution !== 'none' && item.imageUrl && !imagePool.isAborted()) {
      await mediaMgr.embedImage(item.imageUrl, ws, 6, rowNumber, 62, 62);
    }
  }

  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const filename = locale === 'en'
    ? `AetherStep_OpsGrid_Site_Positioning_${dateStr}.xlsx`
    : `AetherStep_OpsGrid_款式定位维护表_${dateStr}.xlsx`;
  await triggerDownload(
    wb,
    filename,
    onProgress,
    TABLE_CONFIGS.styleColorPosition.name,
    locale,
  );
}

/**
 * 导出分货比例维护表
 */
export async function exportReorderAllocationExcel(
  items: Item[] = [],
  options: {
    dateStr?: string;
    country?: string;
    resolution?: ResolutionTier;
    imagePool?: ImageCompressionPool;
    allSheetItems?: Item[];
    onProgress?: (info: ExportProgressInfo) => void;
  } = {},
): Promise<void> {
  const {
    dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, ''),
    country,
    resolution = 'formula',
    imagePool = new ImageCompressionPool(),
    allSheetItems = items,
    onProgress,
  } = options;
  const locale = getActiveLocale();

  onProgress?.({
    stage: tStatic('正在读取分货维护与尺码曲线数据...', 'Loading allocation ratios & size curve data...', locale),
    current: 15,
    total: 100,
    currentTable: TABLE_CONFIGS.reorderAllocation.name,
  });

  let maintenanceData: any = { curves: [], colors: [], review: null };
  try {
    maintenanceData = await loadAllocationMaintenanceData();
  } catch (err) {
    logger?.warn?.('Failed to load allocation maintenance data for export', err);
  }
  const savedOverrides = buildMaintenanceAllocationOverrides(
    items,
    maintenanceData.curves,
    maintenanceData.colors,
  );

  const normalizedTargetCountry =
    country && country !== 'all' && country !== 'summary'
      ? normalizeDecisionCountry(country)?.name
      : undefined;
  const countriesToExport: DecisionCountryName[] =
    normalizedTargetCountry && (ALLOCATION_COUNTRIES as readonly string[]).includes(normalizedTargetCountry)
      ? [normalizedTargetCountry]
      : [...ALLOCATION_COUNTRIES];

  const { spuImageMap, spuColorImageMap } = buildItemImageLookup(
    allSheetItems.length > 0 ? allSheetItems : items,
  );

  const exportRows: Array<{ rowObj: Record<string, any>; imageUrl: string }> = [];
  for (const cName of countriesToExport) {
    const groups = buildSpuAllocationGroups(items, cName, savedOverrides, {});
    for (const g of groups) {
      const spuUpper = String(g.spu || '').trim().toUpperCase();
      const colorMap = new Map<string, any[]>();
      for (const sku of g.skus) {
        const col = sku.color || '默认色';
        if (!colorMap.has(col)) colorMap.set(col, []);
        colorMap.get(col)!.push(sku);
      }
      const colorGroups = Array.from(colorMap.entries()).map(([colorName, colorSkus]) => ({
        colorName,
        skus: colorSkus,
      }));
      const metrics = calculateSpuColorMetrics(colorGroups, g.totalWeightedDailySales || 0);

      for (let idx = 0; idx < colorGroups.length; idx++) {
        const cg = colorGroups[idx];
        const m: Partial<SpuColorMetricItem> & { weightedDailySales?: number } = metrics[idx] ?? {};
        const available = cg.skus.reduce((sum: number, s: any) => sum + (s.availableStock || 0), 0);
        const inTransit = cg.skus.reduce((sum: number, s: any) => sum + (s.inTransitStock || 0), 0);
        const s90 = cg.skus.reduce((sum: number, s: any) => sum + (s.sales90d || 0), 0);
        const skuColorImg = cg.skus
          .map((s: any) => String(s.colorImage || '').trim())
          .find((u: string) => Boolean(u));
        const imageUrl = String(
          skuColorImg ||
            g.image ||
            spuColorImageMap.get(`${spuUpper}|${cg.colorName.trim().toUpperCase()}`) ||
            spuImageMap.get(spuUpper) ||
            '',
        ).trim();

        exportRows.push({
          imageUrl,
          rowObj: {
            country: translateCountryScope(cName, locale),
            spu: g.spu,
            color: cg.colorName === '默认色' ? tStatic('默认色', 'Default Color', locale) : tdStatic(cg.colorName, locale),
            image: '',
            category: g.category ? tdStatic(g.category, locale) : '',
            confirmedRatio: m.confirmedRatio != null ? `${(m.confirmedRatio * 100).toFixed(1)}%` : tStatic('自动', 'Auto', locale),
            refRatio7d: m.colorRatio7d != null && m.hasReference7d ? `${(m.colorRatio7d * 100).toFixed(1)}%` : '-',
            refRatio30d: m.colorRatio30d != null && m.hasReference30d ? `${(m.colorRatio30d * 100).toFixed(1)}%` : '-',
            refRatio90d: m.colorRatio90d != null && m.hasReference90d ? `${(m.colorRatio90d * 100).toFixed(1)}%` : '-',
            dailySales30d: Number((m.weightedDailySales || 0).toFixed(2)),
            dailySales90d: Number((s90 / 90).toFixed(2)),
            availableStock: available,
            inTransitStock: inTransit,
            spuPosition: g.spuPosition ? tdStatic(g.spuPosition, locale) : '',
            productPosition: cg.skus[0]?.productPosition ? tdStatic(cg.skus[0].productPosition, locale) : '',
            status: m.isObsolete ? tStatic('已淘汰', 'Obsolete', locale) : tStatic('在售', 'On Sale', locale),
          },
        });
      }
    }
  }

  await prefetchImageUrls(
    exportRows.map((r) => r.imageUrl),
    {
      resolution,
      imagePool,
      tableName: TABLE_CONFIGS.reorderAllocation.name,
      stageLabel: TABLE_CONFIGS.reorderAllocation.name,
      onProgress,
    },
  );

  const ExcelJS = await getExcel();
  const wb: Workbook = new ExcelJS.Workbook();
  wb.creator = tStatic('AetherStep OpsGrid 每日库存智能决策系统', 'AetherStep OpsGrid Inventory Intelligence Workbench', locale);
  wb.created = new Date();
  const ws: Worksheet = wb.addWorksheet(tStatic('款色分货比例维护', 'Color Allocation Ratios', locale));
  const mediaMgr = new WorkbookMediaManager(wb, imagePool, resolution);
  const dataFont = getDataFont(locale);

  const headers = [
    tStatic('销售国家', 'Site / Country', locale),
    tStatic('款号 (SPU)', 'Style (SPU)', locale),
    tStatic('颜色 (SKC)', 'Color (SKC)', locale),
    tStatic('商品图', 'Image', locale),
    tStatic('品类', 'Category', locale),
    tStatic('确认比例', 'Confirmed Ratio', locale),
    tStatic('7d参考比例', '7d Ref Ratio', locale),
    tStatic('30d参考比例', '30d Ref Ratio', locale),
    tStatic('90d参考比例', '90d Ref Ratio', locale),
    tStatic('30d日均销量', '30d Daily Sales', locale),
    tStatic('90d日均销量', '90d Daily Sales', locale),
    tStatic('可用库存', 'Available Stock', locale),
    tStatic('在途库存', 'In-Transit Stock', locale),
    tStatic('款式定位', 'SPU Tier', locale),
    tStatic('产品定位', 'Product Tier', locale),
    tStatic('状态', 'Status', locale),
  ];

  ws.columns = [
    { header: headers[0], key: 'country', width: 14 },
    { header: headers[1], key: 'spu', width: 18 },
    { header: headers[2], key: 'color', width: 14 },
    { header: headers[3], key: 'image', width: 15 },
    { header: headers[4], key: 'category', width: 18 },
    { header: headers[5], key: 'confirmedRatio', width: 15 },
    { header: headers[6], key: 'refRatio7d', width: 14 },
    { header: headers[7], key: 'refRatio30d', width: 14 },
    { header: headers[8], key: 'refRatio90d', width: 14 },
    { header: headers[9], key: 'dailySales30d', width: 15 },
    { header: headers[10], key: 'dailySales90d', width: 15 },
    { header: headers[11], key: 'availableStock', width: 14 },
    { header: headers[12], key: 'inTransitStock', width: 14 },
    { header: headers[13], key: 'spuPosition', width: 14 },
    { header: headers[14], key: 'productPosition', width: 14 },
    { header: headers[15], key: 'status', width: 12 },
  ];

  styleHeaderRow(ws.getRow(1), headers.length, locale);
  const numericColumnKeys = new Set([
    'confirmedRatio',
    'refRatio7d',
    'refRatio30d',
    'refRatio90d',
    'dailySales30d',
    'dailySales90d',
    'availableStock',
    'inTransitStock',
  ]);

  for (let idx = 0; idx < exportRows.length; idx++) {
    const rowData = exportRows[idx];
    const rowNumber = idx + 2;
    const added = ws.addRow(rowData.rowObj);
    added.height = resolution === 'none' ? 20 : 70;
    added.font = dataFont;
    added.eachCell((cell, colNum) => {
      cell.border = BORDER_THIN;
      const colKey = ws.columns[colNum - 1]?.key;
      if (colKey && numericColumnKeys.has(colKey)) {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      }
    });

    if (resolution !== 'none' && rowData.imageUrl && !imagePool.isAborted()) {
      await mediaMgr.embedImage(rowData.imageUrl, ws, 4, rowNumber, 62, 62);
    }
  }
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  // 第二工作表：各站点尺码曲线模板
  if (maintenanceData.curves && maintenanceData.curves.length > 0) {
    const wsCurves = wb.addWorksheet(tStatic('尺码模板曲线', 'Size Curve Templates', locale));
    const curveHeaders = [
      tStatic('销售国家', 'Site / Country', locale),
      tStatic('品类', 'Category', locale),
      tStatic('模板名称', 'Template Name', locale),
      tStatic('尺码列表', 'Size List', locale),
      tStatic('各尺码基准权重 (占比)', 'Base Size Weights (Share)', locale),
    ];
    wsCurves.columns = [
      { header: curveHeaders[0], key: 'country', width: 14 },
      { header: curveHeaders[1], key: 'category', width: 18 },
      { header: curveHeaders[2], key: 'name', width: 22 },
      { header: curveHeaders[3], key: 'sizes', width: 24 },
      { header: curveHeaders[4], key: 'distribution', width: 40 },
    ];
    styleHeaderRow(wsCurves.getRow(1), curveHeaders.length, locale);

    for (const preset of maintenanceData.curves) {
      for (const tpl of preset.templates || []) {
        const distStr = Object.entries(tpl.weights || {})
          .map(([sz, w]) => `${sz}: ${((Number(w) || 0) * 100).toFixed(1)}%`)
          .join(', ');
        const added = wsCurves.addRow({
          country: preset.country ? translateCountryScope(preset.country, locale) : '',
          category: tpl.category ? tdStatic(tpl.category, locale) : '',
          name: tpl.templateName ? tdStatic(tpl.templateName, locale) : '',
          sizes: (tpl.sizes || []).join('/'),
          distribution: distStr,
        });
        added.height = 20;
        added.font = dataFont;
        added.eachCell((cell) => {
          cell.border = BORDER_THIN;
          cell.alignment = { vertical: 'middle', horizontal: 'left' };
        });
      }
    }
    wsCurves.views = [{ state: 'frozen', ySplit: 1 }];
  }

  const filename = locale === 'en'
    ? `AetherStep_OpsGrid_Allocation_Ratios_${dateStr}.xlsx`
    : `AetherStep_OpsGrid_分货比例维护表_${dateStr}.xlsx`;
  await triggerDownload(
    wb,
    filename,
    onProgress,
    TABLE_CONFIGS.reorderAllocation.name,
    locale,
  );
}

/**
 * 批量导出主入口函数
 */
export async function executeInventoryExport(
  options: ExportOptions,
): Promise<{ success: boolean; error?: string }> {
  // 图片预取可能跨越快照切换，整个导出固定使用启动时版本。
  const snapshotVersion = options.snapshotVersion || getPipelineSnapshotVersion();
  const locale = getActiveLocale();
  const {
    tables,
    resolution,
    countryScope,
    scopeLabel,
    items,
    allSheetItems = items,
    dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, ''),
    imagePool: externalImagePool,
    onProgress,
  } = options;

  if (!tables.length) {
    return {
      success: false,
      error: tStatic('请至少选择一张要导出的表格', 'Please select at least one table to export', locale),
    };
  }

  const imagePool = externalImagePool || new ImageCompressionPool();
  try {
    // 全局图片预取阶段（仅在用户选择有图模式且未被主动跳过时执行）
    if (resolution !== 'none' && resolution !== 'formula' && !imagePool.isAborted()) {
      const globalUrls = new Set<string>();
      // 仅从当前导出实际需要消费的数据集提取图片，消除冗余拉取
      for (const it of items) {
        const img = resolveItemImageUrl(it);
        if (img && img.startsWith('http')) globalUrls.add(img);
      }

      const allList = Array.from(globalUrls);
      if (allList.length > 0) {
        // 批量将本地 IndexedDB 已有持久化缓存载入内存，极大加速后续并发命中
        let cachedCount = 0;
        try {
          const dbHits = await getBatchImagesFromDb(allList);
          cachedCount = dbHits.size;
          for (const [u, record] of dbHits.entries()) {
            if (!isValidImageBase64(record?.base64)) continue;
            const resObj = {
              base64: record.base64,
              width: record.width || 0,
              height: record.height || 0,
            };
            imagePool.setCache('original:' + u, resObj);
            imagePool.setCache(resolution + ':' + u, resObj);
            imagePool.setCache('thumb:' + u, resObj);
          }
        } catch {
          // 缓存预加载失败时忽略，继续在线拉取
        }

        const hasUncached = cachedCount < allList.length;
        let globalLoaded = 0;
        await runConcurrent(
          allList,
          imagePool.recommendedConcurrency(resolution),
          async (url) => {
            await imagePool.getImage(url, resolution);
            globalLoaded++;
            if (globalLoaded % 10 === 0 || globalLoaded === allList.length) {
              onProgress?.({
                stage: hasUncached
                  ? tfStatic(
                      '首次导出需下载并缓存图片较慢 ({loaded}/{total})',
                      'Downloading and caching product images for first export ({loaded}/{total})',
                      { loaded: globalLoaded, total: allList.length },
                      locale,
                    )
                  : tfStatic(
                      '正在读取本地图片缓存 ({loaded}/{total})',
                      'Loading cached local images ({loaded}/{total})',
                      { loaded: globalLoaded, total: allList.length },
                      locale,
                    ),
                current: Math.min(95, Math.round((globalLoaded / allList.length) * 80)),
                total: 100,
                currentTable: tStatic('预热图片缓存', 'Warming up image cache', locale),
              });
            }
          },
          () => imagePool.isAborted(),
        );
      }
    }

    for (let i = 0; i < tables.length; i++) {
      const tableKey = tables[i];
      const tableConfig = TABLE_CONFIGS[tableKey];

      const tableProgress = (info: ExportProgressInfo) => {
        if (!onProgress) return;
        const subRatio = info.total > 0 ? Math.min(1, Math.max(0, info.current / info.total)) : 0;
        const overallPercent = Math.min(99, Math.round(((i + subRatio * 0.95) / tables.length) * 100));
        onProgress({
          stage: info.stage,
          current: overallPercent,
          total: 100,
          currentTable: tableConfig.name,
        });
      };

      tableProgress({
        stage: tfStatic(
          '正在准备导出第 {index}/{total} 张表：【{name}】',
          'Preparing table {index}/{total}: [{name}]',
          { index: i + 1, total: tables.length, name: tableConfig.name },
          locale,
        ),
        current: 0,
        total: 100,
        currentTable: tableConfig.name,
      });

      switch (tableKey) {
        case 'spuAnalysis':
          await exportSpuAnalysisExcel(items, {
            countryScope,
            scopeLabel,
            resolution,
            imagePool,
            dateStr,
            onProgress: tableProgress,
          });
          break;
        case 'wideTable':
          await exportWideTableExcel(items, {
            resolution,
            imagePool,
            dateStr,
            onProgress: tableProgress,
          });
          break;
        case 'inTransit':
          await exportInTransitExcel(items, {
            snapshotVersion,
            countryScope,
            scopeLabel,
            resolution,
            imagePool,
            dateStr,
            allSheetItems,
            onProgress: tableProgress,
          });
          break;
        case 'purchase':
          await exportPurchaseExcel(items, {
            snapshotVersion,
            resolution,
            imagePool,
            dateStr,
            allSheetItems,
            onProgress: tableProgress,
          });
          break;
        case 'targetMonthly':
          await exportTargetMonthlyExcel(items, {
            dateStr,
            resolution,
            imagePool,
            allSheetItems,
            onProgress: tableProgress,
          });
          break;
        case 'styleColorPosition':
          await exportStylePositionExcel(items, {
            dateStr,
            countryScope,
            resolution,
            imagePool,
            allSheetItems,
            onProgress: tableProgress,
          });
          break;
        case 'reorderAllocation':
          await exportReorderAllocationExcel(items, {
            dateStr,
            country: countryScope === 'summary' ? 'summary' : countryScope,
            resolution,
            imagePool,
            allSheetItems,
            onProgress: tableProgress,
          });
          break;
      }
    }

    onProgress?.({
      stage: tStatic('所有选定表格已导出完成！', 'All selected workbooks exported!', locale),
      current: 100,
      total: 100,
    });
    return { success: true };
  } catch (err: unknown) {
    const rawErr = err instanceof Error ? err.message : '';
    return {
      success: false,
      error: (rawErr ? tdStatic(rawErr, locale) : '') || tStatic('导出过程中出现意外错误', 'An unexpected error occurred during export', locale),
    };
  }
}
