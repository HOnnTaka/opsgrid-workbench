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
import './history-base-sales-page.css';

interface HistoryBaseSalesPageProps {
  isActive?: boolean;
}

const PRESENCE_TEXT: Record<'both' | 'primary_only' | 'compare_only', string> = {
  both: '双期均有',
  primary_only: '仅主期',
  compare_only: '仅对比期',
};

function formatMetric(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return digits > 0
    ? value.toLocaleString('zh-CN', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })
    : Math.round(value).toLocaleString('zh-CN');
}

function formatDelta(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  if (value === 0) return '0';
  const sign = value > 0 ? '+' : '';
  return `${sign}${Math.round(value).toLocaleString('zh-CN')}`;
}

function deltaToneClass(value: number | null | undefined): string {
  if (value === null || value === undefined || value === 0) return '';
  return value > 0 ? 'is-up' : 'is-down';
}

function formatOptionLabel(option: HistoryBaseSnapshotOption, dateType: HistoryBaseDateType): string {
  const primaryDate = dateType === 'archive' ? option.archiveDate : option.snapshotDate;
  const secondaryDate = dateType === 'archive' ? `业务 ${option.snapshotDate}` : `归档 ${option.archiveDate}`;
  const stateTag = option.hasBaseRows ? '结构化就绪' : '待回填';
  const activeTag = option.isActive ? ' · 当前生效' : '';
  return `${primaryDate}（${secondaryDate} · ${stateTag}${activeTag}）`;
}

const SORTABLE_COLUMNS: ReadonlyArray<{
  key: BaseHistorySortField;
  label: string;
  compareOnly?: boolean;
  numeric?: boolean;
}> = [
  { key: 'sku', label: 'SKU / 规格', numeric: false },
  { key: 'spu', label: 'SPU', numeric: false },
  { key: 'availableStock', label: '可用库存', numeric: true },
  { key: 'deltaAvailableStock', label: '可用变化', compareOnly: true, numeric: true },
  { key: 'totalInventory', label: '总库存', numeric: true },
  { key: 'deltaTotalInventory', label: '总库变化', compareOnly: true, numeric: true },
  { key: 'salesYesterday', label: '昨日销量', numeric: true },
  { key: 'sales7d', label: '近7天销量', numeric: true },
  { key: 'deltaSales7d', label: '7D变化', compareOnly: true, numeric: true },
  { key: 'sales30d', label: '近30天销量', numeric: true },
  { key: 'deltaSales30d', label: '30D变化', compareOnly: true, numeric: true },
  { key: 'sales90d', label: '近90天销量', numeric: true },
  { key: 'price30d', label: '30D客单价', numeric: true },
];

export const HistoryBaseSalesPage = memo(function HistoryBaseSalesPage({
  isActive = true,
}: HistoryBaseSalesPageProps) {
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
      setDatesError(error instanceof Error ? error.message : '加载历史快照日期失败');
    } finally {
      if (!signal?.aborted) setDatesLoading(false);
    }
  }, [initialDateParam]);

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
          `已加载 ${data.snapshot.snapshotDate} ${data.scopeLabel}口径共 ${data.totalMatched} 个 SKU`,
        );
      } catch (error) {
        if (signal?.aborted) return;
        setQueryError(error instanceof Error ? error.message : '查询历史基础库销数据失败');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [],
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
      setStatusAnnouncement(`已按 ${field} ${nextDir === 'asc' ? '升序' : '降序'}排列`);
    },
    [sortBy, sortDir],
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
      downloadHistoryBaseCsv(exportRes);
      if (exportRes.hasMore) {
        setExportNotice(
          `命中 ${exportRes.totalMatched} 条记录，受单次导出上限限制仅导出前 ${exportRes.items.length} 条；请缩小搜索或口径范围后分批导出。`,
        );
      } else {
        setExportNotice(`已导出全部 ${exportRes.items.length} 条记录至 CSV。`);
      }
      setStatusAnnouncement(`已导出 ${exportRes.items.length} 行 CSV`);
    } catch (error) {
      setQueryError(error instanceof Error ? error.message : '导出历史 CSV 失败');
    } finally {
      setExporting(false);
    }
  }, [queryPayload, exporting]);

  const totalMatched = response?.totalMatched ?? 0;
  const pageIndex = Math.floor(offset / limit) + 1;
  const totalPages = Math.max(1, Math.ceil(totalMatched / limit));

  return (
    <div className="history-base-sales-page">
      <div className="history-sr-status" role="status" aria-live="polite">
        {statusAnnouncement}
      </div>

      <section className="history-header-card" aria-label="历史快照页面说明与操作">
        <div className="history-header-title-group">
          <div className="history-title-row">
            <History size={20} aria-hidden="true" />
            <h1>历史基础库销快照</h1>
            <span className="history-readonly-badge">
              <Lock size={12} aria-hidden="true" />
              只读隔离
            </span>
          </div>
          <p className="history-subtitle">
            独立查询与对比历史各日的基础库存（可用/海外在途/生产在途/总库存）及销量数据；不会切换或改动当前补货工作台状态。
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
            刷新
          </button>
          <button
            type="button"
            className="hud-btn hud-btn-primary"
            disabled={exporting || !response || response.items.length === 0}
            onClick={() => void handleExportCsv()}
          >
            <Download size={14} aria-hidden="true" />
            {exporting ? '正在导出…' : '导出当前筛选 CSV'}
          </button>
        </div>
      </section>

      <section className="history-controls-card" aria-label="历史快照筛选条件">
        <div className="history-controls-row">
          <div className="history-field">
            <label>日期口径</label>
            <div className="history-date-type-toggle" role="group" aria-label="日期口径">
              <button
                type="button"
                className={`history-date-type-btn ${dateType === 'snapshot' ? 'is-active' : ''}`}
                onClick={() => setDateType('snapshot')}
              >
                按业务日期
              </button>
              <button
                type="button"
                className={`history-date-type-btn ${dateType === 'archive' ? 'is-active' : ''}`}
                onClick={() => setDateType('archive')}
              >
                按归档日期
              </button>
            </div>
          </div>

          <div className="history-field history-field--wide">
            <label htmlFor="history-primary-select">主查询日期 / 版本</label>
            <Select
              disabled={datesLoading || !dateOptions.length}
              value={selectedVersion}
              onValueChange={handleSelectPrimaryVersion}
            >
              <SelectTrigger id="history-primary-select" className="history-select w-full">
                <SelectValue placeholder="暂无可用历史快照" />
              </SelectTrigger>
              <SelectContent className="frosted-popover">
                {dateOptions.map((option) => (
                  <SelectItem key={option.storageVersion} value={option.storageVersion}>
                    {formatOptionLabel(option, dateType)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="history-field history-field--wide">
            <label htmlFor="history-compare-select">双日对比快照（可选）</label>
            <Select
              disabled={datesLoading}
              value={compareVersion}
              onValueChange={(value) => {
                setCompareVersion(value);
                setOffset(0);
              }}
            >
              <SelectTrigger id="history-compare-select" className="history-select w-full">
                <SelectValue placeholder="不开启对比（单日视图）" />
              </SelectTrigger>
              <SelectContent className="frosted-popover">
                <SelectItem value="">不开启对比（单日视图）</SelectItem>
                {dateOptions
                  .filter((option) => option.storageVersion !== selectedVersion)
                  .map((option) => (
                    <SelectItem key={option.storageVersion} value={option.storageVersion}>
                      {formatOptionLabel(option, dateType)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div className="history-field history-field--wide">
            <label htmlFor="history-keyword-input">关键字搜索（SKU / SPU / 颜色 / 品类）</label>
            <div className="history-search-wrap">
              <Search size={14} className="history-search-icon" aria-hidden="true" />
              <input
                id="history-keyword-input"
                type="search"
                className="history-input"
                placeholder="输入 SKU、SPU、颜色或品类…"
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
              />
              {keywordInput && (
                <button
                  type="button"
                  className="history-clear-btn"
                  aria-label="清空搜索"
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

        <div className="history-scope-tabs" role="group" aria-label="统计口径">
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
              {BASE_INVENTORY_SCOPE_LABELS[itemScope]}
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
              重试
            </button>
          )}
        </div>
      )}

      {response && (
        <section className="history-kpi-grid" aria-label="命中范围汇总指标">
          <div className="history-kpi-card">
            <span className="history-kpi-label">命中 SKU 数</span>
            <strong className="history-kpi-value">{formatMetric(response.summary.matchedSkus)}</strong>
            {hasCompare && (
              <span className="history-kpi-delta">
                主期 {response.summary.primaryMatchedSkus} / 对比 {response.summary.compareMatchedSkus}
              </span>
            )}
          </div>
          <div className="history-kpi-card">
            <span className="history-kpi-label">可用库存合计</span>
            <strong className="history-kpi-value">{formatMetric(response.summary.availableStock)}</strong>
            {hasCompare && (
              <span className={`history-kpi-delta ${deltaToneClass(response.summary.deltaAvailableStock)}`}>
                较对比期 {formatDelta(response.summary.deltaAvailableStock)}
              </span>
            )}
          </div>
          <div className="history-kpi-card">
            <span className="history-kpi-label">总库存合计</span>
            <strong className="history-kpi-value">{formatMetric(response.summary.totalInventory)}</strong>
            {hasCompare && (
              <span className={`history-kpi-delta ${deltaToneClass(response.summary.deltaTotalInventory)}`}>
                较对比期 {formatDelta(response.summary.deltaTotalInventory)}
              </span>
            )}
          </div>
          <div className="history-kpi-card">
            <span className="history-kpi-label">昨日销量合计</span>
            <strong className="history-kpi-value">{formatMetric(response.summary.salesYesterday)}</strong>
            {hasCompare && (
              <span className={`history-kpi-delta ${deltaToneClass(response.summary.deltaSalesYesterday)}`}>
                较对比期 {formatDelta(response.summary.deltaSalesYesterday)}
              </span>
            )}
          </div>
          <div className="history-kpi-card">
            <span className="history-kpi-label">近7天销量合计</span>
            <strong className="history-kpi-value">{formatMetric(response.summary.sales7d)}</strong>
            {hasCompare && (
              <span className={`history-kpi-delta ${deltaToneClass(response.summary.deltaSales7d)}`}>
                较对比期 {formatDelta(response.summary.deltaSales7d)}
              </span>
            )}
          </div>
          <div className="history-kpi-card">
            <span className="history-kpi-label">近30天销量合计</span>
            <strong className="history-kpi-value">{formatMetric(response.summary.sales30d)}</strong>
            {hasCompare && (
              <span className={`history-kpi-delta ${deltaToneClass(response.summary.deltaSales30d)}`}>
                较对比期 {formatDelta(response.summary.deltaSales30d)}
              </span>
            )}
          </div>
        </section>
      )}

      <section className="history-table-card" aria-label="历史基础库销明细">
        {response && (
          <div className="history-table-meta">
            <div>
              <span>
                主快照：<strong>{response.snapshot.snapshotDate}</strong>（版本{' '}
                <code>{response.snapshot.manifestVersion}</code>）
              </span>
              {response.compareSnapshot && (
                <span>
                  {' '}
                  · 对比快照：<strong>{response.compareSnapshot.snapshotDate}</strong>（版本{' '}
                  <code>{response.compareSnapshot.manifestVersion}</code>）
                </span>
              )}
            </div>
            <span className="history-source-pill">
              {response.source === 'base_table' ? '结构化历史表直查' : '按需回退读取（后台同步构建索引）'}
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
                ? `${response.snapshot.snapshotDate} ${response.scopeLabel}历史基础库存与销量明细`
                : '历史基础库存与销量明细'}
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
                        <span>{col.label}</span>
                        <ArrowUpDown size={12} className="history-sort-icon" aria-hidden="true" />
                      </button>
                    </th>
                  );
                })}
                <th scope="col">海外在途</th>
                <th scope="col">生产在途</th>
                <th scope="col">品类</th>
                {hasCompare && <th scope="col">对比状态</th>}
              </tr>
            </thead>
            <tbody>
              {loading && !response?.items.length ? (
                <tr>
                  <td colSpan={hasCompare ? 17 : 12} className="history-empty-state">
                    正在加载历史基础库销数据…
                  </td>
                </tr>
              ) : !response || response.items.length === 0 ? (
                <tr>
                  <td colSpan={hasCompare ? 17 : 12} className="history-empty-state">
                    当前筛选条件下无匹配的历史 SKU 数据
                  </td>
                </tr>
              ) : (
                response.items.map((row) => (
                  <tr key={row.sku}>
                    <th scope="row">
                      <div className="history-sku-stack">
                        <span>{row.sku}</span>
                        <span className="history-sku-sub">
                          {[row.color, row.size, row.productStatus].filter(Boolean).join(' · ') || '—'}
                        </span>
                      </div>
                    </th>
                    <td data-label="SPU">{row.spu || '—'}</td>
                    <td data-label="可用库存" className="history-num-cell">
                      {formatMetric(row.availableStock)}
                    </td>
                    {hasCompare && (
                      <td data-label="可用变化" className="history-num-cell">
                        <span className={`history-delta-badge ${deltaToneClass(row.deltaAvailableStock)}`}>
                          {formatDelta(row.deltaAvailableStock) || '—'}
                        </span>
                      </td>
                    )}
                    <td data-label="总库存" className="history-num-cell">
                      {formatMetric(row.totalInventory)}
                    </td>
                    {hasCompare && (
                      <td data-label="总库变化" className="history-num-cell">
                        <span className={`history-delta-badge ${deltaToneClass(row.deltaTotalInventory)}`}>
                          {formatDelta(row.deltaTotalInventory) || '—'}
                        </span>
                      </td>
                    )}
                    <td data-label="昨日销量" className="history-num-cell">
                      {formatMetric(row.salesYesterday)}
                    </td>
                    <td data-label="近7天销量" className="history-num-cell">
                      {formatMetric(row.sales7d)}
                    </td>
                    {hasCompare && (
                      <td data-label="7D变化" className="history-num-cell">
                        <span className={`history-delta-badge ${deltaToneClass(row.deltaSales7d)}`}>
                          {formatDelta(row.deltaSales7d) || '—'}
                        </span>
                      </td>
                    )}
                    <td data-label="近30天销量" className="history-num-cell">
                      {formatMetric(row.sales30d)}
                    </td>
                    {hasCompare && (
                      <td data-label="30D变化" className="history-num-cell">
                        <span className={`history-delta-badge ${deltaToneClass(row.deltaSales30d)}`}>
                          {formatDelta(row.deltaSales30d) || '—'}
                        </span>
                      </td>
                    )}
                    <td data-label="近90天销量" className="history-num-cell">
                      {formatMetric(row.sales90d)}
                    </td>
                    <td data-label="30D客单价" className="history-num-cell">
                      {formatMetric(row.price30d, 2)}
                    </td>
                    <td data-label="海外在途" className="history-num-cell">
                      {formatMetric(row.overseasInTransit)}
                    </td>
                    <td data-label="生产在途" className="history-num-cell">
                      {formatMetric(row.productionInTransit)}
                    </td>
                    <td data-label="品类">{row.category || '—'}</td>
                    {hasCompare && (
                      <td data-label="对比状态">
                        <span
                          className={`history-presence-tag ${
                            row.presenceStatus === 'primary_only'
                              ? 'is-primary'
                              : row.presenceStatus === 'compare_only'
                                ? 'is-compare'
                                : ''
                          }`}
                        >
                          {PRESENCE_TEXT[row.presenceStatus]}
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
            第 {pageIndex} / {totalPages} 页 · 共 {totalMatched} 条
          </span>
          <div className="history-pagination-controls">
            <label htmlFor="history-limit-select" style={{ fontSize: 12 }}>
              每页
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
              首页
            </button>
            <button
              type="button"
              className="hud-btn hud-btn-ghost"
              disabled={loading || offset === 0}
              onClick={() => setOffset((prev) => Math.max(0, prev - limit))}
            >
              上一页
            </button>
            <button
              type="button"
              className="hud-btn hud-btn-ghost"
              disabled={loading || !response?.hasMore}
              onClick={() => setOffset((prev) => prev + limit)}
            >
              下一页
            </button>
          </div>
        </div>
      </section>
    </div>
  );
});

export default HistoryBaseSalesPage;
