import { clearFourCountryReplenishmentChartCache } from './four-country-replenishment-board-view';
import {
  DEFAULT_SYNC_SCHEDULE_CONFIG,
  type SyncScheduleConfig,
  calculateNextSyncProbeTime,
  isSnapshotCurrentBatchReady,
} from '@shared/api.interface';
import {
  SYNC_SCHEDULE_CONFIG_STORAGE_KEY,
  SYNC_SCHEDULE_CONFIG_UPDATED_EVENT,
} from './schedule-config-sync';
import { SNAPSHOT_REFRESH_EVENT, SNAPSHOT_REFRESH_STORAGE_KEY, type SnapshotRefreshHint } from './snapshot-refresh-sync';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { logger } from '@/platform-kit/logger';
import { tStatic, tdStatic, tfStatic } from '@/i18n';

import { idb } from './idb';
import {
  getInventoryErrorMessage,
  getInventoryHttpErrorResponse,
  getInventorySessionIssue,
  InventoryReadAccessError,
  readInventoryGet,
  subscribeInventorySession,
} from './inventory-session-read';

export function extractDashboardLoadErrorMessage(requestError: unknown): string {
  const responseMessage = getInventoryErrorMessage(
    getInventoryHttpErrorResponse(requestError)?.data,
  );
  if (responseMessage) return tdStatic(responseMessage);
  return requestError instanceof Error
    ? tdStatic(requestError.message)
    : tStatic('无法读取每日库销汇总数据。', 'Unable to load daily inventory summary.');
}
import {
  resolveActiveSnapshotManifest,
  resolveLatestSnapshotManifest,
  resolveSnapshotUpdateNotice,
  shouldKeepPreferredSnapshot,
  type PreferredSnapshot,
  type SnapshotUpdateNotice,
} from './snapshot-update';
import {
  isSnapshotCompatibleWithClientSchema,
  normalizeDailyInventorySnapshot,
  type DailyInventorySnapshot,
  type SnapshotManifest,
} from './types';
import {
  getNotificationPermissionStatus,
  requestNotificationPermission as requestBrowserNotificationPermission,
  sendBrowserNotification,
  type NotificationPermissionStatus,
} from '../../utils/browser-notification';

const ACTIVE_SNAPSHOT_VERSION_KEY = 'daily-inventory-active-snapshot-v1';
const PREFERRED_SNAPSHOT_KEY = 'daily-inventory-preferred-snapshot-v1';
import { clearPipelineDetailsCache, setPipelineSnapshotVersion } from './pipeline-details-service';
const NOTIFICATION_MUTED_KEY = 'daily-inventory-notification-muted-v1';
const VISIBILITY_DEBOUNCE_MS = 1000;
const VISIBILITY_COOLDOWN_MS = 20 * 1000;
const FOREGROUND_FALLBACK_PROBE_MS = 5 * 60_000;
const SNAPSHOT_CACHE_KEY_PREFIX = 'daily-inventory-snapshot-v1:';
const snapshotCacheKey = (version: string) =>
  `${SNAPSHOT_CACHE_KEY_PREFIX}${version}`;

function formatSnapshotClock(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export const installBrowserSnapshot = (snapshot: DailyInventorySnapshot) =>
  idb.setActiveSnapshot(
    ACTIVE_SNAPSHOT_VERSION_KEY,
    snapshot.manifest.version,
    snapshotCacheKey(snapshot.manifest.version),
    snapshot,
    SNAPSHOT_CACHE_KEY_PREFIX,
  );

export type SnapshotProgress = {
  value: number;
  label: string;
  detail?: string;
  active: boolean;
};
export type { SnapshotUpdateNotice } from './snapshot-update';

type AppliedSnapshot = {
  snapshot: DailyInventorySnapshot;
  persisted: boolean;
  persistedSnapshot?: DailyInventorySnapshot;
  persistence?: Promise<void>;
  persistenceSnapshot?: DailyInventorySnapshot;
};

type ProbePlan = {
  at: number;
  targeted: boolean;
  foregroundAt?: number;
};

function resolveManifestActiveVersionUpdatedAt(
  manifest?: SnapshotManifest | null,
): string | undefined {
  if (!manifest) return undefined;
  const direct = manifest.activeVersionUpdatedAt;
  if (direct && !Number.isNaN(Date.parse(direct))) return direct;
  const latest = resolveLatestSnapshotManifest(manifest);
  const nested = latest.activeVersionUpdatedAt;
  return nested && !Number.isNaN(Date.parse(nested)) ? nested : undefined;
}

function manifestFreshnessTimestamp(manifest?: SnapshotManifest | null): number {
  if (!manifest) return 0;
  const directActiveTs = Date.parse(manifest.activeVersionUpdatedAt || '');
  if (!Number.isNaN(directActiveTs)) return directActiveTs;
  const latest = resolveLatestSnapshotManifest(manifest);
  const latestActiveTs = Date.parse(latest.activeVersionUpdatedAt || '');
  if (!Number.isNaN(latestActiveTs)) return latestActiveTs;
  const generatedTs = Date.parse(latest.generatedAt || manifest.generatedAt || '');
  return Number.isNaN(generatedTs) ? 0 : generatedTs;
}

function withPointerFreshness(
  snapshot: DailyInventorySnapshot,
  manifest?: SnapshotManifest | null,
): DailyInventorySnapshot {
  const pointerUpdatedAt = resolveManifestActiveVersionUpdatedAt(manifest);
  if (!pointerUpdatedAt) return snapshot;
  const pointerTs = Date.parse(pointerUpdatedAt);
  if (Number.isNaN(pointerTs) || pointerTs <= manifestFreshnessTimestamp(snapshot.manifest)) {
    return snapshot;
  }
  return {
    ...snapshot,
    manifest: {
      ...snapshot.manifest,
      activeVersionUpdatedAt: pointerUpdatedAt,
    },
  };
}

export type SnapshotAdapters = {
  readActiveVersion: () => Promise<string | undefined>;
  readSnapshot: (
    version: string,
  ) => Promise<DailyInventorySnapshot | undefined>;
  fetchManifest: () => Promise<SnapshotManifest>;
  fetchSnapshot: (
    version: string,
    onProgress?: (progressEvent: { loaded: number; total?: number }) => void,
  ) => Promise<DailyInventorySnapshot>;
  installSnapshot: (snapshot: DailyInventorySnapshot) => Promise<void>;
  readPreferredSnapshot: () => Promise<PreferredSnapshot | undefined>;
  writePreferredSnapshot: (preference: PreferredSnapshot) => Promise<void>;
  clearPreferredSnapshot: () => Promise<void>;
  pruneSnapshots?: (keepVersion: string) => Promise<number | void>;
};

const browserSnapshotAdapters: SnapshotAdapters = {
  readActiveVersion: () => idb.get<string>(ACTIVE_SNAPSHOT_VERSION_KEY),
  readSnapshot: (version) =>
    idb.get<DailyInventorySnapshot>(snapshotCacheKey(version)),
  fetchManifest: () => readInventoryGet<SnapshotManifest>('/api/daily-inventory/manifest'),
  fetchSnapshot: (version, onProgress) =>
    readInventoryGet<DailyInventorySnapshot>('/api/daily-inventory/snapshot', {
      params: { version, exclude: 'fourCountryReplenishment' },
      onDownloadProgress: onProgress,
    }),
  installSnapshot: installBrowserSnapshot,
  readPreferredSnapshot: () =>
    idb.get<PreferredSnapshot>(PREFERRED_SNAPSHOT_KEY),
  writePreferredSnapshot: (preference) =>
    idb.set(PREFERRED_SNAPSHOT_KEY, preference),
  clearPreferredSnapshot: () => idb.delete(PREFERRED_SNAPSHOT_KEY),
  pruneSnapshots: (keepVersion) =>
    idb.pruneByPrefix(SNAPSHOT_CACHE_KEY_PREFIX, new Set([snapshotCacheKey(keepVersion)])),
};

export function useDailyInventorySnapshot({
  applySnapshot,
  adapters = browserSnapshotAdapters,
  onManifestObserved,
}: {
  applySnapshot: (snapshot: DailyInventorySnapshot) => void;
  adapters?: SnapshotAdapters;
  onManifestObserved?: (manifest: SnapshotManifest) => void;
}) {
  const onManifestObservedRef = useRef(onManifestObserved);
  onManifestObservedRef.current = onManifestObserved;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const [progress, setProgress] = useState<SnapshotProgress>({
    value: 0,
    label: tStatic('准备本地快照…', 'Preparing local snapshot…'),
    active: true,
  });
  const [updateNotice, setUpdateNotice] = useState<SnapshotUpdateNotice>();
  const [notificationPermission, setNotificationPermission] =
    useState<NotificationPermissionStatus>(() =>
      getNotificationPermissionStatus(),
    );
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [notificationMuted, setNotificationMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(NOTIFICATION_MUTED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const notificationMutedRef = useRef(notificationMuted);
  const applyNotificationMute = useCallback((muted: boolean) => {
    notificationMutedRef.current = muted;
    setNotificationMuted(muted);
  }, []);
  const checkingUpdateRef = useRef(false);
  const readyNoticeTimerRef = useRef<number | undefined>(undefined);
  const refreshToLatestSnapshotRef =
    useRef<(manifestOverride?: SnapshotManifest) => Promise<void>>(undefined);

  const requestIdRef = useRef(0);
  const snapshotDownloadsRef = useRef(new Map<string, {
    promise: Promise<DailyInventorySnapshot>;
    listeners: Set<(event: { loaded: number; total?: number }) => void>;
  }>());
  const refreshRequestIdRef = useRef<number | undefined>(undefined);
  const versionRef = useRef<string | undefined>(undefined);
  const appliedSnapshotRef = useRef<AppliedSnapshot | undefined>(undefined);
  const serverActiveVersionRef = useRef<string | undefined>(undefined);
  const lastCheckTimeRef = useRef<number>(0);
  const manifestCheckRef = useRef(false);
  const pendingManifestCheckRef = useRef<'background' | 'retry-session' | undefined>(undefined);
  const checkForUpdateRef = useRef<
    (isTargetedScheduled?: boolean, hintVersion?: string, retrySession?: boolean) => Promise<void>
  >(async () => {});
  const generationWatchUntilRef = useRef(0);
  const manualSnapshotRef = useRef(false);
  const disposedRef = useRef(false);
  const lifecycleEpochRef = useRef(0);
  const runPendingManifestCheck = useCallback(() => {
    const pending = pendingManifestCheckRef.current;
    if (!pending || disposedRef.current || manifestCheckRef.current || refreshRequestIdRef.current !== undefined) return;
    pendingManifestCheckRef.current = undefined;
    void checkForUpdateRef.current(false, undefined, pending === 'retry-session');
  }, []);
  const excludedStaleVersionsRef = useRef(
    new Map<string, { excludedFreshnessTs: number }>(),
  );
  const resolveVersionPointerFreshness = useCallback(
    (manifest: SnapshotManifest | undefined, version: string | undefined): number => {
      if (!manifest || !version) return 0;
      const rawLatest = resolveLatestSnapshotManifest(manifest);
      const rawActive = resolveActiveSnapshotManifest(manifest);
      let ts = 0;
      if (manifest.version === version || rawActive.version === version) {
        const directActiveTs = Date.parse(manifest.activeVersionUpdatedAt || '');
        if (!Number.isNaN(directActiveTs)) ts = Math.max(ts, directActiveTs);
        ts = Math.max(ts, manifestFreshnessTimestamp(rawActive));
      }
      if (rawLatest.version === version) {
        const latestActiveTs = Date.parse(rawLatest.activeVersionUpdatedAt || '');
        if (!Number.isNaN(latestActiveTs)) ts = Math.max(ts, latestActiveTs);
        const latestGenTs = Date.parse(rawLatest.generatedAt || '');
        if (!Number.isNaN(latestGenTs)) ts = Math.max(ts, latestGenTs);
      }
      return ts;
    },
    [],
  );
  const reconcileExcludedVersionOnAdoptedManifest = useCallback(
    (manifest: SnapshotManifest | undefined) => {
      if (!manifest || excludedStaleVersionsRef.current.size === 0) return;
      const candidates = new Set<string>();
      const rawLatest = resolveLatestSnapshotManifest(manifest);
      const rawActive = resolveActiveSnapshotManifest(manifest);
      if (rawLatest.version) candidates.add(rawLatest.version);
      if (rawActive.version) candidates.add(rawActive.version);
      if (manifest.version) candidates.add(manifest.version);
      for (const version of candidates) {
        const entry = excludedStaleVersionsRef.current.get(version);
        if (!entry) continue;
        const incomingTs = resolveVersionPointerFreshness(manifest, version);
        if (incomingTs > entry.excludedFreshnessTs) {
          excludedStaleVersionsRef.current.delete(version);
        }
      }
    },
    [resolveVersionPointerFreshness],
  );
  const isStaleVersionExcluded = useCallback((version?: string): boolean => {
    if (!version) return false;
    return excludedStaleVersionsRef.current.has(version);
  }, []);
  const recordExcludedStaleVersion = useCallback(
    (version: string | undefined, freshnessTs?: number) => {
      if (!version) return;
      const normalizedTs =
        freshnessTs !== undefined && Number.isFinite(freshnessTs) ? freshnessTs : 0;
      const existing = excludedStaleVersionsRef.current.get(version);
      if (existing) {
        excludedStaleVersionsRef.current.delete(version);
      }
      while (excludedStaleVersionsRef.current.size >= 16) {
        const oldest = excludedStaleVersionsRef.current.keys().next().value;
        if (oldest === undefined) break;
        excludedStaleVersionsRef.current.delete(oldest);
      }
      excludedStaleVersionsRef.current.set(version, {
        excludedFreshnessTs: Math.max(existing?.excludedFreshnessTs ?? 0, normalizedTs),
      });
    },
    [],
  );
  const activeRefreshRef = useRef<
    { requestId: number; version: string; isSilent: boolean; promise: Promise<boolean> } | undefined
  >(undefined);
  const joiningExplicitRefreshRef = useRef<{ version: string; token: number } | undefined>(undefined);
  const joinTokenRef = useRef(0);
  const manualSwitchEpochRef = useRef(0);
  const manualSwitchInFlightCountRef = useRef(0);
  const manualRequestIdRef = useRef(0);
  const manifestFetchSeqRef = useRef(0);
  const lastAppliedManifestSeqRef = useRef(0);
  const appliedFreshnessTsRef = useRef(0);
  const updateNoticeRef = useRef<SnapshotUpdateNotice | undefined>(undefined);
  // 服务端顶层响应 manifest（含 scheduleConfig / nextSyncAt），供首次排程与探测复用
  const latestManifestRef = useRef<SnapshotManifest | undefined>(undefined);
  const stableAdapters = useMemo(() => adapters, [adapters]);

  const fetchLatestManifest = useCallback(async () => {
    const seq = ++manifestFetchSeqRef.current;
    const serverManifest = await stableAdapters.fetchManifest();
    const isLatestResponse = seq >= lastAppliedManifestSeqRef.current;
    if (isLatestResponse) {
      lastAppliedManifestSeqRef.current = seq;
    }
    return { serverManifest, isLatestResponse };
  }, [stableAdapters]);

  useEffect(() => {
    updateNoticeRef.current = updateNotice;
  }, [updateNotice]);

  const requestNotificationPermission = useCallback(async () => {
    const status = await requestBrowserNotificationPermission();
    setNotificationPermission(status);
    if (status === 'granted') {
      toast.success(
        tStatic('已开启桌面通知，有数据更新时会自动提醒。', 'Desktop notifications enabled for automatic data updates.'),
      );
    } else if (status === 'denied') {
      toast.error(
        tStatic(
          '桌面通知权限已被拒绝，请在浏览器设置中手动开启。',
          'Desktop notification permission denied. Enable it in browser settings.',
        ),
      );
    }
    return status;
  }, []);

  const toggleNotificationPermission = useCallback(async () => {
    const status = getNotificationPermissionStatus();
    if (status === 'unsupported') {
      toast.error(tStatic('当前浏览器不支持桌面通知。', 'Desktop notifications are not supported in this browser.'));
      return status;
    }

    if (status === 'denied') {
      toast.error(
        tStatic(
          '桌面通知权限已被浏览器拒绝，请在浏览器设置中手动开启。',
          'Desktop notification permission was denied. Enable it in browser settings.',
        ),
      );
      setNotificationPermission('denied');
      return status;
    }

    if (status === 'granted') {
      const nextMuted = !notificationMutedRef.current;
      applyNotificationMute(nextMuted);
      try {
        localStorage.setItem(NOTIFICATION_MUTED_KEY, String(nextMuted));
      } catch {
        // ignore storage error
      }
      if (nextMuted) {
        toast.info(tStatic('已静音桌面通知提醒。', 'Desktop notification alerts muted.'));
      } else {
        toast.success(tStatic('已解除桌面通知静音。', 'Desktop notification alerts unmuted.'));
      }
      return status;
    }

    const newStatus = await requestBrowserNotificationPermission();
    setNotificationPermission(newStatus);
    if (newStatus === 'granted') {
      applyNotificationMute(false);
      try {
        localStorage.setItem(NOTIFICATION_MUTED_KEY, 'false');
      } catch {
        // ignore storage error
      }
      toast.success(
        tStatic('已开启桌面通知，有数据更新时会自动提醒。', 'Desktop notifications enabled for automatic data updates.'),
      );
    } else if (newStatus === 'denied') {
      toast.error(
        tStatic(
          '桌面通知权限已被拒绝，请在浏览器设置中手动开启。',
          'Desktop notification permission denied. Enable it in browser settings.',
        ),
      );
    }
    return newStatus;
  }, [applyNotificationMute]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== NOTIFICATION_MUTED_KEY && event.key !== null) return;
      applyNotificationMute(event.newValue === 'true');
      setNotificationPermission(getNotificationPermissionStatus());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [applyNotificationMute]);

  const withExcludedStaleLatest = useCallback(
    (manifest: SnapshotManifest, isExcluded: (version?: string) => boolean): SnapshotManifest => {
      const currentLatest = resolveLatestSnapshotManifest(manifest);
      if (!isExcluded(currentLatest.version)) {
        return manifest;
      }
      const candidates = [
        manifest.latestManifest,
        resolveActiveSnapshotManifest(manifest),
        manifest,
      ].filter((item): item is SnapshotManifest => Boolean(item));
      const replacement = candidates.find((item) => item.ready && !isExcluded(item.version));
      if (!replacement || replacement.version === currentLatest.version) {
        return manifest;
      }
      return {
        ...manifest,
        latestManifest: replacement,
      };
    },
    [],
  );

  const resolveObservedManifest = useCallback((
    manifest: SnapshotManifest,
    excludeVersion?: string,
  ) => {
    const isExcluded = (version?: string) =>
      Boolean(version && (version === excludeVersion || isStaleVersionExcluded(version)));
    let selected = withExcludedStaleLatest(manifest, (version) => isExcluded(version));
    let selectedLatest = resolveLatestSnapshotManifest(selected);
    let selectedFreshness = manifestFreshnessTimestamp(selected);

    if (latestManifestRef.current) {
      const refLatest = resolveLatestSnapshotManifest(latestManifestRef.current);
      const refFreshness = manifestFreshnessTimestamp(latestManifestRef.current);
      if (refLatest.ready && !isExcluded(refLatest.version)) {
        if (isExcluded(selectedLatest.version) || refFreshness > selectedFreshness) {
          selected = latestManifestRef.current;
          selectedLatest = refLatest;
          selectedFreshness = refFreshness;
        }
      }
    }

    if (appliedSnapshotRef.current?.snapshot.manifest) {
      const appliedRefManifest = appliedSnapshotRef.current.snapshot.manifest;
      const refLatest = resolveLatestSnapshotManifest(appliedRefManifest);
      const refFreshness = Math.max(
        manifestFreshnessTimestamp(appliedRefManifest),
        appliedFreshnessTsRef.current,
      );
      if (refLatest.ready && !isExcluded(refLatest.version)) {
        if (isExcluded(selectedLatest.version) || refFreshness > selectedFreshness) {
          selected = appliedRefManifest;
          selectedLatest = refLatest;
          selectedFreshness = refFreshness;
        }
      }
    }

    return selected;
  }, [isStaleVersionExcluded, withExcludedStaleLatest]);

  const applyCurrentSnapshot = useCallback(
    (snapshot: DailyInventorySnapshot, persisted = false, freshnessTs?: number) => {
      const compatibleSnapshot = normalizeDailyInventorySnapshot(snapshot);
      if (compatibleSnapshot.manifest.version) {
        excludedStaleVersionsRef.current.delete(compatibleSnapshot.manifest.version);
      }
      appliedFreshnessTsRef.current = Math.max(
        manifestFreshnessTimestamp(compatibleSnapshot.manifest),
        freshnessTs ?? 0,
      );
      const applied: AppliedSnapshot = {
        snapshot: compatibleSnapshot,
        persisted,
        persistedSnapshot: persisted ? compatibleSnapshot : undefined,
      };
      appliedSnapshotRef.current = applied;
      versionRef.current = compatibleSnapshot.manifest.version;
      setPipelineSnapshotVersion(compatibleSnapshot.manifest.version);
      clearFourCountryReplenishmentChartCache();
      applySnapshot(compatibleSnapshot);
      return applied;
    },
    [applySnapshot],
  );

  const persistAppliedSnapshot = useCallback(async (applied: AppliedSnapshot) => {
    while (
      appliedSnapshotRef.current === applied &&
      (!applied.persisted || applied.persistedSnapshot !== applied.snapshot)
    ) {
      if (applied.persistence) {
        const inFlightSnapshot = applied.persistenceSnapshot;
        try {
          await applied.persistence;
        } catch (persistError) {
          if (applied.snapshot === inFlightSnapshot) {
            throw persistError;
          }
        }
        continue;
      }
      const snapshotToPersist = applied.snapshot;
      const writePromise = stableAdapters.installSnapshot(snapshotToPersist)
        .then(() => {
          applied.persistedSnapshot = snapshotToPersist;
          applied.persisted = applied.snapshot === snapshotToPersist;
        })
        .finally(() => {
          if (applied.persistence === writePromise) {
            applied.persistence = undefined;
            applied.persistenceSnapshot = undefined;
          }
        });
      applied.persistence = writePromise;
      applied.persistenceSnapshot = snapshotToPersist;
      try {
        await writePromise;
      } catch (persistError) {
        if (applied.snapshot === snapshotToPersist) {
          throw persistError;
        }
      }
    }
  }, [stableAdapters]);

  const refreshAppliedPointerFreshness = useCallback(async (manifest?: SnapshotManifest | null) => {
    const applied = appliedSnapshotRef.current;
    if (!applied || !manifest) return;
    const pointerUpdatedAt = resolveManifestActiveVersionUpdatedAt(manifest);
    if (!pointerUpdatedAt) return;
    const activeTarget = resolveActiveSnapshotManifest(manifest);
    const latestTarget = resolveLatestSnapshotManifest(manifest);
    if (
      activeTarget.version !== applied.snapshot.manifest.version &&
      latestTarget.version !== applied.snapshot.manifest.version
    ) {
      return;
    }
    const pointerTs = Date.parse(pointerUpdatedAt);
    if (Number.isNaN(pointerTs)) return;
    appliedFreshnessTsRef.current = Math.max(appliedFreshnessTsRef.current, pointerTs);
    const upgraded = withPointerFreshness(applied.snapshot, manifest);
    if (upgraded !== applied.snapshot) {
      applied.snapshot = upgraded;
      applied.persisted = false;
    }
    if (applied.persisted && applied.persistedSnapshot === applied.snapshot) {
      return;
    }
    await persistAppliedSnapshot(applied);
  }, [persistAppliedSnapshot]);

  const applyInstalledSnapshot = useCallback(
    async (snapshot: DailyInventorySnapshot) => {
      manualSnapshotRef.current = true;
      manualSwitchEpochRef.current += 1;
      manualSwitchInFlightCountRef.current += 1;
      const requestId = ++requestIdRef.current;
      const manualReqId = ++manualRequestIdRef.current;
      const isInvalidated = () =>
        disposedRef.current ||
        requestId !== requestIdRef.current ||
        manualReqId !== manualRequestIdRef.current;
      try {
        await stableAdapters.installSnapshot(snapshot);
        if (isInvalidated()) return;
        await stableAdapters.clearPreferredSnapshot().catch((storageError) => {
          logger.warn('Failed to clear preferred snapshot', storageError);
        });
        if (isInvalidated()) return;
        clearPipelineDetailsCache();
        applyCurrentSnapshot(snapshot, true);
        setError(undefined);
        setProgress({
          value: 100,
          label: tfStatic('已切换到 {date} 快照', 'Switched to {date} snapshot', {
            date: snapshot.manifest.snapshotDate,
          }),
          active: false,
        });
      } finally {
        manualSwitchInFlightCountRef.current = Math.max(0, manualSwitchInFlightCountRef.current - 1);
      }
      if (isInvalidated() || getInventorySessionIssue()) return;
      try {
        const { serverManifest, isLatestResponse } = await fetchLatestManifest();
        if (isInvalidated()) return;
        const manifest = resolveObservedManifest(serverManifest);
        const shouldAdoptManifest =
          isLatestResponse ||
          !latestManifestRef.current ||
          manifestFreshnessTimestamp(manifest) >= manifestFreshnessTimestamp(latestManifestRef.current);
        if (shouldAdoptManifest) {
          latestManifestRef.current = manifest;
          serverActiveVersionRef.current =
            resolveActiveSnapshotManifest(manifest).version;
        }
        lastCheckTimeRef.current = Date.now();
        onManifestObservedRef.current?.(serverManifest);
        const latestManifest = resolveLatestSnapshotManifest(
          shouldAdoptManifest ? manifest : latestManifestRef.current || manifest,
        );
        const nextNotice = resolveSnapshotUpdateNotice(
          snapshot.manifest.version,
          latestManifest,
        );
        setUpdateNotice(nextNotice);
      } catch (requestError: unknown) {
        logger.warn(
          'Snapshot update check after manual switch failed',
          requestError instanceof InventoryReadAccessError ? requestError.message : requestError,
        );
      }
    },
    [applyCurrentSnapshot, fetchLatestManifest, resolveObservedManifest, stableAdapters],
  );

  const install = useCallback(
    async (
      manifest: SnapshotManifest,
      requestId: number,
      isSilent = false,
      options?: { shouldAbort?: () => boolean; excludeVersion?: string; persistBeforeSwitch?: boolean },
    ): Promise<boolean> => {
      if (disposedRef.current || requestId !== requestIdRef.current || options?.shouldAbort?.()) {
        return false;
      }
      const isExcluded = (version?: string) =>
        Boolean(
          version &&
            (version === options?.excludeVersion ||
              isStaleVersionExcluded(version)),
        );
      if (isExcluded(manifest.version)) {
        return false;
      }
      const observedRoot = resolveObservedManifest(manifest, options?.excludeVersion);
      const observed = resolveLatestSnapshotManifest(observedRoot);
      const observedFreshness = Math.max(
        manifestFreshnessTimestamp(observedRoot),
        observed.version === appliedSnapshotRef.current?.snapshot.manifest.version
          ? appliedFreshnessTsRef.current
          : 0,
      );
      if (
        !isExcluded(observed.version) &&
        observed.version !== manifest.version &&
        observedFreshness > manifestFreshnessTimestamp(manifest)
      ) {
        return false;
      }
      const effectivePointerManifest =
        observed.version === manifest.version &&
        manifestFreshnessTimestamp(observedRoot) > manifestFreshnessTimestamp(manifest)
          ? observedRoot
          : manifest;
      if (versionRef.current === manifest.version && appliedSnapshotRef.current) {
        await refreshAppliedPointerFreshness(effectivePointerManifest);
        await persistAppliedSnapshot(appliedSnapshotRef.current);
        return !disposedRef.current && requestId === requestIdRef.current;
      }
      if (!isSilent) {
        setProgress({
          value: 10,
          label: tfStatic('正在下载 {date} 数据…', 'Downloading {date} data…', { date: manifest.snapshotDate }),
          detail: tStatic('准备连接…', 'Connecting…'),
          active: true,
        });
      }
      const onProgress = (event: { loaded: number; total?: number }) => {
        if (isSilent || requestId !== requestIdRef.current) return;
        const loadedMB = (event.loaded / (1024 * 1024)).toFixed(1);
        if (event.total && event.total > 0) {
          const totalMB = (event.total / (1024 * 1024)).toFixed(1);
          const percent = Math.min(
            100,
            Math.round((event.loaded / event.total) * 100),
          );
          const mappedProgress = Math.min(
            85,
            Math.max(10, Math.round(10 + percent * 0.75)),
          );
          setProgress({
            value: mappedProgress,
            label: tfStatic('正在下载 {date} 数据…', 'Downloading {date} data…', { date: manifest.snapshotDate }),
            detail: `${loadedMB} MB / ${totalMB} MB (${percent}%)`,
            active: true,
          });
        } else {
          setProgress({
            value: 50,
            label: tfStatic('正在下载 {date} 数据…', 'Downloading {date} data…', { date: manifest.snapshotDate }),
            detail: tfStatic('已下载 {mb} MB', 'Downloaded {mb} MB', { mb: loadedMB }),
            active: true,
          });
        }
      };
      let download = snapshotDownloadsRef.current.get(manifest.version);
      if (!download) {
        const listeners = new Set<(event: { loaded: number; total?: number }) => void>();
        const promise = stableAdapters.fetchSnapshot(manifest.version, (event) => {
          listeners.forEach((listener) => listener(event));
        }).finally(() => {
          if (snapshotDownloadsRef.current.get(manifest.version)?.promise === promise) {
            snapshotDownloadsRef.current.delete(manifest.version);
          }
        });
        download = { promise, listeners };
        snapshotDownloadsRef.current.set(manifest.version, download);
      }
      download.listeners.add(onProgress);
      let snapshot: DailyInventorySnapshot;
      try {
        snapshot = await download.promise;
      } finally {
        download.listeners.delete(onProgress);
      }
      if (disposedRef.current || requestId !== requestIdRef.current || options?.shouldAbort?.()) return false;
      if (!snapshot.manifest.ready) {
        throw new Error(tStatic('服务端返回的快照尚未就绪。', 'Server snapshot is not ready yet.'));
      }
      if (snapshot.manifest.version !== manifest.version) {
        throw new Error(
          tStatic('服务端返回的快照版本与请求版本不一致。', 'Returned snapshot version does not match the requested version.'),
        );
      }
      // 首屏渲染提速：先挂载渲染到 React 状态树，使用户立即可交互，同时后台落盘 IndexedDB
      const snapshotWithFreshness = withPointerFreshness(snapshot, effectivePointerManifest);
      if (options?.persistBeforeSwitch) {
        const compatible = normalizeDailyInventorySnapshot(snapshotWithFreshness);
        await stableAdapters.installSnapshot(compatible);
        if (disposedRef.current || requestId !== requestIdRef.current || options.shouldAbort?.()) return false;
        applyCurrentSnapshot(compatible, true, manifestFreshnessTimestamp(effectivePointerManifest));
        manualSnapshotRef.current = false;
        return true;
      }
      const applied = applyCurrentSnapshot(
        snapshotWithFreshness,
        false,
        manifestFreshnessTimestamp(effectivePointerManifest),
      );
      if (!isSilent) {
        setProgress({
          value: 90,
          label: tStatic('正在写入本地缓存…', 'Writing local cache…'),
          detail: tStatic('即将完成', 'Almost done'),
          active: true,
        });
      }
      await persistAppliedSnapshot(applied);
      if (disposedRef.current || requestId !== requestIdRef.current) return false;
      return true;
    },
    [applyCurrentSnapshot, resolveObservedManifest, persistAppliedSnapshot, refreshAppliedPointerFreshness, stableAdapters],
  );

  const resolvePendingNewerAvailableNotice = useCallback(
    (completedVersion: string): SnapshotUpdateNotice | undefined => {
      const latestCandidate =
        latestManifestRef.current && resolveLatestSnapshotManifest(latestManifestRef.current);
      if (
        !latestCandidate ||
        !latestCandidate.ready ||
        !latestCandidate.version ||
        latestCandidate.version === completedVersion ||
        isStaleVersionExcluded(latestCandidate.version)
      ) {
        return undefined;
      }
      const candidateNotice = resolveSnapshotUpdateNotice(completedVersion, latestCandidate);
      return candidateNotice?.state === 'available' ? candidateNotice : undefined;
    },
    [isStaleVersionExcluded],
  );

  const executeRefresh = useCallback(
    async (
      manifestOverride?: SnapshotManifest,
      isSilent = false,
      options?: {
        shouldAbort?: () => boolean;
        excludeVersion?: string;
        clearManualSnapshotOnSuccess?: boolean;
        notifyOnSilentSuccess?: boolean;
      },
    ): Promise<boolean> => {
      if (disposedRef.current || options?.shouldAbort?.()) return false;
      const currentNotice = updateNoticeRef.current;
      const requestedManifest =
        manifestOverride ||
        (currentNotice &&
        (currentNotice.state === 'available' ||
          currentNotice.state === 'failed' ||
          currentNotice.state === 'ready')
          ? currentNotice.manifest
          : undefined);
      if (!requestedManifest) return false;
      const targetManifest = options?.excludeVersion && manifestOverride
        ? manifestOverride
        : resolveLatestSnapshotManifest(resolveObservedManifest(requestedManifest, options?.excludeVersion));

      const isTargetExcluded = Boolean(
        targetManifest.version &&
        (targetManifest.version === options?.excludeVersion ||
          isStaleVersionExcluded(targetManifest.version)),
      );
      if (isTargetExcluded) {
        return false;
      }

      const active = activeRefreshRef.current;
      if (active || refreshRequestIdRef.current !== undefined) {
        if (isSilent || !active || !active.isSilent) {
          return false;
        }
        if (active.version === targetManifest.version) {
          if (joiningExplicitRefreshRef.current?.version === targetManifest.version) {
            return false;
          }
          const joinEntryRequestId = requestIdRef.current;
          const joinToken = ++joinTokenRef.current;
          joiningExplicitRefreshRef.current = { version: targetManifest.version, token: joinToken };
          let silentSucceeded = false;
          try {
            silentSucceeded = await active.promise;
          } finally {
            if (joiningExplicitRefreshRef.current?.token === joinToken) {
              joiningExplicitRefreshRef.current = undefined;
            }
          }
          if (
            disposedRef.current ||
            options?.shouldAbort?.() ||
            requestIdRef.current !== joinEntryRequestId
          ) {
            return false;
          }
          if (silentSucceeded && versionRef.current === targetManifest.version) {
            setProgress({
              value: 100,
              label: tStatic('数据已更新', 'Data updated'),
              detail: '',
              active: false,
            });
            const pendingNewerNotice = resolvePendingNewerAvailableNotice(targetManifest.version);
            if (pendingNewerNotice) {
              setUpdateNotice(pendingNewerNotice);
            } else {
              setUpdateNotice((prev) =>
                prev?.state === 'available' &&
                prev.manifest.version !== targetManifest.version &&
                !isStaleVersionExcluded(prev.manifest.version)
                  ? prev
                  : { state: 'ready', manifest: targetManifest },
              );
              if (readyNoticeTimerRef.current !== undefined) {
                window.clearTimeout(readyNoticeTimerRef.current);
              }
              readyNoticeTimerRef.current = window.setTimeout(() => {
                readyNoticeTimerRef.current = undefined;
                setUpdateNotice((prev) =>
                  prev?.state === 'ready' && prev.manifest.version === targetManifest.version
                    ? undefined
                    : prev,
                );
              }, 4000);
            }
            toast.success(tStatic('数据已更新。', 'Data updated.'));
            return true;
          }
          if (activeRefreshRef.current || refreshRequestIdRef.current !== undefined) {
            return false;
          }
        } else {
          requestIdRef.current += 1;
          refreshRequestIdRef.current = undefined;
          activeRefreshRef.current = undefined;
          joiningExplicitRefreshRef.current = undefined;
        }
      }

      const previousVersion = versionRef.current;
      const requestId = ++requestIdRef.current;
      refreshRequestIdRef.current = requestId;
      if (!isSilent) {
        setLoading(true);
        setUpdateNotice({ state: 'refreshing', manifest: targetManifest });
      }
      setError(undefined);
      const runPromise = (async (): Promise<boolean> => {
        try {
          if (
            !(await install(targetManifest, requestId, isSilent, {
              shouldAbort: options?.shouldAbort,
              excludeVersion: options?.excludeVersion,
              // 用户离开手选历史时先落盘。后台失效版本自愈仍需立即换版，停止旧版请求。
              persistBeforeSwitch: !isSilent && options?.clearManualSnapshotOnSuccess && manualSnapshotRef.current,
            })) ||
            disposedRef.current ||
            requestId !== requestIdRef.current
          ) {
            return false;
          }
          const serverActiveVersion = serverActiveVersionRef.current;
          if (serverActiveVersion) {
            await stableAdapters
              .writePreferredSnapshot({
                version: targetManifest.version,
                serverActiveVersion,
              })
              .catch((storageError) => {
                logger.warn('Failed to persist preferred snapshot', storageError);
              });
          }
          if (disposedRef.current || requestId !== requestIdRef.current) {
            return false;
          }
          if (options?.clearManualSnapshotOnSuccess) {
            manualSnapshotRef.current = false;
          }
          const pendingNewerNotice = resolvePendingNewerAvailableNotice(targetManifest.version);
          const shouldNotifySilent = Boolean(
            isSilent &&
              options?.notifyOnSilentSuccess &&
              previousVersion &&
              previousVersion !== targetManifest.version,
          );
          if (!isSilent || shouldNotifySilent) {
            if (!isSilent) {
              setProgress({
                value: 100,
                label: tStatic('数据已更新', 'Data updated'),
                detail: '',
                active: false,
              });
            }
            if (pendingNewerNotice) {
              setUpdateNotice(pendingNewerNotice);
            } else {
              setUpdateNotice((prev) =>
                prev?.state === 'available' &&
                prev.manifest.version !== targetManifest.version &&
                !isStaleVersionExcluded(prev.manifest.version)
                  ? prev
                  : { state: 'ready', manifest: targetManifest },
              );
              if (readyNoticeTimerRef.current !== undefined) {
                window.clearTimeout(readyNoticeTimerRef.current);
              }
              const clearDelayMs = shouldNotifySilent ? 5000 : 4000;
              readyNoticeTimerRef.current = window.setTimeout(() => {
                readyNoticeTimerRef.current = undefined;
                setUpdateNotice((prev) =>
                  prev?.state === 'ready' && prev.manifest.version === targetManifest.version
                    ? undefined
                    : prev,
                );
              }, clearDelayMs);
            }
            const notifyClock = formatSnapshotClock(targetManifest.sourceSnapshotAt || targetManifest.generatedAt);
            const updatedText = isSilent
              ? tfStatic('数据已自动更新至 {date}{clock}', 'Data auto-updated to {date}{clock}', {
                  date: targetManifest.snapshotDate,
                  clock: notifyClock ? ` ${notifyClock}` : '',
                })
              : tStatic('数据已更新。', 'Data updated.');
            toast.success(updatedText);
            if (
              shouldNotifySilent &&
              !notificationMutedRef.current &&
              getNotificationPermissionStatus() === 'granted' &&
              typeof sendBrowserNotification === 'function'
            ) {
              sendBrowserNotification({
                title: tStatic('库销看板数据已更新', 'Inventory Board Data Updated'),
                body: tfStatic('{date}{clock} 最新快照已自动加载', '{date}{clock} latest snapshot loaded', {
                  date: targetManifest.snapshotDate,
                  clock: notifyClock ? ` ${notifyClock}` : '',
                }),
                tag: 'daily-inventory-snapshot-update',
              });
            }
          } else if (pendingNewerNotice) {
            setUpdateNotice(pendingNewerNotice);
          } else {
            setUpdateNotice((prev) =>
              prev?.state === 'available' &&
              prev.manifest.version !== targetManifest.version &&
              !isStaleVersionExcluded(prev.manifest.version)
                ? prev
                : undefined,
            );
          }
          // 热替换成功：吸收本批次剩余阶梯，立即更新自调度排程至下一计划整点
          dispatchNextScheduleRef.current(targetManifest);
          return true;
        } catch (requestError: unknown) {
          if (disposedRef.current || requestId !== requestIdRef.current || options?.shouldAbort?.()) {
            return false;
          }
          const accessError = requestError instanceof InventoryReadAccessError ? requestError : undefined;
          if (!accessError) logger.error('Snapshot refresh failed', requestError);
          if (isSilent && accessError && accessError.kind !== 'forbidden') return false;
          let retryManifest = targetManifest;
          let message = accessError?.message
            ? tdStatic(accessError.message)
            : tStatic('数据加载失败，已保留原数据，请重试。', 'Data load failed. Previous data kept; please retry.');
          const status = getInventoryHttpErrorResponse(requestError)?.status;
          if (status === 409 || status === 404) {
            const failedVersion = targetManifest.version;
            const failedFreshness = Math.max(
              resolveVersionPointerFreshness(latestManifestRef.current, failedVersion),
              resolveVersionPointerFreshness(requestedManifest, failedVersion),
              resolveVersionPointerFreshness(targetManifest, failedVersion),
            );
            if (failedVersion) {
              recordExcludedStaleVersion(failedVersion, failedFreshness);
            }
            try {
              const { serverManifest, isLatestResponse } = await fetchLatestManifest();
              if (disposedRef.current || requestId !== requestIdRef.current || options?.shouldAbort?.()) {
                return false;
              }
              const canAdoptServer =
                isLatestResponse ||
                !latestManifestRef.current ||
                manifestFreshnessTimestamp(serverManifest) >= manifestFreshnessTimestamp(latestManifestRef.current);
              if (canAdoptServer) {
                reconcileExcludedVersionOnAdoptedManifest(serverManifest);
              }
              const manifest = resolveObservedManifest(serverManifest, options?.excludeVersion || failedVersion);
              const canAdoptManifest = canAdoptServer;
              if (canAdoptManifest) {
                onManifestObservedRef.current?.(serverManifest);
                latestManifestRef.current = manifest;
                serverActiveVersionRef.current = resolveActiveSnapshotManifest(manifest).version;
              }
              const latestManifest = resolveLatestSnapshotManifest(
                canAdoptManifest ? manifest : latestManifestRef.current || manifest,
              );
              if (!latestManifest.ready) {
                setUpdateNotice({
                  state: 'syncing',
                  readyAt: latestManifest.readyAt,
                });
                setProgress({
                  value: 100,
                  label: tStatic('数据同步中，请稍候', 'Data syncing, please wait'),
                  active: false,
                });
                return false;
              }
              if (
                latestManifest.version !== versionRef.current &&
                latestManifest.version !== options?.excludeVersion
              ) {
                retryManifest = latestManifest;
              }
              message = tStatic('数据版本已更新，请重试加载。', 'Snapshot version has updated. Please retry.');
            } catch (manifestError: unknown) {
              logger.warn(
                'Snapshot manifest refresh after conflict failed',
                manifestError instanceof InventoryReadAccessError ? manifestError.message : manifestError,
              );
            }
          }
          if (disposedRef.current || requestId !== requestIdRef.current || options?.shouldAbort?.()) {
            return false;
          }
          setUpdateNotice({ state: 'failed', manifest: retryManifest, message });
          setProgress({ value: 100, label: tStatic('加载失败，请重试', 'Load failed, please retry'), active: false });
          toast.error(message);
          return false;
        } finally {
          if (refreshRequestIdRef.current === requestId) {
            refreshRequestIdRef.current = undefined;
          }
          if (activeRefreshRef.current?.requestId === requestId) {
            activeRefreshRef.current = undefined;
          }
          if (requestId === requestIdRef.current) setLoading(false);
          runPendingManifestCheck();
        }
      })();
      activeRefreshRef.current = {
        requestId,
        version: targetManifest.version,
        isSilent,
        promise: runPromise,
      };
      return runPromise;
    },
    [fetchLatestManifest, install, resolveObservedManifest, resolvePendingNewerAvailableNotice, runPendingManifestCheck, stableAdapters],
  );

  const refreshToLatestSnapshot = useCallback(async () => {
    const notice = updateNoticeRef.current;
    const latest = latestManifestRef.current && resolveLatestSnapshotManifest(latestManifestRef.current);
    const targetOverride =
      latest?.ready && (!notice || !('manifest' in notice) || latest.version !== notice.manifest.version)
        ? latest
        : undefined;
    await executeRefresh(targetOverride, false, { clearManualSnapshotOnSuccess: true });
  }, [executeRefresh]);

  useEffect(() => {
    refreshToLatestSnapshotRef.current = async () => {
      await executeRefresh();
    };
  }, [executeRefresh]);

  const checkForSnapshotUpdate = useCallback(async () => {
    if (checkingUpdateRef.current || disposedRef.current) return;
    const manualEpoch = manualSwitchEpochRef.current;
    checkingUpdateRef.current = true;
    setCheckingUpdate(true);
    try {
      const { serverManifest, isLatestResponse } = await fetchLatestManifest();
      if (disposedRef.current || manualEpoch !== manualSwitchEpochRef.current) return;
      const canAdopt =
        isLatestResponse ||
        !latestManifestRef.current ||
        manifestFreshnessTimestamp(serverManifest) >= manifestFreshnessTimestamp(latestManifestRef.current);
      if (canAdopt) {
        reconcileExcludedVersionOnAdoptedManifest(serverManifest);
        onManifestObservedRef.current?.(serverManifest);
        latestManifestRef.current = resolveObservedManifest(serverManifest);
        serverActiveVersionRef.current = resolveActiveSnapshotManifest(serverManifest).version;
      }
      const targetManifest = resolveLatestSnapshotManifest(latestManifestRef.current || serverManifest);
      const serverLatest = resolveLatestSnapshotManifest(serverManifest);
      const nextNotice = resolveSnapshotUpdateNotice(versionRef.current, targetManifest);
      if (nextNotice?.state === 'syncing') {
        setUpdateNotice(nextNotice);
        toast.info(tStatic('后台正在同步生成新快照，完成后会自动更新。', 'Generating a new snapshot in the background; it will update automatically when ready.'));
        return;
      }
      // 失效版本会被替换为当前可用快照。只有服务端原始清单也确认该版本时，才能提示最新。
      if (
        isStaleVersionExcluded(targetManifest.version) ||
        (!nextNotice && (!canAdopt || !serverLatest.ready || serverLatest.version !== targetManifest.version))
      ) {
        toast.info(tStatic('最新快照暂不可用，已保留当前数据，请稍后重试。', 'Latest snapshot is temporarily unavailable. Current data is kept; please retry later.'));
        return;
      }
      if (nextNotice?.state === 'available') {
        await executeRefresh(targetManifest, false, { clearManualSnapshotOnSuccess: true });
        return;
      }
      toast.info(tStatic('当前已是最新快照数据。', 'Already using the latest snapshot.'));
    } catch (checkError: unknown) {
      const accessError = checkError instanceof InventoryReadAccessError ? checkError : undefined;
      if (!accessError) logger.warn('Manual snapshot update check failed', checkError);
      toast.error(
        accessError?.message
          ? tdStatic(accessError.message)
          : tStatic('检查更新失败，请稍后重试。', 'Failed to check for updates. Please retry later.'),
      );
    } finally {
      checkingUpdateRef.current = false;
      if (!disposedRef.current) {
        setCheckingUpdate(false);
      }
    }
  }, [executeRefresh, fetchLatestManifest, isStaleVersionExcluded, reconcileExcludedVersionOnAdoptedManifest, resolveObservedManifest]);

  const loadDashboard = useCallback(async (): Promise<boolean> => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(undefined);
    let cachedSnapshot: DailyInventorySnapshot | undefined;
    try {
      // 消除串行网络瀑布流：立即并行发起远端 manifest 检查与本地 IndexedDB 快照读取
      const manifestPromise = fetchLatestManifest();
      // 清单可能先于 IndexedDB 返回，提前接住拒绝，稍后由加载流程统一处理。
      void manifestPromise.catch(() => undefined);

      setProgress({
        value: 12,
        label: tStatic('读取本地缓存…', 'Reading local cache…'),
        detail: tStatic('检查本地数据', 'Checking cached data'),
        active: true,
      });
      const [activeVersion, preferredSnapshot] = await Promise.all([
        stableAdapters.readActiveVersion(),
        stableAdapters.readPreferredSnapshot(),
      ]);
      if (activeVersion) {
        const readCached = await stableAdapters.readSnapshot(activeVersion);
        if (readCached && !isSnapshotCompatibleWithClientSchema(readCached)) {
          logger.warn('Ignoring incompatible cached snapshot missing required Vietnam schema columns', {
            version: readCached.manifest?.version,
          });
        } else if (readCached) {
          cachedSnapshot = readCached;
          if (requestId === requestIdRef.current && !versionRef.current)
            applyCurrentSnapshot(cachedSnapshot, true);
        }
      }
      setProgress({
        value: 25,
        label: tStatic('检查数据版本…', 'Checking data version…'),
        detail: tStatic('比对服务端版本', 'Comparing server version'),
        active: true,
      });
      const { serverManifest, isLatestResponse } = await manifestPromise;
      const manifest = resolveObservedManifest(serverManifest);
      if (requestId !== requestIdRef.current) return false;
      const canAdoptManifest =
        isLatestResponse ||
        !latestManifestRef.current ||
        manifestFreshnessTimestamp(manifest) >= manifestFreshnessTimestamp(latestManifestRef.current);
      const effectiveManifest = canAdoptManifest ? manifest : latestManifestRef.current!;
      if (canAdoptManifest) {
        latestManifestRef.current = manifest;
        serverActiveVersionRef.current = resolveActiveSnapshotManifest(manifest).version;
      }
      lastCheckTimeRef.current = Date.now();
      onManifestObservedRef.current?.(serverManifest);
      const activeManifest = resolveActiveSnapshotManifest(effectiveManifest);
      const latestManifest = resolveLatestSnapshotManifest(effectiveManifest);
      if (cachedSnapshot && !isSnapshotCompatibleWithClientSchema(cachedSnapshot, activeManifest)) {
        cachedSnapshot = undefined;
      }
      if (cachedSnapshot && cachedSnapshot.manifest.version !== versionRef.current &&
        resolveLatestSnapshotManifest(resolveObservedManifest(cachedSnapshot.manifest)).version === cachedSnapshot.manifest.version &&
        (cachedSnapshot.manifest.version === activeManifest.version ||
          shouldKeepPreferredSnapshot(cachedSnapshot.manifest, preferredSnapshot, activeManifest))) {
        applyCurrentSnapshot(cachedSnapshot, true);
      }
      if (
        cachedSnapshot &&
        shouldKeepPreferredSnapshot(
          cachedSnapshot.manifest,
          preferredSnapshot,
          activeManifest,
        )
      ) {
        const nextNotice = resolveSnapshotUpdateNotice(
          cachedSnapshot.manifest.version,
          latestManifest,
        );
        if (nextNotice?.state === 'available') {
          void stableAdapters.pruneSnapshots?.(cachedSnapshot.manifest.version)?.catch(() => undefined);
          void executeRefresh(latestManifest);
          return true;
        }
        setUpdateNotice(nextNotice);
        setProgress({
          value: 100,
          label:
            nextNotice?.state === 'syncing'
              ? tStatic('已加载本地数据，后台同步中', 'Cached data loaded; syncing in background')
              : tStatic('本地数据已就绪', 'Local data ready'),
          active: false,
        });
        void stableAdapters.pruneSnapshots?.(cachedSnapshot.manifest.version)?.catch(() => undefined);
        return true;
      }
      if (preferredSnapshot) {
        await stableAdapters.clearPreferredSnapshot().catch((storageError) => {
          logger.warn('Failed to clear stale preferred snapshot', storageError);
        });
      }
      if (cachedSnapshot?.manifest.version === activeManifest.version) {
        void refreshAppliedPointerFreshness(effectiveManifest).catch(() => undefined);
        const nextNotice = resolveSnapshotUpdateNotice(
          activeManifest.version,
          latestManifest,
        );
        if (nextNotice?.state === 'available') {
          void stableAdapters.pruneSnapshots?.(cachedSnapshot.manifest.version)?.catch(() => undefined);
          void executeRefresh(latestManifest);
          return true;
        }
        setUpdateNotice(nextNotice);
        setProgress({
          value: 100,
          label:
            nextNotice?.state === 'syncing'
              ? tStatic('数据已就绪，后台同步中', 'Data ready; syncing in background')
              : tStatic('数据已就绪', 'Data ready'),
          active: false,
        });
        void stableAdapters.pruneSnapshots?.(cachedSnapshot.manifest.version)?.catch(() => undefined);
        return true;
      }
      if (!activeManifest.ready) {
        const nextNotice = resolveSnapshotUpdateNotice(
          versionRef.current,
          latestManifest,
        );
        setUpdateNotice(
          nextNotice || {
            state: 'syncing',
            readyAt: activeManifest.readyAt,
          },
        );
        setProgress({
          value: 100,
          label: tStatic('数据同步中，请稍候', 'Data syncing, please wait'),
          active: false,
        });
        return false;
      }
      const targetManifestToInstall = latestManifest.ready
        ? latestManifest
        : activeManifest;
      let installedManifest = targetManifestToInstall;
      let noticeSourceManifest = latestManifest;
      try {
        if (!(await install(targetManifestToInstall, requestId))) return false;
      } catch (installError: unknown) {
        const status = getInventoryHttpErrorResponse(installError)?.status;
        if (status === 409 || status === 404) {
          logger.warn(
            'Initial snapshot install encountered stale version or offline snapshot, retrying with fresh manifest',
            installError,
          );
          const failedVersion = targetManifestToInstall.version;
          const failedFreshness = Math.max(
            resolveVersionPointerFreshness(latestManifestRef.current, failedVersion),
            resolveVersionPointerFreshness(targetManifestToInstall, failedVersion),
          );
          if (failedVersion) {
            recordExcludedStaleVersion(failedVersion, failedFreshness);
          }
          const { serverManifest, isLatestResponse } = await fetchLatestManifest();
          if (requestId !== requestIdRef.current) return false;
          const prevLatestVersion = latestManifestRef.current
            ? resolveLatestSnapshotManifest(latestManifestRef.current).version
            : undefined;
          const prevIsExcluded = Boolean(
            prevLatestVersion &&
              (prevLatestVersion === failedVersion ||
                isStaleVersionExcluded(prevLatestVersion)),
          );
          const canAdoptServer =
            isLatestResponse ||
            !latestManifestRef.current ||
            prevIsExcluded ||
            manifestFreshnessTimestamp(serverManifest) >= manifestFreshnessTimestamp(latestManifestRef.current);
          if (canAdoptServer) {
            reconcileExcludedVersionOnAdoptedManifest(serverManifest);
          }
          const freshManifest = resolveObservedManifest(serverManifest, failedVersion);
          const canAdoptFresh = canAdoptServer;
          const effectiveFresh = canAdoptFresh ? freshManifest : latestManifestRef.current!;
          if (canAdoptFresh) {
            onManifestObservedRef.current?.(serverManifest);
            latestManifestRef.current = freshManifest;
            serverActiveVersionRef.current = resolveActiveSnapshotManifest(freshManifest).version;
          }
          const freshLatest = resolveLatestSnapshotManifest(effectiveFresh);
          const freshActive = resolveActiveSnapshotManifest(effectiveFresh);
          const nextCandidate =
            freshLatest.ready && freshLatest.version !== failedVersion
              ? freshLatest
              : freshActive.ready && freshActive.version !== failedVersion
                ? freshActive
                : undefined;
          if (nextCandidate) {
            if (!(await install(nextCandidate, requestId))) return false;
            installedManifest = nextCandidate;
            noticeSourceManifest = effectiveFresh;
          } else {
            return false;
          }
        } else {
          throw installError;
        }
      }
      await stableAdapters.clearPreferredSnapshot().catch((storageError) => {
        logger.warn('Failed to clear preferred snapshot', storageError);
      });
      const nextNotice = resolveSnapshotUpdateNotice(
        installedManifest.version,
        noticeSourceManifest,
      );
      if (nextNotice?.state === 'available') {
        void executeRefresh(noticeSourceManifest);
        return true;
      }
      setUpdateNotice(nextNotice);
      setProgress({
        value: 100,
        label:
          nextNotice?.state === 'syncing'
            ? tStatic('数据已加载，后台同步中', 'Data loaded; syncing in background')
            : tStatic('数据已就绪', 'Data ready'),
        active: false,
      });
      return true;
    } catch (requestError: unknown) {
      const message = tdStatic(extractDashboardLoadErrorMessage(requestError));
      logger.error('Dashboard API load failed', message);
      setError(message);
      setProgress({
        value: 100,
        label: cachedSnapshot
          ? tStatic('已使用本地缓存', 'Using local cache')
          : tStatic('数据加载失败', 'Data load failed'),
        active: false,
      });
      return false;
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [
    applyCurrentSnapshot,
    executeRefresh,
    fetchLatestManifest,
    install,
    refreshAppliedPointerFreshness,
    resolveObservedManifest,
    stableAdapters,
  ]);

  const scheduleConfigRef = useRef<SyncScheduleConfig>(DEFAULT_SYNC_SCHEDULE_CONFIG);
  const scheduledProbeRef = useRef<{ timer: number; plan: ProbePlan } | undefined>(undefined);
  const dispatchNextScheduleRef = useRef<(manifest?: SnapshotManifest) => void>(
    () => {},
  );
  // 辅助函数：根据 scheduleConfig 统一计算下一个探测完成点（前后端共享计算）
  const getNextSyncProbeTime = useCallback((nextSyncAt?: string | null): number => {
    if (nextSyncAt) {
      const ts = new Date(nextSyncAt).getTime();
      if (!Number.isNaN(ts) && ts > Date.now()) return ts;
    }
    const isCurrentBatchReady = Boolean(
      latestManifestRef.current?.version === versionRef.current &&
      isSnapshotCurrentBatchReady(latestManifestRef.current, scheduleConfigRef.current)
    );
    const iso = calculateNextSyncProbeTime(scheduleConfigRef.current, new Date(), {
      skipCurrentHourLadders: isCurrentBatchReady,
    });
    return new Date(iso).getTime();
  }, []);

  // 前后台切换只改变本次唤醒时间，保留原计划点和首次排定的兜底截止时间。
  const armProbe = useCallback((plan: ProbePlan) => {
    window.clearTimeout(scheduledProbeRef.current?.timer);
    const foregroundAt = typeof document !== 'undefined' && document.visibilityState === 'visible'
      ? plan.foregroundAt
      : undefined;
    const delay = Math.max(1000, (foregroundAt ?? plan.at) - Date.now());
    const timer = window.setTimeout(() => {
      scheduledProbeRef.current = undefined;
      void checkForUpdateRef.current(plan.targeted && foregroundAt === undefined);
    }, delay);
    scheduledProbeRef.current = { timer, plan };
  }, []);

  const scheduleNextProbe = useCallback((nextSyncAt?: string | null) => {
    const targetTs = getNextSyncProbeTime(nextSyncAt);
    const fallbackTs = Date.now() + FOREGROUND_FALLBACK_PROBE_MS;
    const isCurrentBatchReady = Boolean(
      latestManifestRef.current?.version === versionRef.current &&
      isSnapshotCurrentBatchReady(latestManifestRef.current, scheduleConfigRef.current),
    );
    armProbe({
      at: targetTs,
      targeted: true,
      foregroundAt: isCurrentBatchReady && fallbackTs < targetTs ? fallbackTs : undefined,
    });
  }, [armProbe, getNextSyncProbeTime]);

  const clearManifestTimers = useCallback(() => {
    window.clearTimeout(scheduledProbeRef.current?.timer);
    scheduledProbeRef.current = undefined;
    if (readyNoticeTimerRef.current !== undefined) {
      window.clearTimeout(readyNoticeTimerRef.current);
      readyNoticeTimerRef.current = undefined;
    }
  }, []);

  const dispatchNextSchedule = useCallback((manifest?: SnapshotManifest) => {
    if (disposedRef.current || getInventorySessionIssue()) return;
    if (manifest?.scheduleConfig) {
      scheduleConfigRef.current = manifest.scheduleConfig;
    }
    // 手动生成可能超过网关等待时限；有限跟踪后台结果，避免再等15分钟。
    if (generationWatchUntilRef.current > Date.now()) {
      armProbe({ at: Date.now() + 15_000, targeted: false });
      return;
    }
    scheduleNextProbe(manifest?.nextSyncAt);
  }, [armProbe, scheduleNextProbe]);

  useEffect(() => {
    dispatchNextScheduleRef.current = dispatchNextSchedule;
  }, [dispatchNextSchedule]);

  const checkForUpdate = useCallback(async (isTargetedScheduled = false, hintVersion?: string, retrySession = false) => {
    if (disposedRef.current || (!retrySession && getInventorySessionIssue())) return;
    if (manifestCheckRef.current) {
      pendingManifestCheckRef.current = retrySession
        ? 'retry-session'
        : pendingManifestCheckRef.current ?? 'background';
      return;
    }
    const canObserveHintDuringSilent = Boolean(
      hintVersion &&
        activeRefreshRef.current?.isSilent &&
        activeRefreshRef.current.version !== hintVersion &&
        !isStaleVersionExcluded(hintVersion),
    );
    if (refreshRequestIdRef.current !== undefined && !canObserveHintDuringSilent) {
      if (retrySession) pendingManifestCheckRef.current = 'retry-session';
      // 静默热更进行中：常规轮询跳过，但必须续上自调度链，避免探测永久中断
      dispatchNextSchedule();
      return;
    }
    manifestCheckRef.current = true;
    const requestId = requestIdRef.current;
    lastCheckTimeRef.current = Date.now();
    // 顶层响应才带 scheduleConfig / nextSyncAt，内层 latestManifest 不含调度元数据
    let latestResponseManifest: SnapshotManifest | undefined;
    // 精准预约分支会自行安排重试定时器，此时不得再被最终兜底排程覆盖
    let isProbeRescheduled = false;
    try {
      const { serverManifest, isLatestResponse } = await fetchLatestManifest();
      const stillAllowedDuringSilent = Boolean(
        hintVersion &&
          activeRefreshRef.current?.isSilent &&
          activeRefreshRef.current.version !== hintVersion,
      );
      if (
        requestId !== requestIdRef.current ||
        getInventorySessionIssue() ||
        (refreshRequestIdRef.current !== undefined && !stillAllowedDuringSilent)
      )
        return;
      const canAdoptManifest =
        isLatestResponse ||
        !latestManifestRef.current ||
        manifestFreshnessTimestamp(serverManifest) >= manifestFreshnessTimestamp(latestManifestRef.current);
      if (!canAdoptManifest) return;
      latestResponseManifest = serverManifest;
      reconcileExcludedVersionOnAdoptedManifest(serverManifest);
      const manifest = resolveObservedManifest(serverManifest);
      latestManifestRef.current = manifest;
      onManifestObservedRef.current?.(serverManifest);
      const latestManifest = resolveLatestSnapshotManifest(manifest);
      serverActiveVersionRef.current =
        resolveActiveSnapshotManifest(manifest).version;

      // 如果仍在同步防抖中，并且服务端给出了确切 readyAt，进行第 2 次精准预约探测
      if (!latestManifest.ready && latestManifest.readyAt && isTargetedScheduled) {
        const readyTs = new Date(latestManifest.readyAt).getTime();
        const retryDelay = Math.max(2000, readyTs - Date.now() + 2000);
        armProbe({ at: Date.now() + retryDelay, targeted: false });
        isProbeRescheduled = true;
        return;
      }
      const nextNotice = resolveSnapshotUpdateNotice(
        versionRef.current,
        latestManifest,
      );

      if (nextNotice?.state === 'available') {
        if (manualSnapshotRef.current || activeRefreshRef.current?.isSilent) {
          setUpdateNotice(nextNotice);
          return;
        }
        // 计划点只接收本批次快照，避免先下载上一批、几分钟后又下载本批。
        if (isTargetedScheduled && versionRef.current && !isSnapshotCurrentBatchReady(
          latestManifest, manifest.scheduleConfig || scheduleConfigRef.current,
        )) {
          setUpdateNotice(nextNotice);
          return;
        }
        // 热替换成功并弹出轻量通知（含 Toast 与开启授权后的桌面通知）
        await executeRefresh(latestManifest, true, { notifyOnSilentSuccess: true });
        if (versionRef.current === latestManifest.version) generationWatchUntilRef.current = 0;
        return;
      }

      if (nextNotice === undefined && latestManifest.version === versionRef.current) {
        void refreshAppliedPointerFreshness(manifest).catch(() => undefined);
      }

      setUpdateNotice(nextNotice);
    } catch (requestError: unknown) {
      if (requestError instanceof InventoryReadAccessError) {
        if (requestError.kind === 'forbidden') logger.warn('Snapshot update check failed', requestError.message);
      } else {
        logger.warn('Snapshot update check failed', requestError);
      }
    } finally {
      manifestCheckRef.current = false;
      if (!isProbeRescheduled && !disposedRef.current) {
        // 续上自调度链，已暂停的会话由重连成功后重新排程。
        dispatchNextSchedule(latestResponseManifest);
      }
      runPendingManifestCheck();
    }
  }, [armProbe, dispatchNextSchedule, executeRefresh, fetchLatestManifest, isStaleVersionExcluded, refreshAppliedPointerFreshness, resolveObservedManifest, runPendingManifestCheck]);

  useEffect(() => {
    checkForUpdateRef.current = checkForUpdate;
  }, [checkForUpdate]);

  useEffect(() => subscribeInventorySession(() => {
    if (getInventorySessionIssue()) {
      if (pendingManifestCheckRef.current === 'background') pendingManifestCheckRef.current = undefined;
      clearManifestTimers();
    } else {
      dispatchNextSchedule(latestManifestRef.current);
    }
  }), [clearManifestTimers, dispatchNextSchedule]);

  const retrySnapshotSession = useCallback(async () => {
    if (versionRef.current) {
      await checkForUpdateRef.current(false, undefined, true);
    } else {
      await loadDashboard();
    }
  }, [loadDashboard]);

  useEffect(() => {
    const receive = (hint: SnapshotRefreshHint) => {
      if (!hint || !Number.isFinite(hint.requestedAt)) return;
      if (hint.generationStarted) {
        generationWatchUntilRef.current = Math.min(Date.now(), hint.requestedAt) + 15 * 60_000;
        dispatchNextSchedule();
      }
      if (hint.version && hint.version !== versionRef.current) void checkForUpdateRef.current(false, hint.version);
    };
    const onRefresh = (event: Event) => receive((event as CustomEvent<SnapshotRefreshHint>).detail);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== SNAPSHOT_REFRESH_STORAGE_KEY || !event.newValue) return;
      try { receive(JSON.parse(event.newValue)); } catch { /* 忽略非刷新提示 */ }
    };
    window.addEventListener(SNAPSHOT_REFRESH_EVENT, onRefresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SNAPSHOT_REFRESH_EVENT, onRefresh);
      window.removeEventListener('storage', onStorage);
    };
  }, [dispatchNextSchedule]);

  useEffect(() => {
    disposedRef.current = false;
    lifecycleEpochRef.current += 1;
    let isMounted = true;
    void loadDashboard().then(() => {
      if (isMounted) {
        // 首次排程必须走 dispatchNextSchedule：按服务端模式（targeted）
        // 与顶层 manifest 下发的 scheduleConfig / nextSyncAt 初始化，禁止绕过模式判断
        dispatchNextSchedule(latestManifestRef.current);
      }
    });
    return () => {
      isMounted = false;
      disposedRef.current = true;
      pendingManifestCheckRef.current = undefined;
      lifecycleEpochRef.current += 1;
      requestIdRef.current += 1;
      clearManifestTimers();
    };
  }, [clearManifestTimers, dispatchNextSchedule, loadDashboard]);

  // 实时热重载：监听配置变更事件（跨组件与跨标签页同步更新调度定时）
  useEffect(() => {
    const handleConfigChange = (event: Event) => {
      const customEvent = event as CustomEvent<SyncScheduleConfig>;
      if (customEvent.detail) {
        scheduleConfigRef.current = customEvent.detail;
        dispatchNextSchedule();
      }
    };
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === SYNC_SCHEDULE_CONFIG_STORAGE_KEY && e.newValue) {
        try {
          const config = JSON.parse(e.newValue);
          scheduleConfigRef.current = config;
          dispatchNextSchedule();
        } catch (storageError: unknown) {
          logger.warn('Failed to parse schedule config from storage', storageError);
        }
      }
    };
    window.addEventListener(SYNC_SCHEDULE_CONFIG_UPDATED_EVENT, handleConfigChange);
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener(SYNC_SCHEDULE_CONFIG_UPDATED_EVENT, handleConfigChange);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [dispatchNextSchedule]);

  useEffect(() => {
    let debounceTimer: number | undefined;

    // 切回页面或窗口重新聚焦时核验轻量 Manifest，20秒节流避免频繁切换重复请求。
    const onVisibilityChange = () => {
      if (debounceTimer !== undefined) {
        window.clearTimeout(debounceTimer);
        debounceTimer = undefined;
      }
      if (document.visibilityState !== 'visible' || Date.now() - lastCheckTimeRef.current < VISIBILITY_COOLDOWN_MS) {
        const plan = scheduledProbeRef.current?.plan;
        if (plan?.foregroundAt !== undefined) armProbe(plan);
        return;
      }
      debounceTimer = window.setTimeout(() => {
        debounceTimer = undefined;
        if (Date.now() - lastCheckTimeRef.current < VISIBILITY_COOLDOWN_MS) return;
        void checkForUpdate(false);
      }, VISIBILITY_DEBOUNCE_MS);
    };

    // 已废除固定间隔盲轮询：保留计划点靶向探测、可见/聚焦唤醒与小时内 5 分钟前景兜底
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onVisibilityChange);
    return () => {
      if (debounceTimer !== undefined) {
        window.clearTimeout(debounceTimer);
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onVisibilityChange);
    };
  }, [armProbe, checkForUpdate]);

  const dismissUpdateNotice = useCallback(() => {
    setUpdateNotice(undefined);
  }, []);

  /**
   * 当子资源请求因旧版本已归档/下线返回 404/409 时，重拉清单并静默热替换到最新可用就绪快照。
   */
  const recoverStaleSnapshotVersion = useCallback(
    async (
      staleVersion: string,
      shouldAbort?: () => boolean,
    ): Promise<SnapshotManifest | undefined> => {
      const epoch = lifecycleEpochRef.current;
      const entryRequestId = requestIdRef.current;
      const entryManualEpoch = manualSwitchEpochRef.current;
      if (staleVersion) {
        const staleFreshness = Math.max(
          resolveVersionPointerFreshness(latestManifestRef.current, staleVersion),
          appliedSnapshotRef.current?.snapshot.manifest.version === staleVersion
            ? resolveVersionPointerFreshness(appliedSnapshotRef.current.snapshot.manifest, staleVersion)
            : 0,
        );
        recordExcludedStaleVersion(staleVersion, staleFreshness);
      }
      const isPreemptedByManual = () =>
        manualSwitchInFlightCountRef.current > 0 ||
        manualSwitchEpochRef.current !== entryManualEpoch;
      const isPreRefreshAborted = () =>
        disposedRef.current ||
        epoch !== lifecycleEpochRef.current ||
        requestIdRef.current !== entryRequestId ||
        isPreemptedByManual() ||
        Boolean(shouldAbort?.());
      try {
        if (isPreRefreshAborted()) return undefined;
        const { serverManifest, isLatestResponse } = await fetchLatestManifest();
        if (isPreRefreshAborted()) return undefined;
        const canAdoptManifest =
          isLatestResponse ||
          !latestManifestRef.current ||
          manifestFreshnessTimestamp(serverManifest) >= manifestFreshnessTimestamp(latestManifestRef.current);
        if (canAdoptManifest) {
          reconcileExcludedVersionOnAdoptedManifest(serverManifest);
          onManifestObservedRef.current?.(serverManifest);
        }
        const rawLatest = resolveLatestSnapshotManifest(serverManifest);
        const rawActive = resolveActiveSnapshotManifest(serverManifest);
        const observed = resolveObservedManifest(serverManifest, staleVersion);
        const observedLatest = resolveLatestSnapshotManifest(observed);
        const observedActive = resolveActiveSnapshotManifest(observed);
        if (canAdoptManifest) {
          serverActiveVersionRef.current = observedActive.version;
        }
        const candidatePool = [observedLatest, observedActive, rawLatest, rawActive];
        const candidate = candidatePool.find((item) =>
          Boolean(
            item.ready &&
              item.version &&
              item.version !== staleVersion &&
              !isStaleVersionExcluded(item.version),
          ),
        );
        if (canAdoptManifest || !latestManifestRef.current) {
          latestManifestRef.current =
            candidate && resolveLatestSnapshotManifest(observed).version === staleVersion
              ? { ...observed, latestManifest: candidate }
              : observed;
        }
        if (!candidate) {
          return undefined;
        }
        if (isPreRefreshAborted()) return undefined;
        const installed = await executeRefresh(candidate, true, {
          shouldAbort: () =>
            disposedRef.current ||
            epoch !== lifecycleEpochRef.current ||
            isPreemptedByManual() ||
            Boolean(shouldAbort?.()),
          excludeVersion: staleVersion,
          clearManualSnapshotOnSuccess: true,
        });
        if (!installed || disposedRef.current || versionRef.current !== candidate.version) {
          return undefined;
        }
        return candidate;
      } catch (recoveryError: unknown) {
        if (!(recoveryError instanceof InventoryReadAccessError)) {
          logger.warn('Failed to recover stale snapshot version from manifest', recoveryError);
        }
        return undefined;
      }
    },
    [executeRefresh, fetchLatestManifest, resolveObservedManifest],
  );

  const recoverActiveSnapshotVersion = useCallback(
    async (staleVersion: string, shouldAbort: () => boolean) => {
      const isSuperseded = () =>
        manualSnapshotRef.current ||
        versionRef.current !== staleVersion ||
        Boolean(getInventorySessionIssue()) ||
        shouldAbort();
      if (isSuperseded()) return undefined;
      return recoverStaleSnapshotVersion(staleVersion, isSuperseded);
    },
    [recoverStaleSnapshotVersion],
  );

  return {
    loading,
    checkingUpdate,
    error,
    progress,
    updateNotice,
    dismissUpdateNotice,
    notificationPermission,
    notificationMuted,
    requestNotificationPermission,
    toggleNotificationPermission,
    loadDashboard,
    checkForSnapshotUpdate,
    refreshToLatestSnapshot,
    applyInstalledSnapshot,
    recoverStaleSnapshotVersion,
    recoverActiveSnapshotVersion,
    retrySnapshotSession,
  };
}
