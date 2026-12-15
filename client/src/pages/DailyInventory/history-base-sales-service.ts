import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import {
  getActiveLocale,
  tdStatic,
  translateCountryScope,
  tStatic,
  type AppLocale,
} from '@/i18n';
import {
  BASE_INVENTORY_SCOPE_LABELS,
  type BackfillBaseInventoryHistoryResult,
  type HistoryBaseDatesResponse,
  type HistoryBaseSalesQuery,
  type HistoryBaseSalesResponse,
} from '@shared/base-inventory-sales-history';

const BASE_PATH = '/api/daily-inventory/history';

/** 拉取可查询的历史基础库销快照日期与版本列表。 */
export async function fetchHistoryBaseDates(
  limit = 90,
  signal?: AbortSignal,
): Promise<HistoryBaseDatesResponse> {
  const { data } = await axiosForBackend.get<HistoryBaseDatesResponse>(
    `${BASE_PATH}/base-dates?limit=${encodeURIComponent(String(limit))}`,
    { signal },
  );
  return data;
}

/** 只读查询指定历史日期/版本的基础库存与销量，支持双日对比。 */
export async function fetchHistoryBaseSales(
  query: HistoryBaseSalesQuery,
  signal?: AbortSignal,
): Promise<HistoryBaseSalesResponse> {
  const params = new URLSearchParams();
  params.set('scope', query.scope);
  if (query.date) params.set('date', query.date);
  if (query.version) params.set('version', query.version);
  if (query.dateType) params.set('dateType', query.dateType);
  if (query.compareDate) params.set('compareDate', query.compareDate);
  if (query.compareVersion) params.set('compareVersion', query.compareVersion);
  if (query.keyword) params.set('keyword', query.keyword);
  if (query.spu) params.set('spu', query.spu);
  if (query.sku) params.set('sku', query.sku);
  if (query.sortBy) params.set('sortBy', query.sortBy);
  if (query.sortDir) params.set('sortDir', query.sortDir);
  if (query.offset !== undefined) params.set('offset', String(query.offset));
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  if (query.export) params.set('export', 'true');

  const { data } = await axiosForBackend.get<HistoryBaseSalesResponse>(
    `${BASE_PATH}/base-sales-inventory?${params.toString()}`,
    { signal },
  );
  return data;
}

/** 管理员触发批量回填历史 daily_full 快照到结构化基础库销表。 */
export async function triggerHistoryBaseBackfill(
  limit = 50,
): Promise<BackfillBaseInventoryHistoryResult> {
  const { data } = await axiosForBackend.post<BackfillBaseInventoryHistoryResult>(
    `${BASE_PATH}/base-sales-inventory/backfill?limit=${encodeURIComponent(String(limit))}`,
  );
  return data;
}

function escapeCsvCell(value: unknown, isNumeric = false): string {
  if (value === null || value === undefined || value === '') return '';
  let text = String(value);
  if (!isNumeric && (/^[=+@]/.test(text) || (/^-/.test(text) && !/^-\d+(\.\d+)?$/.test(text)))) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

function formatNum(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

const PRESENCE_LABELS: Record<'primary_only' | 'compare_only' | 'both', { zh: string; en: string }> = {
  both: { zh: '双期均有', en: 'Both' },
  primary_only: { zh: '仅本期有', en: 'Primary Only' },
  compare_only: { zh: '仅对比期有', en: 'Compare Only' },
};

/**
 * 将历史基础库销查询/对比结果序列化为带 UTF-8 BOM 的安全 CSV 字符串。
 */
export function buildHistoryBaseCsv(
  response: HistoryBaseSalesResponse,
  locale: AppLocale = getActiveLocale(),
): string {
  const hasCompare = Boolean(response.compareSnapshot);
  const rawScopeLabel = BASE_INVENTORY_SCOPE_LABELS[response.scope] || response.scopeLabel;
  const scopeLabel = translateCountryScope(rawScopeLabel, locale);
  const primaryDate = response.snapshot.snapshotDate;
  const compareDate = response.compareSnapshot?.snapshotDate ?? '';

  const headers = [
    tStatic('主快照日期', 'Primary Snapshot Date', locale),
    tStatic('主快照版本', 'Primary Snapshot Version', locale),
    tStatic('统计口径', 'Market Scope', locale),
    'SKU',
    'SPU',
    tStatic('颜色', 'Color', locale),
    tStatic('尺码', 'Size', locale),
    tStatic('品类', 'Category', locale),
    tStatic('商品状态', 'Product Status', locale),
    tStatic('成本', 'Unit Cost', locale),
    tStatic('可用库存', 'Available Stock', locale),
    tStatic('海外在途', 'Overseas Transit', locale),
    tStatic('生产在途', 'Production Pool', locale),
    tStatic('总库存', 'Total Stock', locale),
    tStatic('昨日销量', 'Yesterday Sales', locale),
    tStatic('近7天销量', '7D Sales', locale),
    tStatic('近30天销量', '30D Sales', locale),
    tStatic('近90天销量', '90D Sales', locale),
    tStatic('近30天客单价', '30D ASP', locale),
    ...(hasCompare
      ? [
          tStatic('对比快照日期', 'Compare Snapshot Date', locale),
          tStatic('对比可用库存', 'Compare Available Stock', locale),
          tStatic('可用库存变化', 'Available Stock Delta', locale),
          tStatic('对比总库存', 'Compare Total Stock', locale),
          tStatic('总库存变化', 'Total Stock Delta', locale),
          tStatic('对比昨日销量', 'Compare Yesterday Sales', locale),
          tStatic('昨日销量变化', 'Yesterday Sales Delta', locale),
          tStatic('对比近7天销量', 'Compare 7D Sales', locale),
          tStatic('近7天销量变化', '7D Sales Delta', locale),
          tStatic('对比近30天销量', 'Compare 30D Sales', locale),
          tStatic('近30天销量变化', '30D Sales Delta', locale),
          tStatic('对比存在状态', 'Comparison Presence', locale),
        ]
      : []),
  ];

  const lines = [headers.map((col) => escapeCsvCell(col)).join(',')];
  for (const row of response.items) {
    const baseCols = [
      escapeCsvCell(primaryDate),
      escapeCsvCell(response.snapshot.manifestVersion || response.snapshot.storageVersion),
      escapeCsvCell(scopeLabel),
      escapeCsvCell(row.sku),
      escapeCsvCell(row.spu),
      escapeCsvCell(locale === 'en' ? tdStatic(row.color, locale) : row.color),
      escapeCsvCell(row.size),
      escapeCsvCell(locale === 'en' ? tdStatic(row.category, locale) : row.category),
      escapeCsvCell(locale === 'en' ? tdStatic(row.productStatus ?? '', locale) : (row.productStatus ?? '')),
      escapeCsvCell(formatNum(row.cost), true),
      escapeCsvCell(formatNum(row.availableStock), true),
      escapeCsvCell(formatNum(row.overseasInTransit), true),
      escapeCsvCell(formatNum(row.productionInTransit), true),
      escapeCsvCell(formatNum(row.totalInventory), true),
      escapeCsvCell(formatNum(row.salesYesterday), true),
      escapeCsvCell(formatNum(row.sales7d), true),
      escapeCsvCell(formatNum(row.sales30d), true),
      escapeCsvCell(formatNum(row.sales90d), true),
      escapeCsvCell(formatNum(row.price30d), true),
    ];

    if (hasCompare) {
      const presence = PRESENCE_LABELS[row.presenceStatus];
      baseCols.push(
        escapeCsvCell(compareDate),
        escapeCsvCell(formatNum(row.compareAvailableStock), true),
        escapeCsvCell(formatNum(row.deltaAvailableStock), true),
        escapeCsvCell(formatNum(row.compareTotalInventory), true),
        escapeCsvCell(formatNum(row.deltaTotalInventory), true),
        escapeCsvCell(formatNum(row.compareSalesYesterday), true),
        escapeCsvCell(formatNum(row.deltaSalesYesterday), true),
        escapeCsvCell(formatNum(row.compareSales7d), true),
        escapeCsvCell(formatNum(row.deltaSales7d), true),
        escapeCsvCell(formatNum(row.compareSales30d), true),
        escapeCsvCell(formatNum(row.deltaSales30d), true),
        escapeCsvCell(locale === 'en' ? presence.en : presence.zh),
      );
    }
    lines.push(baseCols.join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

/** 触发浏览器下载历史基础库销 CSV 文件。 */
export function downloadHistoryBaseCsv(
  response: HistoryBaseSalesResponse,
  locale: AppLocale = getActiveLocale(),
): void {
  const csv = buildHistoryBaseCsv(response, locale);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const comparePart = response.compareSnapshot ? `-vs-${response.compareSnapshot.snapshotDate}` : '';
  anchor.href = url;
  anchor.download =
    locale === 'en'
      ? `Historical-Base-Stock-Sales-${response.scope}-${response.snapshot.snapshotDate}${comparePart}.csv`
      : `历史基础库销-${response.scope}-${response.snapshot.snapshotDate}${comparePart}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
