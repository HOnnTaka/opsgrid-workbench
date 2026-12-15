import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import {
  getFirstImageBlobFromDb,
  getImageBlobFromDb,
  putImageBlobToDb,
} from './inventory-image-cache-db';
import { canUseServerThumbnail, SERVER_THUMBNAIL_ENDPOINT } from './inventory-image-source';

export type SpuThumbnailSize = 'card' | 'thumb' | 'full';

export interface SpuThumbnailResult {
  blob: Blob;
  source: 'memory' | 'idb' | 'proxy';
}

interface ThumbnailSpec {
  width: number;
  quality: number;
  variant: string;
  maxStoreBytes: number;
}

/** 历史小图规格键名，仅用于平滑兼容只读读取，不再新写入。 */
const LEGACY_THUMB_VARIANT = 'spu-thumb-240-75';

export const DISPLAY_THUMBNAIL_WIDTH = 480;
export const DISPLAY_THUMBNAIL_QUALITY = 78;

const DISPLAY_SPEC: ThumbnailSpec = {
  width: DISPLAY_THUMBNAIL_WIDTH,
  quality: DISPLAY_THUMBNAIL_QUALITY,
  variant: 'spu-card-480-78',
  maxStoreBytes: 512 * 1024,
};

const THUMBNAIL_SPECS: Record<SpuThumbnailSize, ThumbnailSpec> = {
  card: DISPLAY_SPEC,
  thumb: DISPLAY_SPEC,
  full: {
    width: 1280,
    quality: 85,
    variant: 'spu-full-1280-85',
    maxStoreBytes: 768 * 1024,
  },
};

// 目标页/多页切换场景：card 与 thumb 共用 480-78，800 条约占用 ~12MB 内存。
export const MAX_MEMORY_ENTRIES = 800;
const MAX_MEMORY_ENTRY_BYTES = 1024 * 1024;
const MAX_PROXY_DISPLAY_BYTES = 2 * 1024 * 1024;
const PROXY_CONCURRENCY = 6;
const FAILURE_RETRY_MS = 5 * 60_000;
export const CACHE_LOOKUP_TIMEOUT_MS = 1500;

interface InflightEntry {
  request: Promise<SpuThumbnailResult | null>;
  controller: AbortController;
  consumers: number;
  proxyStarted: boolean;
  settled: boolean;
}

interface ThumbnailObjectUrlEntry {
  objectUrl: string;
  references: number;
}

interface ThumbnailObjectUrlLease {
  objectUrl: string;
  release: () => void;
}

const memoryCache = new Map<string, Blob>();
const memoryObjectUrls = new Map<string, ThumbnailObjectUrlEntry>();
const inflight = new Map<string, InflightEntry>();
const failureCooldown = new Map<string, number>();
const keyBypassEpoch = new Map<string, number>();
let resetEpoch = 0;
let savedBlobs = new WeakSet<Blob>();
const pendingWaiters: Array<{ resolve: (acquired: boolean) => void; cleanup?: () => void }> = [];
let activeProxyCount = 0;

function cacheKeyFor(cleanUrl: string, size: SpuThumbnailSize): string {
  return `${THUMBNAIL_SPECS[size].variant}:${cleanUrl}`;
}

function safeCreateObjectUrl(blob: Blob): string | null {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  try {
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

function safeRevokeObjectUrl(url: string | null | undefined): void {
  if (!url || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    // 忽略测试环境或已失效 URL 的释放异常
  }
}

function releaseObjectUrl(entry: ThumbnailObjectUrlEntry): void {
  entry.references--;
  if (entry.references === 0) safeRevokeObjectUrl(entry.objectUrl);
}

function releaseCachedObjectUrl(key: string): void {
  const entry = memoryObjectUrls.get(key);
  if (!entry) return;
  memoryObjectUrls.delete(key);
  releaseObjectUrl(entry);
}

function isValidThumbnailBlob(blob: Blob | null | undefined, maxBytes: number): blob is Blob {
  if (!blob || !(blob instanceof Blob)) return false;
  return blob.size > 0 && blob.size <= maxBytes && blob.type.startsWith('image/') && blob.type !== 'image/svg+xml';
}

function cacheInMemory(key: string, blob: Blob): void {
  if (blob.size <= 0 || blob.size > MAX_MEMORY_ENTRY_BYTES) return;
  if (memoryCache.has(key)) {
    const prevBlob = memoryCache.get(key);
    memoryCache.delete(key);
    if (prevBlob !== blob) {
      releaseCachedObjectUrl(key);
    }
  }
  memoryCache.set(key, blob);
  while (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey === undefined) break;
    memoryCache.delete(oldestKey);
    releaseCachedObjectUrl(oldestKey);
  }
}

/**
 * 解析可直接由浏览器加载的缩放地址：
 * - 非 http(s) 地址或非代理白名单域名原样返回；
 * - 白名单托管域名或 `.invalid` 合成示例域名返回 null（统一走 IndexedDB + 后端/本地代理生成并缓存）；
 */
export function resolveDirectThumbnailUrl(
  rawSrc: string,
  _size: SpuThumbnailSize = 'card',
): string | null {
  const clean = String(rawSrc || '').trim();
  if (!clean) return null;
  if (!/^https?:\/\//i.test(clean)) return clean;

  if (canUseServerThumbnail(clean)) {
    return null;
  }

  return clean;
}

export function needsProxyThumbnail(
  rawSrc: string,
  size: SpuThumbnailSize = 'card',
): boolean {
  return canUseServerThumbnail(rawSrc) && resolveDirectThumbnailUrl(rawSrc, size) === null;
}

export function peekSpuThumbnailBlob(
  rawSrc: string,
  size: SpuThumbnailSize = 'card',
  options?: { touch?: boolean },
): Blob | null {
  const clean = String(rawSrc || '').trim();
  if (!/^https?:\/\//i.test(clean)) return null;
  const key = cacheKeyFor(clean, size);
  const cached = memoryCache.get(key);
  if (!cached) return null;
  if (options?.touch !== false) {
    memoryCache.delete(key);
    memoryCache.set(key, cached);
  }
  return cached;
}

/** 缓存和每个已挂载的图片各自持有一份 URL 引用。 */
export function acquireSpuThumbnailObjectUrl(
  rawSrc: string,
  size: SpuThumbnailSize,
  blob: Blob,
): ThumbnailObjectUrlLease | null {
  const clean = String(rawSrc || '').trim();
  const key = /^https?:\/\//i.test(clean) ? cacheKeyFor(clean, size) : null;
  const cachedKey = key !== null && memoryCache.get(key) === blob ? key : null;
  let entry = cachedKey ? memoryObjectUrls.get(cachedKey) : undefined;
  if (!entry) {
    const objectUrl = safeCreateObjectUrl(blob);
    if (!objectUrl) return null;
    entry = { objectUrl, references: 0 };
    if (cachedKey) {
      entry.references++;
      memoryObjectUrls.set(cachedKey, entry);
    }
  }
  if (cachedKey) cacheInMemory(cachedKey, blob);

  const retained = entry;
  retained.references++;
  let released = false;
  return {
    objectUrl: retained.objectUrl,
    release: () => {
      if (released) return;
      released = true;
      releaseObjectUrl(retained);
    },
  };
}

async function readIdbThumbnail(
  cleanUrl: string,
  size: SpuThumbnailSize,
  spec: ThumbnailSpec,
  signal: AbortSignal,
  memoryKey: string,
): Promise<Blob | null> {
  if (signal.aborted) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const startResetEpoch = resetEpoch;
  const startBypassEpoch = keyBypassEpoch.get(memoryKey) ?? 0;
  try {
    const lookupPromise =
      size === 'thumb'
        ? getFirstImageBlobFromDb(cleanUrl, [spec.variant, LEGACY_THUMB_VARIANT])
        : getImageBlobFromDb(cleanUrl, spec.variant);
    void lookupPromise
      .then((lateBlob) => {
        if (
          timedOut &&
          !signal.aborted &&
          resetEpoch === startResetEpoch &&
          (keyBypassEpoch.get(memoryKey) ?? 0) === startBypassEpoch &&
          !memoryCache.has(memoryKey) &&
          isValidThumbnailBlob(lateBlob, spec.maxStoreBytes)
        ) {
          cacheInMemory(memoryKey, lateBlob);
          failureCooldown.delete(memoryKey);
        }
      })
      .catch(() => undefined);
    const blob = await Promise.race([
      lookupPromise,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve(null);
        }, CACHE_LOOKUP_TIMEOUT_MS);
      }),
    ]);
    if (signal.aborted) return null;
    return isValidThumbnailBlob(blob, spec.maxStoreBytes) ? blob : null;
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function acquireProxySlot(signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return false;
  if (activeProxyCount < PROXY_CONCURRENCY) {
    activeProxyCount++;
    return true;
  }
  return new Promise<boolean>((resolve) => {
    const waiter: { resolve: (acquired: boolean) => void; cleanup?: () => void } = { resolve };
    const onAbort = () => {
      const idx = pendingWaiters.indexOf(waiter);
      if (idx >= 0) pendingWaiters.splice(idx, 1);
      waiter.cleanup?.();
      resolve(false);
    };
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
      waiter.cleanup = () => signal.removeEventListener('abort', onAbort);
    }
    pendingWaiters.push(waiter);
  });
}

function releaseProxySlot(): void {
  const next = pendingWaiters.shift();
  if (next) {
    next.cleanup?.();
    next.resolve(true);
  } else {
    activeProxyCount = Math.max(0, activeProxyCount - 1);
  }
}

async function requestServerThumbnail(
  cleanUrl: string,
  spec: ThumbnailSpec,
): Promise<Blob | null> {
  try {
    const { data } = await axiosForBackend.get<Blob>(SERVER_THUMBNAIL_ENDPOINT, {
      params: { src: cleanUrl, w: spec.width, q: spec.quality },
      responseType: 'blob',
      timeout: 12_000,
    });
    return isValidThumbnailBlob(data, MAX_PROXY_DISPLAY_BYTES) ? data : null;
  } catch {
    return null;
  }
}

function consumeEntry(
  key: string,
  entry: InflightEntry,
  signal?: AbortSignal,
): Promise<SpuThumbnailResult | null> {
  if (signal?.aborted) return Promise.resolve(null);
  entry.consumers++;
  if (!signal) {
    return entry.request.finally(() => {
      entry.consumers = Math.max(0, entry.consumers - 1);
    });
  }

  return new Promise((resolve) => {
    let finished = false;
    const finish = (result: SpuThumbnailResult | null): void => {
      if (finished) return;
      finished = true;
      signal.removeEventListener('abort', onAbort);
      entry.consumers = Math.max(0, entry.consumers - 1);
      resolve(result);
    };
    const onAbort = (): void => {
      finish(null);
      if (entry.consumers === 0 && !entry.proxyStarted && !entry.settled) {
        entry.controller.abort();
        if (inflight.get(key) === entry) {
          inflight.delete(key);
        }
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    void entry.request.then((result) => {
      if (!signal.aborted) finish(result);
    });
  });
}

export async function loadSpuThumbnail(
  rawSrc: string,
  size: SpuThumbnailSize = 'card',
  signal?: AbortSignal,
  options?: { bypassCache?: boolean },
): Promise<SpuThumbnailResult | null> {
  if (signal?.aborted) return null;
  const cleanUrl = String(rawSrc || '').trim();
  if (!/^https?:\/\//i.test(cleanUrl) || !canUseServerThumbnail(cleanUrl)) return null;

  const bypassCache = Boolean(options?.bypassCache);
  const spec = THUMBNAIL_SPECS[size];
  const baseKey = cacheKeyFor(cleanUrl, size);

  if (!bypassCache) {
    const cachedBlob = peekSpuThumbnailBlob(cleanUrl, size);
    if (cachedBlob) {
      return { blob: cachedBlob, source: 'memory' };
    }
    const retryAfter = failureCooldown.get(baseKey);
    if (retryAfter !== undefined && retryAfter > Date.now()) {
      return null;
    }
  } else {
    memoryCache.delete(baseKey);
    releaseCachedObjectUrl(baseKey);
    failureCooldown.delete(baseKey);
    keyBypassEpoch.set(baseKey, (keyBypassEpoch.get(baseKey) ?? 0) + 1);
  }

  const inflightKey = bypassCache ? `${baseKey}:bypass` : baseKey;
  const existing = inflight.get(inflightKey);
  if (existing && !existing.controller.signal.aborted) {
    return consumeEntry(inflightKey, existing, signal);
  }

  const controller = new AbortController();
  const requestResetEpoch = resetEpoch;
  const entry: InflightEntry = {
    controller,
    consumers: 0,
    proxyStarted: false,
    settled: false,
    request: (async (): Promise<SpuThumbnailResult | null> => {
      try {
        if (!bypassCache) {
          const idbBlob = await readIdbThumbnail(cleanUrl, size, spec, controller.signal, baseKey);
          if (controller.signal.aborted) return null;
          if (idbBlob) {
            cacheInMemory(baseKey, idbBlob);
            failureCooldown.delete(baseKey);
            return { blob: idbBlob, source: 'idb' };
          }
        }

        const acquired = await acquireProxySlot(controller.signal);
        if (!acquired) return null;

        let proxyBlob: Blob | null = null;
        try {
          if (controller.signal.aborted) return null;
          entry.proxyStarted = true;
          proxyBlob = await requestServerThumbnail(cleanUrl, spec);
        } finally {
          if (requestResetEpoch === resetEpoch) releaseProxySlot();
        }

        if (controller.signal.aborted) return null;
        if (proxyBlob) {
          cacheInMemory(baseKey, proxyBlob);
          failureCooldown.delete(baseKey);
          return { blob: proxyBlob, source: 'proxy' };
        }

        failureCooldown.set(baseKey, Date.now() + FAILURE_RETRY_MS);
        return null;
      } finally {
        entry.settled = true;
        if (inflight.get(inflightKey) === entry) {
          inflight.delete(inflightKey);
        }
      }
    })(),
  };

  inflight.set(inflightKey, entry);
  return consumeEntry(inflightKey, entry, signal);
}

/** 仅在浏览器实际解码显示成功后将代理缩略图沉淀至 IndexedDB。 */
export async function rememberSpuThumbnail(
  rawSrc: string,
  size: SpuThumbnailSize,
  result: SpuThumbnailResult,
): Promise<void> {
  if (result.source !== 'proxy') return;
  const cleanUrl = String(rawSrc || '').trim();
  const spec = THUMBNAIL_SPECS[size];
  if (!isValidThumbnailBlob(result.blob, spec.maxStoreBytes)) return;
  if (savedBlobs.has(result.blob)) return;
  savedBlobs.add(result.blob);
  await putImageBlobToDb(cleanUrl, spec.variant, result.blob);
}

export function resetSpuThumbnailCacheForTest(): void {
  resetEpoch++;
  for (const key of Array.from(memoryObjectUrls.keys())) {
    releaseCachedObjectUrl(key);
  }
  memoryCache.clear();
  for (const entry of inflight.values()) {
    entry.controller.abort();
  }
  inflight.clear();
  failureCooldown.clear();
  keyBypassEpoch.clear();
  savedBlobs = new WeakSet<Blob>();
  pendingWaiters.length = 0;
  activeProxyCount = 0;
}
