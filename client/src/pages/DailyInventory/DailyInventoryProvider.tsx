import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { toast } from 'sonner';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { logger } from '@/platform-kit/logger';
import { tStatic, tdStatic, useLocale } from '@/i18n';
import type { DecisionRowV2 } from '@shared/daily-inventory-v2';
import {
  type GlobalFilterState,
  filterInventoryItems,
  readGlobalFilter,
  writeGlobalFilter,
} from '../../components/business-ui/GlobalFilterPopover';

import type {
  CalculationAudit,
  Config,
  CountryScope,
  CountryStats,
  DataFreshness,
  DailyInventorySnapshot,
  Item,
  RiskSku,
  Sheet,
  SnapshotManifest,
  Summary,
} from './types';
import {
  indexDecisionRowsByLegacyId,
} from './types';
import {
  decodeReplenishment,
  getEmbeddedReplenishment,
  isCompatibleFourCountryReplenishment,
  isStaleSnapshotVersionError,
  loadFourCountryReplenishmentSnapshot,
} from './four-country-replenishment-loader';
import {
  useDailyInventorySnapshot,
  type SnapshotProgress,
  type SnapshotUpdateNotice,
} from './use-daily-inventory-snapshot';
import {
  getInventoryRecoveryAction,
  getInventorySessionIssue,
  InventoryReadAccessError,
  openInventorySessionRecovery,
  subscribeInventorySession,
} from './inventory-session-read';
import { initNativeTableSelection } from './native-table-selection-adapter';
import {
  SkuFocusProvider,
  useSkuDecisionJourney,
  type FocusSkuSource,
} from './SkuFocusContext';
import {
  fetchStylePositionsFromBackend,
  getSavedStylePositionSnapshot,
  isStylePositionMetaOlderThan,
  STYLE_POSITION_STORAGE_KEY,
  STYLE_POSITIONS_UPDATED_EVENT,
  type SavedStylePositionSnapshot,
} from './style-position-service';
import {
  applyLiveStylePositionsToSheet,
  resolveSnapshotLocationMeta,
} from './live-style-position-overlay';

export interface DailyInventoryCoreContextValue {
  fourCountryReplenishment?: DailyInventorySnapshot['fourCountryReplenishment'];
  fourCountryReplenishmentLoading: boolean;
  fourCountryReplenishmentError?: string;
  ensureFourCountryReplenishment: (options?: {
    force?: boolean;
  }) => Promise<DailyInventorySnapshot['fourCountryReplenishment']>;
  // 快照基础数据
  summary?: Summary;
  countryStats?: CountryStats;
  riskSkus: RiskSku[];
  configs: Config[];
  setConfigs: (configs: Config[]) => void;
  calculationAudit?: CalculationAudit;
  dataFreshness?: DataFreshness;
  allSheet?: Sheet;
  sheet?: Sheet;
  sheetLoading: boolean;
  decisionRowsV2: readonly DecisionRowV2[];
  decisionRowsByLegacyId: ReadonlyMap<string, DecisionRowV2>;
  filteredDecisionRowsByLegacyId: ReadonlyMap<string, DecisionRowV2>;
  filteredItems: Item[];
  itemsBeforeRetention: Item[];
  filteredAllSheet?: Sheet;

  // 加载与刷新状态
  loading: boolean;
  checkingUpdate: boolean;
  error?: string;
  snapshotUpdateNotice?: SnapshotUpdateNotice;
  notificationPermission: NotificationPermission | 'unsupported';
  notificationMuted: boolean;
  requestNotificationPermission: () => Promise<void>;
  toggleNotificationPermission: () => void;
  loadDashboard: () => Promise<boolean>;
  checkForSnapshotUpdate: () => Promise<void>;
  refreshToLatestSnapshot: () => Promise<void>;
  applyInstalledSnapshot: (snapshot: DailyInventorySnapshot) => Promise<void>;
  recoverActiveSnapshotVersion: (version: string, shouldAbort: () => boolean) => Promise<SnapshotManifest | undefined>;
  loadSheet: (reset: boolean, searchTerm?: string) => Promise<void>;

  // 延迟生效的国家范围与全局筛选
  deferredCountryScope: CountryScope;
  deferredGlobalFilter: GlobalFilterState;

  // 补货决策页选中行同步
  selectedSku?: Item;
  selectDecisionSku: (item: Item) => void;
  decisionJumpToken: number;
  focusToken: number;
  focusSource: FocusSkuSource;
  loadLiveConfigs: () => Promise<void>;
}

export interface DailyInventoryTransitionContextValue {
  countryScope: CountryScope;
  setCountryScope: (scope: CountryScope) => void;
  globalFilter: GlobalFilterState;
  setGlobalFilter: (filter: GlobalFilterState) => void;
  handleGlobalFilterChange: (next: GlobalFilterState) => void;
  isScopeTransitioning: boolean;
  configRefreshState: 'idle' | 'refreshing' | 'ready' | 'pending' | 'error';
  setConfigRefreshState: (state: 'idle' | 'refreshing' | 'ready' | 'pending' | 'error') => void;
}

export interface DailyInventoryExportContextValue {
  activeExportItems?: Item[];
  setActiveExportItems: (items?: Item[]) => void;
}

export interface DailyInventoryContextValue
  extends DailyInventoryCoreContextValue,
    DailyInventoryTransitionContextValue,
    DailyInventoryExportContextValue {}

const DailyInventoryCoreContext = createContext<DailyInventoryCoreContextValue | null>(null);
const DailyInventoryProgressContext = createContext<SnapshotProgress | null>(null);
const DailyInventoryTransitionContext = createContext<DailyInventoryTransitionContextValue | null>(null);
const DailyInventoryExportContext = createContext<DailyInventoryExportContextValue | null>(null);
const DailyInventorySetExportItemsContext = createContext<((items?: Item[]) => void) | null>(null);
const DailyInventoryContext = createContext<DailyInventoryContextValue | null>(null);

function filterSheet(targetSheet?: Sheet, keywordText = ''): Sheet | undefined {
  if (!targetSheet) return undefined;
  const normalizedKeyword = keywordText.trim().toLowerCase();
  if (!normalizedKeyword) return targetSheet;
  const filteredRows = targetSheet.items.filter((item) =>
    Object.values(item.cells).some((value) =>
      String(value ?? '').toLowerCase().includes(normalizedKeyword),
    ),
  );
  return { ...targetSheet, items: filteredRows };
}

const emptyCountryStats: CountryStats = {
  thailandAvailable: 0,
  thailandSales30d: 0,
  thailandInTransit: 0,
  thailandProduction: 0,
  thailandSales7d: 0,
  philippinesAvailable: 0,
  philippinesSales30d: 0,
  philippinesInTransit: 0,
  philippinesProduction: 0,
  philippinesSales7d: 0,
  indonesiaAvailable: 0,
  indonesiaSales30d: 0,
  indonesiaInTransit: 0,
  indonesiaProduction: 0,
  indonesiaSales7d: 0,
  malaysiaAvailable: 0,
  malaysiaSales30d: 0,
  malaysiaInTransit: 0,
  malaysiaProduction: 0,
  malaysiaSales7d: 0,
  vietnamAvailable: 0,
  vietnamSales30d: 0,
  vietnamInTransit: 0,
  vietnamProduction: 0,
  vietnamSales7d: 0,
};
const emptyDecisionRows: readonly DecisionRowV2[] = [];

export function DailyInventoryProvider({ children }: { children: ReactNode }) {
  const [countryScope, setCountryScope] = useState<CountryScope>('summary');
  const [activeExportItems, setActiveExportItems] = useState<Item[] | undefined>(undefined);
  const [globalFilter, setGlobalFilter] = useState<GlobalFilterState>(readGlobalFilter);

  const handleGlobalFilterChange = useCallback((next: GlobalFilterState) => {
    setGlobalFilter(next);
    writeGlobalFilter(next);
  }, []);

  const deferredCountryScope = useDeferredValue(countryScope);
  const deferredGlobalFilter = useDeferredValue(globalFilter);
  const isScopeTransitioning =
    countryScope !== deferredCountryScope ||
    globalFilter !== deferredGlobalFilter;

  const [rawAllSheet, setRawAllSheet] = useState<Sheet>();
  const [liveStylePositions, setLiveStylePositions] = useState(getSavedStylePositionSnapshot);
  const [confirmedStylePositionVersion, setConfirmedStylePositionVersion] = useState<string>();
  const liveStylePositionsRef = useRef(liveStylePositions);
  liveStylePositionsRef.current = liveStylePositions;
  const stylePositionSyncInFlightRef = useRef<string | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [loadedKeyword, setLoadedKeyword] = useState('');
  const loadedKeywordRef = useRef('');

  const [snapshotManifest, setSnapshotManifest] = useState<SnapshotManifest>();
  const snapshotManifestRef = useRef<SnapshotManifest | undefined>(snapshotManifest);
  snapshotManifestRef.current = snapshotManifest;
  const snapshotVersionRef = useRef<string | undefined>(undefined);
  const [summary, setSummary] = useState<Summary>();
  const [countryStats, setCountryStats] = useState<CountryStats>();
  const [riskSkus, setRiskSkus] = useState<RiskSku[]>([]);
  const [configs, setConfigs] = useState<Config[]>([]);
  const [calculationAudit, setCalculationAudit] = useState<CalculationAudit>();
  const [dataFreshness, setDataFreshness] = useState<DataFreshness>();
  const [decisionRowsV2, setDecisionRowsV2] = useState<readonly DecisionRowV2[]>(emptyDecisionRows);
  const [fourCountryReplenishment, setFourCountryReplenishment] = useState<DailyInventorySnapshot['fourCountryReplenishment']>();
  const [fourCountryReplenishmentLoading, setFourCountryReplenishmentLoading] = useState(false);
  const [fourCountryFailure, setFourCountryFailure] = useState<{
    message: string;
    retryAfterSession?: boolean;
  }>();
  const fourCountryReplenishmentError = fourCountryFailure?.message;
  const fourCountryReplenishmentRef = useRef<DailyInventorySnapshot['fourCountryReplenishment']>(undefined);
  fourCountryReplenishmentRef.current = fourCountryReplenishment;
  const fcrRequestIdRef = useRef(0);
  const staleFcrRecoveryAttemptedVersionRef = useRef<string | null>(null);
  const recoverActiveSnapshotVersionRef = useRef<
    (staleVersion: string, shouldAbort: () => boolean) => Promise<SnapshotManifest | undefined>
  >(async () => undefined);
  const [configRefreshState, setConfigRefreshState] = useState<
    'idle' | 'refreshing' | 'ready' | 'pending' | 'error'
  >('idle');

  const { locale, t } = useLocale();
  // SKU 跨页定位总线
  const {
    contextValue: skuFocus,
    focusedSku: selectedSku,
    focusToken,
    focusSource,
    decisionJumpToken,
    selectFromWorkbench: selectDecisionSku,
    reconcileSelection,
  } = useSkuDecisionJourney();

  const allSheet = useMemo(
    () => applyLiveStylePositionsToSheet(rawAllSheet, snapshotManifest, liveStylePositions && {
      ...liveStylePositions,
      confirmedVersion: confirmedStylePositionVersion,
    }),
    [rawAllSheet, snapshotManifest, liveStylePositions, confirmedStylePositionVersion],
  );

  const sheet = useMemo(
    () => (loadedKeyword ? filterSheet(allSheet, loadedKeyword) : allSheet),
    [allSheet, loadedKeyword],
  );

  useEffect(() => {
    const install = (snapshot: SavedStylePositionSnapshot | null) => {
      if (!snapshot) return;
      setLiveStylePositions((current) => {
        if (current && isStylePositionMetaOlderThan(snapshot.meta, current.meta)) return current;
        return snapshot;
      });
    };
    const onStylePositionsUpdated = (event: Event) => {
      install((event as CustomEvent<SavedStylePositionSnapshot>).detail);
    };
    const onStorageChange = (event: StorageEvent) => {
      if (event.key === STYLE_POSITION_STORAGE_KEY) install(getSavedStylePositionSnapshot());
    };
    install(getSavedStylePositionSnapshot());

    window.addEventListener(STYLE_POSITIONS_UPDATED_EVENT, onStylePositionsUpdated);
    window.addEventListener('storage', onStorageChange);
    return () => {
      window.removeEventListener(STYLE_POSITIONS_UPDATED_EVENT, onStylePositionsUpdated);
      window.removeEventListener('storage', onStorageChange);
    };
  }, []);

  const handleManifestObserved = useCallback((serverManifest: SnapshotManifest) => {
    const liveVersion = serverManifest.styleLocationVersion;
    if (!liveVersion) return;
    setConfirmedStylePositionVersion(liveVersion);
    const installedManifest = snapshotManifestRef.current;
    const observedMatchesLive = resolveSnapshotLocationMeta(serverManifest)?.version === liveVersion;
    const installedMatchesLive = !installedManifest ||
      resolveSnapshotLocationMeta(installedManifest)?.version === liveVersion;
    const cachedVersion = liveStylePositionsRef.current?.meta.version;
    if ((observedMatchesLive && installedMatchesLive) || liveVersion === cachedVersion) return;
    if (stylePositionSyncInFlightRef.current === liveVersion) return;

    stylePositionSyncInFlightRef.current = liveVersion;
    void fetchStylePositionsFromBackend()
      .catch(() => undefined)
      .finally(() => {
        if (stylePositionSyncInFlightRef.current === liveVersion) {
          stylePositionSyncInFlightRef.current = null;
        }
      });
  }, []);

  const applySnapshot = useCallback(
    (snapshot: DailyInventorySnapshot) => {
      const visibleSheet = loadedKeywordRef.current
        ? filterSheet(snapshot.sheet, loadedKeywordRef.current)
        : snapshot.sheet;
      const prevVersion = snapshotVersionRef.current;
      const nextVersion = snapshot.manifest.version;
      if (prevVersion !== nextVersion) {
        staleFcrRecoveryAttemptedVersionRef.current = null;
      }
      snapshotVersionRef.current = nextVersion;
      setSnapshotManifest(snapshot.manifest);
      setSummary(snapshot.summary);
      setCountryStats(snapshot.countryStats);
      setRiskSkus(snapshot.riskSkus);
      setConfigs(snapshot.configs);
      setCalculationAudit(snapshot.calculationAudit);
      setDataFreshness(snapshot.dataFreshness);
      setDecisionRowsV2(snapshot.decisionsV2?.rows ?? emptyDecisionRows);
      const stored = getEmbeddedReplenishment(snapshot);
      if (stored) {
        fcrRequestIdRef.current += 1;
        setFourCountryReplenishmentLoading(false);
        const embedded = decodeReplenishment(stored, snapshot.manifest);
        if (embedded && embedded.status !== 'failed') {
          setFourCountryReplenishment(embedded);
          setFourCountryFailure(undefined);
        } else {
          setFourCountryReplenishment(undefined);
          setFourCountryFailure(
            stored.status === 'failed'
              ? {
                  message: tStatic(
                    '四国补货数据此前生成失败，请点击重试加载或等待新快照。',
                    '4-country replenishment generation failed earlier. Click retry or wait for a new snapshot.',
                  ),
                }
              : undefined,
          );
        }
      } else if (prevVersion !== nextVersion) {
        fcrRequestIdRef.current += 1;
        setFourCountryReplenishment(undefined);
        setFourCountryReplenishmentLoading(false);
        setFourCountryFailure(undefined);
      }
      setRawAllSheet(snapshot.sheet);
      reconcileSelection(visibleSheet?.items || snapshot.sheet.items);
    },
    [reconcileSelection],
  );

  const ensureFourCountryReplenishment = useCallback(
    async (options?: { force?: boolean }) => {
      const currentFcr = fourCountryReplenishmentRef.current;
      if (
        !options?.force &&
        currentFcr &&
        snapshotManifest &&
        isCompatibleFourCountryReplenishment(currentFcr, snapshotManifest) &&
        currentFcr.status !== 'failed'
      ) {
        return currentFcr;
      }
      if (!snapshotManifest?.version) return undefined;
      const targetVersion = snapshotManifest.version;
      const requestId = ++fcrRequestIdRef.current;
      setFourCountryReplenishmentLoading(true);
      setFourCountryFailure(undefined);
      try {
        const loaded = await loadFourCountryReplenishmentSnapshot(snapshotManifest, {
          force: options?.force,
        });
        if (snapshotVersionRef.current === targetVersion && fcrRequestIdRef.current === requestId) {
          if (loaded.status === 'failed') {
            setFourCountryReplenishment(undefined);
            setFourCountryFailure({
              message: tStatic(
                '四国补货数据此前生成失败，请点击重试加载或等待新快照。',
                '4-country replenishment generation failed earlier. Click retry or wait for a new snapshot.',
              ),
            });
            return undefined;
          }
          setFourCountryReplenishment(loaded);
          setFourCountryFailure(undefined);
        }
        return loaded;
      } catch (err) {
        const isCurrentRequest = () =>
          snapshotVersionRef.current === targetVersion && fcrRequestIdRef.current === requestId;
        if (!isCurrentRequest()) {
          return undefined;
        }
        const stale = isStaleSnapshotVersionError(err);
        const canRecoverStale =
          stale &&
          (Boolean(options?.force) || staleFcrRecoveryAttemptedVersionRef.current !== targetVersion);
        if (canRecoverStale) {
          staleFcrRecoveryAttemptedVersionRef.current = targetVersion;
          const recoveredManifest = await recoverActiveSnapshotVersionRef.current(
            targetVersion,
            () => !isCurrentRequest(),
          );
          if (!isCurrentRequest() || (recoveredManifest && recoveredManifest.version !== targetVersion)) {
            return undefined;
          }
        }
        const message = stale
          ? tStatic('当前快照版本已更新或正在同步，请稍后刷新重试。', 'The snapshot version has updated or is syncing. Refresh and retry shortly.')
          : err instanceof Error
            ? tdStatic(err.message)
            : tStatic('加载四国补货数据失败，请重试。', 'Failed to load 4-country replenishment data. Please retry.');
        if (isCurrentRequest()) {
          setFourCountryFailure({
            message,
            retryAfterSession: err instanceof InventoryReadAccessError && err.kind !== 'forbidden',
          });
        }
        return undefined;
      } finally {
        if (snapshotVersionRef.current === targetVersion && fcrRequestIdRef.current === requestId) {
          setFourCountryReplenishmentLoading(false);
        }
      }
    },
    [snapshotManifest],
  );

  const {
    loading,
    checkingUpdate,
    error,
    progress: snapshotProgress,
    updateNotice: snapshotUpdateNotice,
    notificationPermission,
    notificationMuted,
    requestNotificationPermission,
    toggleNotificationPermission,
    loadDashboard,
    checkForSnapshotUpdate,
    refreshToLatestSnapshot,
    applyInstalledSnapshot,
    recoverActiveSnapshotVersion,
    retrySnapshotSession,
  } = useDailyInventorySnapshot({
    applySnapshot,
    onManifestObserved: handleManifestObserved,
  });
  recoverActiveSnapshotVersionRef.current = recoverActiveSnapshotVersion;

  const inventorySessionIssue = useSyncExternalStore(
    subscribeInventorySession,
    getInventorySessionIssue,
    getInventorySessionIssue,
  );
  useEffect(() => {
    if (!inventorySessionIssue && fourCountryFailure?.retryAfterSession) {
      void ensureFourCountryReplenishment({ force: true });
    }
  }, [ensureFourCountryReplenishment, fourCountryFailure, inventorySessionIssue]);

  useEffect(() => {
    const toastId = 'inventory-session-recovery';
    const updateSessionNotice = () => {
      const issue = getInventorySessionIssue();
      if (!issue) {
        toast.dismiss(toastId);
        return;
      }
      const { message, label } = getInventoryRecoveryAction(issue);
      toast.warning(tdStatic(message), {
        id: toastId,
        duration: Infinity,
        dismissible: false,
        action: {
          label: tdStatic(label),
          onClick: (event) => {
            event.preventDefault();
            openInventorySessionRecovery(issue);
          },
        },
        cancel: (
          <button type="button" data-button data-cancel onClick={() => { void retrySnapshotSession(); }}>
            {t('恢复后重试', 'Retry After Recovery')}
          </button>
        ),
      });
    };

    const unsubscribe = subscribeInventorySession(updateSessionNotice);
    if (getInventorySessionIssue()) updateSessionNotice();
    return () => {
      unsubscribe();
      toast.dismiss(toastId);
    };
  }, [locale, retrySnapshotSession, t]);

  const handleRequestNotificationPermission = useCallback(async () => {
    await requestNotificationPermission();
  }, [requestNotificationPermission]);

  const loadSheet = useCallback(
    async (_reset: boolean, searchTerm = keyword) => {
      const normalized = searchTerm.trim();
      loadedKeywordRef.current = normalized;
      setLoadedKeyword(normalized);
      setSheetLoading(true);
      try {
        if (!allSheet) return;
        const visibleSheet = normalized ? filterSheet(allSheet, normalized) : allSheet;
        reconcileSelection(visibleSheet?.items || []);
      } catch (requestError: unknown) {
        const message =
          requestError instanceof Error
            ? tdStatic(requestError.message)
            : tStatic('无法读取原始宽表。', 'Unable to load raw sheet table.');
        logger.error('Sheet API load failed', message);
        loadedKeywordRef.current = '';
        setLoadedKeyword('');
        toast.error(tStatic('原始宽表加载失败，请稍后重试。', 'Failed to load raw table. Please retry later.'));
      } finally {
        setSheetLoading(false);
      }
    },
    [allSheet, keyword, reconcileSelection],
  );

  useEffect(() => {
    const cleanup = initNativeTableSelection();
    return cleanup;
  }, []);

  useEffect(() => {
    return () => {
      fcrRequestIdRef.current += 1;
    };
  }, []);

  const decisionRowsByLegacyId = useMemo(
    () => indexDecisionRowsByLegacyId(decisionRowsV2),
    [decisionRowsV2],
  );

  const { filteredItems, itemsBeforeRetention } = useMemo(
    () => filterInventoryItems(allSheet?.items ?? [], deferredGlobalFilter, deferredCountryScope),
    [allSheet?.items, deferredCountryScope, deferredGlobalFilter],
  );

  const filteredDecisionRowsByLegacyId = useMemo(() => {
    if (!decisionRowsByLegacyId.size) return decisionRowsByLegacyId;
    const matched = new Map<string, DecisionRowV2>();
    for (const item of filteredItems) {
      const decision = decisionRowsByLegacyId.get(item.id);
      if (decision) matched.set(item.id, decision);
    }
    return matched;
  }, [decisionRowsByLegacyId, filteredItems]);

  const filteredAllSheet = useMemo(() => {
    if (!allSheet) return undefined;
    if (filteredItems === allSheet.items) return allSheet;
    return { ...allSheet, items: filteredItems };
  }, [allSheet, filteredItems]);

  const loadLiveConfigs = useCallback(async () => {
    const { data } = await axiosForBackend.get<Config[]>('/api/daily-inventory/config');
    if (!Array.isArray(data)) {
      throw new Error(tStatic('配置接口返回格式异常，请重试。', 'Invalid config API response format. Please retry.'));
    }
    setConfigs(data);
  }, []);

  const coreValue = useMemo<DailyInventoryCoreContextValue>(
    () => ({
      summary,
      countryStats: countryStats || emptyCountryStats,
      riskSkus,
      configs,
      setConfigs,
      calculationAudit,
      dataFreshness,
      allSheet,
      sheet,
      sheetLoading,
      decisionRowsV2,
      fourCountryReplenishment,
      fourCountryReplenishmentLoading,
      fourCountryReplenishmentError,
      ensureFourCountryReplenishment,
      decisionRowsByLegacyId,
      filteredDecisionRowsByLegacyId,
      filteredItems,
      itemsBeforeRetention,
      filteredAllSheet,
      loading,
      checkingUpdate,
      error,
      snapshotUpdateNotice,
      notificationPermission,
      notificationMuted,
      requestNotificationPermission: handleRequestNotificationPermission,
      toggleNotificationPermission,
      loadDashboard,
      checkForSnapshotUpdate,
      refreshToLatestSnapshot,
      applyInstalledSnapshot,
      recoverActiveSnapshotVersion,
      loadSheet,
      deferredCountryScope,
      deferredGlobalFilter,
      selectedSku,
      selectDecisionSku,
      decisionJumpToken,
      focusToken,
      focusSource,
      loadLiveConfigs,
    }),
    [
      summary,
      countryStats,
      riskSkus,
      configs,
      calculationAudit,
      dataFreshness,
      allSheet,
      sheet,
      sheetLoading,
      decisionRowsV2,
      fourCountryReplenishment,
      fourCountryReplenishmentLoading,
      fourCountryReplenishmentError,
      ensureFourCountryReplenishment,
      decisionRowsByLegacyId,
      filteredDecisionRowsByLegacyId,
      filteredItems,
      itemsBeforeRetention,
      filteredAllSheet,
      loading,
      checkingUpdate,
      error,
      snapshotUpdateNotice,
      notificationPermission,
      notificationMuted,
      handleRequestNotificationPermission,
      toggleNotificationPermission,
      loadDashboard,
      checkForSnapshotUpdate,
      refreshToLatestSnapshot,
      applyInstalledSnapshot,
      recoverActiveSnapshotVersion,
      loadSheet,
      deferredCountryScope,
      deferredGlobalFilter,
      selectedSku,
      selectDecisionSku,
      decisionJumpToken,
      focusToken,
      focusSource,
      loadLiveConfigs,
    ],
  );

  const transitionValue = useMemo<DailyInventoryTransitionContextValue>(
    () => ({
      countryScope,
      setCountryScope,
      globalFilter,
      setGlobalFilter,
      handleGlobalFilterChange,
      isScopeTransitioning,
      configRefreshState,
      setConfigRefreshState,
    }),
    [
      countryScope,
      globalFilter,
      handleGlobalFilterChange,
      isScopeTransitioning,
      configRefreshState,
    ],
  );

  const exportValue = useMemo<DailyInventoryExportContextValue>(
    () => ({
      activeExportItems,
      setActiveExportItems,
    }),
    [activeExportItems],
  );

  const value = useMemo<DailyInventoryContextValue>(
    () => ({
      ...coreValue,
      snapshotProgress,
      ...transitionValue,
      ...exportValue,
    }),
    [coreValue, snapshotProgress, transitionValue, exportValue],
  );

  return (
    <SkuFocusProvider value={skuFocus}>
      <DailyInventoryCoreContext.Provider value={coreValue}>
        <DailyInventoryProgressContext.Provider value={snapshotProgress}>
          <DailyInventoryTransitionContext.Provider value={transitionValue}>
            <DailyInventorySetExportItemsContext.Provider value={setActiveExportItems}>
              <DailyInventoryExportContext.Provider value={exportValue}>
                <DailyInventoryContext.Provider value={value}>
                  {children}
                </DailyInventoryContext.Provider>
              </DailyInventoryExportContext.Provider>
            </DailyInventorySetExportItemsContext.Provider>
          </DailyInventoryTransitionContext.Provider>
        </DailyInventoryProgressContext.Provider>
      </DailyInventoryCoreContext.Provider>
    </SkuFocusProvider>
  );
}

export function useDailyInventorySnapshotProgress() {
  const progress = useContext(DailyInventoryProgressContext);
  if (!progress) {
    throw new Error('useDailyInventorySnapshotProgress must be used within DailyInventoryProvider');
  }
  return progress;
}

export function useDailyInventoryCoreData() {
  const context = useContext(DailyInventoryCoreContext);
  if (!context) {
    throw new Error('useDailyInventoryCoreData must be used within DailyInventoryProvider');
  }
  return context;
}

export function useOptionalDailyInventoryCoreData(): DailyInventoryCoreContextValue | null {
  return useContext(DailyInventoryCoreContext);
}

export function useDailyInventoryTransition() {
  const context = useContext(DailyInventoryTransitionContext);
  if (!context) {
    throw new Error('useDailyInventoryTransition must be used within DailyInventoryProvider');
  }
  return context;
}

export function useDailyInventoryExport() {
  const context = useContext(DailyInventoryExportContext);
  if (!context) {
    throw new Error('useDailyInventoryExport must be used within DailyInventoryProvider');
  }
  return context;
}

export function useSetActiveExportItems() {
  const setter = useContext(DailyInventorySetExportItemsContext);
  if (!setter) {
    throw new Error('useSetActiveExportItems must be used within DailyInventoryProvider');
  }
  return setter;
}

export function useDailyInventoryData() {
  const context = useContext(DailyInventoryContext);
  if (!context) {
    throw new Error('useDailyInventoryData must be used within DailyInventoryProvider');
  }
  return context;
}
