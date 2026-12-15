import type {
  InventoryApprovalRequest,
} from '@shared/api.interface';

export interface CountryPositionDiff {
  label: string;
  before: string;
  after: string;
  isChanged: boolean;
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

function formatApprovalSize(size: any): string {
  if (!size) return '';
  const str = String(size).trim();
  if (!str) return '';
  const clean = str.replace(/[\s]*码$/, '');
  return `${clean} 码`;
}

export function parseConfigUpdateItem(update: any): ConfigUpdateParsedDiff {
  const spu = String(update?.spu || update?.styleId || update?.skuCode || '-');
  const isSku = update?.type === 'sku' || Boolean(update?.sku);
  const isSpu = update?.type === 'spu';

  let color = '-';
  if (isSku) {
    const skuCode = String(update?.sku || update?.skuCode || '');
    const colorName = String(update?.color || update?.colorName || '');
    const sizeName = formatApprovalSize(update?.size);
    if (colorName && skuCode) {
      color = `${colorName} / ${skuCode}${sizeName ? ` (${sizeName})` : ''}`;
    } else if (skuCode) {
      color = `${skuCode}${sizeName ? ` (${sizeName})` : ''}`;
    } else {
      color = colorName || sizeName || '-';
    }
  } else if (isSpu) {
    color = '款式定位 (全款)';
  } else {
    color = String(
      update?.color ||
        update?.colorName ||
        (formatApprovalSize(update?.size) || '-'),
    );
  }
  const oldPositions = update?.oldPositions || {};

  // 1. 多国定位对比
  const positionDiffs: CountryPositionDiff[] = APPROVAL_COUNTRIES.map((c) => {
    const afterVal = isSpu
      ? (update?.[c.spuKey] ?? update?.[c.key])
      : (update?.[c.skuKey] ?? update?.[c.key] ?? update?.[c.spuKey]);
    const beforeVal =
      (isSpu
        ? (oldPositions[c.spuKey] ?? oldPositions[c.key])
        : (oldPositions[c.skuKey] ?? oldPositions[c.key] ?? oldPositions[c.spuKey])) || '未定位';
    const hasAfter = afterVal !== undefined && afterVal !== null && afterVal !== '';
    const hasBefore = isSpu
      ? Boolean(oldPositions[c.spuKey] || oldPositions[c.key])
      : Boolean(oldPositions[c.skuKey] || oldPositions[c.key] || oldPositions[c.spuKey]);
    if (!hasAfter && !hasBefore) {
      return null;
    }
    return {
      label: c.label,
      before: String(beforeVal || '未定位'),
      after: String(afterVal || '未定位'),
      isChanged: beforeVal !== (afterVal || '未定位'),
    };
  }).filter(Boolean) as CountryPositionDiff[];

  // 2. 商品状态对比（在售 / 淘汰等）
  const statusDiff = update?.productStatus
    ? {
        before: String(update.oldProductStatus || '在售'),
        after: String(update.productStatus),
      }
    : null;

  // 3. 目标销量对比
  const targetDiff =
    update?.targetSales !== undefined
      ? {
          before: update.oldTargetSales ?? '-',
          after: update.targetSales ?? '-',
          unit: '件',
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
              : isColorRatio ? '未确认' : '-',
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
  let dimensionLabel = '配置参数';
  if (isSku) {
    if (positionDiffs.length > 0 && statusDiff) {
      dimensionLabel = 'SKU定位与状态';
    } else if (positionDiffs.length > 0) {
      dimensionLabel = '单SKU定位';
    } else if (statusDiff) {
      dimensionLabel = 'SKU商品状态';
    } else {
      dimensionLabel = 'SKU参数';
    }
  } else if (isSpu) {
    if (positionDiffs.length > 0 && statusDiff) {
      dimensionLabel = 'SPU定位与状态';
    } else if (positionDiffs.length > 0) {
      dimensionLabel = 'SPU款式定位';
    } else if (statusDiff) {
      dimensionLabel = 'SPU商品状态';
    } else {
      dimensionLabel = '款式参数';
    }
  } else if (positionDiffs.length > 0 && statusDiff) {
    dimensionLabel = '定位与状态';
  } else if (positionDiffs.length > 0) {
    dimensionLabel = '产品定位';
  } else if (statusDiff) {
    dimensionLabel = '商品状态';
  } else if (targetDiff) {
    dimensionLabel = '月度目标';
  } else if (ratioDiff) {
    dimensionLabel = isColorRatio ? '款色确认比例' : '返单比例';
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

export function formatApprovalDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('zh-CN', { hour12: false });
}

export function getApprovalStatusText(status: InventoryApprovalRequest['status']): string {
  const map: Record<InventoryApprovalRequest['status'], string> = {
    pending: '待审批',
    approved: '已通过',
    rejected: '已驳回',
    withdrawn: '已撤回',
  };
  return map[status] || status;
}
