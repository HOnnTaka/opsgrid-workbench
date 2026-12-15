import axios, {
  AxiosError,
  type AxiosAdapter,
  type AxiosInstance,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';

declare module 'axios' {
  export interface AxiosRequestConfig {
    meta?: {
      autoJumpToLogin?: boolean;
    };
  }
}

type DemoResponseType = 'json' | 'blob' | 'arraybuffer' | 'text';

const JSON_CONTENT_TYPE_REGEX = /application\/(?:[\w.+-]+\+)?json/i;
const HTML_CONTENT_TYPE_REGEX = /text\/html/i;
const HTML_BODY_START_REGEX = /^\s*(?:<!doctype\s+html|<html)\b/i;

let backendUnavailableLatch = false;

function isForcedStaticMode(): boolean {
  if (import.meta.env.VITE_DEMO_STATIC === 'true') {
    return true;
  }
  if (typeof window === 'undefined') {
    return false;
  }
  const { protocol, hostname } = window.location;
  return protocol === 'file:' || hostname.endsWith('.github.io');
}

function getHeaderValue(headers: unknown, targetName: string): string {
  if (!headers || typeof headers !== 'object') return '';
  const lower = targetName.toLowerCase();
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    if (key.toLowerCase() === lower && value != null) {
      return String(value);
    }
  }
  return '';
}

function extractUrlAndParams(
  rawUrl: string | undefined,
  configParams: unknown,
): { pathname: string; params: Record<string, unknown> } {
  const inputUrl = rawUrl || '/';
  let pathname = inputUrl;
  const params: Record<string, unknown> = {};

  try {
    const baseOrigin =
      typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null'
        ? window.location.origin
        : 'http://localhost';
    const parsed = new URL(inputUrl, baseOrigin);
    pathname = parsed.pathname;
    parsed.searchParams.forEach((value, key) => {
      if (Object.prototype.hasOwnProperty.call(params, key)) {
        const existing = params[key];
        params[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
      } else {
        params[key] = value;
      }
    });
  } catch {
    pathname = inputUrl.split('?')[0] || '/';
  }

  if (configParams && typeof configParams === 'object' && !Array.isArray(configParams)) {
    if (configParams instanceof URLSearchParams) {
      configParams.forEach((value, key) => {
        params[key] = value;
      });
    } else {
      for (const [key, value] of Object.entries(configParams as Record<string, unknown>)) {
        if (value !== undefined) {
          params[key] = value;
        }
      }
    }
  }

  return { pathname, params };
}

function parseRequestBody(data: unknown): unknown {
  if (typeof data !== 'string') return data;
  const trimmed = data.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return data;
  }
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return data;
  }
}

function normalizeDemoResponseType(responseType: string | undefined): DemoResponseType {
  if (responseType === 'blob' || responseType === 'arraybuffer' || responseType === 'text') {
    return responseType;
  }
  return 'json';
}

function copyBytesToArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function convertDemoPayload(
  rawPayload: unknown,
  contentType: string,
  responseType: DemoResponseType,
): unknown {
  if (rawPayload instanceof Uint8Array) {
    if (responseType === 'blob') {
      return new Blob([copyBytesToArrayBuffer(rawPayload)], {
        type: contentType || 'application/octet-stream',
      });
    }
    if (responseType === 'arraybuffer') {
      return copyBytesToArrayBuffer(rawPayload);
    }
    const decoded = new TextDecoder().decode(rawPayload);
    if (responseType === 'text') {
      return decoded;
    }
    try {
      return JSON.parse(decoded) as unknown;
    } catch {
      return decoded;
    }
  }

  if (rawPayload instanceof ArrayBuffer) {
    return convertDemoPayload(new Uint8Array(rawPayload), contentType, responseType);
  }

  if (responseType === 'blob') {
    if (rawPayload instanceof Blob) return rawPayload;
    const text = typeof rawPayload === 'string' ? rawPayload : JSON.stringify(rawPayload ?? '');
    return new Blob([text], { type: contentType || 'application/octet-stream' });
  }

  if (responseType === 'arraybuffer') {
    const text = typeof rawPayload === 'string' ? rawPayload : JSON.stringify(rawPayload ?? '');
    return new TextEncoder().encode(text).buffer;
  }

  if (responseType === 'text') {
    return typeof rawPayload === 'string' ? rawPayload : JSON.stringify(rawPayload ?? '');
  }

  return rawPayload;
}

function extractErrorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object') {
    const record = data as Record<string, unknown>;
    if (typeof record.message === 'string' && record.message.trim()) {
      return record.message;
    }
    if (typeof record.error === 'string' && record.error.trim()) {
      return record.error;
    }
  }
  if (typeof data === 'string' && data.trim()) {
    return data;
  }
  return `Request failed with status code ${status}`;
}

function isHtmlSpaFallbackResponse(
  response: AxiosResponse,
  expectedType: string | undefined,
): boolean {
  if (expectedType === 'text') return false;
  const contentType = getHeaderValue(response.headers, 'content-type');
  if (HTML_CONTENT_TYPE_REGEX.test(contentType)) {
    return true;
  }
  if (typeof response.data === 'string' && HTML_BODY_START_REGEX.test(response.data)) {
    return true;
  }
  if (response.data instanceof Blob && HTML_CONTENT_TYPE_REGEX.test(response.data.type)) {
    return true;
  }
  return false;
}

function hasStructuredApiJsonError(response: AxiosResponse): boolean {
  const contentType = getHeaderValue(response.headers, 'content-type');
  if (JSON_CONTENT_TYPE_REGEX.test(contentType)) {
    return true;
  }
  return Boolean(
    response.data &&
      typeof response.data === 'object' &&
      !(response.data instanceof Blob) &&
      !(response.data instanceof ArrayBuffer) &&
      ('error' in response.data || 'message' in response.data || 'batch' in response.data),
  );
}

function shouldFallbackFromHttpError(err: unknown, config: InternalAxiosRequestConfig): boolean {
  if (config.signal?.aborted || axios.isCancel(err)) {
    return false;
  }
  if (!(err instanceof AxiosError)) {
    return false;
  }
  const response = err.response;
  if (!response) {
    // Express port offline / connection refused / offline browser
    return true;
  }
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    return !hasStructuredApiJsonError(response);
  }
  if (response.status === 404 || response.status === 405) {
    return !hasStructuredApiJsonError(response);
  }
  if (response.status === 500) {
    // Vite dev proxy returns an empty body 500 when Express (:3001) is not listening
    const isEmptyBody = response.data === '' || response.data == null;
    return isEmptyBody && !hasStructuredApiJsonError(response);
  }
  return false;
}

function normalizeRequestHeaders(headers: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (!headers || typeof headers !== 'object') return result;
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      result[key.toLowerCase()] = String(value);
    }
  }
  return result;
}

async function dispatchViaDemoEngine(config: InternalAxiosRequestConfig): Promise<AxiosResponse> {
  if (config.signal?.aborted) {
    throw new axios.CanceledError('Request canceled');
  }

  const { pathname, params } = extractUrlAndParams(config.url, config.params);
  const responseType = normalizeDemoResponseType(config.responseType);
  const { dispatchDemoApi } = await import('@server/demo-engine/router');

  const demoResponse = await dispatchDemoApi({
    method: String(config.method || 'GET').toUpperCase(),
    url: pathname,
    params,
    data: parseRequestBody(config.data),
    headers: normalizeRequestHeaders(config.headers),
    responseType,
  });

  if (config.signal?.aborted) {
    throw new axios.CanceledError('Request canceled');
  }

  const headers = demoResponse.headers || {};
  const contentType = getHeaderValue(headers, 'content-type') || 'application/json';
  const payload = convertDemoPayload(demoResponse.data, contentType, responseType);

  const axiosResponse: AxiosResponse = {
    data: payload,
    status: demoResponse.status,
    statusText: demoResponse.status >= 400 ? 'Error' : 'OK',
    headers,
    config,
    request: {},
  };

  if (demoResponse.status >= 400) {
    throw new AxiosError(
      extractErrorMessage(payload, demoResponse.status),
      String(demoResponse.status),
      config,
      undefined,
      axiosResponse,
    );
  }

  return axiosResponse;
}

const resolvedNetworkAdapter: AxiosAdapter | undefined =
  typeof axios.defaults.adapter !== 'undefined'
    ? axios.getAdapter(axios.defaults.adapter)
    : undefined;

const isomorphicAdapter: AxiosAdapter = async (
  config: InternalAxiosRequestConfig,
): Promise<AxiosResponse> => {
  if (isForcedStaticMode() || backendUnavailableLatch || !resolvedNetworkAdapter) {
    return dispatchViaDemoEngine(config);
  }

  try {
    const response = await resolvedNetworkAdapter(config);
    if (isHtmlSpaFallbackResponse(response, config.responseType)) {
      backendUnavailableLatch = true;
      return dispatchViaDemoEngine(config);
    }
    return response;
  } catch (err) {
    if (shouldFallbackFromHttpError(err, config)) {
      backendUnavailableLatch = true;
      return dispatchViaDemoEngine(config);
    }
    throw err;
  }
};

export function isDemoStaticFallbackActive(): boolean {
  return isForcedStaticMode() || backendUnavailableLatch;
}

export const axiosForBackend: AxiosInstance = axios.create({
  withCredentials: true,
  adapter: isomorphicAdapter,
});
