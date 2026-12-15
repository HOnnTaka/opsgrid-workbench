import {
  DEFAULT_LOCALE,
  LOCALE_CHANGE_EVENT,
  LOCALE_STORAGE_KEY,
  type AppLocale,
} from './types';

let activeLocaleCache: AppLocale = DEFAULT_LOCALE;
let initializedFromStorage = false;
const listeners = new Set<() => void>();

/**
 * Normalize an arbitrary locale string into supported AppLocale.
 */
export function normalizeAppLocale(raw: unknown): AppLocale {
  if (typeof raw !== 'string') return DEFAULT_LOCALE;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'en' || normalized.startsWith('en-') || normalized.startsWith('en_')) {
    return 'en';
  }
  return DEFAULT_LOCALE;
}

/**
 * Safely read persisted locale from browser storage.
 */
export function getStoredLocale(): AppLocale {
  if (typeof window === 'undefined') return activeLocaleCache;
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return normalizeAppLocale(raw);
  } catch {
    // Ignore restricted storage environments and fall back to memory cache
    return activeLocaleCache;
  }
}

/**
 * Sync HTML lang/data attributes and document title for active locale.
 */
export function applyDocumentLocale(locale: AppLocale): void {
  if (typeof document === 'undefined') return;
  const htmlEl = document.documentElement;
  if (htmlEl) {
    htmlEl.lang = locale === 'en' ? 'en' : 'zh-CN';
    htmlEl.dataset.locale = locale;
  }
  document.title =
    locale === 'en'
      ? 'OpsGrid Workbench · Daily Inventory & Sales Decision HUD'
      : '每日库销看板 · 智能决策系统';
}

function notifyListeners(): void {
  listeners.forEach((listener) => {
    listener();
  });
}

/**
 * Return current active locale, lazily reading persisted browser preference once.
 */
export function getActiveLocale(): AppLocale {
  if (!initializedFromStorage && typeof window !== 'undefined') {
    initializedFromStorage = true;
    activeLocaleCache = getStoredLocale();
    applyDocumentLocale(activeLocaleCache);
  }
  return activeLocaleCache;
}

/**
 * Persist and broadcast a locale change across components and browser storage.
 */
export function setStoredLocale(next: AppLocale): AppLocale {
  const normalized = normalizeAppLocale(next);
  initializedFromStorage = true;
  if (activeLocaleCache === normalized) {
    applyDocumentLocale(normalized);
    return normalized;
  }
  activeLocaleCache = normalized;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, normalized);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
    applyDocumentLocale(normalized);
    window.dispatchEvent(new CustomEvent<AppLocale>(LOCALE_CHANGE_EVENT, { detail: normalized }));
  }
  notifyListeners();
  return normalized;
}

/**
 * Subscribe to locale state changes for useSyncExternalStore.
 */
export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(listener);
    };
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== LOCALE_STORAGE_KEY) return;
    const next = normalizeAppLocale(event.newValue);
    if (next !== activeLocaleCache) {
      activeLocaleCache = next;
      applyDocumentLocale(next);
      notifyListeners();
    }
  };
  const handleCustom = (event: Event) => {
    const customEvent = event as CustomEvent<AppLocale>;
    const next = normalizeAppLocale(customEvent.detail);
    if (next !== activeLocaleCache) {
      activeLocaleCache = next;
      applyDocumentLocale(next);
      notifyListeners();
    }
  };
  window.addEventListener('storage', handleStorage);
  window.addEventListener(LOCALE_CHANGE_EVENT, handleCustom);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(LOCALE_CHANGE_EVENT, handleCustom);
  };
}
