type PlatformWindow = Window & {
  appId?: string;
  PLATFORM_APP_ID?: string;
  __platform__?: { appId?: string };
};

let cachedAppId: string | null | undefined;

/**
 * 解析当前应用 appId。
 *
 * 兼容从 window.__platform__、环境变量或 URL /app/<appId>/ 路径中读取应用标识，
 * 在独立运行与演示模式下保持安全兜底。
 */
export function resolveAppId(): string | null {
  if (cachedAppId !== undefined) return cachedAppId;

  const scoped = typeof window === 'undefined' ? undefined : (window as PlatformWindow);
  const fromWindow =
    scoped?.__platform__?.appId || scoped?.PLATFORM_APP_ID || scoped?.appId;
  if (typeof fromWindow === 'string' && fromWindow.trim()) {
    cachedAppId = fromWindow.trim();
    return cachedAppId;
  }

  const envAppId = process.env.CLIENT_BASE_PATH || import.meta.env.BASE_URL || '';
  const fromEnv = envAppId.match(/\/app\/([^/]+)/)?.[1];
  if (fromEnv) {
    cachedAppId = fromEnv;
    return cachedAppId;
  }

  const fromPath =
    typeof location === 'undefined'
      ? undefined
      : location.pathname.match(/\/app\/([^/]+)/)?.[1];
  // 只缓存命中结果：平台若稍后才注入 __platform__，仍能在下次调用时取到
  return fromPath || null;
}
