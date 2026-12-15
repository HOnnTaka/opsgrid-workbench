import type { AxiosRequestConfig, AxiosResponse } from 'axios';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { tfStatic, tStatic } from '@/i18n';
import { restorePlatformCsrfCookie } from '@/utils/platform-csrf-cookie';

const INVENTORY_GET_PATHS = new Set([
  '/api/daily-inventory/manifest',
  '/api/daily-inventory/snapshot',
  '/api/daily-inventory/pipeline-details',
  '/api/daily-inventory/four-country-replenishment',
]);

// 平台 CSRF 中间件返回 Forbidden 前缀和其中一条固定文案。
const PLATFORM_CSRF_MESSAGES = new Set([
  'csrf token not found in cookie.',
  'csrf token not found in header.',
  'csrf token not match.',
]);

type AccessMessageKind = 'csrf' | 'login' | 'forbidden';

function getAccessMessage(kind: AccessMessageKind): string {
  switch (kind) {
    case 'csrf':
      return tStatic(
        '看板会话需要刷新。请在新标签页刷新会话后回到这里重试。',
        'Dashboard session needs refresh. Please refresh your session in a new tab, then return and retry.',
      );
    case 'login':
      return tStatic(
        '平台登录已失效。请在新标签页登录后回到这里重试。',
        'Platform login expired. Sign in via a new tab, then return and retry.',
      );
    case 'forbidden':
      return tStatic(
        '当前账号没有读取库存数据的权限，请联系管理员。',
        'Your account lacks permission to read inventory data. Contact an administrator.',
      );
  }
}

export type InventorySessionIssue = {
  kind: 'csrf' | 'login';
  loginUrl?: string;
};

export class InventoryReadAccessError extends Error {
  declare readonly cause: unknown;

  constructor(readonly kind: AccessMessageKind, cause: unknown) {
    super(getAccessMessage(kind));
    Object.defineProperty(this, 'cause', { value: cause });
  }
}

let sessionIssue: InventorySessionIssue | undefined;
let nextReadId = 0;
let lastSessionEvidenceId = 0;
const listeners = new Set<() => void>();

export const getInventorySessionIssue = () => sessionIssue;

export function subscribeInventorySession(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function recordSessionEvidence(readId: number, issue: InventorySessionIssue | undefined): void {
  if (readId < lastSessionEvidenceId) return;
  lastSessionEvidenceId = readId;
  if (issue?.kind === sessionIssue?.kind && issue?.loginUrl === sessionIssue?.loginUrl) return;
  sessionIssue = issue;
  if (issue?.kind === 'login' && !issue.loginUrl) preloadPlatformLogin();
  listeners.forEach((listener) => listener());
}

export function getInventoryHttpErrorResponse(error: unknown): AxiosResponse<unknown> | undefined {
  if (!error || typeof error !== 'object' || !('response' in error)) return undefined;
  const response = error.response;
  return response && typeof response === 'object' && 'status' in response
    ? response as AxiosResponse<unknown>
    : undefined;
}

export function getInventoryErrorMessage(payload: unknown): string | undefined {
  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed || /^<(?:!doctype|html)\b/i.test(trimmed)) return undefined;
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        return getInventoryErrorMessage(JSON.parse(trimmed)) ?? trimmed;
      } catch {
        return trimmed;
      }
    }
    return trimmed;
  }
  if (!payload || typeof payload !== 'object') return undefined;
  const record = payload as { message?: unknown; error?: { message?: unknown } };
  const message = record.error?.message ?? record.message;
  return typeof message === 'string' ? message.trim() : undefined;
}

function isPlatformCsrfError(response?: AxiosResponse<unknown>): boolean {
  if (response?.status !== 403) return false;
  const message = getInventoryErrorMessage(response.data)?.replace(/^Forbidden[，,]\s*/, '');
  return Boolean(message && PLATFORM_CSRF_MESSAGES.has(message));
}

function assertSameOriginInventoryGet(url: string): void {
  if (!INVENTORY_GET_PATHS.has(url.split('?')[0])) {
    throw new Error(tStatic('该地址不支持库存会话恢复。', 'Session recovery is not supported for this URL.'));
  }
  if (typeof window === 'undefined') return;

  // getUri 按 SDK 的规则拼接根路径和平台挂载前缀，再按浏览器的基地址解析。
  const target = new URL(axiosForBackend.getUri({ url }), document.baseURI || window.location.href);
  if (target.origin !== window.location.origin || !/^https?:$/.test(target.protocol)) {
    throw new Error(tStatic('库存数据只允许通过当前站点读取。', 'Inventory data can only be read from the current origin.'));
  }
}

type InventoryReadOptions = Pick<AxiosRequestConfig, 'params' | 'onDownloadProgress'>;

/** 只恢复可重放的库存读取。SDK 可能将 403 作为正常响应返回。 */
export async function readInventoryGet<T>(url: string, options?: InventoryReadOptions): Promise<T> {
  const readId = ++nextReadId;
  const startedWhilePaused = Boolean(sessionIssue);
  const read = async () => {
    assertSameOriginInventoryGet(url);
    const response = await axiosForBackend.get<T>(url, {
      params: options?.params,
      onDownloadProgress: options?.onDownloadProgress,
      meta: { autoJumpToLogin: false },
    });
    if (response.status >= 400) {
      throw Object.assign(
        new Error(tfStatic('库存读取失败（{status}）', 'Inventory read failed ({status})', { status: response.status })),
        { response },
      );
    }
    return response.data;
  };

  try {
    const data = await read().catch((error: unknown) => {
      if (isPlatformCsrfError(getInventoryHttpErrorResponse(error)) && restorePlatformCsrfCookie()) {
        return read();
      }
      throw error;
    });
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error(tStatic('库存接口返回的内容无法读取，请重试。', 'Unable to parse inventory response. Please retry.'));
    }
    // 仅由暂停后发起并成功返回的库存请求恢复探测，忽略暂停前已在途的回包。
    if (!sessionIssue || startedWhilePaused) recordSessionEvidence(readId, undefined);
    return data;
  } catch (error) {
    const response = getInventoryHttpErrorResponse(error);
    if (response?.status === 401) {
      const header = response.headers?.['x-login-url'];
      const loginUrl = typeof header === 'string' ? getPlatformLoginUrl(header) : undefined;
      recordSessionEvidence(readId, { kind: 'login', loginUrl });
      throw new InventoryReadAccessError('login', error);
    }
    if (response?.status === 403) {
      if (isPlatformCsrfError(response)) {
        recordSessionEvidence(readId, { kind: 'csrf' });
        throw new InventoryReadAccessError('csrf', error);
      }
      throw new InventoryReadAccessError('forbidden', error);
    }
    throw error;
  }
}

export function getInventoryRecoveryAction(issue: InventorySessionIssue) {
  return {
    message: getAccessMessage(issue.kind),
    label:
      issue.kind === 'login'
        ? tStatic('在新标签页登录', 'Sign In in New Tab')
        : tStatic('在新标签页刷新会话', 'Refresh Session in New Tab'),
  };
}

function getPlatformLoginUrl(value?: string): string | undefined {
  if (!value || typeof window === 'undefined') return undefined;
  try {
    const url = new URL(value, window.location.href);
    if (url.protocol === 'https:' || (url.protocol === 'http:' && url.origin === window.location.origin)) {
      return url.href;
    }
  } catch {
    return undefined;
  }
}

let platformLogin: ((returnUrl: string) => boolean) | undefined;

function preloadPlatformLogin(): void {
  if (platformLogin || typeof window === 'undefined') return;
  // 提前加载 SDK，确保点击时仍可同步打开新标签页。
  void import('@/platform-kit/auth').then(({ authClient }) => {
    platformLogin = (returnUrl) => !authClient.session.redirectToLogin({ newTab: true, returnUrl }).error;
  }).catch(() => undefined);
}

export function openInventorySessionRecovery(issue: InventorySessionIssue): void {
  const returnUrl = window.location.href;
  if (issue.kind === 'login') {
    const loginUrl = getPlatformLoginUrl(issue.loginUrl);
    if (loginUrl) {
      window.open(loginUrl, '_blank', 'noopener');
      return;
    }
    if ((window as Window & { appId?: string }).appId && platformLogin?.(returnUrl)) return;
  }
  // 重新打开当前应用入口以刷新会话状态，原页面保留当前操作。
  window.open(returnUrl, '_blank', 'noopener');
}
