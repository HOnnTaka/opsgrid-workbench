import {
  type FC,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Layers, Package, Ship, Factory, ChevronDown, ChevronRight } from 'lucide-react';
import { nfStatic, tdStatic, tStatic, useLocale } from '@/i18n';
import { formatPurchasePoolPriorOrderPhases } from '@shared/purchase-pool-deduction';
import { SpuCardImage } from '@/pages/DailyInventory/SpuCardImage';
import { getAppZoomFactor, getZoomedBoundingClientRect, getZoomedViewportSize } from '@/lib/viewport-zoom';
import type { SkuDecisionDockMode } from './types';
import type {
  AggregatedInTransitBatch,
  AggregatedPurchaseBatch,
  PurchaseSkuEntry,
} from './dock-pipeline-aggregation';

export interface DockHoverAnchorCoords {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  arrowTop: number;
  cardTop: number;
  cardBottom: number;
  viewportHeight: number;
  bridgeWidth: number;
  arrowVisible: boolean;
}

export interface DockPopoverVerticalLayoutInput {
  cardTop: number;
  cardBottom: number;
  viewportHeight: number;
  maxHeight: number;
  popoverHeight?: number;
  margin?: number;
}

export interface DockPopoverVerticalLayoutResult {
  top: number;
  arrowTop: number;
  arrowVisible: boolean;
  effectiveHeight: number;
}

/**
 * 根据触发卡片位置与悬浮窗实测高度计算垂直定位与右侧指向箭头坐标。
 * 优先与触发卡片顶部齐平，底部防溢出时按实际高度钳制，避免用 maxHeight 估算导致矮浮层被过度上推。
 */
export function resolveDockLeftPopoverVerticalLayout(
  input: DockPopoverVerticalLayoutInput,
): DockPopoverVerticalLayoutResult {
  const { cardTop, cardBottom, viewportHeight, maxHeight, popoverHeight } = input;
  const margin = input.margin ?? 12;
  const effectiveHeight =
    popoverHeight && popoverHeight > 0
      ? Math.min(popoverHeight, maxHeight)
      : Math.min(360, maxHeight);

  const maxTop = Math.max(margin, viewportHeight - effectiveHeight - margin);
  const top = Math.max(margin, Math.min(cardTop, maxTop));

  const visibleTop = Math.max(margin, cardTop);
  const visibleBottom = Math.min(viewportHeight - margin, cardBottom);
  const anchorY =
    visibleBottom > visibleTop
      ? (visibleTop + visibleBottom) / 2
      : (cardTop + cardBottom) / 2;

  const arrowPadding = 20;
  const maxArrowTop = Math.max(arrowPadding, effectiveHeight - arrowPadding);
  const arrowTop = Math.max(arrowPadding, Math.min(maxArrowTop, anchorY - top));
  const arrowVisible = anchorY >= top - 16 && anchorY <= top + effectiveHeight + 16;

  return { top, arrowTop, arrowVisible, effectiveHeight };
}

/**
 * 侧边栏左侧悬浮窗的默认推荐宽度（与 SkuDecisionDock 默认宽度 560px 保持一致）。
 * 当左侧可用空间足够（availableLeft >= 560）时，展开为 560px，确保在全款双列网格下
 * 诸如 COL26201004-N07-36 等标准 18~22 位 SKU 编码拥有充裕空间完整展示，绝不截断。
 */
export const DEFAULT_DOCK_LEFT_POPOVER_WIDTH = 560;

export function computeDockLeftPopoverCoords(
  cardEl: HTMLElement,
  preferredWidth = DEFAULT_DOCK_LEFT_POPOVER_WIDTH,
  popoverHeight?: number,
): DockHoverAnchorCoords {
  const zoom = getAppZoomFactor();
  const { width: vw, height: vh } = getZoomedViewportSize(zoom);
  const cardRect = getZoomedBoundingClientRect(cardEl, zoom);
  const dockEl = cardEl.closest('.sku-decision-dock') as HTMLElement | null;
  const dockRect = dockEl ? getZoomedBoundingClientRect(dockEl, zoom) : cardRect;

  const gap = 14;
  const availableLeft = dockRect.left - gap - 16;
  const width =
    availableLeft >= 300
      ? Math.min(preferredWidth, availableLeft)
      : Math.min(preferredWidth, Math.max(300, vw - 32));

  const left =
    availableLeft >= 300
      ? Math.max(16, dockRect.left - width - gap)
      : Math.max(16, Math.min(cardRect.left - width - gap, vw - width - 16));

  const maxHeight = Math.min(640, Math.max(300, vh - 24));
  const verticalLayout = resolveDockLeftPopoverVerticalLayout({
    cardTop: cardRect.top,
    cardBottom: cardRect.bottom,
    viewportHeight: vh,
    maxHeight,
    popoverHeight,
  });
  const bridgeWidth = Math.max(
    gap + 14,
    Math.min(48, Math.ceil(cardRect.left - (left + width) + 6)),
  );

  return {
    top: verticalLayout.top,
    left,
    width,
    maxHeight,
    arrowTop: verticalLayout.arrowTop,
    cardTop: cardRect.top,
    cardBottom: cardRect.bottom,
    viewportHeight: vh,
    bridgeWidth,
    arrowVisible: verticalLayout.arrowVisible,
  };
}

function isCompactMobileSheetViewport(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 768px)').matches
  );
}

export function useDockLeftHoverController<TKey extends string = string>() {
  const [activeKey, setActiveKey] = useState<TKey | null>(null);
  const [coords, setCoords] = useState<DockHoverAnchorCoords | null>(null);
  const activeCardElRef = useRef<HTMLElement | null>(null);
  const activePreferredWidthRef = useRef<number | undefined>(undefined);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const openHover = useCallback(
    (key: TKey, cardEl: HTMLElement, preferredWidth?: number, forceOpen = false) => {
      if (!forceOpen && isCompactMobileSheetViewport()) {
        return;
      }
      clearCloseTimer();
      activeCardElRef.current = cardEl;
      activePreferredWidthRef.current = preferredWidth;
      setActiveKey(key);
      setCoords(computeDockLeftPopoverCoords(cardEl, preferredWidth));
    },
    [clearCloseTimer],
  );

  const scheduleClose = useCallback(() => {
    if (isCompactMobileSheetViewport()) {
      return;
    }
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      setActiveKey(null);
      setCoords(null);
      activeCardElRef.current = null;
      activePreferredWidthRef.current = undefined;
    }, 140);
  }, [clearCloseTimer]);

  const closeImmediately = useCallback(() => {
    clearCloseTimer();
    setActiveKey(null);
    setCoords(null);
    activeCardElRef.current = null;
    activePreferredWidthRef.current = undefined;
  }, [clearCloseTimer]);

  useEffect(() => {
    return () => clearCloseTimer();
  }, [clearCloseTimer]);

  useEffect(() => {
    if (!activeKey) return;
    const handleReposition = () => {
      if (isCompactMobileSheetViewport()) return;
      const el = activeCardElRef.current;
      if (!el || !el.isConnected) {
        closeImmediately();
        return;
      }
      const cardRect = el.getBoundingClientRect();
      const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
      const dockEl = el.closest('.sku-decision-dock') as HTMLElement | null;
      if (cardRect.bottom <= 8 || cardRect.top >= vh - 8) {
        closeImmediately();
        return;
      }
      if (dockEl) {
        const dockRect = dockEl.getBoundingClientRect();
        if (cardRect.bottom <= dockRect.top + 8 || cardRect.top >= dockRect.bottom - 8) {
          closeImmediately();
          return;
        }
      }
      setCoords(computeDockLeftPopoverCoords(el, activePreferredWidthRef.current));
    };
    window.addEventListener('resize', handleReposition, { passive: true });
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [activeKey, closeImmediately]);

  return {
    activeKey,
    coords,
    openHover,
    scheduleClose,
    cancelClose: clearCloseTimer,
    closeImmediately,
  };
}

interface DockLeftHoverPortalProps {
  coords: DockHoverAnchorCoords | null;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onClose?: () => void;
  ariaLabel: string;
  children: ReactNode;
}

export const DockLeftHoverPortal: FC<DockLeftHoverPortalProps> = ({
  coords,
  onMouseEnter,
  onMouseLeave,
  onClose,
  ariaLabel,
  children,
}) => {
  const { t } = useLocale();
  const [isMobileSheet, setIsMobileSheet] = useState(isCompactMobileSheetViewport);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(max-width: 768px)');
    const sync = () => setIsMobileSheet(mql.matches);
    sync();
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', sync);
      return () => mql.removeEventListener('change', sync);
    }
    mql.addListener(sync);
    return () => mql.removeListener(sync);
  }, []);

  useEffect(() => {
    if (!coords || !isMobileSheet || !onClose) return;
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [coords, isMobileSheet, onClose]);

  useLayoutEffect(() => {
    if (!coords || isMobileSheet) {
      setMeasuredHeight(null);
      return;
    }
    const el = panelRef.current;
    if (!el) return;

    const syncHeight = () => {
      const nextHeight = el.getBoundingClientRect().height;
      if (nextHeight > 0) {
        setMeasuredHeight((prev) =>
          prev === null || Math.abs(prev - nextHeight) > 0.5 ? nextHeight : prev,
        );
      }
    };

    syncHeight();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, [coords, isMobileSheet]);

  if (!coords || typeof document === 'undefined' || !document.body) {
    return null;
  }

  if (isMobileSheet) {
    return createPortal(
      <div
        className="fixed inset-0 z-[9999] flex flex-col justify-end bg-black/45"
        role="presentation"
        onClick={() => onClose?.()}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          className="dock-left-hover-popover bg-card text-card-foreground border-t border-border rounded-t-[14px] w-screen max-w-screen max-h-[82dvh] flex flex-col overflow-hidden shadow-2xl"
          style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="relative px-3 py-2 bg-muted/50 border-b border-border/70 flex items-center justify-between gap-2 shrink-0">
            <span
              className="w-8 h-1 rounded-full bg-border/90 absolute left-1/2 -translate-x-1/2 top-1"
              aria-hidden="true"
            />
            <span className="text-[11px] font-semibold text-foreground truncate pt-1">
              {ariaLabel}
            </span>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-2 py-0.5 rounded border border-border bg-card text-[11px] text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                aria-label={t('关闭明细弹窗', 'Close details dialog')}
              >
                {t('关闭', 'Close')}
              </button>
            )}
          </div>
          {children}
        </div>
      </div>,
      document.body,
    );
  }

  const verticalLayout = resolveDockLeftPopoverVerticalLayout({
    cardTop: coords.cardTop,
    cardBottom: coords.cardBottom,
    viewportHeight: coords.viewportHeight,
    maxHeight: coords.maxHeight,
    popoverHeight: measuredHeight ?? undefined,
  });

  return createPortal(
    <div
      className="dock-left-hover-shell overflow-visible"
      style={{
        position: 'fixed',
        top: `${verticalLayout.top}px`,
        left: `${coords.left}px`,
        width: `${coords.width}px`,
        zIndex: 9999,
      }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {/* 透明 Hover 桥接区：保证鼠标从右侧抽屉卡片左移进入浮层时不触发关闭 */}
      <div
        aria-hidden="true"
        className="absolute top-0 bottom-0"
        style={{
          left: '100%',
          width: `${coords.bridgeWidth}px`,
        }}
      />
      {verticalLayout.arrowVisible && (
        <svg
          aria-hidden="true"
          width="9"
          height="18"
          viewBox="0 0 9 18"
          className="dock-left-hover-arrow pointer-events-none absolute"
          style={{
            left: 'calc(100% - 1px)',
            top: `${verticalLayout.arrowTop}px`,
            transform: 'translateY(-50%)',
          }}
        >
          <path d="M0 1 L8 9 L0 17 Z" fill="currentColor" />
          <path
            d="M0.5 1 L8 9 L0.5 17"
            fill="none"
            stroke="var(--dock-popover-arrow-stroke, var(--border))"
            strokeWidth="1"
            strokeLinejoin="round"
          />
        </svg>
      )}
      <div
        ref={panelRef}
        role="dialog"
        aria-label={ariaLabel}
        className="dock-left-hover-popover frosted-popover text-card-foreground border border-border/85 rounded-xl flex flex-col overflow-hidden w-full"
        style={{
          maxHeight: `${coords.maxHeight}px`,
          boxShadow:
            '0 10px 26px -6px rgba(15, 23, 42, 0.11), 0 3px 10px -2px rgba(15, 23, 42, 0.05), 0 0 0 1px rgba(15, 23, 42, 0.03)',
        }}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
};

const formatDateShort = (val?: string | null) => {
  if (!val) return '—';
  return String(val).slice(0, 10);
};

const formatQtyOrPending = (val: number | null | undefined) => {
  if (val === null || val === undefined || Number.isNaN(val)) {
    return tStatic('待核', 'Pending');
  }
  return nfStatic(val);
};

export interface InTransitBatchHoverContentProps {
  batch: AggregatedInTransitBatch;
  mode: SkuDecisionDockMode;
  spuCode?: string;
}

export const InTransitBatchHoverContent: FC<InTransitBatchHoverContentProps> = ({
  batch,
  mode,
}) => {
  const { t, tf, td, tc, nf } = useLocale();
  const rep = batch.representative;
  const showReceived = batch.isReceivedCompleted;
  const batchDisplayTotal = showReceived ? batch.totalReceivedQty : batch.totalQty;
  const modeLabel =
    mode === 'spu'
      ? t('按款聚合明细', 'Style Breakdown')
      : mode === 'color'
        ? t('按色聚合明细', 'Color Breakdown')
        : t('单码批次明细', 'Size Batch Detail');
  const countryLabel =
    batch.countryStr === '未分配'
      ? t('未分配', 'Unassigned')
      : batch.countryStr
          .split('/')
          .map((part) => tc(part.trim()))
          .join('/');

  return (
    <div className="dock-hover-detail-inner flex flex-col flex-1 min-h-0 overflow-hidden text-xs">
      {/* 顶部固定栏 */}
      <div className="px-3 py-2 bg-muted/40 border-b border-border/70 shrink-0">
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 bg-primary/15 text-primary font-semibold text-[11px] px-1.5 py-0.5 rounded">
              <Ship size={11} />
              {countryLabel}
            </span>
            <span className="bg-card border border-border/80 text-foreground font-medium text-[10px] px-1.5 py-0.5 rounded">
              {modeLabel}
            </span>
            <span className="bg-muted text-muted-foreground font-mono text-[10px] px-1.5 py-0.5 rounded">
              {td(batch.status)}
            </span>
          </div>
          <div className="text-right shrink-0 whitespace-nowrap">
            <span className="text-[10px] text-muted-foreground mr-1">
              {batch.isPlanned ? t('已计划发货合计', 'Planned Total') : showReceived ? t('已接收合计', 'Received Total') : t('tms在途合计', 'TMS Transit Total')}
            </span>
            <strong
              className={`text-sm font-bold font-mono ${
                showReceived ? 'text-success' : 'text-primary'
              }`}
            >
              +{nf(batchDisplayTotal)}
            </strong>
            <span className="text-[10px] text-muted-foreground ml-0.5">{t('件', 'pcs')}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-2 text-[11px] font-mono bg-card/80 rounded px-2 py-1 border border-border/50">
          <div className="truncate">
            <span className="text-muted-foreground font-sans mr-1">
              {batch.isPlanned ? t('暂定柜号:', 'Est. Container:') : t('柜号:', 'Container:')}
            </span>
            <strong className="text-foreground select-all">
              {batch.cabinetNo || (batch.isPlanned ? t('待装柜', 'Pending Load') : '—')}
            </strong>
          </div>
          <div className="truncate">
            <span className="text-muted-foreground font-sans mr-1">{t('单号:', 'Order No.:')}</span>
            <span className="text-foreground/90 select-all">{batch.orderNo || '—'}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 mt-1 text-[10px] text-muted-foreground">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 min-w-0">
            <span className="whitespace-nowrap">
              {t('装柜', 'Loaded')} <strong className="font-mono text-foreground">{formatDateShort(rep.zhuangGuiDate)}</strong>
            </span>
            <span className="whitespace-nowrap">
              · {t('发运', 'Shipped')} <strong className="font-mono text-foreground">{formatDateShort(rep.shipDate || rep.chuYunDate)}</strong>
            </span>
            <span className="whitespace-nowrap">
              · {t('预计到货', 'ETA')} <strong className="font-mono text-primary">{formatDateShort(rep.estimatedArrivalDate)}</strong>
            </span>
          </span>
          <span className="font-mono shrink-0 whitespace-nowrap">
            {tf('{colors}色 · {sizes}码', '{colors} colors · {sizes} sizes', {
              colors: batch.colorCount,
              sizes: batch.skuCount,
            })}
          </span>
        </div>
      </div>

      {/* 滚动明细主体：使用非伸缩块级容器 + shrink-0，严禁子色卡被 flex 压缩截断尺码 */}
      <div className="p-2.5 overflow-y-auto flex-1 min-h-0 space-y-2">
        {mode === 'spu' ? (
          batch.colorGroups.map((cg) => {
            const cgDisplayQty = showReceived ? cg.totalReceivedQty : cg.totalQty;
            const sharePct =
              batchDisplayTotal > 0 ? Math.round((cgDisplayQty / batchDisplayTotal) * 1000) / 10 : 0;
            const useTwoColumnGrid = cg.entries.length > 2;
            const displayColor =
              cg.colorName === '默认颜色' ? t('默认颜色', 'Default Color') : td(cg.colorName);
            return (
              <div
                key={cg.colorName}
                className="border border-border/70 rounded-lg bg-card shrink-0"
              >
                <div className="px-2.5 py-1 bg-muted/35 border-b border-border/50 rounded-t-lg flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {cg.colorImage ? (
                      <span className="w-4 h-4 rounded border border-border/60 shrink-0 overflow-hidden inline-block">
                        <SpuCardImage
                          src={cg.colorImage}
                          alt={displayColor}
                          size="thumb"
                          eager
                          className="w-full h-full object-cover"
                        />
                      </span>
                    ) : (
                      <Layers size={12} className="text-primary shrink-0" />
                    )}
                    <strong className="text-[11px] font-semibold text-foreground truncate">
                      {displayColor}
                    </strong>
                    <span className="text-[10px] text-muted-foreground font-mono shrink-0">
                      {tf('({count}码)', '({count} sizes)', { count: cg.entries.length })}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono whitespace-nowrap">
                    <span className="text-[10px] text-muted-foreground">{sharePct}%</span>
                    <strong
                      className={`text-xs font-bold ${
                        showReceived ? 'text-success' : 'text-primary'
                      }`}
                    >
                      {tf('+{qty} 件', '+{qty} pcs', { qty: nf(cgDisplayQty) })}
                    </strong>
                  </div>
                </div>
                <div
                  className={
                    useTwoColumnGrid
                      ? 'grid grid-cols-1 sm:grid-cols-2 gap-x-2 gap-y-1 p-1.5'
                      : 'divide-y divide-border/40'
                  }
                >
                  {cg.entries.map((entry) => {
                    const isEntryMixedReceived =
                      !showReceived && !batch.isPlanned && entry.qty <= 0 && entry.receivedQty > 0;
                    const entryDisplayQty = showReceived ? entry.receivedQty : entry.qty;
                    const entryPct =
                      batchDisplayTotal > 0
                        ? Math.round((entryDisplayQty / batchDisplayTotal) * 1000) / 10
                        : 0;
                    return (
                      <div
                        key={entry.sku}
                        className={
                          useTwoColumnGrid
                            ? 'px-2 py-1 rounded bg-muted/20 border border-border/35 flex items-center justify-between gap-1.5 text-[11px] hover:bg-muted/35'
                            : 'px-2.5 py-1 flex items-center justify-between gap-2 text-[11px] hover:bg-muted/20'
                        }
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="inline-flex items-center justify-center min-w-[34px] px-1 py-0.5 rounded bg-muted text-foreground font-mono text-[10px] font-semibold shrink-0">
                            {td(entry.sizeName)}
                          </span>
                          <span
                            className="font-mono text-foreground/85 select-all truncate text-[10px]"
                            title={entry.sku}
                          >
                            {entry.sku}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 font-mono whitespace-nowrap">
                          {!useTwoColumnGrid && (
                            <div className="w-12 h-1.5 bg-muted rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  showReceived ? 'bg-success/75' : 'bg-primary/75'
                                }`}
                                style={{
                                  width: isEntryMixedReceived
                                    ? '0%'
                                    : `${Math.min(100, Math.max(4, entryPct))}%`,
                                }}
                              />
                            </div>
                          )}
                          {isEntryMixedReceived ? (
                            <strong className="text-success font-semibold text-right select-all">
                              {tf('已接收 +{qty} 件', 'Received +{qty} pcs', { qty: nf(entry.receivedQty) })}
                            </strong>
                          ) : (
                            <strong
                              className={`font-semibold text-right select-all ${
                                showReceived ? 'text-success' : 'text-primary'
                              }`}
                            >
                              {tf('+{qty} 件', '+{qty} pcs', { qty: nf(entryDisplayQty) })}
                            </strong>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        ) : (
          <div className="border border-border/70 rounded-lg bg-card shrink-0">
            <div className="px-2.5 py-1 bg-muted/35 border-b border-border/50 rounded-t-lg flex items-center justify-between text-[10px] text-muted-foreground font-semibold">
              <span>
                {tf('尺码 / SKU 编码 ({color})', 'Size / SKU ({color})', {
                  color: batch.entries[0]?.colorName
                    ? td(batch.entries[0].colorName)
                    : t('当前颜色', 'Current Color'),
                })}
              </span>
              <span>{t('批次数量 / 占比', 'Batch Qty / Share')}</span>
            </div>
            <div className="divide-y divide-border/40">
              {batch.entries.map((entry) => {
                const isEntryMixedReceived =
                  !showReceived && !batch.isPlanned && entry.qty <= 0 && entry.receivedQty > 0;
                const entryDisplayQty = showReceived ? entry.receivedQty : entry.qty;
                const entryPct =
                  batchDisplayTotal > 0
                    ? Math.round((entryDisplayQty / batchDisplayTotal) * 1000) / 10
                    : 0;
                return (
                  <div
                    key={entry.sku}
                    className="px-2.5 py-1 flex items-center justify-between gap-2 text-[11px] hover:bg-muted/20"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-flex items-center justify-center min-w-[36px] px-1.5 py-0.5 rounded bg-muted text-foreground font-mono text-[10px] font-semibold shrink-0">
                        {td(entry.sizeName)}
                      </span>
                      <span
                        className="font-mono text-foreground/90 select-all truncate"
                        title={entry.sku}
                      >
                        {entry.sku}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 font-mono whitespace-nowrap">
                      <span className="text-[10px] text-muted-foreground w-9 text-right">
                        {isEntryMixedReceived ? t('已收', 'Recv') : `${entryPct}%`}
                      </span>
                      <div className="w-14 h-1.5 bg-muted rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            showReceived ? 'bg-success/75' : 'bg-primary/75'
                          }`}
                          style={{
                            width: isEntryMixedReceived
                              ? '0%'
                              : `${Math.min(100, Math.max(4, entryPct))}%`,
                          }}
                        />
                      </div>
                      {isEntryMixedReceived ? (
                        <strong className="text-success font-semibold min-w-[54px] text-right select-all">
                          {tf('已接收 +{qty} 件', 'Received +{qty} pcs', { qty: nf(entry.receivedQty) })}
                        </strong>
                      ) : (
                        <strong
                          className={`font-semibold min-w-[54px] text-right select-all ${
                            showReceived ? 'text-success' : 'text-primary'
                          }`}
                        >
                          {tf('+{qty} 件', '+{qty} pcs', { qty: nf(entryDisplayQty) })}
                        </strong>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const PurchaseHoverEntryRow: FC<{
  entry: PurchaseSkuEntry;
  showPoLabel: boolean;
  showFactoryLabel: boolean;
}> = ({ entry, showPoLabel, showFactoryLabel }) => {
  const { tf, td, nf } = useLocale();
  const et = entry.deductionTrace;
  const ts = !et ? entry.traceSummary : undefined;
  const traceSource = et ?? ts;
  const entryPoText = String(entry.rawItem.purchaseOrderNo || '').trim();
  const entryFactoryText = String(entry.norm?.factory || '').trim();
  const showEntryPo = showPoLabel && Boolean(entryPoText);
  const showEntryFactory = showFactoryLabel && Boolean(entryFactoryText);
  const showSubRow = Boolean(traceSource) || showEntryPo || showEntryFactory;

  return (
    <div className="px-2.5 py-1 hover:bg-muted/20">
      <div className="grid grid-cols-[minmax(96px,1.4fr)_repeat(4,minmax(52px,1fr))] gap-1 items-center text-[11px] font-mono">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center justify-center min-w-[34px] px-1 py-0.5 rounded bg-muted text-foreground text-[10px] font-semibold shrink-0">
            {td(entry.sizeName)}
          </span>
          <span
            className="text-foreground/90 select-all truncate text-[10px]"
            title={entry.sku}
          >
            {entry.sku}
          </span>
        </div>
        <span className="text-right text-foreground">
          {formatQtyOrPending(entry.purchaseQty)}
        </span>
        <span className="text-right text-foreground">
          {formatQtyOrPending(entry.inProductionQty)}
        </span>
        <span className="text-right text-foreground">
          {formatQtyOrPending(entry.passedAwaitingQty)}
        </span>
        <strong className="text-right text-primary font-semibold select-all">
          {formatQtyOrPending(entry.productionAwaitingQty)}
        </strong>
      </div>
      {showSubRow && (
        <div className="mt-0.5 pl-2 sm:pl-[40px] text-[9px] font-mono text-muted-foreground flex flex-wrap gap-x-2">
          {showEntryPo && (
            <span className="text-foreground/80 font-medium">
              PO {entryPoText}
            </span>
          )}
          {showEntryFactory && (
            <span className="text-foreground/75">
              {td(entryFactoryText)}
            </span>
          )}
          {traceSource && (
            <>
              <span>
                {tf('扣前在途 {transit} · 扣前PMC合格 {passed} · 收货 {recv}', 'Pre-Deduct Transit {transit} · Passed {passed} · Recv {recv}', {
                  transit: formatQtyOrPending(traceSource.rawInTransit),
                  passed: formatQtyOrPending(traceSource.rawPassed),
                  recv: formatQtyOrPending(traceSource.rawReceived),
                })}
              </span>
              {entry.deductedOccupiedQty > 0 && (
                <span className="text-warning">
                  {tf('本单扣占用 -{qty}', 'Deducted -{qty}', { qty: nf(entry.deductedOccupiedQty) })}
                </span>
              )}
              {traceSource.priorInTransitAbsorbed > 0 && (
                <span>
                  {tf('其他订单先扣 {qty}', 'Prior orders deducted {qty}', { qty: nf(traceSource.priorInTransitAbsorbed) })}
                </span>
              )}
              {traceSource.unabsorbedOccupiedOverflow > 0 && (
                <span className="text-warning">
                  {tf('占用溢出 {qty}', 'Overflow {qty}', { qty: nf(traceSource.unabsorbedOccupiedOverflow) })}
                </span>
              )}
              {et && !et.isEligible && et.ineligibleReason && (
                <span>({td(et.ineligibleReason)})</span>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export interface PurchaseBatchHoverContentProps {
  batch: AggregatedPurchaseBatch;
  mode: SkuDecisionDockMode;
  defaultTraceExpanded?: boolean;
}

export const PurchaseBatchHoverContent: FC<PurchaseBatchHoverContentProps> = ({
  batch,
  mode,
  defaultTraceExpanded = false,
}) => {
  const { isEn, t, tf, td, nf } = useLocale();
  const [isTraceExpanded, setIsTraceExpanded] = useState(defaultTraceExpanded);

  useEffect(() => {
    setIsTraceExpanded(defaultTraceExpanded);
  }, [batch.key, defaultTraceExpanded]);

  const item = batch.representativeItem;
  const norm = batch.representativeNorm;
  const trace = batch.traceSummary;
  const singleTrace =
    batch.entries.length === 1 ? batch.entries[0]?.deductionTrace ?? null : null;
  const modeLabel =
    mode === 'spu'
      ? t('按款聚合明细', 'Style Breakdown')
      : mode === 'color'
        ? t('按色聚合明细', 'Color Breakdown')
        : t('单码订单明细', 'Size Order Detail');
  const showTracePanel =
    (trace.skuOccupiedTotal !== null && trace.skuOccupiedTotal > 0) ||
    trace.deductedFromInTransit > 0 ||
    trace.priorOrdersSummary.length > 0 ||
    trace.hasOverflow ||
    trace.hasTmsDiff ||
    batch.entries.some((e) => e.deductionTrace && !e.deductionTrace.isEligible);

  const hasMultiplePos = (batch.purchaseOrderNos?.length ?? 0) > 1;
  const showPoInRows =
    hasMultiplePos ||
    (batch.groupBy === 'pr' &&
      batch.entries.length > 1 &&
      (batch.purchaseOrderNos?.length ?? 0) > 0);
  const hasMultipleFactories = (batch.factories?.length ?? 0) > 1;
  const factoryDisplay = hasMultipleFactories
    ? batch.factories.map((f) => td(f)).join(' / ')
    : td(batch.factories?.[0] || norm.factory);
  const demandOrderDisplay = String(item.demandOrderNo || '').trim() || t('无需求单号', 'No PR No.');
  const poSummaryText = hasMultiplePos
    ? tf('共 {count} 张 ({first} 等)', '{count} POs ({first}, etc.)', {
        count: batch.purchaseOrderNos.length,
        first: batch.purchaseOrderNos[0],
      })
    : batch.purchaseOrderNos?.[0] || item.purchaseOrderNo || '—';
  const poSummaryTitle = hasMultiplePos
    ? batch.purchaseOrderNos.join(t('、', ', '))
    : batch.purchaseOrderNos?.[0] || item.purchaseOrderNo || undefined;

  return (
    <div className="dock-hover-detail-inner flex flex-col flex-1 min-h-0 overflow-hidden text-xs">
      {/* 顶部固定栏 */}
      <div className="px-3 py-2 bg-muted/40 border-b border-border/70 shrink-0">
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className="inline-flex items-center gap-1 bg-primary/15 text-primary font-semibold text-[11px] px-1.5 py-0.5 rounded"
              title={factoryDisplay}
            >
              <Factory size={11} />
              {factoryDisplay}
            </span>
            <span className="bg-card border border-border/80 text-foreground font-medium text-[10px] px-1.5 py-0.5 rounded">
              {modeLabel}
            </span>
            <span className="bg-muted text-muted-foreground text-[10px] px-1.5 py-0.5 rounded">
              {td(item.status || '进行中')}
            </span>
            {batch.totalDeductedOccupiedQty > 0 && (
              <span className="bg-warning/15 text-warning border border-warning/30 font-mono text-[10px] px-1.5 py-0.5 rounded">
                {tf('已扣占用 {qty}', 'Deducted {qty}', { qty: nf(batch.totalDeductedOccupiedQty) })}
              </span>
            )}
          </div>
          <span className="text-[10px] font-mono text-muted-foreground shrink-0">
            {tf('{colors}色 · {sizes}码', '{colors} colors · {sizes} sizes', {
              colors: batch.colorCount,
              sizes: batch.skuCount,
            })}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-2 text-[11px] font-mono bg-card/80 rounded px-2 py-1 border border-border/50 mb-1.5">
          <div className="truncate">
            <span className="text-muted-foreground font-sans mr-1">{t('需求单:', 'PR:')}</span>
            <strong className="text-foreground select-all">{demandOrderDisplay}</strong>
          </div>
          <div className="truncate" title={poSummaryTitle}>
            <span className="text-muted-foreground font-sans mr-1">{t('采购单:', 'PO:')}</span>
            <strong className="text-foreground/90 select-all">
              {poSummaryText}
            </strong>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1 text-center bg-card rounded px-1.5 py-1 border border-border/50 text-[9.5px] sm:text-[10px]">
          <div>
            <span className="text-muted-foreground block whitespace-nowrap">{t('采购下单', 'Ordered')}</span>
            <strong className="font-mono text-foreground font-semibold text-xs">
              {formatQtyOrPending(batch.totalPurchaseQty)}
            </strong>
          </div>
          <div>
            <span className="text-muted-foreground block whitespace-nowrap">{t('生产中', 'In Prod')}</span>
            <strong className="font-mono text-foreground font-semibold text-xs">
              {formatQtyOrPending(batch.totalInProductionQty)}
            </strong>
          </div>
          <div>
            <span className="text-muted-foreground block whitespace-nowrap">{t('合格待分配', 'Passed Await')}</span>
            <strong className="font-mono text-foreground font-semibold text-xs">
              {formatQtyOrPending(batch.totalPassedAwaitingQty)}
            </strong>
          </div>
          <div>
            <span className="text-muted-foreground block whitespace-nowrap">{t('生产待分配', 'Prod Await')}</span>
            <strong className="font-mono text-primary font-bold text-xs">
              {formatQtyOrPending(batch.totalProductionAwaitingQty)}
            </strong>
          </div>
        </div>
      </div>

      {/* 滚动明细主体：使用非伸缩块级容器 + shrink-0，确保全尺码完整展示 */}
      <div className="p-2.5 overflow-y-auto flex-1 min-h-0 space-y-2">
        {/* 扣前原值与占用顺延溯源（上下两行布局，杜绝窄屏标题与数值叠加遮挡） */}
        <div className="border border-border/70 rounded-lg bg-muted/20 text-[10px] shrink-0 overflow-hidden">
          <button
            type="button"
            aria-expanded={isTraceExpanded}
            onClick={() => setIsTraceExpanded((prev) => !prev)}
            className="w-full px-2.5 py-1.5 flex flex-col gap-1 text-left hover:bg-muted/35 transition-colors cursor-pointer"
            title={isTraceExpanded ? t('点击收起扣前原值与顺延溯源', 'Click to collapse pre-deduct & FIFO trace') : t('点击展开扣前原值与顺延溯源', 'Click to expand pre-deduct & FIFO trace')}
          >
            <div className="w-full flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                {isTraceExpanded ? (
                  <ChevronDown size={12} className="text-muted-foreground shrink-0" />
                ) : (
                  <ChevronRight size={12} className="text-muted-foreground shrink-0" />
                )}
                <span className="font-semibold text-foreground truncate">
                  {t('扣前原值与顺延溯源', 'Pre-Deduct Values & FIFO Rollover Trace')}
                </span>
                {singleTrace?.fifoRank !== null && singleTrace?.fifoRank !== undefined && (
                  <span className="px-1 py-0.2 rounded bg-primary/10 text-primary font-mono font-semibold whitespace-nowrap shrink-0">
                    FIFO #{singleTrace.fifoRank}
                  </span>
                )}
              </div>
              <span className="text-primary font-sans font-medium whitespace-nowrap shrink-0">
                {isTraceExpanded ? t('收起', 'Collapse') : t('展开', 'Expand')}
              </span>
            </div>
            {!isTraceExpanded && (
              <div className="w-full pl-4 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-muted-foreground text-[10px]">
                <span className="whitespace-nowrap">
                  {t('原合格', 'Orig Passed')} <strong className="text-foreground">{formatQtyOrPending(trace.rawPassed)}</strong> · {t('收货', 'Recv')}{' '}
                  <strong className="text-foreground">{formatQtyOrPending(trace.rawReceived)}</strong> · {t('原在途', 'Orig Transit')}{' '}
                  <strong className="text-foreground">{formatQtyOrPending(trace.rawInTransit)}</strong>
                </span>
                {showTracePanel && trace.priorOrdersSummary.length > 0 && (
                  <span className="px-1 py-0.2 rounded bg-muted text-foreground/85 border border-border/50 whitespace-nowrap">
                    {tf('其他订单先扣 {count} 笔', '{count} prior orders deducted first', { count: trace.priorOrdersSummary.length })}
                  </span>
                )}
                {showTracePanel && trace.hasOverflow && (
                  <span className="px-1 py-0.2 rounded bg-warning/15 text-warning border border-warning/30 font-semibold whitespace-nowrap">
                    {tf('溢出 {qty}', 'Overflow {qty}', { qty: nf(trace.unabsorbedOccupiedOverflow) })}
                  </span>
                )}
              </div>
            )}
          </button>

          {isTraceExpanded && (
            <div className="px-2.5 pb-2 pt-1.5 border-t border-border/50 space-y-1.5">
              <div className="font-mono text-muted-foreground flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                <span>
                  {t('扣前原值：扣减前PMC合格', 'Pre-Deduct: PMC Passed')} <strong className="text-foreground">{formatQtyOrPending(trace.rawPassed)}</strong> · {t('PMC收货', 'PMC Recv')}{' '}
                  <strong className="text-foreground">{formatQtyOrPending(trace.rawReceived)}</strong> · {t('扣减前在途', 'Pre-Deduct Transit')}{' '}
                  <strong className="text-foreground">{formatQtyOrPending(trace.rawInTransit)}</strong>
                </span>
                {singleTrace?.fifoRank !== null && singleTrace?.fifoRank !== undefined && (
                  <span className="text-primary font-semibold">
                    {tf('FIFO顺位 #{rank}', 'FIFO Rank #{rank}', { rank: singleTrace.fifoRank })}
                  </span>
                )}
              </div>

              {showTracePanel ? (
                <>
                  <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-border/40">
                    <span className="font-semibold text-foreground">
                      {t('占用扣减与顺延溯源（SKU级 FIFO 旧单优先）', 'Occupied Pool Deduction Trace (SKU-Level FIFO, Oldest First)')}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      {t('表5A占用', 'T5A Occupied')} <strong className="text-foreground">{formatQtyOrPending(trace.skuOccupiedTotal)}</strong> · {t('本组扣占用', 'Deducted')}{' '}
                      <strong className="text-foreground">
                        {nf(trace.deductedFromInTransit)}
                      </strong>
                      {trace.deductedFromPassed > 0 && (
                        <>{tf('（合格扣 {qty}）', ' (Passed -{qty})', { qty: nf(trace.deductedFromPassed) })}</>
                      )}
                    </span>
                  </div>

                  {trace.priorOrdersSummary.length > 0 && (
                    <div className="bg-card/80 rounded px-2 py-1 border border-border/50 space-y-1">
                      <div className="text-muted-foreground">
                        {tf('同 SKU 其他订单优先扣减（{count} 笔）', 'Earlier orders on same SKU deducted first ({count})', {
                          count: trace.priorOrdersSummary.length,
                        })}
                      </div>
                      <div className="flex flex-wrap gap-1 font-mono">
                        {trace.priorOrdersSummary.map((prior, pIdx) => {
                          const rawPhases = formatPurchasePoolPriorOrderPhases(prior, (quantity) => nf(quantity));
                          const phasesText = isEn
                            ? rawPhases.replace(/合格阶段/g, 'Passed').replace(/在制阶段/g, 'In-Prod')
                            : rawPhases;
                          return (
                            <span
                              key={`${prior.purchaseOrderNo}-${prior.demandOrderNo}-${pIdx}`}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-muted text-foreground border border-border/50"
                            >
                              <span>{prior.purchaseOrderNo || prior.demandOrderNo || t('无单号', 'No Order No.')}</span>
                              {prior.orderDate && (
                                <span className="text-muted-foreground">({prior.orderDate})</span>
                              )}
                              <strong className="text-primary">
                                {phasesText}
                              </strong>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {trace.hasOverflow && (
                    <div className="px-2 py-1 rounded bg-warning/10 border border-warning/30 text-warning font-medium">
                      {t('占用库存超额溢出：未消化占用余量 ', 'Occupied stock overflow: unabsorbed remainder ')}
                      <strong className="font-mono">
                        {nf(trace.unabsorbedOccupiedOverflow)}
                      </strong>{' '}
                      {t('件（单行净值已按 0 截断，绝不为负）', 'pcs (line net qty floored at 0, never negative)')}
                    </div>
                  )}

                  {trace.hasTmsDiff && (
                    <div className="px-2 py-1 rounded bg-card/80 border border-border/60 text-muted-foreground">
                      {t('跨系统口径提示：表5A合格待分配（TMS工厂可用 ', 'Cross-system variance: T5A Passed Awaiting (TMS Factory Avail ')}
                      <strong className="font-mono text-foreground">
                        {formatQtyOrPending(trace.table5aPassedAwaiting)}
                      </strong>
                      {t('）与表5B扣减后净合格差额 ', ') vs T5B post-deduction net passed diff ')}
                      <strong className="font-mono text-foreground">
                        {(trace.tmsCrossSystemDiff ?? 0) > 0 ? '+' : ''}
                        {trace.tmsCrossSystemDiff != null ? nf(trace.tmsCrossSystemDiff) : ''}
                      </strong>{' '}
                      {t('件', 'pcs')}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-muted-foreground pt-1 border-t border-border/40">
                  {t('暂无占用顺延或跨系统口径差额，以上为扣减前原始 PMC 数量。', 'No occupied rollover or cross-system variance; showing raw pre-deduction PMC quantities.')}
                </div>
              )}
            </div>
          )}
        </div>

        {mode === 'spu' ? (
          batch.colorGroups.map((cg) => {
            const uniqueColorSkuCount =
              cg.skuCount ?? new Set(cg.entries.map((e) => e.sku.toUpperCase())).size;
            const displayColor =
              cg.colorName === '默认颜色' ? t('默认颜色', 'Default Color') : td(cg.colorName);
            return (
              <div
                key={cg.colorName}
                className="border border-border/70 rounded-lg bg-card shrink-0"
              >
                <div className="px-2.5 py-1 bg-muted/35 border-b border-border/50 rounded-t-lg flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {cg.colorImage ? (
                      <span className="w-4 h-4 rounded border border-border/60 shrink-0 overflow-hidden inline-block">
                        <SpuCardImage
                          src={cg.colorImage}
                          alt={displayColor}
                          size="thumb"
                          eager
                          className="w-full h-full object-cover"
                        />
                      </span>
                    ) : (
                      <Package size={12} className="text-primary shrink-0" />
                    )}
                    <strong className="text-[11px] font-semibold text-foreground truncate">
                      {displayColor}
                    </strong>
                    <span className="text-[10px] text-muted-foreground font-mono shrink-0">
                      {cg.entries.length > uniqueColorSkuCount
                        ? tf('({sizes}码·{lines}单)', '({sizes} sizes · {lines} POs)', {
                            sizes: uniqueColorSkuCount,
                            lines: cg.entries.length,
                          })
                        : tf('({sizes}码)', '({sizes} sizes)', { sizes: uniqueColorSkuCount })}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] font-mono shrink-0 whitespace-nowrap flex-wrap">
                    <span className="text-muted-foreground">
                      {t('下单', 'Ord')} <strong className="text-foreground">{formatQtyOrPending(cg.totalPurchaseQty)}</strong>
                    </span>
                    <span className="text-muted-foreground">
                      {t('生产中', 'In-Prod')} <strong className="text-foreground">{formatQtyOrPending(cg.totalInProductionQty)}</strong>
                    </span>
                    <span className="text-muted-foreground">
                      {t('生产待分配', 'Prod Await')}{' '}
                      <strong className="text-primary font-bold">
                        {formatQtyOrPending(cg.totalProductionAwaitingQty)}
                      </strong>
                    </span>
                    {cg.totalDeductedOccupiedQty > 0 && (
                      <span className="text-warning">
                        {tf('已扣 {qty}', 'Ded -{qty}', { qty: nf(cg.totalDeductedOccupiedQty) })}
                      </span>
                    )}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <div className="divide-y divide-border/40 min-w-[320px]">
                    <div className="px-2.5 py-0.5 bg-muted/15 grid grid-cols-[minmax(96px,1.4fr)_repeat(4,minmax(52px,1fr))] gap-1 text-[9.5px] sm:text-[10px] text-muted-foreground whitespace-nowrap">
                      <span>{t('尺码 / SKU', 'Size / SKU')}</span>
                      <span className="text-right">{t('下单', 'Ordered')}</span>
                      <span className="text-right">{t('生产中', 'In Prod')}</span>
                      <span className="text-right">{t('合格待分配', 'Passed Await')}</span>
                      <span className="text-right text-primary font-medium">{t('生产待分配', 'Prod Await')}</span>
                    </div>
                    {cg.entries.map((entry, idx) => (
                      <PurchaseHoverEntryRow
                        key={`${entry.sku}_${entry.rawItem.purchaseOrderNo || idx}_${idx}`}
                        entry={entry}
                        showPoLabel={showPoInRows}
                        showFactoryLabel={hasMultipleFactories}
                      />
                    ))}
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <div className="border border-border/70 rounded-lg bg-card shrink-0 overflow-x-auto">
            <div className="min-w-[320px]">
              <div className="px-2.5 py-1 bg-muted/35 border-b border-border/50 rounded-t-lg grid grid-cols-[minmax(96px,1.4fr)_repeat(4,minmax(52px,1fr))] gap-1 text-[9.5px] sm:text-[10px] text-muted-foreground font-semibold whitespace-nowrap">
                <span className="truncate">
                  {tf('尺码 / SKU ({color})', 'Size / SKU ({color})', {
                    color: batch.entries[0]?.colorName
                      ? td(batch.entries[0].colorName)
                      : t('当前颜色', 'Current Color'),
                  })}
                </span>
                <span className="text-right">{t('采购下单', 'Ordered')}</span>
                <span className="text-right">{t('生产中', 'In Prod')}</span>
                <span className="text-right">{t('合格待分配', 'Passed Await')}</span>
                <span className="text-right text-primary">{t('生产待分配', 'Prod Await')}</span>
              </div>
              <div className="divide-y divide-border/40">
                {batch.entries.map((entry, idx) => (
                  <PurchaseHoverEntryRow
                    key={`${entry.sku}_${entry.rawItem.purchaseOrderNo || idx}_${idx}`}
                    entry={entry}
                    showPoLabel={showPoInRows}
                    showFactoryLabel={hasMultipleFactories}
                  />
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
