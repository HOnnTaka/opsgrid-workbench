import {
  createContext,
  type FC,
  Fragment,
  memo,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Filter,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  SimpleSelectFilterPopover,
  SortFilterPopover,
} from '../../components/business-ui/SpuFilterPopovers/SpuFilterPopovers';
import {
  MaintenanceContextMenu,
  type MaintenanceContextMenuAction,
  type MaintenanceContextMenuTarget,
} from '../../components/business-ui/MaintenanceContextMenu';
import type {
  Table5APurchaseSummaryItem,
  Table5BPurchaseDetailItem,
} from '@shared/daily-inventory-v3-assembler';
import {
  applyDeliveryTrackingFifoDeduction,
  calculateDeliveryTrackingOnTime,
  calculateDeliveryTrackingPromiseComparison,
  calculateDeliveryTrackingReceiveProgressNet,
  classifyDeliveryTrackingReceiveProgressIssue,
  collectDeliveryTrackingQualityBuckets,
  formatDeliveryTrackingInt,
  formatDeliveryTrackingPct,
  formatDeliveryTrackingReceiveProgressPct,
  groupDeliveryTrackingRows,
  selectDeliveryTrackingRows,
  summarizeDeliveryTrackingEvents,
  summarizeDeliveryTrackingMaterials,
  summarizeDeliveryTrackingRisks,
  summarizeDeliveryTrackingRows,
  type DeliveryTrackingFilters,
  type DeliveryTrackingGroupCategory,
  type DeliveryTrackingGroupItem,
  type DeliveryTrackingNormalizedRow,
  type DeliveryTrackingPeriod,
  type DeliveryTrackingQtyField,
  type DeliveryTrackingReceiveStatus,
  type DeliveryTrackingSummary,
} from '@shared/delivery-tracking-semantics';
import {
  DELIVERY_TRACKING_GROUP_PAGE_SIZE,
  getGroupRiskCount,
  isSameDeliveryTrackingScope,
  selectDeliveryTrackingScope,
  sortDeliveryTrackingGroups,
  summarizeDeliveryTrackingGroup,
  summarizeDeliveryTrackingPopulation,
  summarizeDeliveryTrackingScope,
  type DeliveryTrackingGroupHeader,
  type DeliveryTrackingQuery,
  type DeliveryTrackingSortKey,
  type DeliveryTrackingViewKey,
} from '@shared/delivery-tracking-query';
import { extractDeliveryTrackingSheetImages } from '@shared/delivery-tracking-source';
import {
  aggregateDeductionTraces,
  formatPurchasePoolDeductionNote,
  formatPurchasePoolPriorOrderPhases,
  isDeductionTraceCurrent,
  type AggregatedDeductionTraceSummary,
  type PurchasePoolDeductionTrace,
} from '@shared/purchase-pool-deduction';
import type { Item } from './types';
import {
  useLocale,
  tStatic,
  tfStatic,
  tdStatic,
  getActiveLocale,
  type AppLocale,
} from '@/i18n';
import {
  buildDeliveryTrackingFromTable5B,
  DELIVERY_TRACKING_DEMO_TMS_BY_SKU,
  DELIVERY_TRACKING_DEMO_TODAY,
  translateDemoTrackingText,
  type DeliveryTrackingTmsSkuContext,
} from './delivery-tracking-demo-data';
import ImagePreviewModal, {
  ImageHoverPreviewCard,
  useImageHoverPreview,
  useImagePreview,
} from './ImagePreviewModal';
import { CopyableCode, copyToClipboard } from '../../components/business-ui/CopyableCode';
import './delivery-tracking-page.css';
import './delivery-tracking-sticky-view-tabs.css';
import { centerHorizontalItem } from '@/lib/horizontal-scroll';
import SpuCardImage from './SpuCardImage';
import { fetchDeliveryTrackingRows } from './delivery-tracking-query-service';
import {
  useDeliveryTrackingGroupDetails,
  useDeliveryTrackingQuery,
  useDeliveryTrackingTopicRows,
} from './use-delivery-tracking-query';

export {
  sortDeliveryTrackingGroups,
  type DeliveryTrackingViewKey,
  type DeliveryTrackingSortKey,
} from '@shared/delivery-tracking-query';
export type DeliveryTrackingStylePresentation = 'poster' | 'table';

const DT_EXACT_EN: Record<string, string> = {
  '未归属工厂': 'Unassigned Plant',
  '未知工厂': 'Unknown Plant',
  '未知颜色': 'Unknown Color',
  '未知尺码': 'Unknown Size',
  '未知款号': 'Unknown Style',
  '未知SKU': 'Unknown SKU',
  '无单号': 'No Order #',
  '未提供': 'N/A',
  '未提供生产状态': 'Status Not Provided',
  '待核': 'Pending',
  '无法计算': 'N/A',
  '周期不完整': 'Incomplete Cycle',
  '未超阈值': 'Within Threshold',
  '阈值内': 'Within Threshold',
  '承诺超': 'Promise Over Threshold',
  '实际超': 'Actual Over Threshold',
  '双超': 'Both Over Threshold',
  '已取消': 'Cancelled',
  '在途数缺失': 'In-Transit Missing',
  '在途数量为负数(异常)': 'Negative In-Transit (Error)',
  '在途为0或无待发': 'Zero In-Transit / None to Ship',
  '待批量FIFO重算': 'Pending Batch FIFO Recalc',
  '缺失': 'Missing',
  '日期格式无效': 'Invalid Date Format',
  '日期不存在': 'Date Does Not Exist',
  '实际日期晚于业务日': 'Actual Date After Cutoff',
  '下单日期晚于业务日': 'Order Date After Cutoff',
  '结束早于开始': 'End Before Start',
  '交期早于下单日': 'Delivery Before Order Date',
  '超期': 'Overdue',
  '未超期': 'On Time',
  '不判断': 'N/A',
  '未知编码': 'Unknown Code',
  '常规返单': 'Standard Reorder',
  '旧款加色下单': 'Existing Style New Color',
  '常规直采': 'Standard Direct Buy',
  '常规加工单': 'Standard OEM Order',
  '成品-常规加工单': 'Finished · Std OEM',
  '成品-新款加工单': 'Finished · New Style OEM',
  '成品-旧款加色加工单': 'Finished · New Color OEM',
  '直采-成品采购单': 'Direct Buy · Finished',
  '部件-配件采购单': 'Parts · Accessories',
  '部件-赠品采购单': 'Parts · Gifts',
  '未填写': 'Blank',
  '正常': 'OK',
  '有效': 'Valid',
  '无效原值': 'Invalid Raw Value',
  '负数待核': 'Negative (Pending)',
  // Quality bucket labels
  '无需求单号(PR)': 'Missing PR #',
  '单位非双/缺失': 'Non-Pair / Missing Unit',
  '下单/合格/收货/在途待核': 'Qty Missing / Pending Audit',
  '日期缺失或逻辑异常': 'Missing or Invalid Dates',
  '生产状态或齐料冲突': 'Prod Status / Material Conflict',
};

function fmtDtInt(
  value: number | null | undefined,
  locale: AppLocale = getActiveLocale(),
): string {
  const res = formatDeliveryTrackingInt(value);
  if (res === '无法计算') return tStatic('无法计算', 'N/A', locale);
  return res;
}

function fmtDtPct(
  ratio: number | null | undefined,
  locale: AppLocale = getActiveLocale(),
): string {
  const res = formatDeliveryTrackingPct(ratio);
  if (res === '无法计算') return tStatic('无法计算', 'N/A', locale);
  return res;
}

function fmtDtRecvPct(
  ratio: number | null | undefined,
  locale: AppLocale = getActiveLocale(),
): string {
  const res = formatDeliveryTrackingReceiveProgressPct(ratio);
  if (res === '待核') return tStatic('待核', 'Pending', locale);
  return res;
}

function translateDtDynamic(
  text: string | null | undefined,
  locale: AppLocale = getActiveLocale(),
): string {
  if (!text) return '';
  if (locale === 'zh-CN') return text;
  const direct = DT_EXACT_EN[text];
  if (direct) return direct;

  // Demo factories, styles, events, PMC feedback, and TMS labels
  const demoTranslated = translateDemoTrackingText(text, locale);
  if (demoTranslated !== text && !/[\u4e00-\u9fff]/.test(demoTranslated)) {
    return demoTranslated;
  }

  let out = demoTranslated;
  // Shared purchase-pool deduction notes & prior-order phase strings
  out = out
    .replace(/^合格阶段\s*([^/]+?)\s*\/\s*在制阶段\s*(.+)$/, 'Passed Pool $1 / WIP Pool $2')
    .replace(/^(.+?)（无需求单号）$/, '$1 (No PR)')
    .replace(/^未归属明细（(.+?)）$/, 'Unassigned ($1)')
    .replace(/^未知款号\/颜色\/SKU（(.+?)）$/, 'Unknown Style/Color/SKU ($1)')
    .replace(/表5A占用/g, 'T5A Occupied')
    .replace(/SKU占用/g, 'SKU Occupied')
    .replace(/其他订单先扣/g, 'Prior Orders Deducted')
    .replace(/本单扣占用/g, 'This Order Deducted')
    .replace(/溢出余量/g, 'Overflow')
    .replace(/TMS差额/g, 'TMS Variance')
    .replace(/净待分配=0/g, 'Net Awaiting=0')
    .replace(/保留待核，不默计为0/g, 'Kept pending (not defaulted to 0)')
    .replace(/未匹配（保留原名）/g, 'Unmatched (Raw Name Kept)');

  // Common date / conflict descriptions from semantics engine
  out = out
    .replace(/承诺结束早于承诺开始/g, 'Promise end before promise start')
    .replace(/实际结束早于实际开始/g, 'Actual end before actual start')
    .replace(/实际日期晚于业务日/g, 'Actual date after business date')
    .replace(/下单日期晚于业务日/g, 'Order date after business date')
    .replace(/承诺周期超过阈值/g, 'Promise lead exceeds threshold')
    .replace(/实际周期超过阈值/g, 'Actual lead exceeds threshold')
    .replace(/已完结但未填实际结束日期/g, 'Completed without actual end date')
    .replace(/已填实际结束日期但状态未完结/g, 'Actual end date set while status incomplete')
    .replace(/已完结但仍有生产待分配/g, 'Completed with production awaiting balance')
    .replace(/齐料判断缺失/g, 'Material readiness missing')
    .replace(/格式无效/g, 'Invalid format')
    .replace(/缺失/g, 'Missing');

  const domainOut = tdStatic(out, locale);
  return domainOut;
}

export type DeliveryTrackingFilterState = Required<DeliveryTrackingFilters>;

export interface DeliveryTrackingViewState {
  view: DeliveryTrackingViewKey;
  stylePresentation: DeliveryTrackingStylePresentation;
  filters: DeliveryTrackingFilterState;
  prScope?: string | null;
  styleScope?: string | null;
  sort: DeliveryTrackingSortKey;
  expandedKeys: string[];
  selectedColors: Record<string, string>;
}

export interface ColorSubCardViewModel {
  key: string;
  color: string;
  swatchHex: string;
  imgSrc: string | null;
  skuCount: number;
  rowCount: number;
  summary: DeliveryTrackingSummary;
  rows: DeliveryTrackingNormalizedRow[];
}

function FilterChipButton({
  label,
  count,
  active,
  isDefault = false,
  onClick,
}: {
  label: string;
  count?: number;
  active: boolean;
  isDefault?: boolean;
  onClick: () => void;
}) {
  const stateClass = active
    ? isDefault
      ? 'dt-chip-default-active'
      : 'dt-chip-active'
    : 'dt-chip-inactive';
  return (
    <button
      type="button"
      className={`dt-chip-btn ${stateClass}`}
      aria-pressed={active}
      onClick={(e) => {
        centerHorizontalItem(
          e.currentTarget.closest('.dt-filter-chips') as HTMLElement | null,
          e.currentTarget,
          'smooth',
        );
        onClick();
      }}
    >
      <span>{label}</span>
      {typeof count === 'number' && (
        <span className="dt-chip-count">{count}</span>
      )}
    </button>
  );
}

export function calculateCompletionRatio(inProductionRatio: number | null): number | null {
  if (inProductionRatio === null || !Number.isFinite(inProductionRatio)) {
    return null;
  }
  return Math.max(0, Math.min(1, 1 - inProductionRatio));
}

function clampProgressPct(ratio: number | null): number {
  if (ratio === null || !Number.isFinite(ratio)) return 0;
  return Math.max(0, Math.min(100, Math.round(ratio * 100)));
}

function clampProgressBarPct(ratio: number | null): number {
  if (ratio === null || !Number.isFinite(ratio)) return 0;
  return Math.max(0, Math.min(100, ratio * 100));
}

function NetProgressBar({
  ratio,
  tone = 'good',
  over100 = false,
  variant = 'inline',
  overlayRatio = null,
  overlayTone = 'good',
}: {
  ratio: number | null;
  tone?: 'good' | 'blue' | 'warn' | 'accent';
  over100?: boolean;
  variant?: 'inline' | 'kpi';
  overlayRatio?: number | null;
  overlayTone?: 'good' | 'blue' | 'warn' | 'accent';
}) {
  const baseWidth = clampProgressBarPct(ratio);
  const rawOverlayWidth = clampProgressBarPct(overlayRatio);
  const width = Math.max(baseWidth, rawOverlayWidth);
  const overlayWidth = Math.min(width, rawOverlayWidth);
  const resolvedTone = over100 ? 'warn' : tone;
  if (variant === 'kpi') {
    return (
      <div className="progress-track">
        <div className={`progress-bar ${resolvedTone}`} style={{ width: `${width}%` }} />
        {overlayWidth > 0 && (
          <div
            className={`progress-bar ${overlayTone} dt-kpi-progress-overlay`}
            style={{ width: `${overlayWidth}%` }}
          />
        )}
      </div>
    );
  }
  const inlineCls =
    resolvedTone === 'warn'
      ? 'warn-bar'
      : resolvedTone === 'blue'
        ? 'recv-bar'
        : resolvedTone === 'accent'
          ? 'mat-bar'
          : 'pass-bar';
  return (
    <div className="dt-inline-track">
      <div className={`dt-inline-bar ${inlineCls}`} style={{ width: `${width}%` }} />
    </div>
  );
}

function computePipelineSegments(
  recvRatio: number | null,
  passedAwaitingRatio: number | null,
  inProductionRatio: number | null,
) {
  const clampPct = (ratio: number | null) =>
    ratio !== null && Number.isFinite(ratio) ? Math.max(0, Math.min(100, ratio * 100)) : 0;
  const segRecvPct = clampPct(recvRatio);
  const segPassPct = Math.min(Math.max(0, 100 - segRecvPct), clampPct(passedAwaitingRatio));
  const segInProdPct = Math.min(
    Math.max(0, 100 - segRecvPct - segPassPct),
    clampPct(inProductionRatio),
  );
  return { segRecvPct, segPassPct, segInProdPct };
}

function formatPipelineTrackTitle({
  recvRatio,
  passedAwaitingRatio,
  inProductionRatio,
  prodAwaitRatio,
  segments,
  prodAwaitLabel,
  locale = getActiveLocale(),
}: {
  recvRatio: number | null;
  passedAwaitingRatio: number | null;
  inProductionRatio: number | null;
  prodAwaitRatio?: number | null;
  segments: { segRecvPct: number; segPassPct: number; segInProdPct: number };
  prodAwaitLabel?: string;
  locale?: AppLocale;
}): string {
  const resolvedProdAwaitLabel =
    prodAwaitLabel ?? tStatic('待分配总占比', 'Total Awaiting Ratio', locale);
  const coveredPct = segments.segRecvPct + segments.segPassPct + segments.segInProdPct;
  const gapPct =
    recvRatio !== null &&
    passedAwaitingRatio !== null &&
    inProductionRatio !== null &&
    100 - coveredPct >= 0.5
      ? Math.max(0, 100 - coveredPct)
      : 0;
  return tfStatic(
    '收货进度(已收+待发): {recv} · 合格待分配: {passed} · 生产中: {inProd}{prodAwaitPart}{gapPart}',
    'Receiving Progress (Recd + To-Ship): {recv} · Passed Awaiting: {passed} · In Prod: {inProd}{prodAwaitPart}{gapPart}',
    {
      recv: fmtDtRecvPct(recvRatio, locale),
      passed: fmtDtPct(passedAwaitingRatio, locale),
      inProd: fmtDtPct(inProductionRatio, locale),
      prodAwaitPart:
        prodAwaitRatio !== undefined
          ? ` · ${resolvedProdAwaitLabel}: ${fmtDtPct(prodAwaitRatio, locale)}`
          : '',
      gapPart:
        gapPct > 0
          ? tfStatic(
              ' · 截单/结单等未在途差额: {pct}%',
              ' · Closed/Cutoff Non-Transit Diff: {pct}%',
              { pct: gapPct.toFixed(1) },
              locale,
            )
          : '',
    },
    locale,
  );
}

/**
 * 单条三段式全链路进度轨道（收货 / 合格待分配 / 生产中 互补铺满下单总量）。
 */
function PipelineSegmentedTrack({
  segments,
  recvOver100 = false,
  title,
  trackClassName = 'mini-prog-segmented-track',
}: {
  segments: { segRecvPct: number; segPassPct: number; segInProdPct: number };
  recvOver100?: boolean;
  title: string;
  trackClassName?: string;
}) {
  return (
    <div className={trackClassName} title={title}>
      <div
        className={`mini-prog-seg recv-seg${recvOver100 ? ' is-warn' : ''}`}
        style={{ width: `${segments.segRecvPct}%` }}
      />
      <div className="mini-prog-seg pass-seg" style={{ width: `${segments.segPassPct}%` }} />
      <div className="mini-prog-seg inprod-seg" style={{ width: `${segments.segInProdPct}%` }} />
    </div>
  );
}

/**
 * 子卡片单行分段全链路进度条：按「收货(已收+待发) / 合格待分配 / 生产中」展示互补占比。
 */
function MiniCardPipelineProgress({
  recvRatio,
  recvOver100,
  passedAwaitingRatio,
  passedAwaitingSum,
  inProductionRatio,
  prodAwaitRatio,
}: {
  recvRatio: number | null;
  recvOver100: boolean;
  passedAwaitingRatio: number | null;
  passedAwaitingSum: number | null;
  inProductionRatio: number | null;
  prodAwaitRatio?: number | null;
}) {
  const { locale, t } = useLocale();
  const segments = computePipelineSegments(recvRatio, passedAwaitingRatio, inProductionRatio);
  const showPassed = segments.segPassPct > 0 || (passedAwaitingSum ?? 0) > 0;

  return (
    <div className="mini-card-progress-section is-pipeline">
      <div className="mini-prog-pipeline-label">
        <div className="mini-prog-pipeline-item">
          <span className={`prog-dot ${recvOver100 ? 'warn-dot' : 'recv-dot'}`} />
          <span className="prog-title">{t('收货', 'Recd')}</span>
          <span
            className="mono bold"
            style={{
              color:
                recvRatio === null
                  ? 'var(--dt-null)'
                  : recvOver100
                    ? 'var(--dt-warn)'
                    : 'var(--dt-blue)',
            }}
          >
            {fmtDtRecvPct(recvRatio, locale)}
          </span>
        </div>
        {showPassed && (
          <div className="mini-prog-pipeline-item">
            <span className="prog-dot pass-dot" />
            <span className="prog-title">{t('可分配', 'Passed')}</span>
            <span className="mono bold" style={{ color: 'var(--dt-good)' }}>
              {fmtDtPct(passedAwaitingRatio, locale)}
            </span>
          </div>
        )}
        <div className="mini-prog-pipeline-item">
          <span className="prog-dot inprod-dot" />
          <span className="prog-title">{t('在产', 'WIP')}</span>
          <span className="mono bold" style={{ color: 'var(--dt-inprod)' }}>
            {fmtDtPct(inProductionRatio, locale)}
          </span>
        </div>
      </div>
      <PipelineSegmentedTrack
        segments={segments}
        recvOver100={recvOver100}
        title={formatPipelineTrackTitle({
          recvRatio,
          passedAwaitingRatio,
          inProductionRatio,
          prodAwaitRatio,
          segments,
          locale,
        })}
      />
    </div>
  );
}

/**
 * 子卡片单行 5 列净口径指标条（下单 / 生产待分配 / 生产中 / 合格待分配 / 工厂待发占用）。
 * 严禁折行或塞入次级副行，保证全卡片高度紧凑整齐。
 */
function MiniCardNetMetrics({
  summary,
  traceTitle,
  variant = 'mini',
}: {
  summary: DeliveryTrackingSummary;
  traceTitle: string;
  variant?: 'color' | 'mini';
}) {
  const { locale, t, td } = useLocale();
  const recvNet = summary.receiveProgressNet;
  const recvBreakdown: DeductionReceiveBreakdown = {
    received: recvNet.receivedKnownSum,
    allocatedToShip: recvNet.allocatedToShipKnownSum,
    purchase: summary.quantities.purchase.sum,
    ratio: recvNet.ratio,
    over100: recvNet.over100,
  };
  const summaryTooltipText = formatDeductionSummaryTooltipText(
    summary.netQuantities.trace,
    null,
    recvBreakdown,
    locale,
  );
  const unitLabel = td(summary.aggregatedUnit || '双');
  const containerCls = variant === 'color' ? 'color-sub-metrics' : 'mini-style-metrics';
  const itemCls = variant === 'color' ? 'cm-item' : 'ms-item';
  const labelCls = variant === 'color' ? 'cm-l' : 'ms-l';
  const valueCls = variant === 'color' ? 'cm-v mono' : 'ms-v mono';
  const prodAwaitKnown = summary.netQuantities.productionAwaiting.knownSum ?? 0;
  const passedAwaitKnown = summary.netQuantities.passedAwaiting.knownSum ?? 0;
  const occupiedSum = summary.netQuantities.deductedOccupiedKnownSum;

  return (
    <div className={containerCls}>
      <div className={itemCls}>
        <span className={labelCls}>{t('下单', 'Ordered')}</span>
        <span className={valueCls}>
          {fmtDtInt(summary.quantities.purchase.sum, locale)}
        </span>
      </div>
      <DeductionTraceTooltip
        title={traceTitle}
        trace={summary.netQuantities.trace}
        unitLabel={unitLabel}
        receiveBreakdown={recvBreakdown}
      >
        <div
          className={`${itemCls} dt-deduction-trigger`}
          data-deduction-summary={summaryTooltipText}
        >
          <span className={labelCls}>{t('生产待分配', 'Prod Awaiting')}</span>
          <span
            className={valueCls}
            style={{
              color:
                summary.netQuantities.productionAwaiting.sum === null
                  ? 'var(--dt-null)'
                  : prodAwaitKnown > 0
                    ? 'var(--dt-warn)'
                    : 'var(--dt-good)',
            }}
          >
            {fmtDtInt(summary.netQuantities.productionAwaiting.sum, locale)}
          </span>
        </div>
      </DeductionTraceTooltip>
      <div className={itemCls}>
        <span className={labelCls}>{t('生产中', 'In Prod')}</span>
        <span className={valueCls} style={{ color: 'var(--dt-inprod)' }}>
          {fmtDtInt(summary.netQuantities.inProduction.sum, locale)}
        </span>
      </div>
      <div className={itemCls}>
        <span className={labelCls}>{t('合格待分配', 'Passed Await')}</span>
        <span
          className={valueCls}
          style={{ color: passedAwaitKnown > 0 ? 'var(--dt-good)' : 'var(--dt-ink-2)' }}
        >
          {fmtDtInt(summary.netQuantities.passedAwaiting.sum, locale)}
        </span>
      </div>
      <DeductionTraceTooltip
        title={traceTitle}
        trace={summary.netQuantities.trace}
        unitLabel={unitLabel}
        receiveBreakdown={recvBreakdown}
      >
        <div
          className={`${itemCls} dt-deduction-trigger`}
          data-deduction-summary={summaryTooltipText}
        >
          <span className={labelCls}>{t('工厂待发占用', 'Plant Reserved')}</span>
          <span
            className={valueCls}
            style={{ color: occupiedSum > 0 ? 'var(--dt-accent)' : 'var(--dt-ink-2)' }}
          >
            {fmtDtInt(occupiedSum, locale)}
          </span>
        </div>
      </DeductionTraceTooltip>
    </div>
  );
}

function PrStatusDistPopoverContent({
  statusDist,
  totalRows,
}: {
  statusDist: ReadonlyArray<readonly [string, number]>;
  totalRows: number;
}) {
  const { locale, t, tf } = useLocale();
  return (
    <>
      <div className="dt-factory-popover-header">
        <span>{t('全部生产状态', 'All Production Statuses')}</span>
        <span className="dt-factory-popover-count">
          {tf('共 {count} 项', '{count} items', { count: statusDist.length })}
        </span>
      </div>
      <div className="dt-factory-popover-list">
        {statusDist.map(([st, cnt]) => {
          const share =
            totalRows > 0 ? Math.max(0, Math.min(100, Math.round((cnt / totalRows) * 100))) : 0;
          return (
            <div key={st} className="dt-factory-popover-item">
              <div className="dt-factory-item-top">
                <span className="dt-factory-name">{translateDtDynamic(st, locale)}</span>
                <span className="dt-factory-nums mono">
                  {tf('{count} 行', '{count} rows', { count: cnt })}
                  <span className="dt-factory-pct" style={{ color: 'var(--dt-blue)' }}>
                    {share}%
                  </span>
                </span>
              </div>
              <div className="dt-inline-track">
                <div className="dt-inline-bar dt-status-bar" style={{ width: `${share}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

interface RiskBadgeItem {
  key: string;
  cls: string;
  text: string;
  count: number;
}

function RiskBadgesPopoverContent({ badges }: { badges: readonly RiskBadgeItem[] }) {
  const { t, tf } = useLocale();
  const totalCount = badges.reduce((acc, badge) => acc + badge.count, 0);
  return (
    <>
      <div className="dt-risk-badges-popover-header">
        <span>{t('全部风险状态', 'All Risk Flags')}</span>
        <span className="dt-risk-badges-popover-count">
          {tf('{count} 项', '{count} items', { count: badges.length })}
        </span>
      </div>
      <div className="dt-risk-badges-popover-list">
        {badges.map((badge) => {
          const pct = totalCount > 0 ? Math.round((badge.count / totalCount) * 100) : 0;
          return (
            <span key={`all-${badge.key}`} className={`dt-badge ${badge.cls}`}>
              {badge.text}
              <span className="dt-risk-badge-pct">· {pct}%</span>
            </span>
          );
        })}
      </div>
    </>
  );
}

interface DeductionReceiveBreakdown {
  received: number;
  allocatedToShip: number;
  purchase: number | null;
  ratio: number | null;
  over100?: boolean;
}

const DeductionPopoverContext = createContext<{
  activeId: string | null;
  setActiveId: (nextId: string | null) => void;
} | null>(null);

function centerCardInHorizontalRail(
  cardEl: HTMLElement | null | undefined,
  railSelector: string,
): void {
  if (!cardEl || typeof window === 'undefined') return;
  const railEl = cardEl.closest(railSelector) as HTMLElement | null;
  centerHorizontalItem(railEl, cardEl, 'smooth');
}

function formatDeductionSummaryTooltipText(
  trace: AggregatedDeductionTraceSummary,
  singleTrace?: PurchasePoolDeductionTrace | null,
  receiveBreakdown?: DeductionReceiveBreakdown,
  locale: AppLocale = getActiveLocale(),
): string {
  const parts = [
    tfStatic(
      '生产待分配 {val}',
      'Prod Awaiting {val}',
      { val: fmtDtInt(trace.postDeductedProductionAwaiting, locale) },
      locale,
    ),
    tfStatic(
      '生产中 {val}',
      'In Prod {val}',
      { val: fmtDtInt(trace.postDeductedInProduction, locale) },
      locale,
    ),
    tfStatic(
      '合格待分配 {val}',
      'Passed Awaiting {val}',
      { val: fmtDtInt(trace.postDeductedPassedAwaiting, locale) },
      locale,
    ),
  ];
  if (receiveBreakdown) {
    parts.push(
      tfStatic(
        '收货进度 {pct} =（收货 {rec} + 待发货 {ship}）/ 下单 {pur}',
        'Recv Progress {pct} = (Recd {rec} + To-Ship {ship}) / Ordered {pur}',
        {
          pct: fmtDtRecvPct(receiveBreakdown.ratio, locale),
          rec: fmtDtInt(receiveBreakdown.received, locale),
          ship: fmtDtInt(receiveBreakdown.allocatedToShip, locale),
          pur: fmtDtInt(receiveBreakdown.purchase, locale),
        },
        locale,
      ),
    );
  }
  parts.push(
    tfStatic(
      '扣前原值(PMC合格 {passed} / PMC收货 {recv} / 扣前在途 {transit})',
      'Pre-Deduct Raw (PMC Passed {passed} / PMC Recd {recv} / Raw Transit {transit})',
      {
        passed: fmtDtInt(trace.rawPassed, locale),
        recv: fmtDtInt(trace.rawReceived, locale),
        transit: fmtDtInt(trace.rawInTransit, locale),
      },
      locale,
    ),
    tfStatic(
      '表5A占用 {val}',
      'T5A Occupied {val}',
      { val: fmtDtInt(trace.skuOccupiedTotal, locale) },
      locale,
    ),
    tfStatic(
      '已扣占用 {val}',
      'Deducted {val}',
      { val: fmtDtInt(trace.deductedFromInTransit, locale) },
      locale,
    ),
  );
  if (singleTrace?.fifoRank !== null && singleTrace?.fifoRank !== undefined) {
    parts.push(
      tfStatic('FIFO顺位 #{rank}', 'FIFO #{rank}', { rank: singleTrace.fifoRank }, locale),
    );
  }
  if (trace.priorOrdersSummary.length > 0) {
    parts.push(
      tfStatic(
        '其他订单先扣 {count} 笔',
        'Prior Orders Deducted ({count})',
        { count: trace.priorOrdersSummary.length },
        locale,
      ),
    );
  }
  if (trace.hasOverflow) {
    parts.push(
      tfStatic(
        '未消化占用余量 {val}',
        'Unabsorbed Overflow {val}',
        { val: fmtDtInt(trace.unabsorbedOccupiedOverflow, locale) },
        locale,
      ),
    );
  }
  if (trace.hasTmsDiff) {
    parts.push(
      tfStatic(
        'TMS口径差额 {sign}{val}',
        'TMS Variance {sign}{val}',
        {
          sign: trace.tmsCrossSystemDiff && trace.tmsCrossSystemDiff > 0 ? '+' : '',
          val: fmtDtInt(trace.tmsCrossSystemDiff, locale),
        },
        locale,
      ),
    );
  }
  if (singleTrace && !singleTrace.isEligible && singleTrace.ineligibleReason) {
    parts.push(
      tfStatic(
        '未扣减：{reason}',
        'Excluded: {reason}',
        { reason: translateDtDynamic(singleTrace.ineligibleReason, locale) },
        locale,
      ),
    );
  }
  return parts.join(' · ');
}

/**
 * 抽屉内的数量呈现：真零弱化、缺失用警示色。
 * 库存语境里 0 是最强信号，不能和 800 同字号同粗细同颜色。
 */
function renderDrawerQty(
  value: number | null | undefined,
  locale: AppLocale = getActiveLocale(),
) {
  if (value === null || value === undefined) {
    return (
      <span className="dt-qty is-unknown">
        {tStatic('待核', 'Pending', locale)}
      </span>
    );
  }
  return (
    <span className={`dt-qty${value === 0 ? ' is-zero' : ''}`}>
      {fmtDtInt(value, locale)}
    </span>
  );
}

function rowToDeductionSummary(
  row: DeliveryTrackingNormalizedRow,
): AggregatedDeductionTraceSummary {
  return aggregateDeductionTraces([
    {
      postDeductedInProduction: row.inProductionQty,
      postDeductedPassedAwaiting: row.passedAwaitingQty,
      postDeductedProductionAwaiting: row.productionAwaitingQty,
      deductionTrace: row.deductionTrace,
    },
  ]);
}

function DeductionTraceTooltip({
  title,
  trace,
  singleTrace,
  unitLabel,
  rawPassRatio,
  rawRecvRatio,
  receiveBreakdown,
  children,
}: {
  title: string;
  trace: AggregatedDeductionTraceSummary;
  singleTrace?: PurchasePoolDeductionTrace | null;
  unitLabel?: string;
  rawPassRatio?: number | null;
  rawRecvRatio?: number | null;
  receiveBreakdown?: DeductionReceiveBreakdown;
  children: ReactNode;
}) {
  const { locale, t, tf, td } = useLocale();
  const resolvedUnit = td(unitLabel || '双');
  const ctx = useContext(DeductionPopoverContext);
  const autoId = useId();
  const [localOpen, setLocalOpen] = useState(false);
  const isOpen = ctx ? ctx.activeId === autoId : localOpen;
  const handleOpenChange = (nextOpen: boolean) => {
    if (ctx) {
      ctx.setActiveId(nextOpen ? autoId : null);
    } else {
      setLocalOpen(nextOpen);
    }
  };
  const briefTitle = `${t('点击查看详情', 'Click for details')} · ${formatDeductionSummaryTooltipText(
    trace,
    singleTrace,
    receiveBreakdown,
    locale,
  )}`;

  const priorVisible = isOpen ? trace.priorOrdersSummary.slice(0, 8) : [];
  const priorHiddenCount = isOpen
    ? Math.max(0, trace.priorOrdersSummary.length - priorVisible.length)
    : 0;

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        asChild
        title={briefTitle}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </PopoverTrigger>
      {isOpen && (
        <PopoverContent
          side="top"
          align="start"
          sideOffset={6}
          className="delivery-tracking-page dt-factory-popover dt-deduction-popover"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="dt-factory-popover-header">
            <span>{title}</span>
            <span className="dt-factory-popover-count mono">
              {singleTrace?.fifoRank !== null && singleTrace?.fifoRank !== undefined
                ? `FIFO #${singleTrace.fifoRank}`
                : `${trace.skuCount} SKU`}
            </span>
          </div>

          <div className="dt-deduction-grid mono">
            <div className="dt-deduction-cell">
              <span className="dt-deduction-cell-label">{t('生产待分配', 'Prod Awaiting')}</span>
              <span className="dt-deduction-cell-val is-primary">
                {fmtDtInt(trace.postDeductedProductionAwaiting, locale)} {resolvedUnit}
              </span>
            </div>
            <div className="dt-deduction-cell">
              <span className="dt-deduction-cell-label">{t('生产中', 'In Production')}</span>
              <span className="dt-deduction-cell-val">
                {fmtDtInt(trace.postDeductedInProduction, locale)} {resolvedUnit}
              </span>
            </div>
            <div className="dt-deduction-cell">
              <span className="dt-deduction-cell-label">{t('PMC 合格待分配', 'PMC Passed Awaiting')}</span>
              <span className="dt-deduction-cell-val">
                {fmtDtInt(trace.postDeductedPassedAwaiting, locale)} {resolvedUnit}
              </span>
            </div>
          </div>

          <div className="dt-deduction-section">
            {t(
              '合格待分配按采购单计算，扣除已收货及待发占用，不超过该单的生产待分配量。',
              'Passed awaiting is computed per PO after deducting received & reserved-to-ship qty, capped by production awaiting qty.',
            )}
          </div>

          {receiveBreakdown && (
            <div className="dt-deduction-section">
              <div className="dt-deduction-kv">
                <span>
                  {t(
                    '收货进度 =（收货数 + 待发货数）/ 下单数',
                    'Recv Progress = (Recd + To-Ship) / Ordered',
                  )}
                </span>
                <strong
                  className="mono"
                  style={receiveBreakdown.over100 ? { color: 'var(--dt-warn)' } : undefined}
                >
                  {fmtDtRecvPct(receiveBreakdown.ratio, locale)}
                </strong>
              </div>
              <div className="dt-deduction-kv">
                <span>
                  {tf(
                    '（收货 {rec} + 待发货 {ship}）',
                    '(Recd {rec} + To-Ship {ship})',
                    {
                      rec: fmtDtInt(receiveBreakdown.received, locale),
                      ship: fmtDtInt(receiveBreakdown.allocatedToShip, locale),
                    },
                  )}
                </span>
                <strong className="mono">
                  {tf('/ 下单 {pur} {unit}', '/ Ord {pur} {unit}', {
                    pur: fmtDtInt(receiveBreakdown.purchase, locale),
                    unit: resolvedUnit,
                  })}
                </strong>
              </div>
            </div>
          )}

          <div className="dt-deduction-section">
            <div className="dt-deduction-kv">
              <span>{t('扣减前 PMC 合格数', 'Pre-Deduct PMC Passed')}</span>
              <strong className="mono">
                {fmtDtInt(trace.rawPassed, locale)} {resolvedUnit}
              </strong>
            </div>
            <div className="dt-deduction-kv">
              <span>{t('PMC 收货数', 'PMC Received')}</span>
              <strong className="mono">
                {fmtDtInt(trace.rawReceived, locale)} {resolvedUnit}
              </strong>
            </div>
            <div className="dt-deduction-kv">
              <span>{t('扣减前在途数', 'Pre-Deduct In-Transit')}</span>
              <strong className="mono">
                {fmtDtInt(trace.rawInTransit, locale)} {resolvedUnit}
              </strong>
            </div>
            {(rawPassRatio !== undefined || rawRecvRatio !== undefined) && (
              <>
                <div className="dt-deduction-kv">
                  <span>{t('扣减前生产合格率', 'Pre-Deduct Pass Rate')}</span>
                  <strong className="mono">{fmtDtPct(rawPassRatio, locale)}</strong>
                </div>
                <div className="dt-deduction-kv">
                  <span>{t('扣减前收货完成率', 'Pre-Deduct Recv Rate')}</span>
                  <strong className="mono">{fmtDtPct(rawRecvRatio, locale)}</strong>
                </div>
              </>
            )}
          </div>

          <div className="dt-deduction-section">
            <div className="dt-deduction-kv">
              <span>
                {t('表 5A 占用库存合计（SKU去重）', 'Table 5A Occupied Total (SKU Dedup)')}
              </span>
              <strong className="mono">
                {fmtDtInt(trace.skuOccupiedTotal, locale)} {resolvedUnit}
              </strong>
            </div>
            <div className="dt-deduction-kv">
              <span>{t('本单/本组扣除占用', 'Deducted in This Order/Group')}</span>
              <strong className="mono">
                -{fmtDtInt(trace.deductedFromInTransit, locale)} {resolvedUnit}
              </strong>
            </div>
            {singleTrace && !singleTrace.isEligible && singleTrace.ineligibleReason && (
              <div className="dt-deduction-note">
                {t('未参与 FIFO 扣减：', 'Excluded from FIFO: ')}
                {translateDtDynamic(singleTrace.ineligibleReason, locale)}
                {singleTrace.ineligibleReason === '已取消' ||
                singleTrace.ineligibleReason === '已完结' ||
                singleTrace.ineligibleReason === '在途为0或无待发'
                  ? t('（净待分配已按 0 计）', ' (net awaiting set to 0)')
                  : t('（保留待核，不默计为 0）', ' (kept pending, not defaulted to 0)')}
              </div>
            )}
            {trace.priorOrdersSummary.length > 0 && (
              <div className="dt-deduction-prior-list">
                <div style={{ fontSize: 10.5, fontWeight: 600 }}>
                  {tf(
                    '同 SKU 其他订单优先扣减（{count} 笔）',
                    'Prior Orders Deducted on Same SKU ({count})',
                    { count: trace.priorOrdersSummary.length },
                  )}
                </div>
                {priorVisible.map((p, idx) => (
                  <div
                    key={`${p.purchaseOrderNo}-${p.demandOrderNo}-${idx}`}
                    className="dt-deduction-prior-item mono"
                  >
                    <span>
                      {p.purchaseOrderNo || p.demandOrderNo || t('无单号', 'No Order #')}
                      {p.orderDate ? ` (${p.orderDate})` : ''}
                    </span>
                    <strong>
                      {translateDtDynamic(
                        formatPurchasePoolPriorOrderPhases(p, formatDeliveryTrackingInt),
                        locale,
                      )}
                    </strong>
                  </div>
                ))}
                {priorHiddenCount > 0 && (
                  <div style={{ fontSize: 10, color: 'var(--dt-ink-2)' }}>
                    {tf('另有 {count} 笔优先扣减记录', '+{count} more prior deductions', {
                      count: priorHiddenCount,
                    })}
                  </div>
                )}
              </div>
            )}
            {trace.hasOverflow && (
              <div className="dt-deduction-warn">
                {tf(
                  '占用超额溢出：未消化占用余量 {qty} {unit}（单行净值已按 0 截断，绝不为负）',
                  'Occupied Overflow: unabsorbed {qty} {unit} (row net floored at 0)',
                  {
                    qty: fmtDtInt(trace.unabsorbedOccupiedOverflow, locale),
                    unit: resolvedUnit,
                  },
                )}
              </div>
            )}
            {trace.hasTmsDiff && (
              <div className="dt-deduction-note">
                {tf(
                  'TMS 工厂可用 {avail} {unit}（汇总全部有 TMS 数值的 SKU）。可比 SKU 差额（TMS 减 PMC，按全量采购单）{sign}{diff} {unit}',
                  'TMS Plant Available: {avail} {unit} (SKUs with TMS data). Comparable Diff (TMS - PMC): {sign}{diff} {unit}',
                  {
                    avail: fmtDtInt(trace.table5aPassedAwaiting, locale),
                    unit: resolvedUnit,
                    sign: (trace.tmsCrossSystemDiff ?? 0) > 0 ? '+' : '',
                    diff: fmtDtInt(trace.tmsCrossSystemDiff, locale),
                  },
                )}
              </div>
            )}
          </div>
        </PopoverContent>
      )}
    </Popover>
  );
}

export const DEFAULT_DELIVERY_TRACKING_FILTERS: DeliveryTrackingFilterState = {
  period: 'recent',
  factory: 'all',
  group: 'all',
  search: '',
  topic: 'all',
  receipt: 'all',
};

export function createInitialDeliveryTrackingViewState(
  overrides?: Partial<DeliveryTrackingViewState>,
): DeliveryTrackingViewState {
  return {
    view: overrides?.view ?? 'style',
    stylePresentation: overrides?.stylePresentation ?? 'poster',
    filters: {
      ...DEFAULT_DELIVERY_TRACKING_FILTERS,
      ...(overrides?.filters ?? {}),
    },
    prScope: overrides?.prScope ?? null,
    styleScope: overrides?.styleScope ?? null,
    sort: overrides?.sort ?? 'risk',
    expandedKeys: overrides?.expandedKeys ? [...overrides.expandedKeys] : [],
    selectedColors: overrides?.selectedColors ? { ...overrides.selectedColors } : {},
  };
}

function applyDeliveryTrackingSearchTarget(
  state: DeliveryTrackingViewState,
  search?: string,
): DeliveryTrackingViewState {
  const keyword: string = search?.trim() || '';
  if (!keyword) return state;
  return {
    ...state,
    filters: { ...DEFAULT_DELIVERY_TRACKING_FILTERS, period: 'all', search: keyword },
    prScope: null,
    styleScope: null,
    expandedKeys: [],
    selectedColors: {},
  };
}

/**
 * 切换三视图（factory / pr / style）或款展示模式（poster / table）时，
 * 完整保留当前筛选、排序、展开状态与选中颜色上下文
 */
export function switchDeliveryTrackingPresentation(
  state: DeliveryTrackingViewState,
  patch: {
    view?: DeliveryTrackingViewKey;
    stylePresentation?: DeliveryTrackingStylePresentation;
  },
): DeliveryTrackingViewState {
  return {
    ...state,
    view: patch.view ?? state.view,
    stylePresentation: patch.stylePresentation ?? state.stylePresentation,
  };
}

function getColorSwatchHex(colorName: string): string {
  if (colorName.includes('黑')) return '#1e293b';
  if (colorName.includes('米') || colorName.includes('杏') || colorName.includes('卡其')) return '#d6c7b2';
  if (colorName.includes('灰') || colorName.includes('银')) return '#94a3b8';
  if (colorName.includes('白')) return '#f8fafc';
  if (colorName.includes('蓝')) return '#3b82f6';
  if (colorName.includes('红') || colorName.includes('粉')) return '#ef4444';
  if (colorName.includes('绿')) return '#10b981';
  if (colorName.includes('棕') || colorName.includes('咖')) return '#92400e';
  return '#cbd5e1';
}

function normalizeColorImageToken(value: string | null | undefined): string {
  return String(value ?? '').trim().toUpperCase();
}

export interface ColorImageLookupIndex {
  /** 款号::颜色（统一去空格转大写）→ 色级鞋图 */
  byStyleColor: Map<string, string>;
  /** 仅颜色（演示数据/历史兼容）→ 色级鞋图 */
  byColor: Map<string, string>;
}

/**
 * 构建色级鞋图索引：兼容 `款号::颜色` 与仅颜色两种键，
 * 并对款号/颜色做去空格与大写归一，避免表 5B 与全量主档大小写/空格差异导致取不到色图。
 */
export function buildColorImageLookupIndex(
  colorImages: Record<string, string>,
): ColorImageLookupIndex {
  const byStyleColor = new Map<string, string>();
  const byColor = new Map<string, string>();
  for (const [rawKey, rawValue] of Object.entries(colorImages || {})) {
    const image = String(rawValue ?? '').trim();
    const key = String(rawKey ?? '').trim();
    if (!image || !key) continue;
    const separatorIndex = key.indexOf('::');
    if (separatorIndex >= 0) {
      const styleToken = normalizeColorImageToken(key.slice(0, separatorIndex));
      const colorToken = normalizeColorImageToken(key.slice(separatorIndex + 2));
      if (!styleToken || !colorToken) continue;
      const compositeKey = `${styleToken}::${colorToken}`;
      if (!byStyleColor.has(compositeKey)) byStyleColor.set(compositeKey, image);
      continue;
    }
    const colorToken = normalizeColorImageToken(key);
    if (colorToken && !byColor.has(colorToken)) byColor.set(colorToken, image);
  }
  return { byStyleColor, byColor };
}

/**
 * 解析某一颜色的鞋图，优先级：
 * 1. `款号::颜色` 归一化索引（实时表 5B/全量主档）；
 * 2. 行级 `colorImageUrl`（表 5B 色图或该 SKU 主档图，天然按色对应）；
 * 3. 仅颜色索引（演示数据兼容）；
 * 4. 行级 `spuImageUrl`；
 * 5. 款级鞋图兜底。
 */
export function resolveColorScopedImage(
  style: string | null | undefined,
  color: string | null | undefined,
  index: ColorImageLookupIndex,
  rows: readonly DeliveryTrackingNormalizedRow[],
  styleImages: Record<string, string>,
): string | null {
  const styleToken = normalizeColorImageToken(style);
  const colorToken = normalizeColorImageToken(color);
  if (styleToken && colorToken) {
    const compositeHit = index.byStyleColor.get(`${styleToken}::${colorToken}`);
    if (compositeHit) return compositeHit;
  }
  for (const row of rows) {
    const rowImage = String(row.colorImageUrl ?? '').trim();
    if (rowImage) return rowImage;
  }
  if (colorToken) {
    const colorHit = index.byColor.get(colorToken);
    if (colorHit) return colorHit;
  }
  for (const row of rows) {
    const spuImage = String(row.spuImageUrl ?? '').trim();
    if (spuImage) return spuImage;
  }
  return lookupStyleImageMap(styleImages, style);
}

function lookupStyleImageMap(
  imageMap: Record<string, string> | undefined,
  style: string | null | undefined,
  fallbackKey?: string | null,
): string | null {
  if (!imageMap) return null;
  const rawStyle = String(style ?? '').trim();
  const rawKey = String(fallbackKey ?? '').trim();
  const styleToken = normalizeColorImageToken(style);
  const keyToken = normalizeColorImageToken(fallbackKey);
  for (const candidate of [rawStyle, rawKey, styleToken, keyToken]) {
    if (!candidate) continue;
    const hit = String(imageMap[candidate] ?? '').trim();
    if (hit) return hit;
  }
  return null;
}

/**
 * 解析子款缩略图，优先级：
 * 1. 外部显式传入的款图映射（`preferredImages`）；
 * 2. 子款明细行自带 `spuImageUrl`；
 * 3. 子款明细行自带 `colorImageUrl`；
 * 4. 页面汇总 `styleImages`（含实时图谱与 `allSheetItems` 主档兜底）。
 */
export function resolveStyleScopedImage(
  style: string | null | undefined,
  rows: readonly DeliveryTrackingNormalizedRow[],
  styleImages: Record<string, string>,
  fallbackKey?: string | null,
  preferredImages?: Record<string, string>,
): string | null {
  const preferredHit = lookupStyleImageMap(preferredImages, style, fallbackKey);
  if (preferredHit) return preferredHit;
  for (const row of rows) {
    const spuImg = String(row.spuImageUrl ?? '').trim();
    if (spuImg) return spuImg;
  }
  for (const row of rows) {
    const colorImg = String(row.colorImageUrl ?? '').trim();
    if (colorImg) return colorImg;
  }
  return lookupStyleImageMap(styleImages, style, fallbackKey);
}

export function buildColorSubCardsForStyleGroup(
  group: DeliveryTrackingGroupItem,
  styleImages: Record<string, string>,
  colorImages: Record<string, string>,
  colorImageIndex?: ColorImageLookupIndex,
): ColorSubCardViewModel[] {
  const colorGroups = groupDeliveryTrackingRows(group.rows, 'color');
  const index = colorImageIndex ?? buildColorImageLookupIndex(colorImages);
  const styleLabel = group.label || group.key;
  return colorGroups.map((cg) => {
    const imgSrc = resolveColorScopedImage(
      styleLabel,
      cg.label,
      index,
      cg.rows,
      styleImages,
    );
    return {
      key: cg.key,
      color: cg.label,
      swatchHex: getColorSwatchHex(cg.label),
      imgSrc,
      skuCount: cg.summary.skuCount,
      rowCount: cg.rows.length,
      summary: cg.summary,
      rows: cg.rows,
    };
  });
}

export function filterStyleRowsBySelectedColor(
  rows: readonly DeliveryTrackingNormalizedRow[],
  selectedColorKey: string | undefined,
): DeliveryTrackingNormalizedRow[] {
  if (!selectedColorKey || selectedColorKey === 'all') {
    return [...rows];
  }
  const colorGroups = groupDeliveryTrackingRows(rows, 'color');
  const hit = colorGroups.find(
    (cg) => cg.key === selectedColorKey || cg.label === selectedColorKey,
  );
  return hit ? [...hit.rows] : rows.filter((r) => (r.color || '') === selectedColorKey);
}

interface AggregatedSizeChartEntry {
  key: string;
  color: string;
  size: string;
  labelText: string;
  rows: DeliveryTrackingNormalizedRow[];
  summary: DeliveryTrackingSummary;
}

function buildAggregatedSizeChartEntries(
  rows: readonly DeliveryTrackingNormalizedRow[],
  selectedColor: string,
  locale: AppLocale = getActiveLocale(),
): AggregatedSizeChartEntry[] {
  const buckets = new Map<
    string,
    {
      color: string;
      size: string;
      rows: DeliveryTrackingNormalizedRow[];
    }
  >();

  for (const row of rows) {
    const color = String(row.color ?? '').trim();
    const rawSize = String(row.size || row.sku || '-').trim();
    const displaySize =
      color && rawSize.startsWith(color) ? rawSize.slice(color.length).trim() || rawSize : rawSize;
    const key = `${color}::${displaySize}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.rows.push(row);
    } else {
      buckets.set(key, {
        color,
        size: displaySize,
        rows: [row],
      });
    }
  }

  return Array.from(buckets.entries()).map(([key, bucket]) => {
    const colorLabel = bucket.color ? translateDtDynamic(bucket.color, locale) : '';
    const sizeLabel = translateDtDynamic(bucket.size, locale);
    return {
      key,
      color: bucket.color,
      size: bucket.size,
      labelText:
        selectedColor === 'all'
          ? `${colorLabel ? `${colorLabel} ` : ''}${sizeLabel}`
          : sizeLabel,
      rows: bucket.rows,
      summary: summarizeDeliveryTrackingRows(bucket.rows),
    };
  });
}

function formatDayValue(
  value: number | null | undefined,
  locale: AppLocale = getActiveLocale(),
): string {
  if (value === null || value === undefined) return '—';
  return tfStatic('{value}天', '{value}d', { value }, locale);
}

/** 下单时间展示：单日直接给出日期，跨多日以 ~ 连接起止日期；同年区间省略结束日期年份以适配窄卡片。 */
function formatOrderDateRangeText(
  range: { min: string | null; max: string | null } | null,
): string {
  if (!range || !range.min) return '—';
  if (!range.max || range.max === range.min) return range.min;
  const sameYear = range.min.slice(0, 4) === range.max.slice(0, 4);
  return `${range.min}~${sameYear ? range.max.slice(5) : range.max}`;
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  const isNumber =
    typeof value === 'number' ||
    /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(str.trim());
  if (!isNumber && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildDeliveryTrackingGroupsCsv(
  groups: readonly DeliveryTrackingGroupItem[],
  view: DeliveryTrackingViewKey,
  locale: AppLocale = getActiveLocale(),
): string {
  const viewName =
    view === 'factory'
      ? tStatic('工厂汇总', 'Plant Summary', locale)
      : view === 'pr'
        ? tStatic('PR需求单', 'PR Orders', locale)
        : tStatic('鞋款明细', 'Style Details', locale);
  const headers = [
    tStatic('分组维度', 'Group By', locale),
    tStatic('分组名称', 'Group Name', locale),
    tStatic('原厂或关联说明', 'Raw Plant / Context', locale),
    tStatic('唯一PR数', 'Unique PRs', locale),
    tStatic('唯一款数', 'Unique Styles', locale),
    tStatic('唯一SKU数', 'Unique SKUs', locale),
    tStatic('明细行数', 'Row Count', locale),
    tStatic('下单数量(双)', 'Ordered Qty (prs)', locale),
    tStatic('生产中(双)', 'In Production (prs)', locale),
    tStatic('生产完成度', 'Completion %', locale),
    tStatic('生产待分配(双)', 'Prod Awaiting (prs)', locale),
    tStatic('待分配占比', 'Awaiting %', locale),
    tStatic('合格待分配(双)', 'Passed Awaiting (prs)', locale),
    tStatic('合格待配占比', 'Passed Await %', locale),
    tStatic('本单分摊待发(双)', 'Allocated To-Ship (prs)', locale),
    tStatic('收货进度', 'Receiving Progress', locale),
    tStatic('已扣占用(双)', 'Deducted Occupied (prs)', locale),
    tStatic('合格数(扣前PMC)(双)', 'Pre-Deduct PMC Passed (prs)', locale),
    tStatic('收货数(扣前PMC)(双)', 'Pre-Deduct PMC Recd (prs)', locale),
    tStatic('在途余额(扣前PMC)(双)', 'Pre-Deduct In-Transit (prs)', locale),
    tStatic('过承诺未填行数', 'Overdue No Actual Rows', locale),
    tStatic('晚于承诺行数', 'Late Actual Rows', locale),
    tStatic('货期超阈值行数', 'Over Threshold Rows', locale),
    tStatic('数据待核行数', 'Pending Audit Rows', locale),
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const g of groups) {
    const s = g.summary;
    const r = getGroupRiskCount(g.rows);
    const completionRatio = calculateCompletionRatio(s.netQuantities.inProductionRatio);
    const contextText =
      view === 'factory'
        ? [
            ...new Set(
              g.rows.map((row) =>
                translateDtDynamic(row.sourceFactory || row.factory, locale),
              ),
            ),
          ].join(' / ')
        : view === 'pr'
          ? [
              ...new Set(g.rows.map((row) => translateDtDynamic(row.factory, locale))),
            ].join(' / ')
          : [...new Set(g.rows.map((row) => translateDtDynamic(row.group, locale)))].join(
              ' / ',
            );
    const rowCells = [
      viewName,
      translateDtDynamic(g.label, locale),
      contextText,
      s.prCount,
      s.styleCount,
      s.skuCount,
      s.rowCount,
      s.quantities.purchase.sum ?? s.quantities.purchase.knownSum,
      s.netQuantities.inProduction.sum ?? s.netQuantities.inProduction.knownSum,
      fmtDtPct(completionRatio, locale),
      s.netQuantities.productionAwaiting.sum ?? s.netQuantities.productionAwaiting.knownSum,
      fmtDtPct(s.netQuantities.productionAwaitingRatio, locale),
      s.netQuantities.passedAwaiting.sum ?? s.netQuantities.passedAwaiting.knownSum,
      fmtDtPct(s.netQuantities.passedAwaitingRatio, locale),
      s.receiveProgressNet.allocatedToShipKnownSum,
      fmtDtRecvPct(s.receiveProgressNet.ratio, locale),
      s.netQuantities.deductedOccupiedKnownSum,
      s.quantities.passed.sum ?? s.quantities.passed.knownSum,
      s.quantities.received.sum ?? s.quantities.received.knownSum,
      s.quantities.inTransit.sum ?? s.quantities.inTransit.knownSum,
      r.overdue,
      r.lateActual,
      r.threshold,
      r.quality,
    ];
    lines.push(rowCells.map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

function formatRowDeductionCsvNote(
  r: DeliveryTrackingNormalizedRow,
  locale: AppLocale = getActiveLocale(),
): string {
  const note = formatPurchasePoolDeductionNote(r.deductionTrace, {
    occupiedLabel: tStatic('表5A占用', 'T5A Occupied', locale),
    emptyFallback: '',
  });
  return translateDtDynamic(note, locale);
}

export function buildDeliveryTrackingDetailsCsv(
  rows: readonly DeliveryTrackingNormalizedRow[],
  locale: AppLocale = getActiveLocale(),
): string {
  const headers = [
    tStatic('源行ID', 'Source Row ID', locale),
    tStatic('归并工厂', 'Merged Plant', locale),
    tStatic('原始工厂', 'Raw Plant', locale),
    tStatic('需求单号(PR)', 'PR #', locale),
    tStatic('采购单号(PO)', 'PO #', locale),
    tStatic('款号', 'Style', locale),
    tStatic('颜色', 'Color', locale),
    tStatic('尺码', 'Size', locale),
    'SKU',
    tStatic('原始采购类型', 'Raw Purchase Type', locale),
    tStatic('归并采购分类', 'Category', locale),
    tStatic('单位', 'Unit', locale),
    tStatic('时间分区', 'Period', locale),
    tStatic('下单日期', 'Order Date', locale),
    tStatic('需求日期', 'Demand Date', locale),
    tStatic('承诺开始', 'Promise Start', locale),
    tStatic('承诺结束', 'Promise End', locale),
    tStatic('实际开始', 'Actual Start', locale),
    tStatic('实际结束', 'Actual End', locale),
    tStatic('生产中', 'In Production', locale),
    tStatic('合格待分配', 'Passed Awaiting', locale),
    tStatic('生产待分配', 'Prod Awaiting', locale),
    tStatic('本单分摊待发', 'Allocated To-Ship', locale),
    tStatic('顺延占用说明', 'Deduction Trace Note', locale),
    tStatic('原始下单数', 'Ordered Qty', locale),
    tStatic('扣减前PMC合格数', 'Pre-Deduct PMC Passed', locale),
    tStatic('PMC收货数', 'PMC Received', locale),
    tStatic('收货进度', 'Receiving Progress', locale),
    tStatic('扣减前在途数', 'Pre-Deduct In-Transit', locale),
    tStatic('收货完成状态', 'Receiving Status', locale),
    tStatic('承诺周期(天)', 'Promise Days', locale),
    tStatic('实际周期(天)', 'Actual Days', locale),
    tStatic('阈值上限(天)', 'Threshold Limit (d)', locale),
    tStatic('超阈值判定', 'Threshold Check', locale),
    tStatic('原始齐料', 'Raw Material', locale),
    tStatic('齐料状态', 'Material Status', locale),
    tStatic('原始生产状态', 'Raw Prod Status', locale),
    tStatic('PMC超期判断', 'PMC Overdue Flag', locale),
    tStatic('状态冲突说明', 'Conflict Notes', locale),
    tStatic('数据待核标记', 'Audit Status', locale),
    tStatic('事件原文', 'Event Log', locale),
    tStatic('PMC反馈原文', 'PMC Feedback', locale),
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    const rowRecvNet = calculateDeliveryTrackingReceiveProgressNet([r]);
    const rowCells = [
      r.id ?? '',
      translateDtDynamic(r.factory, locale),
      translateDtDynamic(r.sourceFactory ?? '', locale),
      r.pr ?? '',
      r.po ?? '',
      translateDtDynamic(r.style ?? '', locale),
      translateDtDynamic(r.color ?? '', locale),
      translateDtDynamic(r.size ?? '', locale),
      r.sku ?? '',
      translateDtDynamic(r.purchaseTypeRaw ?? '', locale),
      translateDtDynamic(r.group, locale),
      translateDtDynamic(r.unit ?? '', locale),
      translateDtDynamic(r.period, locale),
      r.orderDate ?? '',
      r.demandDate ?? '',
      r.promiseStart ?? '',
      r.promiseEnd ?? '',
      r.actualStart ?? '',
      r.actualEnd ?? '',
      r.inProductionQty ?? '',
      r.passedAwaitingQty ?? '',
      r.productionAwaitingQty ?? '',
      r.deductedOccupiedQty ?? 0,
      formatRowDeductionCsvNote(r, locale),
      r.purchaseQty ?? '',
      r.passedQty ?? '',
      r.receivedQty ?? '',
      fmtDtRecvPct(rowRecvNet.ratio, locale),
      r.inTransitQty ?? '',
      translateDtDynamic(r.receiveStatus, locale),
      r.threshold.promiseDays ?? '',
      r.threshold.actualDays ?? '',
      r.threshold.limit ?? '',
      r.threshold.hit
        ? translateDtDynamic(r.threshold.hit, locale)
        : r.threshold.incomplete
          ? tStatic('周期不完整', 'Incomplete Cycle', locale)
          : tStatic('未超阈值', 'Within Threshold', locale),
      translateDtDynamic(r.materialRaw ?? '', locale),
      translateDtDynamic(r.material, locale),
      translateDtDynamic(r.prodStatusRaw ?? '', locale),
      translateDtDynamic(r.pmcOverdueRaw ?? '', locale),
      r.conflicts.map((c) => translateDtDynamic(c, locale)).join(locale === 'en' ? '; ' : '；'),
      r.flags.quality ? tStatic('待核', 'Pending', locale) : tStatic('正常', 'OK', locale),
      translateDtDynamic(r.eventText ?? '', locale),
      translateDtDynamic(r.pmcFeedback ?? '', locale),
    ];
    lines.push(rowCells.map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

function triggerCsvDownload(filename: string, content: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const bom = String.fromCharCode(0xfeff);
  const blob = new Blob([`${bom}${content}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

const AUTO_LOAD_REMOTE_GROUP_CAP = 300;

function renderRiskBadgesContent(
  r: ReturnType<typeof getGroupRiskCount>,
  rowCount: number,
  maxCount: number,
  onClearImageHover?: () => void,
  locale: AppLocale = getActiveLocale(),
) {
  const badges: RiskBadgeItem[] = [];
  if (r.overdue > 0) {
    badges.push({
      key: 'overdue',
      cls: 'danger',
      text: tfStatic('超期未结 {count}', 'Overdue {count}', { count: r.overdue }, locale),
      count: r.overdue,
    });
  }
  if (r.lateActual > 0) {
    badges.push({
      key: 'late',
      cls: 'warn',
      text: tfStatic('延期完结 {count}', 'Late Finish {count}', { count: r.lateActual }, locale),
      count: r.lateActual,
    });
  }
  if (r.threshold > 0) {
    badges.push({
      key: 'threshold',
      cls: 'warn',
      text: tfStatic('超阈值 {count}', 'Over Limit {count}', { count: r.threshold }, locale),
      count: r.threshold,
    });
  }
  if (r.overReceived > 0) {
    badges.push({
      key: 'overRecv',
      cls: 'warn',
      text: tfStatic('超收 {count}', 'Over-Recd {count}', { count: r.overReceived }, locale),
      count: r.overReceived,
    });
  }
  if (r.quality > 0) {
    badges.push({
      key: 'quality',
      cls: 'warn',
      text: tfStatic('待核 {count}', 'Pending {count}', { count: r.quality }, locale),
      count: r.quality,
    });
  }
  if (badges.length === 0) {
    badges.push({
      key: 'normal',
      cls: 'good',
      text: tStatic('正常推进', 'On Track', locale),
      count: rowCount,
    });
  }

  const totalRiskHits = badges.reduce((acc, badge) => acc + badge.count, 0);
  const pctOf = (count: number) =>
    totalRiskHits > 0 ? Math.round((count / totalRiskHits) * 100) : 0;
  const allText = badges.map((b) => `${b.text} · ${pctOf(b.count)}%`).join(' · ');

  const renderBadge = (b: RiskBadgeItem) => {
    if (badges.length <= 1) {
      return (
        <span key={b.key} className={`dt-badge ${b.cls}`}>
          {b.text}
        </span>
      );
    }
    return (
      <Tooltip key={b.key} delayDuration={280} disableHoverableContent>
        <TooltipTrigger asChild>
          <span
            className={`dt-badge ${b.cls} dt-risk-badge`}
            data-testid="dt-risk-badge"
            aria-label={tfStatic(
              '{text} · 全部风险状态（共 {count} 项）',
              '{text} · All risk flags ({count})',
              { text: b.text, count: badges.length },
              locale,
            )}
            onMouseEnter={() => {
              onClearImageHover?.();
            }}
          >
            {b.text}
          </span>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          align="end"
          sideOffset={6}
          showArrow={false}
          className="dt-risk-badges-popover frosted-popover"
          onClick={(e) => e.stopPropagation()}
        >
          <RiskBadgesPopoverContent badges={badges} />
        </TooltipContent>
      </Tooltip>
    );
  };

  if (maxCount && badges.length > maxCount) {
    const visible = badges.slice(0, maxCount);
    const restCount = badges.length - maxCount;
    const allStatusTitle = tfStatic(
      '全部状态 ({count})：{summary}',
      'All Flags ({count}): {summary}',
      { count: badges.length, summary: allText },
      locale,
    );
    return (
      <div className="badge-stack">
        {visible.map((b) => renderBadge(b))}
        <Tooltip delayDuration={280} disableHoverableContent>
          <TooltipTrigger asChild>
            <span
              className="dt-badge dt-badge-more is-clickable"
              data-testid="dt-badge-more"
              data-title={allStatusTitle}
              aria-label={allStatusTitle}
              onMouseEnter={() => {
                onClearImageHover?.();
              }}
            >
              +{restCount}
            </span>
          </TooltipTrigger>
          <TooltipContent
            side="top"
            align="end"
            sideOffset={6}
            showArrow={false}
            className="dt-risk-badges-popover frosted-popover"
            onClick={(e) => e.stopPropagation()}
          >
            <RiskBadgesPopoverContent badges={badges} />
          </TooltipContent>
        </Tooltip>
      </div>
    );
  }
  return <div className="badge-stack">{badges.map((b) => renderBadge(b))}</div>;
}

interface StylePosterCardProps {
  g: DeliveryTrackingGroupHeader;
  baseGroup: DeliveryTrackingGroupHeader;
  cardIndex: number;
  isOpen: boolean;
  imgSrc?: string;
  expandedContent: ReactNode;
  onToggleExpand: (key: string, anchorEl?: HTMLElement | null) => void;
  onOpenGroupDrawer: (header: DeliveryTrackingGroupHeader) => void;
  onClearImageHover: () => void;
  onCardContextMenu: (
    e: MouseEvent<HTMLElement>,
    styleLabel: string,
    pos: readonly string[],
  ) => void;
}

const StylePosterCard = memo(function StylePosterCard({
  g,
  baseGroup,
  cardIndex,
  isOpen,
  imgSrc,
  expandedContent,
  onToggleExpand,
  onOpenGroupDrawer,
  onClearImageHover,
  onCardContextMenu,
}: StylePosterCardProps) {
  const { locale, isEn, t, tf, td } = useLocale();
  const s = g.summary;
  const {
    factories,
    colorLabels: colors,
    categories,
    risk,
    allReceived,
    mat,
    evt,
    orderRange,
    promiseEndRange,
  } = baseGroup;

  let statusTone = 'status-info';
  if (risk.overdue > 0 || risk.quality > 0) {
    statusTone = 'status-danger';
  } else if (risk.threshold > 0 || risk.lateActual > 0) {
    statusTone = 'status-warn';
  } else if (allReceived) {
    statusTone = 'status-good';
  }

  const inProdRatio = s.netQuantities.inProductionRatio;
  const completionRatio = calculateCompletionRatio(inProdRatio);
  const recvNet = s.receiveProgressNet;
  const recvBreakdown: DeductionReceiveBreakdown = {
    received: recvNet.receivedKnownSum,
    allocatedToShip: recvNet.allocatedToShipKnownSum,
    purchase: s.quantities.purchase.sum,
    ratio: recvNet.ratio,
    over100: recvNet.over100,
  };
  const categoryLabels = (categories.length > 0 ? categories : ['待分类']).map((c) => td(c));
  const categoryTitle =
    categories.length > 1
      ? tf('跨分类（{cats}）', 'Multi-Category ({cats})', {
          cats: categoryLabels.join(' + '),
        })
      : categoryLabels[0];
  const displayStyleLabel = translateDtDynamic(g.label, locale);
  const displayFactories = factories.map((f) => translateDtDynamic(f, locale));

  const metricsRowWrapElement = (
    <div className="spu-v2-metrics-row-wrap">
      <div className="spu-v2-metrics-primary">
        <div className="spu-v2-metric-box">
          <div className="m-label">
            <span>{t('下单总数', 'Ordered Total')}</span>
            <span className="mono">{s.prCount} PR</span>
          </div>
          <div className="m-val mono">{fmtDtInt(s.quantities.purchase.sum, locale)}</div>
        </div>
        <div className="spu-v2-metric-box">
          <div className="m-label">
            <span>{t('生产中', 'In Production')}</span>
            <span className="mono">
              {tf('完成 {pct}', 'Done {pct}', { pct: fmtDtPct(completionRatio, locale) })}
            </span>
          </div>
          <div className="m-val mono" style={{ color: 'var(--dt-inprod)' }}>
            {fmtDtInt(s.netQuantities.inProduction.sum, locale)}
          </div>
        </div>
      </div>

      <div className="spu-v2-progress-col">
        <DeductionTraceTooltip
          title={tf('{style} · 生产待分配与占用扣减溯源', '{style} · Prod Awaiting & Deduction Trace', {
            style: displayStyleLabel,
          })}
          trace={s.netQuantities.trace}
          unitLabel={td(s.aggregatedUnit || '双')}
          rawPassRatio={s.passProgress.ratio}
          rawRecvRatio={s.receiveProgress.ratio}
          receiveBreakdown={recvBreakdown}
        >
          <div
            className="progress-meta dt-deduction-trigger dt-progress-awaiting"
            style={{ marginTop: 0 }}
            data-deduction-summary={formatDeductionSummaryTooltipText(
              s.netQuantities.trace,
              null,
              recvBreakdown,
              locale,
            )}
          >
            <span>
              {t('生产待分配', 'Prod Awaiting')}{' '}
              <strong>{fmtDtInt(s.netQuantities.productionAwaiting.sum, locale)}</strong>
            </span>
            <span className="mono">
              {tf('可分配 {passed} · 占用 {occ}', 'Passed {passed} · Occ {occ}', {
                passed: fmtDtInt(s.netQuantities.passedAwaiting.sum, locale),
                occ: fmtDtInt(s.netQuantities.deductedOccupiedKnownSum, locale),
              })}
            </span>
          </div>
        </DeductionTraceTooltip>
        <div style={{ marginTop: 3 }}>
          <NetProgressBar
            variant="kpi"
            tone="warn"
            ratio={s.netQuantities.productionAwaitingRatio}
            overlayRatio={s.netQuantities.passedAwaitingRatio}
            overlayTone="good"
          />
        </div>

        <div className="progress-meta" style={{ marginTop: 5 }}>
          <span>
            {t('收货进度', 'Receiving Progress')}{' '}
            <strong
              style={{
                color:
                  recvNet.ratio === null
                    ? 'var(--dt-null)'
                    : recvNet.over100
                      ? 'var(--dt-warn)'
                      : 'var(--dt-blue)',
              }}
            >
              {fmtDtRecvPct(recvNet.ratio, locale)}
            </strong>
          </span>
          <span className="mono">
            {tf('收{rec}+发{ship}', 'Rec{rec}+Shp{ship}', {
              rec: fmtDtInt(recvNet.receivedKnownSum, locale),
              ship: fmtDtInt(recvNet.allocatedToShipKnownSum, locale),
            })}
          </span>
        </div>
        <div style={{ marginTop: 3 }}>
          <NetProgressBar
            variant="kpi"
            tone="blue"
            ratio={recvNet.ratio}
            over100={recvNet.over100}
          />
        </div>
      </div>

      <div className="spu-v2-metrics-secondary">
        <div className="sec-item">
          <span className="s-label">{t('预估/实际货期', 'Est / Act Lead')}</span>
          <span className="s-val mono">
            {formatDayValue(g.maxPromiseLeadDays, locale)} /{' '}
            {formatDayValue(g.maxActualLeadDays, locale)}
          </span>
        </div>
        <div className="sec-item">
          <span className="s-label">{t('齐料覆盖', 'Material Ready')}</span>
          <span className="s-val mono">
            {mat.rate !== null ? fmtDtPct(mat.rate, locale) : t('未标注', 'Unmarked')}
          </span>
        </div>
        <div className="sec-item">
          <span className="s-label">{t('跟进记录', 'Follow-up Logs')}</span>
          <span className="s-val mono">
            {tf('{withEvent}/{total} 行', '{withEvent}/{total} rows', {
              withEvent: evt.withEvent,
              total: s.rowCount,
            })}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <article
      role="listitem"
      className={`spu-v2-card ${statusTone} ${isOpen ? 'is-expanded' : ''}`}
      data-style-card={g.key}
      onContextMenu={(e) => {
        e.preventDefault();
        onCardContextMenu(e, g.label, baseGroup.pos);
      }}
    >
      <div className="spu-v2-card-header-stage">
        <div
          className="spu-v2-card-poster"
          aria-label={tf(
            '展开 {style} 颜色大图与尺码 SKU 明细',
            'Expand {style} color gallery & SKU details',
            { style: displayStyleLabel },
          )}
          onClick={(e) => onToggleExpand(g.key, e.currentTarget)}
          onMouseEnter={onClearImageHover}
        >
          {imgSrc ? (
            <SpuCardImage
              src={imgSrc}
              alt={tf('{style} 商品图', '{style} product image', {
                style: displayStyleLabel,
              })}
              size="card"
              eager={cardIndex < 6}
              rootMargin="300px 0px"
              fetchPriority={cardIndex < 2 ? 'high' : undefined}
            />
          ) : (
            <div className="poster-fallback">
              <span className="mono">{displayStyleLabel}</span>
              <span>{t('暂无商品图', 'No Image')}</span>
            </div>
          )}
          {!isOpen && (
            <div className="poster-top-overlay">
              <div className="poster-category-stack" title={categoryTitle}>
                {categoryLabels.map((label) => (
                  <span key={label} className="poster-category-tag">
                    {label}
                  </span>
                ))}
              </div>
              <div className="poster-badges">
                {renderRiskBadgesContent(g.risk, s.rowCount, 1, onClearImageHover, locale)}
              </div>
            </div>
          )}
          {!isOpen && (
            <div className="poster-bottom-bar">
              <div className="poster-bottom-meta">
                <div className="spu-v2-code mono">
                  <CopyableCode
                    code={g.label}
                    label={t('款号', 'Style')}
                    className="spu-code-copy-btn"
                    textClassName="mono"
                    inline
                  />
                </div>
                <div className="spu-v2-factory-sub">
                  {displayFactories.join(isEn ? ', ' : '、')} ·{' '}
                  {tf('{count} 色', '{count} colors', { count: colors.length })} · {s.skuCount} SKU
                </div>
              </div>
              <span className={`dt-badge ${allReceived ? 'good' : 'blue'}`}>
                {allReceived ? td('全部收货') : t('未收完', 'Pending')}
              </span>
            </div>
          )}
        </div>

        <div className="spu-v2-card-body">
          {isOpen ? (
            <div className="spu-v2-expanded-stage-content">
              <div className="spu-v2-expanded-info-col">
                <div className="spu-v2-expanded-title-line">
                  <CopyableCode
                    code={g.label}
                    label={t('款号', 'Style')}
                    className="spu-code-copy-btn spu-v2-code"
                    textClassName="mono"
                    inline
                  />
                  {categoryLabels.map((label) => (
                    <span key={label} className="spu-v2-expanded-cat-badge dt-badge">
                      {label}
                    </span>
                  ))}
                  <span className="spu-v2-factory-sub">
                    {displayFactories.join(isEn ? ', ' : '、')} ·{' '}
                    {tf('{count} 色', '{count} colors', { count: colors.length })} · {s.skuCount}{' '}
                    SKU
                  </span>
                  <span className={`dt-badge ${allReceived ? 'good' : 'blue'}`}>
                    {allReceived ? td('全部收货') : t('未收完', 'Pending')}
                  </span>
                </div>
                <div className="spu-v2-expanded-date-line">
                  <span className="mono spu-v2-expanded-date-range">
                    {tf('下单 {order} · 承诺 {promise}', 'Ordered {order} · Promise {promise}', {
                      order: formatOrderDateRangeText(orderRange),
                      promise: promiseEndRange.max || '—',
                    })}
                  </span>
                </div>
                <div className="spu-v2-expanded-risk-badges">
                  {renderRiskBadgesContent(g.risk, s.rowCount, 3, onClearImageHover, locale)}
                </div>
              </div>

              {metricsRowWrapElement}

              <div className="spu-v2-card-actions spu-v2-expanded-actions-col">
                <button
                  type="button"
                  className="mini-btn expand-trigger-btn"
                  onClick={(e) => onToggleExpand(g.key, e.currentTarget)}
                >
                  {t('收起色卡', 'Collapse Colors')}
                </button>
                {baseGroup.summary.rowCount > 0 && (
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => onOpenGroupDrawer(baseGroup)}
                  >
                    {t('明细', 'Details')}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {metricsRowWrapElement}
              <div className="spu-v2-card-footer">
                <span
                  className="mono dt-card-date-range"
                  title={tf(
                    '下单 {order} · 承诺 {promise}',
                    'Ordered {order} · Promise {promise}',
                    {
                      order: formatOrderDateRangeText(orderRange),
                      promise: promiseEndRange.max || '—',
                    },
                  )}
                >
                  <span className="dt-card-date-line">
                    {t('下单', 'Ordered')} {formatOrderDateRangeText(orderRange)}
                  </span>
                  <span className="dt-card-date-line">
                    {t('承诺', 'Promise')} {promiseEndRange.max || '—'}
                  </span>
                </span>
                <div className="spu-v2-card-actions">
                  <button
                    type="button"
                    className="mini-btn expand-trigger-btn"
                    onClick={(e) => onToggleExpand(g.key, e.currentTarget)}
                  >
                    {tf('展开 {count} 色', 'Expand {count}', { count: colors.length })}
                  </button>
                  {baseGroup.summary.rowCount > 0 && (
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => onOpenGroupDrawer(baseGroup)}
                    >
                      {t('明细', 'Details')}
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {isOpen && expandedContent}
    </article>
  );
});

interface DeliveryThumbPreviewActions {
  trackHover: (e: MouseEvent<HTMLElement>, src: string, title: string) => void;
  clearHover: () => void;
  clearHoverIfMatches: (src: string, title: string) => void;
  openPreview: (src: string, title: string) => void;
}

interface DeliveryThumbImageProps {
  src: string | null | undefined;
  alt: string;
  className: string;
  previewTitle: string;
  fallbackText: string;
  fallbackTitle?: string;
  eager?: boolean;
  rootMargin?: string;
  preview: DeliveryThumbPreviewActions;
}

const DeliveryThumbImage = memo(function DeliveryThumbImage({
  src,
  alt,
  className,
  previewTitle,
  fallbackText,
  fallbackTitle,
  eager = false,
  rootMargin,
  preview,
}: DeliveryThumbImageProps) {
  const cleanSrc = String(src ?? '').trim();
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const hasImage = Boolean(cleanSrc) && failedSrc !== cleanSrc;

  const handleAllFailed = useCallback(() => {
    preview.clearHoverIfMatches(cleanSrc, previewTitle);
    setFailedSrc(cleanSrc);
  }, [cleanSrc, preview, previewTitle]);

  if (!hasImage) {
    return (
      <div className={`${className} is-fallback`} title={fallbackTitle || fallbackText}>
        <span className="dt-thumb-fallback-label">{fallbackText}</span>
      </div>
    );
  }

  return (
    <div
      className={`${className} is-zoomable`}
      onMouseEnter={(e) => preview.trackHover(e, cleanSrc, previewTitle)}
      onMouseLeave={preview.clearHover}
      onClick={(e) => {
        e.stopPropagation();
        preview.clearHover();
        preview.openPreview(cleanSrc, previewTitle);
      }}
    >
      <SpuCardImage
        src={cleanSrc}
        alt={alt}
        size="thumb"
        eager={eager}
        rootMargin={rootMargin}
        onAllFailed={handleAllFailed}
      />
    </div>
  );
});

export type DeliveryTrackingDrawerState =
  | {
      kind: 'rows';
      title: string;
      rowIds: string[];
      selectedRowId: string | null;
    }
  | {
      kind: 'row';
      rowId: string;
      title?: string;
    }
  | {
      kind: 'qtyIssues';
      fieldKey: DeliveryTrackingQtyField;
      label: string;
      isReceiveProgress?: boolean;
    }
  | null;

export interface DeliveryTrackingPageProps {
  initialRows?: DeliveryTrackingNormalizedRow[];
  initialViewState?: Partial<DeliveryTrackingViewState>;
  navigationSearch?: string;
  navigationKey?: string;
  isActive?: boolean;
  onSearchCleared?: () => void;
  initialDrawerState?: DeliveryTrackingDrawerState;
  initialFactorySubModeMap?: Record<string, 'style' | 'pr'>;
  initialStyleImages?: Record<string, string>;
  initialColorImages?: Record<string, string>;
  today?: string;
  snapshotDate?: string;
  snapshotVersion?: string;
  snapshotError?: string | null;
  allSheetItems?: readonly Item[] | null;
  purchaseDetails?: readonly Table5BPurchaseDetailItem[] | null;
  purchaseSummaryBySku?: Record<string, Table5APurchaseSummaryItem>;
  tmsBySku?: Record<string, DeliveryTrackingTmsSkuContext>;
  tmsStatus?: 'normal' | 'unavailable';
  loadPurchaseDetails?: (
    version: string,
    retryAttempt?: number,
  ) => Promise<
    | {
        purchaseDetails?: Table5BPurchaseDetailItem[];
        purchaseSummary?: Table5APurchaseSummaryItem[];
      }
    | null
    | undefined
  >;
  disableRemoteFetch?: boolean;
  useSnapshotQuery?: boolean;
  onSelectSkuForDock?: (sku: string) => void;
}

export function extractDistinctPos(rows: readonly { po?: string | null }[]): string[] {
  const poSet = new Set<string>();
  for (const row of rows) {
    if (!row.po) continue;
    const parts = String(row.po)
      .split(/[\r\n,;，；、\s]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    for (const p of parts) {
      poSet.add(p);
    }
  }
  return Array.from(poSet);
}

function computeGroupRowMetrics(
  g: DeliveryTrackingGroupHeader,
  kind: DeliveryTrackingViewKey,
  styleImages: Record<string, string>,
  locale: AppLocale = getActiveLocale(),
) {
  const s = g.summary;
  const {
    factories, sourceFactories, categories, mat, evt, prFactoryDist, prStatusDist, allPos, poDist,
    maxPromiseLeadDays, maxActualLeadDays,
  } = g;
  const prStatusTotalRows = prStatusDist.reduce((acc, [, cnt]) => acc + cnt, 0);
  const sep = locale === 'en' ? ', ' : '、';
  const displayFactories = factories.map((f) => translateDtDynamic(f, locale));
  const poSummaryText =
    allPos.length === 0
      ? tStatic('无PO', 'No PO', locale)
      : allPos.length <= 2
        ? allPos.join(sep)
        : tfStatic(
            '{first} 等共 {total} 张 PO',
            '{first} + {total} POs',
            { first: allPos.slice(0, 2).join(sep), total: allPos.length },
            locale,
          );
  const factorySummaryText =
    displayFactories.length <= 3
      ? displayFactories.join(sep)
      : tfStatic(
          '{first} 等 {total} 家工厂',
          '{first} + {total} plants',
          { first: displayFactories.slice(0, 3).join(sep), total: displayFactories.length },
          locale,
        );

  const orderRange = kind === 'pr' ? g.orderRange : null;
  const rowInProdRatio = s.netQuantities.inProductionRatio;
  const rowCompletionRatio = calculateCompletionRatio(rowInProdRatio);
  const rowPassedAwaitRatio = s.netQuantities.passedAwaitingRatio;
  const rowProdAwaitRatio = s.netQuantities.productionAwaitingRatio;
  const rowRecvNet = s.receiveProgressNet;
  const rowInProdPct = clampProgressPct(rowInProdRatio);
  const rowCompletionPct = clampProgressPct(rowCompletionRatio);
  const rowPassedAwaitPct = clampProgressPct(rowPassedAwaitRatio);
  const rowProdAwaitPct = clampProgressPct(rowProdAwaitRatio);
  const rowPassedAwaitBarPct = clampProgressBarPct(rowPassedAwaitRatio);
  const rowProdAwaitBarPct = clampProgressBarPct(rowProdAwaitRatio);
  const rowRecvNetPct = clampProgressPct(rowRecvNet.ratio);
  const rowMatPct =
    mat.rate === null ? 0 : Math.max(0, Math.min(100, Math.round(mat.rate * 100)));
  const rowStyleImg =
    kind === 'style' ? styleImages[g.label] || styleImages[g.key] || g.image : null;

  return {
    s,
    factories,
    sourceFactories,
    categories,
    mat,
    evt,
    prFactoryDist,
    prStatusDist,
    prStatusTotalRows,
    allPos,
    poDist,
    poSummaryText,
    factorySummaryText,
    orderRange,
    rowInProdRatio,
    rowCompletionRatio,
    rowPassedAwaitRatio,
    rowProdAwaitRatio,
    rowRecvNet,
    rowInProdPct,
    rowCompletionPct,
    rowPassedAwaitPct,
    rowProdAwaitPct,
    rowPassedAwaitBarPct,
    rowProdAwaitBarPct,
    rowRecvNetPct,
    rowMatPct,
    rowStyleImg,
    maxPromiseLeadDays,
    maxActualLeadDays,
  };
}

export const DeliveryTrackingPage: FC<DeliveryTrackingPageProps> = ({
  initialRows,
  initialViewState,
  navigationSearch,
  navigationKey,
  isActive = true,
  onSearchCleared,
  initialDrawerState = null,
  initialFactorySubModeMap,
  initialStyleImages,
  initialColorImages,
  today = DELIVERY_TRACKING_DEMO_TODAY,
  snapshotDate,
  snapshotVersion,
  snapshotError,
  allSheetItems,
  purchaseDetails,
  purchaseSummaryBySku,
  tmsBySku,
  tmsStatus = 'normal',
  loadPurchaseDetails,
  disableRemoteFetch = false,
  useSnapshotQuery = false,
  onSelectSkuForDock,
}) => {
  const { locale, isEn, t, tf, td } = useLocale();
  const listSep = isEn ? ', ' : '、';
  const [viewState, setViewState] = useState<DeliveryTrackingViewState>(() =>
    applyDeliveryTrackingSearchTarget(
      createInitialDeliveryTrackingViewState(initialViewState),
      isActive ? navigationSearch : undefined,
    ),
  );
  const [fetchedPurchaseDetails, setFetchedPurchaseDetails] = useState<
    readonly Table5BPurchaseDetailItem[] | null
  >(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [purchaseRetry, setPurchaseRetry] = useState<{ version: string; attempt: number } | null>(null);
  const [liveSummaryMap, setLiveSummaryMap] = useState<
    Record<string, Table5APurchaseSummaryItem>
  >({});
  const [drawerState, setDrawerState] = useState<DeliveryTrackingDrawerState>(initialDrawerState);
  const [expandDrawerPoBadges, setExpandDrawerPoBadges] = useState(false);
  const [textureMode, setTextureMode] = useState(false);
  const [activeTraceId, setActiveTraceId] = useState<string | null>(null);
  const activeTraceIdRef = useRef<string | null>(null);
  activeTraceIdRef.current = activeTraceId;
  const deductionContextValue = useMemo(
    () => ({ activeId: activeTraceId, setActiveId: setActiveTraceId }),
    [activeTraceId],
  );

  const DEFAULT_VISIBLE_GROUP_BATCH = DELIVERY_TRACKING_GROUP_PAGE_SIZE;
  const queryResetKey = JSON.stringify([
    viewState.view,
    viewState.sort,
    viewState.filters,
    viewState.prScope,
    viewState.styleScope,
  ]);
  const [visibleGroupLimitState, setVisibleGroupLimitState] = useState<{ key: string; limit: number }>(() => ({
    key: queryResetKey,
    limit: DEFAULT_VISIBLE_GROUP_BATCH,
  }));
  const visibleGroupLimit =
    visibleGroupLimitState.key === queryResetKey
      ? visibleGroupLimitState.limit
      : DEFAULT_VISIBLE_GROUP_BATCH;
  const setVisibleGroupLimit = useCallback(
    (updater: number | ((prev: number) => number)) => {
      setVisibleGroupLimitState((prev) => {
        const base = prev.key === queryResetKey ? prev.limit : DEFAULT_VISIBLE_GROUP_BATCH;
        const next = typeof updater === 'function' ? updater(base) : updater;
        return prev.key === queryResetKey && prev.limit === next ? prev : { key: queryResetKey, limit: next };
      });
    },
    [queryResetKey],
  );
  const totalGroupsRef = useRef(0);
  const loadedRemoteGroupCountRef = useRef(0);
  const appendGroupThrottleRef = useRef(0);
  const [detailsRetry, setDetailsRetry] = useState(0);
  const [drawerRowsOverride, setDrawerRowsOverride] = useState<readonly DeliveryTrackingNormalizedRow[]>([]);
  const [drawerSummaryOverride, setDrawerSummaryOverride] = useState<readonly Table5APurchaseSummaryItem[]>([]);
  const drawerRequestRef = useRef<AbortController | null>(null);
  const [exporting, setExporting] = useState(false);

  const query = useMemo<DeliveryTrackingQuery>(() => ({
    view: viewState.view,
    sort: viewState.sort,
    filters: viewState.filters,
    prScope: viewState.prScope,
    styleScope: viewState.styleScope,
  }), [viewState.view, viewState.sort, viewState.filters, viewState.prScope, viewState.styleScope]);
  const remoteQueryEnabled = useSnapshotQuery && !disableRemoteFetch && !initialRows && purchaseDetails === undefined;
  const remote = useDeliveryTrackingQuery(
    remoteQueryEnabled ? snapshotVersion : undefined,
    query,
    visibleGroupLimit,
    isActive,
    purchaseRetry?.version === snapshotVersion ? purchaseRetry?.attempt ?? 0 : 0,
  );
  const isRefreshingQuery = remoteQueryEnabled && remote.isRefreshing;
  const isRefreshingScope =
    isRefreshingQuery && !isSameDeliveryTrackingScope(query, remote.displayedQuery);
  const stableResolvedVersion = remote.exactPage?.version ?? remote.page?.version;
  const exactResolvedVersion = remote.exactPage?.version;
  const topicResolvedVersion = isRefreshingScope ? exactResolvedVersion : stableResolvedVersion;
  const displayedQuery = remoteQueryEnabled ? remote.displayedQuery : query;
  const remoteGroups = useDeliveryTrackingGroupDetails(
    stableResolvedVersion,
    displayedQuery,
    viewState.expandedKeys,
    isActive,
    detailsRetry,
  );
  const remoteTopic = useDeliveryTrackingTopicRows(
    topicResolvedVersion,
    query,
    isActive,
    detailsRetry,
    drawerState?.kind === 'qtyIssues',
  );

  useEffect(() => {
    if (!remoteQueryEnabled) return;
    setDrawerState(null);
    setDrawerRowsOverride([]);
    setDrawerSummaryOverride([]);
    return () => drawerRequestRef.current?.abort();
  }, [isActive, query, remoteQueryEnabled, stableResolvedVersion]);

  // 支持按 ESC 键优雅关闭侧边抽屉（仅页面激活时监听）
  useEffect(() => {
    if (!isActive || !drawerState) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerState(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isActive, drawerState]);

  // 外层或页面滚动时自动收起已打开的推导追踪弹窗（弹窗内部明细滚动不关闭）
  useEffect(() => {
    if (!isActive || activeTraceId === null) return;
    const handleAnyScroll = (e: Event) => {
      const target = e.target as Element | null;
      if (
        target &&
        typeof target.closest === 'function' &&
        target.closest('.dt-deduction-popover, .dt-factory-popover')
      ) {
        return;
      }
      setActiveTraceId(null);
    };
    window.addEventListener('scroll', handleAnyScroll, true);
    return () => window.removeEventListener('scroll', handleAnyScroll, true);
  }, [isActive, activeTraceId]);

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const advancedOpenRef = useRef(advancedOpen);
  advancedOpenRef.current = advancedOpen;

  const [isScrolled, setIsScrolled] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const consoleRef = useRef<HTMLElement>(null);
  const lastScrollTopRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);

  const appendNextBatch = useCallback(() => {
    if (!remoteQueryEnabled) return;
    const now = Date.now();
    if (now - appendGroupThrottleRef.current <= 120) return;
    appendGroupThrottleRef.current = now;
    setVisibleGroupLimit((prev) => {
      const total = totalGroupsRef.current;
      const base = Math.max(prev, loadedRemoteGroupCountRef.current);
      if (base >= total) return prev;
      return Math.min(total, base + DEFAULT_VISIBLE_GROUP_BATCH);
    });
  }, [DEFAULT_VISIBLE_GROUP_BATCH, remoteQueryEnabled, setVisibleGroupLimit]);

  const handleContainerScroll = useCallback(() => {
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
    }
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = containerRef.current;
      if (!el) return;
      const currentScrollTop = el.scrollTop;
      const delta = currentScrollTop - lastScrollTopRef.current;

      if (activeTraceIdRef.current !== null && Math.abs(delta) > 2) {
        setActiveTraceId(null);
      }

      // 滚动离开顶部时标记吸顶状态
      setIsScrolled(currentScrollTop > 36);

      // 超过自动续页上限（300组）的超长远端列表，接近底部时渐进追加
      if (
        remoteQueryEnabled &&
        totalGroupsRef.current > AUTO_LOAD_REMOTE_GROUP_CAP &&
        el.scrollHeight - (currentScrollTop + el.clientHeight) < 320
      ) {
        appendNextBatch();
      }

      // 滚动时自动收起展开的更多筛选栏：
      // 当发生向下滚动，或者在已滚动内容区产生位移时，自动折叠高级筛选面板
      if (
        advancedOpenRef.current &&
        (delta > 4 || (currentScrollTop > 20 && Math.abs(delta) > 3))
      ) {
        setAdvancedOpen(false);
      }
      lastScrollTopRef.current = currentScrollTop;
    });
  }, [appendNextBatch, remoteQueryEnabled]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  // 将吸顶筛选控台的实时高度写入页面 CSS 变量，供三视图切换栏在其下方继续吸顶
  useEffect(() => {
    const consoleEl = consoleRef.current;
    const pageEl = containerRef.current;
    if (!consoleEl || !pageEl) return;
    const syncConsoleOffset = () => {
      const height = Math.ceil(consoleEl.getBoundingClientRect().height);
      pageEl.style.setProperty('--dt-console-height', `${height}px`);
    };
    syncConsoleOffset();
    const raf = requestAnimationFrame(syncConsoleOffset);
    window.addEventListener('resize', syncConsoleOffset);
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(syncConsoleOffset);
    observer?.observe(consoleEl);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', syncConsoleOffset);
      observer?.disconnect();
    };
  }, []);

  const [factorySubModeMap, setFactorySubModeMap] = useState<Record<string, 'style' | 'pr'>>(
    () => initialFactorySubModeMap ?? {},
  );
  const [selectedSubStyleMap, setSelectedSubStyleMap] = useState<Record<string, string>>({});
  const [selectedSubPrMap, setSelectedSubPrMap] = useState<Record<string, string>>({});
  const [subStyleLayoutMap, setSubStyleLayoutMap] = useState<Record<string, 'rail' | 'grid'>>({});
  const isComposingRef = useRef(false);
  const [searchDraft, setSearchDraft] = useState(viewState.filters.search);
  const handledNavigationRef = useRef(isActive ? { key: navigationKey, search: navigationSearch } : null);
  useLayoutEffect(() => {
    if (!isActive) return;
    const handled = handledNavigationRef.current;
    if (handled && handled.key === navigationKey && handled.search === navigationSearch) return;
    handledNavigationRef.current = { key: navigationKey, search: navigationSearch };
    if (!navigationSearch?.trim()) return;
    setSearchDraft(navigationSearch.trim());
    setViewState((previous: DeliveryTrackingViewState) =>
      applyDeliveryTrackingSearchTarget(previous, navigationSearch),
    );
  }, [isActive, navigationKey, navigationSearch]);
  const [contextMenuTarget, setContextMenuTarget] =
    useState<MaintenanceContextMenuTarget | null>(null);

  const applyQuickSearch = useCallback((keyword: string) => {
    const trimmed = keyword.trim();
    if (!trimmed) return;
    setSearchDraft(trimmed);
    setViewState((prev) => ({
      ...prev,
      filters: {
        ...prev.filters,
        search: trimmed,
      },
    }));
  }, []);

  const handleRowContextMenu = useCallback(
    (
      e: React.MouseEvent,
      g: DeliveryTrackingGroupHeader,
      kind: DeliveryTrackingViewKey,
      metrics: ReturnType<typeof computeGroupRowMetrics>,
    ) => {
      e.preventDefault();
      e.stopPropagation();

      const { pos: allPos, styles, colors, prs } = g;

      if (kind === 'pr') {
        const customActions: MaintenanceContextMenuAction[] = [
          {
            key: 'filter-pr',
            label: tf('仅看此 PR ({code})', 'Filter by PR ({code})', { code: g.label }),
            icon: Search,
            iconColor: 'text-primary',
            onSelect: () => applyQuickSearch(g.label),
          },
        ];
        setContextMenuTarget({
          type: 'pr',
          pr: g.label,
          pos: allPos,
          styles,
          spu: styles.length === 1 ? styles[0] : styles[0] || undefined,
          factories: metrics.factories,
          x: e.clientX,
          y: e.clientY,
          customActions,
        });
      } else if (kind === 'style') {
        setContextMenuTarget({
          type: 'spu',
          spu: g.label,
          pos: allPos,
          pr: prs.length === 1 ? prs[0] : undefined,
          color: colors.length === 1 ? colors[0] : undefined,
          factories: metrics.factories,
          x: e.clientX,
          y: e.clientY,
          customActions: [
            {
              key: 'filter-style',
              label: tf('筛选仅看此款 ({style})', 'Filter by Style ({style})', {
                style: translateDtDynamic(g.label, locale),
              }),
              icon: Search,
              iconColor: 'text-primary',
              onSelect: () => applyQuickSearch(g.label),
            },
          ],
        });
      } else {
        setContextMenuTarget({
          type: 'factory',
          pr: prs.length === 1 ? prs[0] : undefined,
          pos: allPos,
          styles,
          spu: styles.length === 1 ? styles[0] : undefined,
          factories: [g.label],
          x: e.clientX,
          y: e.clientY,
          customActions: [
            {
              key: 'filter-factory',
              label: tf('仅看此工厂 ({factory})', 'Filter by Plant ({factory})', {
                factory: translateDtDynamic(g.label, locale),
              }),
              icon: Search,
              iconColor: 'text-primary',
              onSelect: () => applyQuickSearch(g.label),
            },
          ],
        });
      }
    },
    [applyQuickSearch, locale, tf],
  );

  const handleSubStyleContextMenu = useCallback(
    (
      e: React.MouseEvent,
      sg: DeliveryTrackingGroupItem,
      parentPrKey?: string,
    ) => {
      e.preventDefault();
      e.stopPropagation();
      const allPos = extractDistinctPos(sg.rows);
      const prs = [...new Set(sg.rows.map((r) => r.pr).filter(Boolean))] as string[];
      const colors = [...new Set(sg.rows.map((r) => r.color).filter(Boolean))] as string[];
      setContextMenuTarget({
        type: 'spu',
        spu: sg.label,
        pr: parentPrKey || (prs.length === 1 ? prs[0] : undefined),
        color: colors.length === 1 ? colors[0] : undefined,
        pos: allPos,
        styles: [sg.label],
        x: e.clientX,
        y: e.clientY,
        customActions: [
          {
            key: 'filter-sub-style',
            label: tf('筛选仅看此款 ({style})', 'Filter by Style ({style})', {
              style: translateDtDynamic(sg.label, locale),
            }),
            icon: Search,
            iconColor: 'text-primary',
            onSelect: () => applyQuickSearch(sg.label),
          },
        ],
      });
    },
    [applyQuickSearch, locale, tf],
  );
  const { hoveredImage, trackImageHover, clearImageHover, handleImageMouseMove } =
    useImageHoverPreview();
  const { activeImage, openImagePreview, closeImagePreview } = useImagePreview();
  const thumbPreviewActions = useMemo<DeliveryThumbPreviewActions>(
    () => ({
      trackHover: trackImageHover,
      clearHover: clearImageHover,
      clearHoverIfMatches: (src: string, title: string) => {
        const snapshot = hoveredImage.getSnapshot();
        if (snapshot && snapshot.src === src && snapshot.title === title) {
          clearImageHover();
        }
      },
      openPreview: openImagePreview,
    }),
    [hoveredImage, trackImageHover, clearImageHover, openImagePreview],
  );

  // Keep-Alive 切出失活时清理瞬态浮层（右键菜单、推导气泡、图片预览）
  useEffect(() => {
    if (isActive) return;
    setActiveTraceId(null);
    setContextMenuTarget(null);
    clearImageHover();
    closeImagePreview();
  }, [isActive, clearImageHover, closeImagePreview]);

  const buildImagePreviewHandlers = (
    src: string | null | undefined,
    title: string,
    stopClick = true,
    enableHover = true,
  ) => {
    if (!src) return {};
    return {
      ...(enableHover
        ? {
            onMouseEnter: (e: React.MouseEvent<HTMLElement>) => trackImageHover(e, src, title),
            onMouseLeave: clearImageHover,
          }
        : {
            onMouseEnter: clearImageHover,
          }),
      onClick: stopClick
        ? (e: React.MouseEvent<HTMLElement>) => {
            e.stopPropagation();
            clearImageHover();
            openImagePreview(src, title);
          }
        : undefined,
    };
  };

  const effectiveToday = snapshotDate || today;

  const effectiveTmsStatus = tmsStatus === 'unavailable' ? 'unavailable' : 'normal';

  useEffect(() => {
    setSearchDraft(viewState.filters.search);
  }, [viewState.filters.search]);

  useEffect(() => {
    if (searchDraft === viewState.filters.search) return;
    const timer = setTimeout(() => {
      if (!isComposingRef.current) {
        setViewState((prev) => ({
          ...prev,
          filters: { ...prev.filters, search: searchDraft },
        }));
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [searchDraft, viewState.filters.search]);

  useEffect(() => {
    if (!isActive) return;
    if (purchaseDetails !== undefined) return;
    if (disableRemoteFetch || useSnapshotQuery || initialRows || !loadPurchaseDetails) return;
    if (!snapshotVersion) return;
    let cancelled = false;
    setLoadError(null);
    setFetchedPurchaseDetails(null);
    setLiveSummaryMap({});
    loadPurchaseDetails(
      snapshotVersion,
      purchaseRetry?.version === snapshotVersion ? purchaseRetry.attempt : 0,
    )
      .then((res) => {
        if (cancelled) return;
        const details = res?.purchaseDetails ?? [];
        setFetchedPurchaseDetails(details);
        const nextMap: Record<string, Table5APurchaseSummaryItem> = {};
        for (const item of res?.purchaseSummary ?? []) {
          if (item.sku) {
            nextMap[String(item.sku).trim().toUpperCase()] = item;
          }
        }
        setLiveSummaryMap(nextMap);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error
            ? tdStatic(err.message)
            : tStatic('加载表 5B 采购明细失败', 'Failed to load Table 5B purchase details'),
        );
        setFetchedPurchaseDetails([]);
        setLiveSummaryMap({});
      });
    return () => {
      cancelled = true;
    };
  }, [
    isActive,
    disableRemoteFetch,
    initialRows,
    purchaseDetails,
    loadPurchaseDetails,
    purchaseRetry,
    snapshotVersion,
    useSnapshotQuery,
  ]);

  const effectivePurchaseSummaryBySku = useMemo(
    () => ({
      ...liveSummaryMap,
      ...Object.fromEntries([
        ...[...remoteGroups.values()].flatMap(({ result }) => result?.purchaseSummary ?? []),
        ...(remoteTopic?.data?.purchaseSummary ?? []),
        ...drawerSummaryOverride,
      ].map((item) => [String(item.sku).trim().toUpperCase(), item])),
      ...(purchaseSummaryBySku ?? {}),
    }),
    [drawerSummaryOverride, liveSummaryMap, purchaseSummaryBySku, remoteGroups, remoteTopic],
  );

  const liveBuilt = useMemo(() => {
    if (initialRows || remoteQueryEnabled) return null;
    const sourceDetails = purchaseDetails !== undefined ? purchaseDetails : fetchedPurchaseDetails;
    if (sourceDetails === null) return null;
    if (sourceDetails.length === 0) {
      return {
        rows: [] as DeliveryTrackingNormalizedRow[],
        styleImages: {} as Record<string, string>,
        colorImages: {} as Record<string, string>,
      };
    }
    const summaryList = Object.values(effectivePurchaseSummaryBySku);
    return buildDeliveryTrackingFromTable5B({
      purchaseDetails: sourceDetails,
      allSheetItems: allSheetItems ?? null,
      purchaseSummary: summaryList.length > 0 ? summaryList : null,
      today: effectiveToday,
    });
  }, [
    initialRows,
    purchaseDetails,
    fetchedPurchaseDetails,
    effectivePurchaseSummaryBySku,
    allSheetItems,
    effectiveToday,
    remoteQueryEnabled,
  ]);

  const emptyImageMap = useMemo<Record<string, string>>(() => ({}), []);
  const liveRows = liveBuilt?.rows ?? null;
  const liveStyleImages = liveBuilt?.styleImages ?? emptyImageMap;
  const liveColorImages = liveBuilt?.colorImages ?? emptyImageMap;
  const isLoadingPipeline =
    (remoteQueryEnabled ? remote.isInitialLoading : liveRows === null && !initialRows && !loadError) &&
    !(snapshotError && !snapshotVersion);
  const pipelineLoadingMessage = snapshotVersion || purchaseDetails !== undefined
    ? t('正在读取采购生产明细…', 'Loading purchase & production details…')
    : t('正在准备货期跟踪数据…', 'Preparing delivery tracking data…');

  const localRows = useMemo(() => {
    if (!initialRows) {
      return liveRows ?? [];
    }
    if (initialRows.length === 0) return initialRows;
    const summaryList = Object.values(effectivePurchaseSummaryBySku);
    const hasCallerSummary = Object.keys(purchaseSummaryBySku ?? {}).length > 0;
    if (hasCallerSummary && summaryList.length > 0) {
      return applyDeliveryTrackingFifoDeduction(initialRows, summaryList);
    }
    const needsHydration = initialRows.some(
      (r) =>
        !isDeductionTraceCurrent(r.deductionTrace) ||
        r.deductionTrace?.ineligibleReason === '待批量FIFO重算',
    );
    return needsHydration
      ? applyDeliveryTrackingFifoDeduction(initialRows, summaryList.length > 0 ? summaryList : null)
      : initialRows;
  }, [initialRows, liveRows, effectivePurchaseSummaryBySku, purchaseSummaryBySku]);

  const activeRows = useMemo(() => {
    if (!remoteQueryEnabled) return localRows;
    const byId = new Map<string, DeliveryTrackingNormalizedRow>();
    for (const row of [
      ...[...remoteGroups.values()].flatMap(({ result }) => result?.rows ?? []),
      ...(remoteTopic?.data?.rows ?? []),
      ...drawerRowsOverride,
    ]) byId.set(String(row.id), row);
    return [...byId.values()];
  }, [drawerRowsOverride, localRows, remoteGroups, remoteQueryEnabled, remoteTopic]);

  const skuPoRowsMap = useMemo(() => {
    const map = new Map<string, DeliveryTrackingNormalizedRow[]>();
    for (const r of activeRows) {
      if (!r.sku) continue;
      const k = String(r.sku).trim();
      if (!k) continue;
      let list = map.get(k);
      if (!list) {
        list = [];
        map.set(k, list);
      }
      list.push(r);
    }
    return map;
  }, [activeRows]);

  const sheetImageMaps = useMemo(
    () => (remoteQueryEnabled && allSheetItems?.length ? extractDeliveryTrackingSheetImages(allSheetItems) : null),
    [allSheetItems, remoteQueryEnabled],
  );

  const styleImages = useMemo(
    () => ({
      ...(sheetImageMaps?.styleImages ?? {}),
      ...liveStyleImages,
      ...(initialStyleImages ?? {}),
    }),
    [sheetImageMaps, liveStyleImages, initialStyleImages],
  );

  const colorImages = useMemo(
    () => ({
      ...(sheetImageMaps?.colorImages ?? {}),
      ...liveColorImages,
      ...(initialColorImages ?? {}),
    }),
    [sheetImageMaps, liveColorImages, initialColorImages],
  );

  const colorImageIndex = useMemo(
    () => buildColorImageLookupIndex(colorImages),
    [colorImages],
  );

  const effectiveTmsBySku = useMemo(
    () => ({
      ...(initialRows ? DELIVERY_TRACKING_DEMO_TMS_BY_SKU : {}),
      ...(tmsBySku ?? {}),
    }),
    [initialRows, tmsBySku],
  );

  const baseScopedRows = useMemo(
    () => remoteQueryEnabled ? remoteTopic?.data?.rows ?? [] : selectDeliveryTrackingScope(localRows, query, true),
    [localRows, query, remoteQueryEnabled, remoteTopic],
  );

  const scopedRows = useMemo(
    () => remoteQueryEnabled
      ? selectDeliveryTrackingRows(remoteTopic?.data?.rows ?? [], { topic: query.filters.topic })
      : selectDeliveryTrackingScope(localRows, query),
    [localRows, query, remoteQueryEnabled, remoteTopic],
  );

  const { scopedSummary, viewTabCounts, topicCounts } = useMemo(
    () => remote.page?.scope ?? summarizeDeliveryTrackingScope(scopedRows, baseScopedRows),
    [baseScopedRows, remote.page, scopedRows],
  );
  const renderedView = remoteQueryEnabled ? remote.displayedQuery.view : viewState.view;
  const scopedGroups = useMemo(
    () => remoteQueryEnabled ? [] : groupDeliveryTrackingRows(scopedRows, viewState.view),
    [remoteQueryEnabled, scopedRows, viewState.view],
  );

  const baseScopedGroups = useMemo(() => {
    if (remoteQueryEnabled) return [];
    if (viewState.filters.topic === 'all') {
      return scopedGroups;
    }
    return groupDeliveryTrackingRows(baseScopedRows, viewState.view);
  }, [viewState.filters.topic, viewState.view, scopedGroups, baseScopedRows, remoteQueryEnabled]);

  const baseGroupByKey = useMemo(() => {
    const map = new Map<string, DeliveryTrackingGroupItem>();
    for (const bg of baseScopedGroups) {
      map.set(bg.key, bg);
    }
    return map;
  }, [baseScopedGroups]);

  const expandedSet = useMemo(() => new Set(viewState.expandedKeys), [viewState.expandedKeys]);

  const { factoryOptions, categoryCounts, periodCounts } = useMemo(
    () => (remoteQueryEnabled ? remote.population : null) ?? summarizeDeliveryTrackingPopulation(localRows),
    [localRows, remote.population, remoteQueryEnabled],
  );

  const currentGroups = useMemo(
    () => sortDeliveryTrackingGroups(scopedGroups, viewState.sort),
    [scopedGroups, viewState.sort],
  );

  const visibleGroups = useMemo(() => {
    if (remoteQueryEnabled) return remote.page?.groups.map(({ header }) => header) ?? [];
    return currentGroups.map((group) => summarizeDeliveryTrackingGroup(group, viewState.view));
  }, [currentGroups, remote.page, remoteQueryEnabled, viewState.view]);

  const exactTotalGroupCount = remoteQueryEnabled
    ? (remote.exactPage?.totalGroups ?? 0)
    : currentGroups.length;
  const totalGroupCount = remoteQueryEnabled
    ? (remote.page?.totalGroups ?? 0)
    : currentGroups.length;
  totalGroupsRef.current = exactTotalGroupCount;

  const loadedRemoteGroupCount = remote.exactPage?.groups.length ?? 0;
  loadedRemoteGroupCountRef.current = loadedRemoteGroupCount;
  const autoTargetGroupCount = Math.min(exactTotalGroupCount, AUTO_LOAD_REMOTE_GROUP_CAP);
  const syncTargetLimit = Math.max(autoTargetGroupCount, loadedRemoteGroupCount);
  useEffect(() => {
    if (
      !remoteQueryEnabled ||
      !isActive ||
      remote.error ||
      loadedRemoteGroupCount <= 0 ||
      syncTargetLimit <= 0
    ) {
      return;
    }
    if (visibleGroupLimit < syncTargetLimit) {
      setVisibleGroupLimit(syncTargetLimit);
    }
  }, [
    isActive,
    loadedRemoteGroupCount,
    remote.error,
    remoteQueryEnabled,
    setVisibleGroupLimit,
    syncTargetLimit,
    visibleGroupLimit,
  ]);

  const isAutoLoadingRemote =
    remoteQueryEnabled &&
    Boolean(remote.exactPage) &&
    !remote.error &&
    visibleGroups.length > 0 &&
    visibleGroups.length < autoTargetGroupCount;
  const pendingRemotePlaceholderCount = isAutoLoadingRemote
    ? autoTargetGroupCount - visibleGroups.length
    : 0;

  const baseHeaders = useMemo(() => {
    if (remoteQueryEnabled) {
      return new Map(remote.page?.groups.flatMap(({ header, baseHeader }) =>
        baseHeader ? [[header.key, baseHeader] as const] : []));
    }
    const headers = new Map<string, DeliveryTrackingGroupHeader>();
    if (viewState.filters.topic === 'all') return headers;
    for (const header of visibleGroups) {
      const baseGroup = baseGroupByKey.get(header.key);
      if (baseGroup) headers.set(header.key, summarizeDeliveryTrackingGroup(baseGroup, viewState.view));
    }
    return headers;
  }, [baseGroupByKey, remote.page, remoteQueryEnabled, viewState.filters.topic, viewState.view, visibleGroups]);

  const factoryPopoverOptions = useMemo(
    () => [
      {
        key: 'all',
        label: t('全部工厂', 'All Plants'),
        shortLabel: t('全部', 'All'),
        count: periodCounts.total,
      },
      ...factoryOptions.map((item) => {
        const displayLabel = translateDtDynamic(item.label, locale);
        return {
          key: item.label,
          label: displayLabel,
          shortLabel: displayLabel,
          count: item.count,
        };
      }),
    ],
    [factoryOptions, locale, periodCounts.total, t],
  );

  const categoryPopoverOptions = useMemo(
    () => [
      {
        key: 'all',
        label: t('全部分类', 'All Categories'),
        shortLabel: t('全部', 'All'),
        count: periodCounts.total,
      },
      {
        key: '老品采购',
        label: t('老品', 'Core Styles'),
        shortLabel: t('老品', 'Core'),
        count: categoryCounts['老品采购'] || 0,
      },
      {
        key: '新品采购',
        label: t('新品', 'New Styles'),
        shortLabel: t('新品', 'New'),
        count: categoryCounts['新品采购'] || 0,
      },
      {
        key: '直采',
        label: t('快采/直采', 'Quick / Direct'),
        shortLabel: t('快采/直采', 'Direct'),
        count: categoryCounts['直采'] || 0,
      },
      ...(categoryCounts['其他'] > 0
        ? [
            {
              key: '其他',
              label: t('其他', 'Other'),
              shortLabel: t('其他', 'Other'),
              count: categoryCounts['其他'],
            },
          ]
        : []),
    ],
    [categoryCounts, periodCounts.total, t],
  );

  const tableRowMetricsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeGroupRowMetrics>>();
    if (renderedView === 'style' && viewState.stylePresentation !== 'table') {
      return map;
    }
    for (const g of visibleGroups) {
      map.set(g.key, computeGroupRowMetrics(g, renderedView, styleImages, locale));
    }
    return map;
  }, [visibleGroups, renderedView, viewState.stylePresentation, styleImages, locale]);

  const receiptPopoverOptions = useMemo(
    () => [
      {
        key: 'all',
        label: t('全部收货状态', 'All Receiving Status'),
        shortLabel: t('全部收货状态', 'All'),
      },
      { key: '未收', label: td('未收'), shortLabel: td('未收') },
      { key: '部分收货', label: td('部分收货'), shortLabel: td('部分收货') },
      { key: '全部收货', label: td('全部收货'), shortLabel: td('全部收货') },
      { key: '超收待核', label: td('超收待核'), shortLabel: td('超收待核') },
    ],
    [t, td],
  );

  const sortPopoverOptions = useMemo(
    () => [
      { key: 'risk', label: t('按风险优先排序', 'Risk Priority'), shortLabel: t('风险优先', 'Risk') },
      { key: 'inTransit', label: t('按生产待分配降序', 'Prod Awaiting (Desc)'), shortLabel: t('待分配降序', 'Awaiting') },
      { key: 'purchase', label: t('按采购数量降序', 'Ordered Qty (Desc)'), shortLabel: t('采购降序', 'Ordered') },
      { key: 'passed', label: t('按合格待分配降序', 'Passed Awaiting (Desc)'), shortLabel: t('合格待分配', 'Passed') },
      { key: 'lead', label: t('按最高实际货期降序', 'Max Actual Lead (Desc)'), shortLabel: t('实际货期', 'Lead Days') },
    ],
    [t],
  );

  const periodOptions = useMemo(
    () => [
      {
        key: 'recent' as const,
        label: t('近期订单（120天内）', 'Recent Orders (≤120d)'),
        shortLabel: t('近期订单', 'Recent'),
        count: periodCounts.recent,
      },
      {
        key: 'past' as const,
        label: t('往期订单（120天前）', 'Past Orders (>120d)'),
        shortLabel: t('往期订单', 'Past'),
        count: periodCounts.past,
      },
      {
        key: 'all' as const,
        label: t('全部订单', 'All Orders'),
        shortLabel: t('全部订单', 'All'),
        count: periodCounts.total,
      },
      ...(periodCounts.anomaly > 0
        ? [
            {
              key: 'anomaly' as const,
              label: t('日期异常', 'Date Errors'),
              shortLabel: t('日期异常', 'Date Err'),
              count: periodCounts.anomaly,
            },
          ]
        : []),
    ],
    [periodCounts, t],
  );

  const hasAdvancedActive =
    viewState.filters.receipt !== 'all' ||
    viewState.filters.topic !== 'all';

  const activeFilterCount =
    (viewState.filters.search !== '' ? 1 : 0) +
    (viewState.filters.factory !== 'all' ? 1 : 0) +
    (viewState.filters.group !== 'all' ? 1 : 0) +
    (viewState.filters.period !== 'recent' ? 1 : 0) +
    (viewState.filters.receipt !== 'all' ? 1 : 0) +
    (viewState.filters.topic !== 'all' ? 1 : 0);

  const hasActiveFilters = activeFilterCount > 0;

  const mobileSecondaryFilterCount =
    (viewState.filters.factory !== 'all' ? 1 : 0) +
    (viewState.filters.group !== 'all' ? 1 : 0) +
    (viewState.filters.receipt !== 'all' ? 1 : 0) +
    (viewState.filters.topic !== 'all' ? 1 : 0);

  const handleSetFilter = <K extends keyof DeliveryTrackingFilterState>(
    key: K,
    value: DeliveryTrackingFilterState[K],
  ) => {
    setViewState((prev) => ({
      ...prev,
      filters: {
        ...prev.filters,
        [key]: value,
      },
    }));
  };

  const handleResetFilters = () => {
    setSearchDraft('');
    onSearchCleared?.();
    setAdvancedOpen(false);
    setViewState((prev) => ({
      ...prev,
      filters: { ...DEFAULT_DELIVERY_TRACKING_FILTERS },
      prScope: null,
      styleScope: null,
    }));
  };

  const resolveScrollContainer = useCallback((el: HTMLElement | null) => {
    if (typeof window === 'undefined') return null;
    const pageEl = containerRef.current;
    if (
      pageEl &&
      pageEl.scrollHeight > pageEl.clientHeight + 4
    ) {
      const oy = window.getComputedStyle(pageEl).overflowY;
      if (oy === 'auto' || oy === 'scroll') return pageEl;
    }
    let cur: HTMLElement | null = el?.parentElement ?? null;
    while (cur) {
      if (cur.scrollHeight > cur.clientHeight + 4) {
        const oy = window.getComputedStyle(cur).overflowY;
        if (oy === 'auto' || oy === 'scroll') return cur;
      }
      cur = cur.parentElement;
    }
    return null;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !remoteQueryEnabled) return;
    const onAncestorScroll = () => {
      if (totalGroupsRef.current <= AUTO_LOAD_REMOTE_GROUP_CAP) return;
      const pageEl = containerRef.current;
      if (!pageEl) return;
      if (pageEl.scrollHeight > pageEl.clientHeight + 4) {
        const oy = window.getComputedStyle(pageEl).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && pageEl.scrollTop > 0) return;
      }
      const root = resolveScrollContainer(pageEl);
      const nearBottom = root
        ? root.scrollHeight - (root.scrollTop + root.clientHeight) < 320
        : document.documentElement.scrollHeight -
            (window.scrollY + window.innerHeight) <
          320;
      if (nearBottom) {
        appendNextBatch();
      }
    };
    window.addEventListener('scroll', onAncestorScroll, true);
    return () => window.removeEventListener('scroll', onAncestorScroll, true);
  }, [appendNextBatch, remoteQueryEnabled, resolveScrollContainer]);

  const findGroupAnchorNode = (key: string): HTMLElement | null => {
    if (typeof document === 'undefined') return null;
    const root: ParentNode = containerRef.current ?? document;
    const candidates = root.querySelectorAll<HTMLElement>(
      '[data-table-group], [data-style-card]',
    );
    for (let i = 0; i < candidates.length; i += 1) {
      const node = candidates[i];
      if (
        node.dataset.tableGroup === key ||
        node.dataset.styleCard === key
      ) {
        return node;
      }
    }
    return null;
  };

  const handleToggleExpand = (key: string, anchorEl?: HTMLElement | null) => {
    const isCurrentlyExpanded = expandedSet.has(key);
    const anchorNode =
      anchorEl?.closest<HTMLElement>('[data-table-group], [data-style-card]') ??
      findGroupAnchorNode(key);
    const beforeTop = anchorNode ? anchorNode.getBoundingClientRect().top : null;

    setViewState((prev) => {
      const exists = prev.expandedKeys.includes(key);
      return {
        ...prev,
        expandedKeys: exists
          ? prev.expandedKeys.filter((k) => k !== key)
          : [...prev.expandedKeys, key],
      };
    });

    if (typeof window === 'undefined' || typeof requestAnimationFrame === 'undefined') {
      return;
    }

    requestAnimationFrame(() => {
      const targetEl = findGroupAnchorNode(key) ?? anchorNode;
      if (!targetEl) return;

      const scrollRoot = resolveScrollContainer(targetEl);
      const pageEl = containerRef.current;
      const isPinned = (el: Element | null | undefined) => {
        if (!el || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
          return true;
        }
        const pos = window.getComputedStyle(el).position;
        return pos === 'sticky' || pos === 'fixed';
      };
      const tabHeadEl = pageEl?.querySelector('.dt-view-panel > .card-head') ?? null;
      const consoleEl = consoleRef.current;
      const consoleH =
        consoleEl && isPinned(consoleEl)
          ? Math.ceil(consoleEl.getBoundingClientRect().height)
          : 0;
      const tabHeadH =
        tabHeadEl && isPinned(tabHeadEl)
          ? Math.ceil(tabHeadEl.getBoundingClientRect().height)
          : 0;
      const rootTop = scrollRoot ? scrollRoot.getBoundingClientRect().top : 0;
      const stickyOffset = consoleH + Math.ceil(tabHeadH) + 8;
      const safeTop = rootTop + stickyOffset;
      const currentTop = targetEl.getBoundingClientRect().top;

      if (!isCurrentlyExpanded) {
        const delta = currentTop - safeTop;
        if (delta < -4 || delta > 120) {
          if (scrollRoot) {
            const nextTop = Math.max(0, scrollRoot.scrollTop + delta);
            if (typeof scrollRoot.scrollTo === 'function') {
              scrollRoot.scrollTo({ top: nextTop, behavior: 'smooth' });
            } else {
              scrollRoot.scrollTop = nextTop;
            }
          } else if (typeof window.scrollBy === 'function') {
            window.scrollBy({ top: delta, behavior: 'smooth' });
          }
        }
      } else if (beforeTop !== null) {
        const diff = currentTop - beforeTop;
        if (Math.abs(diff) > 16 || currentTop < safeTop) {
          const adjust = currentTop < safeTop ? currentTop - safeTop : diff;
          if (scrollRoot) {
            scrollRoot.scrollTop = Math.max(0, scrollRoot.scrollTop + adjust);
          } else if (typeof window.scrollBy === 'function') {
            window.scrollBy(0, adjust);
          }
        }
      }
    });
  };

  const handleToggleFactorySubMode = (factoryKey: string, mode: 'style' | 'pr') => {
    setFactorySubModeMap((prev) => ({
      ...prev,
      [factoryKey]: mode,
    }));
  };

  const handleSelectSubStyle = (
    groupKey: string,
    styleKey: string,
    cardEl?: HTMLElement | null,
  ) => {
    setSelectedSubStyleMap((prev) => ({
      ...prev,
      [groupKey]: styleKey,
    }));
    centerCardInHorizontalRail(cardEl, '.sub-style-cards-grid.is-rail');
    // 若处于平铺网格模式，选中后自动平滑滚动到明细，消除用户往下滚动的负担
    if (subStyleLayoutMap[groupKey] === 'grid') {
      setTimeout(() => {
        const detailEl = document.querySelector(
          `[data-pr-expanded="${groupKey}"] .sub-style-nested-wrap, [data-factory-expanded="${groupKey}"] .sub-style-nested-wrap`,
        );
        if (detailEl) {
          detailEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 50);
    }
  };

  const handleSelectSubPr = (
    factoryKey: string,
    prKey: string,
    cardEl?: HTMLElement | null,
  ) => {
    setSelectedSubPrMap((prev) => ({
      ...prev,
      [factoryKey]: prKey,
    }));
    centerCardInHorizontalRail(cardEl, '.sub-pr-cards-grid.is-rail');
  };

  const handleSelectColor = (
    styleKey: string,
    colorKey: string,
    cardEl?: HTMLElement | null,
  ) => {
    setViewState((prev) => {
      const current = prev.selectedColors[styleKey] || 'all';
      const nextColor = current === colorKey ? 'all' : colorKey;
      return {
        ...prev,
        selectedColors: {
          ...prev.selectedColors,
          [styleKey]: nextColor,
        },
      };
    });
    centerCardInHorizontalRail(cardEl, '.color-cards-grid');
  };

  const openRowsDrawer = (
    targetRows: readonly DeliveryTrackingNormalizedRow[],
    title: string,
    preferredRowId?: string,
  ) => {
    if (!targetRows.length) return;
    const rowIds = targetRows.map((r) => String(r.id));
    const selectedRowId =
      preferredRowId && rowIds.includes(preferredRowId) ? preferredRowId : rowIds[0];
    setDrawerState({
      kind: 'rows',
      title,
      rowIds,
      selectedRowId,
    });
  };

  const openSkuRowDrawer = (row: DeliveryTrackingNormalizedRow) => {
    const skuLabel = row.sku || row.po || row.id;
    const titleText = tfStatic(
      '{sku} · SKU 采购与三阶段对照',
      '{sku} · SKU PO & 3-Stage Trace',
      { sku: skuLabel },
    );
    if (stableResolvedVersion && row.sku) {
      drawerRequestRef.current?.abort();
      const abort = new AbortController();
      drawerRequestRef.current = abort;
      void fetchDeliveryTrackingRows(stableResolvedVersion, displayedQuery, { kind: 'sku', sku: row.sku }, abort.signal)
        .then(({ rows, purchaseSummary }) => {
          if (abort.signal.aborted) return;
          setDrawerRowsOverride(rows);
          setDrawerSummaryOverride(purchaseSummary ?? []);
          openRowsDrawer(rows.length ? rows : [row], titleText, String(row.id));
        })
        .catch(() => {
          if (!abort.signal.aborted) {
            toast.error(tStatic('SKU 货期明细读取失败，请重试。', 'Failed to load SKU tracking rows. Please retry.'));
          }
        });
      return;
    }
    const sameSkuRows = row.sku
      ? activeRows.filter((r) => r.sku === row.sku)
      : [row];
    openRowsDrawer(
      sameSkuRows.length ? sameSkuRows : [row],
      titleText,
      String(row.id),
    );
  };

  const getGroupDetails = (header: DeliveryTrackingGroupHeader): DeliveryTrackingGroupItem | undefined => {
    if (!remoteQueryEnabled) return baseGroupByKey.get(header.key);
    const result = remoteGroups.get(header.key)?.result;
    return result ? { ...header, rows: result.rows } : undefined;
  };

  const openGroupDrawer = (header: DeliveryTrackingGroupHeader) => {
    const title = tfStatic(
      '{label} · 源行明细 ({count}条)',
      '{label} · Source Rows ({count})',
      { label: translateDtDynamic(header.label, locale), count: header.summary.rowCount },
      locale,
    );
    const details = getGroupDetails(header);
    if (details) {
      openRowsDrawer(details.rows, title);
      return;
    }
    if (!stableResolvedVersion) return;
    drawerRequestRef.current?.abort();
    const abort = new AbortController();
    drawerRequestRef.current = abort;
    void fetchDeliveryTrackingRows(stableResolvedVersion, displayedQuery, { kind: 'group', key: header.key }, abort.signal)
      .then(({ rows, purchaseSummary }) => {
        if (abort.signal.aborted) return;
        setDrawerRowsOverride(rows);
        setDrawerSummaryOverride(purchaseSummary ?? []);
        openRowsDrawer(rows, title);
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          toast.error(tStatic('分组明细读取失败，请重试。', 'Failed to load group details. Please retry.'));
        }
      });
  };

  const handleExportCsv = async (kind: 'groups' | 'details') => {
    if (exporting || (remoteQueryEnabled && !exactResolvedVersion)) return;
    setExporting(true);
    try {
      const rows = exactResolvedVersion
        ? (await fetchDeliveryTrackingRows(exactResolvedVersion, query, { kind: 'scope' })).rows
        : scopedRows;
      if (kind === 'groups') {
        const groups = exactResolvedVersion ? sortDeliveryTrackingGroups(groupDeliveryTrackingRows(rows, query.view), query.sort) : currentGroups;
        const csv = buildDeliveryTrackingGroupsCsv(groups, query.view, locale);
        triggerCsvDownload(
          tfStatic(
            '货期跟踪-{view}-分组汇总-{date}.csv',
            'delivery-tracking-{view}-groups-{date}.csv',
            { view: query.view, date: effectiveToday },
            locale,
          ),
          csv,
        );
      } else {
        triggerCsvDownload(
          tfStatic(
            '货期跟踪-采购明细-{date}.csv',
            'delivery-tracking-details-{date}.csv',
            { date: effectiveToday },
            locale,
          ),
          buildDeliveryTrackingDetailsCsv(rows, locale),
        );
      }
    } catch {
      toast.error(tStatic('导出数据读取失败，请重试。', 'Failed to load data for export. Please retry.'));
    } finally {
      setExporting(false);
    }
  };

  const clearImageHoverRef = useRef(clearImageHover);
  clearImageHoverRef.current = clearImageHover;
  const stableClearImageHover = useCallback(() => {
    clearImageHoverRef.current();
  }, []);

  const handleToggleExpandRef = useRef(handleToggleExpand);
  handleToggleExpandRef.current = handleToggleExpand;
  const stableToggleExpand = useCallback((key: string, anchorEl?: HTMLElement | null) => {
    handleToggleExpandRef.current(key, anchorEl);
  }, []);

  const openGroupDrawerRef = useRef(openGroupDrawer);
  openGroupDrawerRef.current = openGroupDrawer;
  const stableOpenGroupDrawer = useCallback((header: DeliveryTrackingGroupHeader) => {
    openGroupDrawerRef.current(header);
  }, []);

  const handlePosterContextMenu = useCallback(
    (e: MouseEvent<HTMLElement>, styleLabel: string, pos: readonly string[]) => {
      setContextMenuTarget({
        type: 'spu',
        spu: styleLabel,
        pos: [...pos],
        styles: [styleLabel],
        x: e.clientX,
        y: e.clientY,
        customActions: [
          {
            key: 'filter-poster-style',
            label: tf('筛选仅看此款 ({style})', 'Filter by Style ({style})', {
              style: translateDtDynamic(styleLabel, locale),
            }),
            icon: Search,
            iconColor: 'text-primary',
            onSelect: () => applyQuickSearch(styleLabel),
          },
        ],
      });
    },
    [applyQuickSearch, locale, tf],
  );

  const renderRiskBadges = useCallback(
    (r: ReturnType<typeof getGroupRiskCount>, rowCount: number, maxCount: number) =>
      renderRiskBadgesContent(r, rowCount, maxCount, stableClearImageHover, locale),
    [locale, stableClearImageHover],
  );

  const renderColorExpandedSection = (group: DeliveryTrackingGroupItem, isNested = false) => {
    const colorCards = buildColorSubCardsForStyleGroup(
      group,
      styleImages,
      colorImages,
      colorImageIndex,
    );
    const selectedColor = viewState.selectedColors[group.key] || 'all';
    const filteredRows = filterStyleRowsBySelectedColor(group.rows, selectedColor);

    const maxColorPurchase = Math.max(
      1,
      ...colorCards.map((cc) => cc.summary.quantities.purchase.knownSum ?? 0),
    );
    const sizeChartEntries = buildAggregatedSizeChartEntries(
      filteredRows,
      selectedColor,
      locale,
    );
    const maxSizePurchase = Math.max(
      1,
      ...sizeChartEntries.map((entry) => entry.summary.quantities.purchase.knownSum ?? 0),
    );

    return (
      <div className="spu-expanded-detail-section" data-style-expanded={group.key}>
        <div className="expanded-section-header">
          <div className="expanded-section-title">
            <span>
              <CopyableCode
                code={group.label}
                label={t('款号', 'Style')}
                className="spu-code-copy-btn"
                textClassName="mono"
                inline
              />{' '}
              · {t('颜色大图卡与尺码 SKU 明细', 'Color Cards & Size SKU Details')}
            </span>
            <span className="dt-badge accent">
              {tf('{count} 色', '{count} colors', { count: colorCards.length })}
            </span>
            <span className="dt-badge">
              {tf('{count} 个 SKU', '{count} SKUs', { count: group.summary.skuCount })}
            </span>
            {selectedColor !== 'all' && (
              <span className="dt-badge blue">
                {tf('当前筛选：{color}', 'Color: {color}', {
                  color: translateDtDynamic(selectedColor, locale),
                })}
              </span>
            )}
          </div>
          <div className="spu-v2-card-actions">
            {selectedColor !== 'all' && (
              <button
                type="button"
                className="mini-btn"
                onClick={() => handleSelectColor(group.key, 'all')}
              >
                {tf('显示全部颜色 ({count})', 'Show All Colors ({count})', {
                  count: group.rows.length,
                })}
              </button>
            )}
            {!isNested && (
              <button
                type="button"
                className="mini-btn"
                onClick={(e) => handleToggleExpand(group.key, e.currentTarget)}
              >
                {t('收起款明细', 'Collapse Style')}
              </button>
            )}
          </div>
        </div>

        <div className="dt-style-expanded-layout">
          <div className="dt-style-expanded-left">
            <div className="spu-color-cards-container">
              <div className="color-cards-grid">
                {colorCards.map((cc) => {
                  const isSelected = selectedColor === cc.key || selectedColor === cc.color;
                  const ccRecvNet = cc.summary.receiveProgressNet;
                  const displayColor = translateDtDynamic(cc.color, locale);
                  const displayStyle = translateDtDynamic(group.label, locale);
                  const previewTitle = `${displayStyle} · ${displayColor}`;
                  return (
                    <div
                      key={cc.key}
                      role="button"
                      tabIndex={0}
                      className={`color-sub-card ${isSelected ? 'is-selected' : ''}`}
                      data-color-card={cc.key}
                      onClick={(e) => handleSelectColor(group.key, cc.key, e.currentTarget)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectColor(group.key, cc.key, e.currentTarget);
                        }
                      }}
                    >
                      <div className="color-sub-card-top">
                        <DeliveryThumbImage
                          src={cc.imgSrc}
                          alt={`${displayStyle}-${displayColor}`}
                          className="color-sub-thumb"
                          previewTitle={previewTitle}
                          fallbackText={displayColor}
                          fallbackTitle={`${displayStyle} · ${displayColor}`}
                          eager
                          preview={thumbPreviewActions}
                        />
                        <div className="color-sub-info">
                          <div className="color-sub-name">
                            <span
                              className="color-swatch-dot"
                              style={{ background: cc.swatchHex }}
                            />
                            <span>{displayColor}</span>
                            {isSelected && (
                              <span className="dt-badge accent">{t('已选', 'Selected')}</span>
                            )}
                          </div>
                          <div className="color-sub-meta">
                            {tf('{skus} 个 SKU · {rows} 条生产行', '{skus} SKUs · {rows} rows', {
                              skus: cc.skuCount,
                              rows: cc.rowCount,
                            })}
                          </div>
                        </div>
                      </div>

                      <MiniCardPipelineProgress
                        recvRatio={ccRecvNet.ratio}
                        recvOver100={ccRecvNet.over100}
                        passedAwaitingRatio={cc.summary.netQuantities.passedAwaitingRatio}
                        passedAwaitingSum={cc.summary.netQuantities.passedAwaiting.sum}
                        inProductionRatio={cc.summary.netQuantities.inProductionRatio}
                        prodAwaitRatio={cc.summary.netQuantities.productionAwaitingRatio}
                      />

                      <MiniCardNetMetrics
                        summary={cc.summary}
                        traceTitle={tf(
                          '{color} · 净待分配与占用扣减溯源',
                          '{color} · Net Awaiting & Deduction Trace',
                          { color: displayColor },
                        )}
                        variant="color"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="dt-style-sku-table-scroll-container">
              <div className="spu-v2-detail-table-wrap">
                <table className="spu-v2-detail-table">
                  <thead>
                    <tr>
                      <th>{t('颜色 / 尺码 / SKU', 'Color / Size / SKU')}</th>
                      <th>{t('PR / PO / 工厂', 'PR / PO / Plant')}</th>
                      <th>{t('采购分类 / 单位', 'Category / Unit')}</th>
                      <th>
                        {t('下单 / 生产中 / 生产待分配', 'Ordered / In Prod / Prod Awaiting')}
                      </th>
                      <th>{t('收货进度', 'Recv Progress')}</th>
                      <th>{t('承诺结束 / 实际结束', 'Promise / Actual End')}</th>
                      <th>{t('交期与超阈值', 'Lead & Threshold')}</th>
                      <th>{t('齐料 / 异常与PMC反馈', 'Material / Events & PMC')}</th>
                      <th>{t('操作', 'Action')}</th>
                    </tr>
                  </thead>
                <tbody>
                  {filteredRows.map((row) => {
                    const rowColorImg =
                      String(row.colorImageUrl ?? '').trim() ||
                      resolveColorScopedImage(
                        row.style || group.label,
                        row.color,
                        colorImageIndex,
                        [row],
                        styleImages,
                      );
                    const purchaseVal =
                      row.qty.purchase.state === 'ok' &&
                      row.qty.purchase.value !== null &&
                      row.qty.purchase.value > 0
                        ? row.qty.purchase.value
                        : null;
                    const rowInProdRatio =
                      purchaseVal !== null &&
                      row.inProductionQty !== null &&
                      row.inProductionQty >= 0
                        ? row.inProductionQty / purchaseVal
                        : null;
                    const rowPassedAwaitRatio =
                      purchaseVal !== null &&
                      row.passedAwaitingQty !== null &&
                      row.passedAwaitingQty >= 0
                        ? row.passedAwaitingQty / purchaseVal
                        : null;
                    const rowProdAwaitRatio =
                      purchaseVal !== null &&
                      row.productionAwaitingQty !== null &&
                      row.productionAwaitingQty >= 0
                        ? row.productionAwaitingQty / purchaseVal
                        : null;
                    const rowRecvNet = calculateDeliveryTrackingReceiveProgressNet([row]);
                    const rowSegments = computePipelineSegments(
                      rowRecvNet.ratio,
                      rowPassedAwaitRatio,
                      rowInProdRatio,
                    );
                    const rowRawRecv =
                      row.qty.received.state === 'ok' && row.qty.received.value !== null
                        ? row.qty.received.value
                        : 0;
                    const rowReceiveBreakdown: DeductionReceiveBreakdown = {
                      received: rowRawRecv,
                      allocatedToShip: row.deductedOccupiedQty,
                      purchase:
                        row.qty.purchase.state === 'ok' ? row.qty.purchase.value : null,
                      ratio: rowRecvNet.ratio,
                      over100: rowRecvNet.over100,
                    };
                    const displayColor = row.color
                      ? translateDtDynamic(row.color, locale)
                      : t('未知颜色', 'Unknown Color');
                    const displaySize = row.size
                      ? translateDtDynamic(row.size, locale)
                      : t('未知尺码', 'Unknown Size');
                    const rowPreviewTitle = `${translateDtDynamic(row.style || group.label, locale)} · ${row.color ? translateDtDynamic(row.color, locale) : ''} · ${row.sku || ''}`;

                    const skuKey = row.sku ? String(row.sku).trim() : '';
                    const sameSkuRows = skuKey ? skuPoRowsMap.get(skuKey) : undefined;
                    const poRows = sameSkuRows && sameSkuRows.length > 0 ? sameSkuRows : [row];
                    const poCount = row.sku ? poRows.length : row.po ? 1 : 0;
                    const distinctPos = [...new Set(poRows.map((r) => r.po).filter(Boolean))];
                    const poTooltip =
                      distinctPos.length > 0
                        ? tf(
                            '该 SKU 共有 {count} 条采购源行 (PO)：{pos}，点击查看详情',
                            'SKU has {count} source PO row(s): {pos}. Click for details.',
                            { count: poCount, pos: distinctPos.join(listSep) },
                          )
                        : tf(
                            '该 SKU 共有 {count} 条采购源行，点击查看详情',
                            'SKU has {count} source row(s). Click for details.',
                            { count: poCount },
                          );
                    const eventText = row.eventText ? translateDtDynamic(row.eventText.trim(), locale) : '';
                    const pmcFeedback = row.pmcFeedback ? translateDtDynamic(row.pmcFeedback.trim(), locale) : '';
                    const hasFollowupInfo = Boolean(eventText || pmcFeedback);
                    const materialBadgeCls =
                      row.material === '齐料'
                        ? 'good'
                        : row.material === '缺料'
                          ? 'danger'
                          : '';

                    return (
                      <tr key={String(row.id)} data-sku-row={String(row.sku || '')}>
                        <td>
                          <div className="sku-cell-id-wrap">
                            {rowColorImg && (
                              <div
                                className="sku-row-thumb"
                                {...buildImagePreviewHandlers(rowColorImg, rowPreviewTitle, true)}
                              >
                                <SpuCardImage
                                  src={rowColorImg}
                                  alt={`${displayColor}-${displaySize}`}
                                  size="thumb"
                                />
                              </div>
                            )}
                            <div>
                              <strong className="mono">{displayColor}</strong> ·{' '}
                              <span className="mono">
                                {tf('尺码 {size}', 'Size {size}', { size: displaySize })}
                              </span>
                              <div className="row-sub mono">
                                {row.sku ? (
                                  <CopyableCode
                                    code={row.sku}
                                    label="SKU"
                                    className="dt-cell-sku-copyable"
                                    textClassName="mono"
                                    inline
                                    iconSize={10}
                                  />
                                ) : (
                                  t('SKU待核', 'SKU Pending')
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="sku-cell-pr-po-wrap">
                            <div className="sku-cell-pr-po-info">
                              <div className="mono dt-cell-pr-po-line">
                                {row.pr ? (
                                  <CopyableCode
                                    code={row.pr}
                                    label={t('PR单号', 'PR #')}
                                    className="dt-cell-code-copyable"
                                    textClassName="mono"
                                    title={tf(
                                      '单击选中并复制 PR: {pr}{poPart}',
                                      'Click to copy PR: {pr}{poPart}',
                                      {
                                        pr: row.pr,
                                        poPart: row.po ? ` (PO: ${row.po})` : '',
                                      },
                                    )}
                                    inline
                                    iconSize={10}
                                  />
                                ) : row.po ? (
                                  <CopyableCode
                                    code={row.po}
                                    label={t('PO单号', 'PO #')}
                                    className="dt-cell-code-copyable"
                                    textClassName="mono"
                                    title={tf('单击选中并复制 PO: {po}', 'Click to copy PO: {po}', {
                                      po: row.po,
                                    })}
                                    inline
                                    iconSize={10}
                                  />
                                ) : (
                                  <span>{t('无PR/PO', 'No PR/PO')}</span>
                                )}
                              </div>
                              <div className="row-sub">
                                {tf('{factory}（原：{raw}）', '{factory} (Raw: {raw})', {
                                  factory: translateDtDynamic(row.factory, locale),
                                  raw: row.sourceFactory
                                    ? translateDtDynamic(row.sourceFactory, locale)
                                    : t('未填', 'Blank'),
                                })}
                              </div>
                            </div>
                            <span
                              className={`dt-badge dt-po-count-badge ${
                                poCount > 1 ? 'accent' : ''
                              } is-clickable`}
                              title={poTooltip}
                              role="button"
                              tabIndex={0}
                              aria-label={tf(
                                '该 SKU 共有 {count} 条采购源行 (PO)，点击查看明细',
                                'SKU has {count} source PO row(s). Click for details.',
                                { count: poCount },
                              )}
                              onClick={(e) => {
                                e.stopPropagation();
                                openSkuRowDrawer(row);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  openSkuRowDrawer(row);
                                }
                              }}
                            >
                              {poCount > 0
                                ? tf('{count}条PO', '{count} PO', { count: poCount })
                                : t('无PO', 'No PO')}
                            </span>
                          </div>
                        </td>
                        <td className="sku-category-unit-cell">
                          <div className="sku-badge-stack">
                            <span className="dt-badge">{td(row.group)}</span>
                            <span className={`dt-badge ${row.unitOk ? 'good' : 'warn'}`}>
                              {row.unit ? td(row.unit) : t('单位待核', 'Unit Pending')}
                            </span>
                          </div>
                        </td>
                        <td className="mono sku-qty-fusion-cell">
                          <DeductionTraceTooltip
                            title={tf(
                              '{label} · 净值与 FIFO 扣减溯源',
                              '{label} · Net & FIFO Trace',
                              { label: row.sku || row.po || t('订单明细', 'Order Row') },
                            )}
                            trace={rowToDeductionSummary(row)}
                            singleTrace={row.deductionTrace}
                            unitLabel={td(row.unit || '双')}
                            receiveBreakdown={rowReceiveBreakdown}
                          >
                            <div
                              className="sku-qty-numbers dt-deduction-trigger"
                              data-deduction-summary={formatDeductionSummaryTooltipText(
                                rowToDeductionSummary(row),
                                row.deductionTrace,
                                rowReceiveBreakdown,
                                locale,
                              )}
                            >
                              <div className="sku-qty-main-line">
                                <span>{fmtDtInt(row.qty.purchase.value, locale)}</span>
                                <span className="sku-qty-sep">/</span>
                                <span style={{ color: 'var(--dt-inprod)' }}>
                                  {fmtDtInt(row.inProductionQty, locale)}
                                </span>
                                <span className="sku-qty-sep">/</span>
                                <strong
                                  style={{
                                    color:
                                      (row.productionAwaitingQty ?? 0) > 0
                                        ? 'var(--dt-warn)'
                                        : 'var(--dt-good)',
                                  }}
                                >
                                  {fmtDtInt(row.productionAwaitingQty, locale)}
                                </strong>
                              </div>
                              <div className="dt-cell-subline sku-qty-sub-line">
                                <span>
                                  {tf('合格待分配 {val}', 'Passed Await {val}', {
                                    val: fmtDtInt(row.passedAwaitingQty, locale),
                                  })}
                                </span>
                                {row.deductedOccupiedQty > 0 && (
                                  <span className="dt-deduction-inline">
                                    ·{' '}
                                    {tf('已扣占用 {val}', 'Deducted {val}', {
                                      val: fmtDtInt(row.deductedOccupiedQty, locale),
                                    })}
                                  </span>
                                )}
                                {(row.deductionTrace?.unabsorbedOccupiedOverflow ?? 0) > 0 && (
                                  <span className="dt-deduction-badge is-warn">
                                    {tf('溢出 {val}', 'Overflow {val}', {
                                      val: fmtDtInt(
                                        row.deductionTrace?.unabsorbedOccupiedOverflow,
                                        locale,
                                      ),
                                    })}
                                  </span>
                                )}
                              </div>
                            </div>
                          </DeductionTraceTooltip>
                          <PipelineSegmentedTrack
                            segments={rowSegments}
                            recvOver100={rowRecvNet.over100}
                            trackClassName="mini-prog-segmented-track sku-pipeline-track"
                            title={formatPipelineTrackTitle({
                              recvRatio: rowRecvNet.ratio,
                              passedAwaitingRatio: rowPassedAwaitRatio,
                              inProductionRatio: rowInProdRatio,
                              prodAwaitRatio: rowProdAwaitRatio,
                              segments: rowSegments,
                              prodAwaitLabel: t('生产待分配占比', 'Prod Awaiting %'),
                              locale,
                            })}
                          />
                        </td>
                        <td className="mono sku-recv-progress-cell">
                          <div
                            className="bold"
                            style={{
                              color: rowRecvNet.over100
                                ? 'var(--dt-warn)'
                                : 'var(--dt-blue)',
                            }}
                          >
                            {fmtDtRecvPct(rowRecvNet.ratio, locale)}
                          </div>
                          <div className="dt-cell-subline dt-nowrap-text">
                            {tf('收 {rec} + 待发 {ship}', 'Rec {rec} + Ship {ship}', {
                              rec: fmtDtInt(rowRawRecv, locale),
                              ship: fmtDtInt(row.deductedOccupiedQty, locale),
                            })}
                          </div>
                        </td>
                        <td className="mono sku-dates-cell">
                          <div className="dt-nowrap-text">
                            {t('承诺：', 'Promise: ')}
                            {row.dates.promiseEnd.value ||
                              (row.promiseEnd
                                ? translateDtDynamic(row.dates.promiseEnd.issue, locale)
                                : '—')}
                          </div>
                          <div className="row-sub dt-nowrap-text">
                            {t('实际：', 'Actual: ')}
                            {row.dates.actualEnd.value ||
                              (row.actualEnd
                                ? translateDtDynamic(row.dates.actualEnd.issue, locale)
                                : t('进行中', 'In Progress'))}
                          </div>
                        </td>
                        <td className="sku-delivery-risk-cell">
                          <div className="sku-badge-stack">
                            <span
                              className={`dt-badge ${
                                row.flags.overdueNoActual
                                  ? 'danger'
                                  : row.flags.lateActual || row.flags.promiseAfterDemand
                                    ? 'warn'
                                    : 'good'
                              }`}
                            >
                              {row.flags.overdueNoActual
                                ? t('承诺已超期', 'Overdue')
                                : row.flags.lateActual
                                  ? t('延期完结', 'Late Finish')
                                  : row.flags.promiseAfterDemand
                                    ? t('承诺晚于需求', 'Promise > Demand')
                                    : t('交期正常', 'On Track')}
                            </span>
                            <span className={`dt-badge ${row.threshold.hit ? 'warn' : 'good'}`}>
                              {row.threshold.hit
                                ? translateDtDynamic(row.threshold.hit, locale)
                                : t('阈值内', 'Within Limit')}
                            </span>
                          </div>
                        </td>
                        <td className="sku-material-followup-cell">
                          <span className={`dt-badge ${materialBadgeCls}`}>
                            {td(row.material)}
                          </span>
                          {hasFollowupInfo && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <div
                                  className="dt-sku-followup-trigger"
                                  data-testid="dt-sku-followup-trigger"
                                  tabIndex={0}
                                  aria-label={tf(
                                    '查看完整异常跟进与 PMC 反馈{ev}{pmc}',
                                    'View full event & PMC feedback{ev}{pmc}',
                                    {
                                      ev: eventText ? ` · ${t('事件：', 'Event: ')}${eventText}` : '',
                                      pmc: pmcFeedback
                                        ? ` · ${t('PMC反馈：', 'PMC: ')}${pmcFeedback}`
                                        : '',
                                    },
                                  )}
                                  onMouseEnter={() => clearImageHover()}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {eventText && (
                                    <div className="row-sub dt-sku-followup-line">
                                      <span className="dt-followup-tag">
                                        {t('事件', 'Event')}
                                      </span>
                                      <span className="dt-followup-snippet">
                                        {eventText.slice(0, 22)}
                                        {eventText.length > 22 ? '…' : ''}
                                      </span>
                                    </div>
                                  )}
                                  {pmcFeedback && (
                                    <div className="row-sub dt-sku-followup-line is-pmc">
                                      <span className="dt-followup-tag is-pmc">PMC</span>
                                      <span className="dt-followup-snippet">
                                        {pmcFeedback.slice(0, 22)}
                                        {pmcFeedback.length > 22 ? '…' : ''}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </TooltipTrigger>
                              <TooltipContent
                                side="top"
                                align="end"
                                sideOffset={6}
                                showArrow={false}
                                className="delivery-tracking-page dt-factory-popover dt-followup-popover"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="dt-factory-popover-header">
                                  <span>{t('异常跟进与 PMC 反馈', 'Events & PMC Feedback')}</span>
                                  <span className={`dt-badge ${materialBadgeCls}`}>
                                    {td(row.material)}
                                  </span>
                                </div>
                                <div className="dt-followup-popover-body">
                                  {eventText && (
                                    <div className="dt-followup-popover-section">
                                      <div className="dt-followup-popover-label">
                                        {t('事件原文', 'Event Log')}
                                      </div>
                                      <div className="dt-followup-popover-text">{eventText}</div>
                                    </div>
                                  )}
                                  {pmcFeedback && (
                                    <div className="dt-followup-popover-section is-pmc">
                                      <div className="dt-followup-popover-label is-pmc">
                                        {t('PMC 反馈', 'PMC Feedback')}
                                      </div>
                                      <div className="dt-followup-popover-text">{pmcFeedback}</div>
                                    </div>
                                  )}
                                </div>
                              </TooltipContent>
                            </Tooltip>
                          )}
                        </td>
                        <td>
                          <div className="spu-v2-card-actions">
                            {row.id && (
                              <button
                                type="button"
                                className="mini-btn"
                                onClick={() => openSkuRowDrawer(row)}
                              >
                                {t('详情', 'Details')}
                              </button>
                            )}
                            {onSelectSkuForDock && row.sku && (
                              <button
                                type="button"
                                className="mini-btn"
                                onClick={() => onSelectSkuForDock(String(row.sku))}
                              >
                                {t('单品面板', 'SKU Dock')}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* 右侧颜色与尺码进度分布微图面板（三段式语义统一 + 色码聚合） */}
          <aside
            className="dt-style-expanded-right"
            aria-label={t('款内颜色与尺码进度图表', 'Style Color & Size Progress Charts')}
          >
            <div className="dt-style-expanded-right-inner">
            <div className="dt-chart-card dt-color-comparison-card">
              <div className="dt-chart-card-head is-stacked">
                <div className="dt-chart-card-title-row">
                  <span className="dt-chart-card-title">
                    {t('各色生产进度对比', 'Progress by Color')}
                  </span>
                  <span className="dt-chart-card-sub">
                    {t('顶部=下单', 'Top = Ordered')}
                  </span>
                </div>
                <div className="dt-chart-legend">
                  <span>
                    <i className="dt-legend-dot" style={{ background: 'var(--dt-blue)' }} />
                    {t('收货', 'Recd')}
                  </span>
                  <span>
                    <i className="dt-legend-dot" style={{ background: 'var(--dt-good)' }} />
                    {t('可分配', 'Passed')}
                  </span>
                  <span>
                    <i className="dt-legend-dot" style={{ background: 'var(--dt-inprod)' }} />
                    {t('在产', 'WIP')}
                  </span>
                </div>
              </div>
              <div className="dt-color-vchart">
                {colorCards.map((cc) => {
                  const isSelected = selectedColor === cc.key || selectedColor === cc.color;
                  const pQty = cc.summary.quantities.purchase.knownSum ?? 0;
                  const inProdQty = cc.summary.netQuantities.inProduction.knownSum ?? 0;
                  const passedAwaitQty =
                    cc.summary.netQuantities.passedAwaiting.knownSum ?? 0;
                  const prodAwaitQty =
                    cc.summary.netQuantities.productionAwaiting.knownSum ?? 0;
                  const deductedQty = cc.summary.netQuantities.deductedOccupiedKnownSum;
                  const ccRecvNet = cc.summary.receiveProgressNet;
                  const segments = computePipelineSegments(
                    ccRecvNet.ratio,
                    cc.summary.netQuantities.passedAwaitingRatio,
                    cc.summary.netQuantities.inProductionRatio,
                  );
                  const colHeightPct = Math.max(
                    14,
                    Math.min(100, Math.round((pQty / maxColorPurchase) * 100)),
                  );
                  const recvShowPct = ccRecvNet.ratio !== null ? (ccRecvNet.ratio * 100).toFixed(1) : '—';
                  const passShowPct = cc.summary.netQuantities.passedAwaitingRatio !== null
                    ? (cc.summary.netQuantities.passedAwaitingRatio * 100).toFixed(1)
                    : '—';
                  const inProdShowPct = cc.summary.netQuantities.inProductionRatio !== null
                    ? (cc.summary.netQuantities.inProductionRatio * 100).toFixed(1)
                    : '—';
                  const displayColor = translateDtDynamic(cc.color, locale);
                  return (
                    <div
                      key={cc.key}
                      className={`dt-vbar-col ${isSelected ? 'is-active' : ''}`}
                      onClick={() => handleSelectColor(group.key, cc.key)}
                      title={tf(
                        '{color}：下单 {pur} · 收货 {recPct}% · 合格待分配 {passQty} ({passPct}%) · 在产 {inProd} ({inProdPct}%) · 生产待分配 {prodAwait}{occ}',
                        '{color}: Ordered {pur} · Recd {recPct}% · Passed Await {passQty} ({passPct}%) · WIP {inProd} ({inProdPct}%) · Prod Await {prodAwait}{occ}',
                        {
                          color: displayColor,
                          pur: fmtDtInt(pQty, locale),
                          recPct: recvShowPct,
                          passQty: fmtDtInt(passedAwaitQty, locale),
                          passPct: passShowPct,
                          inProd: fmtDtInt(inProdQty, locale),
                          inProdPct: inProdShowPct,
                          prodAwait: fmtDtInt(prodAwaitQty, locale),
                          occ:
                            deductedQty > 0
                              ? ` · ${tf('已扣占用 {val}', 'Deducted {val}', {
                                  val: fmtDtInt(deductedQty, locale),
                                })}`
                              : '',
                        },
                      )}
                    >
                      <span className="dt-vbar-val mono">{fmtDtInt(pQty, locale)}</span>
                      <div className="dt-vbar-track" style={{ height: `${colHeightPct}%` }}>
                        {segments.segRecvPct > 0 && (
                          <div
                            className={`dt-vbar-seg recv-seg${ccRecvNet.over100 ? ' is-warn' : ''}`}
                            style={{ height: `${segments.segRecvPct}%` }}
                          />
                        )}
                        {segments.segPassPct > 0 && (
                          <div
                            className="dt-vbar-seg pass-seg"
                            style={{ height: `${segments.segPassPct}%` }}
                          />
                        )}
                        {segments.segInProdPct > 0 && (
                          <div
                            className="dt-vbar-seg inprod-seg"
                            style={{ height: `${segments.segInProdPct}%` }}
                          />
                        )}
                      </div>
                      <span className="dt-vbar-label">{displayColor}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="dt-chart-card dt-size-distribution-card">
              <div className="dt-chart-card-head is-stacked">
                <div className="dt-chart-card-title-row">
                  <span className="dt-chart-card-title">
                    {selectedColor === 'all'
                      ? t('尺码分布（色码聚合）', 'Size Distribution (By Color-Size)')
                      : tf('{color} · 尺码分布', '{color} · Size Distribution', {
                          color: translateDtDynamic(selectedColor, locale),
                        })}
                  </span>
                  <span className="dt-chart-card-sub mono">
                    {t('待分配/下单', 'Await / Ord')}
                  </span>
                </div>
                <div className="dt-chart-legend">
                  <span>
                    <i className="dt-legend-dot" style={{ background: 'var(--dt-blue)' }} />
                    {t('收货', 'Recd')}
                  </span>
                  <span>
                    <i className="dt-legend-dot" style={{ background: 'var(--dt-good)' }} />
                    {t('可分配', 'Passed')}
                  </span>
                  <span>
                    <i className="dt-legend-dot" style={{ background: 'var(--dt-inprod)' }} />
                    {t('在产', 'WIP')}
                  </span>
                </div>
              </div>
              <div className="dt-size-hchart">
                {sizeChartEntries.map((entry) => {
                  const pQty = entry.summary.quantities.purchase.knownSum ?? 0;
                  const recvNet = entry.summary.receiveProgressNet;
                  const segments = computePipelineSegments(
                    recvNet.ratio,
                    entry.summary.netQuantities.passedAwaitingRatio,
                    entry.summary.netQuantities.inProductionRatio,
                  );
                  const scaleRatio =
                    pQty > 0 ? Math.max(16, Math.round((pQty / maxSizePurchase) * 100)) : 16;
                  const trackTitle = `${tf(
                    '{label}（{rows} 条单）：下单 {pur} · 生产待分配 {awaitQty}',
                    '{label} ({rows} rows): Ord {pur} · Prod Await {awaitQty}',
                    {
                      label: entry.labelText,
                      rows: entry.rows.length,
                      pur: fmtDtInt(entry.summary.quantities.purchase.sum, locale),
                      awaitQty: fmtDtInt(entry.summary.netQuantities.productionAwaiting.sum, locale),
                    },
                  )} · ${formatPipelineTrackTitle({
                    recvRatio: recvNet.ratio,
                    passedAwaitingRatio: entry.summary.netQuantities.passedAwaitingRatio,
                    inProductionRatio: entry.summary.netQuantities.inProductionRatio,
                    prodAwaitRatio: entry.summary.netQuantities.productionAwaitingRatio,
                    segments,
                    locale,
                  })}`;
                  return (
                    <div
                      key={entry.key}
                      className="dt-hbar-row"
                      title={trackTitle}
                    >
                      <span className="dt-hbar-label mono" title={entry.labelText}>
                        {entry.labelText}
                      </span>
                      <div className="dt-hbar-track-wrap">
                        <div
                          className="dt-hbar-segmented-track"
                          style={{ width: `${scaleRatio}%` }}
                        >
                          <div
                            className={`mini-prog-seg recv-seg${recvNet.over100 ? ' is-warn' : ''}`}
                            style={{ width: `${segments.segRecvPct}%` }}
                          />
                          <div
                            className="mini-prog-seg pass-seg"
                            style={{ width: `${segments.segPassPct}%` }}
                          />
                          <div
                            className="mini-prog-seg inprod-seg"
                            style={{ width: `${segments.segInProdPct}%` }}
                          />
                        </div>
                      </div>
                      <span className="dt-hbar-val mono">
                        {fmtDtInt(entry.summary.netQuantities.productionAwaiting.sum, locale)}/
                        {fmtDtInt(entry.summary.quantities.purchase.sum, locale)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
            </div>
          </aside>
        </div>
      </div>
    );
  };

  const renderEmptyContent = (emptyFilterText: string) => {
    const error = remoteQueryEnabled ? remote.error : loadError;
    if (error) {
      return (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="text-destructive" role="status">
            {tf('采购生产数据读取失败：{error}', 'Failed to load tracking data: {error}', {
              error: td(error),
            })}
          </span>
          {snapshotVersion && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setPurchaseRetry((previous) => ({
                version: snapshotVersion,
                attempt: (previous?.attempt ?? 0) + 1,
              }))}
            >
              {t('重试', 'Retry')}
            </Button>
          )}
        </div>
      );
    }
    if (snapshotError && !snapshotVersion) {
      return (
        <span style={{ color: 'var(--dt-accent-red, #dc2626)' }}>
          {tf('快照版本获取失败: {err}', 'Snapshot error: {err}', {
            err: td(snapshotError),
          })}
        </span>
      );
    }
    if (isLoadingPipeline) {
      return pipelineLoadingMessage;
    }
    if (liveRows && liveRows.length === 0) {
      return t(
        '当前快照下暂无表 5B 采购生产明细数据。',
        'No Table 5B purchase tracking rows in current snapshot.',
      );
    }
    return emptyFilterText;
  };

  const renderLoadingSkeleton = () => (
    <div className="dt-loading-skeleton" data-testid="dt-loading-skeleton" aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map((idx) => (
        <div key={idx} className="dt-loading-skeleton-row">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 flex-1" />
        </div>
      ))}
    </div>
  );

  const hasMoreGroups = visibleGroups.length < totalGroupCount;

  const renderBatchFooter = () => {
    if (!hasMoreGroups) return null;
    if (remoteQueryEnabled && remote.error) return renderEmptyContent(t('读取分组失败', 'Failed to load groups'));
    if (isAutoLoadingRemote || !remoteQueryEnabled || totalGroupCount <= AUTO_LOAD_REMOTE_GROUP_CAP) {
      return null;
    }
    const remain = totalGroupCount - visibleGroups.length;
    const nextCount = Math.min(DEFAULT_VISIBLE_GROUP_BATCH, remain);
    return (
      <div className="dt-batch-footer" data-testid="dt-batch-footer">
        <span>
          {tf('已展示前 {shown} / {total} 组', 'Showing {shown} / {total} groups', {
            shown: visibleGroups.length,
            total: totalGroupCount,
          })}
        </span>
        <div className="dt-batch-actions">
          <button
            type="button"
            className="mini-btn"
            onClick={() =>
              setVisibleGroupLimit((prev) =>
                Math.min(
                  totalGroupCount,
                  Math.max(prev, loadedRemoteGroupCountRef.current) + DEFAULT_VISIBLE_GROUP_BATCH,
                ),
              )
            }
          >
            {tf('加载更多 ({count})', 'Load More ({count})', { count: nextCount })}
          </button>
          <button
            type="button"
            className="mini-btn"
            onClick={() => setVisibleGroupLimit(totalGroupCount)}
          >
            {tf('显示全部 ({count})', 'Show All ({count})', { count: totalGroupCount })}
          </button>
        </div>
      </div>
    );
  };

  const renderGroupDetails = (
    header: DeliveryTrackingGroupHeader,
    render: (group: DeliveryTrackingGroupItem) => ReactNode,
  ) => {
    const group = getGroupDetails(baseHeaders.get(header.key) ?? header);
    if (group) return render(group);
    const error = remoteGroups.get(header.key)?.error;
    return (
      <div className="spu-expanded-detail-section" role="status">
        {error ? (
          <button type="button" className="mini-btn" onClick={() => setDetailsRetry((value) => value + 1)}>
            {t('明细读取失败，点击重试', 'Failed to load details, click to retry')}
          </button>
        ) : (
          t('正在读取分组明细…', 'Loading group details…')
        )}
      </div>
    );
  };

  const renderStylePosterCards = (groups: readonly DeliveryTrackingGroupHeader[]) => {
    if (groups.length === 0) {
      if (isLoadingPipeline) {
        return renderLoadingSkeleton();
      }
      return (
        <div style={{ padding: 24, textAlign: 'center', color: 'var(--dt-ink-2)' }}>
          {renderEmptyContent(
            t(
              '当前筛选下无匹配鞋款，请点击顶部「重置」恢复全量范围。',
              'No matching styles found. Click "Reset Filters" at the top to restore.',
            ),
          )}
        </div>
      );
    }

    return (
      <div className="spu-v2-grid" role="list" aria-label={t('货期看板卡列表', 'Delivery Style Cards')}>
        {groups.map((g, cardIndex) => {
          const baseGroup = baseHeaders.get(g.key) ?? g;
          const isOpen = expandedSet.has(g.key);
          const imgSrc = styleImages[g.label] || styleImages[g.key] || g.image;
          return (
            <StylePosterCard
              key={g.key}
              g={g}
              baseGroup={baseGroup}
              cardIndex={cardIndex}
              isOpen={isOpen}
              imgSrc={imgSrc}
              expandedContent={isOpen ? renderGroupDetails(g, renderColorExpandedSection) : null}
              onToggleExpand={stableToggleExpand}
              onOpenGroupDrawer={stableOpenGroupDrawer}
              onClearImageHover={stableClearImageHover}
              onCardContextMenu={handlePosterContextMenu}
            />
          );
        })}
        {pendingRemotePlaceholderCount > 0 &&
          Array.from({ length: pendingRemotePlaceholderCount }, (_, idx) => (
            <article
              key={`dt-poster-placeholder-${idx}`}
              className="spu-v2-card dt-card-placeholder"
              aria-hidden="true"
            >
              <div className="spu-v2-card-poster dt-card-placeholder-poster" />
              <div className="spu-v2-card-body">
                <div className="dt-card-placeholder-line is-wide" />
                <div className="dt-card-placeholder-line" />
                <div className="dt-card-placeholder-line is-short" />
              </div>
            </article>
          ))}
      </div>
    );
  };

  const renderSubStyleCardsGrid = (
    styles: readonly DeliveryTrackingGroupItem[],
    parentKey: string,
    activeStyleKey: string,
    layoutMode: 'rail' | 'grid' = 'rail',
  ) => {
    return (
      <div className={layoutMode === 'rail' ? 'sub-style-rail-container' : undefined}>
        <div
          className={`sub-style-cards-grid ${layoutMode === 'rail' ? 'is-rail' : 'is-grid'}`}
          role="list"
          aria-label={t('包含鞋款卡片列表', 'Style Cards List')}
        >
          {styles.map((sg, idx) => {
            const isSelected = sg.key === activeStyleKey;
            const sImg = resolveStyleScopedImage(
              sg.label,
              sg.rows,
              styleImages,
              sg.key,
              initialStyleImages,
            );
            const sColors = groupDeliveryTrackingRows(sg.rows, 'color');
            const sCategories = [...new Set(sg.rows.map((r) => r.group))];
            const sSummary = sg.summary;
            const sRisk = getGroupRiskCount(sg.rows);
            const sRecvNet = sSummary.receiveProgressNet;
            const displaySubStyle = translateDtDynamic(sg.label, locale);
            const subCatLabel = sCategories[0] ? td(sCategories[0]) : t('常规', 'Regular');

            let statusTone = 'status-info';
            if (sRisk.overdue > 0 || sRisk.quality > 0) {
              statusTone = 'status-danger';
            } else if (sRisk.threshold > 0 || sRisk.lateActual > 0) {
              statusTone = 'status-warn';
            } else if (sg.rows.every((r) => r.receiveStatus === '全部收货')) {
              statusTone = 'status-good';
            }

            return (
              <div
                key={sg.key}
                role="button"
                tabIndex={0}
                className={`mini-style-card ${statusTone} ${isSelected ? 'is-selected' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelectSubStyle(parentKey, sg.key, e.currentTarget);
                }}
                onContextMenu={(e) => handleSubStyleContextMenu(e, sg, parentKey)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSelectSubStyle(parentKey, sg.key, e.currentTarget);
                  }
                }}
                data-sub-style-card={sg.key}
                title={tf(
                  '点击选中该款（{style}），在下方直接联动查看颜色与尺码明细；右键展开快捷操作菜单',
                  'Click to view colors & sizes for {style} below; right-click for actions',
                  { style: displaySubStyle },
                )}
              >
                <div className="mini-style-card-header">
                  <DeliveryThumbImage
                    src={sImg}
                    alt={displaySubStyle}
                    className="mini-style-thumb"
                    previewTitle={`${displaySubStyle} · ${subCatLabel}`}
                    fallbackText={t('无图', 'No Img')}
                    fallbackTitle={`${displaySubStyle} · ${t('暂无商品图', 'No Image')}`}
                    eager={idx < 8}
                    rootMargin="600px 0px"
                    preview={thumbPreviewActions}
                  />
                  <div className="mini-style-info">
                    <div className="mini-style-title-row">
                      <div className="mini-style-title mono" title={displaySubStyle}>
                        {displaySubStyle}
                      </div>
                      <div className="mini-style-title-badges">
                        {isSelected && (
                          <span className="dt-badge accent">{t('展开中', 'Open')}</span>
                        )}
                        {renderRiskBadges(sRisk, sg.summary.rowCount, 1)}
                      </div>
                    </div>
                    <div className="mini-style-meta">
                      <span className="dt-badge">{subCatLabel}</span>
                      <span className="dt-badge">
                        {tf('{count} 色', '{count} colors', { count: sColors.length })}
                      </span>
                      <span className="dt-badge">{sSummary.skuCount} SKU</span>
                    </div>
                  </div>
                </div>

                {/* 单行分段全链路进度条 */}
                <MiniCardPipelineProgress
                  recvRatio={sRecvNet.ratio}
                  recvOver100={sRecvNet.over100}
                  passedAwaitingRatio={sSummary.netQuantities.passedAwaitingRatio}
                  passedAwaitingSum={sSummary.netQuantities.passedAwaiting.sum}
                  inProductionRatio={sSummary.netQuantities.inProductionRatio}
                  prodAwaitRatio={sSummary.netQuantities.productionAwaitingRatio}
                />

                <MiniCardNetMetrics
                  summary={sSummary}
                  traceTitle={tf(
                    '{style} · 生产待分配与占用扣减溯源',
                    '{style} · Prod Awaiting & Deduction Trace',
                    { style: displaySubStyle },
                  )}
                  variant="mini"
                />
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderSubStyleLayoutToggle = (
    parentKey: string,
    styleLayout: 'rail' | 'grid',
    styleCount: number,
  ) => (
    <div
      className="sub-style-layout-toggle"
      role="group"
      aria-label={t('款式卡片展示模式', 'Style Card Layout Mode')}
    >
      <button
        type="button"
        className={`layout-pill-btn ${styleLayout === 'rail' ? 'is-active' : ''}`}
        onClick={() =>
          setSubStyleLayoutMap((prev) => ({ ...prev, [parentKey]: 'rail' }))
        }
        title={t(
          '单行横向导轨，下方明细紧跟其后无需大距离滚动',
          'Single horizontal rail keeping details immediately visible below',
        )}
      >
        {t('单行导轨（推荐）', 'Single Rail (Rec)')}
      </button>
      <button
        type="button"
        className={`layout-pill-btn ${styleLayout === 'grid' ? 'is-active' : ''}`}
        onClick={() =>
          setSubStyleLayoutMap((prev) => ({ ...prev, [parentKey]: 'grid' }))
        }
        title={t('多行网格平铺展示全部款式', 'Multi-row grid showing all styles')}
      >
        {tf('网格平铺 ({count}款)', 'Grid ({count})', { count: styleCount })}
      </button>
    </div>
  );

  const renderPrExpandedSection = (
    baseGroup: DeliveryTrackingGroupItem,
    g: Pick<DeliveryTrackingGroupItem, 'key' | 'label' | 'summary'>,
  ) => {
    const stylesInPr = groupDeliveryTrackingRows(baseGroup.rows, 'style');
    const styleLayout = subStyleLayoutMap[g.key] || 'rail';
    const activeStyleKey = selectedSubStyleMap[g.key] || stylesInPr[0]?.key || '';
    const activeStyleGroup =
      stylesInPr.find((s) => s.key === activeStyleKey) || stylesInPr[0];

    return (
      <div className="spu-expanded-detail-section dt-pr-expanded-section" data-pr-expanded={g.key}>
        <div className="expanded-section-header">
          <div className="expanded-section-title">
            <span>
              {tf('{label} · 全量明细', '{label} · Full Details', {
                label: translateDtDynamic(g.label, locale),
              })}
            </span>
            <span className="dt-badge accent">
              {tf('{count} 个鞋款', '{count} styles', { count: stylesInPr.length })}
            </span>
            <span className="dt-badge">
              {tf('{count} 条记录', '{count} rows', { count: baseGroup.rows.length })}
            </span>
            {baseGroup.rows.length !== g.summary.rowCount && (
              <span className="dt-badge blue">
                {tf(
                  '全量展开（已穿透筛选，当前风险匹配 {count} 条）',
                  'Full Expand ({count} matching current topic/risk filter)',
                  { count: g.summary.rowCount },
                )}
              </span>
            )}
          </div>
          <div className="spu-v2-card-actions">
            {stylesInPr.length > 0 &&
              renderSubStyleLayoutToggle(g.key, styleLayout, stylesInPr.length)}
            <button
              type="button"
              className="mini-btn"
              onClick={(e) => handleToggleExpand(g.key, e.currentTarget)}
            >
              {t('收起明细', 'Collapse')}
            </button>
          </div>
        </div>

        {stylesInPr.length > 0 ? (
          <>
            {renderSubStyleCardsGrid(stylesInPr, g.key, activeStyleGroup?.key || '', styleLayout)}
            {activeStyleGroup && (
              <div className="sub-style-nested-wrap">
                {renderColorExpandedSection(activeStyleGroup, true)}
              </div>
            )}
          </>
        ) : (
          <div style={{ padding: 16, color: 'var(--dt-ink-2)' }}>
            {t('该 PR 下无鞋款记录', 'No styles under this PR')}
          </div>
        )}
      </div>
    );
  };

  const renderFactoryExpandedSection = (
    baseGroup: DeliveryTrackingGroupItem,
    g: Pick<DeliveryTrackingGroupItem, 'key' | 'label' | 'summary'>,
  ) => {
    const stylesInFactory = groupDeliveryTrackingRows(baseGroup.rows, 'style');
    const prsInFactory = groupDeliveryTrackingRows(baseGroup.rows, 'pr');
    const subMode = factorySubModeMap[g.key] || 'style';
    const styleLayout = subStyleLayoutMap[g.key] || 'rail';

    const activeStyleKey = selectedSubStyleMap[g.key] || stylesInFactory[0]?.key || '';
    const activeStyleGroup =
      stylesInFactory.find((s) => s.key === activeStyleKey) || stylesInFactory[0];

    const activePrKey = selectedSubPrMap[g.key] || prsInFactory[0]?.key || '';
    const activePrGroup =
      prsInFactory.find((p) => p.key === activePrKey) || prsInFactory[0];

    return (
      <div
        className="spu-expanded-detail-section dt-factory-expanded-section"
        data-factory-expanded={g.key}
      >
        <div className="expanded-section-header">
          <div className="expanded-section-title">
            <span>
              {tf('{label} · 全量明细', '{label} · Full Details', {
                label: translateDtDynamic(g.label, locale),
              })}
            </span>
            <span className="dt-badge accent">
              {tf('{styles} 款 · {prs} PR', '{styles} styles · {prs} PRs', {
                styles: stylesInFactory.length,
                prs: prsInFactory.length,
              })}
            </span>
            <span className="dt-badge">
              {tf('{count} 条记录', '{count} rows', { count: baseGroup.rows.length })}
            </span>
            {baseGroup.rows.length !== g.summary.rowCount && (
              <span className="dt-badge blue">
                {tf(
                  '全量展开（已穿透筛选，当前风险匹配 {count} 条）',
                  'Full Expand ({count} matching current topic/risk filter)',
                  { count: g.summary.rowCount },
                )}
              </span>
            )}
          </div>
          <div
            className="factory-submode-tabs"
            role="tablist"
            aria-label={t('工厂展开模式切换', 'Plant Expand View Mode')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={subMode === 'style'}
              className={`mini-btn ${subMode === 'style' ? 'is-active' : ''}`}
              onClick={() => handleToggleFactorySubMode(g.key, 'style')}
            >
              {tf('按款卡片聚合 ({count}款)', 'By Style ({count})', {
                count: stylesInFactory.length,
              })}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subMode === 'pr'}
              className={`mini-btn ${subMode === 'pr' ? 'is-active' : ''}`}
              onClick={() => handleToggleFactorySubMode(g.key, 'pr')}
            >
              {tf('按 PR 订单查看 ({count}张)', 'By PR Order ({count})', {
                count: prsInFactory.length,
              })}
            </button>
          </div>
          <div className="spu-v2-card-actions">
            {subMode === 'style' &&
              stylesInFactory.length > 0 &&
              renderSubStyleLayoutToggle(g.key, styleLayout, stylesInFactory.length)}
            <button
              type="button"
              className="mini-btn"
              onClick={(e) => handleToggleExpand(g.key, e.currentTarget)}
            >
              {t('收起明细', 'Collapse')}
            </button>
          </div>
        </div>

        {subMode === 'style' ? (
          stylesInFactory.length > 0 ? (
            <>
              {renderSubStyleCardsGrid(stylesInFactory, g.key, activeStyleGroup?.key || '', styleLayout)}
              {activeStyleGroup && (
                <div className="sub-style-nested-wrap">
                  {renderColorExpandedSection(activeStyleGroup, true)}
                </div>
              )}
            </>
          ) : (
            <div style={{ padding: 16, color: 'var(--dt-ink-2)' }}>
              {t('该工厂下暂无鞋款记录', 'No styles under this plant')}
            </div>
          )
        ) : prsInFactory.length > 0 ? (
          <>
            <div className="sub-pr-rail-container">
              <div
                className="sub-pr-cards-grid is-rail"
                role="list"
                aria-label={t('工厂PR订单列表', 'Plant PR Orders')}
              >
                {prsInFactory.map((pg) => {
                  const isSelected = pg.key === activePrGroup?.key;
                  const pgSummary = pg.summary;
                  const pgStyles = groupDeliveryTrackingRows(pg.rows, 'style');
                  const allPos = [...new Set(pg.rows.map((r) => r.po).filter(Boolean))] as string[];

                  const poText =
                    allPos.length === 0
                      ? t('无PO', 'No PO')
                      : allPos.length <= 2
                        ? `PO: ${allPos.join(listSep)}`
                        : tf(
                            'PO: {first} 等共 {total} 张 PO',
                            'PO: {first} + {total} POs',
                            { first: allPos.slice(0, 2).join(listSep), total: allPos.length },
                          );

                  const pgRecvNet = pgSummary.receiveProgressNet;

                  return (
                    <div
                      key={pg.key}
                      role="button"
                      tabIndex={0}
                      className={`mini-pr-card ${isSelected ? 'is-selected' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSelectSubPr(g.key, pg.key, e.currentTarget);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectSubPr(g.key, pg.key, e.currentTarget);
                        }
                      }}
                      data-sub-pr-card={pg.key}
                      title={tf('点击查看 PR（{pr}）包含鞋款', 'Click to view styles in PR {pr}', {
                        pr: pg.label,
                      })}
                    >
                      <div className="mini-pr-header">
                        <div className="mono mini-pr-code" title={pg.label}>
                          {translateDtDynamic(pg.label, locale)}
                        </div>
                        <div className="mini-style-title-badges">
                          {isSelected && (
                            <span className="dt-badge accent">{t('选中单', 'Selected')}</span>
                          )}
                          {renderRiskBadges(getGroupRiskCount(pg.rows), pg.summary.rowCount, 1)}
                        </div>
                      </div>
                      <div
                        className="mini-pr-sub"
                        title={
                          allPos.length > 2
                            ? `${tf('关联 PO 全量清单（共 {count} 张）：', 'Linked POs ({count}):', {
                                count: allPos.length,
                              })}\n${allPos.join('\n')}`
                            : undefined
                        }
                      >
                        {poText} · {tf('{count} 款', '{count} styles', { count: pgStyles.length })} ·{' '}
                        {pgSummary.skuCount} SKU
                      </div>

                      {/* 单行分段全链路进度条 */}
                      <MiniCardPipelineProgress
                        recvRatio={pgRecvNet.ratio}
                        recvOver100={pgRecvNet.over100}
                        passedAwaitingRatio={pgSummary.netQuantities.passedAwaitingRatio}
                        passedAwaitingSum={pgSummary.netQuantities.passedAwaiting.sum}
                        inProductionRatio={pgSummary.netQuantities.inProductionRatio}
                        prodAwaitRatio={pgSummary.netQuantities.productionAwaitingRatio}
                      />

                      <MiniCardNetMetrics
                        summary={pgSummary}
                        traceTitle={tf(
                          '{pr} · 生产待分配与占用扣减溯源',
                          '{pr} · Prod Awaiting & Deduction Trace',
                          { pr: pg.label },
                        )}
                        variant="mini"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
            {activePrGroup && (
              <div className="sub-pr-nested-wrap">
                {renderPrExpandedSection(activePrGroup, activePrGroup)}
              </div>
            )}
          </>
        ) : (
          <div style={{ padding: 16, color: 'var(--dt-ink-2)' }}>
            {t('该工厂下暂无 PR 订单记录', 'No PR orders under this plant')}
          </div>
        )}
      </div>
    );
  };

  const renderGroupTable = (
    groups: readonly DeliveryTrackingGroupHeader[],
    kind: DeliveryTrackingViewKey,
  ) => {
    const titleLabel =
      kind === 'factory'
        ? t('归并工厂（含原厂名）', 'Merged Plant (w/ Raw Name)')
        : kind === 'pr'
          ? t('PR / PO 分组', 'PR / PO Group')
          : t('鞋款', 'Style');

    return (
      <div className="table-wrap">
        <table className="dt-table">
          <thead>
            <tr>
              <th className="dt-col-primary">{titleLabel}</th>
              <th className="dt-col-scale">{t('分类 / 规模', 'Category / Scale')}</th>
              <th className="dt-col-purchase">{t('下单总数', 'Ordered Qty')}</th>
              <th className="dt-col-passed">{t('生产中', 'In Production')}</th>
              <th className="dt-col-received">{t('收货进度', 'Recv Progress')}</th>
              <th className="dt-col-balance">{t('生产待分配 / 状态', 'Prod Awaiting / Status')}</th>
              <th className="dt-col-risk">{t('日期风险与交期', 'Date Risk & Lead')}</th>
              <th className="dt-col-material">{t('齐料 / 异常事件', 'Material / Events')}</th>
              <th className="dt-col-actions">{t('操作', 'Action')}</th>
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ textAlign: 'center', padding: 20 }}>
                  {isLoadingPipeline
                    ? renderLoadingSkeleton()
                    : renderEmptyContent(
                        t(
                          '当前筛选下无匹配记录，可点击顶部「重置」恢复全量范围。',
                          'No matching records found. Click "Reset Filters" above to restore.',
                        ),
                      )}
                </td>
              </tr>
            ) : (
              groups.map((g, rowIndex) => {
                const metrics =
                  tableRowMetricsMap.get(g.key) ??
                  computeGroupRowMetrics(g, kind, styleImages, locale);
                const s = metrics.s;
                const isOpen = expandedSet.has(g.key);
                const rowRecvBreakdown: DeductionReceiveBreakdown = {
                  received: metrics.rowRecvNet.receivedKnownSum,
                  allocatedToShip: metrics.rowRecvNet.allocatedToShipKnownSum,
                  purchase: s.quantities.purchase.sum,
                  ratio: metrics.rowRecvNet.ratio,
                  over100: metrics.rowRecvNet.over100,
                };
                const displayGroupLabel = translateDtDynamic(g.label, locale);
                const displaySourceFactories = metrics.sourceFactories.map((f) =>
                  translateDtDynamic(f, locale),
                );
                const displayRawFactories = metrics.factories.map((f) =>
                  translateDtDynamic(f, locale),
                );
                const displayTableColors = g.tableColors.map((c) =>
                  translateDtDynamic(c, locale),
                );

                return (
                  <Fragment key={g.key}>
                    <tr
                      className={`${isOpen ? 'is-selected' : ''} is-clickable-row`}
                      data-table-group={g.key}
                      onClick={(e) => handleToggleExpand(g.key, e.currentTarget)}
                      onContextMenu={(e) => handleRowContextMenu(e, g, kind, metrics)}
                    >
                      <td
                        className="dt-col-primary"
                        onContextMenu={(e) => handleRowContextMenu(e, g, kind, metrics)}
                      >
                        <div className="dt-row-title-with-thumb">
                          {metrics.rowStyleImg && (
                              <div
                                className="dt-row-style-thumb"
                                {...buildImagePreviewHandlers(metrics.rowStyleImg, displayGroupLabel, true)}
                              >
                                <SpuCardImage
                                  src={metrics.rowStyleImg}
                                  alt={displayGroupLabel}
                                  size="thumb"
                                  eager={rowIndex < 6}
                                  rootMargin="600px 0px"
                                />
                              </div>
                            )}
                            <div>
                              <div className="row-title mono">
                                {kind === 'style' ? (
                                  <CopyableCode
                                    code={g.label}
                                    label={t('款号', 'Style')}
                                    className="spu-code-copy-btn"
                                    textClassName="mono"
                                    inline
                                  />
                                ) : kind === 'pr' ? (
                                  <CopyableCode
                                    code={g.label}
                                    label={t('PR单号', 'PR #')}
                                    className="dt-cell-code-copyable"
                                    textClassName="mono"
                                    inline
                                  />
                                ) : (
                                  displayGroupLabel
                                )}
                              </div>
                              <div
                                className="row-sub dt-ellipsis-sub"
                                title={
                                  kind === 'factory'
                                    ? tf('原厂名：{names}', 'Raw Names: {names}', {
                                        names: displaySourceFactories.join(listSep),
                                      })
                                    : kind === 'pr'
                                      ? tf('工厂：{factories} · PO：{pos}', 'Plant: {factories} · PO: {pos}', {
                                          factories:
                                            displayRawFactories.join(listSep) ||
                                            t('未知工厂', 'Unknown Plant'),
                                          pos: metrics.allPos.join(listSep) || t('无PO', 'No PO'),
                                        })
                                      : tf('工厂：{factories} · 颜色：{colors}', 'Plant: {factories} · Colors: {colors}', {
                                          factories:
                                            displayRawFactories.join(listSep) ||
                                            t('未知工厂', 'Unknown Plant'),
                                          colors: displayTableColors.join(listSep),
                                        })
                                }
                              >
                                {kind === 'factory' ? (
                                  tf('原厂名：{names}', 'Raw: {names}', {
                                    names: displaySourceFactories.join(listSep),
                                  })
                                ) : kind === 'pr' ? (
                                  <span>
                                    {t('工厂：', 'Plant: ')}
                                    {metrics.factorySummaryText}
                                  </span>
                                ) : (
                                  `${t('工厂：', 'Plant: ')}${metrics.factorySummaryText} · ${t('颜色：', 'Colors: ')}${displayTableColors.join(listSep)}`
                                )}
                              </div>
                            </div>
                          </div>
                          {kind === 'pr' && (
                            <div className="pr-context">
                              <Tooltip delayDuration={280} disableHoverableContent>
                                <TooltipTrigger asChild>
                                  <span
                                    className="dt-badge dt-factory-more is-clickable"
                                    data-testid="dt-factory-count"
                                    data-title={tf(
                                      '全部工厂采购与待分配进度（共 {count} 家）：{names}',
                                      'All Plant Order & Awaiting Progress ({count}): {names}',
                                      {
                                        count: metrics.prFactoryDist.length,
                                        names: metrics.prFactoryDist
                                          .map((f) => translateDtDynamic(f.label, locale))
                                          .join(listSep),
                                      },
                                    )}
                                    aria-label={tf(
                                      '全部工厂采购与待分配进度（共 {count} 家）：{names}',
                                      'All Plant Order & Awaiting Progress ({count}): {names}',
                                      {
                                        count: metrics.prFactoryDist.length,
                                        names: metrics.prFactoryDist
                                          .map((f) => translateDtDynamic(f.label, locale))
                                          .join(listSep),
                                      },
                                    )}
                                    onClick={(e) => e.stopPropagation()}
                                    onMouseEnter={() => clearImageHover()}
                                  >
                                    {tf('工厂 {count}', 'Plants {count}', {
                                      count: metrics.prFactoryDist.length,
                                    })}
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent
                                  side="top"
                                  align="start"
                                  sideOffset={6}
                                  showArrow={false}
                                  className="delivery-tracking-page dt-factory-popover"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="dt-factory-popover-header">
                                    <span>
                                      {t(
                                        '全部工厂采购与待分配进度',
                                        'Plant Order & Awaiting Progress',
                                      )}
                                    </span>
                                    <span className="dt-factory-popover-count">
                                      {tf('共 {count} 家', '{count} plants', {
                                        count: metrics.prFactoryDist.length,
                                      })}
                                    </span>
                                  </div>
                                  <div className="dt-factory-popover-list">
                                    {metrics.prFactoryDist.map((f) => {
                                      const pSum = f.summary.quantities.purchase.sum ?? 0;
                                      const prodAwaitSum =
                                        f.summary.netQuantities.productionAwaiting.sum ?? 0;
                                      const deductedSum =
                                        f.summary.netQuantities.deductedOccupiedKnownSum;
                                      const awaitPct =
                                        pSum > 0
                                          ? Math.max(
                                              0,
                                              Math.min(100, Math.round((prodAwaitSum / pSum) * 100)),
                                            )
                                          : 0;
                                      return (
                                        <div key={f.key} className="dt-factory-popover-item">
                                          <div className="dt-factory-item-top">
                                            <span className="dt-factory-name">
                                              {translateDtDynamic(f.label, locale)}
                                            </span>
                                            <span className="dt-factory-nums mono">
                                              {tf('采 {pur} / 待分配 {awaitQty}', 'Ord {pur} / Await {awaitQty}', {
                                                pur: fmtDtInt(pSum, locale),
                                                awaitQty: fmtDtInt(prodAwaitSum, locale),
                                              })}
                                              {deductedSum > 0
                                                ? tf(' (扣{val})', ' (Ded {val})', {
                                                    val: fmtDtInt(deductedSum, locale),
                                                  })
                                                : ''}
                                              <span
                                                className="dt-factory-pct"
                                                style={{ color: 'var(--dt-blue)' }}
                                              >
                                                {awaitPct}%
                                              </span>
                                            </span>
                                          </div>
                                          <div className="dt-inline-track">
                                            <div
                                              className="dt-inline-bar recv-bar"
                                              style={{ width: `${awaitPct}%` }}
                                            />
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </TooltipContent>
                              </Tooltip>
                              <Tooltip delayDuration={280} disableHoverableContent>
                                <TooltipTrigger asChild>
                                  <span
                                    className="dt-badge dt-factory-more is-clickable"
                                    data-testid="dt-po-count"
                                    data-title={tf('全部 PO（共 {count} 张）', 'All POs ({count})', {
                                      count: metrics.poDist.length,
                                    })}
                                    aria-label={tf(
                                      '全部 PO 采购明细（共 {count} 张）',
                                      'All PO Details ({count})',
                                      { count: metrics.poDist.length },
                                    )}
                                    onClick={(e) => e.stopPropagation()}
                                    onMouseEnter={() => clearImageHover()}
                                  >
                                    PO {metrics.poDist.length}
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent
                                  side="top"
                                  align="start"
                                  sideOffset={6}
                                  showArrow={false}
                                  className="delivery-tracking-page dt-factory-popover dt-po-dist-popover"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <div className="dt-factory-popover-header">
                                    <span>{t('全部 PO 采购明细', 'All PO Purchase Details')}</span>
                                    <span className="dt-factory-popover-count">
                                      {tf('共 {count} 张', '{count} POs', {
                                        count: metrics.poDist.length,
                                      })}
                                    </span>
                                  </div>
                                  <div className="dt-factory-popover-list">
                                    {metrics.poDist.map((p) => (
                                      <div key={p.po} className="dt-factory-popover-item">
                                        <div className="dt-factory-item-top">
                                          <span className="dt-factory-name mono">{p.po}</span>
                                          <span className="dt-factory-nums mono">
                                            {tf('采 {pur} · {rows} 行', 'Ord {pur} · {rows} rows', {
                                              pur: fmtDtInt(p.purchase, locale),
                                              rows: p.rows,
                                            })}
                                          </span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </TooltipContent>
                              </Tooltip>
                              {metrics.prStatusDist.slice(0, 2).map(([st, cnt]) => {
                                const stLabel = translateDtDynamic(st, locale);
                                return (
                                  <Tooltip key={st}>
                                    <TooltipTrigger asChild>
                                      <span
                                        className="dt-badge blue dt-status-badge"
                                        data-testid="dt-status-badge"
                                        aria-label={tf(
                                          '{st} {cnt} · 全部生产状态（共 {count} 项）',
                                          '{st} {cnt} · All production statuses ({count})',
                                          { st: stLabel, cnt, count: metrics.prStatusDist.length },
                                        )}
                                        onMouseEnter={() => clearImageHover()}
                                      >
                                        {stLabel} {cnt}
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent
                                      side="top"
                                      align="start"
                                      sideOffset={6}
                                      showArrow={false}
                                      className="delivery-tracking-page dt-factory-popover"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <PrStatusDistPopoverContent
                                        statusDist={metrics.prStatusDist}
                                        totalRows={metrics.prStatusTotalRows}
                                      />
                                    </TooltipContent>
                                  </Tooltip>
                                );
                              })}
                              {metrics.prStatusDist.length > 2 && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span
                                      className="dt-badge blue is-clickable"
                                      data-testid="dt-status-more"
                                      title={tf(
                                        '全部生产状态（共 {count} 项）',
                                        'All production statuses ({count})',
                                        { count: metrics.prStatusDist.length },
                                      )}
                                      aria-label={tf(
                                        '全部生产状态（共 {count} 项）',
                                        'All production statuses ({count})',
                                        { count: metrics.prStatusDist.length },
                                      )}
                                      onClick={(e) => e.stopPropagation()}
                                      onMouseEnter={() => clearImageHover()}
                                    >
                                      {tf('+{count} 状态', '+{count} status', {
                                        count: metrics.prStatusDist.length - 2,
                                      })}
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent
                                    side="top"
                                    align="start"
                                    sideOffset={6}
                                    showArrow={false}
                                    className="delivery-tracking-page dt-factory-popover"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <PrStatusDistPopoverContent
                                      statusDist={metrics.prStatusDist}
                                      totalRows={metrics.prStatusTotalRows}
                                    />
                                  </TooltipContent>
                                </Tooltip>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="dt-col-scale">
                          <div className="badge-stack">
                            {metrics.categories.map((cat) => (
                              <span key={cat} className="dt-badge">
                                {td(cat)}
                              </span>
                            ))}
                          </div>
                          <div
                            className="row-sub mono dt-nowrap-text"
                            title={tf(
                              '{prs} PR · {styles} 款 · {skus} SKU · {rows} 行',
                              '{prs} PR · {styles} sty · {skus} SKU · {rows} rows',
                              {
                                prs: s.prCount,
                                styles: s.styleCount,
                                skus: s.skuCount,
                                rows: s.rowCount,
                              },
                            )}
                          >
                            {tf(
                              '{prs} PR · {styles} 款 · {skus} SKU · {rows} 行',
                              '{prs} PR · {styles} sty · {skus} SKU · {rows} r',
                              {
                                prs: s.prCount,
                                styles: s.styleCount,
                                skus: s.skuCount,
                                rows: s.rowCount,
                              },
                            )}
                          </div>
                          {kind === 'pr' && (
                            <div
                              className="row-sub mono dt-scale-order-date"
                              title={
                                metrics.orderRange && metrics.orderRange.min
                                  ? `${tf('下单时间：{range}', 'Order Date: {range}', {
                                      range: formatOrderDateRangeText(metrics.orderRange),
                                    })}${
                                      metrics.orderRange.missing > 0
                                        ? tf('（{dated}/{total} 行有日期）', ' ({dated}/{total} rows dated)', {
                                            dated: metrics.orderRange.count,
                                            total: s.rowCount,
                                          })
                                        : ''
                                    }`
                                  : t('下单时间：未提供', 'Order Date: N/A')
                              }
                            >
                              {t('下单', 'Ord')} {formatOrderDateRangeText(metrics.orderRange)}
                            </div>
                          )}
                        </td>
                        <td className="mono dt-col-purchase">
                          <strong>{fmtDtInt(s.quantities.purchase.sum, locale)}</strong>
                          {s.quantities.purchase.sum !== null ? (
                            s.quantities.purchase.knownSum !== null &&
                            s.quantities.purchase.knownSum !== s.quantities.purchase.sum ? (
                              <div className="row-sub">
                                {tf('已知合计 {val}', 'Known {val}', {
                                  val: fmtDtInt(s.quantities.purchase.knownSum, locale),
                                })}
                              </div>
                            ) : null
                          ) : (
                            (s.quantities.purchase.knownSum ?? 0) > 0 ? (
                              <div className="row-sub">
                                {tf('已知 {val}', 'Known {val}', {
                                  val: fmtDtInt(s.quantities.purchase.knownSum, locale),
                                })}
                              </div>
                            ) : null
                          )}
                        </td>
                        <td className="mono dt-col-passed">
                          <DeductionTraceTooltip
                            title={tf(
                              '{label} · 生产阶段与扣前原值',
                              '{label} · Production & Pre-Deduct Raw',
                              { label: displayGroupLabel },
                            )}
                            trace={s.netQuantities.trace}
                            rawPassRatio={s.passProgress.ratio}
                            rawRecvRatio={s.receiveProgress.ratio}
                            receiveBreakdown={rowRecvBreakdown}
                          >
                            {s.netQuantities.inProduction.sum === null &&
                            metrics.rowInProdRatio === null ? (
                              <div
                                className="dt-cell-chart-box dt-cell-empty dt-deduction-trigger"
                                data-deduction-summary={formatDeductionSummaryTooltipText(
                                  s.netQuantities.trace,
                                  null,
                                  rowRecvBreakdown,
                                  locale,
                                )}
                              >
                                <span className="row-sub mono">{t('待核', 'Pending')}</span>
                              </div>
                            ) : (
                              <div
                                className="dt-cell-chart-box dt-deduction-trigger"
                                data-deduction-summary={formatDeductionSummaryTooltipText(
                                  s.netQuantities.trace,
                                  null,
                                  rowRecvBreakdown,
                                  locale,
                                )}
                              >
                                <div className="dt-cell-chart-head">
                                  <strong>
                                    {fmtDtInt(s.netQuantities.inProduction.sum, locale)}
                                  </strong>
                                  <span
                                    className="dt-cell-chart-pct"
                                    style={{
                                      color:
                                        metrics.rowCompletionRatio === null
                                          ? 'var(--dt-null)'
                                          : 'var(--dt-good)',
                                    }}
                                  >
                                    {tf('完成 {pct}', 'Done {pct}', {
                                      pct: fmtDtPct(metrics.rowCompletionRatio, locale),
                                    })}
                                  </span>
                                </div>
                                <span
                                  className="dt-cell-subline dt-cell-subline-spacer mono"
                                  aria-hidden="true"
                                >
                                  &nbsp;
                                </span>
                                <NetProgressBar
                                  variant="inline"
                                  tone="good"
                                  ratio={metrics.rowCompletionRatio}
                                />
                              </div>
                            )}
                          </DeductionTraceTooltip>
                        </td>
                        <td className="mono dt-col-received">
                          <DeductionTraceTooltip
                            title={tf(
                              '{label} · 收货进度 =（收货数 + 待发货数）/ 下单数',
                              '{label} · Recv Progress = (Recd + To-Ship) / Ordered',
                              { label: displayGroupLabel },
                            )}
                            trace={s.netQuantities.trace}
                            rawPassRatio={s.passProgress.ratio}
                            rawRecvRatio={s.receiveProgress.ratio}
                            receiveBreakdown={rowRecvBreakdown}
                          >
                            {metrics.rowRecvNet.ratio === null &&
                            metrics.rowRecvNet.receivedKnownSum === 0 &&
                            metrics.rowRecvNet.allocatedToShipKnownSum === 0 ? (
                              <div
                                className="dt-cell-chart-box dt-cell-empty dt-deduction-trigger"
                                data-deduction-summary={formatDeductionSummaryTooltipText(
                                  s.netQuantities.trace,
                                  null,
                                  rowRecvBreakdown,
                                  locale,
                                )}
                              >
                                <span className="row-sub mono">{t('待核', 'Pending')}</span>
                              </div>
                            ) : (
                              <div
                                className="dt-cell-chart-box dt-deduction-trigger"
                                data-deduction-summary={formatDeductionSummaryTooltipText(
                                  s.netQuantities.trace,
                                  null,
                                  rowRecvBreakdown,
                                  locale,
                                )}
                              >
                                <div className="dt-cell-chart-head">
                                  <strong
                                    style={{
                                      color: metrics.rowRecvNet.over100
                                        ? 'var(--dt-warn)'
                                        : 'var(--dt-blue)',
                                    }}
                                  >
                                    {fmtDtRecvPct(metrics.rowRecvNet.ratio, locale)}
                                  </strong>
                                  <span
                                    className="dt-cell-chart-pct"
                                    style={{
                                      color: metrics.rowRecvNet.over100
                                        ? 'var(--dt-warn)'
                                        : 'var(--dt-ink-2)',
                                    }}
                                  >
                                    {metrics.rowRecvNet.over100
                                      ? t('超100%', '>100%')
                                      : t('收+待发', 'Rec+Shp')}
                                  </span>
                                </div>
                                <span className="dt-cell-subline mono">
                                  {tf('收 {rec} + 待发 {ship}', 'Rec {rec} + Shp {ship}', {
                                    rec: fmtDtInt(metrics.rowRecvNet.receivedKnownSum, locale),
                                    ship: fmtDtInt(metrics.rowRecvNet.allocatedToShipKnownSum, locale),
                                  })}
                                </span>
                                <NetProgressBar
                                  variant="inline"
                                  tone="blue"
                                  ratio={metrics.rowRecvNet.ratio}
                                  over100={metrics.rowRecvNet.over100}
                                />
                              </div>
                            )}
                          </DeductionTraceTooltip>
                        </td>
                        <td className="mono dt-col-balance">
                          <DeductionTraceTooltip
                            title={tf(
                              '{label} · 生产待分配与顺延明细',
                              '{label} · Prod Awaiting & FIFO Trace',
                              { label: displayGroupLabel },
                            )}
                            trace={s.netQuantities.trace}
                            rawPassRatio={s.passProgress.ratio}
                            rawRecvRatio={s.receiveProgress.ratio}
                            receiveBreakdown={rowRecvBreakdown}
                          >
                            {s.netQuantities.productionAwaiting.sum === null ? (
                              <div
                                className="dt-cell-chart-box dt-cell-empty dt-deduction-trigger"
                                data-deduction-summary={formatDeductionSummaryTooltipText(
                                  s.netQuantities.trace,
                                  null,
                                  rowRecvBreakdown,
                                  locale,
                                )}
                              >
                                <span className="row-sub mono dt-nowrap-text">
                                  {t('待核', 'Pending')} ·{' '}
                                  {g.allReceived
                                    ? td('全部收货')
                                    : t('生产待分配', 'Prod Awaiting')}
                                </span>
                              </div>
                            ) : (
                              <div
                                className="dt-cell-chart-box dt-deduction-trigger"
                                data-deduction-summary={formatDeductionSummaryTooltipText(
                                  s.netQuantities.trace,
                                  null,
                                  rowRecvBreakdown,
                                  locale,
                                )}
                              >
                                <div className="dt-cell-chart-head">
                                  <span className="dt-cell-head-cluster">
                                    <strong>
                                      {fmtDtInt(s.netQuantities.productionAwaiting.sum, locale)}
                                    </strong>
                                    <span className="dt-status-inline">
                                      {g.allReceived
                                        ? td('全部收货')
                                        : t('生产待分配', 'Prod Awaiting')}
                                    </span>
                                  </span>
                                  <span className="dt-cell-chart-pct" style={{ color: 'var(--dt-warn)' }}>
                                    {tf('待分配 {pct}', 'Await {pct}', {
                                      pct: fmtDtPct(metrics.rowProdAwaitRatio, locale),
                                    })}
                                  </span>
                                </div>
                                <span className="dt-cell-subline mono">
                                  {tf('其中合格待分配 {val}', 'Passed Await {val}', {
                                    val: fmtDtInt(s.netQuantities.passedAwaiting.sum, locale),
                                  })}
                                  {s.netQuantities.deductedOccupiedKnownSum > 0 && (
                                    <span className="dt-deduction-inline">
                                      ·{' '}
                                      {tf('已扣占用 {val}', 'Ded {val}', {
                                        val: fmtDtInt(
                                          s.netQuantities.deductedOccupiedKnownSum,
                                          locale,
                                        ),
                                      })}
                                    </span>
                                  )}
                                </span>
                                <div className="dt-inline-track dt-awaiting-stacked-track">
                                  <div
                                    className="dt-inline-bar transit-bar"
                                    style={{
                                      width: `${Math.max(
                                        metrics.rowProdAwaitBarPct,
                                        metrics.rowPassedAwaitBarPct,
                                      )}%`,
                                    }}
                                  />
                                  {metrics.rowPassedAwaitBarPct > 0 && (
                                    <div
                                      className="dt-inline-bar pass-bar dt-awaiting-passed-overlay"
                                      style={{
                                        width: `${Math.min(
                                          Math.max(
                                            metrics.rowProdAwaitBarPct,
                                            metrics.rowPassedAwaitBarPct,
                                          ),
                                          metrics.rowPassedAwaitBarPct,
                                        )}%`,
                                      }}
                                    />
                                  )}
                                </div>
                              </div>
                            )}
                          </DeductionTraceTooltip>
                        </td>
                        <td className="dt-col-risk">
                          {renderRiskBadges(g.risk, s.rowCount, 2)}
                          <div
                            className="row-sub mono dt-nowrap-text"
                            title={tf(
                              '预估最高 {promise} · 实际最高 {actual}',
                              'Max Promise {promise} · Max Actual {actual}',
                              {
                                promise: formatDayValue(metrics.maxPromiseLeadDays, locale),
                                actual: formatDayValue(metrics.maxActualLeadDays, locale),
                              },
                            )}
                          >
                            {metrics.maxPromiseLeadDays === null && metrics.maxActualLeadDays === null ? (
                              '—'
                            ) : metrics.maxActualLeadDays === null ? (
                              tf('预估最高 {promise}', 'Max Prom {promise}', {
                                promise: formatDayValue(metrics.maxPromiseLeadDays, locale),
                              })
                            ) : (
                              tf(
                                '预估最高 {promise} · 实际最高 {actual}',
                                'Prom {promise} · Act {actual}',
                                {
                                  promise: formatDayValue(metrics.maxPromiseLeadDays, locale),
                                  actual: formatDayValue(metrics.maxActualLeadDays, locale),
                                },
                              )
                            )}
                          </div>
                        </td>
                        <td className="dt-col-material">
                          <div className="dt-cell-chart-box">
                            <div className="dt-cell-chart-head">
                              <span className="dt-badge" style={{ padding: '1px 5px', fontSize: 10 }}>
                                {metrics.mat.rate === null
                                  ? t('齐料率 —', 'Mat Rate —')
                                  : tf('齐料率 {pct}', 'Mat {pct}', {
                                      pct: fmtDtPct(metrics.mat.rate, locale),
                                    })}
                              </span>
                              <span className="row-sub mono" style={{ margin: 0, fontSize: 10.5 }}>
                                {tf('缺料 {count}', 'Short {count}', {
                                  count: metrics.mat.short,
                                })}
                              </span>
                            </div>
                            <span className="dt-cell-subline mono">
                              {tf('事件 {events}/{total}', 'Events {events}/{total}', {
                                events: metrics.evt.withEvent,
                                total: s.rowCount,
                              })}
                            </span>
                            <div className="dt-inline-track">
                              <div
                                className="dt-inline-bar mat-bar"
                                style={{
                                  width: `${metrics.mat.rate === null ? 0 : metrics.rowMatPct}%`,
                                }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="dt-col-actions">
                          <div className="dt-table-actions">
                            <button
                              type="button"
                              className="mini-btn expand-trigger-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleExpand(g.key, e.currentTarget);
                              }}
                            >
                              {isOpen ? t('收起', 'Collapse') : t('展开', 'Expand')}
                            </button>
                          </div>
                        </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={9} className="dt-expanded-cell">
                          {renderGroupDetails(g, (baseGroup) => kind === 'style'
                            ? renderColorExpandedSection(baseGroup)
                            : kind === 'pr'
                              ? renderPrExpandedSection(baseGroup, g)
                              : renderFactoryExpandedSection(baseGroup, g))}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })
            )}
            {pendingRemotePlaceholderCount > 0 &&
              Array.from({ length: pendingRemotePlaceholderCount }, (_, idx) => (
                <tr key={`dt-row-placeholder-${idx}`} className="dt-row-placeholder" aria-hidden="true">
                  <td colSpan={9}>
                    <div className="dt-card-placeholder-line" />
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    );
  };

  const renderTopicPanel = () => {
    const topic = viewState.filters.topic;
    if (!topic || topic === 'all') return null;
    if (remoteQueryEnabled && !remoteTopic?.data) {
      return (
        <div className="topic-panel" role="status">
          {remoteTopic?.error ? (
            <button type="button" className="mini-btn" onClick={() => setDetailsRetry((value) => value + 1)}>
              {t('专题数据读取失败，点击重试', 'Failed to load topic data, click to retry')}
            </button>
          ) : (
            t('正在读取专题数据…', 'Loading topic data…')
          )}
        </div>
      );
    }

    if (topic === 'dateRisk') {
      const risks = summarizeDeliveryTrackingRisks(scopedRows);
      const hitRows = scopedRows.filter(
        (r) => r.flags.lateActual || r.flags.overdueNoActual,
      );
      const unionSummary = summarizeDeliveryTrackingRows(hitRows);
      const unionPurchase =
        unionSummary.quantities.purchase.sum ??
        unionSummary.quantities.purchase.knownSum;
      const unionProductionAwaiting =
        unionSummary.netQuantities.productionAwaiting.sum ??
        unionSummary.netQuantities.productionAwaiting.knownSum;
      const unionPassedAwaiting =
        unionSummary.netQuantities.passedAwaiting.sum ??
        unionSummary.netQuantities.passedAwaiting.knownSum;
      const unionDeductedOccupied = unionSummary.netQuantities.deductedOccupiedKnownSum;
      return (
        <section className="topic-panel" aria-label={t('日期风险概览', 'Date Risk Overview')}>
          <div className="split-grid">
            <div className="mini-card">
              <h3>{t('实际结束晚于承诺', 'Actual End Later Than Promise')}</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {tf('{count} 行', '{count} rows', { count: risks.lateActual.rowCount })}
              </div>
              <div className="row-sub">
                {tf('最早承诺节点：{date}', 'Earliest Promise: {date}', {
                  date: risks.lateActual.earliest || '—',
                })}
              </div>
            </div>
            <div className="mini-card">
              <h3>{t('过承诺日未填实际', 'Past Promise w/ No Actual End')}</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {tf('{count} 行', '{count} rows', { count: risks.overdueNoActual.rowCount })}
              </div>
              <div className="row-sub">
                {tf('最早风险节点：{date}', 'Earliest Risk: {date}', {
                  date: risks.overdueNoActual.earliest || '—',
                })}
              </div>
            </div>
            <div className="mini-card">
              <h3>
                {t('命中明细去重总量（不放大为整单）', 'Matched Rows Total (Deduplicated)')}
              </h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {fmtDtInt(unionPurchase, locale)} {td('双')}
              </div>
              <div className="row-sub">
                <DeductionTraceTooltip
                  title={t('日期风险命中 · 占用扣减明细', 'Date Risk Hits · Deduction Trace')}
                  trace={unionSummary.netQuantities.trace}
                >
                  <span
                    className="dt-deduction-trigger"
                    data-deduction-summary={formatDeductionSummaryTooltipText(
                      unionSummary.netQuantities.trace,
                      undefined,
                      undefined,
                      locale,
                    )}
                  >
                    {tf('生产待分配：{prod} 双 · 合格待分配：{pass} 双', 'Prod Await: {prod} prs · Passed Await: {pass} prs', {
                      prod: fmtDtInt(unionProductionAwaiting, locale),
                      pass: fmtDtInt(unionPassedAwaiting, locale),
                    })}
                    {unionDeductedOccupied > 0
                      ? ` · ${tf('已扣占用 {val}', 'Deducted {val}', {
                          val: fmtDtInt(unionDeductedOccupied, locale),
                        })}`
                      : ''}
                  </span>
                </DeductionTraceTooltip>
              </div>
            </div>
          </div>
        </section>
      );
    }

    if (topic === 'promise') {
      const cmp = calculateDeliveryTrackingPromiseComparison(baseScopedRows);
      const hit = summarizeDeliveryTrackingRisks(baseScopedRows).promiseAfterDemand;
      const hitPurchase = hit.purchase.sum ?? hit.purchase.knownSum;
      const hitNetSummary = summarizeDeliveryTrackingRows(hit.rows);
      const hitProductionAwaiting =
        hitNetSummary.netQuantities.productionAwaiting.sum ??
        hitNetSummary.netQuantities.productionAwaiting.knownSum;
      const hitDeductedOccupied = hitNetSummary.netQuantities.deductedOccupiedKnownSum;
      return (
        <section className="topic-panel" aria-label={t('承诺晚于需求分析', 'Promise Later Than Demand')}>
          <div className="split-grid">
            <div className="mini-card">
              <h3>{t('命中 / 有效可比行数', 'Matched / Comparable Rows')}</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {tf('{num} / {den} 行', '{num} / {den} rows', {
                  num: cmp.num,
                  den: cmp.den,
                })}
              </div>
              <div className="row-sub">
                {t('当前筛选范围可比鞋类明细', 'Comparable footwear rows in current scope')}
              </div>
            </div>
            <div className="mini-card">
              <h3>{t('承诺晚于需求比例', 'Promise > Demand Rate')}</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {fmtDtPct(cmp.ratio, locale)}
              </div>
              <div className="row-sub">
                {tf('不可比 / 缺日期：{count} 行', 'Incomparable / Missing Date: {count} rows', {
                  count: cmp.incomparable,
                })}
              </div>
            </div>
            <div className="mini-card">
              <h3>{t('命中明细采购数', 'Matched Ordered Qty')}</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {fmtDtInt(hitPurchase, locale)} {td('双')}
              </div>
              <div className="row-sub">
                <DeductionTraceTooltip
                  title={t('承诺交期风险 · 占用扣减明细', 'Promise Risk · Deduction Trace')}
                  trace={hitNetSummary.netQuantities.trace}
                >
                  <span
                    className="dt-deduction-trigger"
                    data-deduction-summary={formatDeductionSummaryTooltipText(
                      hitNetSummary.netQuantities.trace,
                      undefined,
                      undefined,
                      locale,
                    )}
                  >
                    {tf('生产待分配：{qty} 双', 'Prod Awaiting: {qty} prs', {
                      qty: fmtDtInt(hitProductionAwaiting, locale),
                    })}
                    {hitDeductedOccupied > 0
                      ? ` · ${tf('已扣占用 {val}', 'Deducted {val}', {
                          val: fmtDtInt(hitDeductedOccupied, locale),
                        })}`
                      : ''}
                  </span>
                </DeductionTraceTooltip>
              </div>
            </div>
          </div>
        </section>
      );
    }

    if (topic === 'threshold') {
      const hit = summarizeDeliveryTrackingRisks(scopedRows).threshold;
      const hitPurchase = hit.purchase.sum ?? hit.purchase.knownSum;
      const hitNetSummary = summarizeDeliveryTrackingRows(hit.rows);
      const hitProductionAwaiting =
        hitNetSummary.netQuantities.productionAwaiting.sum ??
        hitNetSummary.netQuantities.productionAwaiting.knownSum;
      const hitDeductedOccupied = hitNetSummary.netQuantities.deductedOccupiedKnownSum;
      return (
        <section className="topic-panel" aria-label={t('货期超阈值分析', 'Lead Threshold Analysis')}>
          <div className="split-grid">
            <div className="mini-card">
              <h3>
                {t(
                  '货期超阈值（新品 >45天 · 老品/直采 >40天）',
                  'Over Lead Threshold (New >45d · Core/Direct >40d)',
                )}
              </h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {tf('{rows} 行 / {prs} PR', '{rows} rows / {prs} PRs', {
                  rows: hit.rowCount,
                  prs: hit.prCount,
                })}
              </div>
              <div className="row-sub">
                {t('仅汇总实际超阈值明细，不放大为整单', 'Aggregates only flagged rows (no PR inflation)')}
              </div>
            </div>
            <div className="mini-card">
              <h3>{t('命中明细采购数', 'Matched Ordered Qty')}</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {fmtDtInt(hitPurchase, locale)} {td('双')}
              </div>
              <div className="row-sub">
                {t('承诺或实际周期严格大于阈值', 'Promise or actual lead strictly exceeds threshold')}
              </div>
            </div>
            <div className="mini-card">
              <h3>{t('命中明细生产待分配', 'Matched Prod Awaiting')}</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                <DeductionTraceTooltip
                  title={t('交期阈值命中 · 占用扣减明细', 'Threshold Hits · Deduction Trace')}
                  trace={hitNetSummary.netQuantities.trace}
                >
                  <span
                    className="dt-deduction-trigger"
                    data-deduction-summary={formatDeductionSummaryTooltipText(
                      hitNetSummary.netQuantities.trace,
                      undefined,
                      undefined,
                      locale,
                    )}
                  >
                    {fmtDtInt(hitProductionAwaiting, locale)} {td('双')}
                    {hitDeductedOccupied > 0
                      ? tf('（已扣占用 {val}）', ' (Ded {val})', {
                          val: fmtDtInt(hitDeductedOccupied, locale),
                        })
                      : ''}
                  </span>
                </DeductionTraceTooltip>
              </div>
              <div className="row-sub">
                {tf('最早风险节点：{date}', 'Earliest Risk: {date}', {
                  date: hit.earliest || '—',
                })}
              </div>
            </div>
          </div>
        </section>
      );
    }

    if (topic === 'compare') {
      const factoryGroups = groupDeliveryTrackingRows(baseScopedRows, 'factory');
      return (
        <section className="topic-panel" aria-label={t('工厂交期比较', 'Plant Delivery Comparison')}>
          <div className="mini-card">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
                marginBottom: 8,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <h3 style={{ margin: 0 }}>
                  {t(
                    '工厂交期比较（按时结束率、过承诺未填与周期中位数）',
                    'Plant Lead Comparison (On-Time Rate, Overdue Open & Median Lead Days)',
                  )}
                </h3>
                <div className="row-sub">
                  {t(
                    '基于有效已完结鞋类明细计算按时率（分母为有效已结束行数），并列展示过承诺未填实际与周期中位数',
                    'On-time rate based on valid completed footwear rows, alongside open overdue rows and median promise/actual lead days',
                  )}
                </div>
              </div>
              <button
                type="button"
                className="mini-btn"
                onClick={() => setTextureMode((v) => !v)}
              >
                {textureMode
                  ? t('关闭图表纹理', 'Hide Chart Texture')
                  : t('切换图表纹理', 'Toggle Chart Texture')}
              </button>
            </div>
            <div className="spu-v2-detail-table-wrap">
              <table className="spu-v2-detail-table compare-table">
                <thead>
                  <tr>
                    <th>{t('工厂', 'Plant')}</th>
                    <th>{t('按时结束占比 · 行数', 'On-Time Rate · Rows')}</th>
                    <th>{t('过承诺未填实际', 'Overdue (No Actual)')}</th>
                    <th>{t('承诺周期中位数', 'Median Promise Lead')}</th>
                    <th>{t('实际周期中位数', 'Median Actual Lead')}</th>
                  </tr>
                </thead>
                <tbody>
                  {factoryGroups.map((g) => {
                    const s = calculateDeliveryTrackingOnTime(g.rows);
                    const targetOverdueRows = g.rows.some((r) => r.unitOk)
                      ? g.rows.filter((r) => r.unitOk)
                      : g.rows;
                    const overdue = summarizeDeliveryTrackingRisks(targetOverdueRows).overdueNoActual;
                    const overduePurchase =
                      overdue.purchase.sum ?? overdue.purchase.knownSum;
                    const overdueNetSummary = summarizeDeliveryTrackingRows(overdue.rows);
                    const overdueProductionAwaiting =
                      overdueNetSummary.netQuantities.productionAwaiting.sum ??
                      overdueNetSummary.netQuantities.productionAwaiting.knownSum;
                    const overdueDeductedOccupied =
                      overdueNetSummary.netQuantities.deductedOccupiedKnownSum;
                    const barWidth =
                      s.ratio === null ? 0 : Math.max(0, Math.min(100, s.ratio * 100));
                    return (
                      <tr key={g.key}>
                        <td>
                          <strong className="mono">{translateDtDynamic(g.label, locale)}</strong>
                          <div className="row-sub">
                            {t('原厂名：', 'Raw: ')}
                            {[
                              ...new Set(
                                g.rows.map((r) =>
                                  translateDtDynamic(r.sourceFactory || r.factory, locale),
                                ),
                              ),
                            ].join(listSep)}
                          </div>
                        </td>
                        <td>
                          <div className="mono">
                            <strong>{fmtDtPct(s.ratio, locale)}</strong>
                            {tf('（{num}/{den} 行）', ' ({num}/{den} rows)', {
                              num: s.num,
                              den: s.den,
                            })}
                          </div>
                          <div className="progress-track" style={{ marginTop: 4 }}>
                            <div
                              className="progress-bar"
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                          <div className="row-sub">
                            {tf('不可比 {count} 行', 'Incomparable {count} rows', {
                              count: s.excluded,
                            })}
                          </div>
                        </td>
                        <td>
                          <div className="mono">
                            {tf('{count} 行', '{count} rows', { count: s.overdueRows })}
                          </div>
                          {s.overdueRows > 0 && (
                            <div className="row-sub">
                              <DeductionTraceTooltip
                                title={t('跨工厂对比 · 生产待分配明细', 'Plant Compare · Prod Awaiting')}
                                trace={overdueNetSummary.netQuantities.trace}
                              >
                                <span
                                  className="dt-deduction-trigger"
                                  data-deduction-summary={formatDeductionSummaryTooltipText(
                                    overdueNetSummary.netQuantities.trace,
                                    undefined,
                                    undefined,
                                    locale,
                                  )}
                                >
                                  {tf('采购 {pur} 双 · 生产待分配 {awaitQty} 双', 'Ord {pur} prs · Await {awaitQty} prs', {
                                    pur: fmtDtInt(overduePurchase, locale),
                                    awaitQty: fmtDtInt(overdueProductionAwaiting, locale),
                                  })}
                                  {overdueDeductedOccupied > 0
                                    ? ` · ${tf('已扣占用 {val}', 'Ded {val}', {
                                        val: fmtDtInt(overdueDeductedOccupied, locale),
                                      })}`
                                    : ''}
                                </span>
                              </DeductionTraceTooltip>
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="mono">
                            {s.promise.median === null
                              ? t('无法计算', 'N/A')
                              : tf('{val} 天', '{val} d', { val: s.promise.median })}
                          </div>
                          <div className="row-sub">
                            {tf('有效 {n} 行 · 缺失/异常 {miss}', 'Valid {n} · Missing/Err {miss}', {
                              n: s.promise.n,
                              miss: s.promise.missing,
                            })}
                          </div>
                        </td>
                        <td>
                          <div className="mono">
                            {s.actual.median === null
                              ? t('无法计算', 'N/A')
                              : tf('{val} 天', '{val} d', { val: s.actual.median })}
                          </div>
                          <div className="row-sub">
                            {tf('有效 {n} 行 · 缺失/异常 {miss}', 'Valid {n} · Missing/Err {miss}', {
                              n: s.actual.n,
                              miss: s.actual.missing,
                            })}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      );
    }

    if (topic === 'material') {
      const mat = summarizeDeliveryTrackingMaterials(scopedRows);
      const shortRows = scopedRows.filter((r) => r.material === '缺料');
      return (
        <section className="topic-panel" aria-label={t('齐料情况分析', 'Material Readiness Analysis')}>
          <div className="split-grid">
            <div className="mini-card">
              <h3>{t('齐料率（已判断口径）', 'Material Ready Rate (Assessed)')}</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {fmtDtPct(mat.rate, locale)}
              </div>
              <div className="row-sub">
                {tf('齐料 {ready} / 已判断（齐料+缺料）{assessed} 行', 'Ready {ready} / Assessed {assessed} rows', {
                  ready: mat.ready,
                  assessed: mat.ready + mat.short,
                })}
              </div>
            </div>
            <div className="mini-card">
              <h3>{t('判断覆盖率', 'Assessment Coverage')}</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {fmtDtPct(mat.coverage, locale)}
              </div>
              <div className="row-sub">
                {tf('已判断 {assessed} / 全部 {total} 行', 'Assessed {assessed} / All {total} rows', {
                  assessed: mat.ready + mat.short,
                  total: mat.total,
                })}
              </div>
            </div>
            <div className="mini-card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <h3 style={{ margin: 0 }}>{t('未判断 / 未同步', 'Undetermined / Unsynced')}</h3>
                {shortRows.length > 0 && (
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() =>
                      openRowsDrawer(shortRows, t('明确缺料明细', 'Confirmed Material Shortage Rows'))
                    }
                  >
                    {tf('查看缺料明细 ({count})', 'View Shortage ({count})', {
                      count: shortRows.length,
                    })}
                  </button>
                )}
              </div>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>
                {tf('{undet} / {unsync} 行', '{undet} / {unsync} rows', {
                  undet: mat.undetermined,
                  unsync: mat.unsynced,
                })}
              </div>
              <div className="row-sub">
                {tf('明确缺料：{count} 行', 'Confirmed Shortage: {count} rows', {
                  count: mat.short,
                })}
              </div>
            </div>
          </div>
        </section>
      );
    }

    if (topic === 'events') {
      const evt = summarizeDeliveryTrackingEvents(scopedRows);
      const eventRows = scopedRows.filter(
        (r) => (r.eventText && r.eventText.trim()) || (r.pmcFeedback && r.pmcFeedback.trim()),
      );
      return (
        <section className="topic-panel" aria-label={t('事件原始记录', 'Raw Event Logs')}>
          <div className="mini-card">
            <h3>
              {tf(
                '异常事件与 PMC 反馈原文（覆盖 {withEvent}/{total} 行 · {pct} · 保留完整原文不自动拆因归责）',
                'Events & PMC Feedback ({withEvent}/{total} rows · {pct} · Raw logs preserved)',
                {
                  withEvent: evt.withEvent,
                  total: evt.total,
                  pct: fmtDtPct(evt.coverage, locale),
                },
              )}
            </h3>
            {eventRows.map((r) => (
              <div
                key={String(r.id)}
                className="quote-box"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 8,
                }}
              >
                <div>
                  <strong>
                    {r.pr || r.po || t('未归属明细', 'Unassigned Row')} ·{' '}
                    {translateDtDynamic(r.factory, locale)} ·{' '}
                    {r.style ? translateDtDynamic(r.style, locale) : t('未知款号', 'Unknown Style')}
                  </strong>
                  ：{r.eventText ? translateDtDynamic(r.eventText, locale) : t('无事件原文', 'No event note')}
                  {r.pmcFeedback ? ` ｜ ${translateDtDynamic(r.pmcFeedback, locale)}` : ''}
                </div>
                {r.id && (
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => openSkuRowDrawer(r)}
                  >
                    {t('查看源行', 'View Row')}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      );
    }

    if (topic === 'categories') {
      const categories: DeliveryTrackingGroupCategory[] = [
        '新品采购',
        '老品采购',
        '直采',
        '其他',
        '待分类',
      ];
      return (
        <section className="topic-panel" aria-label={t('采购分类分析', 'Category Analysis')}>
          <div className="mini-card">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 8,
              }}
            >
              <h3 style={{ margin: 0 }}>{t('采购分类分析', 'Purchase Category Analysis')}</h3>
              <span className="dt-badge accent">
                {tf('跨分类全局唯一款数：{count}', 'Cross-Category Unique Styles: {count}', {
                  count: scopedSummary.styleCount,
                })}
              </span>
            </div>
            <div className="spu-v2-detail-table-wrap">
              <table className="spu-v2-detail-table">
                <thead>
                  <tr>
                    <th>{t('采购分类', 'Category')}</th>
                    <th>{t('唯一 PR', 'Unique PRs')}</th>
                    <th>{t('组内唯一款', 'Unique Styles')}</th>
                    <th>{t('唯一 SKU', 'Unique SKUs')}</th>
                    <th>{t('鞋类下单数（双）', 'Footwear Ord Qty (prs)')}</th>
                    <th>{t('非鞋类 / 单位待核', 'Non-Footwear / Unit Pending')}</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((cat) => {
                    const catSummary = summarizeDeliveryTrackingRows(
                      scopedRows.filter((r) => r.group === cat),
                    );
                    const purchaseVal =
                      catSummary.quantities.purchase.sum ??
                      catSummary.quantities.purchase.knownSum;
                    return (
                      <tr key={cat}>
                        <td>
                          <strong>{td(cat)}</strong>
                        </td>
                        <td className="mono">{catSummary.prCount}</td>
                        <td className="mono">{catSummary.styleCount}</td>
                        <td className="mono">{catSummary.skuCount}</td>
                        <td className="mono">{fmtDtInt(purchaseVal, locale)}</td>
                        <td className="mono">
                          {tf('{count} 行', '{count} rows', {
                            count: catSummary.unitUnknownRows,
                          })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      );
    }

    if (topic === 'quality') {
      const buckets = collectDeliveryTrackingQualityBuckets(baseScopedRows);
      return (
        <section className="topic-panel" aria-label={t('数据待核项', 'Pending Audit Items')}>
          <div className="split-grid">
            {buckets.map((b) => {
              const bucketLabel = translateDtDynamic(b.label, locale);
              return (
                <div key={b.key} className="mini-card">
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <h3 style={{ margin: 0 }}>{bucketLabel}</h3>
                    {b.rows.length > 0 && (
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() =>
                          openRowsDrawer(
                            b.rows,
                            tf('{label} · 待核明细', '{label} · Pending Audit Rows', {
                              label: bucketLabel,
                            }),
                          )
                        }
                      >
                        {tf('核查 ({count})', 'Audit ({count})', { count: b.rows.length })}
                      </button>
                    )}
                  </div>
                  <div className="mono" style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>
                    {tf('{count} 行', '{count} rows', { count: b.rows.length })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      );
    }

    return null;
  };

  const renderDrawer = () => {
    if (!isActive || !drawerState) return null;

    const wrapDrawerPortal = (drawerNode: ReactNode) => {
      const wrapped = (
        <div className="delivery-tracking-page dt-drawer-portal-root">
          <div
            className="dt-drawer-backdrop"
            onClick={() => setDrawerState(null)}
            aria-hidden="true"
          />
          {drawerNode}
        </div>
      );
      if (typeof document !== 'undefined' && document.body) {
        return createPortal(wrapped, document.body);
      }
      return wrapped;
    };

    if (drawerState.kind === 'qtyIssues') {
      if (remoteQueryEnabled && !remoteTopic?.data) {
        return wrapDrawerPortal(
          <aside className="dt-drawer" aria-label={t('待核明细', 'Pending Audit Details')}>
            <div className="drawer-head">
              <span>
                {tf('{label} · 待核明细', '{label} · Pending Audit', {
                  label: translateDtDynamic(drawerState.label, locale),
                })}
              </span>
              <button type="button" className="mini-btn" onClick={() => setDrawerState(null)}>
                {t('关闭', 'Close')}
              </button>
            </div>
            <div className="drawer-body" role="status">
              {remoteTopic?.error ? (
                <button type="button" className="mini-btn" onClick={() => setDetailsRetry((value) => value + 1)}>
                  {t('待核明细读取失败，点击重试', 'Failed to load audit rows, click to retry')}
                </button>
              ) : (
                t('正在读取待核明细…', 'Loading pending audit rows…')
              )}
            </div>
          </aside>,
        );
      }
      const targetIssueScope = scopedRows.some((r) => r.unitOk)
        ? scopedRows.filter((r) => r.unitOk)
        : scopedRows;
      const isReceiveProgressIssue =
        drawerState.fieldKey === 'received' &&
        (drawerState.isReceiveProgress === true || drawerState.label === '收货进度');
      const issueRows = targetIssueScope.filter((r) => {
        if (drawerState.fieldKey === 'passed') {
          return r.inProductionQty === null;
        }
        if (drawerState.fieldKey === 'received') {
          if (isReceiveProgressIssue) {
            return classifyDeliveryTrackingReceiveProgressIssue(r).hasIssue;
          }
          return r.passedAwaitingQty === null;
        }
        if (drawerState.fieldKey === 'inTransit') {
          return r.productionAwaitingQty === null;
        }
        return r.qty[drawerState.fieldKey].state !== 'ok';
      });
      let issueBreakdown = '';
      if (isReceiveProgressIssue) {
        let missingCount = 0;
        let invalidCount = 0;
        let negativeCount = 0;
        let nonPositivePurchaseCount = 0;
        let overAllocatedCount = 0;
        for (const r of targetIssueScope) {
          const cls = classifyDeliveryTrackingReceiveProgressIssue(r);
          if (cls.purchaseState === 'missing') missingCount += 1;
          if (cls.receivedState === 'missing') missingCount += 1;
          if (cls.purchaseState === 'invalid') invalidCount += 1;
          if (cls.receivedState === 'invalid') invalidCount += 1;
          if (cls.purchaseState === 'negative') negativeCount += 1;
          if (cls.receivedState === 'negative') negativeCount += 1;
          if (cls.nonPositivePurchase) nonPositivePurchaseCount += 1;
          if (cls.overAllocated) overAllocatedCount += 1;
        }
        issueBreakdown = [
          missingCount > 0 ? tf('缺失 {n}', 'Missing {n}', { n: missingCount }) : null,
          invalidCount > 0 ? tf('无效 {n}', 'Invalid {n}', { n: invalidCount }) : null,
          negativeCount > 0 ? tf('负数 {n}', 'Negative {n}', { n: negativeCount }) : null,
          nonPositivePurchaseCount > 0
            ? tf('非正下单 {n}', 'Ord <=0 {n}', { n: nonPositivePurchaseCount })
            : null,
          overAllocatedCount > 0
            ? tf('超100% {n}', '>100% {n}', { n: overAllocatedCount })
            : null,
        ]
          .filter(Boolean)
          .join(' · ');
      } else {
        const issueStat =
          drawerState.fieldKey === 'passed'
            ? scopedSummary.netQuantities.inProduction
            : drawerState.fieldKey === 'received'
              ? scopedSummary.netQuantities.passedAwaiting
              : drawerState.fieldKey === 'inTransit'
                ? scopedSummary.netQuantities.productionAwaiting
                : scopedSummary.quantities[drawerState.fieldKey];
        issueBreakdown = [
          issueStat.missing > 0 ? tf('缺失 {n}', 'Missing {n}', { n: issueStat.missing }) : null,
          issueStat.invalid > 0 ? tf('无效 {n}', 'Invalid {n}', { n: issueStat.invalid }) : null,
          issueStat.negative > 0 ? tf('负数 {n}', 'Negative {n}', { n: issueStat.negative }) : null,
        ]
          .filter(Boolean)
          .join(' · ');
      }
      const issueQtyStateText: Record<string, string> = {
        ok: t('有效', 'Valid'),
        missing: t('缺失', 'Missing'),
        invalid: t('无效原值', 'Invalid'),
        negative: t('负数待核', 'Negative'),
      };
      const drawerIssueLabel = translateDtDynamic(drawerState.label, locale);
      const describeRowIssue = (r: DeliveryTrackingNormalizedRow): string => {
        if (isReceiveProgressIssue) {
          const cls = classifyDeliveryTrackingReceiveProgressIssue(r);
          const problems: string[] = [];
          if (cls.purchaseState !== 'ok') {
            problems.push(
              `${t('下单:', 'Ord:')}${issueQtyStateText[cls.purchaseState] || cls.purchaseState}`,
            );
          } else if (cls.nonPositivePurchase) {
            problems.push(t('下单:需大于0', 'Ord: must be > 0'));
          }
          if (cls.receivedState !== 'ok') {
            problems.push(
              `${t('PMC收货:', 'PMC Recd:')}${issueQtyStateText[cls.receivedState] || cls.receivedState}`,
            );
          }
          if (cls.overAllocated) {
            const allocVal = Number.isFinite(r.deductedOccupiedQty) ? r.deductedOccupiedQty : 0;
            problems.push(
              tf(
                '超100%(收{rec}+分摊{alloc} > 下单{pur})',
                '>100% (Rec {rec} + Alloc {alloc} > Ord {pur})',
                {
                  rec: r.qty.received.value ?? 0,
                  alloc: allocVal,
                  pur: r.qty.purchase.value ?? 0,
                },
              ),
            );
          }
          return problems.length > 0
            ? problems.join(' · ')
            : tf('{label}待核', '{label} Pending', { label: drawerIssueLabel });
        }
        const deps: Array<[string, string]> =
          drawerState.fieldKey === 'passed'
            ? [
                [t('下单', 'Ord'), r.qty.purchase.state],
                [t('扣前合格', 'Raw Passed'), r.qty.passed.state],
              ]
            : drawerState.fieldKey === 'received'
              ? [
                  [t('扣前合格', 'Raw Passed'), r.qty.passed.state] as [string, string],
                  ...(r.qty.received.state === 'invalid' || r.qty.received.state === 'negative'
                    ? ([[t('PMC收货', 'PMC Recd'), r.qty.received.state]] as Array<[string, string]>)
                    : []),
                  [t('扣前在途', 'Raw Transit'), r.qty.inTransit.state] as [string, string],
                ]
              : drawerState.fieldKey === 'inTransit'
                ? [[t('扣前在途', 'Raw Transit'), r.qty.inTransit.state]]
                : [[t('下单', 'Ord'), r.qty.purchase.state]];
        const problems = deps
          .filter(([, st]) => st !== 'ok')
          .map(([name, st]) => `${name}:${issueQtyStateText[st] || st}`);
        return problems.length > 0
          ? problems.join(' · ')
          : tf('{label}待核', '{label} Pending', { label: drawerIssueLabel });
      };
      return wrapDrawerPortal(
        <aside className="dt-drawer" aria-label={t('数量待核明细抽屉', 'Quantity Audit Drawer')}>
          <div className="drawer-head">
            <div className="drawer-head-info">
              <h2 style={{ margin: 0, fontSize: 15 }}>
                {tf('{label} · 待核明细', '{label} · Pending Audit', {
                  label: drawerIssueLabel,
                })}
              </h2>
              <div className="row-sub">
                {tf('共 {count} 条记录需要核查', '{count} record(s) require review', {
                  count: issueRows.length,
                })}
                {issueBreakdown ? ` (${issueBreakdown})` : ''}
              </div>
            </div>
            <div className="spu-v2-card-actions drawer-actions">
              <button
                type="button"
                className="mini-btn dt-close-btn"
                onClick={() => setDrawerState(null)}
              >
                {t('关闭', 'Close')}
              </button>
            </div>
          </div>
          <div className="spu-v2-detail-table-wrap dt-drawer-table-wrap">
            <table className="spu-v2-detail-table dt-drawer-table">
              <thead>
                <tr>
                  <th>{t('源行 / PR', 'Source Row / PR')}</th>
                  <th>{t('工厂 / 款号', 'Plant / Style')}</th>
                  <th>{t('状态', 'Status')}</th>
                  <th>{t('单位', 'Unit')}</th>
                  <th>{t('操作', 'Action')}</th>
                </tr>
              </thead>
              <tbody>
                {issueRows.map((r) => (
                  <tr key={String(r.id)}>
                    <td className="mono">
                      <strong>{r.id}</strong>
                      <div className="row-sub">{r.pr || r.po || t('无PR', 'No PR')}</div>
                    </td>
                    <td>
                      <div>{translateDtDynamic(r.factory, locale)}</div>
                      <div className="row-sub mono">
                        {r.style ? translateDtDynamic(r.style, locale) : '—'}
                      </div>
                    </td>
                    <td className="mono">{describeRowIssue(r)}</td>
                    <td>{r.unit ? td(r.unit) : t('单位待核', 'Pending')}</td>
                    <td>
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() =>
                          openRowsDrawer(
                            issueRows,
                            tf('{label} · 待核源行', '{label} · Audit Rows', {
                              label: drawerIssueLabel,
                            }),
                            String(r.id),
                          )
                        }
                      >
                        {t('查看源行', 'Inspect Row')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="dt-drawer-mobile-footer">
            <button
              type="button"
              className="mini-btn dt-close-btn"
              onClick={() => setDrawerState(null)}
            >
              {t('关闭详情', 'Close Details')}
            </button>
          </div>
        </aside>
      );
    }

    const rowIds =
      drawerState.kind === 'rows' ? drawerState.rowIds : [drawerState.rowId];
    const selectedId =
      drawerState.kind === 'rows'
        ? drawerState.selectedRowId || drawerState.rowIds[0]
        : drawerState.rowId;
    const drawerRows = activeRows.filter((r) => rowIds.includes(String(r.id)));
    const row =
      drawerRows.find((r) => String(r.id) === selectedId) ||
      drawerRows[0] ||
      activeRows.find((r) => String(r.id) === selectedId);
    if (!row) return null;

    const drawerTitle =
      drawerState.kind === 'rows'
        ? translateDtDynamic(drawerState.title, locale)
        : drawerState.title
          ? translateDtDynamic(drawerState.title, locale)
          : tf('{code} · 源行与单品详情', '{code} · Source Row & SKU Details', {
              code: row.sku || row.po || row.id,
            });

    const skuKey = row.sku ? String(row.sku).trim() : '';
    const tmsCtx = skuKey ? effectiveTmsBySku[skuKey] : undefined;
    const table5ASummary = skuKey
      ? effectivePurchaseSummaryBySku[skuKey.toUpperCase()] ||
        effectivePurchaseSummaryBySku[skuKey]
      : undefined;
    const rowSummary = summarizeDeliveryTrackingRows([row]);
    const passRatio = rowSummary.passProgress.ratio;
    const recvRatio = rowSummary.receiveProgress.ratio;
    const passWidth = passRatio === null ? 0 : Math.max(0, Math.min(100, passRatio * 100));
    const recvWidth = recvRatio === null ? 0 : Math.max(0, Math.min(100, recvRatio * 100));
    const drawerImgSrc =
      String(row.colorImageUrl ?? '').trim() ||
      String(row.spuImageUrl ?? '').trim() ||
      resolveColorScopedImage(
        row.style,
        row.color,
        colorImageIndex,
        [row],
        styleImages,
      ) ||
      (row.group && styleImages[row.group]) ||
      null;
    const dateIssues = Object.values(row.dates).filter((d) => d.issue);
    const qtyStateText: Record<string, string> = {
      ok: t('有效', 'Valid'),
      missing: t('缺失', 'Missing'),
      invalid: t('无效原值', 'Invalid Raw'),
      negative: t('负数待核', 'Negative'),
    };
    const displayRowFactory = translateDtDynamic(row.factory, locale);
    const displayRowSourceFactory = row.sourceFactory
      ? translateDtDynamic(row.sourceFactory, locale)
      : '';
    const displayRowStyle = row.style ? translateDtDynamic(row.style, locale) : '';
    const displayRowColor = row.color ? translateDtDynamic(row.color, locale) : '';
    const displayRowSize = row.size ? translateDtDynamic(row.size, locale) : '';

    return wrapDrawerPortal(
      <aside className="dt-drawer" aria-label={t('源行与单品详情抽屉', 'Source Row & SKU Details Drawer')}>
          <div className="drawer-head">
            <div className="drawer-head-main">
              {drawerImgSrc ? (
                <div
                  className="dt-drawer-thumb"
                  {...buildImagePreviewHandlers(
                    drawerImgSrc,
                    `${displayRowStyle} · ${displayRowColor}`,
                    true,
                  )}
                >
                  <SpuCardImage
                    src={drawerImgSrc}
                    alt={`${displayRowStyle} ${displayRowColor}`}
                    size="thumb"
                    eager
                  />
                </div>
              ) : (
                <div className="dt-drawer-thumb dt-drawer-noimg">
                  {t('无鞋图', 'No Image')}
                </div>
              )}
              <div className="drawer-head-info">
                <div className="badge-stack" style={{ marginBottom: 4 }}>
                  <CopyableCode
                    code={String(row.id)}
                    label={t('采购源行ID', 'Source Row ID')}
                    as="span"
                    className="dt-badge dt-source-row-id"
                    textClassName="mono"
                    inline
                    iconSize={10}
                  />
                  <span className="dt-badge">{td(row.group)}</span>
                </div>
                <h2 className="dt-drawer-title">{drawerTitle}</h2>
                <div
                  className="row-sub mono"
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: '2px 4px',
                    marginTop: 3,
                  }}
                >
                  <span>
                    {displayRowFactory}
                    {displayRowSourceFactory && row.sourceFactory !== row.factory
                      ? tf('（原：{raw}）', ' (Raw: {raw})', {
                          raw: displayRowSourceFactory,
                        })
                      : ''}
                  </span>
                  <span>·</span>
                  {row.pr ? (
                    <CopyableCode
                      code={row.pr}
                      label={t('PR单号', 'PR #')}
                      as="span"
                      className="dt-drawer-meta-code"
                      inline
                      iconSize={10}
                    />
                  ) : (
                    <span>{t('无PR', 'No PR')}</span>
                  )}
                  <span>/</span>
                  {row.po ? (
                    <CopyableCode
                      code={row.po}
                      label={t('PO单号', 'PO #')}
                      as="span"
                      className="dt-drawer-meta-code dt-drawer-po-copy-highlight"
                      inline
                      iconSize={10}
                    />
                  ) : (
                    <span>{t('无PO', 'No PO')}</span>
                  )}
                  <span>·</span>
                  {row.style ? (
                    <CopyableCode
                      code={row.style}
                      label={t('款号', 'Style')}
                      as="span"
                      className="dt-drawer-meta-code"
                      inline
                      iconSize={10}
                    />
                  ) : (
                    <span>{t('未知款号', 'Unknown Style')}</span>
                  )}
                  <span>·</span>
                  <span>{displayRowColor || t('未知颜色', 'Unknown Color')}</span>
                  <span>·</span>
                  <span>
                    {tf('尺码 {size}', 'Size {size}', {
                      size: displayRowSize || t('未知尺码', 'Unknown'),
                    })}
                  </span>
                  <span>·</span>
                  {row.sku ? (
                    <CopyableCode
                      code={row.sku}
                      label="SKU"
                      as="span"
                      className="dt-drawer-meta-code"
                      inline
                      iconSize={10}
                    />
                  ) : (
                    <span>{t('未知SKU', 'Unknown SKU')}</span>
                  )}
                </div>
              </div>
            </div>
            <div className="spu-v2-card-actions drawer-actions">
              {onSelectSkuForDock && row.sku && (
                <button
                  type="button"
                  className="mini-btn dt-dock-btn"
                  onClick={() => onSelectSkuForDock(String(row.sku))}
                  title={t('打开单品详情', 'Open SKU Dock')}
                >
                  {t('单品', 'SKU')}
                </button>
              )}
              <button
                type="button"
                className="mini-btn dt-close-btn"
                onClick={() => setDrawerState(null)}
              >
                {t('关闭', 'Close')}
              </button>
            </div>
          </div>

          {drawerRows.length > 1 && (() => {
            const currentRowIndex = drawerRows.findIndex(
              (r) => String(r.id) === String(row.id),
            );
            const safeCurrentIndex = currentRowIndex >= 0 ? currentRowIndex : 0;
            const hasPrev = safeCurrentIndex > 0;
            const hasNext = safeCurrentIndex < drawerRows.length - 1;

            const handleStepRow = (delta: number) => {
              const nextIndex = safeCurrentIndex + delta;
              if (nextIndex >= 0 && nextIndex < drawerRows.length) {
                const target = drawerRows[nextIndex];
                if (target) {
                  setDrawerState({
                    kind: 'rows',
                    title: drawerTitle,
                    rowIds: drawerRows.map((r) => String(r.id)),
                    selectedRowId: String(target.id),
                  });
                }
              }
            };

            const isLargeList = drawerRows.length > 6;
            const showBadges = !isLargeList || expandDrawerPoBadges;

            return (
              <div
                className="mini-card dt-drawer-po-switcher dt-drawer-control"
                style={{ marginBottom: 10 }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    marginBottom: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <strong>{t('切换 PO / 原始采购源行', 'Switch PO / Source Row')}</strong>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="row-sub mono" style={{ fontSize: 12 }}>
                      {tf('第 {cur} / {total} 行', 'Row {cur} / {total}', {
                        cur: safeCurrentIndex + 1,
                        total: drawerRows.length,
                      })}
                    </span>
                    {drawerRows.length > 1 && (
                      <button
                        type="button"
                        className="dt-copy-all-btn"
                        title={t(
                          '一键复制当前所有 PO 单号（每行一个）',
                          'Copy all PO numbers (one per line)',
                        )}
                        onClick={async (e) => {
                          e.stopPropagation();
                          const pos = [
                            ...new Set(
                              drawerRows
                                .map((r) => r.po || r.pr || r.id)
                                .filter(Boolean),
                            ),
                          ];
                          const ok = await copyToClipboard(pos.join('\n'));
                          if (ok) {
                            toast.success(
                              tfStatic(
                                '已复制全部 {count} 条 PO 单号',
                                'Copied {count} PO number(s)',
                                { count: pos.length },
                              ),
                            );
                          }
                        }}
                      >
                        <Copy size={11} />
                        <span>{t('复制全部 PO', 'Copy All POs')}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div
                  className="dt-drawer-po-nav"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <button
                    type="button"
                    className="mini-btn"
                    disabled={!hasPrev}
                    onClick={() => handleStepRow(-1)}
                    title={t('切换到上一条采购源行', 'Previous source row')}
                    style={{ whiteSpace: 'nowrap', opacity: hasPrev ? 1 : 0.4 }}
                  >
                    {t('← 上一行', '← Prev')}
                  </button>
                  <Select
                    value={String(row.id)}
                    onValueChange={(value) =>
                      setDrawerState({
                        kind: 'rows',
                        title: drawerTitle,
                        rowIds: drawerRows.map((r) => String(r.id)),
                        selectedRowId: value,
                      })
                    }
                  >
                    <SelectTrigger
                      size="xs"
                      aria-label={t('选择原始明细行', 'Select source row')}
                      className="spu-v2-select min-w-0 flex-1"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="frosted-popover">
                      {drawerRows.map((r, idx) => (
                        <SelectItem key={String(r.id)} value={String(r.id)}>
                          {/* 只留序号与单号：工厂与 SKU 在头部与快捷标签里，塞进下拉只会被裁掉 */}
                          {idx + 1}. {r.po || r.pr || r.id}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <button
                    type="button"
                    className="mini-btn"
                    disabled={!hasNext}
                    onClick={() => handleStepRow(1)}
                    title={t('切换到下一条采购源行', 'Next source row')}
                    style={{ whiteSpace: 'nowrap', opacity: hasNext ? 1 : 0.4 }}
                  >
                    {t('下一行 →', 'Next →')}
                  </button>
                </div>

                {isLargeList && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'flex-end',
                      marginTop: 6,
                    }}
                  >
                    <button
                      type="button"
                      className="mini-btn"
                      style={{ fontSize: 11, padding: '2px 8px' }}
                      onClick={() => setExpandDrawerPoBadges((prev) => !prev)}
                    >
                      {expandDrawerPoBadges
                        ? t('收起快捷标签', 'Hide Pills')
                        : t('展开快捷标签', 'Show Pills')}
                    </button>
                  </div>
                )}

                {showBadges && (
                  <div
                    className="badge-stack dt-drawer-po-badges"
                    style={{
                      marginTop: 8,
                      ...(isLargeList
                        ? {
                            maxHeight: 140,
                            overflowY: 'auto',
                            padding: '4px 2px',
                            border: '1px solid var(--dt-line)',
                            borderRadius: 6,
                          }
                        : {}),
                    }}
                  >
                    {drawerRows.map((r, idx) => {
                      const isCurrent = String(r.id) === String(row.id);
                      const targetCode = r.po || r.pr || r.id;
                      const selectRow = () => {
                        setDrawerState({
                          kind: 'rows',
                          title: drawerTitle,
                          rowIds: drawerRows.map((item) => String(item.id)),
                          selectedRowId: String(r.id),
                        });
                      };

                      return (
                        <div
                          key={String(r.id)}
                          role="button"
                          tabIndex={0}
                          className={`mini-btn dt-drawer-po-pill ${isCurrent ? 'is-active' : ''}`}
                          onClick={selectRow}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              selectRow();
                            }
                          }}
                          title={tf(
                            '[{cur}/{total}] 点击切换行；点击 PO 号可直接选中复制',
                            '[{cur}/{total}] Click to switch row; click PO code to copy',
                            { cur: idx + 1, total: drawerRows.length },
                          )}
                        >
                          <CopyableCode
                            code={targetCode}
                            label={t('PO单号', 'PO #')}
                            as="span"
                            className="dt-drawer-po-code-btn"
                            textClassName="mono"
                            iconSize={10}
                            showIcon={true}
                            inline
                            title={tf('单击选中并复制 PO: {po}', 'Click to copy PO: {po}', {
                              po: targetCode,
                            })}
                          />
                          <span className="dt-drawer-po-factory-label">
                            · {translateDtDynamic(r.factory, locale)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {table5ASummary && (
            <div className="mini-card dt-pool-card" style={{ marginBottom: 10 }}>
              <h3>{t('SKU 级生产分配池（表5A · 四国共享汇总）', 'SKU Production Pool (Table 5A · 4-Site Shared)')}</h3>
              <div className="sgrid sgrid-4">
                <div>
                  <div className="sg-l">{t('生产待分配', 'Prod Awaiting')}</div>
                  <div className="sg-v mono">
                    {renderDrawerQty(table5ASummary.productionAwaiting, locale)}
                  </div>
                </div>
                <div>
                  <div className="sg-l">{t('生产中', 'In Production')}</div>
                  <div className="sg-v mono">
                    {renderDrawerQty(table5ASummary.inProduction, locale)}
                  </div>
                </div>
                <div>
                  <div className="sg-l">{t('TMS 工厂可用', 'TMS Plant Avail')}</div>
                  <div className="sg-v mono">
                    {renderDrawerQty(
                      table5ASummary.passedAwaiting ?? table5ASummary.factoryUsable,
                      locale,
                    )}
                  </div>
                </div>
                <div>
                  <div className="sg-l">{t('工厂待发占用', 'Plant Occupied')}</div>
                  <div className="sg-v mono">
                    {renderDrawerQty(table5ASummary.factoryOccupied, locale)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {(() => {
            const rowTrace = row.deductionTrace;
            const rowSummaryTrace = rowToDeductionSummary(row);
            return (
              <div className="mini-card dt-net-card" style={{ marginBottom: 10 }}>
                <h3>{t('本单净值与占用顺延明细', 'Order Net Quantities & FIFO Deduction')}</h3>
                <div className="sgrid sgrid-4" style={{ marginBottom: 8 }}>
                  <div>
                    <div className="sg-l">{t('生产待分配', 'Prod Awaiting')}</div>
                    <div className="sg-v mono">
                      {renderDrawerQty(row.productionAwaitingQty, locale)}
                    </div>
                  </div>
                  <div>
                    <div className="sg-l">{t('生产中', 'In Production')}</div>
                    <div className="sg-v mono">
                      {renderDrawerQty(row.inProductionQty, locale)}
                    </div>
                  </div>
                  <div>
                    <div className="sg-l">{t('合格待分配', 'Passed Awaiting')}</div>
                    <div className="sg-v mono">
                      {renderDrawerQty(row.passedAwaitingQty, locale)}
                    </div>
                  </div>
                  <div>
                    <div className="sg-l">{t('本单已扣占用', 'Order Deducted')}</div>
                    <div className="sg-v mono">
                      {renderDrawerQty(row.deductedOccupiedQty, locale)}
                    </div>
                  </div>
                </div>
                {rowTrace && (
                  <div className="dt-deduction-section">
                    <div className="dt-deduction-kv">
                      <span>{t('FIFO 顺位', 'FIFO Rank')}</span>
                      <span className="mono">
                        {rowTrace.fifoRank !== null
                          ? tf('#{rank}（按下单日期排序）', '#{rank} (by order date)', {
                              rank: rowTrace.fifoRank,
                            })
                          : t('未参与扣减', 'Excluded')}
                      </span>
                    </div>
                    <div className="dt-deduction-kv">
                      <span>{t('表5A 占用', 'Table 5A Occupied')}</span>
                      <span className="mono">
                        {renderDrawerQty(rowTrace.skuOccupiedTotal, locale)}
                      </span>
                    </div>
                    <div className="dt-deduction-kv">
                      <span>{t('他单先扣后余量', 'Remaining After Prior')}</span>
                      <span className="mono">
                        {renderDrawerQty(
                          rowTrace.skuOccupiedTotal === null
                            ? null
                            : Math.max(
                                0,
                                rowTrace.skuOccupiedTotal - rowTrace.priorInTransitAbsorbed,
                              ),
                          locale,
                        )}
                      </span>
                    </div>
                    <div className="dt-deduction-kv">
                      <span>{t('其他订单先扣', 'Prior Orders Deducted')}</span>
                      <span className="mono">
                        {rowTrace.priorOrdersSummary.length > 0
                          ? tf('{count} 笔（合计 {sum}）', '{count} orders (total {sum})', {
                              count: rowTrace.priorOrdersSummary.length,
                              sum: fmtDtInt(rowTrace.priorInTransitAbsorbed, locale),
                            })
                          : t('无', 'None')}
                      </span>
                    </div>
                    {rowTrace.priorOrdersSummary.length > 0 && (
                      <div className="dt-deduction-prior-list">
                        {rowTrace.priorOrdersSummary.slice(0, 8).map((p, idx) => (
                          <div
                            key={`${p.purchaseOrderNo || p.demandOrderNo || idx}`}
                            className="dt-deduction-kv"
                          >
                            <span>
                              {p.purchaseOrderNo || p.demandOrderNo || t('无单号', 'No Order #')}
                              {p.orderDate ? ` (${p.orderDate})` : ''}
                            </span>
                            <span className="mono">
                              {translateDtDynamic(
                                formatPurchasePoolPriorOrderPhases(p, formatDeliveryTrackingInt),
                                locale,
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {rowTrace.unabsorbedOccupiedOverflow > 0 && (
                      <div className="dt-deduction-warn">
                        {tf(
                          '未消化占用余量 {val}（超出活跃在途池，已按 0 截断）',
                          'Unabsorbed overflow {val} (exceeds active transit pool; floored at 0)',
                          { val: fmtDtInt(rowTrace.unabsorbedOccupiedOverflow, locale) },
                        )}
                      </div>
                    )}
                    {rowSummaryTrace.hasTmsDiff && (
                      <div className="dt-deduction-note">
                        {t(
                          '可比 SKU 差额（TMS 减 PMC，按全量采购单）：',
                          'Comparable SKU Variance (TMS - PMC across all POs): ',
                        )}
                        {rowSummaryTrace.tmsCrossSystemDiff && rowSummaryTrace.tmsCrossSystemDiff > 0
                          ? '+'
                          : ''}
                        {fmtDtInt(rowSummaryTrace.tmsCrossSystemDiff, locale)}
                      </div>
                    )}
                    {!rowTrace.isEligible && rowTrace.ineligibleReason && (
                      <div className="dt-deduction-note">
                        {t('未扣减说明：', 'Exclusion Reason: ')}
                        {translateDtDynamic(rowTrace.ineligibleReason, locale)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          <div className="mini-card dt-evidence-card" style={{ marginBottom: 10 }}>
            <h3>{t('扣减前 PMC 原始字段核对（表5B 源行）', 'Pre-Deduction PMC Raw Fields (Table 5B)')}</h3>
            {!row.unitOk && (
              <div className="quote-box" style={{ marginBottom: 8 }}>
                {tf(
                  '! 非鞋类或单位待核（当前单位：{unit}），不混入鞋类“双”汇总。',
                  '! Non-footwear or unverified unit (current: {unit}); excluded from pair totals.',
                  { unit: row.unit ? td(row.unit) : t('未提供', 'N/A') },
                )}
              </div>
            )}
            <div className="spu-v2-detail-table-wrap dt-drawer-table-wrap">
              <table className="spu-v2-detail-table dt-drawer-table is-pmc-raw">
                <thead>
                  <tr>
                    <th>{t('扣减前 PMC 字段', 'Pre-Deduction Field')}</th>
                    <th>
                      {t('原始数量', 'Raw Qty')}
                      {row.unitOk && row.unit
                        ? ` (${td(row.unit)})`
                        : ` (${t('单位待核', 'Unit Pending')})`}
                    </th>
                    <th>{t('校验状态', 'Validation')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ['purchaseQty', t('下单数', 'Ordered Qty'), 'purchase'],
                      ['passedQty', t('扣减前 PMC 合格数', 'Raw PMC Passed'), 'passed'],
                      ['receivedQty', t('PMC 收货数', 'PMC Received'), 'received'],
                      ['inTransitQty', t('扣减前在途数', 'Raw In-Transit'), 'inTransit'],
                    ] as const
                  ).map(([rawField, label, qtyKey]) => (
                    <tr key={qtyKey}>
                      <td>{label}</td>
                      <td className="mono">
                        {row[rawField] === null ||
                        row[rawField] === undefined ||
                        row[rawField] === '' ? (
                          <span className="dt-qty is-unknown">{t('未提供', 'N/A')}</span>
                        ) : (
                          translateDtDynamic(String(row[rawField]), locale)
                        )}
                      </td>
                      <td>
                        <span
                          className={`dt-badge ${
                            row.qty[qtyKey].state === 'ok' ? 'good' : 'warn'
                          }`}
                        >
                          {qtyStateText[row.qty[qtyKey].state] || row.qty[qtyKey].state}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="dt-drawer-progress-box" style={{ marginTop: 12 }}>
              <div
                className="sbar-group"
                style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}
              >
                <div className="sbar" style={{ margin: 0 }}>
                  <div className="sbar-h">
                    <span>{t('生产合格率', 'Prod Pass Rate')}</span>
                    <span
                      className="mono"
                      style={{
                        fontWeight: 700,
                        color:
                          passRatio === null ? 'var(--dt-null)' : 'var(--dt-good)',
                      }}
                    >
                      {fmtDtPct(passRatio, locale)}
                    </span>
                  </div>
                  <div className="sbar-t">
                    <div
                      className="sbar-f"
                      style={{ width: `${passWidth}%`, background: 'var(--dt-good)' }}
                    />
                  </div>
                </div>

                <div className="sbar" style={{ margin: 0 }}>
                  <div className="sbar-h">
                    <span>{t('收货完成率', 'Receiving Rate')}</span>
                    <span
                      className="mono"
                      style={{
                        fontWeight: 700,
                        color:
                          recvRatio === null ? 'var(--dt-null)' : 'var(--dt-blue)',
                      }}
                    >
                      {fmtDtPct(recvRatio, locale)}
                    </span>
                  </div>
                  <div className="sbar-t">
                    <div
                      className="sbar-f"
                      style={{ width: `${recvWidth}%`, background: 'var(--dt-blue)' }}
                    />
                  </div>
                </div>
              </div>
              <div
                className="row-sub"
                style={{
                  marginTop: 8,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 11,
                }}
              >
                <span>
                  {t('收货状态：', 'Receiving Status: ')}
                  <strong>{td(row.receiveStatus)}</strong>
                </span>
                <span>
                  {t('采购类型：', 'Order Type: ')}
                  {row.purchaseTypeRaw
                    ? translateDtDynamic(row.purchaseTypeRaw, locale)
                    : t('常规加工单', 'Standard OEM Order')}
                </span>
              </div>
            </div>
          </div>

          <div className="mini-card dt-evidence-card" style={{ marginBottom: 10 }}>
            <h3>{t('六个交期节点与阈值判断', '6 Lead Milestones & Threshold Check')}</h3>
            <div className="sgrid">
              <div>
                <div className="sg-l">{t('下单日', 'Order Date')}</div>
                <div className="sg-v mono">{row.orderDate || t('未提供', 'N/A')}</div>
              </div>
              <div>
                <div className="sg-l">{t('需求日', 'Demand Date')}</div>
                <div className="sg-v mono">{row.demandDate || t('未提供', 'N/A')}</div>
              </div>
              <div>
                <div className="sg-l">{t('承诺开始', 'Promise Start')}</div>
                <div className="sg-v mono">{row.promiseStart || t('未提供', 'N/A')}</div>
              </div>
              <div>
                <div className="sg-l">{t('承诺结束', 'Promise End')}</div>
                <div className="sg-v mono">{row.promiseEnd || t('未提供', 'N/A')}</div>
              </div>
              <div>
                <div className="sg-l">{t('实际开始', 'Actual Start')}</div>
                <div className="sg-v mono">{row.actualStart || t('未提供', 'N/A')}</div>
              </div>
              <div>
                <div className="sg-l">{t('实际结束', 'Actual End')}</div>
                <div className="sg-v mono">{row.actualEnd || t('未提供', 'N/A')}</div>
              </div>
            </div>
            <div className="row-sub" style={{ marginTop: 8 }}>
              {t('承诺周期：', 'Promise Lead: ')}
              {row.threshold.promiseDays === null
                ? t('无法计算', 'N/A')
                : tf('{val} 天', '{val} d', { val: row.threshold.promiseDays })}{' '}
              · {t('实际周期：', 'Actual Lead: ')}
              {row.threshold.actualDays === null
                ? t('无法计算', 'N/A')
                : tf('{val} 天', '{val} d', { val: row.threshold.actualDays })}{' '}
              ·{' '}
              {row.threshold.limit === null
                ? t('无默认阈值', 'No Default Limit')
                : tf('阈值 {val} 天', 'Limit {val} d', { val: row.threshold.limit })}
              {' ('}
              <strong>
                {row.threshold.hit
                  ? translateDtDynamic(row.threshold.hit, locale)
                  : row.threshold.incomplete
                    ? t('周期不完整', 'Incomplete Cycle')
                    : t('阈值内', 'Within Limit')}
              </strong>
              {')'}
            </div>
            {dateIssues.length > 0 && (
              <div className="row-sub" style={{ marginTop: 4 }}>
                {t('日期校验：', 'Date Check: ')}
                {dateIssues
                  .map((d) => translateDtDynamic(d.issue, locale))
                  .join(isEn ? '; ' : '；')}
              </div>
            )}
          </div>

          <div className="mini-card dt-evidence-card" style={{ marginBottom: 10 }}>
            <h3>{t('PMC 状态核对、冲突说明与反馈原文', 'PMC Status Audit, Conflicts & Notes')}</h3>
            <div className="sgrid sgrid-4">
              <div>
                <div className="sg-l">{t('生产状态原文', 'Raw Prod Status')}</div>
                <div className="sg-v mono">
                  {row.prodStatusRaw ? translateDtDynamic(row.prodStatusRaw, locale) : t('未提供', 'N/A')}
                </div>
              </div>
              <div>
                <div className="sg-l">{t('PMC 超期字段', 'PMC Overdue Flag')}</div>
                <div className="sg-v mono">
                  {row.pmcOverdueRaw ? translateDtDynamic(row.pmcOverdueRaw, locale) : t('未提供', 'N/A')}
                </div>
              </div>
              <div>
                <div className="sg-l">{t('齐料状态', 'Material Status')}</div>
                <div className="sg-v mono">
                  {row.materialRaw ? translateDtDynamic(row.materialRaw, locale) : t('未提供', 'N/A')} →{' '}
                  {td(row.material)}
                </div>
              </div>
              <div>
                <div className="sg-l">{t('状态冲突核对', 'Conflict Check')}</div>
                <div className="sg-v mono">
                  {row.conflicts.length > 0
                    ? row.conflicts.map((c) => translateDtDynamic(c, locale)).join(isEn ? '; ' : '；')
                    : t('正常', 'OK')}
                </div>
              </div>
            </div>
            {row.eventText && row.eventText.trim() && (
              <div className="quote-box" style={{ marginTop: 8 }}>
                <strong>{t('事件原文：', 'Event Log: ')}</strong>
                {translateDtDynamic(row.eventText, locale)}
              </div>
            )}
            {row.pmcFeedback && row.pmcFeedback.trim() && (
              <div className="quote-box" style={{ marginTop: 6 }}>
                <strong>{t('PMC 反馈：', 'PMC Feedback: ')}</strong>
                {translateDtDynamic(row.pmcFeedback, locale)}
              </div>
            )}
          </div>

          <div className="mini-card dt-evidence-card">
            <h3>{t('TMS 物流上下文', 'TMS Logistics Context')}</h3>
            {effectiveTmsStatus === 'unavailable' ? (
              <div className="quote-box" role="status" style={{ marginTop: 8 }}>
                {t(
                  '! TMS 物流源暂不可用，待发货数量未更新。',
                  '! TMS feed temporarily unavailable; to-ship quantities not updated.',
                )}
              </div>
            ) : !tmsCtx ? (
              <div className="row-sub" style={{ marginTop: 8 }}>
                {t('暂无 TMS 物流与工厂库存记录', 'No TMS logistics or plant inventory records')}
              </div>
            ) : (
              <>
                <div className="row-sub mono" style={{ marginTop: 8 }}>
                  {t('待发货数量：', 'To-Ship Qty: ')}
                  <strong>
                    {tmsCtx.toShippedQty !== null
                      ? `${fmtDtInt(tmsCtx.toShippedQty, locale)} ${td('双')}`
                      : t('未提供', 'N/A')}
                  </strong>
                </div>
                <div className="spu-v2-detail-table-wrap" style={{ marginTop: 8 }}>
                  <table className="spu-v2-detail-table">
                    <thead>
                      <tr>
                        <th>{t('TMS 仓库 / 原始工厂名', 'TMS Warehouse / Raw Plant')}</th>
                        <th>{t('可用库存', 'Available Stock')}</th>
                        <th>{t('占用库存', 'Occupied Stock')}</th>
                        <th>{t('归并映射状态', 'Plant Mapping')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tmsCtx.factoryStock.map((fs) => (
                        <tr key={fs.tmsFactoryRaw}>
                          <td>{translateDtDynamic(fs.tmsFactoryRaw, locale)}</td>
                          <td className="mono">
                            {fs.available !== null
                              ? fmtDtInt(fs.available, locale)
                              : t('未提供', 'N/A')}
                          </td>
                          <td className="mono">
                            {fs.occupied !== null
                              ? fmtDtInt(fs.occupied, locale)
                              : t('未提供', 'N/A')}
                          </td>
                          <td>
                            <span
                              className={`dt-badge ${fs.matchedFactory ? 'good' : 'warn'}`}
                            >
                              {fs.matchedFactory
                                ? tf('已匹配：{name}', 'Matched: {name}', {
                                    name: translateDtDynamic(fs.matchedFactory, locale),
                                  })
                                : t('未匹配（保留原名）', 'Unmatched (Raw Name Kept)')}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
          <div className="dt-drawer-mobile-footer">
            <button
              type="button"
              className="mini-btn dt-close-btn"
              onClick={() => setDrawerState(null)}
            >
              {t('关闭详情', 'Close Details')}
            </button>
          </div>
        </aside>
    );
  };

  const scopedRecvNet = scopedSummary.receiveProgressNet;
  const scopedRecvBreakdown: DeductionReceiveBreakdown = {
    received: scopedRecvNet.receivedKnownSum,
    allocatedToShip: scopedRecvNet.allocatedToShipKnownSum,
    purchase: scopedSummary.quantities.purchase.sum,
    ratio: scopedRecvNet.ratio,
    over100: scopedRecvNet.over100,
  };
  const kpiCompletionRatio = calculateCompletionRatio(
    scopedSummary.netQuantities.inProductionRatio,
  );

  const kpiCards: Array<{
    key: DeliveryTrackingQtyField;
    label: string;
    stat: DeliveryTrackingSummary['quantities'][DeliveryTrackingQtyField];
    isPercentValue?: boolean;
    issueCountOverride?: number;
    progressLabel?: string;
    /** 拆段渲染的长公式：每段独立换行，避免整句被 ellipsis 截断 */
    progressParts?: string[];
    progressRightText?: string;
    progressRatio?: number | null;
    progressTone?: 'good' | 'blue' | 'warn' | 'accent';
    progressOverlayRatio?: number | null;
    progressOverlayTone?: 'good' | 'blue' | 'warn' | 'accent';
    over100?: boolean;
    rawPassRatio?: number | null;
    rawRecvRatio?: number | null;
    tooltipTitle?: string;
    showDeductionTooltip?: boolean;
  }> = [
    { key: 'purchase', label: t('下单总数量', 'Total Ordered'), stat: scopedSummary.quantities.purchase },
    {
      key: 'passed',
      label: t('生产中', 'In Production'),
      stat: scopedSummary.netQuantities.inProduction,
      progressLabel: t('生产完成度', 'Prod Completion'),
      progressRatio: kpiCompletionRatio,
      progressTone: 'good',
      rawPassRatio: scopedSummary.passProgress.ratio,
      rawRecvRatio: scopedSummary.receiveProgress.ratio,
      tooltipTitle: t('生产中 · 扣减前 PMC 口径核对', 'In Production · Pre-Deduct PMC Check'),
      showDeductionTooltip: true,
    },
    {
      key: 'inTransit',
      label: t('生产待分配', 'Prod Awaiting'),
      stat: scopedSummary.netQuantities.productionAwaiting,
      progressLabel: t('待分配占比', 'Awaiting Ratio'),
      progressRatio: scopedSummary.netQuantities.productionAwaitingRatio,
      progressTone: 'warn',
      progressOverlayRatio: scopedSummary.netQuantities.passedAwaitingRatio,
      progressOverlayTone: 'good',
      rawPassRatio: scopedSummary.passProgress.ratio,
      rawRecvRatio: scopedSummary.receiveProgress.ratio,
      tooltipTitle: t(
        '生产待分配 · SKU 级 FIFO 占用扣减与顺延明细',
        'Prod Awaiting · SKU-Level FIFO Deduction Trace',
      ),
      showDeductionTooltip: true,
    },
    {
      key: 'received',
      label: t('收货进度', 'Receiving Progress'),
      stat: scopedSummary.quantities.received,
      isPercentValue: true,
      issueCountOverride: scopedRecvNet.problemIds.length,
      progressParts: [
        tf('收货 {val}', 'Recd {val}', {
          val: fmtDtInt(scopedRecvNet.receivedKnownSum, locale),
        }),
        tf('+ 待发货 {val}', '+ To-Ship {val}', {
          val: fmtDtInt(scopedRecvNet.allocatedToShipKnownSum, locale),
        }),
      ],
      progressRightText:
        scopedSummary.quantities.purchase.sum === null
          ? t('下单 待核', 'Ord Pending')
          : tf('下单 {val}', 'Ord {val}', {
              val: fmtDtInt(scopedSummary.quantities.purchase.sum, locale),
            }),
      progressRatio: scopedRecvNet.ratio,
      progressTone: 'blue',
      over100: scopedRecvNet.over100,
      rawPassRatio: scopedSummary.passProgress.ratio,
      rawRecvRatio: scopedSummary.receiveProgress.ratio,
      tooltipTitle: t(
        '收货进度 =（收货数 + 待发货数）/ 下单数',
        'Receiving Progress = (Recd + To-Ship) / Ordered',
      ),
      showDeductionTooltip: true,
    },
  ];

  const topics: Array<{ key: NonNullable<DeliveryTrackingFilters['topic']>; label: string }> = [
    { key: 'all', label: tf('全部（{count}）', 'All ({count})', { count: topicCounts.all }) },
    {
      key: 'dateRisk',
      label: tf('日期风险（{count}）', 'Date Risk ({count})', { count: topicCounts.dateRisk }),
    },
    {
      key: 'promise',
      label: tf('承诺晚于需求（{count}）', 'Promise > Demand ({count})', {
        count: topicCounts.promise,
      }),
    },
    {
      key: 'threshold',
      label: tf('货期超阈值（{count}）', 'Over Threshold ({count})', {
        count: topicCounts.threshold,
      }),
    },
    {
      key: 'compare',
      label: tf('工厂交期比较（{count}）', 'Plant Comparison ({count})', {
        count: topicCounts.compare,
      }),
    },
    {
      key: 'material',
      label: tf('齐料情况（缺 {count}）', 'Materials (Short {count})', {
        count: topicCounts.material,
      }),
    },
    {
      key: 'events',
      label: tf('事件记录（{count}）', 'Event Logs ({count})', { count: topicCounts.events }),
    },
    {
      key: 'categories',
      label: t('采购分类（5类）', 'Categories (5)'),
    },
    {
      key: 'quality',
      label: tf('数据待核（{count}）', 'Pending Audit ({count})', {
        count: topicCounts.quality,
      }),
    },
  ];

  const isCardGridView = renderedView === 'style' && viewState.stylePresentation !== 'table';

  return (
    <DeductionPopoverContext.Provider value={deductionContextValue}>
      <div
        ref={containerRef}
        onScroll={handleContainerScroll}
        className={`delivery-tracking-page ${textureMode ? 'texture-mode' : ''}`}
        data-testid="delivery-tracking-page"
      >
        <div role="status" className="dt-loading-status">
          {isLoadingPipeline ? pipelineLoadingMessage : null}
        </div>
        {/* 4 张 PMC 核心数量 KPI 统计条（置于顶端，滚动时优先滚走） */}
        <section
          className={`kpi-grid is-compact${isRefreshingScope ? ' is-refreshing' : ''}`}
          aria-label={t('四个核心数量汇总', 'Core Quantity KPIs')}
        >
          <div className="kpi-cards-container">
            {kpiCards.map((item) => {
              if (isLoadingPipeline) {
                return (
                  <div
                    key={item.key}
                    className="dt-kpi"
                    data-kpi-card={item.key}
                    aria-busy="true"
                  >
                    <div className="kpi-meta-row">
                      <div className="label">{item.label}</div>
                    </div>
                    <Skeleton className="h-7 w-24 mt-1" />
                    <Skeleton className="h-2 w-full mt-3" />
                  </div>
                );
              }
              const issueCount =
                item.issueCountOverride !== undefined
                  ? item.issueCountOverride
                  : item.stat.missing + item.stat.invalid + item.stat.negative;
              const hasProgress = item.progressLabel !== undefined;
              const ratio = item.progressRatio ?? null;
              const over100 = Boolean(item.over100) || (ratio !== null && ratio > 1);
              const displaySum =
                item.stat.sum !== null ? item.stat.sum : item.stat.knownSum;
              // 首屏总量不能把"已知合计"当成完整总体：缺失时给 ≥ 限定符，全缺时显示待核
              const sumMissing = item.stat.sum === null;
              const sumFullyMissing = sumMissing && (item.stat.knownSum ?? 0) === 0;
              const knownSumTitle =
                item.key === 'purchase' && sumMissing
                  ? tf(
                      '已知合计 {known}，另有 {issues} 项待核',
                      'Known total {known}; {issues} pending audit',
                      {
                        known: fmtDtInt(item.stat.knownSum, locale),
                        issues: issueCount,
                      },
                    )
                  : undefined;
              const tooltipText = item.showDeductionTooltip
                ? formatDeductionSummaryTooltipText(
                    scopedSummary.netQuantities.trace,
                    null,
                    scopedRecvBreakdown,
                    locale,
                  )
                : undefined;
              const valueNode = item.isPercentValue ? (
                <div
                  className={`value mono${item.showDeductionTooltip ? ' dt-deduction-trigger' : ''}`}
                  data-deduction-summary={tooltipText}
                  style={{ color: over100 ? 'var(--dt-warn)' : undefined }}
                >
                  {fmtDtRecvPct(ratio, locale)}
                </div>
              ) : (
                <div
                  className={`value mono${item.showDeductionTooltip ? ' dt-deduction-trigger' : ''}`}
                  data-deduction-summary={tooltipText}
                  title={knownSumTitle}
                >
                  {item.key === 'purchase' && sumFullyMissing ? (
                    <span className="kpi-known-text">{t('待核', 'Pending')}</span>
                  ) : (
                    <>
                      {item.key === 'purchase' && sumMissing && (
                        <span className="kpi-known-mark" aria-hidden="true">
                          ≥
                        </span>
                      )}
                      {fmtDtInt(displaySum, locale)}
                      <span className="unit-suffix">
                        {td(scopedSummary.aggregatedUnit || '双')}
                      </span>
                    </>
                  )}
                </div>
              );

              return (
                <div
                  key={item.key}
                  className="dt-kpi"
                  data-kpi-card={item.key}
                  data-deduction-summary={tooltipText}
                >
                  <div className="kpi-meta-row">
                    <div className="label">{item.label}</div>
                    {issueCount > 0 && (
                      <button
                        type="button"
                        className="kpi-issue-trigger"
                        onClick={() =>
                          setDrawerState({
                            kind: 'qtyIssues',
                            fieldKey: item.key,
                            label: item.label,
                            isReceiveProgress: item.isPercentValue === true,
                          })
                        }
                      >
                        {tf('{count} 项待核', '{count} pending', { count: issueCount })}
                      </button>
                    )}
                  </div>
                  {item.showDeductionTooltip ? (
                    <DeductionTraceTooltip
                      title={item.tooltipTitle ?? item.label}
                      trace={scopedSummary.netQuantities.trace}
                      unitLabel={td(scopedSummary.aggregatedUnit || '双')}
                      rawPassRatio={item.rawPassRatio}
                      rawRecvRatio={item.rawRecvRatio}
                      receiveBreakdown={scopedRecvBreakdown}
                    >
                      {valueNode}
                    </DeductionTraceTooltip>
                  ) : (
                    valueNode
                  )}
                  {hasProgress && (
                    <div className="kpi-progress-wrap">
                      <NetProgressBar
                        variant="kpi"
                        tone={item.progressTone ?? 'good'}
                        ratio={ratio}
                        over100={over100}
                        overlayRatio={item.progressOverlayRatio}
                        overlayTone={item.progressOverlayTone}
                      />
                      <div className="progress-meta">
                        {item.progressParts ? (
                          item.progressParts.map((part) => (
                            <span key={part}>{part}</span>
                          ))
                        ) : (
                          <span>{item.progressLabel}</span>
                        )}
                        <strong className="mono">
                          {item.progressRightText ?? fmtDtPct(ratio, locale)}
                        </strong>
                      </div>
                    </div>
                  )}
                  {item.key === 'inTransit' && (
                    <div className="kpi-deduction-row">
                      <span className="dt-deduction-badge">
                        {tf('其中合格待分配 {val}', 'Passed Await {val}', {
                          val: fmtDtInt(scopedSummary.netQuantities.passedAwaiting.sum, locale),
                        })}
                      </span>
                      {(scopedSummary.netQuantities.deductedOccupiedKnownSum > 0 ||
                        scopedSummary.netQuantities.trace.hasOverflow) && (
                        <>
                          <DeductionTraceTooltip
                            title={item.tooltipTitle ?? item.label}
                            trace={scopedSummary.netQuantities.trace}
                            unitLabel={td(scopedSummary.aggregatedUnit || '双')}
                            rawPassRatio={item.rawPassRatio}
                            rawRecvRatio={item.rawRecvRatio}
                            receiveBreakdown={scopedRecvBreakdown}
                          >
                            <span
                              className="dt-deduction-badge dt-deduction-trigger"
                              data-deduction-summary={tooltipText}
                            >
                              {tf('已扣占用 {val}', 'Deducted {val}', {
                                val: fmtDtInt(
                                  scopedSummary.netQuantities.deductedOccupiedKnownSum,
                                  locale,
                                ),
                              })}
                            </span>
                          </DeductionTraceTooltip>
                          {scopedSummary.netQuantities.trace.hasOverflow && (
                            <span className="dt-deduction-badge is-warn">
                              {tf('溢出 {val}', 'Overflow {val}', {
                                val: fmtDtInt(
                                  scopedSummary.netQuantities.trace.unabsorbedOccupiedOverflow,
                                  locale,
                                ),
                              })}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

      {/* 顶部搜索与多维筛选控台 (置于统计行下方，滚动时自动吸顶停留，滚动时自动收起更多筛选) */}
      <section
        ref={consoleRef}
        className={`spu-v2-sticky-bar dt-console ${isScrolled ? 'is-sticky' : ''} ${mobileFilterOpen ? 'is-mobile-filters-open' : ''}`}
        aria-label={t('顶部固定搜索与筛选栏', 'Sticky Search & Filter Bar')}
      >
        <div className="dt-filter-main-bar">
          <div className="dt-filter-left-tools">
            <div className="dt-search-wrap">
              <Search className="dt-search-icon" aria-hidden="true" />
              <input
                type="text"
                aria-label={t(
                  '搜索 PR、PO、工厂、款号、颜色或 SKU',
                  'Search PR, PO, Plant, Style, Color, or SKU',
                )}
                placeholder={t(
                  '搜索 PR / PO / 工厂 / 款号 / 颜色 / SKU...',
                  'Search PR / PO / Plant / Style / Color / SKU...',
                )}
                value={searchDraft}
                className="dt-search-input"
                onCompositionStart={() => {
                  isComposingRef.current = true;
                }}
                onCompositionEnd={(e) => {
                  isComposingRef.current = false;
                  const val = e.currentTarget.value;
                  setSearchDraft(val);
                  handleSetFilter('search', val);
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchDraft(val);
                  if (!val.trim()) onSearchCleared?.();
                }}
              />
              {searchDraft && (
                <button
                  type="button"
                  className="dt-search-clear"
                  aria-label={t('清空搜索', 'Clear search')}
                  title={t('清空搜索', 'Clear search')}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={() => {
                    setSearchDraft('');
                    handleSetFilter('search', '');
                    onSearchCleared?.();
                  }}
                >
                  <X size={10} />
                </button>
              )}
            </div>

            {/* 订单范围 Tab 切换：置于排序前 */}
            <div
              className="period-switch dt-period-tabs"
              role="tablist"
              aria-label={t('订单范围', 'Order Scope')}
              data-testid="dt-period-tabs"
            >
              {periodOptions.map((opt) => {
                const isActive = viewState.filters.period === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`dt-period-tab-btn ${isActive ? 'is-active' : ''}`}
                    onClick={() =>
                      handleSetFilter(
                        'period',
                        opt.key as 'all' | DeliveryTrackingPeriod,
                      )
                    }
                  >
                    {opt.shortLabel !== opt.label ? (
                      <>
                        <span className="dt-period-label-full">{opt.label}</span>
                        <span className="dt-period-label-short">{opt.shortLabel}</span>
                      </>
                    ) : (
                      <span>{opt.label}</span>
                    )}
                    {typeof opt.count === 'number' && (
                      <span className="dt-tab-count">{opt.count}</span>
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className={`dt-mobile-filter-toggle ${mobileFilterOpen ? 'is-active' : ''} ${mobileSecondaryFilterCount > 0 ? 'has-filters' : ''}`}
              onClick={() => setMobileFilterOpen((prev) => !prev)}
              aria-expanded={mobileFilterOpen}
              aria-label={t('筛选条件', 'Filters')}
            >
              <Filter size={12} aria-hidden="true" />
              <span>{t('筛选', 'Filter')}</span>
              {mobileSecondaryFilterCount > 0 && (
                <span className="dt-mobile-filter-badge mono">{mobileSecondaryFilterCount}</span>
              )}
              {mobileFilterOpen ? (
                <ChevronUp size={12} aria-hidden="true" />
              ) : (
                <ChevronDown size={12} aria-hidden="true" />
              )}
            </button>

            <div className="dt-sort-wrap">
              <SortFilterPopover
                value={viewState.sort}
                options={sortPopoverOptions}
                onChange={(val) =>
                  setViewState((prev) => ({
                    ...prev,
                    sort: val as DeliveryTrackingSortKey,
                  }))
                }
              />
            </div>

            <div className="dt-filter-secondary-group">
              <SimpleSelectFilterPopover
                label={t('工厂:', 'Plant:')}
                title={t('工厂筛选', 'Plant Filter')}
                value={viewState.filters.factory}
                options={factoryPopoverOptions}
                onChange={(val) => handleSetFilter('factory', val)}
              />

              <SimpleSelectFilterPopover
                label={t('分类:', 'Category:')}
                title={t('分类筛选', 'Category Filter')}
                value={viewState.filters.group}
                options={categoryPopoverOptions}
                onChange={(val) =>
                  handleSetFilter('group', val as 'all' | DeliveryTrackingGroupCategory)
                }
              />

              {hasActiveFilters && (
                <button
                  type="button"
                  className="dt-mobile-reset-btn"
                  onClick={handleResetFilters}
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>{t('重置筛选', 'Reset')}</span>
                  {activeFilterCount > 0 && (
                    <span className="dt-count-pill">{activeFilterCount}</span>
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="dt-filter-right-tools">
            <Button
              variant="outline"
              size="sm"
              className="dt-advanced-toggle"
              data-active={advancedOpen || hasAdvancedActive}
              onClick={() => setAdvancedOpen((prev) => !prev)}
              aria-expanded={advancedOpen}
              aria-label={t('更多筛选', 'More Filters')}
            >
              <SlidersHorizontal className="dt-tool-icon" />
              <span>{t('更多筛选', 'More Filters')}</span>
              {hasAdvancedActive && <span className="dt-dot-badge" />}
              {advancedOpen ? (
                <ChevronUp className="dt-arrow-icon" />
              ) : (
                <ChevronDown className="dt-arrow-icon" />
              )}
            </Button>

            {hasActiveFilters && (
              <Button
                variant="ghost"
                size="sm"
                className="dt-reset-btn"
                onClick={handleResetFilters}
              >
                <RotateCcw className="dt-tool-icon" />
                <span>{t('重置筛选', 'Reset Filters')}</span>
                {activeFilterCount > 0 && (
                  <span className="dt-count-pill">{activeFilterCount}</span>
                )}
              </Button>
            )}
          </div>
        </div>

        {/* 更多筛选展开面板（默认收起） */}
        <div
          className={`dt-advanced-panel ${advancedOpen ? 'is-open' : 'is-collapsed'}`}
        >
          <div className="dt-filter-row">
            <span className="dt-filter-label">{t('收货状态', 'Receiving')}</span>
            <div className="dt-filter-chips">
              {receiptPopoverOptions.map((opt) => (
                <FilterChipButton
                  key={opt.key}
                  label={opt.label}
                  active={viewState.filters.receipt === opt.key}
                  isDefault={opt.key === 'all'}
                  onClick={() =>
                    handleSetFilter(
                      'receipt',
                      opt.key as 'all' | DeliveryTrackingReceiveStatus,
                    )
                  }
                />
              ))}
            </div>
          </div>

          <div className="dt-filter-row">
            <span className="dt-filter-label">{t('专题聚焦', 'Topics')}</span>
            <div className="dt-filter-chips">
              {topics.map((item) => (
                <FilterChipButton
                  key={item.key}
                  label={item.label}
                  active={viewState.filters.topic === item.key}
                  isDefault={item.key === 'all'}
                  onClick={() => handleSetFilter('topic', item.key)}
                />
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 三视图主面板 */}
      <section
        className={`dt-card dt-view-panel${isCardGridView ? ' is-card-grid-view' : ''}${isRefreshingQuery ? ' is-refreshing' : ''}`}
        aria-label={t('三视图工作台', '3-View Workbench')}
      >
        <div className="card-head">
          <div className="card-head-left">
            <h2>
              {viewState.view === 'factory'
                ? t('工厂汇总视图', 'Plant Summary View')
                : viewState.view === 'pr'
                  ? t('PR 需求单视图', 'PR Orders View')
                  : t('鞋款明细视图', 'Style Details View')}
            </h2>

            <div className="view-tabs" role="tablist" aria-label={t('三视图切换', 'Switch View')}>
              <button
                type="button"
                role="tab"
                aria-selected={viewState.view === 'factory'}
                className={viewState.view === 'factory' ? 'is-active' : ''}
                onClick={() =>
                  setViewState((prev) =>
                    switchDeliveryTrackingPresentation(prev, { view: 'factory' }),
                  )
                }
              >
                {tf('工厂汇总 ({count})', 'Plants ({count})', {
                  count: viewTabCounts.factory,
                })}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewState.view === 'pr'}
                className={viewState.view === 'pr' ? 'is-active' : ''}
                onClick={() =>
                  setViewState((prev) =>
                    switchDeliveryTrackingPresentation(prev, { view: 'pr' }),
                  )
                }
              >
                {tf('PR 需求单 ({count})', 'PR Orders ({count})', {
                  count: viewTabCounts.pr,
                })}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewState.view === 'style'}
                className={viewState.view === 'style' ? 'is-active' : ''}
                onClick={() =>
                  setViewState((prev) =>
                    switchDeliveryTrackingPresentation(prev, { view: 'style' }),
                  )
                }
              >
                {tf('鞋款明细 ({count})', 'Styles ({count})', {
                  count: viewTabCounts.style,
                })}
              </button>
            </div>
            {isRefreshingQuery && (
              <span
                className="dt-inline-refresh-pill"
                role="status"
                aria-live="polite"
                data-testid="dt-inline-refresh-pill"
              >
                <span className="dt-inline-refresh-dot" aria-hidden="true" />
                {isRefreshingScope
                  ? t('筛选更新中…', 'Updating filter…')
                  : t('视图切换中…', 'Switching view…')}
              </span>
            )}
          </div>

          <div className="card-head-right">
            <div className="dt-summary-compact" aria-label={t('当前筛选规模与状态', 'Filtered Scope Summary')}>
              <span>
                {t('唯一 PR', 'PRs')} <strong>{scopedSummary.prCount}</strong>
              </span>
              <span>
                {t('唯一款', 'Styles')} <strong>{scopedSummary.styleCount}</strong>
              </span>
              <span>
                SKU <strong>{scopedSummary.skuCount}</strong>
              </span>
              <span>
                {t('明细', 'Rows')} <strong>{scopedSummary.rowCount}</strong>
              </span>
              {scopedSummary.noPrRows > 0 && (
                <span className="dt-badge warn">
                  {tf('无PR {count}', 'No PR {count}', { count: scopedSummary.noPrRows })}
                </span>
              )}
              {scopedSummary.isSelfAggregated ? (
                <span
                  className="dt-badge blue"
                  title={t(
                    '当前筛选范围全为非鞋部件，已自洽汇总自身数量',
                    'Scope contains only non-footwear parts; summed using unit-native quantities',
                  )}
                >
                  {tf('非鞋类自身汇总 {count}', 'Non-Footwear {count}', {
                    count: scopedSummary.rowCount,
                  })}
                </span>
              ) : scopedSummary.unitUnknownRows > 0 ? (
                <span className="dt-badge warn">
                  {tf('非鞋/待核 {count}', 'Other/Audit {count}', {
                    count: scopedSummary.unitUnknownRows,
                  })}
                </span>
              ) : null}
            </div>
            <span className="dt-head-divider" aria-hidden="true" />
            <div className="spu-v2-card-actions" aria-label={t('导出当前筛选数据', 'Export Filtered Data')}>
              <button
                type="button"
                className="mini-btn"
                disabled={exporting || (remoteQueryEnabled && !exactResolvedVersion)}
                onClick={() => void handleExportCsv('groups')}
              >
                {t('导出当前分组', 'Export Groups')}
              </button>
              <button
                type="button"
                className="mini-btn"
                disabled={exporting || (remoteQueryEnabled && !exactResolvedVersion)}
                onClick={() => void handleExportCsv('details')}
              >
                {t('导出采购明细', 'Export Details')}
              </button>
            </div>
          </div>
          {isRefreshingQuery && <div className="dt-panel-refresh-bar" aria-hidden="true" />}
        </div>

        {renderedView === 'style' && viewState.stylePresentation === 'table'
          ? renderGroupTable(visibleGroups, renderedView)
          : renderedView === 'style'
            ? renderStylePosterCards(visibleGroups)
            : renderGroupTable(visibleGroups, renderedView)}

        {renderBatchFooter()}

        {renderTopicPanel()}
      </section>

      {isActive && renderDrawer()}
      <ImageHoverPreviewCard image={isActive ? hoveredImage : undefined} />
      <ImagePreviewModal image={isActive ? activeImage : undefined} onClose={closeImagePreview} />

      {isActive && contextMenuTarget && (
        <MaintenanceContextMenu
          target={contextMenuTarget}
          onClose={() => setContextMenuTarget(null)}
          currentPage="deliveryTracking"
        />
      )}
      </div>
    </DeductionPopoverContext.Provider>
  );
};

export default DeliveryTrackingPage;
