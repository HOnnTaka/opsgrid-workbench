/** 与服务端缩略图代理的来源白名单保持一致。 */
export const SERVER_THUMBNAIL_ENDPOINT = '/api/daily-inventory/image-thumb';
export const SERVER_THUMBNAIL_HOSTS = new Set([
  'assets.opsgrid.invalid',
  'img.opsgrid.invalid',
  'cdn.opsgrid.invalid',
  'example.invalid',
]);

/**
 * 获取当前独立工作台或子路径部署的基础路径，兼容 Vite `base: './'` 与子路径挂载环境
 */
export function getClientBasePath(): string {
  const envBasePath =
    (typeof process !== 'undefined' && process.env?.CLIENT_BASE_PATH) || '';
  if (envBasePath && envBasePath !== '/' && envBasePath !== './' && envBasePath !== '.') {
    return String(envBasePath).trim().replace(/\/+$/, '');
  }

  let metaBaseUrl = '';
  try {
    metaBaseUrl = (new Function('return typeof import.meta !== "undefined" ? import.meta.env?.BASE_URL : "";'))();
  } catch {
    return '';
  }
  const cleanMeta = String(metaBaseUrl || '').trim().replace(/\/+$/, '');
  if (cleanMeta && cleanMeta !== '/' && cleanMeta !== '.' && cleanMeta !== './') {
    return cleanMeta;
  }

  try {
    if (typeof window !== 'undefined' && window.location?.pathname) {
      const match = window.location.pathname.match(/^(\/(?:app|spark\/p)\/[^/]+)/);
      if (match) return match[1];
    }
  } catch {
    return '';
  }

  return '';
}

export function canUseServerThumbnail(url: string): boolean {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return SERVER_THUMBNAIL_HOSTS.has(hostname) || hostname.endsWith('.invalid');
  } catch {
    return false;
  }
}

/** 构造 Excel 原生 =IMAGE("...") 公式文本（不含前导等号）；非 http(s) URL 返回空串。 */
export function buildExcelImageFormula(rawUrl?: string | null): string {
  const cleanUrl = String(rawUrl || '').trim();
  if (!/^https?:\/\//i.test(cleanUrl)) return '';
  return `IMAGE("${cleanUrl.replace(/"/g, '""')}")`;
}
