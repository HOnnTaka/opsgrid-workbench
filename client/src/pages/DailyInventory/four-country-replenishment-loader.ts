import { tStatic } from '@/i18n';
import { idb } from './idb';
import { getInventoryHttpErrorResponse, readInventoryGet } from './inventory-session-read';
import {
  decodeReplenishment,
  type FourCountryReplenishmentPayload,
  type ReplenishmentManifest,
  type StoredReplenishment,
} from './four-country-replenishment-compatibility';

export {
  decodeReplenishment,
  getEmbeddedReplenishment,
  isCompatibleFourCountryReplenishment,
  SUPPORTED_FOUR_COUNTRY_CONTRACT_VERSIONS,
  type FourCountryReplenishmentPayload,
} from './four-country-replenishment-compatibility';

export const FOUR_COUNTRY_CACHE_PREFIX = 'daily-inventory-fcr-v1:';

export const fourCountryCacheKey = (version: string): string =>
  `${FOUR_COUNTRY_CACHE_PREFIX}${version}`;

export const STALE_SNAPSHOT_VERSION_ERROR_CODES = new Set([
  'SNAPSHOT_VERSION_NOT_READY',
  'SNAPSHOT_VERSION_MISMATCH',
]);

export const NON_STALE_REPLENISHMENT_ERROR_CODES = new Set([
  'FOUR_COUNTRY_REPLENISHMENT_MISSING',
]);

const GENERIC_HTTP_RESPONSE_CODES = new Set([
  'NOT_FOUND',
  'CONFLICT',
  'BAD_REQUEST',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'INTERNAL_ERROR',
]);

function isGenericHttpResponseCode(code: string): boolean {
  const upper = code.toUpperCase();
  return (
    GENERIC_HTTP_RESPONSE_CODES.has(upper) ||
    /^[45]\d{2}$/.test(upper) ||
    /^HTTP_[45]\d{2}$/.test(upper)
  );
}

function extractErrorEnvelopeDetails(data: unknown): {
  businessCode?: string;
  messages: string[];
} {
  if (!data || typeof data !== 'object') {
    return { messages: typeof data === 'string' ? [data] : [] };
  }
  const record = data as {
    code?: unknown;
    message?: unknown;
    error?: { code?: unknown; message?: unknown; details?: unknown };
  };
  let parsedDetails: { code?: unknown; message?: unknown } | undefined;
  const rawDetails = record.error?.details;
  if (typeof rawDetails === 'string' && rawDetails.trim()) {
    try {
      const parsed = JSON.parse(rawDetails) as unknown;
      if (parsed && typeof parsed === 'object') {
        parsedDetails = parsed as { code?: unknown; message?: unknown };
      }
    } catch {
      // 非 JSON 字符串忽略即可
    }
  } else if (rawDetails && typeof rawDetails === 'object') {
    parsedDetails = rawDetails as { code?: unknown; message?: unknown };
  }

  const candidateCodes = [parsedDetails?.code, record.code, record.error?.code]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .map((value) => value.trim());
  const businessCode = candidateCodes.find((code) => !isGenericHttpResponseCode(code));

  const messages = [
    parsedDetails?.message,
    record.error?.message,
    record.message,
    typeof rawDetails === 'string' ? rawDetails : undefined,
  ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);

  return { businessCode, messages };
}

/** 判断异常是否属于快照版本已下线/切换引起的 404 或 409 冲突；投影缺失（版本本身就绪）不触发整页切版自愈。 */
export function isStaleSnapshotVersionError(error: unknown): boolean {
  const response = getInventoryHttpErrorResponse(error);
  const status = response?.status;
  if (status !== 404 && status !== 409) return false;
  const { businessCode, messages } = extractErrorEnvelopeDetails(response?.data);
  if (businessCode) {
    if (NON_STALE_REPLENISHMENT_ERROR_CODES.has(businessCode)) return false;
    return STALE_SNAPSHOT_VERSION_ERROR_CODES.has(businessCode);
  }
  if (status === 404 && messages.some((msg) => msg.includes('缺少四国补货'))) {
    return false;
  }
  return true;
}

export interface FourCountryReplenishmentLoaderAdapters {
  readCached: (version: string) => Promise<StoredReplenishment | undefined>;
  writeCached: (version: string, value: StoredReplenishment) => Promise<void>;
  pruneCached: (keepVersion: string) => Promise<number | void>;
  fetchRemote: (version: string) => Promise<StoredReplenishment>;
}

const defaultAdapters: FourCountryReplenishmentLoaderAdapters = {
  readCached: (version) => idb.get<StoredReplenishment>(fourCountryCacheKey(version)),
  writeCached: (version, value) => idb.set(fourCountryCacheKey(version), value),
  pruneCached: (keepVersion) =>
    idb.pruneByPrefix(FOUR_COUNTRY_CACHE_PREFIX, new Set([fourCountryCacheKey(keepVersion)])),
  fetchRemote: (version) => readInventoryGet<StoredReplenishment>(
    '/api/daily-inventory/four-country-replenishment',
    { params: { version } },
  ),
};

const inFlightLoads = new Map<string, Promise<FourCountryReplenishmentPayload>>();

/**
 * 按需加载并缓存指定快照版本的 `fourCountryReplenishment` 数据。
 * 同一版本并发调用共享同一个在途 Promise；先查独立 IndexedDB key，未命中再流式拉取并后台写盘清理旧版本。
 */
export function loadFourCountryReplenishmentSnapshot(
  manifest: ReplenishmentManifest,
  options?: {
    force?: boolean;
    adapters?: FourCountryReplenishmentLoaderAdapters;
  },
): Promise<FourCountryReplenishmentPayload> {
  const version = String(manifest.version || '').trim();
  if (!version) {
    return Promise.reject(
      new Error(tStatic('缺少快照版本号，无法加载四国补货数据。', 'Missing snapshot version; cannot load 4-site replenishment data.')),
    );
  }

  const adapters = options?.adapters ?? defaultAdapters;
  if (!options?.adapters) {
    const existing = inFlightLoads.get(version);
    if (existing) return existing;
  }

  const task = (async (): Promise<FourCountryReplenishmentPayload> => {
    if (!options?.force) {
      try {
        const cached = decodeReplenishment(await adapters.readCached(version), manifest);
        if (cached && cached.status !== 'failed') return cached;
      } catch {
        // IDB 异常时回退远端请求
      }
    }

    const remote = await adapters.fetchRemote(version);
    const decoded = decodeReplenishment(remote, manifest);
    if (!decoded) {
      throw new Error(
        tStatic('服务端返回的四国补货数据版本或结构不匹配。', 'Server 4-site replenishment data version or structure mismatch.'),
      );
    }
    if (remote.status !== 'failed') {
      void adapters
        .writeCached(version, remote)
        .then(() => adapters.pruneCached(version))
        .catch(() => undefined);
    }

    return decoded;
  })();

  if (!options?.adapters) {
    const tracked = task.finally(() => {
      if (inFlightLoads.get(version) === tracked) {
        inFlightLoads.delete(version);
      }
    });
    inFlightLoads.set(version, tracked);
    return tracked;
  }

  return task;
}
