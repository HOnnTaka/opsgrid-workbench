import {
  memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type ClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Check, ClipboardPaste, Copy, Eye, History, Pencil, RotateCcw, Search, Sparkles, Tags, Trash2,
} from 'lucide-react';
import { AgGridReact } from 'ag-grid-react';
import {
  CellSpanModule, TextEditorModule,
  type ColDef, type ColGroupDef, type GetRowIdParams, type GridApi, type ICellRendererParams, type RowClassParams,
} from 'ag-grid-community';
import { toast } from 'sonner';
import { getAppZoomFactor, getZoomedBoundingClientRect, getZoomedViewportSize } from '@/lib/viewport-zoom';
import { useLocale } from '@/i18n';
import type {
  MaintenanceContextMenuAction,
  MaintenanceContextMenuTarget,
} from '@/components/business-ui/MaintenanceContextMenu';
import {
  targetDeviation, targetQuarterTotals, targetSalesDeviation, targetWorkbookRowKey,
  type TargetQuarter, type TargetWorkbookSales, type TargetWorkbookSalesRow,
} from '@shared/target-workbook';
import { parseCategory, type TargetMatrixItem } from './target-monthly-service';
import { getPositionTierDesc, type PositionTier } from './style-position-service';
import { SpuCardImage } from './SpuCardImage';
import { PositionBadge } from './SkuCountryComparisonDrawer';
import { parseTargetClipboard, parseTargetQuantity } from './target-workbook-input';
import {
  useWorkbookSelection, workbookPosition, workbookRange, workbookTextEditor, type WorkbookPosition, type WorkbookSelection,
} from './target-workbook-selection';
import {
  getWorkbookClipboard, readWorkbookClipboard, setWorkbookClipboard, workbookClipboardFormats, writeWorkbookClipboard,
} from './workbook-clipboard';
import {
  resolveInitialTargetWorkbookLayoutTier,
  resolveTargetWorkbookLayoutTier,
  resolveTargetWorkbookPinConfig,
} from './target-workbook-responsive';
import './target-workbook-grid.css';
import {
  WORKBOOK_GRID_SHARED_PROPS,
  createWorkbookDefaultColDef,
  createWorkbookGridTheme,
  isPlainPrimaryMouseClick,
  registerWorkbookGridModules,
  syncWorkbookFocusedCell,
} from './workbook/workbook-grid-shared';

registerWorkbookGridModules([CellSpanModule, TextEditorModule]);

const themeOverrides = {
  headerBackgroundColor: 'var(--target-workbook-header)',
  headerTextColor: 'var(--target-workbook-header-text)',
  spacing: 5,
};
// 汇总视图保留行间横线以区分款式分组；单国视图每行就是一个款式，横线只会制造噪声。
const theme = createWorkbookGridTheme(themeOverrides);
const themeWithoutRowBorders = createWorkbookGridTheme({ ...themeOverrides, rowBorder: false });
const monthFromTarget = (id: string) => id.startsWith('target:') ? id.slice(7) : null;
const monthFromForecast = (id: string) => id.startsWith('forecast:') ? id.slice(9) : null;
const readOnlyCell = 'target-workbook-readonly';
const readOnlyNumber = `target-workbook-number ${readOnlyCell}`;
const EDITABLE_TIERS: readonly PositionTier[] = ['T0', 'T1', 'T2', '新品', '礼品', '淘汰'];
const defaultColDef = createWorkbookDefaultColDef<WorkbookRow>();
const siteClass: Record<TargetMatrixItem['country'], string> = {
  菲律宾: 'ph', 印度尼西亚: 'id', 泰国: 'th', 马来西亚: 'my', 越南: 'vn',
};
const compactSiteLabel: Record<TargetMatrixItem['country'], string> = {
  菲律宾: '菲', 印度尼西亚: '印', 泰国: '泰', 马来西亚: '马', 越南: '越',
};

type WorkbookRow = {
  target: TargetMatrixItem;
  draftMonths: ReadonlySet<string>;
  isTierDraft: boolean;
  sales?: TargetWorkbookSalesRow;
  tier: string;
  category: string;
  styleKey: string;
  styleImage?: string;
  firstOfStyle: boolean;
  totals: Record<number, ReturnType<typeof targetQuarterTotals>>;
};
export type WorkbookCell = { row: TargetMatrixItem; month: string };
export type TargetWorkbookEdit = WorkbookCell & { value: number | null; original?: number | null };
export type TargetWorkbookTierEdit = { row: TargetMatrixItem; tier: PositionTier; original: PositionTier };
type Props = {
  rows: TargetMatrixItem[];
  quarters: TargetQuarter[];
  sales?: TargetWorkbookSales;
  loading: boolean;
  editable: boolean;
  /** 是否绘制行间横向分割线；单国视图传 false。 */
  rowDividers?: boolean;
  drafts: Record<string, number | null>;
  draftTierKeys?: ReadonlySet<string>;
  getTier: (row: TargetMatrixItem) => string;
  onEdit: (updates: TargetWorkbookEdit[]) => void;
  onEditTier?: (update: TargetWorkbookTierEdit) => void;
  onRevertTier?: (row: TargetMatrixItem) => void;
  onHistory: (cell: WorkbookCell) => void;
  onImage: (src: string, title: string) => void;
  onStyle: (spu: string) => void;
  onOnlyStyle?: (spu: string) => void;
  onOpenContextMenu: (target: MaintenanceContextMenuTarget) => void;
  onSort: (column: 'spu' | 'sales' | 'current_month' | 'target') => void;
};

const getRowId = ({ data }: GetRowIdParams<WorkbookRow>) => data.target.key;

function collectEditableTargetsInRange(
  api: GridApi<WorkbookRow>,
  range: NonNullable<ReturnType<typeof workbookRange>>,
): TargetWorkbookEdit[] {
  const columns = api.getAllDisplayedColumns();
  const edits: TargetWorkbookEdit[] = [];
  for (let rowIndex = range.top; rowIndex <= range.bottom; rowIndex++) {
    const row = api.getDisplayedRowAtIndex(rowIndex)?.data?.target;
    if (!row) continue;
    for (let colIndex = range.left; colIndex <= range.right; colIndex++) {
      const month = monthFromTarget(columns[colIndex]?.getColId() || '');
      if (!month) continue;
      edits.push({
        row,
        month,
        value: null,
        original: row.monthlyTargets[month] ?? null,
      });
    }
  }
  return edits;
}

function resolveWorkbookAnchorMonth(sales?: TargetWorkbookSales): string | null {
  if (sales?.anchorMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(sales.anchorMonth)) return sales.anchorMonth;
  if (sales?.snapshotDate && /^\d{4}-(0[1-9]|1[0-2])/.test(sales.snapshotDate)) return sales.snapshotDate.slice(0, 7);
  return null;
}

function isPastWorkbookMonth(month: string, sales?: TargetWorkbookSales): boolean {
  const anchor = resolveWorkbookAnchorMonth(sales);
  return Boolean(anchor && month < anchor);
}

function forecastBasis(
  row: WorkbookRow,
  month: string,
  sales: TargetWorkbookSales | undefined,
  numberFormat: Intl.NumberFormat,
  t: (zh: string, en: string) => string,
  tf: (zh: string, en: string, vars?: Record<string, string | number | null | undefined>) => string,
  td: (text: string | null | undefined) => string,
) {
  if (isPastWorkbookMonth(month, sales)) {
    const actual = row.sales?.forecast[month] ?? null;
    const archive = sales?.actualArchives?.[month];
    if (archive && actual != null) {
      return tf(
        '实际销量 {actual}；来源：{month} 月度 30D 封存归档（{date} 快照）',
        'Actual sales {actual}; source: {month} 30D sealed archive ({date} snapshot)',
        { actual: numberFormat.format(actual), month, date: archive.snapshotDate },
      );
    }
    if (archive) {
      return tf(
        '历史月份不预测；{month} 月度 30D 封存归档（{date}）中无该款该站点销量记录',
        'No forecast for past months; no sales record for this style & site in {month} 30D archive ({date})',
        { month, date: archive.snapshotDate },
      );
    }
    return tf(
      '历史月份不预测；暂无 {month} 月度 30D 封存归档',
      'No forecast for past months; {month} 30D archive unavailable',
      { month },
    );
  }
  const factor = sales?.factors[month]?.[row.target.country];
  const base = row.sales?.current.sales30d;
  if (factor == null) return t('该月没有增长指数', 'No growth index for this month');
  if (base == null) return t('当前快照缺少近 30 天销量', 'Missing 30D sales in current snapshot');
  return tf(
    '近 30 天销量 {base} × 相对指数 {factor}；来源：{source}',
    '30D sales {base} × relative index {factor}; source: {source}',
    { base: numberFormat.format(base), factor, source: td(sales?.factorSource) },
  );
}

type PasteTarget = WorkbookPosition & { rowKey: string; range: WorkbookSelection | null };
type TierMenuTarget = { rowIndex: number; rowKey: string; x: number; y: number; width: number };

const WorkbookThumbnail = memo(function WorkbookThumbnail({ src, spu, onImage }: { src: string; spu: string; onImage: Props['onImage'] }) {
  // 与排行页共用 SpuCardImage 缩略图链路：内存 LRU 同步命中 → IndexedDB → 鉴权代理 → 原链接。
  const { t, tf } = useLocale();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  return (
    <button type="button" tabIndex={-1} className="target-workbook-image" onClick={() => onImage(src, spu)} aria-label={tf('查看 {spu} 图片', 'View image for {spu}', { spu })}>
      {failed ? t('查看图片', 'View Image') : <SpuCardImage src={src} alt="" size="thumb" className="bg-none" onAllFailed={() => setFailed(true)} />}
    </button>
  );
});

export const TargetWorkbookGrid = memo(function TargetWorkbookGrid({
  rows, quarters, sales, loading, editable, rowDividers = true, drafts, draftTierKeys, getTier, onEdit, onEditTier, onRevertTier, onHistory, onImage, onStyle, onOnlyStyle, onOpenContextMenu, onSort,
}: Props) {
  const { locale, isEn, t, tf, td, tc, agGridLocale } = useLocale();
  const intlLocale = locale === 'en' ? 'en-US' : 'zh-CN';
  const numberFormat = useMemo(
    () => new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 2 }),
    [intlLocale],
  );
  const percentFormat = useMemo(
    () => new Intl.NumberFormat(intlLocale, { style: 'percent', maximumFractionDigits: 1, minimumFractionDigits: 1 }),
    [intlLocale],
  );
  const displayNumber = useCallback(
    ({ value }: { value: number | null }) => (value == null ? '—' : numberFormat.format(value)),
    [numberFormat],
  );
  const clipboardError = t('目标销量须为非负数字，空白表示清除。', 'Target sales must be a non-negative number, or blank to clear.');
  const gridRef = useRef<AgGridReact<WorkbookRow>>(null);
  const editStart = useRef<(WorkbookCell & { value: number | null }) | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const {
    overlayRef, announcementRef, selection, clear: clearSelection, refresh: refreshSelection,
    retainAt: retainSelectionAt, extend: extendSelection,
    onPointerDown, onClick: onSelectionClick,
  } = useWorkbookSelection(wrapperRef, gridRef);
  const getRowClass = useCallback(({ data }: RowClassParams<WorkbookRow>) => data
    ? `target-workbook-site-${siteClass[data.target.country]}${rowDividers && data.firstOfStyle ? ' target-workbook-style-start' : ''}`
    : undefined, [rowDividers]);
  const [layoutTier, setLayoutTier] = useState(resolveInitialTargetWorkbookLayoutTier);
  const [tierMenu, setTierMenu] = useState<TierMenuTarget | null>(null);
  const tierMenuRef = useRef<HTMLDivElement>(null);
  const dismissTierMenu = useCallback(() => setTierMenu(null), []);
  useEffect(() => {
    const element = wrapperRef.current;
    if (!element) return;
    const syncTier = (width: number) => setLayoutTier(resolveTargetWorkbookLayoutTier(width || window.innerWidth));
    syncTier(element.clientWidth);
    const observer = new ResizeObserver(([entry]) => syncTier(entry.contentRect.width || element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!tierMenu) return;
    const element = tierMenuRef.current;
    if (!element) return;
    const inset = 6;
    const { width: vw, height: vh } = getZoomedViewportSize();
    element.style.minWidth = `${tierMenu.width}px`;
    element.style.left = `${Math.max(inset, Math.min(tierMenu.x, vw - element.offsetWidth - inset))}px`;
    element.style.top = `${Math.max(inset, Math.min(tierMenu.y, vh - element.offsetHeight - inset))}px`;
  }, [tierMenu, editable]);
  useEffect(() => {
    if (!tierMenu) return;
    const selectedBtn = tierMenuRef.current?.querySelector<HTMLButtonElement>('button[aria-selected="true"]');
    (selectedBtn ?? tierMenuRef.current?.querySelector('button'))?.focus({ preventScroll: true });
    const close = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !tierMenuRef.current?.contains(event.target)) dismissTierMenu();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('resize', dismissTierMenu);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('resize', dismissTierMenu);
    };
  }, [tierMenu, dismissTierMenu]);
  useEffect(() => {
    clearSelection();
    dismissTierMenu();
  }, [rows, quarters, layoutTier, clearSelection, dismissTierMenu]);

  const salesByKey = useMemo(() => new Map(sales?.rows.map((row) => [targetWorkbookRowKey(row.spu, row.country), row])), [sales]);
  const rowData = useMemo(() => {
    const draftsByRow = new Map<string, Set<string>>();
    for (const key of Object.keys(drafts)) {
      const separator = key.lastIndexOf('|');
      const rowKey = key.slice(0, separator).toUpperCase();
      const months = draftsByRow.get(rowKey) ?? new Set<string>();
      months.add(key.slice(separator + 1));
      draftsByRow.set(rowKey, months);
    }
    const imagesByStyle = new Map<string, string>();
    for (const target of rows) {
      const styleKey = target.spu.toUpperCase();
      if (target.image && !imagesByStyle.has(styleKey)) imagesByStyle.set(styleKey, target.image);
    }
    let previousStyle: string | undefined;
    return rows.map((target): WorkbookRow => {
      const metrics = salesByKey.get(targetWorkbookRowKey(target.spu, target.country));
      const styleKey = target.spu.toUpperCase();
      const firstOfStyle = previousStyle !== styleKey;
      previousStyle = styleKey;
      return {
        target, sales: metrics, tier: getTier(target), category: parseCategory(target.category || '').gender || '—',
        styleKey, styleImage: imagesByStyle.get(styleKey), firstOfStyle,
        draftMonths: draftsByRow.get(target.key.toUpperCase()) ?? new Set(),
        isTierDraft: draftTierKeys?.has(target.key.toUpperCase()) ?? false,
        totals: Object.fromEntries(quarters.map((quarter) => [quarter.index, targetQuarterTotals(
          quarter.months.map((month) => target.monthlyTargets[month] ?? null),
          quarter.months.map((month) => metrics?.forecast[month] ?? null),
          target.customerPrice,
        )])),
      };
    });
  }, [rows, salesByKey, quarters, drafts, draftTierKeys, getTier]);

  const pinConfig = useMemo(() => resolveTargetWorkbookPinConfig(layoutTier), [layoutTier]);

  const columnDefs = useMemo((): (ColDef<WorkbookRow> | ColGroupDef<WorkbookRow>)[] => {
    const pin = { pinned: 'left' as const, lockPinned: true };
    const identifierPin = pinConfig.pinIdentifierCols ? pin : { pinned: null };
    const metaPin = pinConfig.pinMetaCols ? pin : { pinned: null };
    const recent = (key: 'sales30d' | 'sales7d', label: string): ColDef<WorkbookRow> => ({
      colId: key, headerName: label, width: pinConfig.tier === 'narrow' ? 76 : 104,
      valueGetter: ({ data }) => data?.sales?.current[key] ?? null, valueFormatter: displayNumber,
      cellClass: readOnlyNumber,
      cellClassRules: {
        'target-workbook-above': ({ data }) => targetSalesDeviation(data?.sales?.current[key] ?? null, data?.sales?.previous?.[key] ?? null) === 'above',
        'target-workbook-below': ({ data }) => targetSalesDeviation(data?.sales?.current[key] ?? null, data?.sales?.previous?.[key] ?? null) === 'below',
      },
      tooltipValueGetter: ({ data }) => data?.sales?.previous?.[key] != null
        ? tf('上期 {date}：{value}', 'Prev {date}: {value}', {
            date: sales?.previousDate ?? '',
            value: numberFormat.format(data.sales.previous[key]),
          })
        : t('无可用的上期销量', 'No prior period sales available'),
    });
    const image = ({ data }: ICellRendererParams<WorkbookRow>) => data?.styleImage && (pinConfig.enableCellSpan || data.firstOfStyle)
      ? <WorkbookThumbnail key={data.styleImage} src={data.styleImage} spu={data.target.spu} onImage={onImage} /> : null;
    const style = ({ data }: ICellRendererParams<WorkbookRow>) => data
      ? <button type="button" tabIndex={-1} className="target-workbook-style" onClick={() => onStyle(data.target.spu)}>{data.target.spu}</button> : null;
    const meta: ColDef<WorkbookRow>[] = [
      {
        ...metaPin, colId: 'image', headerName: t('图片', 'Image'), width: pinConfig.imageWidth, minWidth: 44,
        field: 'styleKey',
        spanRows: pinConfig.enableCellSpan ? ({ valueA, valueB }) => !!valueA && valueA === valueB : false,
        cellClass: 'target-workbook-image-cell', cellRenderer: image,
        cellClassRules: { 'target-workbook-image-start': ({ node }) => rowDividers && (node.rowIndex ?? 0) > 0 },
      },
      { ...identifierPin, colId: 'style', headerName: t('款号', 'Style'), width: pinConfig.styleWidth, field: 'target.spu', cellRenderer: style, cellClass: 'target-workbook-identifier' },
      {
        ...metaPin,
        colId: 'category',
        headerName: t('类型', 'Type'),
        width: 64,
        minWidth: 56,
        hide: pinConfig.hideAuxiliaryMeta,
        field: 'category',
        valueFormatter: ({ value }) => (value && value !== '—' ? td(String(value)) : '—'),
        cellClass: readOnlyCell,
      },
      {
        ...metaPin,
        colId: 'craft',
        headerName: t('工艺', 'Craft'),
        width: 66,
        minWidth: 56,
        hide: pinConfig.hideAuxiliaryMeta,
        valueGetter: ({ data }) => (data?.target.craft ? td(data.target.craft) : '—'),
        cellClass: readOnlyCell,
      },
      {
        ...identifierPin, colId: 'country', headerName: t('站点', 'Market'), width: pinConfig.countryWidth, field: 'target.country', cellClass: 'target-workbook-identifier',
        valueFormatter: ({ value }) => {
          if (!value) return '';
          const str = String(value);
          if (isEn) return tc(str, pinConfig.compactCountryLabel);
          return pinConfig.compactCountryLabel
            ? (compactSiteLabel[str as TargetMatrixItem['country']] || str)
            : str;
        },
      },
      { ...metaPin, colId: 'price', headerName: t('客价', 'ASP'), width: 66, minWidth: 56, hide: pinConfig.hideAuxiliaryMeta, field: 'target.customerPrice', valueFormatter: displayNumber, cellClass: readOnlyNumber },
      {
        ...metaPin,
        colId: 'tier',
        headerName: t('款式定位', 'Style Tier'),
        width: pinConfig.tier === 'narrow' ? 66 : 84,
        field: 'tier',
        cellClassRules: {
          [readOnlyCell]: () => !editable || !onEditTier,
          'target-workbook-draft': ({ data }) => Boolean(data?.isTierDraft),
        },
        tooltipValueGetter: ({ data }) => {
          if (!editable || !onEditTier) return undefined;
          return data?.isTierDraft
            ? t('待保存款式定位草稿（单击修改或按 Delete 撤销）', 'Unsaved style tier draft (click to edit or press Delete to revert)')
            : t('单击修改款式定位', 'Click to edit style tier');
        },
        cellRenderer: ({ data, value, node, eGridCell }: ICellRendererParams<WorkbookRow>) => {
          if (!data) return null;
          const tierVal = value || '未找到';
          const badgeTitle = tf('定位: {tier}', 'Tier: {tier}', { tier: td(tierVal) });
          if (!editable || !onEditTier) {
            return (
              <div className="target-workbook-tier-display">
                <PositionBadge tier={tierVal} block title={badgeTitle} />
              </div>
            );
          }
          return (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                if (node.rowIndex == null) return;
                openTierMenu(node.rowIndex, eGridCell);
              }}
              className="target-workbook-tier-trigger"
              title={t('单击修改款式定位', 'Click to edit style tier')}
            >
              <PositionBadge tier={tierVal} block title={badgeTitle} />
            </button>
          );
        },
      },
    ];
    const metrics: ColDef<WorkbookRow>[] = [
      recent('sales30d', t('近30天销量', '30D Sales')),
      recent('sales7d', t('近7天销量', '7D Sales')),
    ];
    const periods: ColGroupDef<WorkbookRow>[] = quarters.map((quarter) => {
      const pastCount = quarter.months.filter((month) => isPastWorkbookMonth(month, sales)).length;
      const totals = (field: 'target' | 'forecast' | 'ratio' | 'gmv', headerName: string): ColDef<WorkbookRow> => ({
        colId: `quarter:${quarter.index}:${field}`, headerName, width: field === 'gmv' ? 112 : 102,
        headerClass: 'target-workbook-total-header',
        cellClass: readOnlyNumber,
        valueGetter: ({ data }) => data?.totals[quarter.index]?.[field] ?? null,
        valueFormatter: field === 'ratio' ? ({ value }) => value == null ? '—' : percentFormat.format(value) : displayNumber,
        tooltipValueGetter: ({ data }) => {
          const covered = data?.totals[quarter.index]?.covered ?? 0;
          if (field === 'forecast' || field === 'ratio') {
            if (pastCount === 3) {
              return tf('实际销量覆盖 {covered}/3 个月', 'Actual sales cover {covered}/3 months', { covered });
            }
            if (pastCount > 0) {
              return tf(
                '含 {past} 个过去月实际销量 + {future} 个月预计销量（覆盖 {covered}/3 个月）',
                '{past} past actual month(s) + {future} forecast month(s) ({covered}/3 months covered)',
                { past: pastCount, future: 3 - pastCount, covered },
              );
            }
            return tf('预计销量覆盖 {covered}/3 个月', 'Forecast sales cover {covered}/3 months', { covered });
          }
          return field === 'gmv'
            ? t('季度目标 × 站点客价', 'Quarterly target × site ASP')
            : t('三个月目标之和', 'Sum of 3-month targets');
        },
      });
      return {
        headerName: quarter.label, groupId: `quarter:${quarter.index}`, marryChildren: true,
        children: [
          ...quarter.months.map((month): ColGroupDef<WorkbookRow> => {
            const past = isPastWorkbookMonth(month, sales);
            return {
              headerName: isEn ? month : `${month.slice(0, 4)}.${Number(month.slice(5))}月`,
              groupId: `month:${month}`,
              marryChildren: true,
              children: [{
                colId: `target:${month}`, headerName: t('目标', 'Target'), width: 90, editable,
                cellEditor: 'agTextCellEditor', valueFormatter: displayNumber,
                valueGetter: ({ data }) => data?.target.monthlyTargets[month] ?? null,
                cellClass: 'target-workbook-number',
                cellClassRules: {
                  [readOnlyCell]: () => !editable,
                  'target-workbook-target': () => editable,
                  'target-workbook-above': ({ data }) => !!data && targetDeviation(data.target.monthlyTargets[month] ?? null, data.sales?.forecast[month] ?? null, data.tier, data.target.country) === 'above',
                  'target-workbook-below': ({ data }) => !!data && targetDeviation(data.target.monthlyTargets[month] ?? null, data.sales?.forecast[month] ?? null, data.tier, data.target.country) === 'below',
                  'target-workbook-draft': ({ data }) => !!data?.draftMonths.has(month),
                },
              }, {
                colId: `forecast:${month}`,
                headerName: past ? t('实际销量', 'Actual') : t('预计销量', 'Forecast'),
                width: 94,
                valueFormatter: displayNumber,
                headerClass: past ? 'target-workbook-actual-header' : 'target-workbook-forecast-header', cellClass: readOnlyNumber,
                valueGetter: ({ data }) => data?.sales?.forecast[month] ?? null,
                tooltipValueGetter: ({ data }) => data ? forecastBasis(data, month, sales, numberFormat, t, tf, td) : '',
              }],
            };
          }),
          { headerName: t('季度统计', 'Quarter Summary'), groupId: `summary:${quarter.index}`, children: [
            totals('target', t('季度目标', 'Qtr Target')),
            totals(
              'forecast',
              pastCount === quarter.months.length
                ? t('实际总销量', 'Actual Total')
                : pastCount > 0
                  ? t('实际＋预计总销量', 'Actual+Fcst')
                  : t('预计总销量', 'Fcst Total'),
            ),
            totals('ratio', t('差值率', 'Target/Fcst')),
            totals('gmv', t('目标 GMV', 'Target GMV')),
          ] },
        ],
      };
    });
    return [...meta, ...metrics, ...periods];
  }, [pinConfig, quarters, editable, sales, rowDividers, onImage, onStyle, onEditTier, locale, isEn, t, tf, td, tc, numberFormat, percentFormat, displayNumber]);

  function applyPasteText(
    clipboard: string,
    sourceColumns?: string,
    fallbackCell?: PasteTarget,
  ) {
    const api = gridRef.current?.api;
    if (!editable || !api) return false;
    const columns = api.getAllDisplayedColumns();
    if (fallbackCell && api.getDisplayedRowAtIndex(fallbackCell.rowIndex)?.data?.target.key !== fallbackCell.rowKey) return false;
    const pasteSelection = fallbackCell ? fallbackCell.range : selection.current;
    const activeRange = pasteSelection ? workbookRange(columns, pasteSelection) : null;
    if (pasteSelection && !activeRange) return false;
    const focused = api.getFocusedCell();
    const anchor = fallbackCell ?? (focused && !focused.rowPinned
      ? { rowIndex: focused.rowIndex, colId: focused.column.getColId() }
      : null);
    const startRowIndex = activeRange ? activeRange.top : anchor?.rowIndex;
    const startColIndex = activeRange
      ? activeRange.left
      : anchor
        ? columns.findIndex((column) => column.getColId() === anchor.colId)
        : -1;
    if (startRowIndex == null || startRowIndex < 0 || startColIndex < 0) return false;

    const selectedTargetMonths: string[] = [];
    if (activeRange) {
      for (let colIdx = activeRange.left; colIdx <= activeRange.right; colIdx++) {
        const month = monthFromTarget(columns[colIdx]?.getColId() || '');
        if (month) selectedTargetMonths.push(month);
      }
    }
    const consecutiveTargetMonths: string[] = [];
    for (let colIdx = startColIndex; colIdx < columns.length; colIdx++) {
      const month = monthFromTarget(columns[colIdx]?.getColId() || '');
      if (month) consecutiveTargetMonths.push(month);
    }

    const hasMultiSelection = Boolean(
      activeRange && (activeRange.bottom > activeRange.top || selectedTargetMonths.length > 1),
    );
    const targetColsForRange = activeRange && activeRange.left !== activeRange.right
      ? selectedTargetMonths
      : consecutiveTargetMonths;
    const useLogicalTargetCols = !sourceColumns || sourceColumns.length === 1;

    const updates = parseTargetClipboard(clipboard, {
      rowAt: (offset) => api.getDisplayedRowAtIndex(startRowIndex + offset)?.data?.target,
      monthAt: (offset) => monthFromTarget(columns[startColIndex + offset]?.getColId() || ''),
      targetMonthAt: (offset) => targetColsForRange[offset] ?? null,
      selectionShape: hasMultiSelection && activeRange
        ? {
            rows: activeRange.bottom - activeRange.top + 1,
            cols: useLogicalTargetCols
              ? Math.max(1, selectedTargetMonths.length)
              : Math.max(1, activeRange.right - activeRange.left + 1),
          }
        : undefined,
      skipReadOnlyColumns: useLogicalTargetCols,
      sourceColumns,
    });
    if (updates === null) {
      toast.error(clipboardError);
      return true;
    }
    if (updates.length) {
      onEdit(
        updates.map((update) => ({
          ...update,
          original: update.row.monthlyTargets[update.month] ?? null,
        })),
      );
      if (updates.length > 1) {
        toast.success(tf('已粘贴 {count} 项月度目标', 'Pasted {count} monthly target(s)', { count: updates.length }));
      }
      return true;
    }
    if (hasMultiSelection && selectedTargetMonths.length === 0) {
      toast.info(t('当前选区不包含可编辑的目标月列', 'Selected range contains no editable target month columns'));
      return true;
    }
    return false;
  }

  function paste(event: ClipboardEvent) {
    const api = gridRef.current?.api;
    if (!editable || !api || !event.currentTarget.contains(event.target as Node) || workbookTextEditor(event.target)) return;
    const clipboard = getWorkbookClipboard(event.clipboardData, 'target');
    if (clipboard && applyPasteText(clipboard.text, clipboard.sourceColumns)) {
      event.preventDefault();
    }
  }

  function openTierMenu(rowIndex: number, anchorEl?: Element | null) {
    const api = gridRef.current?.api;
    const row = api?.getDisplayedRowAtIndex(rowIndex)?.data;
    if (!api || !row || !editable || !onEditTier) return;
    const cellEl =
      anchorEl?.closest('.ag-cell[col-id="tier"]') ||
      wrapperRef.current?.querySelector(`[row-index="${rowIndex}"] .ag-cell[col-id="tier"]`);
    const bounds = cellEl ? getZoomedBoundingClientRect(cellEl, getAppZoomFactor()) : undefined;
    setTierMenu({
      rowIndex,
      rowKey: row.target.key,
      x: bounds?.left ?? 16,
      y: (bounds?.bottom ?? 80) + 2,
      width: Math.min(200, Math.max(bounds?.width ?? 144, 144)),
    });
  }

  function openContextMenu(cell: WorkbookPosition, x: number, y: number) {
    const api = gridRef.current?.api;
    const row = api?.getDisplayedRowAtIndex(cell.rowIndex)?.data;
    if (!api || !row) return;
    const columns = api.getAllDisplayedColumns();
    retainSelectionAt(columns, cell);
    dismissTierMenu();

    const activeSelection = selection.current;
    const range = activeSelection ? workbookRange(columns, activeSelection) : null;
    const selectedTargets = range ? collectEditableTargetsInRange(api, range) : [];
    const month = monthFromTarget(cell.colId);
    const forecastMonth = monthFromForecast(cell.colId);
    const canMutateTarget = editable && (Boolean(month) || selectedTargets.length > 0);
    const pasteTarget: PasteTarget = {
      ...cell,
      rowKey: row.target.key,
      range: activeSelection,
    };

    const customActions: MaintenanceContextMenuAction[] = [
      {
        key: 'copy-cell',
        label: activeSelection ? t('复制选区', 'Copy Selection') : t('复制单元格', 'Copy Cell'),
        icon: Copy,
        iconColor: 'text-primary',
        onSelect: () => copyCell(pasteTarget),
      },
    ];

    if (canMutateTarget) {
      customActions.push({
        key: 'paste-cell',
        label: selectedTargets.length > 1
          ? tf('粘贴至选区 ({count} 格)', 'Paste to Selection ({count})', { count: selectedTargets.length })
          : t('粘贴', 'Paste'),
        icon: ClipboardPaste,
        iconColor: 'text-primary',
        onSelect: () => {
          void handleMenuPaste(pasteTarget);
        },
      });
    }

    if (month && editable) {
      customActions.push({
        key: 'edit-target',
        label: t('编辑目标', 'Edit Target'),
        icon: Pencil,
        iconColor: 'text-indigo-500',
        onSelect: () => {
          clearSelection();
          gridRef.current?.api.startEditingCell({ rowIndex: cell.rowIndex, colKey: cell.colId });
        },
      });
    }

    if (canMutateTarget) {
      customActions.push({
        key: 'clear-target',
        label: selectedTargets.length > 1
          ? tf('清空选区目标 ({count} 格)', 'Clear Selected Targets ({count})', { count: selectedTargets.length })
          : t('清空目标', 'Clear Target'),
        icon: Trash2,
        variant: 'destructive',
        onSelect: () => {
          if (selectedTargets.length > 1) {
            onEdit(selectedTargets);
            toast.success(tf('已清空 {count} 项月度目标', 'Cleared {count} monthly target(s)', { count: selectedTargets.length }));
          } else if (month) {
            onEdit([{ row: row.target, month, value: null, original: row.target.monthlyTargets[month] ?? null }]);
          } else if (selectedTargets.length === 1) {
            onEdit(selectedTargets);
          }
        },
      });
    }

    if (month) {
      customActions.push({
        key: 'cell-history',
        label: t('查看单格历史', 'View Cell History'),
        icon: History,
        iconColor: 'text-sky-600',
        onSelect: () => onHistory({ row: row.target, month }),
      });
    }

    if (forecastMonth) {
      const past = isPastWorkbookMonth(forecastMonth, sales);
      const basisText = forecastBasis(row, forecastMonth, sales, numberFormat, t, tf, td);
      customActions.push({
        key: 'forecast-basis',
        label: past ? t('查看实际销量来源', 'View Actual Sales Source') : t('查看预测依据', 'View Forecast Basis'),
        desc: basisText,
        icon: Sparkles,
        iconColor: 'text-amber-500',
        onSelect: () => {
          toast.info(basisText, {
            description: `${row.target.spu} · ${tc(row.target.country)} · ${forecastMonth}`,
            duration: 6000,
          });
        },
      });
    }

    if (editable && onEditTier) {
      customActions.push({
        key: 'edit-tier',
        label: t('修改款式定位', 'Edit Style Tier'),
        icon: Tags,
        iconColor: 'text-indigo-500',
        onSelect: () => openTierMenu(cell.rowIndex),
      });
      if (row.isTierDraft && onRevertTier) {
        customActions.push({
          key: 'revert-tier',
          label: t('撤销定位修改', 'Revert Tier Edit'),
          icon: RotateCcw,
          iconColor: 'text-amber-600',
          onSelect: () => onRevertTier(row.target),
        });
      }
    }

    customActions.push({
      key: 'style-detail',
      label: t('查看款号详情', 'View Style Details'),
      icon: Eye,
      iconColor: 'text-blue-500',
      onSelect: () => onStyle(row.target.spu),
    });

    if (row.styleImage) {
      customActions.push({
        key: 'preview-image',
        label: t('预览商品大图', 'Preview Product Image'),
        icon: Eye,
        iconColor: 'text-blue-500',
        onSelect: () => {
          if (row.styleImage) onImage(row.styleImage, row.target.spu);
        },
      });
    }

    if (onOnlyStyle) {
      customActions.push({
        key: 'only-spu',
        label: tf('筛选仅看此款 ({spu})', 'Filter to Style ({spu})', { spu: row.target.spu }),
        icon: Search,
        iconColor: 'text-primary',
        onSelect: () => onOnlyStyle(row.target.spu),
      });
    }

    onOpenContextMenu({
      spu: row.target.spu,
      x,
      y,
      type: 'spu',
      customActions,
    });
  }

  function contextMenu(event: ReactMouseEvent<HTMLDivElement>) {
    if (workbookTextEditor(event.target)) return;
    const api = gridRef.current?.api;
    const cell = api && workbookPosition(event.currentTarget, api, event.target, event.clientY);
    if (!cell) return;
    event.preventDefault();
    openContextMenu(cell, event.clientX, event.clientY);
  }

  function copyFormats(cell: WorkbookPosition, range = selection.current) {
    const api = gridRef.current?.api;
    if (!api) return null;
    return workbookClipboardFormats(
      'target',
      api.getAllDisplayedColumns(), range ?? { anchor: cell, end: cell },
      (index) => api.getDisplayedRowAtIndex(index),
      (row, column) => {
        const colId = column.getColId();
        if (colId === 'image') return row.data?.styleImage;
        if (colId.startsWith('quarter:') && colId.endsWith(':ratio')) {
          const ratio = api.getCellValue<number>({ rowNode: row, colKey: column });
          return ratio == null ? null : percentFormat.format(ratio);
        }
        return api.getCellValue<string | number>({ rowNode: row, colKey: column });
      },
    );
  }

  function copy(event: ClipboardEvent<HTMLDivElement>) {
    if (workbookTextEditor(event.target)) return;
    const focused = gridRef.current?.api?.getFocusedCell();
    const cell = selection.current?.anchor ?? (focused && !focused.rowPinned
        ? { rowIndex: focused.rowIndex, colId: focused.column.getColId() } : null);
    const formats = cell && copyFormats(cell, selection.current);
    if (!formats) return;
    event.preventDefault();
    setWorkbookClipboard(event.clipboardData, formats);
  }

  function copyCell(cell: PasteTarget) {
    const formats = copyFormats(cell, cell.range);
    if (!formats) return;
    void writeWorkbookClipboard(formats).then((copied) => {
      if (copied) toast.success(t('已复制', 'Copied'));
      else toast.info(t('当前环境无法通过菜单复制，请使用 Ctrl+C', 'Menu copy is unavailable here; please use Ctrl+C'));
    });
  }

  function gridKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const api = gridRef.current?.api;
    if (!api || !event.currentTarget.contains(event.target as Node) || workbookTextEditor(event.target) || api.getEditingCells().length) return;
    if (event.key === 'Escape' && clearSelection()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (editable && (event.key === 'Delete' || event.key === 'Backspace') && selection.current) {
      const range = workbookRange(api.getAllDisplayedColumns(), selection.current);
      const edits = range ? collectEditableTargetsInRange(api, range) : [];
      if (edits.length > 0) {
        event.preventDefault();
        event.stopPropagation();
        onEdit(edits);
        if (edits.length > 1) {
          toast.success(tf('已清空 {count} 项月度目标', 'Cleared {count} monthly target(s)', { count: edits.length }));
        }
        return;
      }
    }
    const useMenu = (event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu';
    const extend = event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
      && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key);
    if (!useMenu && !extend) return;
    const focused = api.getFocusedCell();
    const element = event.target instanceof Element && event.target.closest('.ag-cell[col-id]');
    if (!element || !focused || focused.rowPinned) return;
    const cell = { rowIndex: focused.rowIndex, colId: focused.column.getColId() };
    event.preventDefault();
    event.stopPropagation();
    if (extend) extendSelection(api, cell, event.key);
    else {
      const bounds = element.getBoundingClientRect();
      openContextMenu(cell, bounds.left, bounds.bottom);
    }
  }

  function closeTierAndFocus(cell: TierMenuTarget) {
    dismissTierMenu();
    const api = gridRef.current?.api;
    if (api?.getDisplayedRowAtIndex(cell.rowIndex)?.data?.target.key === cell.rowKey) api.setFocusedCell(cell.rowIndex, 'tier');
  }

  function tierMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>, target: TierMenuTarget) {
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      event.stopPropagation();
      closeTierAndFocus(target);
      return;
    }
    const { key } = event;
    if (key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Home' && key !== 'End') return;
    const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
    if (!buttons.length) return;
    event.preventDefault();
    const index = buttons.findIndex((button) => button === document.activeElement);
    const next = key === 'Home' ? 0 : key === 'End' ? buttons.length - 1
      : (index + buttons.length + (key === 'ArrowDown' ? 1 : -1)) % buttons.length;
    buttons[next].focus({ preventScroll: true });
  }

  const tierMenuRow = tierMenu && rowData[tierMenu.rowIndex]?.target.key === tierMenu.rowKey ? rowData[tierMenu.rowIndex] : null;

  const handleMenuPaste = async (cell: PasteTarget) => {
    if (!navigator.clipboard?.read) {
      toast.info(t('当前环境不支持菜单直接读取剪贴板，请使用 Ctrl+V 粘贴', 'Direct clipboard read is unavailable; please use Ctrl+V to paste'));
      return;
    }
    try {
      const clipboard = await readWorkbookClipboard(navigator.clipboard, 'target');
      if (!clipboard?.text) {
        toast.info(t('剪贴板没有可粘贴的目标数据', 'No valid target data in clipboard'));
        return;
      }
      applyPasteText(clipboard.text, clipboard.sourceColumns, cell);
    } catch {
      toast.info(t('菜单无法读取完整剪贴板信息，请直接按 Ctrl+V 粘贴', 'Unable to read full clipboard data via menu; please press Ctrl+V'));
    }
  };

  return (
    <div
      className="target-workbook-grid"
      ref={wrapperRef}
      role="region"
      aria-label={t('目标月工作簿', 'Monthly Target Workbook')}
      tabIndex={-1}
      onPasteCapture={paste}
      onCopyCapture={copy}
      onContextMenuCapture={contextMenu}
      onKeyDownCapture={gridKeyDown}
      onPointerDownCapture={onPointerDown}
      onClickCapture={onSelectionClick}
      onWheelCapture={(event) => {
        const activeMenuEl = tierMenuRef.current;
        if (!activeMenuEl || !event.currentTarget.contains(event.target as Node)) return;
        if (activeMenuEl.contains(document.activeElement)) {
          const grid = event.currentTarget;
          (grid.querySelector<HTMLElement>('.ag-cell-focus') ?? grid).focus({ preventScroll: true });
        }
        dismissTierMenu();
      }}
      onDragStartCapture={(event) => {
        if (event.target instanceof Element && event.target.closest('.ag-cell[col-id]')) event.preventDefault();
      }}
    >
        <AgGridReact<WorkbookRow>
        ref={gridRef}
        theme={rowDividers ? theme : themeWithoutRowBorders}
        localeText={agGridLocale}
        rowData={rowData}
        columnDefs={columnDefs}
        defaultColDef={defaultColDef}
        getRowId={getRowId}
        getRowClass={getRowClass}
        enableCellSpan={pinConfig.enableCellSpan}
        {...WORKBOOK_GRID_SHARED_PROPS}
        groupHeaderHeight={27}
        rowHeight={36}
        rowBuffer={4}
        loading={loading && !rowData.length}
        overlayNoRowsTemplate={t('没有符合条件的目标', 'No matching targets')}
        overlayLoadingTemplate={t('正在加载目标…', 'Loading targets…')}
        readOnlyEdit
        stopEditingWhenCellsLoseFocus
        enterNavigatesVerticallyAfterEdit
        onCellEditingStarted={({ data, column, value }) => {
          const month = monthFromTarget(column.getColId());
          if (month && data) editStart.current = { row: data.target, month, value: value ?? null };
        }}
        onCellEditRequest={({ data, column, newValue, oldValue }) => {
          const month = monthFromTarget(column.getColId());
          if (!month || !data || !editable) return;
          const value = parseTargetQuantity(newValue);
          const start = editStart.current;
          editStart.current = null;
          const original = start?.row.key === data.target.key && start.month === month ? start.value : oldValue ?? null;
          if (value === undefined) toast.error(clipboardError);
          else onEdit([{ row: data.target, month, value, original }]);
        }}
        onCellClicked={({ api, data, column, rowIndex, node, event }) => {
          if (!editable || !data || rowIndex == null || !isPlainPrimaryMouseClick(event)) return;
          const mouseEvent = event as MouseEvent | null;
          const colId = column.getColId();
          if (colId === 'tier' && onEditTier) {
            const cellEl = mouseEvent?.target instanceof Element
              ? mouseEvent.target.closest('.ag-cell[col-id="tier"]')
              : null;
            openTierMenu(rowIndex, cellEl);
            return;
          }
          if (monthFromTarget(colId) && column.isCellEditable(node) && api.getEditingCells().length === 0) {
            api.startEditingCell({ rowIndex, colKey: colId });
          }
        }}
        onCellKeyDown={(params) => {
          if (!('column' in params) || !params.data || !(params.event instanceof KeyboardEvent)) return;
          const colId = params.column.getColId();
          if (colId === 'tier' && !params.api.getEditingCells().length && editable && onEditTier && params.rowIndex != null) {
            if (params.event.key === 'Enter' || params.event.key === 'F2') {
              params.event.preventDefault();
              openTierMenu(params.rowIndex);
              return;
            }
            if ((params.event.key === 'Delete' || params.event.key === 'Backspace') && params.data.isTierDraft) {
              params.event.preventDefault();
              onRevertTier?.(params.data.target);
              return;
            }
          }
          const month = monthFromTarget(colId);
          if (!month || params.api.getEditingCells().length) return;
          if (editable && params.event.key === 'Delete') {
            params.event.preventDefault();
            onEdit([{ row: params.data.target, month, value: null, original: params.data.target.monthlyTargets[month] ?? null }]);
          }
        }}
        onCellFocused={(params) => syncWorkbookFocusedCell(params, retainSelectionAt)}
        onColumnHeaderClicked={({ column }) => {
          if (!('getColId' in column)) return;
          const id = column.getColId();
          if (id === 'style') onSort('spu');
          else if (id === 'sales30d') onSort('sales');
          else if (id.startsWith('quarter:') && id.endsWith(':target')) onSort('target');
        }}
        onBodyScroll={refreshSelection}
        onGridSizeChanged={refreshSelection}
        onColumnResized={refreshSelection}
      />
      <div className="target-workbook-selection" ref={overlayRef} aria-hidden="true" hidden>
        <span /><span /><span />
      </div>
      <span className="sr-only" ref={announcementRef} role="status" />
      {tierMenu && tierMenuRow && editable && onEditTier && createPortal(
        <div
          ref={tierMenuRef}
          role="listbox"
          aria-label={t('选择款式定位', 'Select Style Tier')}
          className="target-workbook-menu target-workbook-tier-menu frosted-popover"
          onKeyDown={(event) => tierMenuKeyDown(event, tierMenu)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) dismissTierMenu();
          }}
        >
          <div className="target-workbook-popover-section-label">
            {tf('{spu} · {country}款式定位', '{spu} · {country} Style Tier', {
              spu: tierMenuRow.target.spu,
              country: tc(tierMenuRow.target.country),
            })}
          </div>
          {EDITABLE_TIERS.map((tier) => {
            const isSelected = tierMenuRow.tier === tier;
            return (
              <button
                key={tier}
                role="option"
                aria-selected={isSelected}
                type="button"
                tabIndex={-1}
                className={`target-workbook-tier-option${isSelected ? ' is-selected' : ''}`}
                title={getPositionTierDesc(tier, locale)}
                onClick={() => {
                  closeTierAndFocus(tierMenu);
                  onEditTier({
                    row: tierMenuRow.target,
                    tier,
                    original: (tierMenuRow.tier || '未找到') as PositionTier,
                  });
                }}
              >
                <PositionBadge
                  tier={tier}
                  block
                  title={tf('定位: {tier}', 'Tier: {tier}', { tier: td(tier) })}
                />
                {isSelected && <Check className="w-3 h-3" />}
              </button>
            );
          })}
          {tierMenuRow.isTierDraft && onRevertTier && (
            <>
              <div className="target-workbook-popover-divider" />
              <button
                role="option"
                aria-selected={false}
                type="button"
                tabIndex={-1}
                className="target-workbook-tier-option target-workbook-tier-revert"
                onClick={() => {
                  closeTierAndFocus(tierMenu);
                  onRevertTier(tierMenuRow.target);
                }}
              >
                {t('撤销本次修改', 'Revert Tier Change')}
              </button>
            </>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
});
