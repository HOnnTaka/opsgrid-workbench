export const PLATFORM_CSRF_COOKIE = 'suda-csrf-token';
export const PLATFORM_CSRF_HEADER = 'X-Suda-Csrf-Token';

function readCsrfCookie(): string | undefined {
  const prefix = `${PLATFORM_CSRF_COOKIE}=`;
  return document.cookie.split(';').map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(prefix))?.slice(prefix.length);
}

/** 平台页面已注入 token 时，补回缺失的 CSRF Cookie，并确认浏览器接受了写入。 */
export function restorePlatformCsrfCookie(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    if (readCsrfCookie()) return true;
    const platformWindow = window as Window & {
      csrfToken?: string;
      __platform__?: { csrfToken?: string };
    };
    const token = platformWindow.csrfToken || platformWindow.__platform__?.csrfToken;
    if (!token || /[^\x21-\x7e]|[";,\\]/.test(token)) return false;
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${PLATFORM_CSRF_COOKIE}=${token}; Path=/; SameSite=Lax${secure}`;
    return readCsrfCookie() === token;
  } catch {
    return false;
  }
}
