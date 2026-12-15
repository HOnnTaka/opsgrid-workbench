import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { tStatic, tdStatic } from '@/i18n';

const DEFAULT_CHECK_INTERVAL_MS = 5 * 60_000;
const MIN_CHECK_THROTTLE_MS = 60_000;
const BUILD_RELOAD_TOAST_ID = 'app-build-update-available';
const BUILD_RELOAD_GUARD_TOAST_ID = 'app-build-reload-blocked';
const BEFORE_BUILD_RELOAD = 'app:before-build-reload';

/** 刷新前同步询问已挂载的编辑区，保存或撤销后自动解除拦截。 */
export function useAppBuildReloadGuard(reason?: string) {
  useLayoutEffect(() => {
    if (!reason?.trim() || typeof window === 'undefined') return;
    const blockReload = (event: Event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      toast.info(tdStatic(reason), { id: BUILD_RELOAD_GUARD_TOAST_ID });
    };
    const blockUnload = (event: BeforeUnloadEvent) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      // 原生刷新和关闭由浏览器统一确认，兼容依赖 returnValue 的浏览器。
      event.returnValue = true;
    };
    window.addEventListener(BEFORE_BUILD_RELOAD, blockReload);
    window.addEventListener('beforeunload', blockUnload);
    return () => {
      window.removeEventListener(BEFORE_BUILD_RELOAD, blockReload);
      window.removeEventListener('beforeunload', blockUnload);
    };
  }, [reason]);
}

/**
 * 从 HTML 文档或入口片段中提取所有 module 脚本 src 并生成稳定指纹。
 */
export function extractModuleScriptSignature(html: string): string {
  if (!html) return '';
  const srcs = new Set<string>();
  const scriptRegex = /<script\b[^>]*>/gi;
  let match: RegExpExecArray | null = scriptRegex.exec(html);
  while (match) {
    const tag = match[0];
    if (/\btype\s*=\s*["']?module["']?/i.test(tag)) {
      const srcMatch = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag);
      if (srcMatch?.[1]) {
        srcs.add(srcMatch[1].trim());
      }
    }
    match = scriptRegex.exec(html);
  }
  return Array.from(srcs).sort().join('|');
}

export function readCurrentDocumentModuleSignature(): string {
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') {
    return '';
  }
  try {
    const scripts = document.querySelectorAll('script[type="module"][src]');
    const srcs = new Set<string>();
    for (const node of Array.from(scripts)) {
      const src = node.getAttribute('src')?.trim();
      if (src) srcs.add(src);
    }
    return Array.from(srcs).sort().join('|');
  } catch {
    return '';
  }
}

export interface UseAppBuildUpdateOptions {
  enabled?: boolean;
  checkIntervalMs?: number;
  minThrottleMs?: number;
  fetchImpl?: typeof fetch;
  initialSignature?: string;
}

export function useAppBuildUpdate(options?: UseAppBuildUpdateOptions) {
  const enabled = options?.enabled ?? true;
  const checkIntervalMs = options?.checkIntervalMs ?? DEFAULT_CHECK_INTERVAL_MS;
  const minThrottleMs = options?.minThrottleMs ?? MIN_CHECK_THROTTLE_MS;
  const fetchImpl = options?.fetchImpl;

  const [updateSignature, setUpdateSignature] = useState('');
  const [dismissedSignature, setDismissedSignature] = useState('');
  const hasBuildUpdate = enabled && Boolean(updateSignature);
  const dismissed = hasBuildUpdate && updateSignature === dismissedSignature;

  const baselineSignatureRef = useRef<string>('');
  const lastCheckAtRef = useRef<number>(0);
  const inFlightRef = useRef<AbortController | undefined>(undefined);
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!hasBuildUpdate || dismissed) return;
    toast.info(tStatic('发现页面新版本，点击刷新即可体验最新功能。', 'A new version is available. Refresh to get the latest updates.'), {
      id: BUILD_RELOAD_TOAST_ID,
      duration: 10000,
    });
    return () => { toast.dismiss(BUILD_RELOAD_TOAST_ID); };
  }, [dismissed, hasBuildUpdate, updateSignature]);

  const checkBuildVersion = useCallback(
    async (force = false) => {
      if (!enabled || typeof window === 'undefined') return;
      const baseline = baselineSignatureRef.current;
      if (!baseline || inFlightRef.current) return;
      const now = Date.now();
      if (!force && lastCheckAtRef.current > 0 && now - lastCheckAtRef.current < minThrottleMs) {
        return;
      }
      const activeFetch = fetchImpl ?? (typeof window.fetch === 'function' ? window.fetch.bind(window) : globalThis.fetch);
      if (typeof activeFetch !== 'function') return;

      const request = new AbortController();
      inFlightRef.current = request;
      lastCheckAtRef.current = now;
      try {
        const res = await activeFetch(window.location.href, {
          cache: 'no-store',
          credentials: 'same-origin',
          signal: request.signal,
        });
        if (!res.ok || res.redirected || request.signal.aborted) return;
        const html = await res.text();
        const nextSignature = extractModuleScriptSignature(html);
        if (nextSignature && !request.signal.aborted) {
          setUpdateSignature(nextSignature === baseline ? '' : nextSignature);
        }
      } catch {
        // 静默忽略临时网络抖动，等待下次聚焦或周期重检。
      } finally {
        if (inFlightRef.current === request) inFlightRef.current = undefined;
      }
    },
    [enabled, fetchImpl, minThrottleMs],
  );

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    baselineSignatureRef.current =
      options?.initialSignature !== undefined
        ? options.initialSignature
        : readCurrentDocumentModuleSignature();

    let disposed = false;

    const clearTimer = () => {
      if (timerRef.current !== undefined) {
        window.clearTimeout(timerRef.current);
        timerRef.current = undefined;
      }
    };

    const scheduleVisiblePoll = () => {
      clearTimer();
      if (
        disposed ||
        !baselineSignatureRef.current ||
        document.visibilityState !== 'visible'
      ) {
        return;
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = undefined;
        void checkBuildVersion(false).finally(() => {
          if (!disposed) scheduleVisiblePoll();
        });
      }, checkIntervalMs);
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState !== 'visible') {
        clearTimer();
        return;
      }
      scheduleVisiblePoll();
      void checkBuildVersion(false);
    };

    const onVitePreloadError = () => {
      // 网络抖动也会导致分包加载失败，先核对入口脚本指纹。
      void checkBuildVersion(true);
    };

    scheduleVisiblePoll();
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('vite:preloadError', onVitePreloadError);

    return () => {
      disposed = true;
      clearTimer();
      inFlightRef.current?.abort();
      inFlightRef.current = undefined;
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('vite:preloadError', onVitePreloadError);
    };
  }, [checkBuildVersion, checkIntervalMs, enabled, options?.initialSignature]);

  const reloadPage = useCallback(() => {
    if (typeof window === 'undefined' || !window.location) return;
    if (!window.dispatchEvent(new Event(BEFORE_BUILD_RELOAD, { cancelable: true }))) return;
    window.location.reload();
  }, []);

  const dismissBuildUpdate = useCallback(() => {
    setDismissedSignature(updateSignature);
  }, [updateSignature]);

  return {
    hasBuildUpdate,
    dismissed,
    checkBuildVersion,
    reloadPage,
    dismissBuildUpdate,
  };
}
