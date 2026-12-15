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
  buildDeliveryTrackingFromTable5B,
  DELIVERY_TRACKING_DEMO_TMS_BY_SKU,
  DELIVERY_TRACKING_DEMO_TODAY,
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
  prodAwaitLabel = '待分配总占比',
}: {
  recvRatio: number | null;
  passedAwaitingRatio: number | null;
  inProductionRatio: number | null;
  prodAwaitRatio?: number | null;
  segments: { segRecvPct: number; segPassPct: number; segInProdPct: number };
  prodAwaitLabel?: string;
}): string {
  const coveredPct = segments.segRecvPct + segments.segPassPct + segments.segInProdPct;
  const gapPct =
    recvRatio !== null &&
    passedAwaitingRatio !== null &&
    inProductionRatio !== null &&
    100 - coveredPct >= 0.5
      ? Math.max(0, 100 - coveredPct)
      : 0;
  return `收货进度(已收+待发): ${formatDeliveryTrackingReceiveProgressPct(recvRatio)} · 合格待分配: ${formatDeliveryTrackingPct(passedAwaitingRatio)} · 生产中: ${formatDeliveryTrackingPct(inProductionRatio)}${prodAwaitRatio !== undefined ? ` · ${prodAwaitLabel}: ${formatDeliveryTrackingPct(prodAwaitRatio)}` : ''}${gapPct > 0 ? ` · 截单/结单等未在途差额: ${gapPct.toFixed(1)}%` : ''}`;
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
  const segments = computePipelineSegments(recvRatio, passedAwaitingRatio, inProductionRatio);
  const showPassed = segments.segPassPct > 0 || (passedAwaitingSum ?? 0) > 0;

  return (
    <div className="mini-card-progress-section is-pipeline">
      <div className="mini-prog-pipeline-label">
        <div className="mini-prog-pipeline-item">
          <span className={`prog-dot ${recvOver100 ? 'warn-dot' : 'recv-dot'}`} />
          <span className="prog-title">收货</span>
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
            {formatDeliveryTrackingReceiveProgressPct(recvRatio)}
          </span>
        </div>
        {showPassed && (
          <div className="mini-prog-pipeline-item">
            <span className="prog-dot pass-dot" />
            <span className="prog-title">可分配</span>
            <span className="mono bold" style={{ color: 'var(--dt-good)' }}>
              {formatDeliveryTrackingPct(passedAwaitingRatio)}
            </span>
          </div>
        )}
        <div className="mini-prog-pipeline-item">
          <span className="prog-dot inprod-dot" />
          <span className="prog-title">在产</span>
          <span className="mono bold" style={{ color: 'var(--dt-inprod)' }}>
            {formatDeliveryTrackingPct(inProductionRatio)}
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
  );
  const unitLabel = summary.aggregatedUnit || '双';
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
        <span className={labelCls}>下单</span>
        <span className={valueCls}>
          {formatDeliveryTrackingInt(summary.quantities.purchase.sum)}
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
          <span className={labelCls}>生产待分配</span>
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
            {formatDeliveryTrackingInt(summary.netQuantities.productionAwaiting.sum)}
          </span>
        </div>
      </DeductionTraceTooltip>
      <div className={itemCls}>
        <span className={labelCls}>生产中</span>
        <span className={valueCls} style={{ color: 'var(--dt-inprod)' }}>
          {formatDeliveryTrackingInt(summary.netQuantities.inProduction.sum)}
        </span>
      </div>
      <div className={itemCls}>
        <span className={labelCls}>合格待分配</span>
        <span
          className={valueCls}
          style={{ color: passedAwaitKnown > 0 ? 'var(--dt-good)' : 'var(--dt-ink-2)' }}
        >
          {formatDeliveryTrackingInt(summary.netQuantities.passedAwaiting.sum)}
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
          <span className={labelCls}>工厂待发占用</span>
          <span
            className={valueCls}
            style={{ color: occupiedSum > 0 ? 'var(--dt-accent)' : 'var(--dt-ink-2)' }}
          >
            {formatDeliveryTrackingInt(occupiedSum)}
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
  return (
    <>
      <div className="dt-factory-popover-header">
        <span>全部生产状态</span>
        <span className="dt-factory-popover-count">共 {statusDist.length} 项</span>
      </div>
      <div className="dt-factory-popover-list">
        {statusDist.map(([st, cnt]) => {
          const share =
            totalRows > 0 ? Math.max(0, Math.min(100, Math.round((cnt / totalRows) * 100))) : 0;
          return (
            <div key={st} className="dt-factory-popover-item">
              <div className="dt-factory-item-top">
                <span className="dt-factory-name">{st}</span>
                <span className="dt-factory-nums mono">
                  {cnt} 行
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
  const totalCount = badges.reduce((acc, badge) => acc + badge.count, 0);
  return (
    <>
      <div className="dt-risk-badges-popover-header">
        <span>全部风险状态</span>
        <span className="dt-risk-badges-popover-count">{badges.length} 项</span>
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
): string {
  const parts = [
    `生产待分配 ${formatDeliveryTrackingInt(trace.postDeductedProductionAwaiting)}`,
    `生产中 ${formatDeliveryTrackingInt(trace.postDeductedInProduction)}`,
    `合格待分配 ${formatDeliveryTrackingInt(trace.postDeductedPassedAwaiting)}`,
  ];
  if (receiveBreakdown) {
    parts.push(
      `收货进度 ${formatDeliveryTrackingReceiveProgressPct(receiveBreakdown.ratio)} =（收货 ${formatDeliveryTrackingInt(receiveBreakdown.received)} + 待发货 ${formatDeliveryTrackingInt(receiveBreakdown.allocatedToShip)}）/ 下单 ${formatDeliveryTrackingInt(receiveBreakdown.purchase)}`,
    );
  }
  parts.push(
    `扣前原值(PMC合格 ${formatDeliveryTrackingInt(trace.rawPassed)} / PMC收货 ${formatDeliveryTrackingInt(trace.rawReceived)} / 扣前在途 ${formatDeliveryTrackingInt(trace.rawInTransit)})`,
    `表5A占用 ${formatDeliveryTrackingInt(trace.skuOccupiedTotal)}`,
    `已扣占用 ${formatDeliveryTrackingInt(trace.deductedFromInTransit)}`,
  );
  if (singleTrace?.fifoRank !== null && singleTrace?.fifoRank !== undefined) {
    parts.push(`FIFO顺位 #${singleTrace.fifoRank}`);
  }
  if (trace.priorOrdersSummary.length > 0) {
    parts.push(`其他订单先扣 ${trace.priorOrdersSummary.length} 笔`);
  }
  if (trace.hasOverflow) {
    parts.push(`未消化占用余量 ${formatDeliveryTrackingInt(trace.unabsorbedOccupiedOverflow)}`);
  }
  if (trace.hasTmsDiff) {
    parts.push(
      `TMS口径差额 ${trace.tmsCrossSystemDiff && trace.tmsCrossSystemDiff > 0 ? '+' : ''}${formatDeliveryTrackingInt(trace.tmsCrossSystemDiff)}`,
    );
  }
  if (singleTrace && !singleTrace.isEligible && singleTrace.ineligibleReason) {
    parts.push(`未扣减：${singleTrace.ineligibleReason}`);
  }
  return parts.join(' · ');
}

/**
 * 抽屉内的数量呈现：真零弱化、缺失用警示色。
 * 库存语境里 0 是最强信号，不能和 800 同字号同粗细同颜色。
 */
function renderDrawerQty(value: number | null | undefined) {
  if (value === null || value === undefined) {
    return <span className="dt-qty is-unknown">待核</span>;
  }
  return (
    <span className={`dt-qty${value === 0 ? ' is-zero' : ''}`}>
      {formatDeliveryTrackingInt(value)}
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
  unitLabel = '双',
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
  const briefTitle = `点击查看详情 · ${formatDeductionSummaryTooltipText(
    trace,
    singleTrace,
    receiveBreakdown,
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
              <span className="dt-deduction-cell-label">生产待分配</span>
              <span className="dt-deduction-cell-val is-primary">
                {formatDeliveryTrackingInt(trace.postDeductedProductionAwaiting)} {unitLabel}
              </span>
            </div>
            <div className="dt-deduction-cell">
              <span className="dt-deduction-cell-label">生产中</span>
              <span className="dt-deduction-cell-val">
                {formatDeliveryTrackingInt(trace.postDeductedInProduction)} {unitLabel}
              </span>
            </div>
            <div className="dt-deduction-cell">
              <span className="dt-deduction-cell-label">PMC 合格待分配</span>
              <span className="dt-deduction-cell-val">
                {formatDeliveryTrackingInt(trace.postDeductedPassedAwaiting)} {unitLabel}
              </span>
            </div>
          </div>

          <div className="dt-deduction-section">
            合格待分配按采购单计算，扣除已收货及待发占用，不超过该单的生产待分配量。
          </div>

          {receiveBreakdown && (
            <div className="dt-deduction-section">
              <div className="dt-deduction-kv">
                <span>收货进度 =（收货数 + 待发货数）/ 下单数</span>
                <strong
                  className="mono"
                  style={receiveBreakdown.over100 ? { color: 'var(--dt-warn)' } : undefined}
                >
                  {formatDeliveryTrackingReceiveProgressPct(receiveBreakdown.ratio)}
                </strong>
              </div>
              <div className="dt-deduction-kv">
                <span>（收货 {formatDeliveryTrackingInt(receiveBreakdown.received)} + 待发货 {formatDeliveryTrackingInt(receiveBreakdown.allocatedToShip)}）</span>
                <strong className="mono">
                  / 下单 {formatDeliveryTrackingInt(receiveBreakdown.purchase)} {unitLabel}
                </strong>
              </div>
            </div>
          )}

          <div className="dt-deduction-section">
            <div className="dt-deduction-kv">
              <span>扣减前 PMC 合格数</span>
              <strong className="mono">
                {formatDeliveryTrackingInt(trace.rawPassed)} {unitLabel}
              </strong>
            </div>
            <div className="dt-deduction-kv">
              <span>PMC 收货数</span>
              <strong className="mono">
                {formatDeliveryTrackingInt(trace.rawReceived)} {unitLabel}
              </strong>
            </div>
            <div className="dt-deduction-kv">
              <span>扣减前在途数</span>
              <strong className="mono">
                {formatDeliveryTrackingInt(trace.rawInTransit)} {unitLabel}
              </strong>
            </div>
            {(rawPassRatio !== undefined || rawRecvRatio !== undefined) && (
              <>
                <div className="dt-deduction-kv">
                  <span>扣减前生产合格率</span>
                  <strong className="mono">{formatDeliveryTrackingPct(rawPassRatio)}</strong>
                </div>
                <div className="dt-deduction-kv">
                  <span>扣减前收货完成率</span>
                  <strong className="mono">{formatDeliveryTrackingPct(rawRecvRatio)}</strong>
                </div>
              </>
            )}
          </div>

          <div className="dt-deduction-section">
            <div className="dt-deduction-kv">
              <span>表 5A 占用库存合计（SKU去重）</span>
              <strong className="mono">
                {formatDeliveryTrackingInt(trace.skuOccupiedTotal)} {unitLabel}
              </strong>
            </div>
            <div className="dt-deduction-kv">
              <span>本单/本组扣除占用</span>
              <strong className="mono">
                -{formatDeliveryTrackingInt(trace.deductedFromInTransit)} {unitLabel}
              </strong>
            </div>
            {singleTrace && !singleTrace.isEligible && singleTrace.ineligibleReason && (
              <div className="dt-deduction-note">
                未参与 FIFO 扣减：{singleTrace.ineligibleReason}
                {singleTrace.ineligibleReason === '已取消' ||
                singleTrace.ineligibleReason === '已完结' ||
                singleTrace.ineligibleReason === '在途为0或无待发'
                  ? '（净待分配已按 0 计）'
                  : '（保留待核，不默计为 0）'}
              </div>
            )}
            {trace.priorOrdersSummary.length > 0 && (
              <div className="dt-deduction-prior-list">
                <div style={{ fontSize: 10.5, fontWeight: 600 }}>
                  同 SKU 其他订单优先扣减（{trace.priorOrdersSummary.length} 笔）
                </div>
                {priorVisible.map((p, idx) => (
                  <div
                    key={`${p.purchaseOrderNo}-${p.demandOrderNo}-${idx}`}
                    className="dt-deduction-prior-item mono"
                  >
                    <span>
                      {p.purchaseOrderNo || p.demandOrderNo || '无单号'}
                      {p.orderDate ? ` (${p.orderDate})` : ''}
                    </span>
                    <strong>
                      {formatPurchasePoolPriorOrderPhases(p, formatDeliveryTrackingInt)}
                    </strong>
                  </div>
                ))}
                {priorHiddenCount > 0 && (
                  <div style={{ fontSize: 10, color: 'var(--dt-ink-2)' }}>
                    另有 {priorHiddenCount} 笔优先扣减记录
                  </div>
                )}
              </div>
            )}
            {trace.hasOverflow && (
              <div className="dt-deduction-warn">
                占用超额溢出：未消化占用余量 {formatDeliveryTrackingInt(trace.unabsorbedOccupiedOverflow)}{' '}
                {unitLabel}（单行净值已按 0 截断，绝不为负）
              </div>
            )}
            {trace.hasTmsDiff && (
              <div className="dt-deduction-note">
                TMS 工厂可用 {formatDeliveryTrackingInt(trace.table5aPassedAwaiting)} {unitLabel}
                （汇总全部有 TMS 数值的 SKU）。
                可比 SKU 差额（TMS 减 PMC，按全量采购单）{' '}
                {(trace.tmsCrossSystemDiff ?? 0) > 0 ? '+' : ''}
                {formatDeliveryTrackingInt(trace.tmsCrossSystemDiff)} {unitLabel}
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

  return Array.from(buckets.entries()).map(([key, bucket]) => ({
    key,
    color: bucket.color,
    size: bucket.size,
    labelText:
      selectedColor === 'all'
        ? `${bucket.color ? `${bucket.color} ` : ''}${bucket.size}`
        : bucket.size,
    rows: bucket.rows,
    summary: summarizeDeliveryTrackingRows(bucket.rows),
  }));
}

function formatDayValue(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  return `${value}天`;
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
): string {
  const viewName =
    view === 'factory' ? '工厂汇总' : view === 'pr' ? 'PR需求单' : '鞋款明细';
  const headers = [
    '分组维度',
    '分组名称',
    '原厂或关联说明',
    '唯一PR数',
    '唯一款数',
    '唯一SKU数',
    '明细行数',
    '下单数量(双)',
    '生产中(双)',
    '生产完成度',
    '生产待分配(双)',
    '待分配占比',
    '合格待分配(双)',
    '合格待配占比',
    '本单分摊待发(双)',
    '收货进度',
    '已扣占用(双)',
    '合格数(扣前PMC)(双)',
    '收货数(扣前PMC)(双)',
    '在途余额(扣前PMC)(双)',
    '过承诺未填行数',
    '晚于承诺行数',
    '货期超阈值行数',
    '数据待核行数',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const g of groups) {
    const s = g.summary;
    const r = getGroupRiskCount(g.rows);
    const completionRatio = calculateCompletionRatio(s.netQuantities.inProductionRatio);
    const contextText =
      view === 'factory'
        ? [...new Set(g.rows.map((row) => row.sourceFactory || row.factory))].join(' / ')
        : view === 'pr'
          ? [...new Set(g.rows.map((row) => row.factory))].join(' / ')
          : [...new Set(g.rows.map((row) => row.group))].join(' / ');
    const rowCells = [
      viewName,
      g.label,
      contextText,
      s.prCount,
      s.styleCount,
      s.skuCount,
      s.rowCount,
      s.quantities.purchase.sum ?? s.quantities.purchase.knownSum,
      s.netQuantities.inProduction.sum ?? s.netQuantities.inProduction.knownSum,
      formatDeliveryTrackingPct(completionRatio),
      s.netQuantities.productionAwaiting.sum ?? s.netQuantities.productionAwaiting.knownSum,
      formatDeliveryTrackingPct(s.netQuantities.productionAwaitingRatio),
      s.netQuantities.passedAwaiting.sum ?? s.netQuantities.passedAwaiting.knownSum,
      formatDeliveryTrackingPct(s.netQuantities.passedAwaitingRatio),
      s.receiveProgressNet.allocatedToShipKnownSum,
      formatDeliveryTrackingReceiveProgressPct(s.receiveProgressNet.ratio),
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

function formatRowDeductionCsvNote(r: DeliveryTrackingNormalizedRow): string {
  return formatPurchasePoolDeductionNote(r.deductionTrace, {
    occupiedLabel: '表5A占用',
    emptyFallback: '',
  });
}

export function buildDeliveryTrackingDetailsCsv(
  rows: readonly DeliveryTrackingNormalizedRow[],
): string {
  const headers = [
    '源行ID',
    '归并工厂',
    '原始工厂',
    '需求单号(PR)',
    '采购单号(PO)',
    '款号',
    '颜色',
    '尺码',
    'SKU',
    '原始采购类型',
    '归并采购分类',
    '单位',
    '时间分区',
    '下单日期',
    '需求日期',
    '承诺开始',
    '承诺结束',
    '实际开始',
    '实际结束',
    '生产中',
    '合格待分配',
    '生产待分配',
    '本单分摊待发',
    '顺延占用说明',
    '原始下单数',
    '扣减前PMC合格数',
    'PMC收货数',
    '收货进度',
    '扣减前在途数',
    '收货完成状态',
    '承诺周期(天)',
    '实际周期(天)',
    '阈值上限(天)',
    '超阈值判定',
    '原始齐料',
    '齐料状态',
    '原始生产状态',
    'PMC超期判断',
    '状态冲突说明',
    '数据待核标记',
    '事件原文',
    'PMC反馈原文',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    const rowRecvNet = calculateDeliveryTrackingReceiveProgressNet([r]);
    const rowCells = [
      r.id ?? '',
      r.factory,
      r.sourceFactory ?? '',
      r.pr ?? '',
      r.po ?? '',
      r.style ?? '',
      r.color ?? '',
      r.size ?? '',
      r.sku ?? '',
      r.purchaseTypeRaw ?? '',
      r.group,
      r.unit ?? '',
      r.period,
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
      formatRowDeductionCsvNote(r),
      r.purchaseQty ?? '',
      r.passedQty ?? '',
      r.receivedQty ?? '',
      formatDeliveryTrackingReceiveProgressPct(rowRecvNet.ratio),
      r.inTransitQty ?? '',
      r.receiveStatus,
      r.threshold.promiseDays ?? '',
      r.threshold.actualDays ?? '',
      r.threshold.limit ?? '',
      r.threshold.hit ?? (r.threshold.incomplete ? '周期不完整' : '未超阈值'),
      r.materialRaw ?? '',
      r.material,
      r.prodStatusRaw ?? '',
      r.pmcOverdueRaw ?? '',
      r.conflicts.join('；'),
      r.flags.quality ? '待核' : '正常',
      r.eventText ?? '',
      r.pmcFeedback ?? '',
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
) {
  const badges: RiskBadgeItem[] = [];
  if (r.overdue > 0) {
    badges.push({ key: 'overdue', cls: 'danger', text: `超期未结 ${r.overdue}`, count: r.overdue });
  }
  if (r.lateActual > 0) {
    badges.push({
      key: 'late',
      cls: 'warn',
      text: `延期完结 ${r.lateActual}`,
      count: r.lateActual,
    });
  }
  if (r.threshold > 0) {
    badges.push({
      key: 'threshold',
      cls: 'warn',
      text: `超阈值 ${r.threshold}`,
      count: r.threshold,
    });
  }
  if (r.overReceived > 0) {
    badges.push({
      key: 'overRecv',
      cls: 'warn',
      text: `超收 ${r.overReceived}`,
      count: r.overReceived,
    });
  }
  if (r.quality > 0) {
    badges.push({ key: 'quality', cls: 'warn', text: `待核 ${r.quality}`, count: r.quality });
  }
  if (badges.length === 0) {
    badges.push({ key: 'normal', cls: 'good', text: '正常推进', count: rowCount });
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
            aria-label={`${b.text} · 全部风险状态（共 ${badges.length} 项）`}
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
    return (
      <div className="badge-stack">
        {visible.map((b) => renderBadge(b))}
        <Tooltip delayDuration={280} disableHoverableContent>
          <TooltipTrigger asChild>
            <span
              className="dt-badge dt-badge-more is-clickable"
              data-testid="dt-badge-more"
              data-title={`全部状态 (${badges.length})：${allText}`}
              aria-label={`全部状态 (${badges.length})：${allText}`}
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
  const categoryLabels = categories.length > 0 ? categories : ['待分类'];
  const categoryTitle =
    categories.length > 1 ? `跨分类（${categories.join(' + ')}）` : categoryLabels[0];

  const metricsRowWrapElement = (
    <div className="spu-v2-metrics-row-wrap">
      <div className="spu-v2-metrics-primary">
        <div className="spu-v2-metric-box">
          <div className="m-label">
            <span>下单总数</span>
            <span className="mono">{s.prCount} PR</span>
          </div>
          <div className="m-val mono">{formatDeliveryTrackingInt(s.quantities.purchase.sum)}</div>
        </div>
        <div className="spu-v2-metric-box">
          <div className="m-label">
            <span>生产中</span>
            <span className="mono">完成 {formatDeliveryTrackingPct(completionRatio)}</span>
          </div>
          <div className="m-val mono" style={{ color: 'var(--dt-inprod)' }}>
            {formatDeliveryTrackingInt(s.netQuantities.inProduction.sum)}
          </div>
        </div>
      </div>

      <div className="spu-v2-progress-col">
        <DeductionTraceTooltip
          title={`${g.label} · 生产待分配与占用扣减溯源`}
          trace={s.netQuantities.trace}
          unitLabel={s.aggregatedUnit || '双'}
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
            )}
          >
            <span>
              生产待分配{' '}
              <strong>
                {formatDeliveryTrackingInt(s.netQuantities.productionAwaiting.sum)}
              </strong>
            </span>
            <span className="mono">
              可分配 {formatDeliveryTrackingInt(s.netQuantities.passedAwaiting.sum)} · 占用{' '}
              {formatDeliveryTrackingInt(s.netQuantities.deductedOccupiedKnownSum)}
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
            收货进度{' '}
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
              {formatDeliveryTrackingReceiveProgressPct(recvNet.ratio)}
            </strong>
          </span>
          <span className="mono">
            收{formatDeliveryTrackingInt(recvNet.receivedKnownSum)}+发
            {formatDeliveryTrackingInt(recvNet.allocatedToShipKnownSum)}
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
          <span className="s-label">预估/实际货期</span>
          <span className="s-val mono">
            {formatDayValue(g.maxPromiseLeadDays)} / {formatDayValue(g.maxActualLeadDays)}
          </span>
        </div>
        <div className="sec-item">
          <span className="s-label">齐料覆盖</span>
          <span className="s-val mono">
            {mat.rate !== null ? formatDeliveryTrackingPct(mat.rate) : '未标注'}
          </span>
        </div>
        <div className="sec-item">
          <span className="s-label">跟进记录</span>
          <span className="s-val mono">
            {evt.withEvent}/{s.rowCount} 行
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
          aria-label={`展开 ${g.label} 颜色大图与尺码 SKU 明细`}
          onClick={(e) => onToggleExpand(g.key, e.currentTarget)}
          onMouseEnter={onClearImageHover}
        >
          {imgSrc ? (
            <SpuCardImage
              src={imgSrc}
              alt={`${g.label} 商品图`}
              size="card"
              eager={cardIndex < 6}
              rootMargin="300px 0px"
              fetchPriority={cardIndex < 2 ? 'high' : undefined}
            />
          ) : (
            <div className="poster-fallback">
              <span className="mono">{g.label}</span>
              <span>暂无商品图</span>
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
                {renderRiskBadgesContent(g.risk, s.rowCount, 1, onClearImageHover)}
              </div>
            </div>
          )}
          {!isOpen && (
            <div className="poster-bottom-bar">
              <div className="poster-bottom-meta">
                <div className="spu-v2-code mono">
                  <CopyableCode
                    code={g.label}
                    label="款号"
                    className="spu-code-copy-btn"
                    textClassName="mono"
                    inline
                  />
                </div>
                <div className="spu-v2-factory-sub">
                  {factories.join('、')} · {colors.length} 色 · {s.skuCount} SKU
                </div>
              </div>
              <span className={`dt-badge ${allReceived ? 'good' : 'blue'}`}>
                {allReceived ? '全部收货' : '未收完'}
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
                    label="款号"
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
                    {factories.join('、')} · {colors.length} 色 · {s.skuCount} SKU
                  </span>
                  <span className={`dt-badge ${allReceived ? 'good' : 'blue'}`}>
                    {allReceived ? '全部收货' : '未收完'}
                  </span>
                </div>
                <div className="spu-v2-expanded-date-line">
                  <span className="mono spu-v2-expanded-date-range">
                    下单 {formatOrderDateRangeText(orderRange)} · 承诺 {promiseEndRange.max || '—'}
                  </span>
                </div>
                <div className="spu-v2-expanded-risk-badges">
                  {renderRiskBadgesContent(g.risk, s.rowCount, 3, onClearImageHover)}
                </div>
              </div>

              {metricsRowWrapElement}

              <div className="spu-v2-card-actions spu-v2-expanded-actions-col">
                <button
                  type="button"
                  className="mini-btn expand-trigger-btn"
                  onClick={(e) => onToggleExpand(g.key, e.currentTarget)}
                >
                  收起色卡
                </button>
                {baseGroup.summary.rowCount > 0 && (
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => onOpenGroupDrawer(baseGroup)}
                  >
                    明细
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
                  title={`下单 ${formatOrderDateRangeText(orderRange)} · 承诺 ${promiseEndRange.max || '—'}`}
                >
                  <span className="dt-card-date-line">
                    下单 {formatOrderDateRangeText(orderRange)}
                  </span>
                  <span className="dt-card-date-line">承诺 {promiseEndRange.max || '—'}</span>
                </span>
                <div className="spu-v2-card-actions">
                  <button
                    type="button"
                    className="mini-btn expand-trigger-btn"
                    onClick={(e) => onToggleExpand(g.key, e.currentTarget)}
                  >
                    展开 {colors.length} 色
                  </button>
                  {baseGroup.summary.rowCount > 0 && (
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => onOpenGroupDrawer(baseGroup)}
                    >
                      明细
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
) {
  const s = g.summary;
  const {
    factories, sourceFactories, categories, mat, evt, prFactoryDist, prStatusDist, allPos, poDist,
    maxPromiseLeadDays, maxActualLeadDays,
  } = g;
  const prStatusTotalRows = prStatusDist.reduce((acc, [, cnt]) => acc + cnt, 0);
  const poSummaryText =
    allPos.length === 0
      ? '无PO'
      : allPos.length <= 2
        ? allPos.join('、')
        : `${allPos.slice(0, 2).join('、')} 等共 ${allPos.length} 张 PO`;
  const factorySummaryText =
    factories.length <= 3
      ? factories.join('、')
      : `${factories.slice(0, 3).join('、')} 等 ${factories.length} 家工厂`;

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
            label: `仅看此 PR (${g.label})`,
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
              label: `筛选仅看此款 (${g.label})`,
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
              label: `仅看此工厂 (${g.label})`,
              icon: Search,
              iconColor: 'text-primary',
              onSelect: () => applyQuickSearch(g.label),
            },
          ],
        });
      }
    },
    [applyQuickSearch],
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
            label: `筛选仅看此款 (${sg.label})`,
            icon: Search,
            iconColor: 'text-primary',
            onSelect: () => applyQuickSearch(sg.label),
          },
        ],
      });
    },
    [applyQuickSearch],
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
        setLoadError(err instanceof Error ? err.message : '加载表 5B 采购明细失败');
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
    ? '正在读取采购生产明细…'
    : '正在准备货期跟踪数据…';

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
      { key: 'all', label: '全部工厂', shortLabel: '全部', count: periodCounts.total },
      ...factoryOptions.map((item) => ({
        key: item.label,
        label: item.label,
        shortLabel: item.label,
        count: item.count,
      })),
    ],
    [factoryOptions, periodCounts.total],
  );

  const categoryPopoverOptions = useMemo(
    () => [
      { key: 'all', label: '全部分类', shortLabel: '全部', count: periodCounts.total },
      { key: '老品采购', label: '老品', shortLabel: '老品', count: categoryCounts['老品采购'] || 0 },
      { key: '新品采购', label: '新品', shortLabel: '新品', count: categoryCounts['新品采购'] || 0 },
      { key: '直采', label: '快采/直采', shortLabel: '快采/直采', count: categoryCounts['直采'] || 0 },
      ...(categoryCounts['其他'] > 0
        ? [{ key: '其他', label: '其他', shortLabel: '其他', count: categoryCounts['其他'] }]
        : []),
    ],
    [categoryCounts, periodCounts.total],
  );

  const tableRowMetricsMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeGroupRowMetrics>>();
    if (renderedView === 'style' && viewState.stylePresentation !== 'table') {
      return map;
    }
    for (const g of visibleGroups) {
      map.set(g.key, computeGroupRowMetrics(g, renderedView, styleImages));
    }
    return map;
  }, [visibleGroups, renderedView, viewState.stylePresentation, styleImages]);

  const receiptPopoverOptions = useMemo(
    () => [
      { key: 'all', label: '全部收货状态', shortLabel: '全部收货状态' },
      { key: '未收', label: '未收', shortLabel: '未收' },
      { key: '部分收货', label: '部分收货', shortLabel: '部分收货' },
      { key: '全部收货', label: '全部收货', shortLabel: '全部收货' },
      { key: '超收待核', label: '超收待核', shortLabel: '超收待核' },
    ],
    [],
  );

  const sortPopoverOptions = useMemo(
    () => [
      { key: 'risk', label: '按风险优先排序', shortLabel: '风险优先' },
      { key: 'inTransit', label: '按生产待分配降序', shortLabel: '待分配降序' },
      { key: 'purchase', label: '按采购数量降序', shortLabel: '采购降序' },
      { key: 'passed', label: '按合格待分配降序', shortLabel: '合格待分配' },
      { key: 'lead', label: '按最高实际货期降序', shortLabel: '实际货期' },
    ],
    [],
  );

  const periodOptions = useMemo(
    () => [
      {
        key: 'recent' as const,
        label: '近期订单（120天内）',
        shortLabel: '近期订单',
        count: periodCounts.recent,
      },
      {
        key: 'past' as const,
        label: '往期订单（120天前）',
        shortLabel: '往期订单',
        count: periodCounts.past,
      },
      {
        key: 'all' as const,
        label: '全部订单',
        shortLabel: '全部订单',
        count: periodCounts.total,
      },
      ...(periodCounts.anomaly > 0
        ? [
            {
              key: 'anomaly' as const,
              label: '日期异常',
              shortLabel: '日期异常',
              count: periodCounts.anomaly,
            },
          ]
        : []),
    ],
    [periodCounts],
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
    if (stableResolvedVersion && row.sku) {
      drawerRequestRef.current?.abort();
      const abort = new AbortController();
      drawerRequestRef.current = abort;
      void fetchDeliveryTrackingRows(stableResolvedVersion, displayedQuery, { kind: 'sku', sku: row.sku }, abort.signal)
        .then(({ rows, purchaseSummary }) => {
          if (abort.signal.aborted) return;
          setDrawerRowsOverride(rows);
          setDrawerSummaryOverride(purchaseSummary ?? []);
          openRowsDrawer(rows.length ? rows : [row], `${row.sku} · SKU 采购与三阶段对照`, String(row.id));
        })
        .catch(() => { if (!abort.signal.aborted) toast.error('SKU 货期明细读取失败，请重试。'); });
      return;
    }
    const sameSkuRows = row.sku
      ? activeRows.filter((r) => r.sku === row.sku)
      : [row];
    openRowsDrawer(
      sameSkuRows.length ? sameSkuRows : [row],
      `${row.sku || row.po || row.id} · SKU 采购与三阶段对照`,
      String(row.id),
    );
  };

  const getGroupDetails = (header: DeliveryTrackingGroupHeader): DeliveryTrackingGroupItem | undefined => {
    if (!remoteQueryEnabled) return baseGroupByKey.get(header.key);
    const result = remoteGroups.get(header.key)?.result;
    return result ? { ...header, rows: result.rows } : undefined;
  };

  const openGroupDrawer = (header: DeliveryTrackingGroupHeader) => {
    const title = `${header.label} · 源行明细 (${header.summary.rowCount}条)`;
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
      .catch(() => { if (!abort.signal.aborted) toast.error('分组明细读取失败，请重试。'); });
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
        const csv = buildDeliveryTrackingGroupsCsv(groups, query.view);
        triggerCsvDownload(`货期跟踪-${query.view}-分组汇总-${effectiveToday}.csv`, csv);
      } else {
        triggerCsvDownload(`货期跟踪-采购明细-${effectiveToday}.csv`, buildDeliveryTrackingDetailsCsv(rows));
      }
    } catch {
      toast.error('导出数据读取失败，请重试。');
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
            label: `筛选仅看此款 (${styleLabel})`,
            icon: Search,
            iconColor: 'text-primary',
            onSelect: () => applyQuickSearch(styleLabel),
          },
        ],
      });
    },
    [applyQuickSearch],
  );

  const renderRiskBadges = useCallback(
    (r: ReturnType<typeof getGroupRiskCount>, rowCount: number, maxCount: number) =>
      renderRiskBadgesContent(r, rowCount, maxCount, stableClearImageHover),
    [stableClearImageHover],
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
    const sizeChartEntries = buildAggregatedSizeChartEntries(filteredRows, selectedColor);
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
                label="款号"
                className="spu-code-copy-btn"
                textClassName="mono"
                inline
              />{' '}
              · 颜色大图卡与尺码 SKU 明细
            </span>
            <span className="dt-badge accent">{colorCards.length} 色</span>
            <span className="dt-badge">{group.summary.skuCount} 个 SKU</span>
            {selectedColor !== 'all' && (
              <span className="dt-badge blue">当前筛选：{selectedColor}</span>
            )}
          </div>
          <div className="spu-v2-card-actions">
            {selectedColor !== 'all' && (
              <button
                type="button"
                className="mini-btn"
                onClick={() => handleSelectColor(group.key, 'all')}
              >
                显示全部颜色 ({group.rows.length})
              </button>
            )}
            {!isNested && (
              <button
                type="button"
                className="mini-btn"
                onClick={(e) => handleToggleExpand(group.key, e.currentTarget)}
              >
                收起款明细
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
                  const previewTitle = `${group.label} · ${cc.color}`;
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
                          alt={`${group.label}-${cc.color}`}
                          className="color-sub-thumb"
                          previewTitle={previewTitle}
                          fallbackText={cc.color}
                          fallbackTitle={`${group.label} · ${cc.color}`}
                          eager
                          preview={thumbPreviewActions}
                        />
                        <div className="color-sub-info">
                          <div className="color-sub-name">
                            <span
                              className="color-swatch-dot"
                              style={{ background: cc.swatchHex }}
                            />
                            <span>{cc.color}</span>
                            {isSelected && <span className="dt-badge accent">已选</span>}
                          </div>
                          <div className="color-sub-meta">
                            {cc.skuCount} 个 SKU · {cc.rowCount} 条生产行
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
                        traceTitle={`${cc.color} · 净待分配与占用扣减溯源`}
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
                      <th>颜色 / 尺码 / SKU</th>
                      <th>PR / PO / 工厂</th>
                      <th>采购分类 / 单位</th>
                      <th>下单 / 生产中 / 生产待分配</th>
                      <th>收货进度</th>
                      <th>承诺结束 / 实际结束</th>
                      <th>交期与超阈值</th>
                      <th>齐料 / 异常与PMC反馈</th>
                      <th>操作</th>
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
                    const rowPreviewTitle = `${row.style || group.label} · ${row.color || ''} · ${row.sku || ''}`;

                    const skuKey = row.sku ? String(row.sku).trim() : '';
                    const sameSkuRows = skuKey ? skuPoRowsMap.get(skuKey) : undefined;
                    const poRows = sameSkuRows && sameSkuRows.length > 0 ? sameSkuRows : [row];
                    const poCount = row.sku ? poRows.length : row.po ? 1 : 0;
                    const distinctPos = [...new Set(poRows.map((r) => r.po).filter(Boolean))];
                    const poTooltip =
                      distinctPos.length > 0
                        ? `该 SKU 共有 ${poCount} 条采购源行 (PO)：${distinctPos.join('、')}，点击查看详情`
                        : `该 SKU 共有 ${poCount} 条采购源行，点击查看详情`;
                    const eventText = row.eventText ? row.eventText.trim() : '';
                    const pmcFeedback = row.pmcFeedback ? row.pmcFeedback.trim() : '';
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
                                  alt={`${row.color || ''}-${row.size || ''}`}
                                  size="thumb"
                                />
                              </div>
                            )}
                            <div>
                              <strong className="mono">{row.color || '未知颜色'}</strong> ·{' '}
                              <span className="mono">尺码 {row.size || '未知尺码'}</span>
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
                                  'SKU待核'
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
                                    label="PR单号"
                                    className="dt-cell-code-copyable"
                                    textClassName="mono"
                                    title={`单击选中并复制 PR: ${row.pr}${row.po ? ` (PO: ${row.po})` : ''}`}
                                    inline
                                    iconSize={10}
                                  />
                                ) : row.po ? (
                                  <CopyableCode
                                    code={row.po}
                                    label="PO单号"
                                    className="dt-cell-code-copyable"
                                    textClassName="mono"
                                    title={`单击选中并复制 PO: ${row.po}`}
                                    inline
                                    iconSize={10}
                                  />
                                ) : (
                                  <span>无PR/PO</span>
                                )}
                              </div>
                              <div className="row-sub">
                                {row.factory}（原：{row.sourceFactory || '未填'}）
                              </div>
                            </div>
                            <span
                              className={`dt-badge dt-po-count-badge ${
                                poCount > 1 ? 'accent' : ''
                              } is-clickable`}
                              title={poTooltip}
                              role="button"
                              tabIndex={0}
                              aria-label={`该 SKU 共有 ${poCount} 条采购源行 (PO)，点击查看明细`}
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
                              {poCount > 0 ? `${poCount}条PO` : '无PO'}
                            </span>
                          </div>
                        </td>
                        <td className="sku-category-unit-cell">
                          <div className="sku-badge-stack">
                            <span className="dt-badge">{row.group}</span>
                            <span className={`dt-badge ${row.unitOk ? 'good' : 'warn'}`}>
                              {row.unit || '单位待核'}
                            </span>
                          </div>
                        </td>
                        <td className="mono sku-qty-fusion-cell">
                          <DeductionTraceTooltip
                            title={`${row.sku || row.po || '订单明细'} · 净值与 FIFO 扣减溯源`}
                            trace={rowToDeductionSummary(row)}
                            singleTrace={row.deductionTrace}
                            unitLabel={row.unit || '双'}
                            receiveBreakdown={rowReceiveBreakdown}
                          >
                            <div
                              className="sku-qty-numbers dt-deduction-trigger"
                              data-deduction-summary={formatDeductionSummaryTooltipText(
                                rowToDeductionSummary(row),
                                row.deductionTrace,
                                rowReceiveBreakdown,
                              )}
                            >
                              <div className="sku-qty-main-line">
                                <span>{formatDeliveryTrackingInt(row.qty.purchase.value)}</span>
                                <span className="sku-qty-sep">/</span>
                                <span style={{ color: 'var(--dt-inprod)' }}>
                                  {formatDeliveryTrackingInt(row.inProductionQty)}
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
                                  {formatDeliveryTrackingInt(row.productionAwaitingQty)}
                                </strong>
                              </div>
                              <div className="dt-cell-subline sku-qty-sub-line">
                                <span>
                                  合格待分配 {formatDeliveryTrackingInt(row.passedAwaitingQty)}
                                </span>
                                {row.deductedOccupiedQty > 0 && (
                                  <span className="dt-deduction-inline">
                                    · 已扣占用 {formatDeliveryTrackingInt(row.deductedOccupiedQty)}
                                  </span>
                                )}
                                {(row.deductionTrace?.unabsorbedOccupiedOverflow ?? 0) > 0 && (
                                  <span className="dt-deduction-badge is-warn">
                                    溢出{' '}
                                    {formatDeliveryTrackingInt(
                                      row.deductionTrace?.unabsorbedOccupiedOverflow,
                                    )}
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
                              prodAwaitLabel: '生产待分配占比',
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
                            {formatDeliveryTrackingReceiveProgressPct(rowRecvNet.ratio)}
                          </div>
                          <div className="dt-cell-subline dt-nowrap-text">
                            收 {formatDeliveryTrackingInt(rowRawRecv)} + 待发{' '}
                            {formatDeliveryTrackingInt(row.deductedOccupiedQty)}
                          </div>
                        </td>
                        <td className="mono sku-dates-cell">
                          <div className="dt-nowrap-text">
                            承诺：
                            {row.dates.promiseEnd.value ||
                              (row.promiseEnd ? row.dates.promiseEnd.issue : '—')}
                          </div>
                          <div className="row-sub dt-nowrap-text">
                            实际：
                            {row.dates.actualEnd.value ||
                              (row.actualEnd ? row.dates.actualEnd.issue : '进行中')}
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
                                ? '承诺已超期'
                                : row.flags.lateActual
                                  ? '延期完结'
                                  : row.flags.promiseAfterDemand
                                    ? '承诺晚于需求'
                                    : '交期正常'}
                            </span>
                            <span className={`dt-badge ${row.threshold.hit ? 'warn' : 'good'}`}>
                              {row.threshold.hit || '阈值内'}
                            </span>
                          </div>
                        </td>
                        <td className="sku-material-followup-cell">
                          <span className={`dt-badge ${materialBadgeCls}`}>
                            {row.material}
                          </span>
                          {hasFollowupInfo && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <div
                                  className="dt-sku-followup-trigger"
                                  data-testid="dt-sku-followup-trigger"
                                  tabIndex={0}
                                  aria-label={`查看完整异常跟进与 PMC 反馈${eventText ? ` · 事件：${eventText}` : ''}${pmcFeedback ? ` · PMC反馈：${pmcFeedback}` : ''}`}
                                  onMouseEnter={() => clearImageHover()}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {eventText && (
                                    <div className="row-sub dt-sku-followup-line">
                                      <span className="dt-followup-tag">事件</span>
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
                                  <span>异常跟进与 PMC 反馈</span>
                                  <span className={`dt-badge ${materialBadgeCls}`}>
                                    {row.material}
                                  </span>
                                </div>
                                <div className="dt-followup-popover-body">
                                  {eventText && (
                                    <div className="dt-followup-popover-section">
                                      <div className="dt-followup-popover-label">事件原文</div>
                                      <div className="dt-followup-popover-text">{eventText}</div>
                                    </div>
                                  )}
                                  {pmcFeedback && (
                                    <div className="dt-followup-popover-section is-pmc">
                                      <div className="dt-followup-popover-label is-pmc">
                                        PMC 反馈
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
                                详情
                              </button>
                            )}
                            {onSelectSkuForDock && row.sku && (
                              <button
                                type="button"
                                className="mini-btn"
                                onClick={() => onSelectSkuForDock(String(row.sku))}
                              >
                                单品面板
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
          <aside className="dt-style-expanded-right" aria-label="款内颜色与尺码进度图表">
            <div className="dt-style-expanded-right-inner">
            <div className="dt-chart-card dt-color-comparison-card">
              <div className="dt-chart-card-head is-stacked">
                <div className="dt-chart-card-title-row">
                  <span className="dt-chart-card-title">各色生产进度对比</span>
                  <span className="dt-chart-card-sub">顶部=下单</span>
                </div>
                <div className="dt-chart-legend">
                  <span>
                    <i className="dt-legend-dot" style={{ background: 'var(--dt-blue)' }} />
                    收货
                  </span>
                  <span>
                    <i className="dt-legend-dot" style={{ background: 'var(--dt-good)' }} />
                    可分配
                  </span>
                  <span>
                    <i className="dt-legend-dot" style={{ background: 'var(--dt-inprod)' }} />
                    在产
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
                  return (
                    <div
                      key={cc.key}
                      className={`dt-vbar-col ${isSelected ? 'is-active' : ''}`}
                      onClick={() => handleSelectColor(group.key, cc.key)}
                      title={`${cc.color}：下单 ${formatDeliveryTrackingInt(pQty)} · 收货 ${recvShowPct}% · 合格待分配 ${formatDeliveryTrackingInt(passedAwaitQty)} (${passShowPct}%) · 在产 ${formatDeliveryTrackingInt(inProdQty)} (${inProdShowPct}%) · 生产待分配 ${formatDeliveryTrackingInt(prodAwaitQty)}${deductedQty > 0 ? ` · 已扣占用 ${formatDeliveryTrackingInt(deductedQty)}` : ''}`}
                    >
                      <span className="dt-vbar-val mono">{formatDeliveryTrackingInt(pQty)}</span>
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
                      <span className="dt-vbar-label">{cc.color}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="dt-chart-card dt-size-distribution-card">
              <div className="dt-chart-card-head is-stacked">
                <div className="dt-chart-card-title-row">
                  <span className="dt-chart-card-title">
                    {selectedColor === 'all' ? '尺码分布（色码聚合）' : `${selectedColor} · 尺码分布`}
                  </span>
                  <span className="dt-chart-card-sub mono">待分配/下单</span>
                </div>
                <div className="dt-chart-legend">
                  <span>
                    <i className="dt-legend-dot" style={{ background: 'var(--dt-blue)' }} />
                    收货
                  </span>
                  <span>
                    <i className="dt-legend-dot" style={{ background: 'var(--dt-good)' }} />
                    可分配
                  </span>
                  <span>
                    <i className="dt-legend-dot" style={{ background: 'var(--dt-inprod)' }} />
                    在产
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
                  const trackTitle = `${entry.labelText}（${entry.rows.length} 条单）：下单 ${formatDeliveryTrackingInt(entry.summary.quantities.purchase.sum)} · 生产待分配 ${formatDeliveryTrackingInt(entry.summary.netQuantities.productionAwaiting.sum)} · ${formatPipelineTrackTitle({
                    recvRatio: recvNet.ratio,
                    passedAwaitingRatio: entry.summary.netQuantities.passedAwaitingRatio,
                    inProductionRatio: entry.summary.netQuantities.inProductionRatio,
                    prodAwaitRatio: entry.summary.netQuantities.productionAwaitingRatio,
                    segments,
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
                        {formatDeliveryTrackingInt(entry.summary.netQuantities.productionAwaiting.sum)}/
                        {formatDeliveryTrackingInt(entry.summary.quantities.purchase.sum)}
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
          <span className="text-destructive" role="status">采购生产数据读取失败：{error}</span>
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
              重试
            </Button>
          )}
        </div>
      );
    }
    if (snapshotError && !snapshotVersion) {
      return (
        <span style={{ color: 'var(--dt-accent-red, #dc2626)' }}>
          快照版本获取失败: {snapshotError}
        </span>
      );
    }
    if (isLoadingPipeline) {
      return pipelineLoadingMessage;
    }
    if (liveRows && liveRows.length === 0) {
      return '当前快照下暂无表 5B 采购生产明细数据。';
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
    if (remoteQueryEnabled && remote.error) return renderEmptyContent('读取分组失败');
    if (isAutoLoadingRemote || !remoteQueryEnabled || totalGroupCount <= AUTO_LOAD_REMOTE_GROUP_CAP) {
      return null;
    }
    const remain = totalGroupCount - visibleGroups.length;
    const nextCount = Math.min(DEFAULT_VISIBLE_GROUP_BATCH, remain);
    return (
      <div className="dt-batch-footer" data-testid="dt-batch-footer">
        <span>
          已展示前 {visibleGroups.length} / {totalGroupCount} 组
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
            加载更多 ({nextCount})
          </button>
          <button
            type="button"
            className="mini-btn"
            onClick={() => setVisibleGroupLimit(totalGroupCount)}
          >
            显示全部 ({totalGroupCount})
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
            明细读取失败，点击重试
          </button>
        ) : '正在读取分组明细…'}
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
          {renderEmptyContent('当前筛选下无匹配鞋款，请点击顶部「重置」恢复全量范围。')}
        </div>
      );
    }

    return (
      <div className="spu-v2-grid" role="list" aria-label="货期看板卡列表">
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
          aria-label="包含鞋款卡片列表"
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
                title={`点击选中该款（${sg.label}），在下方直接联动查看颜色与尺码明细；右键展开快捷操作菜单`}
              >
                <div className="mini-style-card-header">
                  <DeliveryThumbImage
                    src={sImg}
                    alt={sg.label}
                    className="mini-style-thumb"
                    previewTitle={`${sg.label} · ${sCategories[0] || '常规'}`}
                    fallbackText="无图"
                    fallbackTitle={`${sg.label} · 暂无商品图`}
                    eager={idx < 8}
                    rootMargin="600px 0px"
                    preview={thumbPreviewActions}
                  />
                  <div className="mini-style-info">
                    <div className="mini-style-title-row">
                      <div className="mini-style-title mono" title={sg.label}>
                        {sg.label}
                      </div>
                      <div className="mini-style-title-badges">
                        {isSelected && <span className="dt-badge accent">展开中</span>}
                        {renderRiskBadges(sRisk, sg.summary.rowCount, 1)}
                      </div>
                    </div>
                    <div className="mini-style-meta">
                      <span className="dt-badge">{sCategories[0] || '常规'}</span>
                      <span className="dt-badge">{sColors.length} 色</span>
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
                  traceTitle={`${sg.label} · 生产待分配与占用扣减溯源`}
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
    <div className="sub-style-layout-toggle" role="group" aria-label="款式卡片展示模式">
      <button
        type="button"
        className={`layout-pill-btn ${styleLayout === 'rail' ? 'is-active' : ''}`}
        onClick={() =>
          setSubStyleLayoutMap((prev) => ({ ...prev, [parentKey]: 'rail' }))
        }
        title="单行横向导轨，下方明细紧跟其后无需大距离滚动"
      >
        单行导轨（推荐）
      </button>
      <button
        type="button"
        className={`layout-pill-btn ${styleLayout === 'grid' ? 'is-active' : ''}`}
        onClick={() =>
          setSubStyleLayoutMap((prev) => ({ ...prev, [parentKey]: 'grid' }))
        }
        title="多行网格平铺展示全部款式"
      >
        网格平铺 ({styleCount}款)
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
            <span>{g.label} · 全量明细</span>
            <span className="dt-badge accent">{stylesInPr.length} 个鞋款</span>
            <span className="dt-badge">{baseGroup.rows.length} 条记录</span>
            {baseGroup.rows.length !== g.summary.rowCount && (
              <span className="dt-badge blue">
                全量展开（已穿透筛选，当前风险匹配 {g.summary.rowCount} 条）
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
              收起明细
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
          <div style={{ padding: 16, color: 'var(--dt-ink-2)' }}>该 PR 下无鞋款记录</div>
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
            <span>{g.label} · 全量明细</span>
            <span className="dt-badge accent">
              {stylesInFactory.length} 款 · {prsInFactory.length} PR
            </span>
            <span className="dt-badge">{baseGroup.rows.length} 条记录</span>
            {baseGroup.rows.length !== g.summary.rowCount && (
              <span className="dt-badge blue">
                全量展开（已穿透筛选，当前风险匹配 {g.summary.rowCount} 条）
              </span>
            )}
          </div>
          <div className="factory-submode-tabs" role="tablist" aria-label="工厂展开模式切换">
            <button
              type="button"
              role="tab"
              aria-selected={subMode === 'style'}
              className={`mini-btn ${subMode === 'style' ? 'is-active' : ''}`}
              onClick={() => handleToggleFactorySubMode(g.key, 'style')}
            >
              按款卡片聚合 ({stylesInFactory.length}款)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subMode === 'pr'}
              className={`mini-btn ${subMode === 'pr' ? 'is-active' : ''}`}
              onClick={() => handleToggleFactorySubMode(g.key, 'pr')}
            >
              按 PR 订单查看 ({prsInFactory.length}张)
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
              收起明细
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
            <div style={{ padding: 16, color: 'var(--dt-ink-2)' }}>该工厂下暂无鞋款记录</div>
          )
        ) : prsInFactory.length > 0 ? (
          <>
            <div className="sub-pr-rail-container">
              <div className="sub-pr-cards-grid is-rail" role="list" aria-label="工厂PR订单列表">
                {prsInFactory.map((pg) => {
                  const isSelected = pg.key === activePrGroup?.key;
                  const pgSummary = pg.summary;
                  const pgStyles = groupDeliveryTrackingRows(pg.rows, 'style');
                  const allPos = [...new Set(pg.rows.map((r) => r.po).filter(Boolean))] as string[];

                  const poText =
                    allPos.length === 0
                      ? '无PO'
                      : allPos.length <= 2
                        ? `PO: ${allPos.join('、')}`
                        : `PO: ${allPos.slice(0, 2).join('、')} 等共 ${allPos.length} 张 PO`;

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
                      title={`点击查看 PR（${pg.label}）包含鞋款`}
                    >
                      <div className="mini-pr-header">
                        <div className="mono mini-pr-code" title={pg.label}>
                          {pg.label}
                        </div>
                        <div className="mini-style-title-badges">
                          {isSelected && <span className="dt-badge accent">选中单</span>}
                          {renderRiskBadges(getGroupRiskCount(pg.rows), pg.summary.rowCount, 1)}
                        </div>
                      </div>
                      <div
                        className="mini-pr-sub"
                        title={
                          allPos.length > 2
                            ? `关联 PO 全量清单（共 ${allPos.length} 张）：\n${allPos.join('\n')}`
                            : undefined
                        }
                      >
                        {poText} · {pgStyles.length} 款 · {pgSummary.skuCount} SKU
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
                        traceTitle={`${pg.label} · 生产待分配与占用扣减溯源`}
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
          <div style={{ padding: 16, color: 'var(--dt-ink-2)' }}>该工厂下暂无 PR 订单记录</div>
        )}
      </div>
    );
  };

  const renderGroupTable = (
    groups: readonly DeliveryTrackingGroupHeader[],
    kind: DeliveryTrackingViewKey,
  ) => {
    const titleLabel =
      kind === 'factory' ? '归并工厂（含原厂名）' : kind === 'pr' ? 'PR / PO 分组' : '鞋款';

    return (
      <div className="table-wrap">
        <table className="dt-table">
          <thead>
            <tr>
              <th className="dt-col-primary">{titleLabel}</th>
              <th className="dt-col-scale">分类 / 规模</th>
              <th className="dt-col-purchase">下单总数</th>
              <th className="dt-col-passed">生产中</th>
              <th className="dt-col-received">收货进度</th>
              <th className="dt-col-balance">生产待分配 / 状态</th>
              <th className="dt-col-risk">日期风险与交期</th>
              <th className="dt-col-material">齐料 / 异常事件</th>
              <th className="dt-col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ textAlign: 'center', padding: 20 }}>
                  {isLoadingPipeline
                    ? renderLoadingSkeleton()
                    : renderEmptyContent('当前筛选下无匹配记录，可点击顶部「重置」恢复全量范围。')}
                </td>
              </tr>
            ) : (
              groups.map((g, rowIndex) => {
                const metrics =
                  tableRowMetricsMap.get(g.key) ??
                  computeGroupRowMetrics(g, kind, styleImages);
                const s = metrics.s;
                const isOpen = expandedSet.has(g.key);
                const rowRecvBreakdown: DeductionReceiveBreakdown = {
                  received: metrics.rowRecvNet.receivedKnownSum,
                  allocatedToShip: metrics.rowRecvNet.allocatedToShipKnownSum,
                  purchase: s.quantities.purchase.sum,
                  ratio: metrics.rowRecvNet.ratio,
                  over100: metrics.rowRecvNet.over100,
                };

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
                              {...buildImagePreviewHandlers(metrics.rowStyleImg, g.label, true)}
                            >
                              <SpuCardImage
                                src={metrics.rowStyleImg}
                                alt={g.label}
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
                                  label="款号"
                                  className="spu-code-copy-btn"
                                  textClassName="mono"
                                  inline
                                />
                              ) : kind === 'pr' ? (
                                <CopyableCode
                                  code={g.label}
                                  label="PR单号"
                                  className="dt-cell-code-copyable"
                                  textClassName="mono"
                                  inline
                                />
                              ) : (
                                g.label
                              )}
                            </div>
                            <div
                              className="row-sub dt-ellipsis-sub"
                              title={
                                kind === 'factory'
                                  ? `原厂名：${metrics.sourceFactories.join('、')}`
                                  : kind === 'pr'
                                    ? `工厂：${metrics.factories.join('、') || '未知工厂'} · PO：${metrics.allPos.join('、') || '无PO'}`
                                    : `工厂：${metrics.factories.join('、') || '未知工厂'} · 颜色：${g.tableColors.join('、')}`
                              }
                            >
                              {kind === 'factory' ? (
                                `原厂名：${metrics.sourceFactories.join('、')}`
                              ) : kind === 'pr' ? (
                                <span>工厂：{metrics.factorySummaryText}</span>
                              ) : (
                                `工厂：${metrics.factorySummaryText} · 颜色：${g.tableColors.join('、')}`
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
                                  data-title={`全部工厂采购与待分配进度（共 ${metrics.prFactoryDist.length} 家）：${metrics.prFactoryDist.map((f) => f.label).join('、')}`}
                                  aria-label={`全部工厂采购与待分配进度（共 ${metrics.prFactoryDist.length} 家）：${metrics.prFactoryDist.map((f) => f.label).join('、')}`}
                                  onClick={(e) => e.stopPropagation()}
                                  onMouseEnter={() => clearImageHover()}
                                >
                                  工厂 {metrics.prFactoryDist.length}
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
                                  <span>全部工厂采购与待分配进度</span>
                                  <span className="dt-factory-popover-count">
                                    共 {metrics.prFactoryDist.length} 家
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
                                          <span className="dt-factory-name">{f.label}</span>
                                          <span className="dt-factory-nums mono">
                                            采 {formatDeliveryTrackingInt(pSum)} / 待分配{' '}
                                            {formatDeliveryTrackingInt(prodAwaitSum)}
                                            {deductedSum > 0
                                              ? ` (扣${formatDeliveryTrackingInt(deductedSum)})`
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
                                  data-title={`全部 PO（共 ${metrics.poDist.length} 张）`}
                                  aria-label={`全部 PO 采购明细（共 ${metrics.poDist.length} 张）`}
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
                                  <span>全部 PO 采购明细</span>
                                  <span className="dt-factory-popover-count">
                                    共 {metrics.poDist.length} 张
                                  </span>
                                </div>
                                <div className="dt-factory-popover-list">
                                  {metrics.poDist.map((p) => (
                                    <div key={p.po} className="dt-factory-popover-item">
                                      <div className="dt-factory-item-top">
                                        <span className="dt-factory-name mono">{p.po}</span>
                                        <span className="dt-factory-nums mono">
                                          采 {formatDeliveryTrackingInt(p.purchase)} · {p.rows} 行
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </TooltipContent>
                            </Tooltip>
                            {metrics.prStatusDist.slice(0, 2).map(([st, cnt]) => (
                              <Tooltip key={st}>
                                <TooltipTrigger asChild>
                                  <span
                                    className="dt-badge blue dt-status-badge"
                                    data-testid="dt-status-badge"
                                    aria-label={`${st} ${cnt} · 全部生产状态（共 ${metrics.prStatusDist.length} 项）`}
                                    onMouseEnter={() => clearImageHover()}
                                  >
                                    {st} {cnt}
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
                            ))}
                            {metrics.prStatusDist.length > 2 && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span
                                    className="dt-badge blue is-clickable"
                                    data-testid="dt-status-more"
                                    title={`全部生产状态（共 ${metrics.prStatusDist.length} 项）`}
                                    aria-label={`全部生产状态（共 ${metrics.prStatusDist.length} 项）`}
                                    onClick={(e) => e.stopPropagation()}
                                    onMouseEnter={() => clearImageHover()}
                                  >
                                    +{metrics.prStatusDist.length - 2} 状态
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
                              {cat}
                            </span>
                          ))}
                        </div>
                        <div
                          className="row-sub mono dt-nowrap-text"
                          title={`${s.prCount} PR · ${s.styleCount} 款 · ${s.skuCount} SKU · ${s.rowCount} 行`}
                        >
                          {s.prCount} PR · {s.styleCount} 款 · {s.skuCount} SKU · {s.rowCount} 行
                        </div>
                        {kind === 'pr' && (
                          <div
                            className="row-sub mono dt-scale-order-date"
                            title={
                              metrics.orderRange && metrics.orderRange.min
                                ? `下单时间：${formatOrderDateRangeText(metrics.orderRange)}${
                                    metrics.orderRange.missing > 0
                                      ? `（${metrics.orderRange.count}/${s.rowCount} 行有日期）`
                                      : ''
                                  }`
                                : '下单时间：未提供'
                            }
                          >
                            下单 {formatOrderDateRangeText(metrics.orderRange)}
                          </div>
                        )}
                      </td>
                      <td className="mono dt-col-purchase">
                        <strong>{formatDeliveryTrackingInt(s.quantities.purchase.sum)}</strong>
                        {s.quantities.purchase.sum !== null ? (
                          s.quantities.purchase.knownSum !== null &&
                          s.quantities.purchase.knownSum !== s.quantities.purchase.sum ? (
                            <div className="row-sub">
                              已知合计 {formatDeliveryTrackingInt(s.quantities.purchase.knownSum)}
                            </div>
                          ) : null
                        ) : (
                          (s.quantities.purchase.knownSum ?? 0) > 0 ? (
                            <div className="row-sub">
                              已知 {formatDeliveryTrackingInt(s.quantities.purchase.knownSum)}
                            </div>
                          ) : null
                        )}
                      </td>
                      <td className="mono dt-col-passed">
                        <DeductionTraceTooltip
                          title={`${g.label} · 生产阶段与扣前原值`}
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
                              )}
                            >
                              <span className="row-sub mono">待核</span>
                            </div>
                          ) : (
                            <div
                              className="dt-cell-chart-box dt-deduction-trigger"
                              data-deduction-summary={formatDeductionSummaryTooltipText(
                                s.netQuantities.trace,
                                null,
                                rowRecvBreakdown,
                              )}
                            >
                              <div className="dt-cell-chart-head">
                                <strong>{formatDeliveryTrackingInt(s.netQuantities.inProduction.sum)}</strong>
                                <span
                                  className="dt-cell-chart-pct"
                                  style={{
                                    color:
                                      metrics.rowCompletionRatio === null
                                        ? 'var(--dt-null)'
                                        : 'var(--dt-good)',
                                  }}
                                >
                                  完成 {formatDeliveryTrackingPct(metrics.rowCompletionRatio)}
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
                          title={`${g.label} · 收货进度 =（收货数 + 待发货数）/ 下单数`}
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
                              )}
                            >
                              <span className="row-sub mono">待核</span>
                            </div>
                          ) : (
                            <div
                              className="dt-cell-chart-box dt-deduction-trigger"
                              data-deduction-summary={formatDeductionSummaryTooltipText(
                                s.netQuantities.trace,
                                null,
                                rowRecvBreakdown,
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
                                  {formatDeliveryTrackingReceiveProgressPct(metrics.rowRecvNet.ratio)}
                                </strong>
                                <span
                                  className="dt-cell-chart-pct"
                                  style={{
                                    color: metrics.rowRecvNet.over100
                                      ? 'var(--dt-warn)'
                                      : 'var(--dt-ink-2)',
                                  }}
                                >
                                  {metrics.rowRecvNet.over100 ? '超100%' : '收+待发'}
                                </span>
                              </div>
                              <span className="dt-cell-subline mono">
                                收 {formatDeliveryTrackingInt(metrics.rowRecvNet.receivedKnownSum)} +
                                待发{' '}
                                {formatDeliveryTrackingInt(
                                  metrics.rowRecvNet.allocatedToShipKnownSum,
                                )}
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
                          title={`${g.label} · 生产待分配与顺延明细`}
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
                              )}
                            >
                              <span className="row-sub mono dt-nowrap-text">
                                待核 · {g.allReceived ? '全部收货' : '生产待分配'}
                              </span>
                            </div>
                          ) : (
                            <div
                              className="dt-cell-chart-box dt-deduction-trigger"
                              data-deduction-summary={formatDeductionSummaryTooltipText(
                                s.netQuantities.trace,
                                null,
                                rowRecvBreakdown,
                              )}
                            >
                              <div className="dt-cell-chart-head">
                                <span className="dt-cell-head-cluster">
                                  <strong>{formatDeliveryTrackingInt(s.netQuantities.productionAwaiting.sum)}</strong>
                                  <span className="dt-status-inline">
                                    {g.allReceived
                                      ? '全部收货'
                                      : '生产待分配'}
                                  </span>
                                </span>
                                <span className="dt-cell-chart-pct" style={{ color: 'var(--dt-warn)' }}>
                                  待分配 {formatDeliveryTrackingPct(metrics.rowProdAwaitRatio)}
                                </span>
                              </div>
                              <span className="dt-cell-subline mono">
                                其中合格待分配{' '}
                                {formatDeliveryTrackingInt(s.netQuantities.passedAwaiting.sum)}
                                {s.netQuantities.deductedOccupiedKnownSum > 0 && (
                                  <span className="dt-deduction-inline">
                                    · 已扣占用{' '}
                                    {formatDeliveryTrackingInt(
                                      s.netQuantities.deductedOccupiedKnownSum,
                                    )}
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
                          title={`预估最高 ${formatDayValue(metrics.maxPromiseLeadDays)} · 实际最高 ${formatDayValue(metrics.maxActualLeadDays)}`}
                        >
                          {metrics.maxPromiseLeadDays === null && metrics.maxActualLeadDays === null ? (
                            '—'
                          ) : metrics.maxActualLeadDays === null ? (
                            `预估最高 ${formatDayValue(metrics.maxPromiseLeadDays)}`
                          ) : (
                            `预估最高 ${formatDayValue(metrics.maxPromiseLeadDays)} · 实际最高 ${formatDayValue(metrics.maxActualLeadDays)}`
                          )}
                        </div>
                      </td>
                      <td className="dt-col-material">
                        <div className="dt-cell-chart-box">
                          <div className="dt-cell-chart-head">
                            <span className="dt-badge" style={{ padding: '1px 5px', fontSize: 10 }}>
                              {metrics.mat.rate === null
                                ? '齐料率 —'
                                : `齐料率 ${formatDeliveryTrackingPct(metrics.mat.rate)}`}
                            </span>
                            <span className="row-sub mono" style={{ margin: 0, fontSize: 10.5 }}>
                              缺料 {metrics.mat.short}
                            </span>
                          </div>
                          <span className="dt-cell-subline mono">
                            事件 {metrics.evt.withEvent}/{s.rowCount}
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
                            {isOpen ? '收起' : '展开'}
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
              专题数据读取失败，点击重试
            </button>
          ) : '正在读取专题数据…'}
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
        <section className="topic-panel" aria-label="日期风险概览">
          <div className="split-grid">
            <div className="mini-card">
              <h3>实际结束晚于承诺</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {risks.lateActual.rowCount} 行
              </div>
              <div className="row-sub">
                最早承诺节点：{risks.lateActual.earliest || '—'}
              </div>
            </div>
            <div className="mini-card">
              <h3>过承诺日未填实际</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {risks.overdueNoActual.rowCount} 行
              </div>
              <div className="row-sub">
                最早风险节点：{risks.overdueNoActual.earliest || '—'}
              </div>
            </div>
            <div className="mini-card">
              <h3>命中明细去重总量（不放大为整单）</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {formatDeliveryTrackingInt(unionPurchase)} 双
              </div>
              <div className="row-sub">
                <DeductionTraceTooltip
                  title="日期风险命中 · 占用扣减明细"
                  trace={unionSummary.netQuantities.trace}
                >
                  <span
                    className="dt-deduction-trigger"
                    data-deduction-summary={formatDeductionSummaryTooltipText(
                      unionSummary.netQuantities.trace,
                    )}
                  >
                    生产待分配：{formatDeliveryTrackingInt(unionProductionAwaiting)} 双 · 合格待分配：
                    {formatDeliveryTrackingInt(unionPassedAwaiting)} 双
                    {unionDeductedOccupied > 0
                      ? ` · 已扣占用 ${formatDeliveryTrackingInt(unionDeductedOccupied)}`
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
        <section className="topic-panel" aria-label="承诺晚于需求分析">
          <div className="split-grid">
            <div className="mini-card">
              <h3>命中 / 有效可比行数</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {cmp.num} / {cmp.den} 行
              </div>
              <div className="row-sub">当前筛选范围可比鞋类明细</div>
            </div>
            <div className="mini-card">
              <h3>承诺晚于需求比例</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {formatDeliveryTrackingPct(cmp.ratio)}
              </div>
              <div className="row-sub">不可比 / 缺日期：{cmp.incomparable} 行</div>
            </div>
            <div className="mini-card">
              <h3>命中明细采购数</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {formatDeliveryTrackingInt(hitPurchase)} 双
              </div>
              <div className="row-sub">
                <DeductionTraceTooltip
                  title="承诺交期风险 · 占用扣减明细"
                  trace={hitNetSummary.netQuantities.trace}
                >
                  <span
                    className="dt-deduction-trigger"
                    data-deduction-summary={formatDeductionSummaryTooltipText(
                      hitNetSummary.netQuantities.trace,
                    )}
                  >
                    生产待分配：{formatDeliveryTrackingInt(hitProductionAwaiting)} 双
                    {hitDeductedOccupied > 0
                      ? ` · 已扣占用 ${formatDeliveryTrackingInt(hitDeductedOccupied)}`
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
        <section className="topic-panel" aria-label="货期超阈值分析">
          <div className="split-grid">
            <div className="mini-card">
              <h3>货期超阈值（新品 &gt;45天 · 老品/直采 &gt;40天）</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {hit.rowCount} 行 / {hit.prCount} PR
              </div>
              <div className="row-sub">仅汇总实际超阈值明细，不放大为整单</div>
            </div>
            <div className="mini-card">
              <h3>命中明细采购数</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {formatDeliveryTrackingInt(hitPurchase)} 双
              </div>
              <div className="row-sub">承诺或实际周期严格大于阈值</div>
            </div>
            <div className="mini-card">
              <h3>命中明细生产待分配</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                <DeductionTraceTooltip
                  title="交期阈值命中 · 占用扣减明细"
                  trace={hitNetSummary.netQuantities.trace}
                >
                  <span
                    className="dt-deduction-trigger"
                    data-deduction-summary={formatDeductionSummaryTooltipText(
                      hitNetSummary.netQuantities.trace,
                    )}
                  >
                    {formatDeliveryTrackingInt(hitProductionAwaiting)} 双
                    {hitDeductedOccupied > 0
                      ? `（已扣占用 ${formatDeliveryTrackingInt(hitDeductedOccupied)}）`
                      : ''}
                  </span>
                </DeductionTraceTooltip>
              </div>
              <div className="row-sub">最早风险节点：{hit.earliest || '—'}</div>
            </div>
          </div>
        </section>
      );
    }

    if (topic === 'compare') {
      const factoryGroups = groupDeliveryTrackingRows(baseScopedRows, 'factory');
      return (
        <section className="topic-panel" aria-label="工厂交期比较">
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
                <h3 style={{ margin: 0 }}>工厂交期比较（按时结束率、过承诺未填与周期中位数）</h3>
                <div className="row-sub">
                  基于有效已完结鞋类明细计算按时率（分母为有效已结束行数），并列展示过承诺未填实际与周期中位数
                </div>
              </div>
              <button
                type="button"
                className="mini-btn"
                onClick={() => setTextureMode((v) => !v)}
              >
                {textureMode ? '关闭图表纹理' : '切换图表纹理'}
              </button>
            </div>
            <div className="spu-v2-detail-table-wrap">
              <table className="spu-v2-detail-table compare-table">
                <thead>
                  <tr>
                    <th>工厂</th>
                    <th>按时结束占比 · 行数</th>
                    <th>过承诺未填实际</th>
                    <th>承诺周期中位数</th>
                    <th>实际周期中位数</th>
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
                          <strong className="mono">{g.label}</strong>
                          <div className="row-sub">
                            原厂名：
                            {[...new Set(g.rows.map((r) => r.sourceFactory || r.factory))].join(
                              '、',
                            )}
                          </div>
                        </td>
                        <td>
                          <div className="mono">
                            <strong>{formatDeliveryTrackingPct(s.ratio)}</strong>（{s.num}/{s.den}{' '}
                            行）
                          </div>
                          <div className="progress-track" style={{ marginTop: 4 }}>
                            <div
                              className="progress-bar"
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>
                          <div className="row-sub">不可比 {s.excluded} 行</div>
                        </td>
                        <td>
                          <div className="mono">{s.overdueRows} 行</div>
                          {s.overdueRows > 0 && (
                            <div className="row-sub">
                              <DeductionTraceTooltip
                                title="跨工厂对比 · 生产待分配明细"
                                trace={overdueNetSummary.netQuantities.trace}
                              >
                                <span
                                  className="dt-deduction-trigger"
                                  data-deduction-summary={formatDeductionSummaryTooltipText(
                                    overdueNetSummary.netQuantities.trace,
                                  )}
                                >
                                  采购 {formatDeliveryTrackingInt(overduePurchase)} 双 · 生产待分配{' '}
                                  {formatDeliveryTrackingInt(overdueProductionAwaiting)} 双
                                  {overdueDeductedOccupied > 0
                                    ? ` · 已扣占用 ${formatDeliveryTrackingInt(overdueDeductedOccupied)}`
                                    : ''}
                                </span>
                              </DeductionTraceTooltip>
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="mono">
                            {s.promise.median === null ? '无法计算' : `${s.promise.median} 天`}
                          </div>
                          <div className="row-sub">
                            有效 {s.promise.n} 行 · 缺失/异常 {s.promise.missing}
                          </div>
                        </td>
                        <td>
                          <div className="mono">
                            {s.actual.median === null ? '无法计算' : `${s.actual.median} 天`}
                          </div>
                          <div className="row-sub">
                            有效 {s.actual.n} 行 · 缺失/异常 {s.actual.missing}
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
        <section className="topic-panel" aria-label="齐料情况分析">
          <div className="split-grid">
            <div className="mini-card">
              <h3>齐料率（已判断口径）</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {formatDeliveryTrackingPct(mat.rate)}
              </div>
              <div className="row-sub">
                齐料 {mat.ready} / 已判断（齐料+缺料）{mat.ready + mat.short} 行
              </div>
            </div>
            <div className="mini-card">
              <h3>判断覆盖率</h3>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800 }}>
                {formatDeliveryTrackingPct(mat.coverage)}
              </div>
              <div className="row-sub">
                已判断 {mat.ready + mat.short} / 全部 {mat.total} 行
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
                <h3 style={{ margin: 0 }}>未判断 / 未同步</h3>
                {shortRows.length > 0 && (
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => openRowsDrawer(shortRows, '明确缺料明细')}
                  >
                    查看缺料明细 ({shortRows.length})
                  </button>
                )}
              </div>
              <div className="mono" style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>
                {mat.undetermined} / {mat.unsynced} 行
              </div>
              <div className="row-sub">明确缺料：{mat.short} 行</div>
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
        <section className="topic-panel" aria-label="事件原始记录">
          <div className="mini-card">
            <h3>
              异常事件与 PMC 反馈原文（覆盖 {evt.withEvent}/{evt.total} 行 ·{' '}
              {formatDeliveryTrackingPct(evt.coverage)} · 保留完整原文不自动拆因归责）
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
                    {r.pr || r.po || '未归属明细'} · {r.factory} · {r.style || '未知款号'}
                  </strong>
                  ：{r.eventText || '无事件原文'}
                  {r.pmcFeedback ? ` ｜ ${r.pmcFeedback}` : ''}
                </div>
                {r.id && (
                  <button
                    type="button"
                    className="mini-btn"
                    onClick={() => openSkuRowDrawer(r)}
                  >
                    查看源行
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
        <section className="topic-panel" aria-label="采购分类分析">
          <div className="mini-card">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 8,
              }}
            >
              <h3 style={{ margin: 0 }}>采购分类分析</h3>
              <span className="dt-badge accent">
                跨分类全局唯一款数：{scopedSummary.styleCount}
              </span>
            </div>
            <div className="spu-v2-detail-table-wrap">
              <table className="spu-v2-detail-table">
                <thead>
                  <tr>
                    <th>采购分类</th>
                    <th>唯一 PR</th>
                    <th>组内唯一款</th>
                    <th>唯一 SKU</th>
                    <th>鞋类下单数（双）</th>
                    <th>非鞋类 / 单位待核</th>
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
                          <strong>{cat}</strong>
                        </td>
                        <td className="mono">{catSummary.prCount}</td>
                        <td className="mono">{catSummary.styleCount}</td>
                        <td className="mono">{catSummary.skuCount}</td>
                        <td className="mono">{formatDeliveryTrackingInt(purchaseVal)}</td>
                        <td className="mono">{catSummary.unitUnknownRows} 行</td>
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
        <section className="topic-panel" aria-label="数据待核项">
          <div className="split-grid">
            {buckets.map((b) => (
              <div key={b.key} className="mini-card">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <h3 style={{ margin: 0 }}>{b.label}</h3>
                  {b.rows.length > 0 && (
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => openRowsDrawer(b.rows, `${b.label} · 待核明细`)}
                    >
                      核查 ({b.rows.length})
                    </button>
                  )}
                </div>
                <div className="mono" style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>
                  {b.rows.length} 行
                </div>
              </div>
            ))}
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
          <aside className="dt-drawer" aria-label="待核明细">
            <div className="drawer-head">
              <span>{drawerState.label} · 待核明细</span>
              <button type="button" className="mini-btn" onClick={() => setDrawerState(null)}>关闭</button>
            </div>
            <div className="drawer-body" role="status">
              {remoteTopic?.error ? (
                <button type="button" className="mini-btn" onClick={() => setDetailsRetry((value) => value + 1)}>
                  待核明细读取失败，点击重试
                </button>
              ) : '正在读取待核明细…'}
            </div>
          </aside>,
        );
      }
      const targetIssueScope = scopedRows.some((r) => r.unitOk)
        ? scopedRows.filter((r) => r.unitOk)
        : scopedRows;
      const isReceiveProgressIssue =
        drawerState.fieldKey === 'received' && drawerState.label === '收货进度';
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
          missingCount > 0 ? `缺失 ${missingCount}` : null,
          invalidCount > 0 ? `无效 ${invalidCount}` : null,
          negativeCount > 0 ? `负数 ${negativeCount}` : null,
          nonPositivePurchaseCount > 0 ? `非正下单 ${nonPositivePurchaseCount}` : null,
          overAllocatedCount > 0 ? `超100% ${overAllocatedCount}` : null,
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
          issueStat.missing > 0 ? `缺失 ${issueStat.missing}` : null,
          issueStat.invalid > 0 ? `无效 ${issueStat.invalid}` : null,
          issueStat.negative > 0 ? `负数 ${issueStat.negative}` : null,
        ]
          .filter(Boolean)
          .join(' · ');
      }
      const issueQtyStateText: Record<string, string> = {
        ok: '有效',
        missing: '缺失',
        invalid: '无效原值',
        negative: '负数待核',
      };
      const describeRowIssue = (r: DeliveryTrackingNormalizedRow): string => {
        if (isReceiveProgressIssue) {
          const cls = classifyDeliveryTrackingReceiveProgressIssue(r);
          const problems: string[] = [];
          if (cls.purchaseState !== 'ok') {
            problems.push(`下单:${issueQtyStateText[cls.purchaseState] || cls.purchaseState}`);
          } else if (cls.nonPositivePurchase) {
            problems.push('下单:需大于0');
          }
          if (cls.receivedState !== 'ok') {
            problems.push(`PMC收货:${issueQtyStateText[cls.receivedState] || cls.receivedState}`);
          }
          if (cls.overAllocated) {
            const allocVal = Number.isFinite(r.deductedOccupiedQty) ? r.deductedOccupiedQty : 0;
            problems.push(
              `超100%(收${r.qty.received.value ?? 0}+分摊${allocVal} > 下单${r.qty.purchase.value ?? 0})`,
            );
          }
          return problems.length > 0 ? problems.join(' · ') : `${drawerState.label}待核`;
        }
        const deps: Array<[string, string]> =
          drawerState.fieldKey === 'passed'
            ? [
                ['下单', r.qty.purchase.state],
                ['扣前合格', r.qty.passed.state],
              ]
            : drawerState.fieldKey === 'received'
              ? [
                  ['扣前合格', r.qty.passed.state] as [string, string],
                  ...(r.qty.received.state === 'invalid' || r.qty.received.state === 'negative'
                    ? ([['PMC收货', r.qty.received.state]] as Array<[string, string]>)
                    : []),
                  ['扣前在途', r.qty.inTransit.state] as [string, string],
                ]
              : drawerState.fieldKey === 'inTransit'
                ? [['扣前在途', r.qty.inTransit.state]]
                : [['下单', r.qty.purchase.state]];
        const problems = deps
          .filter(([, st]) => st !== 'ok')
          .map(([name, st]) => `${name}:${issueQtyStateText[st] || st}`);
        return problems.length > 0 ? problems.join(' · ') : `${drawerState.label}待核`;
      };
      return wrapDrawerPortal(
        <aside className="dt-drawer" aria-label="数量待核明细抽屉">
          <div className="drawer-head">
            <div className="drawer-head-info">
              <h2 style={{ margin: 0, fontSize: 15 }}>{drawerState.label} · 待核明细</h2>
              <div className="row-sub">
                共 {issueRows.length} 条记录需要核查
                {issueBreakdown ? `（${issueBreakdown}）` : ''}
              </div>
            </div>
            <div className="spu-v2-card-actions drawer-actions">
              <button
                type="button"
                className="mini-btn dt-close-btn"
                onClick={() => setDrawerState(null)}
              >
                关闭
              </button>
            </div>
          </div>
          <div className="spu-v2-detail-table-wrap dt-drawer-table-wrap">
            <table className="spu-v2-detail-table dt-drawer-table">
              <thead>
                <tr>
                  <th>源行 / PR</th>
                  <th>工厂 / 款号</th>
                  <th>状态</th>
                  <th>单位</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {issueRows.map((r) => (
                  <tr key={String(r.id)}>
                    <td className="mono">
                      <strong>{r.id}</strong>
                      <div className="row-sub">{r.pr || r.po || '无PR'}</div>
                    </td>
                    <td>
                      <div>{r.factory}</div>
                      <div className="row-sub mono">{r.style || '—'}</div>
                    </td>
                    <td className="mono">{describeRowIssue(r)}</td>
                    <td>{r.unit || '单位待核'}</td>
                    <td>
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() =>
                          openRowsDrawer(
                            issueRows,
                            `${drawerState.label} · 待核源行`,
                            String(r.id),
                          )
                        }
                      >
                        查看源行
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
              关闭详情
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
        ? drawerState.title
        : drawerState.title || `${row.sku || row.po || row.id} · 源行与单品详情`;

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
      ok: '有效',
      missing: '缺失',
      invalid: '无效原值',
      negative: '负数待核',
    };

    return wrapDrawerPortal(
      <aside className="dt-drawer" aria-label="源行与单品详情抽屉">
          <div className="drawer-head">
            <div className="drawer-head-main">
              {drawerImgSrc ? (
                <div
                  className="dt-drawer-thumb"
                  {...buildImagePreviewHandlers(
                    drawerImgSrc,
                    `${row.style || ''} · ${row.color || ''}`,
                    true,
                  )}
                >
                  <SpuCardImage
                    src={drawerImgSrc}
                    alt={`${row.style || ''} ${row.color || ''}`}
                    size="thumb"
                    eager
                  />
                </div>
              ) : (
                <div className="dt-drawer-thumb dt-drawer-noimg">无鞋图</div>
              )}
              <div className="drawer-head-info">
                <div className="badge-stack" style={{ marginBottom: 4 }}>
                  <CopyableCode
                    code={String(row.id)}
                    label="采购源行ID"
                    as="span"
                    className="dt-badge dt-source-row-id"
                    textClassName="mono"
                    inline
                    iconSize={10}
                  />
                  <span className="dt-badge">{row.group}</span>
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
                    {row.factory}
                    {row.sourceFactory && row.sourceFactory !== row.factory
                      ? `（原：${row.sourceFactory}）`
                      : ''}
                  </span>
                  <span>·</span>
                  {row.pr ? (
                    <CopyableCode
                      code={row.pr}
                      label="PR单号"
                      as="span"
                      className="dt-drawer-meta-code"
                      inline
                      iconSize={10}
                    />
                  ) : (
                    <span>无PR</span>
                  )}
                  <span>/</span>
                  {row.po ? (
                    <CopyableCode
                      code={row.po}
                      label="PO单号"
                      as="span"
                      className="dt-drawer-meta-code dt-drawer-po-copy-highlight"
                      inline
                      iconSize={10}
                    />
                  ) : (
                    <span>无PO</span>
                  )}
                  <span>·</span>
                  {row.style ? (
                    <CopyableCode
                      code={row.style}
                      label="款号"
                      as="span"
                      className="dt-drawer-meta-code"
                      inline
                      iconSize={10}
                    />
                  ) : (
                    <span>未知款号</span>
                  )}
                  <span>·</span>
                  <span>{row.color || '未知颜色'}</span>
                  <span>·</span>
                  <span>尺码 {row.size || '未知尺码'}</span>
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
                    <span>未知SKU</span>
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
                  title="打开单品详情"
                >
                  单品
                </button>
              )}
              <button
                type="button"
                className="mini-btn dt-close-btn"
                onClick={() => setDrawerState(null)}
              >
                关闭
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
                  <strong>切换 PO / 原始采购源行</strong>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="row-sub mono" style={{ fontSize: 12 }}>
                      第 {safeCurrentIndex + 1} / {drawerRows.length} 行
                    </span>
                    {drawerRows.length > 1 && (
                      <button
                        type="button"
                        className="dt-copy-all-btn"
                        title="一键复制当前所有 PO 单号（每行一个）"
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
                            toast.success(`已复制全部 ${pos.length} 条 PO 单号`);
                          }
                        }}
                      >
                        <Copy size={11} />
                        <span>复制全部 PO</span>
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
                    title="切换到上一条采购源行"
                    style={{ whiteSpace: 'nowrap', opacity: hasPrev ? 1 : 0.4 }}
                  >
                    ← 上一行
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
                      aria-label="选择原始明细行"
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
                    title="切换到下一条采购源行"
                    style={{ whiteSpace: 'nowrap', opacity: hasNext ? 1 : 0.4 }}
                  >
                    下一行 →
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
                        ? '收起快捷标签'
                        : '展开快捷标签'}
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
                          title={`[${idx + 1}/${drawerRows.length}] 点击切换行；点击 PO 号可直接选中复制`}
                        >
                          <CopyableCode
                            code={targetCode}
                            label="PO单号"
                            as="span"
                            className="dt-drawer-po-code-btn"
                            textClassName="mono"
                            iconSize={10}
                            showIcon={true}
                            inline
                            title={`单击选中并复制 PO: ${targetCode}`}
                          />
                          <span className="dt-drawer-po-factory-label">· {r.factory}</span>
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
              <h3>SKU 级生产分配池（表5A · 四国共享汇总）</h3>
              <div className="sgrid sgrid-4">
                <div>
                  <div className="sg-l">生产待分配</div>
                  <div className="sg-v mono">
                    {renderDrawerQty(table5ASummary.productionAwaiting)}
                  </div>
                </div>
                <div>
                  <div className="sg-l">生产中</div>
                  <div className="sg-v mono">
                    {renderDrawerQty(table5ASummary.inProduction)}
                  </div>
                </div>
                <div>
                  <div className="sg-l">TMS 工厂可用</div>
                  <div className="sg-v mono">
                    {renderDrawerQty(
                      table5ASummary.passedAwaiting ?? table5ASummary.factoryUsable,
                    )}
                  </div>
                </div>
                <div>
                  <div className="sg-l">工厂待发占用</div>
                  <div className="sg-v mono">
                    {renderDrawerQty(table5ASummary.factoryOccupied)}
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
                <h3>本单净值与占用顺延明细</h3>
                <div className="sgrid sgrid-4" style={{ marginBottom: 8 }}>
                  <div>
                    <div className="sg-l">生产待分配</div>
                    <div className="sg-v mono">
                      {renderDrawerQty(row.productionAwaitingQty)}
                    </div>
                  </div>
                  <div>
                    <div className="sg-l">生产中</div>
                    <div className="sg-v mono">
                      {renderDrawerQty(row.inProductionQty)}
                    </div>
                  </div>
                  <div>
                    <div className="sg-l">合格待分配</div>
                    <div className="sg-v mono">
                      {renderDrawerQty(row.passedAwaitingQty)}
                    </div>
                  </div>
                  <div>
                    <div className="sg-l">本单已扣占用</div>
                    <div className="sg-v mono">
                      {renderDrawerQty(row.deductedOccupiedQty)}
                    </div>
                  </div>
                </div>
                {rowTrace && (
                  <div className="dt-deduction-section">
                    <div className="dt-deduction-kv">
                      <span>FIFO 顺位</span>
                      <span className="mono">
                        {rowTrace.fifoRank !== null ? `#${rowTrace.fifoRank}（按下单日期排序）` : '未参与扣减'}
                      </span>
                    </div>
                    <div className="dt-deduction-kv">
                      <span>表5A 占用</span>
                      <span className="mono">{renderDrawerQty(rowTrace.skuOccupiedTotal)}</span>
                    </div>
                    <div className="dt-deduction-kv">
                      <span>他单先扣后余量</span>
                      <span className="mono">
                        {renderDrawerQty(
                          rowTrace.skuOccupiedTotal === null
                            ? null
                            : Math.max(
                                0,
                                rowTrace.skuOccupiedTotal - rowTrace.priorInTransitAbsorbed,
                              ),
                        )}
                      </span>
                    </div>
                    <div className="dt-deduction-kv">
                      <span>其他订单先扣</span>
                      <span className="mono">
                        {rowTrace.priorOrdersSummary.length > 0
                          ? `${rowTrace.priorOrdersSummary.length} 笔（合计 ${formatDeliveryTrackingInt(rowTrace.priorInTransitAbsorbed)}）`
                          : '无'}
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
                              {p.purchaseOrderNo || p.demandOrderNo || '无单号'}
                              {p.orderDate ? ` (${p.orderDate})` : ''}
                            </span>
                            <span className="mono">
                              {formatPurchasePoolPriorOrderPhases(p, formatDeliveryTrackingInt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {rowTrace.unabsorbedOccupiedOverflow > 0 && (
                      <div className="dt-deduction-warn">
                        未消化占用余量 {formatDeliveryTrackingInt(rowTrace.unabsorbedOccupiedOverflow)}（超出活跃在途池，已按 0 截断）
                      </div>
                    )}
                    {rowSummaryTrace.hasTmsDiff && (
                      <div className="dt-deduction-note">
                        可比 SKU 差额（TMS 减 PMC，按全量采购单）：{' '}
                        {rowSummaryTrace.tmsCrossSystemDiff && rowSummaryTrace.tmsCrossSystemDiff > 0
                          ? '+'
                          : ''}
                        {formatDeliveryTrackingInt(rowSummaryTrace.tmsCrossSystemDiff)}
                      </div>
                    )}
                    {!rowTrace.isEligible && rowTrace.ineligibleReason && (
                      <div className="dt-deduction-note">未扣减说明：{rowTrace.ineligibleReason}</div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          <div className="mini-card dt-evidence-card" style={{ marginBottom: 10 }}>
            <h3>扣减前 PMC 原始字段核对（表5B 源行）</h3>
            {!row.unitOk && (
              <div className="quote-box" style={{ marginBottom: 8 }}>
                ! 非鞋类或单位待核（当前单位：{row.unit || '未提供'}），不混入鞋类“双”汇总。
              </div>
            )}
            <div className="spu-v2-detail-table-wrap dt-drawer-table-wrap">
              <table className="spu-v2-detail-table dt-drawer-table is-pmc-raw">
                <thead>
                  <tr>
                    <th>扣减前 PMC 字段</th>
                    <th>
                      原始数量
                      {row.unitOk && row.unit ? `（${row.unit}）` : '（单位待核）'}
                    </th>
                    <th>校验状态</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ['purchaseQty', '下单数', 'purchase'],
                      ['passedQty', '扣减前 PMC 合格数', 'passed'],
                      ['receivedQty', 'PMC 收货数', 'received'],
                      ['inTransitQty', '扣减前在途数', 'inTransit'],
                    ] as const
                  ).map(([rawField, label, qtyKey]) => (
                    <tr key={qtyKey}>
                      <td>{label}</td>
                      <td className="mono">
                        {row[rawField] === null ||
                        row[rawField] === undefined ||
                        row[rawField] === '' ? (
                          <span className="dt-qty is-unknown">未提供</span>
                        ) : (
                          String(row[rawField])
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
                    <span>生产合格率</span>
                    <span
                      className="mono"
                      style={{
                        fontWeight: 700,
                        color:
                          passRatio === null ? 'var(--dt-null)' : 'var(--dt-good)',
                      }}
                    >
                      {formatDeliveryTrackingPct(passRatio)}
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
                    <span>收货完成率</span>
                    <span
                      className="mono"
                      style={{
                        fontWeight: 700,
                        color:
                          recvRatio === null ? 'var(--dt-null)' : 'var(--dt-blue)',
                      }}
                    >
                      {formatDeliveryTrackingPct(recvRatio)}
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
                  收货状态：<strong>{row.receiveStatus}</strong>
                </span>
                <span>采购类型：{row.purchaseTypeRaw || '常规加工单'}</span>
              </div>
            </div>
          </div>

          <div className="mini-card dt-evidence-card" style={{ marginBottom: 10 }}>
            <h3>六个交期节点与阈值判断</h3>
            <div className="sgrid">
              <div>
                <div className="sg-l">下单日</div>
                <div className="sg-v mono">{row.orderDate || '未提供'}</div>
              </div>
              <div>
                <div className="sg-l">需求日</div>
                <div className="sg-v mono">{row.demandDate || '未提供'}</div>
              </div>
              <div>
                <div className="sg-l">承诺开始</div>
                <div className="sg-v mono">{row.promiseStart || '未提供'}</div>
              </div>
              <div>
                <div className="sg-l">承诺结束</div>
                <div className="sg-v mono">{row.promiseEnd || '未提供'}</div>
              </div>
              <div>
                <div className="sg-l">实际开始</div>
                <div className="sg-v mono">{row.actualStart || '未提供'}</div>
              </div>
              <div>
                <div className="sg-l">实际结束</div>
                <div className="sg-v mono">{row.actualEnd || '未提供'}</div>
              </div>
            </div>
            <div className="row-sub" style={{ marginTop: 8 }}>
              承诺周期：
              {row.threshold.promiseDays === null
                ? '无法计算'
                : `${row.threshold.promiseDays} 天`}{' '}
              · 实际周期：
              {row.threshold.actualDays === null
                ? '无法计算'
                : `${row.threshold.actualDays} 天`}{' '}
              ·{' '}
              {row.threshold.limit === null
                ? '无默认阈值'
                : `阈值 ${row.threshold.limit} 天`}
              （
              <strong>
                {row.threshold.hit ||
                  (row.threshold.incomplete ? '周期不完整' : '阈值内')}
              </strong>
              ）
            </div>
            {dateIssues.length > 0 && (
              <div className="row-sub" style={{ marginTop: 4 }}>
                日期校验：{dateIssues.map((d) => d.issue).join('；')}
              </div>
            )}
          </div>

          <div className="mini-card dt-evidence-card" style={{ marginBottom: 10 }}>
            <h3>PMC 状态核对、冲突说明与反馈原文</h3>
            <div className="sgrid sgrid-4">
              <div>
                <div className="sg-l">生产状态原文</div>
                <div className="sg-v mono">{row.prodStatusRaw || '未提供'}</div>
              </div>
              <div>
                <div className="sg-l">PMC 超期字段</div>
                <div className="sg-v mono">{row.pmcOverdueRaw || '未提供'}</div>
              </div>
              <div>
                <div className="sg-l">齐料状态</div>
                <div className="sg-v mono">
                  {row.materialRaw ?? '未提供'} → {row.material}
                </div>
              </div>
              <div>
                <div className="sg-l">状态冲突核对</div>
                <div className="sg-v mono">
                  {row.conflicts.length > 0 ? row.conflicts.join('；') : '正常'}
                </div>
              </div>
            </div>
            {row.eventText && row.eventText.trim() && (
              <div className="quote-box" style={{ marginTop: 8 }}>
                <strong>事件原文：</strong>
                {row.eventText}
              </div>
            )}
            {row.pmcFeedback && row.pmcFeedback.trim() && (
              <div className="quote-box" style={{ marginTop: 6 }}>
                <strong>PMC 反馈：</strong>
                {row.pmcFeedback}
              </div>
            )}
          </div>

          <div className="mini-card dt-evidence-card">
            <h3>TMS 物流上下文</h3>
            {effectiveTmsStatus === 'unavailable' ? (
              <div className="quote-box" role="status" style={{ marginTop: 8 }}>
                ! TMS 物流源暂不可用，待发货数量未更新。
              </div>
            ) : !tmsCtx ? (
              <div className="row-sub" style={{ marginTop: 8 }}>
                暂无 TMS 物流与工厂库存记录
              </div>
            ) : (
              <>
                <div className="row-sub mono" style={{ marginTop: 8 }}>
                  待发货数量：
                  <strong>
                    {tmsCtx.toShippedQty !== null
                      ? `${formatDeliveryTrackingInt(tmsCtx.toShippedQty)} 双`
                      : '未提供'}
                  </strong>
                </div>
                <div className="spu-v2-detail-table-wrap" style={{ marginTop: 8 }}>
                  <table className="spu-v2-detail-table">
                    <thead>
                      <tr>
                        <th>TMS 仓库 / 原始工厂名</th>
                        <th>可用库存</th>
                        <th>占用库存</th>
                        <th>归并映射状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tmsCtx.factoryStock.map((fs) => (
                        <tr key={fs.tmsFactoryRaw}>
                          <td>{fs.tmsFactoryRaw}</td>
                          <td className="mono">
                            {fs.available !== null
                              ? formatDeliveryTrackingInt(fs.available)
                              : '未提供'}
                          </td>
                          <td className="mono">
                            {fs.occupied !== null
                              ? formatDeliveryTrackingInt(fs.occupied)
                              : '未提供'}
                          </td>
                          <td>
                            <span
                              className={`dt-badge ${fs.matchedFactory ? 'good' : 'warn'}`}
                            >
                              {fs.matchedFactory
                                ? `已匹配：${fs.matchedFactory}`
                                : '未匹配（保留原名）'}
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
              关闭详情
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
    { key: 'purchase', label: '下单总数量', stat: scopedSummary.quantities.purchase },
    {
      key: 'passed',
      label: '生产中',
      stat: scopedSummary.netQuantities.inProduction,
      progressLabel: '生产完成度',
      progressRatio: kpiCompletionRatio,
      progressTone: 'good',
      rawPassRatio: scopedSummary.passProgress.ratio,
      rawRecvRatio: scopedSummary.receiveProgress.ratio,
      tooltipTitle: '生产中 · 扣减前 PMC 口径核对',
      showDeductionTooltip: true,
    },
    {
      key: 'inTransit',
      label: '生产待分配',
      stat: scopedSummary.netQuantities.productionAwaiting,
      progressLabel: '待分配占比',
      progressRatio: scopedSummary.netQuantities.productionAwaitingRatio,
      progressTone: 'warn',
      progressOverlayRatio: scopedSummary.netQuantities.passedAwaitingRatio,
      progressOverlayTone: 'good',
      rawPassRatio: scopedSummary.passProgress.ratio,
      rawRecvRatio: scopedSummary.receiveProgress.ratio,
      tooltipTitle: '生产待分配 · SKU 级 FIFO 占用扣减与顺延明细',
      showDeductionTooltip: true,
    },
    {
      key: 'received',
      label: '收货进度',
      stat: scopedSummary.quantities.received,
      isPercentValue: true,
      issueCountOverride: scopedRecvNet.problemIds.length,
      progressParts: [
        `收货 ${formatDeliveryTrackingInt(scopedRecvNet.receivedKnownSum)}`,
        `+ 待发货 ${formatDeliveryTrackingInt(scopedRecvNet.allocatedToShipKnownSum)}`,
      ],
      progressRightText:
        scopedSummary.quantities.purchase.sum === null
          ? '下单 待核'
          : `下单 ${formatDeliveryTrackingInt(scopedSummary.quantities.purchase.sum)}`,
      progressRatio: scopedRecvNet.ratio,
      progressTone: 'blue',
      over100: scopedRecvNet.over100,
      rawPassRatio: scopedSummary.passProgress.ratio,
      rawRecvRatio: scopedSummary.receiveProgress.ratio,
      tooltipTitle: '收货进度 =（收货数 + 待发货数）/ 下单数',
      showDeductionTooltip: true,
    },
  ];

  const topics: Array<{ key: NonNullable<DeliveryTrackingFilters['topic']>; label: string }> = [
    { key: 'all', label: `全部（${topicCounts.all}）` },
    {
      key: 'dateRisk',
      label: `日期风险（${topicCounts.dateRisk}）`,
    },
    {
      key: 'promise',
      label: `承诺晚于需求（${topicCounts.promise}）`,
    },
    {
      key: 'threshold',
      label: `货期超阈值（${topicCounts.threshold}）`,
    },
    {
      key: 'compare',
      label: `工厂交期比较（${topicCounts.compare}）`,
    },
    {
      key: 'material',
      label: `齐料情况（缺 ${topicCounts.material}）`,
    },
    {
      key: 'events',
      label: `事件记录（${topicCounts.events}）`,
    },
    {
      key: 'categories',
      label: `采购分类（5类）`,
    },
    {
      key: 'quality',
      label: `数据待核（${topicCounts.quality}）`,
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
          aria-label="四个核心数量汇总"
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
                  ? `已知合计 ${formatDeliveryTrackingInt(item.stat.knownSum)}，另有 ${issueCount} 项待核`
                  : undefined;
              const tooltipText = item.showDeductionTooltip
                ? formatDeductionSummaryTooltipText(
                    scopedSummary.netQuantities.trace,
                    null,
                    scopedRecvBreakdown,
                  )
                : undefined;
              const valueNode = item.isPercentValue ? (
                <div
                  className={`value mono${item.showDeductionTooltip ? ' dt-deduction-trigger' : ''}`}
                  data-deduction-summary={tooltipText}
                  style={{ color: over100 ? 'var(--dt-warn)' : undefined }}
                >
                  {formatDeliveryTrackingReceiveProgressPct(ratio)}
                </div>
              ) : (
                <div
                  className={`value mono${item.showDeductionTooltip ? ' dt-deduction-trigger' : ''}`}
                  data-deduction-summary={tooltipText}
                  title={knownSumTitle}
                >
                  {item.key === 'purchase' && sumFullyMissing ? (
                    <span className="kpi-known-text">待核</span>
                  ) : (
                    <>
                      {item.key === 'purchase' && sumMissing && (
                        <span className="kpi-known-mark" aria-hidden="true">
                          ≥
                        </span>
                      )}
                      {formatDeliveryTrackingInt(displaySum)}
                      <span className="unit-suffix">
                        {scopedSummary.aggregatedUnit || '双'}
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
                          })
                        }
                      >
                        {issueCount} 项待核
                      </button>
                    )}
                  </div>
                  {item.showDeductionTooltip ? (
                    <DeductionTraceTooltip
                      title={item.tooltipTitle ?? item.label}
                      trace={scopedSummary.netQuantities.trace}
                      unitLabel={scopedSummary.aggregatedUnit || '双'}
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
                          {item.progressRightText ?? formatDeliveryTrackingPct(ratio)}
                        </strong>
                      </div>
                    </div>
                  )}
                  {item.key === 'inTransit' && (
                    <div className="kpi-deduction-row">
                      <span className="dt-deduction-badge">
                        其中合格待分配{' '}
                        {formatDeliveryTrackingInt(
                          scopedSummary.netQuantities.passedAwaiting.sum,
                        )}
                      </span>
                      {(scopedSummary.netQuantities.deductedOccupiedKnownSum > 0 ||
                        scopedSummary.netQuantities.trace.hasOverflow) && (
                        <>
                          <DeductionTraceTooltip
                            title={item.tooltipTitle ?? item.label}
                            trace={scopedSummary.netQuantities.trace}
                            unitLabel={scopedSummary.aggregatedUnit || '双'}
                            rawPassRatio={item.rawPassRatio}
                            rawRecvRatio={item.rawRecvRatio}
                            receiveBreakdown={scopedRecvBreakdown}
                          >
                            <span
                              className="dt-deduction-badge dt-deduction-trigger"
                              data-deduction-summary={tooltipText}
                            >
                              已扣占用{' '}
                              {formatDeliveryTrackingInt(
                                scopedSummary.netQuantities.deductedOccupiedKnownSum,
                              )}
                            </span>
                          </DeductionTraceTooltip>
                          {scopedSummary.netQuantities.trace.hasOverflow && (
                            <span className="dt-deduction-badge is-warn">
                              溢出{' '}
                              {formatDeliveryTrackingInt(
                                scopedSummary.netQuantities.trace.unabsorbedOccupiedOverflow,
                              )}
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
        aria-label="顶部固定搜索与筛选栏"
      >
        <div className="dt-filter-main-bar">
          <div className="dt-filter-left-tools">
            <div className="dt-search-wrap">
              <Search className="dt-search-icon" aria-hidden="true" />
              <input
                type="text"
                aria-label="搜索 PR、PO、工厂、款号、颜色或 SKU"
                placeholder="搜索 PR / PO / 工厂 / 款号 / 颜色 / SKU..."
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
                  aria-label="清空搜索"
                  title="清空搜索"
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
              aria-label="订单范围"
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
              aria-label="筛选条件"
            >
              <Filter size={12} aria-hidden="true" />
              <span>筛选</span>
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
                label="工厂:"
                title="工厂筛选"
                value={viewState.filters.factory}
                options={factoryPopoverOptions}
                onChange={(val) => handleSetFilter('factory', val)}
              />

              <SimpleSelectFilterPopover
                label="分类:"
                title="分类筛选"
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
                  <span>重置筛选</span>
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
              aria-label="更多筛选"
            >
              <SlidersHorizontal className="dt-tool-icon" />
              <span>更多筛选</span>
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
                <span>重置筛选</span>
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
            <span className="dt-filter-label">收货状态</span>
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
            <span className="dt-filter-label">专题聚焦</span>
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
        aria-label="三视图工作台"
      >
        <div className="card-head">
          <div className="card-head-left">
            <h2>
              {viewState.view === 'factory'
                ? '工厂汇总视图'
                : viewState.view === 'pr'
                  ? 'PR 需求单视图'
                  : '鞋款明细视图'}
            </h2>

            <div className="view-tabs" role="tablist" aria-label="三视图切换">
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
                工厂汇总 ({viewTabCounts.factory})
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
                PR 需求单 ({viewTabCounts.pr})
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
                鞋款明细 ({viewTabCounts.style})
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
                {isRefreshingScope ? '筛选更新中…' : '视图切换中…'}
              </span>
            )}
          </div>

          <div className="card-head-right">
            <div className="dt-summary-compact" aria-label="当前筛选规模与状态">
              <span>
                唯一 PR <strong>{scopedSummary.prCount}</strong>
              </span>
              <span>
                唯一款 <strong>{scopedSummary.styleCount}</strong>
              </span>
              <span>
                SKU <strong>{scopedSummary.skuCount}</strong>
              </span>
              <span>
                明细 <strong>{scopedSummary.rowCount}</strong>
              </span>
              {scopedSummary.noPrRows > 0 && (
                <span className="dt-badge warn">无PR {scopedSummary.noPrRows}</span>
              )}
              {scopedSummary.isSelfAggregated ? (
                <span className="dt-badge blue" title="当前筛选范围全为非鞋部件，已自洽汇总自身数量">
                  非鞋类自身汇总 {scopedSummary.rowCount}
                </span>
              ) : scopedSummary.unitUnknownRows > 0 ? (
                <span className="dt-badge warn">非鞋/待核 {scopedSummary.unitUnknownRows}</span>
              ) : null}
            </div>
            <span className="dt-head-divider" aria-hidden="true" />
            <div className="spu-v2-card-actions" aria-label="导出当前筛选数据">
              <button
                type="button"
                className="mini-btn"
                disabled={exporting || (remoteQueryEnabled && !exactResolvedVersion)}
                onClick={() => void handleExportCsv('groups')}
              >
                导出当前分组
              </button>
              <button
                type="button"
                className="mini-btn"
                disabled={exporting || (remoteQueryEnabled && !exactResolvedVersion)}
                onClick={() => void handleExportCsv('details')}
              >
                导出采购明细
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
