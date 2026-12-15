import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from '@/i18n';
import {
  ChevronLeft,
  ChevronRight,
  Layers,
  Table,
  Ship,
  Loader2,
  Factory,
  Globe,
  PackageCheck,
} from 'lucide-react';
import type { DecisionRowV2 } from '@shared/daily-inventory-v2';
import { normalizeDecisionCountry } from '@shared/daily-inventory-v2';
import {
  DAILY_INVENTORY_COLUMNS,
  isLegacyHiddenInventoryField,
} from '@shared/daily-inventory-fields';
import { resolveV9CellDecision } from '@shared/four-country-replenishment-wide-fields';
import { isReplenishmentV9Country } from '@shared/replenishment-v9';
import { formatDisplaySkuCode, formatDisplayStyleCode } from '@shared/style-code-format';
import { parseOptionalFiniteNumber } from '@shared/purchase-pool-deduction';
import { INVENTORY_ROUTES } from '@/routes/inventory-routes';
import { scalePointerDelta } from '@/lib/viewport-zoom';
import { useOptionalDailyInventoryCoreData } from '@/pages/DailyInventory/DailyInventoryProvider';
import type { Config, CountryScope, Item } from '@/pages/DailyInventory/types';
import ImagePreviewModal, {
  useImagePreview,
} from '@/pages/DailyInventory/ImagePreviewModal';
import { SpuCardImage } from '@/pages/DailyInventory/SpuCardImage';
import {
  fetchPipelineDetails,
  getPipelineSnapshotVersion,
  isPipelineSnapshotStaleError,
  subscribePipelineSnapshotVersion,
  type Table5APurchaseSummaryItem,
} from '@/pages/DailyInventory/pipeline-details-service';
import type { PipelineDetailsDto } from '@shared/api.interface';
import {
  getInventoryRecoveryAction,
  getInventorySessionIssue,
  InventoryReadAccessError,
  openInventorySessionRecovery,
  subscribeInventorySession,
} from '@/pages/DailyInventory/inventory-session-read';
import { aggregateItemsToSyntheticItem } from './dock-aggregation';
import { SkuCountryCapsuleNav } from './SkuCountryCapsuleNav';
import { SkuDecisionSectionCards } from './SkuDecisionSectionCards';
import { SkuCountryMatrixTable } from './SkuCountryMatrixTable';
import { SkuRawDataInspector } from './SkuRawDataInspector';
import {
  SkuInTransitTab,
  filterInTransitItems,
  IN_TRANSIT_COUNTRY_NAME_MAP,
} from './SkuInTransitTab';
import { SkuPurchaseDetailTab } from './SkuPurchaseDetailTab';
import {
  aggregateInTransitBatches,
  aggregatePurchaseDetailBatches,
} from './dock-pipeline-aggregation';
import { SkuFourCountryReplenishmentTab } from './SkuFourCountryReplenishmentTab';
import type {
  FormulaPopoverState,
  SkuDecisionDockMode,
  SkuDecisionDockProps,
  SkuDecisionDockTarget,
  SkuDecisionTab,
} from './types';
import './sku-decision-dock.css';
import { centerHorizontalItem } from '@/lib/horizontal-scroll';

const DEFAULT_WIDTH = 560;
const MIN_WIDTH = 440;
const MAX_WIDTH = 920;
const STORAGE_KEY_WIDTH = 'sku-decision-dock-width';

function centerActiveTabInContainer(
  container: HTMLElement,
  btn: HTMLElement,
  behavior: ScrollBehavior = 'smooth',
) {
  centerHorizontalItem(container, btn, behavior);
}

export const SkuDecisionDock: React.FC<SkuDecisionDockProps> = ({
  target,
  item,
  rows = [],
  countryScope = 'summary',
  configs = [],
  decisionRow,
  fourCountryReplenishment,
  onClose,
  onNavigateSku,
  className = '',
  isEmbedded = false,
  colorContext,
  hideDecisionTab = false,
  onSelectColorKey,
  onSelectSpuMode,
}) => {
  const { t, tf, td, tc, nf } = useLocale();
  const coreData = useOptionalDailyInventoryCoreData();
  const resolvedReplenishmentSnapshot =
    fourCountryReplenishment ?? coreData?.fourCountryReplenishment;
  const ensureReplenishment = coreData?.ensureFourCountryReplenishment;
  const recoverActiveSnapshotVersion = coreData?.recoverActiveSnapshotVersion;
  const replenishmentLoading = coreData?.fourCountryReplenishmentLoading ?? false;
  const replenishmentError = coreData?.fourCountryReplenishmentError;

  useEffect(() => {
    if (
      !resolvedReplenishmentSnapshot &&
      !fourCountryReplenishment &&
      (target || item) &&
      ensureReplenishment &&
      !replenishmentLoading &&
      !replenishmentError
    ) {
      void ensureReplenishment();
    }
  }, [
    resolvedReplenishmentSnapshot,
    fourCountryReplenishment,
    target,
    item,
    ensureReplenishment,
    replenishmentLoading,
    replenishmentError,
  ]);

  const { activeImage, openImagePreview, closeImagePreview } =
    useImagePreview();

  const [internalTargetOverride, setInternalTargetOverride] =
    useState<SkuDecisionDockTarget | null>(null);

  useEffect(() => {
    setInternalTargetOverride(null);
  }, [target]);

  // 1. 目标归一化（优先使用 internalTargetOverride，次之 target，否则将 item 包装为 sku 模式以完全向下兼容）
  const effectiveTarget = useMemo<SkuDecisionDockTarget | null>(() => {
    if (internalTargetOverride) return internalTargetOverride;
    if (target) return target;
    if (!item) return null;
    return {
      mode: 'sku',
      item,
      spuCode: String(item.cells?.appSpu || item.cells?.spu || ''),
      spuName: colorContext?.spuName,
      colorKey: colorContext?.colorKey,
      colorName: String(item.cells?.color || colorContext?.colorName || ''),
      allSpuColors: colorContext?.allSpuColors,
    };
  }, [internalTargetOverride, target, item, colorContext]);

  const mode: SkuDecisionDockMode = effectiveTarget?.mode || 'sku';

  // 2. 根据 mode 聚合或使用原生 SKU Item
  const effectiveItem = useMemo<Item | null>(() => {
    if (!effectiveTarget) return null;

    if (effectiveTarget.mode === 'spu') {
      const spuSkus =
        effectiveTarget.spuSkus ||
        effectiveTarget.allSpuColors?.flatMap((c) => c.skus) ||
        (effectiveTarget.item ? [effectiveTarget.item] : []);
      const firstCell = spuSkus[0]?.cells || {};
      return aggregateItemsToSyntheticItem(spuSkus, {
        id: `SPU-${effectiveTarget.spuCode}`,
        spuCode: effectiveTarget.spuCode,
        category: String(firstCell.category || ''),
        image:
          effectiveTarget.spuImage ||
          (firstCell.image ? String(firstCell.image) : ''),
      });
    }

    if (effectiveTarget.mode === 'color') {
      const colorSkus =
        effectiveTarget.colorSkus ||
        (effectiveTarget.item ? [effectiveTarget.item] : []);
      const firstCell = colorSkus[0]?.cells || {};
      const colorName =
        effectiveTarget.colorName ||
        effectiveTarget.colorKey ||
        String(firstCell.color || '');
      return aggregateItemsToSyntheticItem(colorSkus, {
        id: `COLOR-${effectiveTarget.spuCode}-${effectiveTarget.colorKey || colorName}`,
        spuCode: effectiveTarget.spuCode,
        color: colorName,
        category: String(firstCell.category || ''),
        image:
          effectiveTarget.colorImage ||
          (firstCell.image ? String(firstCell.image) : ''),
      });
    }

    return effectiveTarget.item || item || null;
  }, [effectiveTarget, item]);

  // 局部选中国家（初始化为主看板传入的国家）
  const [activeCountry, setActiveCountry] =
    useState<CountryScope>(countryScope);
  // 当前子 Tab（决策分析 vs 跨国对比 vs 在途明细 vs 采购明细 vs 底表原数据）
  const [activeTab, setActiveTab] = useState<SkuDecisionTab>(() => {
    return hideDecisionTab ? 'compare' : 'analysis';
  });
  // 选中的/固定的计算公式
  const [pinnedFormula, setPinnedFormula] =
    useState<FormulaPopoverState | null>(null);
  // 在途与采购流水
  const [pipelineResult, setPipelineResult] =
    useState<{ key: string; data: PipelineDetailsDto }>();
  const [pipelineFailure, setPipelineFailure] =
    useState<{ key: string; message?: string; stale?: boolean; kind?: InventoryReadAccessError['kind'] }>();
  const pipelineVersion = React.useSyncExternalStore(subscribePipelineSnapshotVersion, getPipelineSnapshotVersion);
  const [pipelineRetry, setPipelineRetry] = useState(0);

  const skuCode = String(
    decisionRow?.identity.sku || effectiveItem?.cells.skuCode || '',
  );
  const pipelineSku = effectiveTarget?.mode === 'sku' ? skuCode : undefined;
  const pipelineSpu = effectiveTarget?.mode !== 'sku' ? effectiveTarget?.spuCode : undefined;
  const pipelineKey = effectiveTarget && pipelineVersion
    ? JSON.stringify([pipelineVersion, pipelineSku, pipelineSpu])
    : undefined;
  const pipelineKeyRef = useRef(pipelineKey);
  pipelineKeyRef.current = pipelineKey;
  const rawPipelineData = pipelineResult?.key === pipelineKey ? pipelineResult?.data : undefined;
  const pipelineError = pipelineFailure?.key === pipelineKey ? pipelineFailure : undefined;
  const loadingPipeline = Boolean(effectiveTarget && !rawPipelineData && !pipelineError);

  // 四国补货页详情深链：/workbench/four-country-replenishment?style=${spuCode}&open=detail[&country=...][&color=...][&sku=...]
  const replenishmentHref = useMemo(() => {
    const params = new URLSearchParams();
    const styleCode = String(effectiveTarget?.spuCode || '').trim();
    const rawCountryCode = normalizeDecisionCountry(activeCountry)?.code;
    const countryCode =
      rawCountryCode && isReplenishmentV9Country(rawCountryCode)
        ? rawCountryCode
        : undefined;
    const singleSku = mode === 'sku' ? skuCode.trim() : '';
    const colorText = String(
      effectiveTarget?.colorName ||
        effectiveTarget?.colorKey ||
        effectiveItem?.cells?.color ||
        '',
    ).trim();
    if (!styleCode && !singleSku) return undefined;
    if (styleCode) params.set('style', styleCode);
    params.set('open', 'detail');
    if (countryCode) params.set('country', countryCode);
    if (mode === 'color' && colorText && colorText !== '—') {
      params.set('color', colorText);
    }
    if (mode === 'sku' && singleSku) {
      params.set('sku', singleSku);
    }
    return `${INVENTORY_ROUTES.fourCountryReplenishment}?${params.toString()}`;
  }, [
    activeCountry,
    effectiveTarget?.spuCode,
    effectiveTarget?.colorName,
    effectiveTarget?.colorKey,
    effectiveItem?.cells?.color,
    mode,
    skuCode,
  ]);

  const targetItems = useMemo<Item[]>(() => {
    if (!effectiveTarget) return [];
    if (effectiveTarget.mode === 'spu') {
      return (
        effectiveTarget.spuSkus ??
        effectiveTarget.allSpuColors?.flatMap((c) => c.skus) ??
        (effectiveTarget.item ? [effectiveTarget.item] : [])
      );
    }
    if (effectiveTarget.mode === 'color') {
      return (
        effectiveTarget.colorSkus ??
        (effectiveTarget.item ? [effectiveTarget.item] : [])
      );
    }
    return effectiveTarget.item
      ? [effectiveTarget.item]
      : effectiveItem
        ? [effectiveItem]
        : [];
  }, [effectiveTarget, effectiveItem]);

  const v9TabDecision = useMemo(
    () => resolveV9CellDecision(effectiveItem?.cells, activeCountry),
    [effectiveItem?.cells, activeCountry],
  );

  const rawVisibleFieldCount = useMemo(() => {
    if (!effectiveItem?.cells) return 0;
    const allKeys = new Set([
      ...DAILY_INVENTORY_COLUMNS.map((col) => col.key),
      ...Object.keys(effectiveItem.cells),
    ]);
    return Array.from(allKeys).filter((key) => !isLegacyHiddenInventoryField(key)).length;
  }, [effectiveItem?.cells]);

  // 货期跟踪页深链：带入当前款号或SKU搜索参数
  const deliveryTrackingHref = useMemo(() => {
    const params = new URLSearchParams();
    const styleCode = String(effectiveTarget?.spuCode || '').trim();
    const singleSku = mode === 'sku' ? skuCode.trim() : '';
    if (styleCode) {
      params.set('style', styleCode);
      params.set('search', styleCode);
    } else if (singleSku) {
      params.set('sku', singleSku);
      params.set('search', singleSku);
    }
    const query = params.toString();
    return query ? `${INVENTORY_ROUTES.deliveryTracking}?${query}` : INVENTORY_ROUTES.deliveryTracking;
  }, [effectiveTarget?.spuCode, mode, skuCode]);

  const inventorySessionIssue = React.useSyncExternalStore(
    subscribeInventorySession,
    getInventorySessionIssue,
    getInventorySessionIssue,
  );
  useEffect(() => {
    if ((pipelineError?.kind === 'csrf' || pipelineError?.kind === 'login') && !inventorySessionIssue) {
      setPipelineRetry((value) => value + 1);
    }
  }, [pipelineError, inventorySessionIssue]);

  // SKU 读取单码流水，款式和颜色共享款式流水，再按所选颜色过滤。
  useEffect(() => {
    if (!pipelineKey) return;
    let active = true;
    const isCurrentRequest = () =>
      active && pipelineKeyRef.current === pipelineKey && getPipelineSnapshotVersion() === pipelineVersion;
    setPipelineFailure(undefined);

    void fetchPipelineDetails({ sku: pipelineSku, spu: pipelineSpu, version: pipelineVersion })
      .then((data) => {
        if (!isCurrentRequest()) return;
        setPipelineResult({ key: pipelineKey, data });
      })
      .catch(async (error: unknown) => {
        if (!isCurrentRequest()) return;
        const stale = isPipelineSnapshotStaleError(error);
        if (stale && recoverActiveSnapshotVersion) {
          await recoverActiveSnapshotVersion(pipelineVersion, () => !isCurrentRequest());
          if (!isCurrentRequest()) return;
        }
        const accessError = error instanceof InventoryReadAccessError ? error : undefined;
        setPipelineFailure({
          key: pipelineKey,
          message: accessError?.message,
          stale,
          kind: accessError?.kind,
        });
      });

    return () => { active = false; };
  }, [pipelineKey, pipelineSku, pipelineSpu, pipelineVersion, pipelineRetry, recoverActiveSnapshotVersion]);

  const sessionIssue = (pipelineError?.kind === 'csrf' || pipelineError?.kind === 'login')
    ? inventorySessionIssue
    : undefined;
  const recoveryAction = sessionIssue && getInventoryRecoveryAction(sessionIssue);
  const showPipelineError = pipelineError && (activeTab === 'in_transit' || activeTab === 'purchase');

  // 颜色模式下按颜色下的 SKU 集合过滤流水数据
  const pipelineData = useMemo<PipelineDetailsDto | null>(() => {
    if (!rawPipelineData || rawPipelineData.version !== pipelineVersion) return null;
    if (mode !== 'color') return rawPipelineData;

    const colorSkuSet = new Set(
      (effectiveTarget?.colorSkus || [])
        .map((s) =>
          String(s.cells?.skuCode || s.cells?.sku || s.id || '')
            .trim()
            .toUpperCase(),
        )
        .filter(Boolean),
    );

    return {
      version: rawPipelineData.version,
      snapshotDate: rawPipelineData.snapshotDate,
      inTransit: rawPipelineData.inTransit.filter((it) =>
        colorSkuSet.has(String(it.sku || '').trim().toUpperCase()),
      ),
      purchaseDetails: rawPipelineData.purchaseDetails.filter((it) =>
        colorSkuSet.has(String(it.sku || '').trim().toUpperCase()),
      ),
      purchaseSummary: rawPipelineData.purchaseSummary.filter((it) =>
        colorSkuSet.has(String(it.sku || '').trim().toUpperCase()),
      ),
    };
  }, [rawPipelineData, mode, effectiveTarget?.colorSkus, pipelineVersion]);

  // 徽标条数统计（海外在途流水批次联动当前国家筛选，与在途明细面板「全部批次」保持完全一致的单一真相源）
  const inTransitCount = useMemo(() => {
    if (!pipelineData?.inTransit) return 0;
    const rawLen = filterInTransitItems(pipelineData.inTransit, activeCountry).length;
    if (mode === 'sku' || rawLen === 0) return rawLen;
    return aggregateInTransitBatches(
      filterInTransitItems(pipelineData.inTransit, activeCountry),
      mode,
    ).length;
  }, [pipelineData?.inTransit, activeCountry, mode]);
  const purchaseCount = useMemo(() => {
    const list = pipelineData?.purchaseDetails || [];
    if (mode === 'sku' || list.length === 0) return list.length;
    return aggregatePurchaseDetailBatches(list, mode).length;
  }, [pipelineData?.purchaseDetails, mode]);

  // 工厂待发占用数 (来自采购表5A汇总；全部缺失保留 null 避免误示为 0)
  const toShippedQty = useMemo(() => {
    const summaries = pipelineData?.purchaseSummary;
    if (!summaries || summaries.length === 0) {
      return null;
    }
    let total = 0;
    let known = 0;
    for (const curr of summaries) {
      const parsed = parseOptionalFiniteNumber(curr.factoryOccupied);
      if (parsed !== null) {
        total += parsed;
        known += 1;
      }
    }
    return known > 0 ? total : null;
  }, [pipelineData?.purchaseSummary]);

  // 聚合采购汇总卡片数据（支持单行或多行加总；各字段全空时保留 null 以展示“待核”）
  const purchaseSummaryItem = useMemo<Table5APurchaseSummaryItem | null>(() => {
    const summaries = pipelineData?.purchaseSummary || [];
    if (summaries.length === 0) return null;
    if (summaries.length === 1) return summaries[0];
    const sumField = (
      pick: (item: Table5APurchaseSummaryItem) => number | null | undefined,
    ): number | null => {
      let total = 0;
      let known = 0;
      for (const item of summaries) {
        const parsed = parseOptionalFiniteNumber(pick(item));
        if (parsed !== null) {
          total += parsed;
          known += 1;
        }
      }
      return known > 0 ? total : null;
    };
    return {
      sku:
        mode === 'sku'
          ? skuCode
          : effectiveTarget?.spuCode || skuCode,
      spu: effectiveTarget?.spuCode || null,
      inProduction: sumField((c) => c.inProduction),
      passedAwaiting: sumField((c) => c.passedAwaiting),
      productionAwaiting: sumField((c) => c.productionAwaiting),
      factoryOccupied: sumField((c) => c.factoryOccupied),
      factoryUsable: sumField((c) => c.factoryUsable),
      preDeductedPassed: sumField((c) => c.preDeductedPassed),
      preDeductedInTransit: sumField((c) => c.preDeductedInTransit),
      snapshotDate: summaries[0]?.snapshotDate || null,
    };
  }, [pipelineData?.purchaseSummary, mode, skuCode, effectiveTarget?.spuCode]);

  // 表2 直接录入的海外在途 (按选中国家或汇总)
  const table2OverseasTransit = useMemo(() => {
    if (!effectiveItem?.cells) return 0;
    if (activeCountry === 'summary') {
      return Number(effectiveItem.cells.allocatedInTransit) || 0;
    }
    const countryFieldMap: Record<CountryScope, string> = {
      summary: 'allocatedInTransit',
      thai: 'thaiOverseasInTransit',
      philippines: 'philippinesOverseasInTransit',
      indonesia: 'idnOverseasInTransit',
      malaysia: 'malaysiaOverseasInTransit',
      vietnam: 'vietnamOverseasInTransit',
    };
    const field = countryFieldMap[activeCountry];
    return field ? Number(effectiveItem.cells[field]) || 0 : 0;
  }, [effectiveItem?.cells, activeCountry]);

  // 宽度拖拽状态
  const [dockWidth, setDockWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_WIDTH);
      if (saved) {
        const val = parseInt(saved, 10);
        if (val >= MIN_WIDTH && val <= MAX_WIDTH) return val;
      }
    } catch {
      // ignore localStorage errors
    }
    return DEFAULT_WIDTH;
  });
  const lastWidthRef = useRef<number>(dockWidth);
  useEffect(() => {
    lastWidthRef.current = dockWidth;
  }, [dockWidth]);

  // 颜色胶囊条横向平滑滚动与居中控制
  const colorBarRef = useRef<HTMLDivElement | null>(null);
  const activeColorPillRef = useRef<HTMLButtonElement | null>(null);

  // 子 Tab 选项卡横向滚动与自动居中控制
  const tabsContainerRef = useRef<HTMLDivElement | null>(null);
  const activeTabBtnRef = useRef<HTMLButtonElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  // 当选中的颜色或模式发生变化时，自动平滑滚动让 active 的颜色胶囊居中进入视野，防止超出屏幕被截断
  useEffect(() => {
    const container = colorBarRef.current;
    const activePill = activeColorPillRef.current;
    if (!container || !activePill) return;
    const rafId = requestAnimationFrame(() => {
      centerHorizontalItem(container, activePill, 'smooth');
    });
    return () => cancelAnimationFrame(rafId);
  }, [effectiveTarget?.colorKey, effectiveTarget?.colorName, mode]);

  useEffect(() => {
    const container = colorBarRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const resizeObserver = new ResizeObserver(() => {
      if (activeColorPillRef.current) {
        centerHorizontalItem(container, activeColorPillRef.current, 'auto');
      }
    });
    resizeObserver.observe(container);
    return () => resizeObserver.disconnect();
  }, [dockWidth, effectiveTarget?.allSpuColors?.length]);

  // 支持在颜色条内直接使用鼠标普通垂直滚轮进行水平平滑滚动
  const handleColorBarWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const el = colorBarRef.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.stopPropagation();
      el.scrollLeft += e.deltaY;
    }
  }, []);

  const handleColorPillClick = useCallback(
    (colorSummary: import('./types').SpuColorSummary) => {
      const currentColorKey =
        effectiveTarget?.colorKey ||
        String(effectiveTarget?.item?.cells?.color || '');
      const currentColorName =
        effectiveTarget?.colorName ||
        String(effectiveTarget?.item?.cells?.color || '');
      const isSameColor =
        currentColorKey === colorSummary.key ||
        currentColorName === colorSummary.name ||
        (currentColorKey && colorSummary.key.endsWith(`_${currentColorKey}`));

      // 核心体验优化：若处于单品 SKU 模式且再次点击当前所属颜色，明确升格切换为 color 模式 (该颜色全尺码汇总)
      if (mode === 'sku' && isSameColor) {
        if (onSelectColorKey) {
          setInternalTargetOverride(null);
          onSelectColorKey(colorSummary.key, 'color');
        } else if (effectiveTarget) {
          setInternalTargetOverride({
            mode: 'color',
            spuCode: effectiveTarget.spuCode,
            spuName: effectiveTarget.spuName,
            spuImage: effectiveTarget.spuImage,
            colorKey: colorSummary.key,
            colorName: colorSummary.name,
            colorImage: colorSummary.image,
            colorSkus: colorSummary.skus,
            allSpuColors: effectiveTarget.allSpuColors,
            spuSkus: effectiveTarget.spuSkus,
          });
        }
        return;
      }

      if (onSelectColorKey) {
        setInternalTargetOverride(null);
        onSelectColorKey(colorSummary.key);
      }
      if (!onSelectColorKey && effectiveTarget) {
        if (effectiveTarget.mode === 'sku') {
          const currentSize = String(effectiveTarget.item?.cells?.size || '');
          const targetItem =
            (currentSize
              ? colorSummary.skus.find((s) => String(s.cells?.size || '') === currentSize)
              : undefined) || colorSummary.skus[0];
          setInternalTargetOverride({
            mode: 'sku',
            item: targetItem || null,
            spuCode: effectiveTarget.spuCode,
            spuName: effectiveTarget.spuName,
            spuImage: effectiveTarget.spuImage,
            colorKey: colorSummary.key,
            colorName: colorSummary.name,
            colorImage: colorSummary.image,
            colorSkus: colorSummary.skus,
            allSpuColors: effectiveTarget.allSpuColors,
            spuSkus: effectiveTarget.spuSkus,
          });
        } else {
          setInternalTargetOverride({
            mode: 'color',
            spuCode: effectiveTarget.spuCode,
            spuName: effectiveTarget.spuName,
            spuImage: effectiveTarget.spuImage,
            colorKey: colorSummary.key,
            colorName: colorSummary.name,
            colorImage: colorSummary.image,
            colorSkus: colorSummary.skus,
            allSpuColors: effectiveTarget.allSpuColors,
          });
        }
      }
    },
    [onSelectColorKey, effectiveTarget, mode],
  );

  const handleSpuPillClick = useCallback(() => {
    if (onSelectSpuMode) {
      setInternalTargetOverride(null);
      onSelectSpuMode();
      return;
    }
    if (effectiveTarget) {
      const allSkus =
        effectiveTarget.allSpuColors?.flatMap((c) => c.skus) ||
        effectiveTarget.spuSkus ||
        [];
      setInternalTargetOverride({
        mode: 'spu',
        spuCode: effectiveTarget.spuCode,
        spuName: effectiveTarget.spuName,
        spuImage: effectiveTarget.spuImage,
        spuSkus: allSkus,
        allSpuColors: effectiveTarget.allSpuColors,
      });
    }
  }, [onSelectSpuMode, effectiveTarget]);

  const handleDrilldownColor = useCallback(
    (targetColorName: string) => {
      if (!effectiveTarget) return;
      const matchedColor = effectiveTarget.allSpuColors?.find(
        (c) => c.name === targetColorName || c.key === targetColorName,
      );
      if (onSelectColorKey && matchedColor) {
        setInternalTargetOverride(null);
        onSelectColorKey(matchedColor.key, 'color');
        return;
      }
      const spuPool =
        effectiveTarget.spuSkus ??
        effectiveTarget.allSpuColors?.flatMap((c) => c.skus) ??
        rows;
      const colorSkus =
        matchedColor?.skus ??
        spuPool.filter(
          (it) =>
            String(it.cells?.appSpu || '').trim() === effectiveTarget.spuCode &&
            String(it.cells?.color || '').trim() === targetColorName,
        );
      setInternalTargetOverride({
        mode: 'color',
        spuCode: effectiveTarget.spuCode,
        spuName: effectiveTarget.spuName,
        spuImage: effectiveTarget.spuImage,
        colorKey: matchedColor?.key ?? targetColorName,
        colorName: matchedColor?.name ?? targetColorName,
        colorImage:
          matchedColor?.image ?? String(colorSkus[0]?.cells?.image || ''),
        colorSkus,
        spuSkus: effectiveTarget.spuSkus ?? spuPool,
        allSpuColors: effectiveTarget.allSpuColors,
      });
    },
    [effectiveTarget, onSelectColorKey, rows],
  );

  const handleDrilldownSku = useCallback(
    (targetSkuCode: string) => {
      if (!effectiveTarget) return;
      const normalized = targetSkuCode.trim().toUpperCase();
      const searchPool = [
        ...targetItems,
        ...(effectiveTarget.spuSkus ?? []),
        ...(effectiveTarget.allSpuColors?.flatMap((c) => c.skus) ?? []),
        ...rows,
      ];
      let matchedItem = searchPool.find(
        (it) =>
          String(it.cells?.skuCode || it.cells?.sku || it.id || '')
            .trim()
            .toUpperCase() === normalized,
      );
      if (!matchedItem) {
        const snapRow = resolvedReplenishmentSnapshot?.rows.find(
          (r) => r.sku.trim().toUpperCase() === normalized,
        );
        if (!snapRow) return;
        matchedItem = {
          id: snapRow.sku,
          cells: {
            skuCode: snapRow.sku,
            appSpu: snapRow.styleCode,
            color: snapRow.color,
            size: snapRow.size,
            category: snapRow.category,
          },
        };
      }
      const matchedColorName = String(
        matchedItem.cells?.color || effectiveTarget.colorName || '',
      );
      const matchedColor = effectiveTarget.allSpuColors?.find(
        (c) => c.name === matchedColorName || c.key === effectiveTarget.colorKey,
      );
      setInternalTargetOverride({
        mode: 'sku',
        item: matchedItem,
        spuCode: effectiveTarget.spuCode,
        spuName: effectiveTarget.spuName,
        spuImage: effectiveTarget.spuImage,
        colorKey: matchedColor?.key ?? effectiveTarget.colorKey,
        colorName: matchedColor?.name ?? matchedColorName,
        colorImage:
          matchedColor?.image ??
          String(matchedItem.cells?.image || effectiveTarget.colorImage || ''),
        colorSkus: matchedColor?.skus ?? effectiveTarget.colorSkus,
        spuSkus: effectiveTarget.spuSkus,
        allSpuColors: effectiveTarget.allSpuColors,
      });
    },
    [effectiveTarget, targetItems, rows, resolvedReplenishmentSnapshot],
  );

  const checkTabsScroll = useCallback(() => {
    const el = tabsContainerRef.current;
    if (!el) return;
    const hasScrollLeft = el.scrollLeft > 2;
    const hasScrollRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setCanScrollLeft(hasScrollLeft);
    setCanScrollRight(hasScrollRight);
  }, []);

  useEffect(() => {
    checkTabsScroll();
    const el = tabsContainerRef.current;
    if (!el) return;
    el.addEventListener('scroll', checkTabsScroll, { passive: true });
    window.addEventListener('resize', checkTabsScroll);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            checkTabsScroll();
            if (activeTabBtnRef.current) {
              centerActiveTabInContainer(el, activeTabBtnRef.current, 'auto');
            }
          })
        : null;
    resizeObserver?.observe(el);
    return () => {
      el.removeEventListener('scroll', checkTabsScroll);
      window.removeEventListener('resize', checkTabsScroll);
      resizeObserver?.disconnect();
    };
  }, [checkTabsScroll, dockWidth]);

  // 当选中的子 Tab 切换或异步徽标变宽时，自动平滑居中滚入视口并刷新边缘可滚提示
  useEffect(() => {
    const container = tabsContainerRef.current;
    const activeBtn = activeTabBtnRef.current;
    if (!container || !activeBtn) return;
    const rafId = requestAnimationFrame(() => {
      centerActiveTabInContainer(container, activeBtn, 'smooth');
      checkTabsScroll();
    });
    return () => cancelAnimationFrame(rafId);
  }, [
    activeTab,
    hideDecisionTab,
    mode,
    activeCountry,
    loadingPipeline,
    inTransitCount,
    purchaseCount,
    v9TabDecision.orderQuantity,
    rawVisibleFieldCount,
    checkTabsScroll,
  ]);

  // 支持在 Tab 栏内直接使用普通垂直滚轮进行水平滑动
  const handleTabsWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const el = tabsContainerRef.current;
    if (!el) return;
    if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.stopPropagation();
      el.scrollLeft += e.deltaY;
    }
  }, []);

  const embedded = isEmbedded || Boolean(className);
  const [isDragging, setIsDragging] = useState(false);
  const [isSmallScreen, setIsSmallScreen] = useState(() =>
    typeof window !== 'undefined' ? !embedded && window.innerWidth < 1024 : false,
  );

  // 监听窗口尺寸变化
  useEffect(() => {
    let rafId: number | null = null;
    const handleResize = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        const next = !embedded && window.innerWidth < 1024;
        setIsSmallScreen((prev) => (prev === next ? prev : next));
      });
    };
    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
    };
  }, [embedded]);

  // 当外部 item 变化时，关闭大图预览
  useEffect(() => {
    closeImagePreview();
  }, [effectiveItem?.id, closeImagePreview]);

  // 同步主看板国家变化，同时清除上一国家的固定公式卡片
  useEffect(() => {
    setActiveCountry(countryScope);
    setPinnedFormula(null);
  }, [countryScope]);

  // 维度切换（含同国家全局筛选触发的 sku -> color/spu 降级）时同步重置固定公式卡片
  useEffect(() => {
    setPinnedFormula(null);
  }, [effectiveTarget?.mode, effectiveItem?.id]);

  // 全局键盘快捷键 (ESC / ↑ / ↓ / J / K)
  useEffect(() => {
    if (!effectiveItem) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement;
      if (
        targetEl &&
        (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA')
      ) {
        if (e.key === 'Escape') {
          targetEl.blur();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (onClose) {
          onClose();
        }
      } else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        onNavigateSku?.(-1);
      } else if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        onNavigateSku?.(1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [effectiveItem, onClose, onNavigateSku]);

  // 拖拽手柄逻辑
  const startDragging = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setIsDragging(true);

      const startX = e.clientX;
      const startWidth = dockWidth;

      const onMouseMove = (moveEvent: MouseEvent) => {
        const delta = scalePointerDelta(startX - moveEvent.clientX);
        const newWidth = Math.min(
          MAX_WIDTH,
          Math.max(MIN_WIDTH, startWidth + delta),
        );
        lastWidthRef.current = newWidth;
        setDockWidth(newWidth);
      };

      const onMouseUp = () => {
        setIsDragging(false);
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        try {
          localStorage.setItem(STORAGE_KEY_WIDTH, String(lastWidthRef.current));
        } catch {
          // ignore
        }
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [dockWidth],
  );

  // 计算当前 SKU 在所属颜色各尺码列表中的序列与上一/下一尺码（用于快速尺码导航与消除箭头歧义）
  const skuPool = useMemo(() => {
    return (
      effectiveTarget?.colorSkus ||
      (effectiveTarget?.item ? [effectiveTarget.item] : [])
    );
  }, [effectiveTarget?.colorSkus, effectiveTarget?.item]);

  const currentSkuIndex = useMemo(() => {
    if (!skuPool || skuPool.length === 0) return -1;
    const targetCode = String(
      decisionRow?.identity.sku || effectiveItem?.cells.skuCode || '',
    );
    const targetSize = String(
      decisionRow?.identity.size || effectiveItem?.cells.size || '',
    );
    return skuPool.findIndex(
      (s) =>
        String(s.cells?.skuCode || s.cells?.sku || s.id) === targetCode ||
        (targetSize && String(s.cells?.size || '') === targetSize),
    );
  }, [skuPool, decisionRow?.identity.sku, decisionRow?.identity.size, effectiveItem]);

  if (!effectiveTarget || !effectiveItem) {
    return (
      <aside className={`sku-decision-dock sku-dock-empty ${className}`}>
        <div className="sku-dock-empty-msg text-muted">
          <span>{t('请在主表中选择一个项目查看决策详情', 'Select an item from the board to inspect details')}</span>
        </div>
      </aside>
    );
  }

  const cells = effectiveItem.cells;
  const rawSpu = String(
    effectiveTarget.spuCode || decisionRow?.identity.spu || cells.appSpu || '—',
  );
  const spu = rawSpu === '—' ? '—' : formatDisplayStyleCode(rawSpu) || rawSpu;
  const color = String(
    effectiveTarget.colorName ||
      effectiveTarget.colorKey ||
      decisionRow?.identity.color ||
      cells.color ||
      '—',
  );
  const displayColor =
    color === '—' ? '—' : color === '默认颜色' ? t('默认颜色', 'Default Color') : td(color);
  const rawSize = String(decisionRow?.identity.size || cells.size || '—');
  const size =
    rawSize === '—'
      ? '—'
      : tf('{size} 码', 'Size {size}', { size: rawSize.replace(/码$/, '') });
  const category = String(cells.category || '');
  const displayCategory = category ? td(category) : '';

  const image =
    mode === 'spu'
      ? effectiveTarget.spuImage || String(cells.image || '')
      : mode === 'color'
        ? effectiveTarget.colorImage || String(cells.image || '')
        : String(decisionRow?.identity.imageUrl ?? cells.image ?? '');

  const rawDisplaySku = String(decisionRow?.identity.sku || cells.skuCode || '—');
  const displayTitle =
    mode === 'spu'
      ? spu
      : mode === 'color'
        ? `${spu} · ${displayColor}`
        : rawDisplaySku === '—'
          ? '—'
          : formatDisplaySkuCode(rawDisplaySku) || rawDisplaySku;

  // 计算颜色与 SKU 数量 (用于 SPU/Color 模式身份标签展示)
  const spuColorsCount =
    (effectiveTarget.allSpuColors && effectiveTarget.allSpuColors.length > 0
      ? effectiveTarget.allSpuColors.length
      : new Set(
          (effectiveTarget.spuSkus || [])
            .map((s) => s.cells?.color)
            .filter(Boolean),
        ).size) || 1;

  const skusCount =
    mode === 'spu'
      ? effectiveTarget.spuSkus?.length || 1
      : mode === 'color'
        ? effectiveTarget.colorSkus?.length || 1
        : 1;

  const totalSkuCount = skuPool.length;
  const currentSkuPos = currentSkuIndex >= 0 ? currentSkuIndex + 1 : 1;

  const prevSkuItem =
    currentSkuIndex > 0 ? skuPool[currentSkuIndex - 1] : skuPool[skuPool.length - 1];
  const nextSkuItem =
    currentSkuIndex >= 0 && currentSkuIndex < skuPool.length - 1
      ? skuPool[currentSkuIndex + 1]
      : skuPool[0];

  const prevSizeLabel = prevSkuItem?.cells?.size
    ? tf('{size} 码', 'Size {size}', { size: String(prevSkuItem.cells.size).replace(/码$/, '') })
    : t('上一尺码', 'Prev Size');
  const nextSizeLabel = nextSkuItem?.cells?.size
    ? tf('{size} 码', 'Size {size}', { size: String(nextSkuItem.cells.size).replace(/码$/, '') })
    : t('下一尺码', 'Next Size');

  const actualWidth = embedded ? '100%' : dockWidth + 'px';

  return (
    <aside
      className={`sku-decision-dock ${isSmallScreen ? 'is-overlay-mode' : 'is-split-mode'} ${isDragging ? 'is-resizing' : ''} ${className}`}
      style={{ width: actualWidth }}
      aria-label={tf('{title} 决策详情', '{title} Decision Details', { title: displayTitle })}
    >
      {/* 拖拽手柄 (仅在宽屏挤压模式且非内嵌抽屉下展示) */}
      {!isSmallScreen && !embedded && (
        <div
          className="sku-dock-resize-handle"
          onMouseDown={startDragging}
          title={t('左右拖动调整宽度', 'Drag horizontally to resize')}
        >
          <div className="resize-handle-bar" />
        </div>
      )}

      {/* 固定顶部头部区域 */}
      <div className="sku-dock-header">
        {/* 1. 5国微胶囊导航 + 控制群 */}
        <SkuCountryCapsuleNav
          activeCountry={activeCountry}
          onChangeCountry={(c) => {
            setActiveCountry(c);
            setPinnedFormula(null);
          }}
          onClose={onClose}
        />

        {/* 身份紧凑栏 */}
        <div className="sku-dock-identity">
          <div className="identity-img-box">
            {image ? (
              <button
                type="button"
                className="identity-img-btn"
                onClick={() =>
                  openImagePreview(image, tf('{title} 大图', '{title} Preview', { title: displayTitle }))
                }
                title={t('点击查看大图', 'Click to preview')}
              >
                <SpuCardImage
                  src={image}
                  alt={displayTitle}
                  size="thumb"
                  eager
                  className="w-full h-full object-cover"
                />
              </button>
            ) : (
              <div className="identity-img-placeholder font-mono">IMG</div>
            )}
          </div>

          <div className="identity-info-box">
            <div className="identity-title-row">
              <div className="sku-title-group">
                <strong
                  className="sku-code font-mono select-all"
                  title={
                    mode === 'spu'
                      ? t('SPU 款号 (单击全选)', 'SPU Code (click to select all)')
                      : mode === 'color'
                        ? t('颜色组 (单击全选)', 'Color Group (click to select all)')
                        : t('SKU 编码 (单击全选)', 'SKU Code (click to select all)')
                  }
                >
                  {displayTitle}
                </strong>
                <span
                  className={`sku-tag-mode-badge ${
                    mode === 'spu'
                      ? 'spu-badge'
                      : mode === 'color'
                        ? 'color-badge'
                        : 'sku-badge'
                  }`}
                >
                  {mode === 'spu'
                    ? t('全款汇总', 'Style')
                    : mode === 'color'
                      ? t('颜色组', 'Color')
                      : t('单品 SKU', 'SKU')}
                </span>
              </div>

              {mode === 'sku' && onNavigateSku && totalSkuCount > 1 && (
                <div
                  className="sku-quick-nav"
                  role="group"
                  aria-label={t('同色各尺码快速切换', 'Switch size within color')}
                >
                  <button
                    type="button"
                    className="quick-nav-btn"
                    onClick={() => onNavigateSku(-1)}
                    title={tf('上一尺码: {size} (快捷键: ↑ / K)', 'Prev: {size} (↑ / K)', { size: prevSizeLabel })}
                    aria-label={tf('上一尺码 {size}', 'Previous {size}', { size: prevSizeLabel })}
                  >
                    <ChevronLeft size={12} />
                  </button>
                  <span
                    className="quick-nav-indicator font-mono"
                    title={tf('当前颜色共 {total} 个尺码，当前为第 {cur} 个 ({size})', 'Size {cur} of {total} in this color ({size})', {
                      total: totalSkuCount,
                      cur: currentSkuPos,
                      size,
                    })}
                  >
                    {tf('尺码 {cur}/{total}', 'Size {cur}/{total}', {
                      cur: currentSkuPos,
                      total: totalSkuCount,
                    })}
                  </span>
                  <button
                    type="button"
                    className="quick-nav-btn"
                    onClick={() => onNavigateSku(1)}
                    title={tf('下一尺码: {size} (快捷键: ↓ / J)', 'Next: {size} (↓ / J)', { size: nextSizeLabel })}
                    aria-label={tf('下一尺码 {size}', 'Next {size}', { size: nextSizeLabel })}
                  >
                    <ChevronRight size={12} />
                  </button>
                </div>
              )}
            </div>

            <div className="identity-tags">
              {mode === 'spu' ? (
                <>
                  <span
                    className="sku-tag font-mono select-all"
                    title={t('SPU 款号 (单击全选)', 'SPU Code (click to select)')}
                  >
                    {spu}
                  </span>
                  <span className="sku-tag-dot" />
                  <span className="sku-tag" title={t('全颜色汇总', 'All Colors')}>
                    {tf('{count} 个颜色', '{count} colors', { count: spuColorsCount })}
                  </span>
                  <span className="sku-tag-dot" />
                  <span className="sku-tag font-mono" title={t('SKU 汇总数', 'Total SKUs')}>
                    {tf('{count} 个 SKU', '{count} SKUs', { count: skusCount })}
                  </span>
                  {displayCategory && <span className="sku-tag-cat">{displayCategory}</span>}
                </>
              ) : mode === 'color' ? (
                <>
                  <span
                    className="sku-tag font-mono select-all"
                    title={t('SPU 款号 (单击全选)', 'SPU Code (click to select)')}
                  >
                    {spu}
                  </span>
                  <span className="sku-tag-dot" />
                  <span className="sku-tag select-all" title={t('颜色 (单击全选)', 'Color (click to select)')}>
                    {displayColor}
                  </span>
                  <span className="sku-tag-dot" />
                  <span className="sku-tag font-mono" title={t('SKU 汇总数', 'Total SKUs')}>
                    {tf('{count} 个 SKU', '{count} SKUs', { count: skusCount })}
                  </span>
                  {displayCategory && <span className="sku-tag-cat">{displayCategory}</span>}
                </>
              ) : (
                <>
                  <span
                    className="sku-tag font-mono select-all"
                    title={t('SPU 款号 (单击全选)', 'SPU Code (click to select)')}
                  >
                    {spu}
                  </span>
                  <span className="sku-tag-dot" />
                  <span className="sku-tag select-all" title={t('颜色 (单击全选)', 'Color (click to select)')}>
                    {displayColor}
                  </span>
                  <span className="sku-tag-dot" />
                  <span
                    className="sku-tag font-mono select-all"
                    title={t('尺码 (单击全选)', 'Size (click to select)')}
                  >
                    {size}
                  </span>
                  {displayCategory && <span className="sku-tag-cat">{displayCategory}</span>}
                </>
              )}
            </div>
          </div>
        </div>

        {/* 颜色/款维度快速切换条 (多颜色时展示，超出宽度支持平滑滚动并对齐选中色，无原生滚动条) */}
        {effectiveTarget.allSpuColors &&
          effectiveTarget.allSpuColors.length > 1 && (
            <div
              ref={colorBarRef}
              className="sku-dock-color-bar"
              role="tablist"
              aria-label={t('颜色与全款维度切换', 'Switch style / color scope')}
              onWheel={handleColorBarWheel}
            >
              <button
                ref={mode === 'spu' ? activeColorPillRef : undefined}
                type="button"
                className={`sku-dock-color-pill ${mode === 'spu' ? 'is-active is-spu-aggregate' : ''}`}
                onClick={handleSpuPillClick}
                title={t('查看全款汇总明细', 'View full-style summary')}
              >
                <Layers size={11} className="shrink-0" />
                <span>{t('全款汇总', 'All Colors')}</span>
              </button>
              {effectiveTarget.allSpuColors.map((c) => {
                const currentColorKey =
                  effectiveTarget.colorKey ||
                  String(effectiveTarget.item?.cells?.color || '');
                const currentColorName =
                  effectiveTarget.colorName ||
                  String(effectiveTarget.item?.cells?.color || '');
                const isMatchColor =
                  currentColorKey === c.key ||
                  currentColorName === c.name ||
                  (currentColorKey &&
                    c.key.endsWith(`_${currentColorKey}`));

                const isColorAggregateActive = mode === 'color' && isMatchColor;
                const isSkuColorActive = mode === 'sku' && isMatchColor;
                const isAnyActive = isColorAggregateActive || isSkuColorActive;
                const pillColorName =
                  c.name === '默认颜色' ? t('默认颜色', 'Default Color') : td(c.name);

                return (
                  <button
                    key={c.key}
                    ref={isAnyActive ? activeColorPillRef : undefined}
                    type="button"
                    className={`sku-dock-color-pill ${
                      isColorAggregateActive
                        ? 'is-active is-color-aggregate'
                        : isSkuColorActive
                          ? 'is-sku-parent-active'
                          : ''
                    }`}
                    onClick={() => handleColorPillClick(c)}
                    title={
                      isColorAggregateActive
                        ? tf('【{color}】当前处于颜色汇总维度 (展示全尺码聚合数据)', '[{color}] Color summary view (all sizes aggregated)', { color: pillColorName })
                        : isSkuColorActive
                          ? tf('【{color}】当前查看单品尺码，点击切换为该颜色全尺码汇总', '[{color}] Viewing single size — click to aggregate all sizes', { color: pillColorName })
                          : tf('切换至【{color}】颜色', 'Switch to {color}', { color: pillColorName })
                    }
                  >
                    {c.image ? (
                      <span className="sku-dock-color-pill-img inline-block overflow-hidden shrink-0">
                        <SpuCardImage
                          src={c.image}
                          alt={pillColorName}
                          size="thumb"
                          className="w-full h-full object-cover"
                        />
                      </span>
                    ) : (
                      <span className="sku-dock-color-pill-dot" />
                    )}
                    <span>{pillColorName}</span>
                  </button>
                );
              })}
            </div>
          )}

        {/* 2. 视图子 Tab（决策分析 -> 跨国对比 -> 海外在途 -> 采购生产 -> 四国补货 -> 底表数据） */}
        <div
          className={`sku-dock-sub-tabs-wrapper ${canScrollLeft ? 'can-scroll-left' : ''} ${canScrollRight ? 'can-scroll-right' : ''}`}
        >
          <div
            ref={tabsContainerRef}
            className="sku-dock-sub-tabs"
            role="tablist"
            onWheel={handleTabsWheel}
          >
            {!hideDecisionTab && (
              <button
                ref={activeTab === 'analysis' ? activeTabBtnRef : undefined}
                type="button"
                role="tab"
                aria-selected={activeTab === 'analysis'}
                className={`dock-tab-btn ${activeTab === 'analysis' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('analysis')}
                title={t('决策分析 (4大结构化业务卡片流与算法推演)', 'Decision Analysis (4 structured cards & formula breakdown)')}
              >
                <Layers size={13} className="dock-tab-icon" />
                <span className="dock-tab-label">{t('决策分析', 'Analysis')}</span>
              </button>
            )}
            <button
              ref={activeTab === 'compare' ? activeTabBtnRef : undefined}
              type="button"
              role="tab"
              aria-selected={activeTab === 'compare'}
              className={`dock-tab-btn ${activeTab === 'compare' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('compare')}
              title={t('跨国对比 (5国核心指标全景矩阵)', 'Cross-Site Comparison (5-site metric matrix)')}
            >
              <Globe size={13} className="dock-tab-icon" />
              <span className="dock-tab-label">{t('跨国对比', 'Compare')}</span>
            </button>
            <button
              ref={activeTab === 'in_transit' ? activeTabBtnRef : undefined}
              type="button"
              role="tab"
              aria-selected={activeTab === 'in_transit'}
              className={`dock-tab-btn ${activeTab === 'in_transit' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('in_transit')}
              title={
                loadingPipeline
                  ? t('海外在途明细 (正在加载...)', 'Overseas Transit Details (Loading...)')
                  : pipelineData
                  ? tf('海外在途明细 ({country}共 {count} 个物流批次)', 'Overseas Transit ({country}{count} shipments)', {
                      country:
                        activeCountry !== 'summary' && IN_TRANSIT_COUNTRY_NAME_MAP[activeCountry]
                          ? `${tc(IN_TRANSIT_COUNTRY_NAME_MAP[activeCountry])} · `
                          : '',
                      count: inTransitCount,
                    })
                  : t('海外在途明细', 'Overseas Transit Details')
              }
            >
              <Ship size={12} className="dock-tab-icon" />
              <span className="dock-tab-label">{t('海外在途', 'In-Transit')}</span>
              {loadingPipeline ? (
                <span className="dock-tab-badge font-mono is-loading" title={t('正在加载海外在途流水...', 'Loading overseas transit ledger...')}>
                  <Loader2 size={10} className="animate-spin inline-block shrink-0" />
                </span>
              ) : (
                <span className="dock-tab-badge font-mono">{pipelineData ? inTransitCount : '-'}</span>
              )}
            </button>
            <button
              ref={activeTab === 'purchase' ? activeTabBtnRef : undefined}
              type="button"
              role="tab"
              aria-selected={activeTab === 'purchase'}
              className={`dock-tab-btn ${activeTab === 'purchase' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('purchase')}
              title={
                loadingPipeline
                  ? t('采购生产与原始采购流水（流水正在加载）', 'Purchase & Production Ledger (Loading...)')
                  : pipelineData
                    ? tf('采购生产与原始采购流水（共 {count} 笔订单）', 'Purchase & Production Ledger ({count} orders)', { count: purchaseCount })
                    : t('采购生产与原始采购流水', 'Purchase & Production Ledger')
              }
            >
              <Factory size={12} className="dock-tab-icon" />
              <span className="dock-tab-label">{t('采购生产', 'Purchase')}</span>
              {loadingPipeline ? (
                <span className="dock-tab-badge font-mono is-loading" title={t('正在加载采购生产流水...', 'Loading purchase ledger...')}>
                  <Loader2 size={10} className="animate-spin inline-block shrink-0" />
                </span>
              ) : (
                <span className="dock-tab-badge font-mono" title={t('原始采购订单笔数', 'Raw purchase order count')}>
                  {pipelineData ? tf('{count}笔', '{count}', { count: purchaseCount }) : '-'}
                </span>
              )}
            </button>
            <button
              ref={activeTab === 'replenishment' ? activeTabBtnRef : undefined}
              type="button"
              role="tab"
              aria-selected={activeTab === 'replenishment'}
              className={`dock-tab-btn ${activeTab === 'replenishment' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('replenishment')}
              title={
                v9TabDecision.supported && v9TabDecision.ready
                  ? tf('四国补货（建议下单 {qty} 双 · {status}）', '4-Site Replenishment (Order {qty} prs · {status})', {
                      qty: nf(v9TabDecision.orderQuantity),
                      status: td(v9TabDecision.primaryStatus),
                    })
                  : t('四国补货（款/色/码双轨模拟与补货计划）', '4-Site Replenishment (Style/Color/SKU Dual-Track Plan)')
              }
            >
              <PackageCheck size={12} className="dock-tab-icon" />
              <span className="dock-tab-label">{t('四国补货', '4-Site Plan')}</span>
              <span
                className={`dock-tab-badge font-mono ${
                  v9TabDecision.ready && v9TabDecision.orderQuantity > 0
                    ? 'is-order'
                    : v9TabDecision.ready && v9TabDecision.warnings.length > 0
                      ? 'is-warn'
                      : ''
                }`}
              >
                {!v9TabDecision.supported || !v9TabDecision.ready
                  ? '-'
                  : v9TabDecision.orderQuantity > 0
                    ? `+${nf(Math.round(v9TabDecision.orderQuantity))}`
                    : v9TabDecision.warnings.length > 0
                      ? tf('{count}警', '{count}A', { count: v9TabDecision.warnings.length })
                      : '0'}
              </span>
            </button>
            <button
              ref={activeTab === 'raw' ? activeTabBtnRef : undefined}
              type="button"
              role="tab"
              aria-selected={activeTab === 'raw'}
              className={`dock-tab-btn ${activeTab === 'raw' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('raw')}
              title={tf('底表原数据 (共 {count} 个当前可见字段)', 'Raw Table Fields ({count} visible)', { count: rawVisibleFieldCount })}
            >
              <Table size={12} className="dock-tab-icon" />
              <span className="dock-tab-label">{t('底表数据', 'Raw Data')}</span>
              <span className="dock-tab-badge font-mono">{rawVisibleFieldCount}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 3. 滚动主体内容区 */}
      <div className="sku-dock-scroll-body">
        {showPipelineError && (
          <div role="alert" className="p-6 text-muted-foreground">
            <p>
              {pipelineError.message
                ? td(pipelineError.message)
                : pipelineError.stale
                  ? t('当前快照的明细已失效。可切换到最新快照后读取。', 'Pipeline details for this snapshot have expired. Switch to the latest snapshot.')
                  : t('当前快照的明细读取失败，请重试。', 'Failed to read pipeline details for this snapshot. Please retry.')}
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              {sessionIssue && recoveryAction && (
                <button
                  type="button"
                  className="text-primary underline"
                  onClick={() => openInventorySessionRecovery(sessionIssue)}
                >
                  {td(recoveryAction.label)}
                </button>
              )}
              {pipelineError.kind !== 'forbidden' && (
                <button type="button" className="text-primary underline" onClick={() => setPipelineRetry((value) => value + 1)}>
                  {sessionIssue ? t('恢复后重新读取', 'Reload after recovery') : t('重新读取', 'Retry')}
                </button>
              )}
            </div>
          </div>
        )}
        {showPipelineError && !pipelineData ? null : activeTab === 'compare' ? (
          <SkuCountryMatrixTable
            item={effectiveItem}
            mode={mode}
            items={targetItems}
            colorContext={colorContext}
          />
        ) : activeTab === 'in_transit' ? (
          <SkuInTransitTab
            skuCode={mode === 'sku' ? displayTitle : spu}
            inTransitItems={pipelineData?.inTransit || []}
            countryScope={activeCountry}
            loading={loadingPipeline}
            toShippedQty={toShippedQty}
            table2OverseasInTransit={table2OverseasTransit}
            mode={mode}
            skuItems={
              mode === 'spu'
                ? effectiveTarget.spuSkus ??
                  effectiveTarget.allSpuColors?.flatMap((c) => c.skus) ??
                  rows
                : mode === 'color'
                  ? effectiveTarget.colorSkus ?? rows
                  : [effectiveItem]
            }
            allSpuColors={
              effectiveTarget.allSpuColors ?? colorContext?.allSpuColors
            }
            fallbackColorName={color !== '—' ? color : undefined}
          />
        ) : activeTab === 'purchase' ? (
          <SkuPurchaseDetailTab
            skuCode={mode === 'sku' ? displayTitle : spu}
            purchaseSummary={purchaseSummaryItem}
            purchaseSummaryList={pipelineData?.purchaseSummary || []}
            purchaseDetails={pipelineData?.purchaseDetails || []}
            loading={loadingPipeline}
            deliveryTrackingHref={deliveryTrackingHref}
            mode={mode}
            skuItems={
              mode === 'spu'
                ? effectiveTarget.spuSkus ??
                  effectiveTarget.allSpuColors?.flatMap((c) => c.skus) ??
                  rows
                : mode === 'color'
                  ? effectiveTarget.colorSkus ?? rows
                  : [effectiveItem]
            }
            allSpuColors={
              effectiveTarget.allSpuColors ?? colorContext?.allSpuColors
            }
            fallbackColorName={color !== '—' ? color : undefined}
          />
        ) : activeTab === 'replenishment' ? (
          !resolvedReplenishmentSnapshot && replenishmentLoading ? (
            <div style={{ padding: 24, textAlign: 'center', fontSize: 13 }}>
              <Loader2 size={18} className="animate-spin" style={{ display: 'inline-block', marginRight: 8 }} />
              {t('正在按需加载四国补货计算详情…', 'Loading 4-site replenishment calculations...')}
            </div>
          ) : !resolvedReplenishmentSnapshot && replenishmentError ? (
            <div style={{ padding: 24, textAlign: 'center', fontSize: 13 }}>
              <p style={{ marginBottom: 10 }}>{td(replenishmentError)}</p>
              {ensureReplenishment && (
                <button
                  type="button"
                  className="hud-btn hud-btn-ghost"
                  onClick={() => void ensureReplenishment({ force: true })}
                >
                  {t('重试加载四国补货', 'Retry Loading Replenishment')}
                </button>
              )}
            </div>
          ) : (
            <SkuFourCountryReplenishmentTab
              snapshot={resolvedReplenishmentSnapshot}
              mode={mode}
              activeCountry={activeCountry}
              spuCode={spu !== '—' ? spu : effectiveTarget.spuCode}
              colorName={color !== '—' ? color : undefined}
              skuCode={mode === 'sku' ? skuCode : undefined}
              targetItems={targetItems}
              effectiveCells={effectiveItem.cells}
              snapshotVersion={pipelineVersion}
              replenishmentHref={replenishmentHref}
              onSelectCountry={(scope) => {
                setActiveCountry(scope);
                setPinnedFormula(null);
              }}
              onSelectColor={handleDrilldownColor}
              onSelectSku={handleDrilldownSku}
            />
          )
        ) : activeTab === 'raw' ? (
          <SkuRawDataInspector
            item={effectiveItem}
            rows={rows}
            countryScope={activeCountry}
            configs={configs}
            decisionRow={mode === 'sku' ? decisionRow : undefined}
          />
        ) : (
          <SkuDecisionSectionCards
            mode={mode}
            item={effectiveItem}
            rows={rows}
            countryScope={activeCountry}
            configs={configs}
            decisionRow={mode === 'sku' ? decisionRow : undefined}
            pinnedFormula={pinnedFormula}
            onPinFormula={setPinnedFormula}
          />
        )}
      </div>

      {/* 图片全屏大图模态框 */}
      <ImagePreviewModal image={activeImage} onClose={closeImagePreview} />
    </aside>
  );
};

export default SkuDecisionDock;
