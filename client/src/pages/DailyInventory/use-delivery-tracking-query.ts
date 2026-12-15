import { useEffect, useMemo, useRef, useState } from 'react';
import { tdStatic, tStatic } from '@/i18n';
import type {
  DeliveryTrackingPageDto,
  DeliveryTrackingQuery,
  DeliveryTrackingRowsDto,
} from '@shared/delivery-tracking-query';
import { fetchDeliveryTrackingPage, fetchDeliveryTrackingRows } from './delivery-tracking-query-service';

const MAX_CACHED_QUERY_PAGES = 32;

type CachedQueryPage = {
  key: string;
  query: DeliveryTrackingQuery;
  data: DeliveryTrackingPageDto;
};

type QueryCacheState = {
  version: string | undefined;
  retry: number;
  entries: Map<string, CachedQueryPage>;
  lastSettled: CachedQueryPage | null;
  error: { key: string; message: string } | null;
};

function isMatchingCacheContext(
  cache: QueryCacheState | null | undefined,
  version: string | undefined,
  retry: number,
): cache is QueryCacheState {
  return Boolean(cache && cache.version === version && cache.retry === retry);
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? tdStatic(error.message)
    : tStatic('货期数据读取失败', 'Failed to load delivery tracking data');
}

export function useDeliveryTrackingQuery(
  version: string | undefined,
  query: DeliveryTrackingQuery,
  requestedCount: number,
  active: boolean,
  retry: number,
) {
  const key = JSON.stringify([version, query]);
  const [cacheState, setCacheState] = useState<QueryCacheState | null>(null);
  const cache = isMatchingCacheContext(cacheState, version, retry) ? cacheState : null;
  const exactEntry = cache?.entries.get(key) ?? null;
  const exactPage = exactEntry?.data ?? null;
  const currentError = cache?.error?.key === key ? cache.error.message : undefined;
  const fallbackEntry = !exactEntry && !currentError ? (cache?.lastSettled ?? null) : null;
  const displayedEntry = exactEntry ?? fallbackEntry;
  const page = displayedEntry?.data ?? null;
  const displayedQuery = displayedEntry?.query ?? query;
  const population = exactPage?.population ?? cache?.lastSettled?.data.population ?? null;
  const offset = exactPage?.groups.length ?? 0;
  const resolvedVersion = exactPage?.version ?? cache?.lastSettled?.data.version;
  const total = exactPage?.totalGroups;
  const isInitialLoading = Boolean(active && version && !page && !currentError);
  const isRefreshing = Boolean(
    active && version && !exactPage && Boolean(fallbackEntry) && !currentError,
  );

  useEffect(() => {
    if (!active || !version) return;
    if (total !== undefined && offset >= Math.min(total, requestedCount)) {
      // 命中缓存时同步刷新真 LRU 顺位与 lastSettled，避免 A→B→A→C 过渡错回退 B
      setCacheState((previous) => {
        if (!isMatchingCacheContext(previous, version, retry)) return previous;
        const hit = previous.entries.get(key);
        if (!hit) return previous;
        let lastKey: string | undefined;
        for (const candidateKey of previous.entries.keys()) {
          lastKey = candidateKey;
        }
        if (lastKey === key && previous.lastSettled?.key === key) return previous;
        const nextEntries = new Map(previous.entries);
        if (lastKey !== key) {
          nextEntries.delete(key);
          nextEntries.set(key, hit);
        }
        return {
          ...previous,
          entries: nextEntries,
          lastSettled: hit,
        };
      });
      return;
    }
    const abort = new AbortController();
    setCacheState((previous) => {
      if (!isMatchingCacheContext(previous, version, retry)) {
        return previous;
      }
      return previous.error?.key === key ? { ...previous, error: null } : previous;
    });
    void fetchDeliveryTrackingPage(resolvedVersion ?? version, query, offset, abort.signal)
      .then((data) => {
        if (abort.signal.aborted) return;
        setCacheState((previous) => {
          const activeCache = isMatchingCacheContext(previous, version, retry) ? previous : null;
          const nextEntries = new Map(activeCache ? activeCache.entries : undefined);
          const existing = nextEntries.get(key)?.data;
          const mergedData: DeliveryTrackingPageDto = {
            ...data,
            groups: [...(offset && existing ? existing.groups : []), ...data.groups],
          };
          nextEntries.delete(key);
          nextEntries.set(key, { key, query, data: mergedData });
          while (nextEntries.size > MAX_CACHED_QUERY_PAGES) {
            const oldestKey = nextEntries.keys().next().value;
            if (oldestKey === undefined) break;
            nextEntries.delete(oldestKey);
          }
          return {
            version,
            retry,
            entries: nextEntries,
            lastSettled: { key, query, data: mergedData },
            error: activeCache?.error?.key === key ? null : (activeCache?.error ?? null),
          };
        });
      })
      .catch((error) => {
        if (abort.signal.aborted) return;
        const message = errorMessage(error);
        setCacheState((previous) => {
          const activeCache = isMatchingCacheContext(previous, version, retry) ? previous : null;
          return {
            version,
            retry,
            entries: activeCache ? activeCache.entries : new Map<string, CachedQueryPage>(),
            lastSettled: activeCache ? activeCache.lastSettled : null,
            error: { key, message },
          };
        });
      });
    return () => abort.abort();
  }, [active, key, offset, query, requestedCount, resolvedVersion, retry, total, version]);

  return {
    page,
    exactPage,
    population,
    displayedQuery,
    isInitialLoading,
    isRefreshing,
    error: currentError,
  };
}

type GroupDetails = { result?: DeliveryTrackingRowsDto; error?: string };

export function useDeliveryTrackingGroupDetails(
  version: string | undefined,
  query: DeliveryTrackingQuery,
  expandedKeys: readonly string[],
  active: boolean,
  retry: number,
) {
  const queryRef = useRef(query);
  queryRef.current = query;
  // 服务端 kind: 'group' 会固定按 topic: 'all' 穿透筛选且不依赖 sort，避免切换排序或专题时无谓重拉已展开分组。
  const requestKey = JSON.stringify([
    version,
    query.view,
    query.prScope ?? null,
    query.styleScope ?? null,
    { ...query.filters, topic: 'all' },
    retry,
  ]);
  const [result, setResult] = useState<{ key: string; groups: Map<string, GroupDetails> }>();
  const groups = useMemo(() => (result?.key === requestKey ? result.groups : new Map<string, GroupDetails>()), [requestKey, result]);

  useEffect(() => {
    if (!active || !version) return;
    const pending = expandedKeys.filter((key) => !groups.has(key));
    if (!pending.length) return;
    const abort = new AbortController();
    void Promise.all(pending.map(async (key): Promise<[string, GroupDetails]> => {
      try {
        const result = await fetchDeliveryTrackingRows(version, queryRef.current, { kind: 'group', key }, abort.signal);
        return [key, { result }];
      } catch (error) {
        return [key, { error: errorMessage(error) }];
      }
    })).then((loaded) => {
      if (abort.signal.aborted) return;
      setResult((previous) => {
        const next = new Map(previous?.key === requestKey ? previous.groups : undefined);
        for (const [key, value] of loaded) next.set(key, value);
        while (next.size > MAX_CACHED_QUERY_PAGES) {
          const oldest = [...next.keys()].find((candidate) => !expandedKeys.includes(candidate));
          if (oldest === undefined) break;
          next.delete(oldest);
        }
        return { key: requestKey, groups: next };
      });
    });
    return () => abort.abort();
  }, [active, expandedKeys, groups, requestKey, version]);

  return groups;
}

export function useDeliveryTrackingTopicRows(
  version: string | undefined,
  query: DeliveryTrackingQuery,
  active: boolean,
  retry: number,
  quantityIssues: boolean,
) {
  const queryRef = useRef(query);
  queryRef.current = query;
  const topic = query.filters.topic;
  const base = topic === 'promise' || topic === 'compare' || topic === 'quality';
  // 服务端 kind: 'scope' 仅依赖筛选范围与作用域，忽略 view 与 sort 避免切视图/排序时重拉专题。
  const key = JSON.stringify([
    version,
    query.prScope ?? null,
    query.styleScope ?? null,
    query.filters,
    retry,
  ]);
  const [result, setResult] = useState<{ key: string; data?: DeliveryTrackingRowsDto; error?: string }>();
  const enabled = Boolean(topic && topic !== 'all') || quantityIssues;

  useEffect(() => {
    if (!active || !version || !enabled) return;
    const abort = new AbortController();
    void fetchDeliveryTrackingRows(version, queryRef.current, { kind: 'scope', base, includeSummary: true }, abort.signal)
      .then((data) => { if (!abort.signal.aborted) setResult({ key, data }); })
      .catch((error) => { if (!abort.signal.aborted) setResult({ key, error: errorMessage(error) }); });
    return () => abort.abort();
  }, [active, base, enabled, key, version]);

  return result?.key === key ? result : undefined;
}
