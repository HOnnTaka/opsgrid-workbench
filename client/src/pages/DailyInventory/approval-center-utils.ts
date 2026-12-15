import {
  getActiveLocale,
  tdStatic,
  translateCountryScope,
  tStatic,
  type AppLocale,
} from '@/i18n';
import type {
  InventoryApprovalRequest,
} from '@shared/api.interface';

export interface CountryPositionDiff {
  label: string;
  before: string;
  after: string;
  isChanged: boolean;
  tierKind?: 'weed-out' | 'keep' | 'other';
}

export interface ConfigUpdateParsedDiff {
  spu: string;
  color: string;
  dimensionLabel: string;
  positionDiffs: CountryPositionDiff[];
  statusDiff: { before: string; after: string } | null;
  targetDiff: { before: string | number; after: string | number; unit: string } | null;
  ratioDiff: { before: string; after: string } | null;
  extraParams: Array<{ key: string; value: string }>;
}

export const APPROVAL_COUNTRIES = [
  { key: 'thailand', skuKey: 'thailandSku', spuKey: 'thailandSpu', label: '泰国' },
  { key: 'philippines', skuKey: 'philippinesSku', spuKey: 'philippinesSpu', label: '菲律宾' },
  { key: 'indonesia', skuKey: 'indonesiaSku', spuKey: 'indonesiaSpu', label: '印尼' },
  { key: 'malaysia', skuKey: 'malaysiaSku', spuKey: 'malaysiaSpu', label: '马来' },
  { key: 'vietnam', skuKey: 'vietnamSku', spuKey: 'vietnamSpu', label: '越南' },
] as const;

export function filterApprovalRequests(
  requests: InventoryApprovalRequest[],
  statusFilter: 'all' | 'pending' | 'approved' | 'rejected',
  searchKeyword: string,
): InventoryApprovalRequest[] {
  const keyword = searchKeyword.trim().toLowerCase();
  return requests.filter((item) => {
    if (statusFilter !== 'all' && item.status !== statusFilter) return false;
    if (keyword) {
      const matchTitle = item.title.toLowerCase().includes(keyword);
      const matchRequester = (item.requesterName || item.requester || '')
        .toLowerCase()
        .includes(keyword);
      const matchId = item.id.toLowerCase().includes(keyword);
      if (!matchTitle && !matchRequester && !matchId) return false;
    }
    return true;
  });
}

function formatApprovalSize(size: unknown, locale: AppLocale = getActiveLocale()): string {
  if (!size) return '';
  const str = String(size).trim();
  if (!str) return '';
  const clean = str.replace(/[\s]*码$/, '');
  return locale === 'en' ? `Size ${clean}` : `${clean} 码`;
}

export function parseConfigUpdateItem(
  update: Record<string, any>,
  locale: AppLocale = getActiveLocale(),
): ConfigUpdateParsedDiff {
  const spu = String(update?.spu || update?.styleId || update?.skuCode || '-');
  const isSku = update?.type === 'sku' || Boolean(update?.sku);
  const isSpu = update?.type === 'spu';

  let color = '-';
  if (isSku) {
    const skuCode = String(update?.sku || update?.skuCode || '');
    const rawColorName = String(update?.color || update?.colorName || '');
    const colorName = rawColorName ? tdStatic(rawColorName, locale) : '';
    const sizeName = formatApprovalSize(update?.size, locale);
    if (colorName && skuCode) {
      color = `${colorName} / ${skuCode}${sizeName ? ` (${sizeName})` : ''}`;
    } else if (skuCode) {
      color = `${skuCode}${sizeName ? ` (${sizeName})` : ''}`;
    } else {
      color = colorName || sizeName || '-';
    }
  } else if (isSpu) {
    color = tStatic('款式定位 (全款)', 'Style-wide Positioning', locale);
  } else {
    const rawColor = update?.color || update?.colorName;
    color = rawColor
      ? tdStatic(String(rawColor), locale)
      : (formatApprovalSize(update?.size, locale) || '-');
  }
  const oldPositions = update?.oldPositions || {};
  const unassignedLabel = tStatic('未定位', 'Unassigned', locale);

  // 1. 多国定位对比
  const positionDiffs: CountryPositionDiff[] = APPROVAL_COUNTRIES.map((c) => {
    const afterVal = isSpu
      ? (update?.[c.spuKey] ?? update?.[c.key])
      : (update?.[c.skuKey] ?? update?.[c.key] ?? update?.[c.spuKey]);
    const beforeRaw = isSpu
      ? (oldPositions[c.spuKey] ?? oldPositions[c.key])
      : (oldPositions[c.skuKey] ?? oldPositions[c.key] ?? oldPositions[c.spuKey]);
    const hasAfter = afterVal !== undefined && afterVal !== null && afterVal !== '';
    const hasBefore = isSpu
      ? Boolean(oldPositions[c.spuKey] || oldPositions[c.key])
      : Boolean(oldPositions[c.skuKey] || oldPositions[c.key] || oldPositions[c.spuKey]);
    if (!hasAfter && !hasBefore) {
      return null;
    }
    const rawBefore = beforeRaw ? String(beforeRaw) : '';
    const rawAfter = hasAfter ? String(afterVal) : '';
    const tierKind: CountryPositionDiff['tierKind'] =
      rawAfter === '淘汰' ? 'weed-out' : rawAfter === '保留' ? 'keep' : 'other';
    return {
      label: translateCountryScope(c.label, locale),
      before: rawBefore ? tdStatic(rawBefore, locale) : unassignedLabel,
      after: rawAfter ? tdStatic(rawAfter, locale) : unassignedLabel,
      isChanged: rawBefore !== rawAfter,
      tierKind,
    };
  }).filter(Boolean) as CountryPositionDiff[];

  // 2. 商品状态对比（在售 / 淘汰等）
  const statusDiff = update?.productStatus
    ? {
        before: tdStatic(String(update.oldProductStatus || '在售'), locale),
        after: tdStatic(String(update.productStatus), locale),
      }
    : null;

  // 3. 目标销量对比
  const targetDiff =
    update?.targetSales !== undefined
      ? {
          before: update.oldTargetSales ?? '-',
          after: update.targetSales ?? '-',
          unit: tStatic('件', 'pcs', locale),
        }
      : null;

  // 4. 返单比例对比
  const isColorRatio = update?.confirmedRatio !== undefined;
  const beforeRatio = isColorRatio ? update.oldConfirmedRatio : update?.oldRatio;
  const afterRatio = isColorRatio ? update.confirmedRatio : update?.ratio;
  const ratioDiff =
    isColorRatio || update?.ratio !== undefined
      ? {
          before:
            beforeRatio != null
              ? `${(Number(beforeRatio) * 100).toFixed(isColorRatio ? 2 : 0)}%`
              : isColorRatio ? tStatic('未确认', 'Unconfirmed', locale) : '-',
          after:
            afterRatio != null
              ? `${(Number(afterRatio) * 100).toFixed(isColorRatio ? 2 : 0)}%`
              : '-',
        }
      : null;

  // 5. 兜底参数
  const knownKeys = new Set([
    'spu',
    'styleId',
    'skuCode',
    'color',
    'colorName',
    'size',
    'type',
    'oldPositions',
    'thailandSku',
    'philippinesSku',
    'indonesiaSku',
    'malaysiaSku',
    'vietnamSku',
    'thailandSpu',
    'philippinesSpu',
    'indonesiaSpu',
    'malaysiaSpu',
    'vietnamSpu',
    'thailand',
    'philippines',
    'indonesia',
    'malaysia',
    'vietnam',
    'productStatus',
    'oldProductStatus',
    'targetSales',
    'oldTargetSales',
    'ratio',
    'oldRatio',
    'confirmedRatio',
    'oldConfirmedRatio',
    'expectedVersion',
    'remark',
  ]);

  const extraParams: Array<{ key: string; value: string }> = [];
  if (update && typeof update === 'object') {
    for (const [k, v] of Object.entries(update)) {
      if (!knownKeys.has(k) && v !== null && v !== undefined && v !== '') {
        extraParams.push({ key: k, value: String(v) });
      }
    }
  }

  // 6. 确定变更维度标签
  let dimensionLabel = tStatic('配置参数', 'Config Parameters', locale);
  if (isSku) {
    if (positionDiffs.length > 0 && statusDiff) {
      dimensionLabel = tStatic('SKU定位与状态', 'SKU Positioning & Status', locale);
    } else if (positionDiffs.length > 0) {
      dimensionLabel = tStatic('单SKU定位', 'Single SKU Positioning', locale);
    } else if (statusDiff) {
      dimensionLabel = tStatic('SKU商品状态', 'SKU Product Status', locale);
    } else {
      dimensionLabel = tStatic('SKU参数', 'SKU Parameters', locale);
    }
  } else if (isSpu) {
    if (positionDiffs.length > 0 && statusDiff) {
      dimensionLabel = tStatic('SPU定位与状态', 'SPU Positioning & Status', locale);
    } else if (positionDiffs.length > 0) {
      dimensionLabel = tStatic('SPU款式定位', 'SPU Positioning', locale);
    } else if (statusDiff) {
      dimensionLabel = tStatic('SPU商品状态', 'SPU Product Status', locale);
    } else {
      dimensionLabel = tStatic('款式参数', 'Style Parameters', locale);
    }
  } else if (positionDiffs.length > 0 && statusDiff) {
    dimensionLabel = tStatic('定位与状态', 'Positioning & Status', locale);
  } else if (positionDiffs.length > 0) {
    dimensionLabel = tStatic('产品定位', 'Product Positioning', locale);
  } else if (statusDiff) {
    dimensionLabel = tStatic('商品状态', 'Product Status', locale);
  } else if (targetDiff) {
    dimensionLabel = tStatic('月度目标', 'Monthly Target', locale);
  } else if (ratioDiff) {
    dimensionLabel = isColorRatio
      ? tStatic('款色确认比例', 'Confirmed Color Ratio', locale)
      : tStatic('返单比例', 'Allocation Ratio', locale);
  }

  return {
    spu,
    color,
    dimensionLabel,
    positionDiffs,
    statusDiff,
    targetDiff,
    ratioDiff,
    extraParams,
  };
}

export function formatApprovalDateTime(
  value: string | null | undefined,
  locale: AppLocale = getActiveLocale(),
): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString(locale === 'en' ? 'en-US' : 'zh-CN', { hour12: false });
}

export function getApprovalStatusText(
  status: InventoryApprovalRequest['status'],
  locale: AppLocale = getActiveLocale(),
): string {
  const map: Record<InventoryApprovalRequest['status'], string> = {
    pending: tStatic('待审批', 'Pending', locale),
    approved: tStatic('已通过', 'Approved', locale),
    rejected: tStatic('已驳回', 'Rejected', locale),
    withdrawn: tStatic('已撤回', 'Withdrawn', locale),
  };
  return map[status] || status;
}
