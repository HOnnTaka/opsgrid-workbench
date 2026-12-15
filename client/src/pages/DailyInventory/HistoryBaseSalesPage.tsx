import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpDown,
  Download,
  History,
  Lock,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  BASE_INVENTORY_SCOPE_LABELS,
  BASE_INVENTORY_SCOPES,
  type BaseHistorySortDirection,
  type BaseHistorySortField,
  type BaseInventoryScope,
  type HistoryBaseDateType,
  type HistoryBaseSalesQuery,
  type HistoryBaseSalesResponse,
  type HistoryBaseSnapshotOption,
} from '@shared/base-inventory-sales-history';
import {
  downloadHistoryBaseCsv,
  fetchHistoryBaseDates,
  fetchHistoryBaseSales,
} from './history-base-sales-service';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useLocale, type AppLocale } from '@/i18n';
import './history-base-sales-page.css';

interface HistoryBaseSalesPageProps {
  isActive?: boolean;
}

const PRESENCE_TEXT: Record<'both' | 'primary_only' | 'compare_only', { zh: string; en: string }> = {
  both: { zh: '双期均有', en: 'Both' },
  primary_only: { zh: '仅主期', en: 'Primary Only' },
  compare_only: { zh: '仅对比期', en: 'Compare Only' },
};

function formatMetric(value: number | null | undefined, digits = 0, locale: AppLocale = 'zh-CN'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const tag = locale === 'en' ? 'en-US' : 'zh-CN';
  return digits > 0
    ? value.toLocaleString(tag, {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })
    : Math.round(value).toLocaleString(tag);
}

function formatDelta(value: number | null | undefined, locale: AppLocale = 'zh-CN'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  if (value === 0) return '0';
  const sign = value > 0 ? '+' : '';
  return `${sign}${Math.round(value).toLocaleString(locale === 'en' ? 'en-US' : 'zh-CN')}`;
}

function deltaToneClass(value: number | null | undefined): string {
  if (value === null || value === undefined || value === 0) return '';
  return value > 0 ? 'is-up' : 'is-down';
}

function formatOptionLabel(
  option: HistoryBaseSnapshotOption,
  dateType: HistoryBaseDateType,
  t: (zh: string, en: string) => string,
): string {
  const primaryDate = dateType === 'archive' ? option.archiveDate : option.snapshotDate;
  const secondaryDate =
    dateType === 'archive'
      ? t(`业务 ${option.snapshotDate}`, `Biz ${option.snapshotDate}`)
      : t(`归档 ${option.archiveDate}`, `Archive ${option.archiveDate}`);
  const stateTag = option.hasBaseRows ? t('结构化就绪', 'Indexed') : t('待回填', 'Pending Backfill');
  const activeTag = option.isActive ? t(' · 当前生效', ' · Active') : '';
  return `${primaryDate} (${secondaryDate} · ${stateTag}${activeTag})`;
}

const SORTABLE_COLUMNS: ReadonlyArray<{
  key: BaseHistorySortField;
  zhLabel: string;
  enLabel: string;
  compareOnly?: boolean;
  numeric?: boolean;
}> = [
  { key: 'sku', zhLabel: 'SKU / 规格', enLabel: 'SKU / Spec', numeric: false },
  { key: 'spu', zhLabel: 'SPU', enLabel: 'SPU', numeric: false },
  { key: 'availableStock', zhLabel: '可用库存', enLabel: 'Avail Stock', numeric: true },
  { key: 'deltaAvailableStock', zhLabel: '可用变化', enLabel: 'Avail Δ', compareOnly: true, numeric: true },
  { key: 'totalInventory', zhLabel: '总库存', enLabel: 'Total Stock', numeric: true },
  { key: 'deltaTotalInventory', zhLabel: '总库变化', enLabel: 'Total Δ', compareOnly: true, numeric: true },
  { key: 'salesYesterday', zhLabel: '昨日销量', enLabel: 'Yesterday', numeric: true },
  { key: 'sales7d', zhLabel: '近7天销量', enLabel: '7D Sales', numeric: true },
  { key: 'deltaSales7d', zhLabel: '7D变化', enLabel: '7D Δ', compareOnly: true, numeric: true },
  { key: 'sales30d', zhLabel: '近30天销量', enLabel: '30D Sales', numeric: true },
  { key: 'deltaSales30d', zhLabel: '30D变化', enLabel: '30D Δ', compareOnly: true, numeric: true },
  { key: 'sales90d', zhLabel: '近90天销量', enLabel: '90D Sales', numeric: true },
  { key: 'price30d', zhLabel: '30D客单价', enLabel: '30D ASP', numeric: true },
];

export const HistoryBaseSalesPage = memo(function HistoryBaseSalesPage({
  isActive = true,
}: HistoryBaseSalesPageProps) {
  const { locale, t, tf, td, tc } = useLocale();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialVersionParam = searchParams.get('version')?.trim() || '';
  const initialDateParam = searchParams.get('date')?.trim() || '';

  const [dateOptions, setDateOptions] = useState<HistoryBaseSnapshotOption[]>([]);
  const [datesLoading, setDatesLoading] = useState(true);
  const [datesError, setDatesError] = useState<string | null>(null);

  const [dateType, setDateType] = useState<HistoryBaseDateType>('snapshot');
  const [selectedVersion, setSelectedVersion] = useState<string>(initialVersionParam);
  const [selectedDateFallback, setSelectedDateFallback] = useState<string>(initialDateParam);
  const [compareVersion, setCompareVersion] = useState<string>('');
  const [scope, setScope] = useState<BaseInventoryScope>('summary');
  const [keywordInput, setKeywordInput] = useState('');
  const [debouncedKeyword, setDebouncedKeyword] = useState('');
  const [sortBy, setSortBy] = useState<BaseHistorySortField>('sales30d');
  const [sortDir, setSortDir] = useState<BaseHistorySortDirection>('desc');
  const [offset, setOffset] = useState(0);
  const [limit, setLimit] = useState(50);

  const [response, setResponse] = useState<HistoryBaseSalesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [statusAnnouncement, setStatusAnnouncement] = useState('');

  // 当从管理页跳转传入新 URL 参数时同步选中
  useEffect(() => {
    const nextVersion = searchParams.get('version')?.trim() || '';
    const nextDate = searchParams.get('date')?.trim() || '';
    if (nextVersion && nextVersion !== selectedVersion) {
      setSelectedVersion(nextVersion);
      setSelectedDateFallback('');
      setOffset(0);
    } else if (!nextVersion && nextDate && nextDate !== selectedDateFallback) {
      setSelectedDateFallback(nextDate);
      setSelectedVersion('');
      setOffset(0);
    }
  }, [searchParams, selectedVersion, selectedDateFallback]);

  // 搜索关键字防抖
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedKeyword((prev) => {
        const next = keywordInput.trim();
        if (prev !== next) setOffset(0);
        return next;
      });
    }, 260);
    return () => window.clearTimeout(timer);
  }, [keywordInput]);

  const loadDates = useCallback(async (signal?: AbortSignal) => {
    setDatesLoading(true);
    setDatesError(null);
    try {
      const res = await fetchHistoryBaseDates(120, signal);
      setDateOptions(res.dates || []);
      setSelectedVersion((prev) => {
        if (prev) return prev;
        if (initialDateParam) return '';
        return res.activeVersion || res.dates[0]?.storageVersion || '';
      });
    } catch (error) {
      if (signal?.aborted) return;
      setDatesError(
        error instanceof Error
          ? td(error.message)
          : t('加载历史快照日期失败', 'Failed to load historical snapshot dates'),
      );
    } finally {
      if (!signal?.aborted) setDatesLoading(false);
    }
  }, [initialDateParam, t, td]);

  useEffect(() => {
    if (!isActive) return;
    const controller = new AbortController();
    void loadDates(controller.signal);
    return () => controller.abort();
  }, [isActive, loadDates]);

  const queryPayload = useMemo<HistoryBaseSalesQuery | null>(() => {
    if (!selectedVersion && !selectedDateFallback) return null;
    return {
      version: selectedVersion || undefined,
      date: !selectedVersion && selectedDateFallback ? selectedDateFallback : undefined,
      dateType,
      compareVersion: compareVersion || undefined,
      scope,
      keyword: debouncedKeyword || undefined,
      sortBy,
      sortDir,
      offset,
      limit,
    };
  }, [
    selectedVersion,
    selectedDateFallback,
    dateType,
    compareVersion,
    scope,
    debouncedKeyword,
    sortBy,
    sortDir,
    offset,
    limit,
  ]);

  const loadData = useCallback(
    async (payload: HistoryBaseSalesQuery, signal?: AbortSignal) => {
      setLoading(true);
      setQueryError(null);
      try {
        const data = await fetchHistoryBaseSales(payload, signal);
        setResponse(data);
        setStatusAnnouncement(
          tf('已加载 {date} {scope}口径共 {total} 个 SKU', 'Loaded {date} {scope} ({total} SKUs)', {
            date: data.snapshot.snapshotDate,
            scope: tc(data.scopeLabel),
            total: data.totalMatched,
          }),
        );
      } catch (error) {
        if (signal?.aborted) return;
        setQueryError(
          error instanceof Error
            ? td(error.message)
            : t('查询历史基础库销数据失败', 'Failed to query historical stock & sales'),
        );
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [t, tc, td, tf],
  );

  useEffect(() => {
    if (!isActive || !queryPayload) return;
    const controller = new AbortController();
    void loadData(queryPayload, controller.signal);
    return () => controller.abort();
  }, [isActive, queryPayload, loadData]);

  const hasCompare = Boolean(response?.compareSnapshot || compareVersion);

  const handleSort = useCallback(
    (field: BaseHistorySortField) => {
      const nextDir: BaseHistorySortDirection =
        sortBy === field ? (sortDir === 'asc' ? 'desc' : 'asc') : field === 'sku' || field === 'spu' ? 'asc' : 'desc';
      setSortBy(field);
      setSortDir(nextDir);
      setOffset(0);
      setStatusAnnouncement(
        tf('已按 {field} {dir}排列', 'Sorted by {field} ({dir})', {
          field,
          dir: nextDir === 'asc' ? t('升序', 'asc') : t('降序', 'desc'),
        }),
      );
    },
    [sortBy, sortDir, t, tf],
  );

  const handleSelectPrimaryVersion = useCallback(
    (nextVersion: string) => {
      setSelectedVersion(nextVersion);
      setSelectedDateFallback('');
      setOffset(0);
      if (compareVersion === nextVersion) setCompareVersion('');
      const nextParams = new URLSearchParams(searchParams);
      if (nextVersion) nextParams.set('version', nextVersion);
      else nextParams.delete('version');
      nextParams.delete('date');
      setSearchParams(nextParams, { replace: true });
    },
    [compareVersion, searchParams, setSearchParams],
  );

  const handleExportCsv = useCallback(async () => {
    if (!queryPayload || exporting) return;
    setExporting(true);
    setExportNotice(null);
    try {
      const exportRes = await fetchHistoryBaseSales({
        ...queryPayload,
        offset: 0,
        limit: 10_000,
        export: true,
      });
      downloadHistoryBaseCsv(exportRes, locale);
      if (exportRes.hasMore) {
        setExportNotice(
          tf(
            '命中 {matched} 条记录，受单次导出上限限制仅导出前 {exported} 条；请缩小搜索或口径范围后分批导出。',
            '{matched} records matched; exported first {exported} due to export limit. Narrow filters to export in batches.',
            { matched: exportRes.totalMatched, exported: exportRes.items.length },
          ),
        );
      } else {
        setExportNotice(
          tf('已导出全部 {count} 条记录至 CSV。', 'Exported all {count} records to CSV.', {
            count: exportRes.items.length,
          }),
        );
      }
      setStatusAnnouncement(
        tf('已导出 {count} 行 CSV', 'Exported {count} CSV rows', {
          count: exportRes.items.length,
        }),
      );
    } catch (error) {
      setQueryError(
        error instanceof Error
          ? td(error.message)
          : t('导出历史 CSV 失败', 'Failed to export historical CSV'),
      );
    } finally {
      setExporting(false);
    }
  }, [queryPayload, exporting, locale, t, td, tf]);

  const totalMatched = response?.totalMatched ?? 0;
  const pageIndex = Math.floor(offset / limit) + 1;
  const totalPages = Math.max(1, Math.ceil(totalMatched / limit));

  return (
    <div className="history-base-sales-page">
      <div className="history-sr-status" role="status" aria-live="polite">
        {statusAnnouncement}
      </div>

      <section className="history-header-card" aria-label={t('历史快照页面说明与操作', 'Historical snapshot overview and actions')}>
        <div className="history-header-title-group">
          <div className="history-title-row">
            <History size={20} aria-hidden="true" />
            <h1>{t('历史基础库销快照', 'Historical Base Stock & Sales')}</h1>
            <span className="history-readonly-badge">
              <Lock size={12} aria-hidden="true" />
              {t('只读隔离', 'Read-Only')}
            </span>
          </div>
          <p className="history-subtitle">
            {t(
              '独立查询与对比历史各日的基础库存（可用/海外在途/生产在途/总库存）及销量数据；不会切换或改动当前补货工作台状态。',
              'Query and compare daily historical base inventory (available / overseas transit / production pool / total) and sales without altering the live workbench.',
            )}
          </p>
        </div>
        <div className="history-header-actions">
          <button
            type="button"
            className="hud-btn hud-btn-ghost"
            disabled={loading || !queryPayload}
            onClick={() => {
              void loadDates();
              if (queryPayload) void loadData(queryPayload);
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {t('刷新', 'Refresh')}
          </button>
          <button
            type="button"
            className="hud-btn hud-btn-primary"
            disabled={exporting || !response || response.items.length === 0}
            onClick={() => void handleExportCsv()}
          >
            <Download size={14} aria-hidden="true" />
            {exporting ? t('正在导出…', 'Exporting…') : t('导出当前筛选 CSV', 'Export Filtered CSV')}
          </button>
        </div>
      </section>

      <section className="history-controls-card" aria-label={t('历史快照筛选条件', 'Historical snapshot filters')}>
        <div className="history-controls-row">
          <div className="history-field">
            <label>{t('日期口径', 'Date Basis')}</label>
            <div className="history-date-type-toggle" role="group" aria-label={t('日期口径', 'Date basis')}>
              <button
                type="button"
                className={`history-date-type-btn ${dateType === 'snapshot' ? 'is-active' : ''}`}
                onClick={() => setDateType('snapshot')}
              >
                {t('按业务日期', 'By Biz Date')}
              </button>
              <button
                type="button"
                className={`history-date-type-btn ${dateType === 'archive' ? 'is-active' : ''}`}
                onClick={() => setDateType('archive')}
              >
                {t('按归档日期', 'By Archive Date')}
              </button>
            </div>
          </div>

          <div className="history-field history-field--wide">
            <label htmlFor="history-primary-select">{t('主查询日期 / 版本', 'Primary Date / Version')}</label>
            <Select
              disabled={datesLoading || !dateOptions.length}
              value={selectedVersion}
              onValueChange={handleSelectPrimaryVersion}
            >
              <SelectTrigger id="history-primary-select" className="history-select w-full">
                <SelectValue placeholder={t('暂无可用历史快照', 'No snapshots available')} />
              </SelectTrigger>
              <SelectContent className="frosted-popover">
                {dateOptions.map((option) => (
                  <SelectItem key={option.storageVersion} value={option.storageVersion}>
                    {formatOptionLabel(option, dateType, t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="history-field history-field--wide">
            <label htmlFor="history-compare-select">{t('双日对比快照（可选）', 'Compare Snapshot (Optional)')}</label>
            <Select
              disabled={datesLoading}
              value={compareVersion}
              onValueChange={(value) => {
                setCompareVersion(value);
                setOffset(0);
              }}
            >
              <SelectTrigger id="history-compare-select" className="history-select w-full">
                <SelectValue placeholder={t('不开启对比（单日视图）', 'No Comparison (Single Day)')} />
              </SelectTrigger>
              <SelectContent className="frosted-popover">
                <SelectItem value="">{t('不开启对比（单日视图）', 'No Comparison (Single Day)')}</SelectItem>
                {dateOptions
                  .filter((option) => option.storageVersion !== selectedVersion)
                  .map((option) => (
                    <SelectItem key={option.storageVersion} value={option.storageVersion}>
                      {formatOptionLabel(option, dateType, t)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="history-field history-field--wide">
            <label htmlFor="history-keyword-input">{t('关键字搜索（SKU / SPU / 颜色 / 品类）', 'Keyword (SKU / SPU / Color / Category)')}</label>
            <div className="history-search-wrap">
              <Search size={14} className="history-search-icon" aria-hidden="true" />
              <input
                id="history-keyword-input"
                type="search"
                className="history-input"
                placeholder={t('输入 SKU、SPU、颜色或品类…', 'Search SKU, SPU, color, or category...')}
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
              />
              {keywordInput && (
                <button
                  type="button"
                  className="history-clear-btn"
                  aria-label={t('清空搜索', 'Clear search')}
                  onClick={() => {
                    setKeywordInput('');
                    setDebouncedKeyword('');
                    setOffset(0);
                  }}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="history-scope-tabs" role="group" aria-label={t('统计口径', 'Market scope')}>
          {BASE_INVENTORY_SCOPES.map((itemScope) => (
            <button
              key={itemScope}
              type="button"
              className={`history-scope-btn ${scope === itemScope ? 'is-active' : ''}`}
              aria-pressed={scope === itemScope}
              onClick={() => {
                setScope(itemScope);
                setOffset(0);
              }}
            >
              {tc(BASE_INVENTORY_SCOPE_LABELS[itemScope])}
            </button>
          ))}
        </div>
      </section>

      {exportNotice && (
        <div className="history-feedback-banner is-success" role="status">
          <span>{exportNotice}</span>
        </div>
      )}

      {(datesError || queryError) && (
        <div className="history-feedback-banner is-error" role="alert">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} aria-hidden="true" />
            <span>{datesError || queryError}</span>
          </div>
          {queryPayload && (
            <button
              type="button"
              className="hud-btn hud-btn-ghost"
              onClick={() => void loadData(queryPayload)}
            >
              {t('重试', 'Retry')}
            </button>
          )}
        </div>
      )}

      {response && (
        <section className="history-kpi-grid" aria-label={t('命中范围汇总指标', 'Matched summary metrics')}>
          <div className="history-kpi-card">
            <span className="history-kpi-label">{t('命中 SKU 数', 'Matched SKUs')}</span>
            <strong className="history-kpi-value">{formatMetric(response.summary.matchedSkus, 0, locale)}</strong>
            {hasCompare && (
              <span className="history-kpi-delta">
                {tf('主期 {p} / 对比 {c}', 'Primary {p} / Compare {c}', {
                  p: response.summary.primaryMatchedSkus,
                  c: response.summary.compareMatchedSkus,
                })}
              </span>
            )}
          </div>
          <div className="history-kpi-card">
            <span className="history-kpi-label">{t('可用库存合计', 'Total Available Stock')}</span>
            <strong className="history-kpi-value">{formatMetric(response.summary.availableStock, 0, locale)}</strong>
            {hasCompare && (
              <span className={`history-kpi-delta ${deltaToneClass(response.summary.deltaAvailableStock)}`}>
                {t('较对比期', 'vs Compare')} {formatDelta(response.summary.deltaAvailableStock, locale)}
              </span>
            )}
          </div>
          <div className="history-kpi-card">
            <span className="history-kpi-label">{t('总库存合计', 'Total Inventory')}</span>
            <strong className="history-kpi-value">{formatMetric(response.summary.totalInventory, 0, locale)}</strong>
            {hasCompare && (
              <span className={`history-kpi-delta ${deltaToneClass(response.summary.deltaTotalInventory)}`}>
                {t('较对比期', 'vs Compare')} {formatDelta(response.summary.deltaTotalInventory, locale)}
              </span>
            )}
          </div>
          <div className="history-kpi-card">
            <span className="history-kpi-label">{t('昨日销量合计', 'Yesterday Sales')}</span>
            <strong className="history-kpi-value">{formatMetric(response.summary.salesYesterday, 0, locale)}</strong>
            {hasCompare && (
              <span className={`history-kpi-delta ${deltaToneClass(response.summary.deltaSalesYesterday)}`}>
                {t('较对比期', 'vs Compare')} {formatDelta(response.summary.deltaSalesYesterday, locale)}
              </span>
            )}
          </div>
          <div className="history-kpi-card">
            <span className="history-kpi-label">{t('近7天销量合计', '7D Sales Total')}</span>
            <strong className="history-kpi-value">{formatMetric(response.summary.sales7d, 0, locale)}</strong>
            {hasCompare && (
              <span className={`history-kpi-delta ${deltaToneClass(response.summary.deltaSales7d)}`}>
                {t('较对比期', 'vs Compare')} {formatDelta(response.summary.deltaSales7d, locale)}
              </span>
            )}
          </div>
          <div className="history-kpi-card">
            <span className="history-kpi-label">{t('近30天销量合计', '30D Sales Total')}</span>
            <strong className="history-kpi-value">{formatMetric(response.summary.sales30d, 0, locale)}</strong>
            {hasCompare && (
              <span className={`history-kpi-delta ${deltaToneClass(response.summary.deltaSales30d)}`}>
                {t('较对比期', 'vs Compare')} {formatDelta(response.summary.deltaSales30d, locale)}
              </span>
            )}
          </div>
        </section>
      )}

      <section className="history-table-card" aria-label={t('历史基础库销明细', 'Historical base stock & sales details')}>
        {response && (
          <div className="history-table-meta">
            <div>
              <span>
                {t('主快照：', 'Primary: ')}<strong>{response.snapshot.snapshotDate}</strong> ({t('版本', 'Ver')}{' '}
                <code>{response.snapshot.manifestVersion}</code>)
              </span>
              {response.compareSnapshot && (
                <span>
                  {' '}
                  · {t('对比快照：', 'Compare: ')}<strong>{response.compareSnapshot.snapshotDate}</strong> ({t('版本', 'Ver')}{' '}
                  <code>{response.compareSnapshot.manifestVersion}</code>)
                </span>
              )}
            </div>
            <span className="history-source-pill">
              {response.source === 'base_table'
                ? t('结构化历史表直查', 'Indexed History Table')
                : t('按需回退读取（后台同步构建索引）', 'On-Demand Fallback (Indexing in Background)')}
            </span>
          </div>
        )}

        <div
          className="history-table-wrapper"
          tabIndex={0}
          role="region"
          aria-labelledby="history-table-caption"
        >
          <table className="history-data-table">
            <caption id="history-table-caption">
              {response
                ? tf('{date} {scope}历史基础库存与销量明细', '{date} {scope} Historical Base Stock & Sales', {
                    date: response.snapshot.snapshotDate,
                    scope: tc(response.scopeLabel),
                  })
                : t('历史基础库存与销量明细', 'Historical Base Stock & Sales Details')}
            </caption>
            <thead>
              <tr>
                {SORTABLE_COLUMNS.filter((col) => !col.compareOnly || hasCompare).map((col) => {
                  const isSorted = sortBy === col.key;
                  const ariaSort = isSorted
                    ? sortDir === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : undefined;
                  return (
                    <th key={col.key} scope="col" aria-sort={ariaSort}>
                      <button
                        type="button"
                        className="history-sort-btn"
                        onClick={() => handleSort(col.key)}
                      >
                        <span>{t(col.zhLabel, col.enLabel)}</span>
                        <ArrowUpDown size={12} className="history-sort-icon" aria-hidden="true" />
                      </button>
                    </th>
                  );
                })}
                <th scope="col">{t('海外在途', 'Overseas Transit')}</th>
                <th scope="col">{t('生产在途', 'Production Pool')}</th>
                <th scope="col">{t('品类', 'Category')}</th>
                {hasCompare && <th scope="col">{t('对比状态', 'Presence')}</th>}
              </tr>
            </thead>
            <tbody>
              {loading && !response?.items.length ? (
                <tr>
                  <td colSpan={hasCompare ? 17 : 12} className="history-empty-state">
                    {t('正在加载历史基础库销数据…', 'Loading historical stock & sales data…')}
                  </td>
                </tr>
              ) : !response || response.items.length === 0 ? (
                <tr>
                  <td colSpan={hasCompare ? 17 : 12} className="history-empty-state">
                    {t('当前筛选条件下无匹配的历史 SKU 数据', 'No matching historical SKU records')}
                  </td>
                </tr>
              ) : (
                response.items.map((row) => (
                  <tr key={row.sku}>
                    <th scope="row">
                      <div className="history-sku-stack">
                        <span>{row.sku}</span>
                        <span className="history-sku-sub">
                          {[
                            row.color ? td(row.color) : '',
                            row.size ? td(row.size) : '',
                            row.productStatus ? td(row.productStatus) : '',
                          ]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </span>
                      </div>
                    </th>
                    <td data-label="SPU">{row.spu || '—'}</td>
                    <td data-label={t('可用库存', 'Avail Stock')} className="history-num-cell">
                      {formatMetric(row.availableStock, 0, locale)}
                    </td>
                    {hasCompare && (
                      <td data-label={t('可用变化', 'Avail Δ')} className="history-num-cell">
                        <span className={`history-delta-badge ${deltaToneClass(row.deltaAvailableStock)}`}>
                          {formatDelta(row.deltaAvailableStock, locale) || '—'}
                        </span>
                      </td>
                    )}
                    <td data-label={t('总库存', 'Total Stock')} className="history-num-cell">
                      {formatMetric(row.totalInventory, 0, locale)}
                    </td>
                    {hasCompare && (
                      <td data-label={t('总库变化', 'Total Δ')} className="history-num-cell">
                        <span className={`history-delta-badge ${deltaToneClass(row.deltaTotalInventory)}`}>
                          {formatDelta(row.deltaTotalInventory, locale) || '—'}
                        </span>
                      </td>
                    )}
                    <td data-label={t('昨日销量', 'Yesterday')} className="history-num-cell">
                      {formatMetric(row.salesYesterday, 0, locale)}
                    </td>
                    <td data-label={t('近7天销量', '7D Sales')} className="history-num-cell">
                      {formatMetric(row.sales7d, 0, locale)}
                    </td>
                    {hasCompare && (
                      <td data-label={t('7D变化', '7D Δ')} className="history-num-cell">
                        <span className={`history-delta-badge ${deltaToneClass(row.deltaSales7d)}`}>
                          {formatDelta(row.deltaSales7d, locale) || '—'}
                        </span>
                      </td>
                    )}
                    <td data-label={t('近30天销量', '30D Sales')} className="history-num-cell">
                      {formatMetric(row.sales30d, 0, locale)}
                    </td>
                    {hasCompare && (
                      <td data-label={t('30D变化', '30D Δ')} className="history-num-cell">
                        <span className={`history-delta-badge ${deltaToneClass(row.deltaSales30d)}`}>
                          {formatDelta(row.deltaSales30d, locale) || '—'}
                        </span>
                      </td>
                    )}
                    <td data-label={t('近90天销量', '90D Sales')} className="history-num-cell">
                      {formatMetric(row.sales90d, 0, locale)}
                    </td>
                    <td data-label={t('30D客单价', '30D ASP')} className="history-num-cell">
                      {formatMetric(row.price30d, 2, locale)}
                    </td>
                    <td data-label={t('海外在途', 'Overseas Transit')} className="history-num-cell">
                      {formatMetric(row.overseasInTransit, 0, locale)}
                    </td>
                    <td data-label={t('生产在途', 'Production Pool')} className="history-num-cell">
                      {formatMetric(row.productionInTransit, 0, locale)}
                    </td>
                    <td data-label={t('品类', 'Category')}>{row.category ? td(row.category) : '—'}</td>
                    {hasCompare && (
                      <td data-label={t('对比状态', 'Presence')}>
                        <span
                          className={`history-presence-tag ${
                            row.presenceStatus === 'primary_only'
                              ? 'is-primary'
                              : row.presenceStatus === 'compare_only'
                                ? 'is-compare'
                                : ''
                          }`}
                        >
                          {t(
                            PRESENCE_TEXT[row.presenceStatus].zh,
                            PRESENCE_TEXT[row.presenceStatus].en,
                          )}
                        </span>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="history-pagination-bar">
          <span>
            {tf('第 {page} / {pages} 页 · 共 {total} 条', 'Page {page} / {pages} · {total} items', {
              page: pageIndex,
              pages: totalPages,
              total: totalMatched,
            })}
          </span>
          <div className="history-pagination-controls">
            <label htmlFor="history-limit-select" style={{ fontSize: 12 }}>
              {t('每页', 'Per page')}
            </label>
            <Select
              value={String(limit)}
              onValueChange={(value) => {
                setLimit(Number(value) || 50);
                setOffset(0);
              }}
            >
              <SelectTrigger id="history-limit-select" size="sm" className="history-select w-[76px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="frosted-popover">
                <SelectItem value="50">50</SelectItem>
                <SelectItem value="100">100</SelectItem>
                <SelectItem value="200">200</SelectItem>
              </SelectContent>
            </Select>
            <button
              type="button"
              className="hud-btn hud-btn-ghost"
              disabled={loading || offset === 0}
              onClick={() => setOffset(0)}
            >
              {t('首页', 'First')}
            </button>
            <button
              type="button"
              className="hud-btn hud-btn-ghost"
              disabled={loading || offset === 0}
              onClick={() => setOffset((prev) => Math.max(0, prev - limit))}
            >
              {t('上一页', 'Prev')}
            </button>
            <button
              type="button"
              className="hud-btn hud-btn-ghost"
              disabled={loading || !response?.hasMore}
              onClick={() => setOffset((prev) => prev + limit)}
            >
              {t('下一页', 'Next')}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
});

export default HistoryBaseSalesPage;
