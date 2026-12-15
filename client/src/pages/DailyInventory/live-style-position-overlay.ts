import {
  normalizeSkuPositionStatus,
  normalizeSpuPositionTier,
} from '@shared/daily-inventory-v2';
import type { SnapshotManifest } from '@shared/api.interface';
import type { Item, Sheet } from './types';
import type { StyleColorPositionItem, StylePositionCacheMeta } from './style-position-service';

export interface LiveStylePositionState {
  positions: Record<string, StyleColorPositionItem>;
  meta: StylePositionCacheMeta | null;
  confirmedVersion?: string;
}

export interface SnapshotLocationMeta {
  version: string;
  count?: number;
  updatedAt: string | null;
  updatedAtMs: number;
}

type CountryKey = 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam';

const COUNTRY_OVERLAY_FIELDS: ReadonlyArray<{
  spuProp: `${CountryKey}Spu`;
  skuProp: `${CountryKey}Sku`;
  spuCell: string;
  productCell: string;
  skuCell: string;
}> = [
  {
    spuProp: 'thailandSpu',
    skuProp: 'thailandSku',
    spuCell: 'thaiSpuPosition',
    productCell: 'thaiProductPosition',
    skuCell: 'thaiSkuPosition',
  },
  {
    spuProp: 'philippinesSpu',
    skuProp: 'philippinesSku',
    spuCell: 'philippinesSpuPosition',
    productCell: 'philippinesProductPosition',
    skuCell: 'philippinesSkuPosition',
  },
  {
    spuProp: 'indonesiaSpu',
    skuProp: 'indonesiaSku',
    spuCell: 'idSpuPosition',
    productCell: 'idProductPosition',
    skuCell: 'idSkuPosition',
  },
  {
    spuProp: 'malaysiaSpu',
    skuProp: 'malaysiaSku',
    spuCell: 'malaysiaSpuPosition',
    productCell: 'malaysiaProductPosition',
    skuCell: 'malaysiaSkuPosition',
  },
  {
    spuProp: 'vietnamSpu',
    skuProp: 'vietnamSku',
    spuCell: 'vietnamSpuPosition',
    productCell: 'vietnamProductPosition',
    skuCell: 'vietnamSkuPosition',
  },
];

function cleanText(value: unknown): string {
  return String(value ?? '').trim();
}

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const trimmed = cleanText(value);
    if (trimmed) return trimmed;
  }
  return null;
}

/**
 * 解析快照生成时内置的 `location` 来源版本；
 * `source.version` 末尾带 checksum，需提取 count 与 ISO 时间戳拼出与服务端摘要一致的 `count:iso`。
 */
export function resolveSnapshotLocationMeta(
  manifest?: SnapshotManifest,
): SnapshotLocationMeta | null {
  const source = manifest?.sources?.find((item) => item.key === 'location');
  if (!source) return null;

  let count =
    typeof source.recordCount === 'number' && Number.isFinite(source.recordCount)
      ? Math.trunc(source.recordCount)
      : undefined;
  if (count === undefined && typeof source.version === 'string') {
    const match = /^(\d+):/.exec(source.version.trim());
    if (match) {
      count = Number(match[1]);
    }
  }

  let updatedAt: string | null = null;
  let updatedAtMs = 0;
  if (source.updatedAt) {
    const parsed = Date.parse(source.updatedAt);
    if (Number.isFinite(parsed)) {
      updatedAtMs = parsed;
      updatedAt = new Date(parsed).toISOString();
    }
  }

  if (count === undefined && !updatedAt) return null;
  const version =
    count !== undefined ? `${count}:${updatedAt || 'none'}` : `unknown:${updatedAt || 'none'}`;
  return { version, count, updatedAt, updatedAtMs };
}

function parseVersionUpdatedAtMs(version?: string): number | null {
  if (!version) return null;
  const idx = version.indexOf(':');
  if (idx < 0) return null;
  const rawTs = version.slice(idx + 1).trim();
  if (!rawTs || rawTs === 'none') return null;
  const ms = Date.parse(rawTs);
  return Number.isFinite(ms) ? ms : null;
}

export function shouldApplyLiveStylePositions(
  manifest: SnapshotManifest | undefined,
  live: LiveStylePositionState | null,
): boolean {
  const meta = live?.meta;
  if (!meta) return false;
  const snapshotLoc = resolveSnapshotLocationMeta(manifest);
  if (meta.version === snapshotLoc?.version) return false;
  if (meta.version === live.confirmedVersion) return true;

  const generatedAtMs = manifest?.generatedAt ? Date.parse(manifest.generatedAt) : NaN;
  // 响应完成时间无法证明查询读取了较新的数据。
  const readAfterSnapshot = meta.serverReadStartedAtMs !== undefined && meta.serverReadStartedAtMs > generatedAtMs;

  if (live.confirmedVersion) {
    if (snapshotLoc?.version === live.confirmedVersion) {
      // 删除最近更新的一行会使剩余行的最大更新时间回退，回读可先于清单刷新。
      return readAfterSnapshot || meta.updatedAtMs > snapshotLoc.updatedAtMs;
    }
    const confirmedUpdatedAtMs = parseVersionUpdatedAtMs(live.confirmedVersion);
    if (confirmedUpdatedAtMs !== null && meta.updatedAtMs <= confirmedUpdatedAtMs) {
      return false;
    }
  }

  return readAfterSnapshot || meta.updatedAtMs > (snapshotLoc?.updatedAtMs ?? generatedAtMs);
}

interface OverlayIndices {
  bySku: Map<string, StyleColorPositionItem>;
  byStyleColor: Map<string, StyleColorPositionItem>;
  bySpu: Map<string, StyleColorPositionItem>;
}

function buildOverlayIndices(positions: Record<string, StyleColorPositionItem>): OverlayIndices {
  const bySku = new Map<string, StyleColorPositionItem>();
  const byStyleColor = new Map<string, StyleColorPositionItem>();
  const bySpu = new Map<string, StyleColorPositionItem>();

  for (const [mapKey, entry] of Object.entries(positions)) {
    if (!entry || mapKey !== entry.key) continue;
    const sku = cleanText(entry.sku).toUpperCase();
    const spu = cleanText(entry.spu).toUpperCase();
    const color = cleanText(entry.color).toUpperCase();
    if (sku) {
      bySku.set(sku, entry);
    } else if (spu && color) {
      byStyleColor.set(JSON.stringify([spu, color]), entry);
    } else if (spu) {
      bySpu.set(spu, entry);
    }
  }
  return { bySku, byStyleColor, bySpu };
}

/**
 * 在首页叠加实时定位。按实际记录层级继承产品定位，停售状态按精确 SKU 生效。
 */
export function applyLiveStylePositionsToSheet(
  sheet: Sheet | undefined,
  manifest: SnapshotManifest | undefined,
  live: LiveStylePositionState | null,
): Sheet | undefined {
  if (!sheet || !Array.isArray(sheet.items) || sheet.items.length === 0) return sheet;
  if (!live || !shouldApplyLiveStylePositions(manifest, live)) return sheet;

  const { bySku, byStyleColor, bySpu } = buildOverlayIndices(live.positions);
  let changed = false;

  const nextItems = sheet.items.map((item) => {
    const cells = item.cells;
    if (!cells) return item;
    const sku = cleanText(cells.skuCode || cells.sku).toUpperCase();
    const spu = cleanText(cells.appSpu || cells.spu || (sku ? sku.split('-')[0] : '')).toUpperCase();
    const color = cleanText(cells.color || cells.colorName || cells.skuColor).toUpperCase();

    const skuRow = sku ? bySku.get(sku) : undefined;
    const colorRow = spu && color ? byStyleColor.get(JSON.stringify([spu, color])) : undefined;
    const spuRow = spu ? bySpu.get(spu) : undefined;

    let itemChanged = false;
    let nextCells: Item['cells'] | null = null;

    for (const { spuProp, skuProp, spuCell, productCell, skuCell } of COUNTRY_OVERLAY_FIELDS) {
      const rawSpu = firstNonEmpty(skuRow?.[spuProp], colorRow?.[spuProp], spuRow?.[spuProp]);
      const normSpu = rawSpu ? normalizeSpuPositionTier(rawSpu) : null;
      const nextSpuValue = !normSpu || normSpu === '未找到' ? '-' : normSpu;

      const rawSku = firstNonEmpty(skuRow?.[skuProp], colorRow?.[skuProp]);
      const normSku = rawSku ? normalizeSkuPositionStatus(rawSku) : null;
      const isObsolete = normSpu === '淘汰' || normSku === '淘汰';
      const nextSkuValue =
        normSku && normSku !== '未标注'
          ? normSku
          : isObsolete
            ? '淘汰'
            : '-';

      if (
        cells[spuCell] !== nextSpuValue ||
        cells[productCell] !== nextSkuValue ||
        cells[skuCell] !== nextSkuValue
      ) {
        if (!nextCells) nextCells = { ...cells };
        nextCells[spuCell] = nextSpuValue;
        nextCells[productCell] = nextSkuValue;
        nextCells[skuCell] = nextSkuValue;
        itemChanged = true;
      }
    }

    // productStatus 严格按精确 SKU 隔离，不从颜色或款级继承，未命中精确 SKU 回落为 null（在售）
    const rawStatus = skuRow ? cleanText(skuRow.productStatus) : '';
    const nextProductStatus = rawStatus === '停售' ? '停售' : null;
    if ((cells.productStatus ?? null) !== nextProductStatus) {
      if (!nextCells) nextCells = { ...cells };
      (nextCells as Record<string, string | number | null>).productStatus = nextProductStatus;
      itemChanged = true;
    }

    if (!itemChanged || !nextCells) return item;
    changed = true;
    return { ...item, cells: nextCells };
  });

  return changed ? { ...sheet, items: nextItems } : sheet;
}
