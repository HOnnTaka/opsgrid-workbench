/**
 * 客户端 IndexedDB 商品原图/缩略图持久化缓存模块 (v3 极简高性能版本)
 * - 数据库名称: daily_inventory_image_cache_v3
 * - 导出记录按图片链接取键，展示用的 Blob 规格另用独立键 (keyPath: 'url')
 * - 单一 savedAt 辅助索引实现真正物理写入先后顺序的极简 FIFO 淘汰，杜绝字典序误杀
 * - 查询纯 readonly 事务读取，零锁竞争，零复杂时间戳写回
 * - 写入后基于批量计数防抖剪枝：条数超过 4000 时批量移除最早写入的 800 条
 * - 严密校验有效图片 Base64，杜绝 HTML 报错流
 * - 优雅支持内存兜底 (单测与无痕环境)
 */

export interface CachedImageRecord {
  url: string;
  base64: string;
  width: number;
  height: number;
  savedAt?: number;
  lastAccessedAt?: number;
}

interface CachedImageBlobRecord {
  url: string;
  blob: Blob;
  savedAt: number;
}

type StoredImageRecord = CachedImageRecord | CachedImageBlobRecord;

const DB_NAME = 'daily_inventory_image_cache_v3';
const DB_VERSION = 1;
const STORE_NAME = 'images';
const MAX_CACHE_ENTRIES = 10000;
const PRUNE_BATCH_SIZE = 1000;

let dbPromise: Promise<IDBDatabase | null> | null = null;
let legacyCleanupTimer: ReturnType<typeof setTimeout> | null = null;
const memoryFallback = new Map<string, StoredImageRecord>();

/**
 * 校验 Base64 字符串是否为真实、合法的图片二进制流
 * - 长度至少 8 字符
 * - 排除 HTML 页面报错 (如 <!DOCTYPE html -> base64 以 PCFET0NU 开头)
 * - 验证前 128 字节符合 Base64 字符集合
 */
export function isValidImageBase64(base64: string | null | undefined): boolean {
  if (!base64 || typeof base64 !== 'string') return false;
  const clean = base64.includes(',') ? base64.slice(base64.indexOf(',') + 1) : base64;
  if (clean.length < 8) return false;

  // 杜绝 HTML / SVG 报错文本被误当作二进制图片
  if (
    clean.startsWith('PCFET0NU') || // <!DOCT
    clean.startsWith('PGh0bWw') ||   // <html
    clean.startsWith('PHN2Zy') ||    // <svg
    clean.startsWith('eyJ')          // JSON {
  ) {
    return false;
  }

  // 验证前 128 字节符合 Base64 字符集合
  return /^[A-Za-z0-9+/=\-_]+$/.test(clean.slice(0, 128));
}

/**
 * 静默清理旧版本数据库 (v1, v2)
 */
function cleanupLegacyDbs(): void {
  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.deleteDatabase === 'function') {
      indexedDB.deleteDatabase('daily_inventory_image_cache_v1');
      indexedDB.deleteDatabase('daily_inventory_image_cache_v2');
    }
  } catch {
    // ignore
  }
}

function scheduleLegacyDbCleanup(): void {
  if (legacyCleanupTimer !== null) return;
  legacyCleanupTimer = setTimeout(() => {
    legacyCleanupTimer = null;
    cleanupLegacyDbs();
  }, 5000);
  (legacyCleanupTimer as { unref?: () => void }).unref?.();
}

/**
 * 初始化并打开 IndexedDB。若环境不支持则优雅降级为内存存储
 */
function getDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }

  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
          const db = (event.target as IDBOpenDBRequest).result;
          let store: IDBObjectStore;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            store = db.createObjectStore(STORE_NAME, { keyPath: 'url' });
          } else {
            store = (event.target as IDBOpenDBRequest).transaction!.objectStore(STORE_NAME);
          }
          if (!store.indexNames.contains('savedAt')) {
            store.createIndex('savedAt', 'savedAt', { unique: false });
          }
        };

        request.onsuccess = () => {
          // 曾阻塞的请求若后来打开成功，下一次读取恢复用 IndexedDB。
          dbPromise = Promise.resolve(request.result);
          scheduleLegacyDbCleanup();
          resolve(request.result);
        };
        request.onerror = () => resolve(null);
        request.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  return dbPromise;
}

async function readImageRecord(key: string): Promise<StoredImageRecord | undefined> {
  const db = await getDb();
  if (!db) return memoryFallback.get(key);

  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

function asExportRecord(record: StoredImageRecord | undefined): CachedImageRecord | null {
  return record && typeof record === 'object' && 'base64' in record && isValidImageBase64(record.base64)
    ? record : null;
}

/** 只读完整 URL 对应的导出缓存，不会读到展示用缩略图。 */
export async function getImageFromDb(url: string): Promise<CachedImageRecord | null> {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl.startsWith('http')) return null;
  return asExportRecord(await readImageRecord(cleanUrl));
}

function imageBlobKey(url: string, variant: string): string | null {
  const cleanUrl = url.trim();
  return /^https?:\/\//i.test(cleanUrl) ? `blob:${JSON.stringify([variant, cleanUrl])}` : null;
}

export async function getImageBlobFromDb(url: string, variant: string): Promise<Blob | null> {
  const key = imageBlobKey(url, variant);
  if (key === null) return null;
  const record = await readImageRecord(key);
  return record && typeof record === 'object' && 'blob' in record && record.blob instanceof Blob
    ? record.blob : null;
}

/**
 * 在单次只读事务中按优先级依次查找候选规格，命中第一个即返回；
 * 用于平滑兼容历史版本缓存键，避免多次开事务。
 */
export async function getFirstImageBlobFromDb(
  url: string,
  variants: readonly string[],
): Promise<Blob | null> {
  const keys = variants
    .map((variant) => imageBlobKey(url, variant))
    .filter((key): key is string => key !== null);
  if (keys.length === 0) return null;

  const db = await getDb();
  if (!db) {
    for (const key of keys) {
      const record = memoryFallback.get(key);
      if (record && typeof record === 'object' && 'blob' in record && record.blob instanceof Blob) {
        return record.blob;
      }
    }
    return null;
  }

  return new Promise((resolve) => {
    let finished = false;
    const finish = (blob: Blob | null) => {
      if (finished) return;
      finished = true;
      resolve(blob);
    };

    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const results: Array<Blob | null> = new Array(keys.length).fill(null);
      let settled = 0;

      tx.onerror = () => finish(results.find((blob) => blob !== null) ?? null);
      tx.onabort = () => finish(results.find((blob) => blob !== null) ?? null);

      keys.forEach((key, index) => {
        const req = store.get(key);
        req.onsuccess = () => {
          const record = req.result as StoredImageRecord | undefined;
          if (record && typeof record === 'object' && 'blob' in record && record.blob instanceof Blob) {
            results[index] = record.blob;
          }
          settled++;
          if (settled === keys.length) {
            finish(results.find((blob) => blob !== null) ?? null);
          }
        };
        req.onerror = () => {
          settled++;
          if (settled === keys.length) {
            finish(results.find((blob) => blob !== null) ?? null);
          }
        };
      });
    } catch {
      finish(null);
    }
  });
}

/**
 * 批量查询多个 URL 的本地持久化缓存 (纯只读事务)
 */
export async function getBatchImagesFromDb(
  urls: string[],
): Promise<Map<string, CachedImageRecord>> {
  const resultMap = new Map<string, CachedImageRecord>();
  if (!urls.length) return resultMap;

  const validUrls: string[] = [];
  for (const rawUrl of urls) {
    const clean = String(rawUrl || '').trim();
    if (clean.startsWith('http')) {
      validUrls.push(clean);
    }
  }

  if (!validUrls.length) return resultMap;

  const db = await getDb();
  if (!db) {
    for (const u of validUrls) {
      const mem = asExportRecord(memoryFallback.get(u));
      if (mem) {
        resultMap.set(u, mem);
      }
    }
    return resultMap;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      let pending = validUrls.length;

      for (const u of validUrls) {
        const req = store.get(u);
        req.onsuccess = () => {
          const record = asExportRecord(req.result);
          if (record) resultMap.set(u, record);
          pending--;
          if (pending === 0) resolve(resultMap);
        };

        req.onerror = () => {
          pending--;
          if (pending === 0) resolve(resultMap);
        };
      }
    } catch {
      resolve(resultMap);
    }
  });
}

let isPruning = false;

/**
 * 极简真实 FIFO 批量剪枝：当总条数超过 4000 时，按写入时间 (savedAt) 批量移除最早的 800 个 key
 */
function pruneFifoIfNeeded(db: IDBDatabase): void {
  if (isPruning) return;
  isPruning = true;

  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const countReq = store.count();

    countReq.onsuccess = () => {
      const count = countReq.result;
      if (count > MAX_CACHE_ENTRIES) {
        // 优先通过 savedAt 索引按写入时间获取最早的 800 个主键进行 FIFO 淘汰
        if (store.indexNames.contains('savedAt')) {
          const index = store.index('savedAt');
          if (typeof index.getAllKeys === 'function') {
            // 注意：W3C 规范标准传 null 替代 undefined，杜绝 DataError 异常
            const keysReq = index.getAllKeys(null, PRUNE_BATCH_SIZE);
            keysReq.onsuccess = () => {
              const keys = keysReq.result;
              if (keys && keys.length) {
                for (const k of keys) {
                  store.delete(k);
                }
              }
            };
            return;
          }

          // 游标降级兜底
          let deleted = 0;
          const cursorReq = index.openKeyCursor ? index.openKeyCursor() : index.openCursor();
          cursorReq.onsuccess = (e) => {
            const cursor = (e.target as IDBRequest).result as IDBCursor | null;
            if (cursor && deleted < PRUNE_BATCH_SIZE) {
              store.delete(cursor.primaryKey);
              deleted++;
              cursor.continue();
            }
          };
          return;
        }

        // 无索引降级：传入 null 规避 undefined 兼容性问题
        if (typeof store.getAllKeys === 'function') {
          const keysReq = store.getAllKeys(null, PRUNE_BATCH_SIZE);
          keysReq.onsuccess = () => {
            const keys = keysReq.result;
            if (keys && keys.length) {
              for (const k of keys) {
                store.delete(k);
              }
            }
          };
        } else {
          let deleted = 0;
          const cursorReq = store.openCursor();
          cursorReq.onsuccess = (e) => {
            const cursor = (e.target as IDBRequest).result as IDBCursorWithValue | null;
            if (cursor && deleted < PRUNE_BATCH_SIZE) {
              cursor.delete();
              deleted++;
              cursor.continue();
            }
          };
        }
      }
    };

    tx.oncomplete = () => {
      isPruning = false;
    };
    tx.onerror = () => {
      isPruning = false;
    };
    tx.onabort = () => {
      isPruning = false;
    };
  } catch {
    isPruning = false;
  }
}

let writeCounter = 0;
const PRUNE_CHECK_INTERVAL = 100; // 每写入 100 张图片检查一次容量，减少高频空转事务

export async function putImageToDb(
  url: string,
  base64: string,
  width = 0,
  height = 0,
): Promise<void> {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl.startsWith('http') || !isValidImageBase64(base64)) return;

  const now = Date.now();
  await writeImageRecord({ url: cleanUrl, base64, width, height, savedAt: now, lastAccessedAt: now });
}

/** 展示用 Blob 与原图分别取键，不覆盖报表导出的画质。 */
export async function putImageBlobToDb(url: string, variant: string, blob: Blob): Promise<void> {
  const key = imageBlobKey(url, variant);
  if (key === null) return;
  await writeImageRecord({ url: key, blob, savedAt: Date.now() });
}

async function writeImageRecord(record: StoredImageRecord): Promise<void> {
  const db = await getDb();
  if (!db) {
    memoryFallback.set(record.url, record);
    if (memoryFallback.size > MAX_CACHE_ENTRIES) {
      const keysToDelete = Array.from(memoryFallback.keys()).slice(0, PRUNE_BATCH_SIZE);
      for (const k of keysToDelete) {
        memoryFallback.delete(k);
      }
    }
    return;
  }

  return new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);

      tx.oncomplete = () => {
        resolve();
        writeCounter++;
        if (writeCounter % PRUNE_CHECK_INTERVAL === 0) {
          pruneFifoIfNeeded(db);
        }
      };

      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * 清空本地图片持久化缓存 (供测试或故障排查时使用)
 */
export async function clearImageDb(): Promise<void> {
  if (legacyCleanupTimer !== null) {
    clearTimeout(legacyCleanupTimer);
    legacyCleanupTimer = null;
  }
  memoryFallback.clear();
  writeCounter = 0;
  const db = await getDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
