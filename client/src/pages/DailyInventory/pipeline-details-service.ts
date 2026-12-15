import { tStatic } from '@/i18n';
import {
  getInventoryErrorMessage,
  getInventoryHttpErrorResponse,
  readInventoryGet,
} from './inventory-session-read';
import { isSnapshotVersionCompatible, type PipelineDetailsDto, type PipelineDetailsSection } from '@shared/api.interface';
import type {
  Table4InTransitItem,
  Table5APurchaseSummaryItem,
  Table5BPurchaseDetailItem,
} from '@shared/daily-inventory-v3-assembler';
export {
  isPlannedInTransitBatch,
  getItemDisplayInTransitQty,
  isVisibleInTransitBatch,
  resolveInTransitLogisticsStatus,
  extractDateFromOrderNo,
  resolveInTransitBatchEffectiveDate,
  compareInTransitBatches,
} from '@shared/daily-inventory-v3-assembler';
const cache = new Map<string, { data: PipelineDetailsDto; timestamp: number }>();
const inFlight = new Map<string, Promise<PipelineDetailsDto>>();
const CACHE_TTL_MS = 15_000;
const MAX_CACHE_ENTRIES = 32;
let currentVersion = '';
let cacheGeneration = 0;
const listeners = new Set<() => void>();
export const getPipelineSnapshotVersion = () => currentVersion;
export const subscribePipelineSnapshotVersion = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export function setPipelineSnapshotVersion(version: string): void {
  if (version === currentVersion) return;
  clearPipelineDetailsCache();
  currentVersion = version;
  listeners.forEach((listener) => listener());
}

/** 清除在途与采购流水客户端缓存（在快照切换、手动刷新时调用） */
export function clearPipelineDetailsCache(): void {
  cacheGeneration += 1;
  cache.clear();
  inFlight.clear();
}

const PIPELINE_STALE_ERRORS = {
  404: { code: 'SNAPSHOT_VERSION_NOT_READY', message: '该版本的详情不可用，请刷新快照。' },
  409: { code: 'SNAPSHOT_VERSION_MISMATCH', message: '详情版本不匹配，请刷新快照。' },
};

export function isPipelineSnapshotStaleError(error: unknown): boolean {
  const response = getInventoryHttpErrorResponse(error);
  if (response?.status !== 404 && response?.status !== 409) return false;
  const { data } = response;
  const expected = PIPELINE_STALE_ERRORS[response.status];
  if (data && typeof data === 'object') {
    const envelope = data as { code?: unknown; error?: { code?: unknown; details?: unknown } };
    if (envelope.code === expected.code || envelope.error?.code === expected.code) return true;
    if (typeof envelope.error?.details === 'string') {
      try {
        if ((JSON.parse(envelope.error.details) as { code?: unknown } | null)?.code === expected.code) return true;
      } catch {
        // 旧版异常详情可能是纯文本，继续核对其固定文案。
      }
    }
  }
  return getInventoryErrorMessage(data) === expected.message;
}

export async function fetchPipelineDetails(params?: {
  sku?: string;
  spu?: string;
  version?: string;
  section?: PipelineDetailsSection;
}): Promise<PipelineDetailsDto> {
  const version = params?.version || currentVersion;
  if (!version) throw new Error(tStatic('尚未安装快照，无法读取详情。', 'No snapshot loaded; unable to read pipeline details.'));
  const generation = cacheGeneration;
  const key = JSON.stringify([version, params?.section, params?.sku?.trim().toUpperCase(), params?.spu?.trim().toUpperCase()]);
  const cached = cache.get(key);
  // 全量详情来自不可变快照投影；切换快照或显式刷新时统一失效。
  if (cached && ((!params?.sku && !params?.spu) || Date.now() - cached.timestamp < CACHE_TTL_MS)) {
    cache.delete(key);
    cache.set(key, cached);
    return cached.data;
  }

  const existingPromise = inFlight.get(key);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = (async () => {
    try {
      const query = new URLSearchParams();
      if (params?.sku) query.set('sku', params.sku);
      if (params?.spu) query.set('spu', params.spu);
      query.set('version', version);
      if (params?.section) query.set('section', params.section);

      const payload = await readInventoryGet<PipelineDetailsDto>(`/api/daily-inventory/pipeline-details?${query}`);
      if (
        typeof payload.version !== 'string' ||
        !isSnapshotVersionCompatible(version, payload.version) ||
        (version.includes('@') && payload.version.includes('@') && payload.version !== version)
      ) {
        throw new Error(tStatic('详情版本不匹配，请刷新快照。', 'Pipeline details version mismatch; please refresh the snapshot.'));
      }
      const data: PipelineDetailsDto = {
        version: payload.version,
        snapshotDate: payload.snapshotDate || null,
        inTransit: payload.inTransit || [],
        purchaseSummary: payload.purchaseSummary || [],
        purchaseDetails: payload.purchaseDetails || [],
      };

      if (generation === cacheGeneration) {
        cache.delete(key);
        cache.set(key, { data, timestamp: Date.now() });
        const oldest = cache.keys().next().value;
        if (cache.size > MAX_CACHE_ENTRIES && oldest !== undefined) cache.delete(oldest);
      }
      return data;
    } finally {
      if (generation === cacheGeneration) inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);
  return promise;
}

/** 让货期跟踪路由的预取和页面消费同一次请求，预取先失败时也不重复读取。 */
export function createDeliveryTrackingPurchaseDetailsLoader() {
  let request: {
    version: string;
    retryAttempt: number;
    promise: Promise<Pick<PipelineDetailsDto, 'purchaseDetails' | 'purchaseSummary'>>;
  } | undefined;

  return (version: string, retryAttempt = 0) => {
    if (!request || request.version !== version || retryAttempt > request.retryAttempt) {
      request = {
        version,
        retryAttempt,
        promise: fetchPipelineDetails({ version, section: 'purchase' }).then(({ purchaseDetails, purchaseSummary }) => ({
          purchaseDetails,
          purchaseSummary,
        })),
      };
    }
    return request.promise;
  };
}

export type { Table4InTransitItem, Table5APurchaseSummaryItem, Table5BPurchaseDetailItem };
