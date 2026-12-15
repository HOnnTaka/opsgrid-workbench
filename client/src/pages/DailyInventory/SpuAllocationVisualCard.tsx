import React, { memo, useState, useMemo, useCallback, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import ReactECharts from '@client/src/components/ui/DashboardECharts';
import type { EChartsOption } from 'echarts';
import { toast } from 'sonner';
import { useLocale } from '@/i18n';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Sparkles,
  RotateCcw,
  Layers,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  BarChart3,
  PieChart,
  ExternalLink,
  Sliders,
  ArrowRight,
  Info,
  Tags,
} from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import { getAppZoomFactor, getZoomedBoundingClientRect, getZoomedViewportSize } from '@/lib/viewport-zoom';
import {
  type SpuAllocationGroup,
  type SkuAllocationOverrideItem,
  type DecisionCountryName,
  normalizeProductPositionTier,
} from '@shared/daily-inventory-v2';
import {
  calculateSpuColorMetrics,
  type ColorRatioDivergenceThresholdRule,
} from '@shared/daily-inventory-semantics';
import { PositionBadge } from './SkuCountryComparisonDrawer';
import { AllocationReferenceActions } from './AllocationReferenceActions';
import { AllocationRatioDeviationCell } from './AllocationDifferenceCells';
import {
  buildNormalizedSizeCategories, createMaintainedSizeCurveMatcher, formatSizeFittingPercent,
  getAllocationBalanceLabel, getAllocationBalanceStatus, normalizeAllocationSize, normalizeMaintainedSizeWeights as normalizeSizeWeights,
  parseColorRatioInput, resolveColorRatioCellInitialText, resolveDisplayedColorRatio, resolveSizeBenchmarkWeights,
} from './allocation-maintenance';
import { formatCurvePercent } from '@shared/size-curve-ratio-scale';
import { ImageHoverPreviewCard, useImageHoverPreview } from './ImagePreviewModal';
import {
  applyColorLevelRatio,
  inferCategoryFromSpuOrSizes,
  type AllocationDraftValue,
} from './allocation-config-service';
import { useDashboardPalette, useDashboardChartTheme, CHART_FONT_SANS } from '@/hooks/use-dashboard-chart-theme';
import { SpuCardImage } from './SpuCardImage';
import {
  COLOR_STATUSES,
  COLOR_STATUS_CONFIGS,
  POSITION_TIERS,
  POSITION_TIER_CONFIGS,
  type ColorStatus,
  type PositionTier,
} from './style-position-service';
import {
  EDITABLE_POSITION_TIERS,
  getColorStatusDesc,
  getPositionTierDesc,
  resolveColorStatusBadgeStyle,
} from './allocation-workbook-helpers';
import './allocation-workbook-grid.css';

interface SpuAllocationVisualCardProps {
  getNewProductRatio?: (color: string) => number | null;
  getConfirmedRatio?: (color: string) => number | null;
  spuTierOverride?: PositionTier | null;
  isSpuPositionDraft?: boolean;
  getColorStatusState?: (color: string) => { status: string; isDraft: boolean };
  onEditSpuTier?: (payload: {
    country: DecisionCountryName;
    spu: string;
    tier: PositionTier;
    original: PositionTier;
  }) => void;
  onRevertSpuTier?: (payload: { country: DecisionCountryName; spu: string }) => void;
  onEditColorStatus?: (payload: {
    country: DecisionCountryName;
    spu: string;
    color: string;
    status: ColorStatus;
    original: ColorStatus;
  }) => void;
  onRevertColorStatus?: (payload: {
    country: DecisionCountryName;
    spu: string;
    color: string;
  }) => void;
  findSizeCurveTemplate?: ReturnType<typeof createMaintainedSizeCurveMatcher>;
  group: SpuAllocationGroup;
  retainedSkuCodes?: ReadonlySet<string>;
  selectedCountry: DecisionCountryName;
  isExpanded: boolean;
  onToggleExpand: () => void;
  /** 颜色确认比例内联编辑回调；readOnly 视图不渲染编辑入口，可不传 */
  onRatioChange?: (
    sku: string,
    inputStr: string,
    currentRemark?: string,
  ) => void;
  onBatchRatioChange?: (updates: Record<string, AllocationDraftValue>, nextFocus?: EventTarget | null) => void;
  onAutoBalanceSpu?: (group: SpuAllocationGroup) => void;
  onClearSpuOverrides?: (group: SpuAllocationGroup) => void;
  onRevertSpuDrafts?: (group: SpuAllocationGroup) => void;
  onOpenSkuDetail: (
    skuItem: SkuAllocationOverrideItem,
    group: SpuAllocationGroup,
  ) => void;
  onOpenSpuHierarchy?: (
    skuItem: SkuAllocationOverrideItem,
    group: SpuAllocationGroup,
  ) => void;
  onOpenColorSplitDialog?: (group: SpuAllocationGroup) => void;
  onImageClick?: (src: string, title: string) => void;
  className?: string;
  /**
   * 只读视图：隐藏全部 SKU 返单分摊写入口（一键配平、颜色分配×尺码、全款恢复动销、
   * 撤销草稿与颜色确认比例内联编辑）。默认 false，保持既有调用方的可编辑行为。
   */
  readOnly?: boolean;
  divergenceThreshold?: number;
  divergenceRule?: Partial<ColorRatioDivergenceThresholdRule> | null;
  onApplyReference?: (period: '7d' | '30d' | '90d') => void;
  onOpenPosition?: (color?: string) => void;
}

interface InteractiveColorRatioBarProps {
  colors: string[];
  colorSummaries: Array<{
    colorName: string;
    colorRatioSum: number;
    isObsoleteColor?: boolean;
  }>;
  palette: string[];
  selectedColor: string | null;
  onSelectColor: (color: string) => void;
  onCommitColorRatio?: (
    color: string,
    nextRatio: number,
    adjacentTarget?: { colorName: string; targetRatio: number },
  ) => void;
  readOnly?: boolean;
}

const InteractiveColorRatioBar: React.FC<InteractiveColorRatioBarProps> = ({
  colors,
  colorSummaries,
  palette,
  selectedColor,
  onSelectColor,
  onCommitColorRatio,
  readOnly,
}) => {
  const { t, tf } = useLocale();
  const containerRef = useRef<HTMLDivElement>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [tempRatios, setTempRatios] = useState<number[] | null>(null);

  const activeSummaries = useMemo(() => {
    const all = colors.map((c, idx) => {
      const found = colorSummaries.find((s) => s.colorName === c);
      return {
        colorName: c,
        ratio: found ? found.colorRatioSum : 0,
        isObsolete: found?.isObsoleteColor,
        paletteIndex: idx,
      };
    });
    const nonObsolete = all.filter((item) => !item.isObsolete);
    return nonObsolete.length > 0 ? nonObsolete : all;
  }, [colors, colorSummaries]);

  const committedRatios = useMemo(
    () => activeSummaries.map((s) => s.ratio),
    [activeSummaries],
  );

  // 当父级汇总比例更新到位后，平滑释放乐观态 tempRatios，避免松手瞬间跳回旧值再重绘
  useEffect(() => {
    if (draggingIndex === null && tempRatios !== null) {
      setTempRatios(null);
    }
  }, [committedRatios, draggingIndex]);

  const ratiosToDisplay = tempRatios || committedRatios;

  const dragStateRef = useRef<{
    draggingIndex: number | null;
    dragStartX: number;
    dragInitialRatios: number[];
    latestRatios: number[] | null;
    activeSummaries: typeof activeSummaries;
    onCommitColorRatio?: InteractiveColorRatioBarProps['onCommitColorRatio'];
  }>({
    draggingIndex: null,
    dragStartX: 0,
    dragInitialRatios: [],
    latestRatios: null,
    activeSummaries,
    onCommitColorRatio,
  });

  dragStateRef.current.activeSummaries = activeSummaries;
  dragStateRef.current.onCommitColorRatio = onCommitColorRatio;

  const handleMouseDown = (e: React.MouseEvent, index: number) => {
    if (readOnly || !onCommitColorRatio) return;
    e.preventDefault();
    e.stopPropagation();
    const initial = [...ratiosToDisplay];
    dragStateRef.current.draggingIndex = index;
    dragStateRef.current.dragStartX = e.clientX;
    dragStateRef.current.dragInitialRatios = initial;
    dragStateRef.current.latestRatios = initial;
    setDraggingIndex(index);
    setTempRatios(initial);
  };

  const isDragging = draggingIndex !== null;

  useEffect(() => {
    if (!isDragging) return;
    const handleMouseMove = (e: MouseEvent) => {
      const { draggingIndex: idx, dragStartX: startX, dragInitialRatios: initRatios } =
        dragStateRef.current;
      if (!containerRef.current || idx === null) return;
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width <= 0) return;
      const deltaX = e.clientX - startX;
      const deltaRatio = deltaX / rect.width;
      const leftIdx = idx;
      const rightIdx = idx + 1;
      const combined = (initRatios[leftIdx] || 0) + (initRatios[rightIdx] || 0);
      if (combined <= 0.0001) return;
      const minStep = Math.min(0.01, combined / 2);
      const newLeft = Math.max(
        minStep,
        Math.min(combined - minStep, (initRatios[leftIdx] || 0) + deltaRatio),
      );
      const newRight = Math.max(minStep, combined - newLeft);
      const next = [...initRatios];
      next[leftIdx] = newLeft;
      next[rightIdx] = newRight;
      dragStateRef.current.latestRatios = next;
      setTempRatios(next);
    };

    const handleMouseUp = () => {
      const {
        draggingIndex: idx,
        dragInitialRatios: initRatios,
        latestRatios,
        activeSummaries: summaries,
        onCommitColorRatio: commitFn,
      } = dragStateRef.current;
      dragStateRef.current.draggingIndex = null;
      setDraggingIndex(null);

      if (latestRatios && idx !== null && commitFn) {
        const leftColor = summaries[idx]?.colorName;
        const rightColor = summaries[idx + 1]?.colorName;
        const nextLeftRatio = latestRatios[idx];
        const nextRightRatio = latestRatios[idx + 1];
        const moved =
          nextLeftRatio !== undefined &&
          Math.abs(nextLeftRatio - (initRatios[idx] || 0)) >= 0.0005;
        if (moved && leftColor && nextLeftRatio !== undefined) {
          commitFn(
            leftColor,
            nextLeftRatio,
            rightColor && nextRightRatio !== undefined
              ? { colorName: rightColor, targetRatio: nextRightRatio }
              : undefined,
          );
          return;
        }
      }
      setTempRatios(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  return (
    <div className="w-full flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-foreground">
        <span className="flex items-center gap-1.5 min-w-0">
          <span className="w-2.5 h-2.5 rounded-sm bg-primary shrink-0" />
          <span className="truncate">
            {t('横条颜色占比分布', 'Color Ratio Distribution')}{' '}
            {!readOnly && <span className="hidden sm:inline font-normal text-muted-foreground">{t('(可拖动分割线微调比例)', '(Drag dividers to adjust ratios)')}</span>}
          </span>
        </span>
        <span className="text-[11px] text-muted-foreground font-mono whitespace-nowrap shrink-0">
          {tf('共 {count} 颜色', '{count} colors', { count: colors.length })}
        </span>
      </div>
      <div
        ref={containerRef}
        className="w-full h-7 rounded-md border border-border bg-muted/30 flex overflow-hidden relative select-none shadow-2xs"
      >
        {activeSummaries.map((item, idx) => {
          const ratio = ratiosToDisplay[idx] || 0;
          const pct = (ratio * 100).toFixed(1);
          const colorHex = palette[item.paletteIndex % palette.length];
          const isSelected = selectedColor === item.colorName;
          return (
            <React.Fragment key={item.colorName}>
              <div
                onClick={() => onSelectColor(item.colorName)}
                style={{
                  flex: `${Math.max(0, ratio * 100)} 1 0%`,
                  backgroundColor: colorHex,
                }}
                className={`h-full min-w-0 flex items-center justify-center text-white text-[10.5px] font-medium font-mono cursor-pointer transition-opacity relative overflow-hidden ${
                  isSelected ? 'ring-2 ring-white/90 ring-inset font-bold' : 'hover:opacity-90'
                }`}
                title={tf('{color}: {pct}% (点击高亮)', '{color}: {pct}% (Click to highlight)', { color: item.colorName, pct })}
              >
                <span className="truncate drop-shadow-[0_1px_1px_rgba(0_0_0_0.7)]">
                  {item.colorName} {pct}%
                </span>
              </div>
              {idx < activeSummaries.length - 1 && !readOnly && (
                <div
                  onMouseDown={(e) => handleMouseDown(e, idx)}
                  className="w-2.5 -ml-1.5 -mr-1.5 h-full z-20 cursor-col-resize flex items-center justify-center group"
                  title={t('左右拖动调整两色分配比例', 'Drag horizontally to adjust adjacent color ratios')}
                >
                  <div className="w-1 h-5 rounded-full bg-white/95 shadow-md border border-black/30 group-hover:scale-125 transition-transform" />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
      {draggingIndex !== null && (
        <div role="status" className="flex flex-wrap gap-x-3 gap-y-1 text-xs font-mono text-primary bg-background border border-primary/30 rounded px-2 py-1">
          <span>{activeSummaries[draggingIndex]?.colorName}：{((ratiosToDisplay[draggingIndex] || 0) * 100).toFixed(2)}%</span>
          <span>{activeSummaries[draggingIndex + 1]?.colorName}：{((ratiosToDisplay[draggingIndex + 1] || 0) * 100).toFixed(2)}%</span>
        </div>
      )}
    </div>
  );
};

export const SpuAllocationVisualCard: React.FC<SpuAllocationVisualCardProps> =
  memo(
    ({
      group,
      retainedSkuCodes,
      selectedCountry,
      isExpanded,
      onToggleExpand,
      onRatioChange,
      onBatchRatioChange,
      onAutoBalanceSpu,
      onClearSpuOverrides,
      onRevertSpuDrafts,
      onOpenSkuDetail,
      onOpenSpuHierarchy,
      onOpenColorSplitDialog,
      onImageClick,
      className = '',
      readOnly = false,
      divergenceThreshold = 20,
      divergenceRule,
      getNewProductRatio,
      getConfirmedRatio,
      spuTierOverride,
      isSpuPositionDraft = false,
      getColorStatusState,
      onEditSpuTier,
      onRevertSpuTier,
      onEditColorStatus,
      onRevertColorStatus,
      onApplyReference,
      onOpenPosition,
      findSizeCurveTemplate: findMatchingSizeCurveTemplate = createMaintainedSizeCurveMatcher([]),
    }) => {
      const { locale, t, tf, td, tc, nf } = useLocale();
      const palette = useDashboardPalette();
      const {
        hoveredImage,
        handleImageMouseEnter,
        handleImageMouseMove,
        handleImageMouseLeave,
      } = useImageHoverPreview();
      const [selectedColorValue, setSelectedColor] = useState<string | null>(null);
      const [showSizeFittingChart, setShowSizeFittingChart] = useState(false);
      const [editingColorRatio, setEditingColorRatio] = useState<{ color: string; initialValue: string } | null>(null);
      const posPopupRef = useRef<HTMLDivElement>(null);
      const [posPopup, setPosPopup] = useState<
        | {
            kind: 'tier';
            currentTier: string;
            isDraft: boolean;
            x: number;
            y: number;
            width: number;
          }
        | {
            kind: 'colorStatus';
            color: string;
            currentStatus: string;
            isDraft: boolean;
            x: number;
            y: number;
            width: number;
          }
        | null
      >(null);

      useLayoutEffect(() => {
        if (!posPopup) return;
        const el = posPopupRef.current;
        if (!el) return;
        const inset = 6;
        const { width: vw, height: vh } = getZoomedViewportSize();
        el.style.minWidth = `${Math.min(200, Math.max(144, posPopup.width))}px`;
        el.style.left = `${Math.max(inset, Math.min(posPopup.x, vw - el.offsetWidth - inset))}px`;
        el.style.top = `${Math.max(inset, Math.min(posPopup.y, vh - el.offsetHeight - inset))}px`;
      }, [posPopup]);

      useEffect(() => {
        if (!posPopup) return;
        const onDown = (event: PointerEvent) => {
          if (!(event.target instanceof Node) || !posPopupRef.current?.contains(event.target)) {
            setPosPopup(null);
          }
        };
        const onEsc = (event: KeyboardEvent) => {
          if (event.key === 'Escape') setPosPopup(null);
        };
        const onResize = () => setPosPopup(null);
        window.addEventListener('pointerdown', onDown);
        window.addEventListener('keydown', onEsc);
        window.addEventListener('resize', onResize);
        window.addEventListener('scroll', onResize, true);
        return () => {
          window.removeEventListener('pointerdown', onDown);
          window.removeEventListener('keydown', onEsc);
          window.removeEventListener('resize', onResize);
          window.removeEventListener('scroll', onResize, true);
        };
      }, [posPopup]);

      useEffect(() => {
        setPosPopup(null);
      }, [group.spu, selectedCountry]);

      const colorBarPalette = useMemo(() => [
        palette.colors.sales,
        palette.colors.available,
        palette.colors.transit,
        palette.colors.production,
        palette.colors.risk,
        ...palette.statusColors,
        ...palette.ageColors,
      ], [palette]);


      // 0. 智能推导该款品类与性别
      const inferredCategory = useMemo(() => {
        return inferCategoryFromSpuOrSizes(
          group.category,
          group.skus.map((s) => s.size),
          group.spu,
        );
      }, [group.category, group.skus, group.spu]);

      const officialBenchmarkCurve = useMemo(() => {
        const activeSizes = group.skus.filter((sku) => !sku.isObsolete && normalizeProductPositionTier(sku.skuPosition || sku.productPosition) !== '淘汰').map((sku) => sku.size || '均码');
        const template = findMatchingSizeCurveTemplate(selectedCountry, inferredCategory, null, activeSizes);
        if (!template) return undefined;
        // 权重按唯一鞋码作为键，拟合图分类同样按唯一鞋码归并，避免“36码 / 黑白色36”查不到值。
        const normalized = resolveSizeBenchmarkWeights(activeSizes, template);
        return {
          name: template.sizeSegment,
          status: normalized.status,
          reason: normalized.reason,
          ratios: normalized.status === 'SUCCESS' ? normalized.weights : {},
        };
      }, [selectedCountry, inferredCategory, group.skus, findMatchingSizeCurveTemplate]);

      // 提取款内去重定位徽章（如存在当前国草稿/覆盖定位，优先同步展示）
      const distinctPositions = useMemo(() => {
        if (spuTierOverride && spuTierOverride !== '未找到') {
          return [spuTierOverride];
        }
        const tiers = new Set<string>();
        group.skus.forEach((s) => {
          const rawPos =
            s.spuPosition && s.spuPosition !== '未找到' && s.spuPosition !== '-'
              ? s.spuPosition
              : group.spuPosition;
          const spuPos =
            rawPos && rawPos !== '未找到' && rawPos !== '-'
              ? normalizeProductPositionTier(rawPos)
              : null;
          if (spuPos && spuPos !== '未找到') tiers.add(spuPos);
        });
        if (
          tiers.size === 0 &&
          group.spuPosition &&
          group.spuPosition !== '未找到' &&
          group.spuPosition !== '-'
        ) {
          const norm = normalizeProductPositionTier(group.spuPosition);
          if (norm !== '未找到') tiers.add(norm);
        }
        return Array.from(tiers).sort();
      }, [group.skus, group.spuPosition, spuTierOverride]);

      // 1. 按颜色聚合数据（拟合图的尺码分类按唯一鞋码现算，避免原始标签差异拆列）
      const { colors, colorSummaries } = useMemo(() => {
          const colorSet = new Set<string>();
          const visibleColors = new Set<string>();

          group.skus.forEach((sku) => {
            const c = sku.color || '默认色';
            colorSet.add(c);
            if (!retainedSkuCodes || retainedSkuCodes.has(sku.sku)) {
              visibleColors.add(c);
            }
          });

          const sortedColors = Array.from(colorSet);

          const colorGroups = sortedColors.map((colorName) => ({
            colorName,
            maintainedConfirmedRatio: getConfirmedRatio?.(colorName) ?? null,
            skus: group.skus.filter((s) => (s.color || '默认色') === colorName),
          }));
          const sharedColorMetrics = calculateSpuColorMetrics(
            colorGroups,
            group.totalWeightedDailySales || 0,
            divergenceThreshold,
            divergenceRule,
          );

          const colorSums = sortedColors.map((colorName, idx) => {
            const metric = sharedColorMetrics[idx];
            const colorSkus = colorGroups[idx].skus;
            const sales7d = colorSkus.reduce(
              (acc, s) => acc + (s.sales7d || 0),
              0,
            );
            const sales30d = colorSkus.reduce(
              (acc, s) => acc + (s.sales30d || 0),
              0,
            );
            const sales90d = colorSkus.reduce(
              (acc, s) => acc + (s.sales90d || 0),
              0,
            );
            const sampleImage = colorSkus.find((sku) => sku.colorImage)?.colorImage;
            const firstColorSpuPos =
              colorSkus.find(
                (s) => !s.isObsolete && s.spuPosition && s.spuPosition !== '未找到' && s.spuPosition !== '-',
              )?.spuPosition ||
              colorSkus.find(
                (s) => s.spuPosition && s.spuPosition !== '未找到' && s.spuPosition !== '-',
              )?.spuPosition;
            const colorSpuPosition = firstColorSpuPos
              ? normalizeProductPositionTier(firstColorSpuPos)
              : group.spuPosition && group.spuPosition !== '未找到' && group.spuPosition !== '-'
                ? normalizeProductPositionTier(group.spuPosition)
                : '未找到';

            let colorPosition = '未找到';
            const firstNonObsolete = colorSkus.find(
              (s) => !s.isObsolete && s.productPosition && normalizeProductPositionTier(s.productPosition) !== '淘汰',
            );
            if (firstNonObsolete?.productPosition) {
              colorPosition = normalizeProductPositionTier(firstNonObsolete.productPosition);
            } else if (colorSkus[0]?.productPosition) {
              colorPosition = normalizeProductPositionTier(colorSkus[0].productPosition);
            }

            const skuPosition =
              colorSkus.find((s) => !s.isObsolete && s.skuPosition && s.skuPosition !== '未标注')?.skuPosition ||
              colorSkus.find((s) => s.skuPosition && s.skuPosition !== '未标注')?.skuPosition ||
              colorSkus[0]?.skuPosition;

            return {
              colorName,
              colorSales: metric.colorSales,
              sales7d,
              sales30d,
              sales90d,
              colorRatioSum: metric.confirmedRatio,
              suggestedRatio: metric.suggestedRatio,
              divergence: metric.divergence,
              lastPeriodRatio: metric.lastPeriodRatio,
              lastPeriodDivergence: metric.lastPeriodDivergence,
              lastPeriodDivergence7d: metric.lastPeriodDivergence7d ?? 0,
              lastPeriodDivergence30d: metric.lastPeriodDivergence30d ?? 0,
              isOverThreshold30d: metric.isOverDivergenceThreshold30d,
              threshold30dPercent: metric.threshold30dPercent,
              colorRatio7d: metric.colorRatio7d,
              colorRatio30d: metric.colorRatio30d,
              colorRatio90d: metric.colorRatio90d,
              hasReferenceData: metric.hasReferenceData,
              hasReference7d: metric.hasReference7d,
              hasReference30d: metric.hasReference30d,
              hasReference90d: metric.hasReference90d,
              isObsoleteColor: metric.isObsolete,
              hasDraft: metric.hasDraft,
              spuPosition: colorSpuPosition,
              productPosition: colorPosition,
              skuPosition,
              image: sampleImage,
              availableStock: metric.colorAvailableStock,
              inTransitStock: metric.colorInTransitStock,
              newProductRatio: getNewProductRatio?.(colorName) ?? null,
              maintainedRatio: getConfirmedRatio?.(colorName),
            };
          });

          return {
            colors: sortedColors.filter((color) => visibleColors.has(color)),
            colorSummaries: colorSums.filter(({ colorName }) => visibleColors.has(colorName)),
          };
        }, [group.skus, group.image, group.totalWeightedDailySales, divergenceThreshold, getNewProductRatio, getConfirmedRatio, retainedSkuCodes]);
      const selectedColor = selectedColorValue && colors.includes(selectedColorValue) ? selectedColorValue : null;
      const activeColorName = selectedColor || colors[0] || '';
      const activeColorSummary = useMemo(() => {
        return colorSummaries.find((c) => c.colorName === activeColorName);
      }, [colorSummaries, activeColorName]);

      const activeColorSkus = useMemo(() => {
        if (!activeColorName) return [];
        return group.skus.filter(
          (s) => (s.color || '默认色') === activeColorName,
        );
      }, [group.skus, activeColorName]);

      const activeColorSizes = useMemo(() => {
        return activeColorSkus.filter((sku) => !sku.isObsolete).map((sku) => sku.size || '均码');
      }, [activeColorSkus]);

      const matchingCurveTemplate = useMemo(() => {
        return activeColorSizes.length ? findMatchingSizeCurveTemplate(
          selectedCountry,
          group.category,
          null,
          activeColorSizes,
        ) : null;
      }, [selectedCountry, group.category, activeColorSizes, findMatchingSizeCurveTemplate]);

      const derivedSizeAllocations = useMemo(() => {
        const colorRatio = activeColorSummary?.colorRatioSum ?? 0;
        const eliminatedSkus = new Set(
          activeColorSkus
            .filter(
              (s) =>
                s.isObsolete ||
                (s.productPosition &&
                  (s.productPosition.includes('淘汰') ||
                    s.productPosition.includes('不返单'))),
            )
            .map((s) => s.sku),
        );

        const normResult = matchingCurveTemplate
          ? normalizeSizeWeights(activeColorSizes, matchingCurveTemplate)
          : null;

        return activeColorSkus.filter(({ sku }) => !retainedSkuCodes || retainedSkuCodes.has(sku)).map((skuItem) => {
          const size = skuItem.size || '均码';
          const isEliminated = eliminatedSkus.has(skuItem.sku);
          const rawWeight = matchingCurveTemplate?.weights[normalizeAllocationSize(size)] ?? null;
          const normalizedWeight = isEliminated
            ? 0
            : normResult
              ? (normResult.weights[size] ?? 0)
              : 0;
          const derivedRatio = isEliminated ? 0 : colorRatio * normalizedWeight;
          return {
            sku: skuItem.sku,
            size,
            isEliminated,
            rawWeight,
            normalizedWeight,
            derivedRatio,
            actualSkuRatio: skuItem.finalRatio,
            dailySales: skuItem.weightedDailySales,
            position: skuItem.productPosition,
          };
        });
      }, [
        matchingCurveTemplate,
        activeColorSkus,
        activeColorSizes,
        activeColorSummary,
        retainedSkuCodes,
      ]);

      // 拟合图分类：全款与单色视图都按唯一鞋码归并，36 / 36码 / 黑白色36 不再拆成多列
      const sizeFittingSeries = useMemo(() => {
        const visibleSkus = group.skus.filter((sku) =>
          (!retainedSkuCodes || retainedSkuCodes.has(sku.sku)) &&
          (!selectedColor || (sku.color || '默认色') === selectedColor),
        );
        const totalSales = visibleSkus.reduce((sum, sku) => sum + (sku.weightedDailySales || 0), 0);
        const sizeAccumulator = new Map<string, { allocated: number; sales: number }>();
        visibleSkus.forEach((sku) => {
          const sizeKey = normalizeAllocationSize(sku.size || '均码');
          const entry = sizeAccumulator.get(sizeKey) || { allocated: 0, sales: 0 };
          entry.allocated += sku.finalRatio || 0;
          entry.sales += sku.weightedDailySales || 0;
          sizeAccumulator.set(sizeKey, entry);
        });
        return buildNormalizedSizeCategories(visibleSkus.map((sku) => sku.size || '均码')).map((category) => {
          const entry = sizeAccumulator.get(category.sizeKey);
          const benchmarkRatio = officialBenchmarkCurve?.ratios[category.sizeKey];
          return {
            ...category,
            allocatedPercent: Number(((entry?.allocated || 0) * 100).toFixed(2)),
            actualSalesPercent: totalSales > 0
              ? Number((((entry?.sales || 0) / totalSales) * 100).toFixed(2))
              : 0,
            benchmarkPercent: benchmarkRatio === undefined ? null : Number((benchmarkRatio * 100).toFixed(2)),
          };
        });
      }, [group.skus, retainedSkuCodes, selectedColor, officialBenchmarkCurve]);

      // 表格“命中尺码模板比例”按颜色各自匹配；此前四行都复用首色模板，白色保留色被误显示为“标准均分”
      const colorCurveTemplates = useMemo(() => {
        const templates = new Map<string, ReturnType<typeof findMatchingSizeCurveTemplate>>();
        colors.forEach((colorName) => {
          const colorSizes = group.skus
            .filter((sku) => (sku.color || '默认色') === colorName && (!retainedSkuCodes || retainedSkuCodes.has(sku.sku)))
            .map((sku) => sku.size || '均码');
          templates.set(
            colorName,
            colorSizes.length ? findMatchingSizeCurveTemplate(selectedCountry, inferredCategory, null, colorSizes) : null,
          );
        });
        return templates;
      }, [colors, group.skus, retainedSkuCodes, selectedCountry, inferredCategory, findMatchingSizeCurveTemplate]);

      const SANS_FONT_FAMILY = CHART_FONT_SANS;

      const balanceStatus = getAllocationBalanceStatus(group);
      const needsBalance = balanceStatus === 'unbalanced';
      const balanceDifference = (group.totalFinalRatio - 1) * 100;
      const autoBalanceHint = needsBalance
        ? t('按当前比例自动等比配平至 100.00%', 'Auto-balance proportionally to 100.00%')
        : balanceStatus === 'balanced'
          ? t('款内比例已配平', 'Style ratios balanced')
          : t('当前款无需配平', 'No balancing needed');

      // 2. 颜色占比 Donut ECharts 配置
      const colorDonutOption: EChartsOption = useMemo(() => {
        const colorPalette = [
          palette.colors.sales,
          palette.colors.available,
          palette.colors.transit,
          palette.colors.production,
          palette.colors.risk,
          ...palette.statusColors,
          ...palette.ageColors,
        ];
        const pieData = colorSummaries
          .filter((c) => c.colorRatioSum > 0.0001)
          .map((c) => ({
            name: c.colorName,
            value: Number((c.colorRatioSum * 100).toFixed(2)),
          }));

        const centerPercentText = selectedColor
          ? `${String(Number(((colorSummaries.find((c) => c.colorName === selectedColor)?.colorRatioSum || 0) * 100).toFixed(4)))}%`
          : `${String(Number((group.totalFinalRatio * 100).toFixed(4)))}%`;
        const centerSubText = selectedColor
          ? t('透视中', 'Focused')
          : needsBalance
            ? tf('偏差 {diff}%', 'Diff {diff}%', { diff: balanceDifference.toFixed(2) })
            : getAllocationBalanceLabel(balanceStatus, locale);

        return {
          backgroundColor: 'transparent',
          textStyle: {
            fontFamily: SANS_FONT_FAMILY,
          },
          title: {
            text: centerPercentText,
            subtext: centerSubText,
            left: '30%',
            top: 'middle',
            textAlign: 'center',
            textVerticalAlign: 'middle',
            itemGap: 4,
            textStyle: {
              fontSize: 16,
              fontWeight: 'bold',
              color: palette.textColor,
              fontFamily: SANS_FONT_FAMILY,
            },
            subtextStyle: {
              fontSize: 11,
              color:
                balanceStatus === 'balanced'
                  ? palette.matrixColors.safe
                  : balanceStatus === 'unbalanced'
                    ? palette.matrixColors.warning
                    : palette.textMuted,
              fontFamily: SANS_FONT_FAMILY,
            },
          },
          tooltip: {
            trigger: 'item',
            backgroundColor: palette.surfaceColor,
            borderColor: palette.borderColor,
            textStyle: { color: palette.textColor, fontSize: 12, fontFamily: SANS_FONT_FAMILY },
            formatter: (params: any) => {
              return `
            <div style="padding: 4px 6px; font-size: 12px; line-height: 1.4; font-family: ${SANS_FONT_FAMILY};">
              <strong style="font-size: 13px;">${params.name}</strong><br/>
              <span>${t('分摊比例', 'Ratio')}: <strong>${params.value}%</strong></span>
            </div>
          `;
            },
          },
          legend: {
            orient: 'vertical',
            right: '2%',
            top: 'center',
            itemWidth: 10,
            itemHeight: 10,
            textStyle: {
              color: palette.textColor,
              fontSize: 11,
              fontFamily: SANS_FONT_FAMILY,
            },
            formatter: (name: string) => {
              const item = colorSummaries.find((c) => c.colorName === name);
              const pct = item ? String(Number((item.colorRatioSum * 100).toFixed(4))) : '0';
              return `${name} (${pct}%)`;
            },
          },
          series: [
            {
              name: t('颜色占比', 'Color Share'),
              type: 'pie',
              radius: ['52%', '76%'],
              center: ['30%', '50%'],
              avoidLabelOverlap: false,
              itemStyle: {
                borderRadius: 4,
                borderColor: palette.surfaceColor,
                borderWidth: 2,
              },
              label: {
                show: false,
              },
              emphasis: {
                label: {
                  show: false,
                },
              },
              data:
                pieData.length > 0 ? pieData : [{ name: t('未分摊', 'Unallocated'), value: 100, itemStyle: { color: palette.textMuted } }],
              color: colorPalette,
            },
          ],
        };
      }, [colorSummaries, palette, selectedColor, group.totalFinalRatio, balanceStatus, needsBalance, balanceDifference, locale, t, tf]);

      // 3. 尺码拟合对比 Double-Bar & Line ECharts 配置 (支持全款与单颜色联动透视)
      const sizeFittingOption: EChartsOption = useMemo(() => {
        const xData = sizeFittingSeries.map((s) =>
          s.label === '均码' ? t('均码', 'One Size') : td(s.label),
        );
        const allocatedData = sizeFittingSeries.map((s) => s.allocatedPercent);
        const actualSalesData = sizeFittingSeries.map(
          (s) => s.actualSalesPercent,
        );
        const benchmarkData = sizeFittingSeries.map((s) => s.benchmarkPercent);
        const seriesNameAllocated = t('生效分摊比例', 'Active Ratio');
        const seriesNameSales = t('30d实际日销走势', '30D Sales Share');
        const seriesNameBenchmark = t('命中尺码模板', 'Matched Curve');

        return {
          backgroundColor: 'transparent',
          textStyle: {
            fontFamily: SANS_FONT_FAMILY,
          },
          tooltip: {
            trigger: 'axis',
            axisPointer: { type: 'shadow' },
            backgroundColor: palette.surfaceColor,
            borderColor: palette.borderColor,
            textStyle: { color: palette.textColor, fontSize: 12, fontFamily: SANS_FONT_FAMILY },
            formatter: (params: any) => {
              const titlePrefix = selectedColor
                ? tf('【{color}】', '[{color}]', { color: selectedColor })
                : t('【全款汇总】', '[All Colors]');
              let html = `<div style="padding: 6px 8px; font-size: 12px; line-height: 1.5; font-family: ${SANS_FONT_FAMILY};"><strong style="font-size: 13px;">${titlePrefix} ${params[0].axisValue} ${t('尺码拟合透视', 'Size Fit View')}</strong><br/>`;
              params.forEach((p: any) => {
                html += `
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-top: 3px;">
                <span style="display: flex; align-items: center; gap: 5px;">
                  <span style="display:inline-block;width:8px;height:8px;border-radius:3px;background:${p.color};"></span>
                  ${p.seriesName}:
                </span>
                <strong>${formatSizeFittingPercent(p.value)}</strong>
              </div>
            `;
              });
              html += '</div>';
              return html;
            },
          },
          legend: {
            top: '2%',
            right: '2%',
            itemWidth: 12,
            itemHeight: 8,
            textStyle: {
              color: palette.textColor,
              fontSize: 11,
              fontFamily: SANS_FONT_FAMILY,
            },
            data: [seriesNameAllocated, seriesNameSales, seriesNameBenchmark],
          },
          grid: {
            top: '18%',
            left: '3%',
            right: '3%',
            bottom: '8%',
            containLabel: true,
          },
          xAxis: {
            type: 'category',
            data: xData,
            axisLine: {
              lineStyle: { color: palette.borderColor },
            },
            axisLabel: {
              color: palette.textColor,
              fontSize: 11,
              fontFamily: SANS_FONT_FAMILY,
            },
          },
          yAxis: {
            type: 'value',
            name: t('占比 (%)', 'Share (%)'),
            nameTextStyle: {
              color: palette.textMuted,
              fontSize: 10,
              fontFamily: SANS_FONT_FAMILY,
            },
            splitLine: {
              lineStyle: {
                color: palette.splitLineColor,
                type: 'dashed',
              },
            },
            axisLabel: {
              color: palette.textMuted,
              fontSize: 10,
              fontFamily: SANS_FONT_FAMILY,
              formatter: '{value}%',
            },
          },
          series: [
            {
              name: seriesNameAllocated,
              type: 'bar',
              barMaxWidth: 26,
              itemStyle: {
                borderRadius: [4, 4, 0, 0],
                color: palette.colors.sales,
              },
              data: allocatedData,
            },
            {
              name: seriesNameSales,
              type: 'line',
              smooth: true,
              symbol: 'circle',
              symbolSize: 6,
              lineStyle: {
                width: 2.5,
                color: palette.colors.available,
              },
              itemStyle: { color: palette.colors.available },
              data: actualSalesData,
            },
            {
              name: seriesNameBenchmark,
              type: 'line',
              smooth: true,
              symbol: 'diamond',
              symbolSize: 6,
              lineStyle: {
                width: 2,
                type: 'dashed',
                color: palette.colors.transit,
              },
              itemStyle: { color: palette.colors.transit },
              data: benchmarkData,
            },
          ],
        };
      }, [selectedColor, sizeFittingSeries, palette, locale, t, tf, td]);

      const themedColorDonutChart = useDashboardChartTheme(colorDonutOption);
      const themedSizeFittingChart = useDashboardChartTheme(sizeFittingOption);


      // 图表 1 (Donut 环形图): 扇区点击联动选中/取消选中颜色
      const onColorDonutEvents = useMemo(
        () => ({
          click: (params: any) => {
            if (params && params.name) {
              setSelectedColor((prev) =>
                prev === params.name ? null : params.name,
              );
            }
          },
        }),
        [],
      );

      // 图表 2 (拟合 Double-Bar & Line): 柱/轴点击联动高亮尺码并唤起对应 SKU 决策详情
      const onSizeFittingEvents = useMemo(
        () => ({
          click: (params: any) => {
            const sizeName = params?.name || params?.axisValue;
            if (!sizeName) return;
            const dataIndex = typeof params?.dataIndex === 'number' ? params.dataIndex : -1;
            const sizeKey =
              (dataIndex >= 0 && sizeFittingSeries[dataIndex]?.sizeKey) ||
              normalizeAllocationSize(String(sizeName));
            const candidates = group.skus.filter((sku) =>
              (!retainedSkuCodes || retainedSkuCodes.has(sku.sku)) &&
              (!selectedColor || (sku.color || '默认色') === selectedColor) &&
              normalizeAllocationSize(sku.size || '均码') === sizeKey,
            );
            // 同一鞋码可能来自多个颜色，优先打开未淘汰 SKU 的决策详情
            const targetSku = candidates.find((sku) => !sku.isObsolete) || candidates[0];
            if (targetSku) onOpenSkuDetail(targetSku, group);
          },
        }),
        [selectedColor, retainedSkuCodes, group, onOpenSkuDetail, sizeFittingSeries],
      );

      // 颜色级比例维护：运营维护颜色占款内比例，系统按尺码结构摊分到该颜色各 SKU
      const handleCommitColorRatio = useCallback(
        (targetColor: string, text: string, nextFocus: EventTarget | null) => {
          if (editingColorRatio?.color !== targetColor) return;
          const { initialValue } = editingColorRatio;
          setEditingColorRatio(null);
          if (!text.trim()) return;
          const nextRatio = parseColorRatioInput(text);
          if (nextRatio === null) {
            toast.error(t('请输入 0 到 100 之间的有效比例', 'Enter a valid ratio between 0 and 100'));
            return;
          }
          // 仅比较编辑框初值，不能用 SKU 派生值吞掉显式修改（ADR-0007）。
          if (nextRatio === parseColorRatioInput(initialValue)) return;

          const updates = applyColorLevelRatio(
            group,
            selectedCountry,
            targetColor,
            nextRatio,
            undefined,
            undefined,
            { autoBalanceOthers: false, confirmedRatioLookup: getConfirmedRatio },
          );
          if (!updates) return;

          if (onBatchRatioChange) {
            onBatchRatioChange(updates, nextFocus);
          } else if (onRatioChange) {
            Object.entries(updates).forEach(([sku, draft]) => {
              onRatioChange(
                sku,
                draft.overrideRatio !== null
                  ? (draft.overrideRatio * 100).toFixed(2)
                  : '',
                draft.remark,
              );
            });
          }
        },
        [
          editingColorRatio,
          group,
          selectedCountry,
          getConfirmedRatio,
          onBatchRatioChange,
          onRatioChange,
          t,
        ],
      );


      const sumPercent = (group.totalFinalRatio * 100).toFixed(2);

      return (
        <div
          className={`aw-style-card aw-visual-card ${isExpanded ? 'is-expanded h-auto lg:h-full flex flex-col lg:min-h-0' : ''} ${className}`}
        >
          {/* 1. 款级头部状态条 */}
          <div className="aw-style-header shrink-0" onClick={onToggleExpand}>
            <div className="aw-style-title-area">
              {isExpanded ? (
                <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0 mt-2.5" />
              ) : (
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0 mt-2.5" />
              )}

              {group.image ? (
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    onImageClick?.(group.image!, group.spu);
                  }}
                  onMouseEnter={(e) =>
                    handleImageMouseEnter(e, group.image!, group.spu)
                  }
                  onMouseMove={handleImageMouseMove}
                  onMouseLeave={handleImageMouseLeave}
                  className={`aw-style-thumb inline-block overflow-hidden shrink-0 ${onImageClick ? 'cursor-zoom-in hover:scale-105 transition-transform' : ''}`}
                  title={t('查看大图', 'Preview image')}
                >
                  <SpuCardImage
                    src={group.image}
                    alt={group.spu}
                    size="thumb"
                    className="w-full h-full object-cover"
                  />
                </span>
              ) : (
                <div className="w-10 h-10 rounded-[var(--radius-sm,8px)] bg-muted border border-border flex items-center justify-center text-[10px] text-muted-foreground font-mono shrink-0">
                  {t('无图', 'N/A')}
                </div>
              )}

              <div className="flex-1 min-w-0 flex items-center gap-x-2.5 gap-y-1.5 flex-wrap">
                <span className="aw-style-name">{group.spu}</span>
                <Badge
                  variant="outline"
                  className="text-[11.5px] h-6 px-2 font-normal bg-muted/40"
                >
                  {td(group.category || inferredCategory)}
                </Badge>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {distinctPositions.length > 0 ? (
                    distinctPositions.map((pos) => (
                      <PositionBadge key={pos} tier={pos} mini />
                    ))
                  ) : (
                    <PositionBadge tier={group.spuPosition || '未找到'} mini />
                  )}
                </div>

                {onOpenSpuHierarchy && group.skus.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const sku = group.skus.find((item) => !retainedSkuCodes || retainedSkuCodes.has(item.sku));
                      if (sku) onOpenSpuHierarchy(sku, group);
                    }}
                    className="text-[11px] text-muted-foreground hover:text-primary hover:bg-primary/10 px-2 py-0.5 rounded border border-border/70 hover:border-primary/40 transition-colors flex items-center gap-1 font-sans cursor-pointer"
                    title={tf('前往库销看板展开【{spu}】款色码分析', 'Open [{spu}] color-size breakdown on Inventory Board', { spu: group.spu })}
                  >
                    <ExternalLink className="w-3 h-3 text-primary" />
                    <span>{t('款色码分析', 'Color-Size Analysis')}</span>
                  </button>
                )}

                {onOpenPosition && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenPosition();
                    }}
                    className="text-[11px] text-muted-foreground hover:text-primary hover:bg-primary/10 px-2 py-0.5 rounded border border-border/70 hover:border-primary/40 transition-colors flex items-center gap-1 font-sans cursor-pointer"
                    title={tf('前往【{spu}】款色定位维护', 'Go to [{spu}] positioning', { spu: group.spu })}
                  >
                    <Tags className="w-3 h-3 text-primary" />
                    <span>{t('款色定位', 'Positioning')}</span>
                  </button>
                )}

                <span className="text-[11.5px] text-muted-foreground font-mono ml-1.5">
                  {tf('共 {count} SKU · 30d日销: ', '{count} SKUs · 30D Daily: ', {
                    count: retainedSkuCodes ? group.skus.filter(({ sku }) => retainedSkuCodes.has(sku)).length : group.skus.length,
                  })}
                  <strong className="text-foreground">
                    {group.totalWeightedDailySales.toFixed(1)}
                  </strong>{' '}
                  {t('件/天', 'pcs/d')}
                </span>

                {group.hasDraft && (
                  <Badge
                    variant="outline"
                    className="text-[10.5px] h-5 px-2 font-medium bg-primary/10 text-primary border-primary/30"
                  >
                    {t('草稿变更', 'Draft')}
                  </Badge>
                )}

                {matchingCurveTemplate && (
                  <Badge
                    variant="outline"
                    className="text-[11px] h-5 px-2 bg-primary/10 text-primary border-primary/30 flex items-center gap-1 font-mono"
                    title={tf('生效尺码模板: {seg} ({id})', 'Active size curve: {seg} ({id})', { seg: matchingCurveTemplate.sizeSegment, id: matchingCurveTemplate.id })}
                  >
                    <Layers className="w-3 h-3 text-primary" />
                    <span>{tf('生效模板: {seg}', 'Active Curve: {seg}', { seg: matchingCurveTemplate.sizeSegment })}</span>
                  </Badge>
                )}
              </div>
            </div>

            {/* 头部右侧操作区 */}
            <div
              className="aw-style-status-area"
              onClick={(e) => e.stopPropagation()}
            >
              <span
                className={`aw-sum-pill ${
                  balanceStatus === 'balanced' || balanceStatus === 'unbalanced'
                    ? balanceStatus
                    : 'bg-muted/40 text-muted-foreground border border-border'
                }`}
                title={tf('款内合计分摊: {pct}%', 'Style total ratio: {pct}%', { pct: (group.totalFinalRatio * 100).toFixed(2) })}
              >
                {balanceStatus === 'discontinued' ? (
                  <span className="text-muted-foreground">{t('已停售 (淘汰不返单)', 'Discontinued (Obsolete)')}</span>
                ) : balanceStatus === 'not-required' ? (
                  <span className="text-muted-foreground">{group.isUnpositioned ? t('未定位（无需配平）', 'Unassigned (No Balance Needed)') : t('无需配平', 'Not Required')}</span>
                ) : balanceStatus === 'balanced' ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-primary inline-block mr-1" />
                    {tf('合计 {pct}%（已配平）', 'Total {pct}% (Balanced)', { pct: sumPercent })}
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 text-destructive inline-block mr-1" />
                    {tf('合计 {pct}% (偏差 {sign}{diff}%)', 'Total {pct}% (Diff {sign}{diff}%)', {
                      pct: sumPercent,
                      sign: balanceDifference > 0 ? '+' : '',
                      diff: balanceDifference.toFixed(2),
                    })}
                  </>
                )}
              </span>

              {!readOnly && needsBalance && onAutoBalanceSpu && (
                <button
                  type="button"
                  className="aw-btn-action"
                  onClick={() => onAutoBalanceSpu(group)}
                  title={t('消除尾差并等比配平为 100.00%', 'Eliminate rounding diff and balance to 100.00%')}
                >
                  <Sparkles className="w-3.5 h-3.5 text-primary" />
                  {t('一键配平 100%', 'Balance to 100%')}
                </button>
              )}

              {!readOnly && onOpenColorSplitDialog && (
                <button
                  type="button"
                  className="aw-btn-action"
                  onClick={() => onOpenColorSplitDialog(group)}
                  title={t('按颜色分摊×标准尺码曲线一键生成', 'Generate from Color Ratio × Standard Size Curve')}
                >
                  <Layers className="w-3.5 h-3.5" />
                  {t('颜色分配×尺码', 'Color × Size')}
                </button>
              )}

              {!readOnly && group.hasOverride && onClearSpuOverrides && (
                <button
                  type="button"
                  className="aw-btn-action"
                  onClick={() => onClearSpuOverrides(group)}
                  title={t('全款恢复日销自动兜底', 'Reset style to daily sales auto-ratio')}
                >
                  {t('全款恢复日销', 'Reset to Auto')}
                </button>
              )}

              {!readOnly && group.hasDraft && onRevertSpuDrafts && (
                <button
                  type="button"
                  className="aw-btn-action"
                  onClick={() => onRevertSpuDrafts(group)}
                  title={t('撤销当前款未保存草稿', 'Discard unsaved drafts for this style')}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t('撤销草稿', 'Discard Drafts')}
                </button>
              )}
            </div>
          </div>

         {/* 2. 展开的图表驱动主内容区 */}
         {isExpanded && (
           <div className="flex-1 min-h-0 flex flex-col gap-3 p-3.5 md:p-4 bg-card border-t border-border overflow-hidden">
              {/* A. 顶部轻量横条占比 (高度约32px，支持拖动改比例) + 尺码拟合折叠条 */}
              <div className="shrink-0 flex flex-col gap-2 p-2.5 bg-muted/15 border border-border/80 rounded-lg">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <InteractiveColorRatioBar
                      colors={colors}
                      colorSummaries={colorSummaries}
                      palette={colorBarPalette}
                      selectedColor={activeColorName}
                      onSelectColor={(col) => setSelectedColor(col)}
                      onCommitColorRatio={(color, nextRatio, adjacentTarget) => {
                        const updates = applyColorLevelRatio(
                          group,
                          selectedCountry,
                          color,
                          nextRatio,
                          adjacentTarget,
                          undefined,
                          { confirmedRatioLookup: getConfirmedRatio },
                        );
                        if (updates) {
                          if (onBatchRatioChange) {
                            onBatchRatioChange(updates);
                          } else if (onRatioChange) {
                            Object.entries(updates).forEach(([sku, draft]) => {
                              onRatioChange(sku, draft.overrideRatio !== null ? (draft.overrideRatio * 100).toFixed(2) : '', draft.remark);
                            });
                          }
                        }
                      }}
                      readOnly={readOnly}
                    />
                  </div>
                  <div className="shrink-0 flex items-center gap-2 self-end">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowSizeFittingChart(!showSizeFittingChart)}
                      className="text-xs h-7 px-2.5 flex items-center gap-1.5"
                    >
                      <BarChart3 className="w-3.5 h-3.5 text-primary" />
                      <span>{showSizeFittingChart ? t('收起尺码拟合图', 'Hide Size Fit Chart') : t('查看尺码拟合图', 'Size Fit Chart')}</span>
                    </Button>
                  </div>
                </div>

                {showSizeFittingChart && (
                  <div className="mt-2 pt-2 border-t border-border/60">
                    <div className="flex items-center justify-between pb-1.5 mb-1 flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                          <BarChart3 className="w-3.5 h-3.5 text-primary" />
                          {selectedColor
                            ? tf('【{color}】尺码拟合透视', '[{color}] Size Fit View', { color: selectedColor })
                            : t('全款各尺码拟合对比', 'Style Size Fit Comparison')}
                        </span>
                        {selectedColor && (
                          <button
                            type="button"
                            onClick={() => setSelectedColor(null)}
                            className="text-[10.5px] text-primary hover:underline px-2 py-0.5 rounded bg-primary/10 transition-colors"
                          >
                            {t('切回全款', 'Show Full Style')}
                          </button>
                        )}
                      </div>
                      <span
                        className="text-[11px] text-muted-foreground font-mono"
                        title={officialBenchmarkCurve?.status === 'REVIEW_REQUIRED' ? td(officialBenchmarkCurve.reason) : undefined}
                      >
                        {tf('命中模板: {name}', 'Matched Curve: {name}', {
                          name: officialBenchmarkCurve?.name ? td(officialBenchmarkCurve.name) : '-',
                        })}
                        {officialBenchmarkCurve?.status === 'REVIEW_REQUIRED' ? t('（权重待复核）', ' (Weights Pending Review)') : ''}
                      </span>
                    </div>
                    <div className="w-full h-36 mt-1">
                      <ReactECharts
                        key={`${themedSizeFittingChart.themeKey}-${locale}`}
                        option={themedSizeFittingChart.option}
                        onEvents={onSizeFittingEvents}
                        style={{ width: '100%', height: '100%' }}
                        opts={{ renderer: 'canvas' }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* B. 款内颜色确认比例维护主工作区 (占比最大) */}
              <div className="flex-1 min-h-0 flex flex-col mt-0.5 overflow-hidden">
                <div className="flex-1 min-h-0 flex flex-col border border-border rounded-lg bg-card shadow-2xs overflow-hidden">
                  <div className="p-3 bg-muted/20 border-b border-border flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2">
                      <PieChart className="w-4 h-4 text-primary shrink-0" />
                      <span className="text-xs font-semibold text-foreground">
                        {t('款内颜色确认比例维护', 'Style Color Confirmed Ratios')}
                      </span>
                      <span className="text-[11px] text-muted-foreground font-mono">
                        {tf('共 {count} 色', '{count} colors', { count: colors.length })}
                      </span>
                      {!readOnly && onApplyReference && !group.isAllObsolete && (
                        <span className="inline-flex gap-1">
                          {(['7d', '30d', '90d'] as const).map((period) => (
                            <button key={period} type="button" className="text-[11px] text-primary px-1.5 py-0.5 rounded hover:bg-primary/10"
                              onClick={() => onApplyReference(period)} title={tf('整款应用 {period} 参考，待保存或审批', 'Apply {period} sales ref to style (pending save/approval)', { period })}>
                              {tf('应用{period}', 'Use {period}', { period })}
                            </button>
                          ))}
                        </span>
                      )}
                      {!readOnly && onAutoBalanceSpu && balanceStatus !== 'discontinued' && (
                        <button
                          type="button"
                          disabled={!needsBalance}
                          onClick={() => onAutoBalanceSpu(group)}
                          className={`text-[11px] px-1.5 py-0.5 rounded border transition-colors ${
                            needsBalance
                              ? 'text-primary border-primary/40 bg-primary/10 hover:bg-primary/20 font-medium'
                              : 'text-muted-foreground/50 border-border/50 hover:bg-muted/10 cursor-not-allowed opacity-50'
                          }`}
                          title={autoBalanceHint}
                        >
                          {t('自动配平', 'Auto-Balance')}
                        </button>
                      )}
                      {needsBalance && (
                        <span className="text-[11px] text-destructive inline-flex items-center gap-1 font-mono">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>{tf('未配平：{pct}%', 'Unbalanced: {pct}%', { pct: (group.totalFinalRatio * 100).toFixed(2) })}</span>
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      {readOnly
                        ? t('只读视图：确认比例由“颜色确认比例”维护入口调整', 'Read-only: edit ratios in the Color Ratios workbench')
                        : t('点击输入框或拖动上方横条直接调整确认比例', 'Click a cell or drag the bar above to adjust ratios')}
                    </span>
                  </div>

                  <div className="flex-1 overflow-auto min-h-0 aw-visual-table-scroll-container">
                    <table className="w-full border-collapse text-xs">
                      <thead className="sticky top-0 z-20 bg-muted/95 backdrop-blur-xs">
                        <tr className="border-b border-border text-muted-foreground">
                          <th className="py-2.5 px-3 text-left font-medium w-36 whitespace-nowrap sticky top-0 left-0 z-30 bg-muted/95 backdrop-blur-xs shadow-[1px_1px_0_0_var(--border)]">
                            {t('颜色 / 缩略图', 'Color / Image')}
                          </th>
                          <th className="py-2.5 px-2 text-center font-medium w-28 whitespace-nowrap sticky top-0 z-20 bg-muted/95 backdrop-blur-xs shadow-[0_1px_0_0_var(--border)]">
                            {t('颜色比例', 'Color Ratio')}
                          </th>
                          <th className="py-2.5 px-2 text-center font-medium w-24 whitespace-nowrap sticky top-0 z-20 bg-muted/95 backdrop-blur-xs shadow-[0_1px_0_0_var(--border)]" title={t('新品首单测算颜色比例（仅供参考展示，不作为生效确认值）', 'Estimated new-arrival color ratio (reference only, not applied)')}>
                            {t('新品比例', 'New Ratio')}
                          </th>
                          <th className="py-2.5 px-2 text-center font-medium w-36 whitespace-nowrap sticky top-0 z-20 bg-muted/95 backdrop-blur-xs shadow-[0_1px_0_0_var(--border)]" title={t('近7天、近30天与近90天销量计算的颜色参考比例', 'Color sales share over past 7D, 30D, and 90D')}>
                            {t('7d/30d/90d参考', '7D/30D/90D Ref')}
                          </th>
                          <th className="py-2.5 px-2 text-center font-medium w-52 min-w-[212px] whitespace-nowrap sticky top-0 z-20 bg-muted/95 backdrop-blur-xs shadow-[0_1px_0_0_var(--border)]" title={t('当前确认比例分别减去7d、30d、90d销量参考比例（百分点）', 'Confirmed ratio minus 7D/30D/90D sales ref ratios (pp)')}>
                            {t('比例偏差', 'Ratio Divergence')}
                          </th>
                          <th className="py-2.5 px-2 text-center font-medium w-28 whitespace-nowrap sticky top-0 z-20 bg-muted/95 backdrop-blur-xs shadow-[0_1px_0_0_var(--border)]" title={t('近 30 天销量合计；悬浮单元格查看 30d / 90d 日均销量', 'Total 30D sales; hover cell for 30D / 90D daily avg')}>
                            {t('30d销量', '30D Sales')}
                          </th>
                          <th className="py-2.5 px-2 text-center font-medium w-24 whitespace-nowrap sticky top-0 z-20 bg-muted/95 backdrop-blur-xs shadow-[0_1px_0_0_var(--border)]">
                            {t('可用库存', 'Avail Stock')}
                          </th>
                          <th className="py-2.5 px-2 text-center font-medium w-36 whitespace-nowrap sticky top-0 z-20 bg-muted/95 backdrop-blur-xs shadow-[0_1px_0_0_var(--border)]" title={t('款式定位与颜色定位', 'Style tier and color positioning')}>
                            {t('款式/产品定位', 'Style / Color Tier')}
                          </th>
                          <th className="py-2.5 px-2 text-left font-medium w-44 whitespace-nowrap sticky top-0 z-20 bg-muted/95 backdrop-blur-xs shadow-[0_1px_0_0_var(--border)]">
                            {t('命中尺码模板比例', 'Matched Size Curve Ratios')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {colors.map((colorName) => {
                          const cSummary = colorSummaries.find(
                            (c) => c.colorName === colorName,
                          );
                          const isObsoleteColor = cSummary?.isObsoleteColor;
                          const hasRowDraft = Boolean(cSummary?.hasDraft);
                          const maintainedRatio = cSummary?.maintainedRatio;
                          const colorPct = resolveColorRatioCellInitialText(
                            resolveDisplayedColorRatio(maintainedRatio, cSummary?.colorRatioSum ?? 0, hasRowDraft),
                            maintainedRatio === null,
                            hasRowDraft,
                          );
                          const isSelectedRow = (activeColorName === colorName);
                          const ratioEdit = editingColorRatio?.color === colorName ? editingColorRatio : null;
                          const rowCurveTemplate = colorCurveTemplates.get(colorName) ?? null;

                          return (
                            <tr
                              key={colorName}
                              onClick={() => setSelectedColor(colorName)}
                              className={`group transition-colors cursor-pointer ${
                                isSelectedRow
                                  ? 'aw-selected-color-row'
                                  : isObsoleteColor
                                    ? 'bg-muted/20 hover:bg-muted/30'
                                    : 'hover:bg-muted/15'
                              }`}
                              title={t('点击选中该颜色，在右侧面板透视尺码推导明细', 'Click to select color and focus size breakdown')}
                            >
                              <td
                                className={`py-2.5 px-3.5 sticky left-0 z-10 shadow-[1px_0_0_0_var(--border)] transition-colors ${
                                  isSelectedRow
                                    ? 'bg-[color-mix(in_srgb,var(--primary)_8%,var(--card))]'
                                    : isObsoleteColor
                                      ? 'bg-card group-hover:bg-muted/30'
                                      : 'bg-card group-hover:bg-muted/20'
                                }`}
                              >
                                <div className="flex items-center gap-2">
                                  {cSummary?.image ? (
                                    <span
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onImageClick?.(
                                          cSummary.image!,
                                          `${group.spu} - ${colorName}`,
                                        );
                                      }}
                                      onMouseEnter={(e) =>
                                        handleImageMouseEnter(
                                          e,
                                          cSummary.image!,
                                          `${group.spu} - ${colorName}`,
                                        )
                                      }
                                      onMouseMove={handleImageMouseMove}
                                      onMouseLeave={handleImageMouseLeave}
                                      className={`w-7 h-7 rounded border border-border shrink-0 overflow-hidden inline-block ${
                                        onImageClick
                                          ? 'cursor-zoom-in hover:scale-105 transition-transform'
                                          : ''
                                      }`}
                                      title={t('查看大图', 'Preview image')}
                                    >
                                      <SpuCardImage
                                        src={cSummary.image}
                                        alt={colorName}
                                        size="thumb"
                                        className="w-full h-full object-cover"
                                      />
                                    </span>
                                  ) : (
                                    <div className="w-7 h-7 rounded bg-muted border border-border flex items-center justify-center text-[10px] text-muted-foreground shrink-0 font-mono">
                                      {colorName.slice(0, 1)}
                                    </div>
                                  )}
                                  <div className="flex flex-col truncate">
                                    <span
                                      className="font-semibold text-foreground truncate flex items-center gap-1.5"
                                      title={colorName}
                                    >
                                      {colorName}
                                      {isSelectedRow && (
                                        <span className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
                                      )}
                                    </span>
                                    <span className="text-[10px] text-muted-foreground font-mono">
                                      {tf('共 {count} 个在盘码', '{count} active sizes', {
                                        count: group.skus.filter((s) => (s.color || '默认色') === colorName && (!retainedSkuCodes || retainedSkuCodes.has(s.sku))).length,
                                      })}
                                    </span>
                                  </div>
                                </div>
                              </td>

                              {/* 颜色确认比例：只读视图仅展示服务端权威值，可编辑视图保留内联维护 */}
                              <td
                                className="py-2 px-2 text-center font-mono font-bold text-foreground whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {!readOnly && ratioEdit ? (
                                  <div className="inline-flex items-center justify-center w-[88px] h-7 px-2 rounded-md border border-primary bg-background ring-2 ring-primary/20 text-xs font-mono font-semibold tabular-nums box-border">
                                    <input
                                      autoFocus
                                      type="text"
                                      aria-label={t('颜色确认比例', 'Confirmed color ratio')}
                                      inputMode="decimal"
                                      placeholder={ratioEdit.initialValue === '' ? t('未确认', 'Unconfirmed') : undefined}
                                      defaultValue={ratioEdit.initialValue}
                                      onKeyDown={(e) => {
                                        if (e.nativeEvent.isComposing) return;
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          e.currentTarget.blur();
                                        } else if (e.key === 'Escape') {
                                          e.preventDefault();
                                          setEditingColorRatio(null);
                                        }
                                      }}
                                      onBlur={(e) => handleCommitColorRatio(colorName, e.currentTarget.value, e.relatedTarget)}
                                      className="aw-cell-input w-full bg-transparent border-0 p-0 text-center text-xs font-mono font-semibold text-foreground outline-none tabular-nums placeholder:text-muted-foreground/60"
                                    />
                                    <span className="text-[10px] text-muted-foreground ml-0.5 select-none">%</span>
                                  </div>
                                ) : colorPct === '' ? (
                                  readOnly ? (
                                    <span
                                      className="inline-flex items-center justify-center w-[88px] h-7 px-2 text-xs font-medium text-muted-foreground select-none"
                                      title={t('未建档或未人工确认比例，严格保持留空（ADR-0007）', 'Unconfirmed ratio; kept blank (ADR-0007)')}
                                    >
                                      -
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isObsoleteColor}
                                      onClick={() => setEditingColorRatio({ color: colorName, initialValue: '' })}
                                      className={`inline-flex items-center justify-center gap-1 w-[88px] h-7 px-2 rounded-md text-xs font-medium tabular-nums box-border transition-colors ${
                                        isObsoleteColor
                                          ? 'text-muted-foreground opacity-50 cursor-not-allowed border border-transparent'
                                          : 'cursor-pointer hover:bg-primary/10 text-muted-foreground border border-dashed border-border bg-muted/10'
                                      }`}
                                      title={t('未人工确认比例，点击输入确认值', 'Unconfirmed ratio; click to enter value')}
                                    >
                                      -
                                    </button>
                                  )
                                ) : readOnly ? (
                                  <span
                                    className={`inline-flex items-center justify-center gap-1 w-[88px] h-7 px-2 rounded-md text-xs font-semibold tabular-nums box-border ${
                                      isObsoleteColor
                                        ? 'text-muted-foreground opacity-70'
                                        : 'text-foreground'
                                    }`}
                                    title={t('只读视图：请在“颜色确认比例”维护入口调整确认值', 'Read-only: edit in Color Ratios workbench')}
                                  >
                                    {colorPct}%
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isObsoleteColor}
                                    onClick={() => setEditingColorRatio({ color: colorName, initialValue: colorPct })}
                                    className={`inline-flex items-center justify-center gap-1 w-[88px] h-7 px-2 rounded-md text-xs font-semibold tabular-nums box-border transition-colors ${
                                      isObsoleteColor
                                        ? 'text-muted-foreground opacity-50 cursor-not-allowed border border-transparent'
                                        : 'cursor-pointer hover:bg-primary/10 text-primary border border-primary/20 bg-primary/5'
                                    } ${
                                      hasRowDraft
                                        ? 'bg-primary/15 text-primary border-primary/40'
                                        : ''
                                    }`}
                                    title={t('点击直接修改颜色确认比例', 'Click to edit confirmed color ratio')}
                                  >
                                    {hasRowDraft && (
                                      <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                                    )}
                                    {colorPct}%
                                  </button>
                                )}
                              </td>

                              {/* 新品比例：首单测算参考比例（纯只读展示） */}
                              <td className="py-2.5 px-2 text-center font-mono text-xs whitespace-nowrap tabular-nums">
                                {typeof cSummary?.newProductRatio === 'number' && Number.isFinite(cSummary.newProductRatio) ? (
                                  <span className="text-primary font-medium" title={tf('新品测算比例：{pct}%', 'New arrival est. ratio: {pct}%', { pct: (cSummary.newProductRatio * 100).toFixed(2) })}>
                                    {(cSummary.newProductRatio * 100).toFixed(2)}%
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">-</span>
                                )}
                              </td>

                              {/* 30d / 90d 参考比例 */}
                              <td className="py-2.5 px-2 text-center font-mono text-muted-foreground whitespace-nowrap tabular-nums">
                                <AllocationReferenceActions
                                  ratio7d={cSummary?.hasReference7d ? cSummary.colorRatio7d : undefined}
                                  ratio30d={cSummary?.hasReference30d ? cSummary.colorRatio30d : undefined}
                                  ratio90d={cSummary?.hasReference90d ? cSummary.colorRatio90d : undefined}
                                  disabled={readOnly || !onBatchRatioChange || Boolean(cSummary?.isObsoleteColor)}
                                  onApply={(ratio) => {
                                    const updates = applyColorLevelRatio(group, selectedCountry, colorName, ratio, undefined, undefined, { autoBalanceOthers: false, confirmedRatioLookup: getConfirmedRatio });
                                    if (updates) onBatchRatioChange?.(updates);
                                  }}
                                />
                              </td>

                              <td className="py-2.5 px-2 text-center font-mono tabular-nums">
                                <AllocationRatioDeviationCell
                                  ratio7d={cSummary?.lastPeriodDivergence7d}
                                  ratio30d={cSummary?.lastPeriodDivergence30d}
                                  ratio90d={cSummary?.lastPeriodDivergence}
                                  hasReference7d={Boolean(cSummary?.hasReference7d)}
                                  hasReference30d={Boolean(cSummary?.hasReference30d)}
                                  hasReference90d={Boolean(cSummary?.hasReference90d)}
                                  isOverThreshold30d={Boolean(cSummary?.isOverThreshold30d)}
                                  threshold30dPercent={cSummary?.threshold30dPercent}
                                />
                              </td>

                              {/* 30d 销量（日均悬浮查看） */}
                              <td
                                className="py-2.5 px-2 text-center font-mono text-muted-foreground whitespace-nowrap tabular-nums"
                                title={tf('30日均销 {d30} / 90日均销 {d90}', '30D daily avg {d30} / 90D daily avg {d90}', {
                                  d30: (cSummary?.colorSales || 0).toFixed(1),
                                  d90: ((cSummary?.sales90d || 0) / 90).toFixed(1),
                                })}
                              >
                                <span className="font-semibold text-foreground">
                                  {nf(Math.round(cSummary?.sales30d || 0))}
                                </span>
                                <span className="text-[10px] ml-0.5">{t('件', 'pcs')}</span>
                              </td>

                              {/* 可用库存 */}
                              <td className="py-2.5 px-2 text-center font-mono text-muted-foreground whitespace-nowrap tabular-nums">
                                <span className="font-semibold text-foreground" title={tf('可用: {avail} 件，在途: {transit} 件', 'Available: {avail} pcs, In Transit: {transit} pcs', { avail: cSummary?.availableStock || 0, transit: cSummary?.inTransitStock || 0 })}>
                                  {nf(cSummary?.availableStock || 0)}
                                </span>
                                <span className="text-[10px] ml-0.5">{t('件', 'pcs')}</span>
                              </td>

                              {/* 款式定位与颜色定位（与表格视图统一大块徽章及毛玻璃下拉） */}
                              <td
                                className="py-2.5 px-2 text-center whitespace-nowrap"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {(() => {
                                  const rawSpuTier =
                                    spuTierOverride && spuTierOverride !== '未找到'
                                      ? spuTierOverride
                                      : cSummary?.spuPosition &&
                                          cSummary.spuPosition !== '未找到'
                                        ? cSummary.spuPosition
                                        : group.spuPosition &&
                                            group.spuPosition !== '未找到' &&
                                            group.spuPosition !== '-'
                                          ? group.spuPosition
                                          : '未找到';
                                  const colorState = getColorStatusState?.(colorName);
                                  const rawColorStatus =
                                    colorState?.status ??
                                    (cSummary?.skuPosition && cSummary.skuPosition !== '未标注'
                                      ? cSummary.skuPosition
                                      : cSummary?.productPosition);
                                  const colorStatus = resolveColorStatusBadgeStyle(rawColorStatus);
                                  const isColorDraft = Boolean(colorState?.isDraft);
                                  const canEditTier = !readOnly && Boolean(onEditSpuTier);
                                  const canEditColor = !readOnly && Boolean(onEditColorStatus);
                                  const selectedCountryDisplay = tc(selectedCountry);
                                  return (
                                    <div className="flex items-center justify-center gap-1 whitespace-nowrap">
                                      <button
                                        type="button"
                                        disabled={!canEditTier}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const rect = getZoomedBoundingClientRect(e.currentTarget, getAppZoomFactor());
                                          setPosPopup({
                                            kind: 'tier',
                                            currentTier: rawSpuTier,
                                            isDraft: isSpuPositionDraft,
                                            x: rect.left,
                                            y: rect.bottom + 4,
                                            width: rect.width,
                                          });
                                        }}
                                        className={`aw-pos-trigger aw-tier-trigger ${
                                          isSpuPositionDraft ? 'ring-1 ring-primary/60' : ''
                                        }`}
                                        title={
                                          canEditTier
                                            ? tf('点击修改 {country} 款式定位（当前: {tier}）', 'Click to edit {country} style tier (Current: {tier})', { country: selectedCountryDisplay, tier: td(rawSpuTier) })
                                            : tf('款式定位: {tier}', 'Style tier: {tier}', { tier: td(rawSpuTier) })
                                        }
                                      >
                                        <PositionBadge tier={rawSpuTier} block />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={!canEditColor}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const rect = getZoomedBoundingClientRect(e.currentTarget, getAppZoomFactor());
                                          setPosPopup({
                                            kind: 'colorStatus',
                                            color: colorName,
                                            currentStatus: colorStatus.normalized,
                                            isDraft: isColorDraft,
                                            x: rect.left,
                                            y: rect.bottom + 4,
                                            width: rect.width,
                                          });
                                        }}
                                        className={`aw-pos-trigger ${colorStatus.toneClass} ${
                                          isColorDraft ? 'ring-1 ring-primary/60' : ''
                                        }`}
                                        title={
                                          canEditColor
                                            ? tf('点击修改 {country} {color} 颜色定位（当前: {status}）', 'Click to edit {country} {color} status (Current: {status})', { country: selectedCountryDisplay, color: colorName, status: td(colorStatus.label) })
                                            : tf('颜色定位: {status}', 'Color status: {status}', { status: td(colorStatus.label) })
                                        }
                                      >
                                        <span>{td(colorStatus.label)}</span>
                                      </button>
                                      {onOpenPosition && (
                                        <button
                                          type="button"
                                          className="text-muted-foreground hover:text-primary transition-colors p-0.5 rounded shrink-0 cursor-pointer"
                                          title={t('维护此颜色定位', 'Edit color positioning')}
                                          onClick={(event) => {
                                            event.stopPropagation();
                                            onOpenPosition(colorName);
                                          }}
                                        >
                                          <ExternalLink className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })()}
                              </td>

                              {/* 命中尺码模板比例 */}
                              <td className="py-2.5 px-2 text-left whitespace-nowrap">
                                {rowCurveTemplate ? (
                                  <div className="flex flex-col gap-0.5 max-w-[200px]" title={Object.entries(rowCurveTemplate.weights).map(([sz, w]) => `${sz === '均码' ? t('均码', 'One Size') : sz}: ${formatCurvePercent(w)}%`).join(' / ')}>
                                    <span className="text-[11px] font-mono font-medium text-primary truncate">
                                      {rowCurveTemplate.sizeSegment} ({rowCurveTemplate.id})
                                    </span>
                                    <span className="text-[10px] font-mono text-muted-foreground truncate">
                                      {Object.entries(rowCurveTemplate.weights)
                                        .map(([sz, w]) => `${sz === '均码' ? t('均码', 'One Size') : sz}:${formatCurvePercent(w)}%`)
                                        .join(' ')}
                                    </span>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-muted-foreground">{t('标准均分', 'Even Split')}</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}
          <ImageHoverPreviewCard image={hoveredImage} />
          {posPopup &&
            !readOnly &&
            typeof document !== 'undefined' &&
            createPortal(
              <div ref={posPopupRef} className="aw-popover-menu frosted-popover" role="listbox">
                {posPopup.kind === 'tier' && (
                  <>
                    <div className="aw-popover-section-label">
                      {group.spu} · {tf('{country}款式定位', '{country} Style Tier', { country: tc(selectedCountry) })}
                    </div>
                    {EDITABLE_POSITION_TIERS.map((tier) => {
                      const selected = posPopup.currentTier === tier;
                      return (
                        <button
                          key={tier}
                          type="button"
                          className={selected ? 'is-selected' : ''}
                          title={getPositionTierDesc(tier, locale)}
                          onClick={() => {
                            const orig =
                              posPopup.currentTier &&
                              POSITION_TIERS.includes(posPopup.currentTier as PositionTier)
                                ? (posPopup.currentTier as PositionTier)
                                : '未找到';
                            onEditSpuTier?.({
                              country: selectedCountry,
                              spu: group.spu,
                              tier,
                              original: orig,
                            });
                            setPosPopup(null);
                          }}
                        >
                          <PositionBadge tier={tier} block />
                          {selected && <Check className="w-3 h-3" />}
                        </button>
                      );
                    })}
                    {posPopup.isDraft && onRevertSpuTier && (
                      <>
                        <div className="aw-popover-divider" />
                        <button
                          type="button"
                          onClick={() => {
                            onRevertSpuTier({
                              country: selectedCountry,
                              spu: group.spu,
                            });
                            setPosPopup(null);
                          }}
                        >
                          <span className="text-muted-foreground">{t('撤销本次修改', 'Revert change')}</span>
                        </button>
                      </>
                    )}
                  </>
                )}
                {posPopup.kind === 'colorStatus' && (
                  <>
                    <div className="aw-popover-section-label">
                      {posPopup.color} · {tf('{country}颜色定位', '{country} Color Status', { country: tc(selectedCountry) })}
                    </div>
                    {COLOR_STATUSES.map((status) => {
                      const selected = posPopup.currentStatus === status;
                      const badgeTone = resolveColorStatusBadgeStyle(status).toneClass;
                      return (
                        <button
                          key={status}
                          type="button"
                          className={selected ? 'is-selected' : ''}
                          title={getColorStatusDesc(status, locale)}
                          onClick={() => {
                            const orig = COLOR_STATUSES.includes(
                              posPopup.currentStatus as ColorStatus,
                            )
                              ? (posPopup.currentStatus as ColorStatus)
                              : '无';
                            onEditColorStatus?.({
                              country: selectedCountry,
                              spu: group.spu,
                              color: posPopup.color,
                              status,
                              original: orig,
                            });
                            setPosPopup(null);
                          }}
                        >
                          <span className={`aw-menu-badge ${badgeTone}`}>
                            {td(COLOR_STATUS_CONFIGS[status].label)}
                          </span>
                          {selected && <Check className="w-3 h-3" />}
                        </button>
                      );
                    })}
                    {posPopup.isDraft && onRevertColorStatus && (
                      <>
                        <div className="aw-popover-divider" />
                        <button
                          type="button"
                          onClick={() => {
                            onRevertColorStatus({
                              country: selectedCountry,
                              spu: group.spu,
                              color: posPopup.color,
                            });
                            setPosPopup(null);
                          }}
                        >
                          <span className="text-muted-foreground">{t('撤销本次修改', 'Revert change')}</span>
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>,
              document.body,
            )}
        </div>
      );
    },
  );

export default SpuAllocationVisualCard;
