import { Suspense, memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { DashboardErrorFallback } from '@/components/ui/DashboardErrorFallback';
import { useLocale } from '@/i18n';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import Layout from './components/Layout';
import NotFound from './pages/NotFound/NotFound';
import {
  DailyInventoryProvider,
  useDailyInventoryCoreData,
  useDailyInventorySnapshotProgress,
  useDailyInventoryTransition,
} from './pages/DailyInventory/DailyInventoryProvider';
import { useFrozenWhenInactive } from './hooks/use-frozen-when-inactive';
import { DailyInventoryLayout } from './pages/DailyInventory/DailyInventoryLayout';
import { useSkuFocus } from './pages/DailyInventory/SkuFocusContext';
import {
  getPipelineSnapshotVersion,
  subscribePipelineSnapshotVersion,
} from './pages/DailyInventory/pipeline-details-service';
import {
  SpuOperationsPage,
  loadHomePage,
  HomePage,
  SpuHierarchyPage,
  RankingsPage,
  FourCountryReplenishmentPage,
  DeliveryTrackingPage,
  ReplenishmentWorkflowPage,
  RawDataPage,
  HistoryBaseSalesPage,
  TargetMonthlyConfigPage,
  StyleColorPositionConfigPage,
  ReorderAllocationConfigPage,
  InventoryAdminPage,
} from './routes/inventory-page-loaders';
import {
  MAX_KEEP_ALIVE_ROUTES,
  updateKeepAliveRouteOrder,
} from './routes/route-keep-alive-lru';
import { LoadingState, OfflineState, PageChunkLoadingState, shouldBypassOfflineGuard } from './pages/DailyInventory/DailyInventoryStates';
import { PagePanel } from './components/business-ui/OperationalPage';
import { INVENTORY_ROUTES } from './routes/inventory-routes';


function SnapshotLoadingState() {
  const snapshotProgress = useDailyInventorySnapshotProgress();
  return <LoadingState progress={snapshotProgress} />;
}


const PageErrorBoundary = ({
  children,
  pageName,
}: {
  children: React.ReactNode;
  pageName: string;
}) => {
  const { t, tf } = useLocale();
  return (
    <ErrorBoundary
      fallbackRender={({ error, resetErrorBoundary }) => (
        <DashboardErrorFallback
          error={error}
          resetErrorBoundary={resetErrorBoundary}
          title={tf('{pageName}加载遇到异常', 'Failed to load {pageName}', { pageName })}
          subtitle={t(
            '该功能模块遇到未捕获错误。你可以点击下方按钮重试当前模块，或切换至其他页面。',
            'This module encountered an unexpected error. You can retry or switch to another page.',
          )}
          isRoot={false}
        />
      )}
    >
      {children}
    </ErrorBoundary>
  );
};

// 路由组件包装器，负责从顶层数据总线提取并按需透传标准化数据
const SpuOperationsRoute = memo(({ isActive = true }: { isActive?: boolean }) => {
  const { t } = useLocale();
  const { filteredItems, allSheet, deferredCountryScope, configs, filteredDecisionRowsByLegacyId } = useDailyInventoryCoreData();
  const { globalFilter, handleGlobalFilterChange } = useDailyInventoryTransition();
  const frozenRows = useFrozenWhenInactive(filteredItems, isActive);
  const frozenAllSheetItems = useFrozenWhenInactive(allSheet?.items, isActive);
  const frozenScope = useFrozenWhenInactive(deferredCountryScope, isActive);
  const frozenConfigs = useFrozenWhenInactive(configs, isActive);
  const frozenDecisions = useFrozenWhenInactive(filteredDecisionRowsByLegacyId, isActive);
  const showAllSkus = useCallback(
    () => handleGlobalFilterChange({ ...globalFilter, onlyActiveSku: false }),
    [globalFilter, handleGlobalFilterChange],
  );
  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('库销看板', 'Inventory HUD')} />}>
      <SpuOperationsPage
        rows={frozenRows}
        countryScope={frozenScope}
        isActive={isActive}
        configs={frozenConfigs}
        decisionRowsByLegacyId={frozenDecisions}
        allSheetItems={frozenAllSheetItems}
        onlyActiveSku={globalFilter.onlyActiveSku}
        onShowAllSkus={showAllSkus}
      />
    </Suspense>
  );
});

const HomePageRoute = memo(({ isActive = true }: { isActive?: boolean }) => {
  const { t } = useLocale();
  const navigate = useNavigate();
  const { summary, countryStats, filteredItems, riskSkus, dataFreshness, deferredCountryScope, loadSheet } = useDailyInventoryCoreData();
  const frozenSummary = useFrozenWhenInactive(summary, isActive);
  const frozenStats = useFrozenWhenInactive(countryStats, isActive);
  const frozenRows = useFrozenWhenInactive(filteredItems, isActive);
  const frozenRisks = useFrozenWhenInactive(riskSkus, isActive);
  const frozenFreshness = useFrozenWhenInactive(dataFreshness, isActive);
  const frozenScope = useFrozenWhenInactive(deferredCountryScope, isActive);
  const openSheet = useCallback(() => loadSheet(false), [loadSheet]);
  const openRankings = useCallback(() => navigate(INVENTORY_ROUTES.rankings), [navigate]);
  if (!frozenSummary) return null;
  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('总览（beta）', 'Overview (beta)')} />}>
      <HomePage
        summary={frozenSummary}
        stats={frozenStats!}
        rows={frozenRows}
        risks={frozenRisks}
        freshness={frozenFreshness}
        countryScope={frozenScope}
        openSheet={openSheet}
        openRankings={openRankings}
        isActive={isActive}
      />
    </Suspense>
  );
});

const SpuHierarchyRoute = memo(({ isActive = true }: { isActive?: boolean }) => {
  const { t } = useLocale();
  const { filteredItems, deferredCountryScope, configs, filteredDecisionRowsByLegacyId } = useDailyInventoryCoreData();
  const frozenRows = useFrozenWhenInactive(filteredItems, isActive);
  const frozenScope = useFrozenWhenInactive(deferredCountryScope, isActive);
  const frozenConfigs = useFrozenWhenInactive(configs, isActive);
  const frozenDecisions = useFrozenWhenInactive(filteredDecisionRowsByLegacyId, isActive);
  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('决策分析', 'Decision Analysis')} />}>
      <SpuHierarchyPage
        rows={frozenRows}
        countryScope={frozenScope}
        isActive={isActive}
        configs={frozenConfigs}
        decisionRowsByLegacyId={frozenDecisions}
      />
    </Suspense>
  );
});

const RankingsRoute = memo(({ isActive = true }: { isActive?: boolean }) => {
  const { t } = useLocale();
  const { filteredItems, summary, dataFreshness, deferredCountryScope, filteredDecisionRowsByLegacyId } = useDailyInventoryCoreData();
  const frozenRows = useFrozenWhenInactive(filteredItems, isActive);
  const frozenSummary = useFrozenWhenInactive(summary, isActive);
  const frozenFreshness = useFrozenWhenInactive(dataFreshness, isActive);
  const frozenScope = useFrozenWhenInactive(deferredCountryScope, isActive);
  const frozenDecisions = useFrozenWhenInactive(filteredDecisionRowsByLegacyId, isActive);
  if (!frozenSummary) return null;
  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('排行（beta）', 'Rankings (beta)')} />}>
      <RankingsPage
        rows={frozenRows}
        summary={frozenSummary}
        freshness={frozenFreshness}
        countryScope={frozenScope}
        decisionRowsByLegacyId={frozenDecisions}
        isActive={isActive}
      />
    </Suspense>
  );
});

const RawDataRoute = memo(({ isActive = true }: { isActive?: boolean }) => {
  const { t } = useLocale();
  const { filteredAllSheet, allSheet, sheet, sheetLoading, deferredCountryScope, configs, filteredDecisionRowsByLegacyId } = useDailyInventoryCoreData();
  const activeSheet = filteredAllSheet || sheet || allSheet;
  const frozenSheet = useFrozenWhenInactive(activeSheet, isActive);
  const frozenScope = useFrozenWhenInactive(deferredCountryScope, isActive);
  const frozenConfigs = useFrozenWhenInactive(configs, isActive);
  const frozenDecisions = useFrozenWhenInactive(filteredDecisionRowsByLegacyId, isActive);
  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('原始数据', 'Raw Data')} />}>
      <RawDataPage
        sheet={frozenSheet}
        loading={sheetLoading}
        countryScope={frozenScope}
        configs={frozenConfigs}
        decisionRowsByLegacyId={frozenDecisions}
      />
    </Suspense>
  );
});

const FourCountryReplenishmentRoute = memo(({ isActive = true }: { isActive?: boolean }) => {
  const { t, td } = useLocale();
  const {
    fourCountryReplenishment,
    fourCountryReplenishmentLoading,
    fourCountryReplenishmentError,
    ensureFourCountryReplenishment,
    filteredItems,
    deferredCountryScope,
  } = useDailyInventoryCoreData();
  const { setCountryScope } = useDailyInventoryTransition();
  const frozenSnapshot = useFrozenWhenInactive(fourCountryReplenishment, isActive);
  const frozenItems = useFrozenWhenInactive(filteredItems, isActive);
  const frozenScope = useFrozenWhenInactive(deferredCountryScope, isActive);

  useEffect(() => {
    if (
      isActive &&
      !fourCountryReplenishment &&
      !fourCountryReplenishmentLoading &&
      !fourCountryReplenishmentError
    ) {
      void ensureFourCountryReplenishment();
    }
  }, [
    isActive,
    fourCountryReplenishment,
    fourCountryReplenishmentLoading,
    fourCountryReplenishmentError,
    ensureFourCountryReplenishment,
  ]);

  if (fourCountryReplenishmentError && (!frozenSnapshot || frozenSnapshot.status === 'failed')) {
    return (
      <div style={{ padding: 32, textAlign: 'center', fontSize: 13 }}>
        <p style={{ marginBottom: 12 }}>{td(fourCountryReplenishmentError)}</p>
        <button
          type="button"
          className="hud-btn hud-btn-primary"
          onClick={() => void ensureFourCountryReplenishment({ force: true })}
        >
          {t('重试加载四国补货数据', 'Retry Loading 4-Site Replenishment')}
        </button>
      </div>
    );
  }

  if (frozenSnapshot?.status === 'failed') {
    return (
      <div style={{ padding: 32, textAlign: 'center', fontSize: 13 }}>
        <p style={{ marginBottom: 12 }}>
          {t(
            '四国补货数据此前生成失败，请点击重试加载或等待新快照。',
            '4-site replenishment snapshot generation failed previously. Please retry or wait for the next snapshot.',
          )}
        </p>
        <button
          type="button"
          className="hud-btn hud-btn-primary"
          onClick={() => void ensureFourCountryReplenishment({ force: true })}
        >
          {t('重试加载四国补货数据', 'Retry Loading 4-Site Replenishment')}
        </button>
      </div>
    );
  }

  if (!frozenSnapshot) {
    return <PageChunkLoadingState pageName={t('四国补货数据', '4-Site Replenishment Data')} />;
  }

  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('四国补货', '4-Site Replenish')} />}>
      <FourCountryReplenishmentPage
        snapshot={frozenSnapshot}
        items={frozenItems}
        countryScope={frozenScope}
        isActive={isActive}
        onSelectSummary={() => setCountryScope('summary')}
      />
    </Suspense>
  );
});

const DeliveryTrackingRoute = memo(({ isActive = true }: { isActive?: boolean }) => {
  const { t } = useLocale();
  const navigate = useNavigate();
  const location = useLocation();
  const { clearFocus } = useSkuFocus();
  const params: URLSearchParams = new URLSearchParams(location.search);
  const navigationSearch: string = isActive ? (
    params.get('search') || params.get('style') || params.get('spu') || params.get('sku') || ''
  ).trim() : '';
  const { summary, allSheet, error: dashboardError } = useDailyInventoryCoreData();
  const snapshotVersion =
    useSyncExternalStore(
      subscribePipelineSnapshotVersion,
      getPipelineSnapshotVersion,
      () => null,
    ) || allSheet?.version || undefined;

  const handleSelectSkuForDock = useCallback(
    (sku: string) => {
      navigate(`${INVENTORY_ROUTES.operations}?sku=${encodeURIComponent(sku)}`);
    },
    [navigate],
  );

  const frozenAllSheetItems = useFrozenWhenInactive(allSheet?.items, isActive);

  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('货期跟踪', 'Delivery Tracking')} />}>
      <DeliveryTrackingPage
        isActive={isActive}
        navigationSearch={navigationSearch}
        navigationKey={isActive ? location.key : undefined}
        onSearchCleared={clearFocus}
        snapshotDate={summary?.snapshotDate}
        snapshotVersion={snapshotVersion}
        snapshotError={dashboardError}
        allSheetItems={frozenAllSheetItems}
        useSnapshotQuery
        onSelectSkuForDock={handleSelectSkuForDock}
      />
    </Suspense>
  );
});

const ReplenishmentWorkflowRoute = memo(({ isActive = true }: { isActive?: boolean }) => {
  const { t } = useLocale();
  const { summary, allSheet } = useDailyInventoryCoreData();
  const frozenSnapshotDate = useFrozenWhenInactive(summary?.snapshotDate, isActive);
  const frozenSnapshotVersion = useFrozenWhenInactive(allSheet?.version, isActive);
  const frozenAllSheetItems = useFrozenWhenInactive(allSheet?.items, isActive);
  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('补货下单流程', 'Replenishment Workflow')} />}>
      <ReplenishmentWorkflowPage
        isActive={isActive}
        snapshotDate={frozenSnapshotDate}
        snapshotVersion={frozenSnapshotVersion}
        allSheetItems={frozenAllSheetItems}
      />
    </Suspense>
  );
});

const TargetMonthlyRoute = memo(({ isActive = true }: { isActive?: boolean }) => {
  const { t } = useLocale();
  const { itemsBeforeRetention, deferredCountryScope, deferredGlobalFilter, allSheet } = useDailyInventoryCoreData();
  const frozenItems = useFrozenWhenInactive(itemsBeforeRetention, isActive);
  const frozenAllItems = useFrozenWhenInactive(allSheet?.items, isActive);
  const frozenScope = useFrozenWhenInactive(deferredCountryScope, isActive);
  const frozenOnlyActiveSku = useFrozenWhenInactive(deferredGlobalFilter.onlyActiveSku, isActive);
  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('目标维护', 'Sales Targets')} />}>
      <TargetMonthlyConfigPage
        items={frozenItems}
        allSheetItems={frozenAllItems}
        countryScope={frozenScope}
        onlyActiveSku={frozenOnlyActiveSku}
        snapshotVersion={allSheet?.version}
        isActive={isActive}
      />
    </Suspense>
  );
});

const StyleColorPositionRoute = memo(({ isActive = true }: { isActive?: boolean }) => {
  const { t } = useLocale();
  const { allSheet, deferredCountryScope, configs, deferredGlobalFilter } = useDailyInventoryCoreData();
  const frozenItems = useFrozenWhenInactive(allSheet?.items, isActive);
  const frozenScope = useFrozenWhenInactive(deferredCountryScope, isActive);
  const frozenConfigs = useFrozenWhenInactive(configs, isActive);
  const frozenIncludeDiscontinued = useFrozenWhenInactive(
    deferredGlobalFilter.productStatuses.includes('停售'),
    isActive,
  );
  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('定位维护', 'Positioning')} />}>
      <StyleColorPositionConfigPage
        items={frozenItems}
        allSheetItems={frozenItems}
        countryScope={frozenScope}
        configs={frozenConfigs}
        isActive={isActive}
        includeDiscontinued={frozenIncludeDiscontinued}
      />
    </Suspense>
  );
});

const ReorderAllocationRoute = memo(({ isActive = true }: { isActive?: boolean }) => {
  const { t } = useLocale();
  const {
    allSheet,
    deferredCountryScope,
    decisionRowsByLegacyId,
    configs,
    deferredGlobalFilter,
  } = useDailyInventoryCoreData();
  const frozenItems = useFrozenWhenInactive(allSheet?.items, isActive);
  const frozenScope = useFrozenWhenInactive(deferredCountryScope, isActive);
  const frozenDecisions = useFrozenWhenInactive(decisionRowsByLegacyId, isActive);
  const frozenConfigs = useFrozenWhenInactive(configs, isActive);
  const frozenFilter = useFrozenWhenInactive(deferredGlobalFilter, isActive);
  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('比例维护', 'Allocation Ratios')} />}>
      <ReorderAllocationConfigPage
        items={frozenItems}
        countryScope={frozenScope}
        decisionRowsByLegacyId={frozenDecisions}
        configs={frozenConfigs}
        isActive={isActive}
        globalFilter={frozenFilter}
      />
    </Suspense>
  );
});

const AdminRoute = memo(() => {
  const { t } = useLocale();
  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('系统管理', 'System Admin')} />}>
      <InventoryAdminPage />
    </Suspense>
  );
});

const HistoryBaseSalesRoute = memo(({ isActive = true }: { isActive?: boolean }) => {
  const { t } = useLocale();
  return (
    <Suspense fallback={<PageChunkLoadingState pageName={t('历史快照', 'Snapshots')} />}>
      <HistoryBaseSalesPage isActive={isActive} />
    </Suspense>
  );
});

// 根路由外壳，负责总线与首屏状态分流，并通过离屏保活保持页面状态与消除切页卡顿
type RouteKey =
  | 'operations'
  | 'home'
  | 'spuAnalysis'
  | 'rankings'
  | 'fourCountryReplenishment'
  | 'replenishmentWorkflow'
  | 'deliveryTracking'
  | 'rawData'
  | 'historySnapshots'
  | 'targetMonthlyConfig'
  | 'styleColorPositionConfig'
  | 'reorderAllocationConfig'
  | 'admin';

function matchRouteKey(pathname: string): RouteKey | null {
  const norm = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  if (norm === '/' || norm === '/operations') return 'operations';
  if (norm === '/home' || norm === '/overview') return 'home';
  if (norm === '/analysis/spu' || norm === '/planning/spu') return 'operations';
  if (norm === '/analysis/rankings') return 'rankings';
  if (
    norm === '/workbench/replenishment' ||
    norm === INVENTORY_ROUTES.fourCountryReplenishment
  ) {
    return 'fourCountryReplenishment';
  }
  if (norm === INVENTORY_ROUTES.replenishmentWorkflow) return 'replenishmentWorkflow';
  if (norm === INVENTORY_ROUTES.deliveryTracking) return 'deliveryTracking';
  if (norm === '/data/raw') return 'rawData';
  if (norm === INVENTORY_ROUTES.historySnapshots) return 'historySnapshots';
  if (norm === '/config/targets') return 'targetMonthlyConfig';
  if (norm === '/config/style-color-position') return 'styleColorPositionConfig';
  if (norm === '/config/reorder-allocation') return 'reorderAllocationConfig';
  // 历史周转天数配置与计算配置路径归入系统管理，避免重定向前的首帧出现空路由
  if (norm === '/config/turnover-days') return 'admin';
  if (norm === '/config/calculation') return 'admin';
  if (norm === '/admin') return 'admin';
  return null;
}

const ROUTE_ORDER: Record<RouteKey, number> = {
  operations: 0,
  home: 1,
  rankings: 2,
  spuAnalysis: 3,
  targetMonthlyConfig: 4,
  styleColorPositionConfig: 5,
  reorderAllocationConfig: 6,
  rawData: 8,
  historySnapshots: 9,
  admin: 10,
  fourCountryReplenishment: 11.5,
  replenishmentWorkflow: 11.8,
  deliveryTracking: 12,
};

const DailyInventoryStageShell = () => {
  const { t } = useLocale();
  const location = useLocation();
  const canonicalNavigate = useNavigate();
  useEffect(() => {
    const normalizedPath =
      location.pathname.length > 1
        ? location.pathname.replace(/\/+$/, '')
        : location.pathname;
    if (normalizedPath === '/workbench/replenishment') {
      canonicalNavigate(
        INVENTORY_ROUTES.fourCountryReplenishment + location.search + location.hash,
        { replace: true },
      );
    } else if (
      normalizedPath === INVENTORY_ROUTES.calculationConfig ||
      normalizedPath === '/config/turnover-days'
    ) {
      // 计算配置与历史周转天数配置已合并入系统管理首位 Tab：历史书签与外部深链平滑重定向
      const nextParams = new URLSearchParams(location.search);
      if (!nextParams.has('tab')) nextParams.set('tab', 'calculation');
      const search = nextParams.toString() ? `?${nextParams.toString()}` : '';
      canonicalNavigate(`${INVENTORY_ROUTES.admin}${search}${location.hash}`, {
        replace: true,
      });
    } else if (normalizedPath === '/analysis/spu' || normalizedPath === '/planning/spu') {
      canonicalNavigate(INVENTORY_ROUTES.operations + location.search + location.hash, { replace: true });
    } else if (normalizedPath.startsWith('/archive')) {
      canonicalNavigate(INVENTORY_ROUTES.operations + location.search + location.hash, { replace: true });
    }
  }, [location.pathname, location.search, location.hash, canonicalNavigate]);
  const { loading, summary, error, loadDashboard } = useDailyInventoryCoreData();

  const matchedKey = matchRouteKey(location.pathname);
  const activeRouteKey = matchedKey || 'operations';

  // LRU 有界离屏保活容器：最多保活最近访问的 3 个路由，淘汰最久未访问路由实例以封顶多页内存
  const [mountedRouteOrder, setMountedRouteOrder] = useState<RouteKey[]>(
    () => [activeRouteKey],
  );

  // 渲染期实时派生生效的挂载集合：保证切页首帧新页面必定挂载，同时严格受 LRU 上限约束
  const effectiveMountedRoutes = useMemo(() => {
    const ordered = updateKeepAliveRouteOrder(
      mountedRouteOrder,
      activeRouteKey,
      MAX_KEEP_ALIVE_ROUTES,
    );
    return new Set<RouteKey>(ordered);
  }, [mountedRouteOrder, activeRouteKey]);

  const prevRouteKeyRef = useRef<RouteKey>(activeRouteKey);
  const [navDirection, setNavDirection] = useState<'down' | 'up'>('down');

  // 渲染期同步派生导航推进方向，首帧直接透传正确方向，消灭 useEffect 延后带来的全屏二次重绘与动效打断
  if (prevRouteKeyRef.current !== activeRouteKey) {
    const prevOrder = ROUTE_ORDER[prevRouteKeyRef.current] ?? 0;
    const nextOrder = ROUTE_ORDER[activeRouteKey] ?? 0;
    const nextDir = nextOrder >= prevOrder ? 'down' : 'up';
    if (navDirection !== nextDir) {
      setNavDirection(nextDir);
    }
    prevRouteKeyRef.current = activeRouteKey;
  }

  useEffect(() => {
    if (!matchedKey) return;
    setMountedRouteOrder((prev) =>
      updateKeepAliveRouteOrder(prev, matchedKey, MAX_KEEP_ALIVE_ROUTES),
    );
  }, [matchedKey]);

  // 核心业务数据就绪后，在空闲周期静默预加载总览页 chunk，杜绝首次点击总览时触发全屏 Loading 骨架闪现
  useEffect(() => {
    if (summary) {
      const timer = window.setTimeout(() => {
        loadHomePage();
      }, 200);
      return () => window.clearTimeout(timer);
    }
  }, [summary]);

  if (!shouldBypassOfflineGuard(activeRouteKey)) {
    if (loading && !summary) {
      return <SnapshotLoadingState />;
    }

    if (!summary) {
      return (
        <OfflineState
          error={error}
          reload={async () => {
            await loadDashboard();
          }}
          onOpenAdmin={() => {
            canonicalNavigate(INVENTORY_ROUTES.admin);
          }}
        />
      );
    }
  }

  return (
    <DailyInventoryLayout>
      {!matchedKey && <Navigate to={`/${location.search}`} replace />}

      {effectiveMountedRoutes.has('operations') && (
        <PagePanel
          active={activeRouteKey === 'operations'}
          direction={navDirection}
          className="spu-operations-page-shell keep-alive-page-shell"
        >
          <PageErrorBoundary pageName={t('库销看板', 'Inventory HUD')}><SpuOperationsRoute isActive={activeRouteKey === 'operations'} /></PageErrorBoundary>
        </PagePanel>
      )}

      {effectiveMountedRoutes.has('home') && (
        <PagePanel
          active={activeRouteKey === 'home'}
          direction={navDirection}
          className="home-page-shell keep-alive-page-shell"
        >
          <PageErrorBoundary pageName={t('总览', 'Overview')}><HomePageRoute isActive={activeRouteKey === 'home'} /></PageErrorBoundary>
        </PagePanel>
      )}

      {effectiveMountedRoutes.has('spuAnalysis') && (
        <PagePanel
          active={activeRouteKey === 'spuAnalysis'}
          direction={navDirection}
          className="spu-hierarchy-new-page-shell keep-alive-page-shell"
        >
          <PageErrorBoundary pageName={t('决策分析', 'Decision Analysis')}><SpuHierarchyRoute isActive={activeRouteKey === 'spuAnalysis'} /></PageErrorBoundary>
        </PagePanel>
      )}

      {effectiveMountedRoutes.has('rankings') && (
        <PagePanel
          active={activeRouteKey === 'rankings'}
          direction={navDirection}
          className="rankings-page-shell keep-alive-page-shell"
        >
          <PageErrorBoundary pageName={t('排行', 'Rankings')}><RankingsRoute isActive={activeRouteKey === 'rankings'} /></PageErrorBoundary>
        </PagePanel>
      )}

      {effectiveMountedRoutes.has('fourCountryReplenishment') && (
        <PagePanel active={activeRouteKey === 'fourCountryReplenishment'} direction={navDirection}
          className="four-country-replenishment-page-shell keep-alive-page-shell">
          <PageErrorBoundary pageName={t('四国补货', '4-Site Replenish')}><FourCountryReplenishmentRoute isActive={activeRouteKey === 'fourCountryReplenishment'} /></PageErrorBoundary>
        </PagePanel>
      )}

      {effectiveMountedRoutes.has('replenishmentWorkflow') && (
        <PagePanel
          active={activeRouteKey === 'replenishmentWorkflow'}
          direction={navDirection}
          className="replenishment-workflow-page-shell keep-alive-page-shell"
        >
          <PageErrorBoundary pageName={t('补货下单流程', 'Replenishment Workflow')}>
            <ReplenishmentWorkflowRoute isActive={activeRouteKey === 'replenishmentWorkflow'} />
          </PageErrorBoundary>
        </PagePanel>
      )}

      {effectiveMountedRoutes.has('deliveryTracking') && (
        <PagePanel
          active={activeRouteKey === 'deliveryTracking'}
          direction={navDirection}
          className="delivery-tracking-page-shell keep-alive-page-shell"
        >
          <PageErrorBoundary pageName={t('货期跟踪', 'Delivery Tracking')}>
            <DeliveryTrackingRoute isActive={activeRouteKey === 'deliveryTracking'} />
          </PageErrorBoundary>
        </PagePanel>
      )}

      {effectiveMountedRoutes.has('rawData') && (
        <PagePanel
          active={activeRouteKey === 'rawData'}
          direction={navDirection}
          className="raw-data-page-shell keep-alive-page-shell"
        >
          <PageErrorBoundary pageName={t('原始数据', 'Raw Data')}><RawDataRoute isActive={activeRouteKey === 'rawData'} /></PageErrorBoundary>
        </PagePanel>
      )}

      {effectiveMountedRoutes.has('historySnapshots') && (
        <PagePanel
          active={activeRouteKey === 'historySnapshots'}
          direction={navDirection}
          className="history-base-sales-page-shell keep-alive-page-shell"
        >
          <PageErrorBoundary pageName={t('历史快照', 'Snapshots')}>
            <HistoryBaseSalesRoute isActive={activeRouteKey === 'historySnapshots'} />
          </PageErrorBoundary>
        </PagePanel>
      )}

      {effectiveMountedRoutes.has('targetMonthlyConfig') && (
        <PagePanel
          active={activeRouteKey === 'targetMonthlyConfig'}
          direction={navDirection}
          className="config-page-shell keep-alive-page-shell"
        >
          <PageErrorBoundary pageName={t('目标维护', 'Sales Targets')}><TargetMonthlyRoute isActive={activeRouteKey === 'targetMonthlyConfig'} /></PageErrorBoundary>
        </PagePanel>
      )}

      {effectiveMountedRoutes.has('styleColorPositionConfig') && (
        <PagePanel
          active={activeRouteKey === 'styleColorPositionConfig'}
          direction={navDirection}
          className="config-page-shell keep-alive-page-shell"
        >
          <PageErrorBoundary pageName={t('定位维护', 'Positioning')}><StyleColorPositionRoute isActive={activeRouteKey === 'styleColorPositionConfig'} /></PageErrorBoundary>
        </PagePanel>
      )}

      {effectiveMountedRoutes.has('reorderAllocationConfig') && (
        <PagePanel
          active={activeRouteKey === 'reorderAllocationConfig'}
          direction={navDirection}
          className="config-page-shell keep-alive-page-shell"
        >
          <PageErrorBoundary pageName={t('比例维护', 'Allocation Ratios')}><ReorderAllocationRoute isActive={activeRouteKey === 'reorderAllocationConfig'} /></PageErrorBoundary>
        </PagePanel>
      )}

      {effectiveMountedRoutes.has('admin') && (
        <PagePanel
          active={activeRouteKey === 'admin'}
          direction={navDirection}
          className="config-page-shell keep-alive-page-shell"
        >
          <PageErrorBoundary pageName={t('系统管理', 'System Admin')}><AdminRoute /></PageErrorBoundary>
        </PagePanel>
      )}
    </DailyInventoryLayout>
  );
};

const RoutesComponent = () => {
  return (
    <DailyInventoryProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/*" element={<DailyInventoryStageShell />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </DailyInventoryProvider>
  );
};

export default RoutesComponent;
