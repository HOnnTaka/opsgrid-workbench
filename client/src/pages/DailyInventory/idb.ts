export const DB_NAME = 'daily-inventory-cache';
export const STORE_NAME = 'sheets';
const DB_VERSION = 2;

let dbPromise: Promise<IDBDatabase> | null = null;

function toIdbError(err: unknown, fallbackMessage: string): Error {
  if (err instanceof Error) return err;
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message: unknown }).message === 'string') {
    return new Error((err as { message: string }).message);
  }
  return new Error(fallbackMessage);
}

function getDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB is not supported in this environment'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onerror = () => {
        dbPromise = null;
        reject(toIdbError(request.error, 'IndexedDB open failed'));
      };
      request.onblocked = () => {
        dbPromise = null;
        reject(new Error('IndexedDB open blocked'));
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onclose = () => {
          dbPromise = null;
        };
        db.onversionchange = () => {
          dbPromise = null;
          try {
            db.close();
          } catch {
            // ignore
          }
        };
        resolve(db);
      };
      request.onupgradeneeded = (e: IDBVersionChangeEvent) => {
        const db = (e.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
          return;
        }
        (e.target as IDBOpenDBRequest).transaction
          ?.objectStore(STORE_NAME)
          .clear();
      };
    } catch (err) {
      dbPromise = null;
      reject(toIdbError(err, 'Failed to initialize IndexedDB'));
    }
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });

  return dbPromise;
}

export function resetIdbConnectionForTest(): void {
  const pending = dbPromise;
  dbPromise = null;
  if (pending) {
    void pending
      .then((db) => {
        try {
          db.close();
        } catch {
          // ignore
        }
      })
      .catch(() => undefined);
  }
}

function pruneStoreKeysByPrefix(
  store: IDBObjectStore,
  prefix: string,
  keepKeys: ReadonlySet<string>,
  onDone?: (deleted: number) => void,
): void {
  if (typeof store.getAllKeys === 'function') {
    const req = store.getAllKeys();
    req.onsuccess = () => {
      let deleted = 0;
      const keys = Array.isArray(req.result) ? req.result : [];
      for (const key of keys) {
        if (typeof key === 'string' && key.startsWith(prefix) && !keepKeys.has(key)) {
          store.delete(key);
          deleted += 1;
        }
      }
      onDone?.(deleted);
    };
    req.onerror = () => {
      onDone?.(0);
    };
    return;
  }

  let deleted = 0;
  const cursorReq = typeof store.openKeyCursor === 'function'
    ? store.openKeyCursor()
    : store.openCursor();
  cursorReq.onsuccess = (event) => {
    const cursor = (event.target as IDBRequest).result as IDBCursor | null;
    if (!cursor) {
      onDone?.(deleted);
      return;
    }
    const key = cursor.key;
    if (typeof key === 'string' && key.startsWith(prefix) && !keepKeys.has(key)) {
      store.delete(key);
      deleted += 1;
    }
    cursor.continue();
  };
  cursorReq.onerror = () => {
    onDone?.(deleted);
  };
}

export const idb = {
  async get<T>(key: string): Promise<T | undefined> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      try {
        const transaction = db.transaction(STORE_NAME, 'readonly');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.get(key);
        request.onerror = () => reject(toIdbError(request.error, 'IndexedDB get failed'));
        request.onsuccess = () => resolve(request.result);
      } catch (err) {
        reject(toIdbError(err, 'IndexedDB get transaction failed'));
      }
    });
  },
  async set<T>(key: string, value: T): Promise<void> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      try {
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.put(value, key);
        request.onerror = () => reject(toIdbError(request.error, 'IndexedDB put failed'));
        request.onsuccess = () => resolve();
      } catch (err) {
        reject(toIdbError(err, 'IndexedDB put transaction failed'));
      }
    });
  },
  async delete(key: string): Promise<void> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      try {
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.delete(key);
        request.onerror = () => reject(toIdbError(request.error, 'IndexedDB delete failed'));
        request.onsuccess = () => resolve();
      } catch (err) {
        reject(toIdbError(err, 'IndexedDB delete transaction failed'));
      }
    });
  },
  async setActiveSnapshot<T>(
    activeKey: string,
    version: string,
    snapshotKey: string,
    snapshot: T,
    snapshotPrefix?: string,
  ): Promise<void> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      try {
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        store.put(snapshot, snapshotKey);
        store.put(version, activeKey);
        if (snapshotPrefix) {
          pruneStoreKeysByPrefix(store, snapshotPrefix, new Set([snapshotKey]));
        }
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(toIdbError(transaction.error, 'IndexedDB transaction error'));
        transaction.onabort = () => reject(toIdbError(transaction.error, 'IndexedDB transaction aborted'));
      } catch (err) {
        reject(toIdbError(err, 'IndexedDB setActiveSnapshot failed'));
      }
    });
  },
  async pruneByPrefix(prefix: string, keepKeys: ReadonlySet<string>): Promise<number> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      let deleted = 0;
      try {
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        pruneStoreKeysByPrefix(store, prefix, keepKeys, (count) => {
          deleted = count;
        });
        transaction.oncomplete = () => resolve(deleted);
        transaction.onerror = () => reject(toIdbError(transaction.error, 'IndexedDB prune transaction error'));
        transaction.onabort = () => reject(toIdbError(transaction.error, 'IndexedDB prune transaction aborted'));
      } catch (err) {
        reject(toIdbError(err, 'IndexedDB pruneByPrefix failed'));
      }
    });
  },
  async clear(): Promise<void> {
    const db = await getDB();
    return new Promise((resolve, reject) => {
      try {
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.clear();
        request.onerror = () => reject(toIdbError(request.error, 'IndexedDB clear failed'));
        request.onsuccess = () => resolve();
      } catch (err) {
        reject(toIdbError(err, 'IndexedDB clear transaction failed'));
      }
    });
  },
};
