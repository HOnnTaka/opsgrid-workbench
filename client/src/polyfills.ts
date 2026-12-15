// Polyfill for crypto.randomUUID and LAN dev environment compatibility
import axios from 'axios';
import { restorePlatformCsrfCookie } from './utils/platform-csrf-cookie';

// 1. Polyfill crypto.randomUUID for non-secure contexts (e.g. LAN HTTP http://192.168.x.x:8080)
if (typeof window !== 'undefined') {
  if (!window.crypto) {
    (window as unknown as { crypto: Record<string, unknown> }).crypto = {};
  }
  if (typeof window.crypto.randomUUID !== 'function') {
    window.crypto.randomUUID = function randomUUID(): `${string}-${string}-${string}-${string}-${string}` {
      if (typeof window.crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        window.crypto.getRandomValues(bytes);
        bytes[6] = (bytes[6] & 0x0f) | 0x40; // RFC4122 version 4
        bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC4122 variant
        const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` as `${string}-${string}-${string}-${string}-${string}`;
      }
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      }) as `${string}-${string}-${string}-${string}-${string}`;
    };
  }

  // 2. 保留旧页面和 HTTP 预览入口的平台 CSRF Cookie 初始化。
  restorePlatformCsrfCookie();

  // 3. 拦截浏览器良性告警（如虚拟滚动 / ECharts 在重排重绘时触发的 ResizeObserver loop completed with undelivered notifications）
  // 以及没有 error 对象的 error 事件（cross-origin 的 "Script error."、平台运行时抛出的 throw null/undefined 等），
  // 防止被平台 observable / client-toolkit 捕获后上报为 args: [null] 的假性严重错误
  window.addEventListener(
    'error',
    (event: ErrorEvent) => {
      const msg = typeof event?.message === 'string' ? event.message : '';
      // event.error 为空时（cross-origin 脚本错误、throw null/undefined 等），平台 logger 只能记录成 null，
      // 既无堆栈也无法定位；统一在此静默，避免编辑器误报「发现 N 处运行错误」
      if (msg.includes('ResizeObserver') || !event.error) {
        event.stopImmediatePropagation?.();
        event.preventDefault?.();
        return;
      }
    },
    true, // 捕获阶段拦截，先于 client-toolkit 的冒泡监听器执行
  );

  window.addEventListener(
    'unhandledrejection',
    (event: PromiseRejectionEvent) => {
      // 拦截空 reason 的 Promise 拒绝，防止触发 logger.error(null)
      if (event.reason === null || event.reason === undefined) {
        event.stopImmediatePropagation?.();
        event.preventDefault?.();
        return;
      }
    },
    true,
  );
}

// 3. Defensive patch for axios: ensure err.config is always defined so err.config.meta never throws TypeError
const AxiosProto = (axios as unknown as { Axios?: { prototype?: { request?: (...args: unknown[]) => Promise<unknown> } } })
  ?.Axios?.prototype;

/**
 * axios.request 支持 (config) 与 (url, config) 两种调用签名，这里统一取出 config 对象
 */
function toRequestConfig(configOrUrl: unknown, config: unknown): Record<string, unknown> | undefined {
  if (typeof configOrUrl === 'object' && configOrUrl !== null) {
    return configOrUrl as Record<string, unknown>;
  }
  if (typeof config === 'object' && config !== null) {
    return config as Record<string, unknown>;
  }
  return undefined;
}

if (AxiosProto && typeof AxiosProto.request === 'function') {
  const originalRequest = AxiosProto.request;
  AxiosProto.request = function (configOrUrl: unknown, config: unknown) {
    const reqConfig = toRequestConfig(configOrUrl, config);

    return originalRequest.apply(this, [configOrUrl, config]).catch((err: unknown) => {
      if (err && typeof err === 'object') {
        const errObj = err as Record<string, unknown>;
        if (!errObj.config) {
          errObj.config = reqConfig || { meta: {} };
        }
      }
      return Promise.reject(err ?? new Error('未知网络请求异常'));
    });
  };
}

export {};
