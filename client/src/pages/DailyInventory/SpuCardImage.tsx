import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Image } from '@/components/ui/image';
import { cn } from '@/lib/utils';
import { canUseServerThumbnail } from './inventory-image-source';
import {
  acquireSpuThumbnailObjectUrl,
  loadSpuThumbnail,
  needsProxyThumbnail,
  peekSpuThumbnailBlob,
  rememberSpuThumbnail,
  resolveDirectThumbnailUrl,
  type SpuThumbnailResult,
  type SpuThumbnailSize,
} from './spu-card-thumbnail';

type LoadStage = 'oss-direct' | 'proxy' | 'proxy-refresh' | 'raw-direct' | 'failed';

const MAX_LOADED_URL_CACHE = 500;
const loadedDirectUrls = new Set<string>();
const loadedProxyUrls = new Set<string>();

function rememberLoadedUrl(cache: Set<string>, url: string): void {
  if (!url) return;
  if (cache.has(url)) {
    cache.delete(url);
  }
  cache.add(url);
  while (cache.size > MAX_LOADED_URL_CACHE) {
    const oldest = cache.values().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

export interface SpuCardImageProps {
  src: string;
  alt: string;
  size?: SpuThumbnailSize;
  className?: string;
  eager?: boolean;
  rootMargin?: string;
  fetchPriority?: 'high' | 'low' | 'auto';
  onAllFailed?: () => void;
}

function resolveInitialStage(src: string, size: SpuThumbnailSize): LoadStage {
  const clean = String(src || '').trim();
  if (!clean) return 'failed';
  if (needsProxyThumbnail(clean, size)) return 'proxy';
  if (canUseServerThumbnail(clean)) return 'oss-direct';
  return 'raw-direct';
}

function resolveCandidateDirectUrl(
  stage: LoadStage,
  cleanSrc: string,
  size: SpuThumbnailSize,
): string | undefined {
  if (stage === 'oss-direct') return resolveDirectThumbnailUrl(cleanSrc, size) ?? undefined;
  if (stage === 'raw-direct') return cleanSrc || undefined;
  return undefined;
}

interface ProxyResultState {
  stage: 'proxy' | 'proxy-refresh';
  result: SpuThumbnailResult;
}

interface ProxyDisplayState {
  selection: ProxyResultState;
  objectUrl: string;
}

const SpuCardImageInner = memo(function SpuCardImageInner({
  src,
  alt,
  size = 'card',
  className,
  eager = false,
  rootMargin = '200px 0px',
  fetchPriority,
  onAllFailed,
}: SpuCardImageProps) {
  const cleanSrc = String(src || '').trim();
  const initialStage = resolveInitialStage(cleanSrc, size);
  const initialDirectPreloaded = (() => {
    if (initialStage !== 'oss-direct' && initialStage !== 'raw-direct') return null;
    const candidate = resolveCandidateDirectUrl(initialStage, cleanSrc, size);
    return candidate && loadedDirectUrls.has(candidate) ? candidate : null;
  })();
  const slotRef = useRef<HTMLSpanElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [stage, setStage] = useState<LoadStage>(initialStage);
  const [inView, setInView] = useState(() => {
    if (
      eager ||
      typeof IntersectionObserver !== 'function' ||
      Boolean(peekSpuThumbnailBlob(cleanSrc, size, { touch: false }))
    ) {
      return true;
    }
    return Boolean(initialDirectPreloaded);
  });
  const [proxyResult, setProxyResult] = useState<ProxyResultState | null>(() => {
    if (initialStage !== 'proxy') return null;
    const blob = peekSpuThumbnailBlob(cleanSrc, size, { touch: false });
    return blob ? { stage: initialStage, result: { blob, source: 'memory' } } : null;
  });
  const [proxyDisplay, setProxyDisplay] = useState<ProxyDisplayState | null>(null);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(initialDirectPreloaded);
  const [instantUrl, setInstantUrl] = useState<string | null>(initialDirectPreloaded);
  const selection = proxyResult?.stage === stage ? proxyResult : null;

  // 提交后持有 URL，让已缓存的图片在浏览器绘制首帧前就能显示。
  useLayoutEffect(() => {
    if (!selection) {
      setProxyDisplay(null);
      return undefined;
    }
    const lease = acquireSpuThumbnailObjectUrl(cleanSrc, size, selection.result.blob);
    if (!lease) {
      setProxyResult(null);
      setStage('raw-direct');
      return undefined;
    }
    setProxyDisplay({ selection, objectUrl: lease.objectUrl });
    return lease.release;
  }, [cleanSrc, size, selection]);

  useEffect(() => {
    if (stage !== 'oss-direct' && stage !== 'raw-direct') return undefined;
    if (inView) return undefined;
    if (typeof IntersectionObserver !== 'function' || !slotRef.current) {
      setInView(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );
    observer.observe(slotRef.current);
    return () => observer.disconnect();
  }, [stage, inView, rootMargin]);

  useEffect(() => {
    if (stage !== 'proxy' && stage !== 'proxy-refresh') return undefined;
    if (selection) return undefined;

    let disposed = false;
    let controller: AbortController | undefined;
    let observer: IntersectionObserver | undefined;

    const cancel = () => {
      controller?.abort();
      controller = undefined;
    };

    const startLoad = () => {
      if (disposed || controller) return;
      const current = new AbortController();
      controller = current;
      void loadSpuThumbnail(cleanSrc, size, current.signal, {
        bypassCache: stage === 'proxy-refresh',
      }).then((result) => {
        if (disposed || current.signal.aborted) return;
        observer?.disconnect();
        if (!result) {
          setStage(canUseServerThumbnail(cleanSrc) ? 'failed' : 'raw-direct');
          if (canUseServerThumbnail(cleanSrc)) onAllFailed?.();
          return;
        }
        setProxyResult({ stage, result });
      });
    };

    const canStartImmediately =
      eager ||
      stage === 'proxy-refresh' ||
      Boolean(peekSpuThumbnailBlob(cleanSrc, size)) ||
      typeof IntersectionObserver !== 'function' ||
      !slotRef.current;

    if (canStartImmediately) {
      startLoad();
    } else {
      observer = new IntersectionObserver(
        ([entry]) => {
          if (entry?.isIntersecting) {
            startLoad();
          } else {
            cancel();
          }
        },
        { rootMargin },
      );
      observer.observe(slotRef.current!);
    }

    return () => {
      disposed = true;
      observer?.disconnect();
      cancel();
    };
  }, [cleanSrc, size, stage, eager, rootMargin, selection]);

  const activeProxy = proxyDisplay?.selection === selection ? proxyDisplay : null;
  let displayUrl: string | undefined;
  if (stage === 'oss-direct' && inView) {
    displayUrl = resolveDirectThumbnailUrl(cleanSrc, size) ?? undefined;
  } else if ((stage === 'proxy' || stage === 'proxy-refresh') && activeProxy) {
    displayUrl = activeProxy.objectUrl;
  } else if (stage === 'raw-direct' && (inView || eager)) {
    displayUrl = cleanSrc;
  }

  // 浏览器缓存同步命中或会话内已加载过的图片直接在布局阶段完成标记，杜绝首帧 opacity: 0 淡入闪白
  useLayoutEffect(() => {
    if (!displayUrl) return undefined;
    const alreadyLoaded =
      ((stage === 'oss-direct' || stage === 'raw-direct') && loadedDirectUrls.has(displayUrl)) ||
      ((stage === 'proxy' || stage === 'proxy-refresh') && loadedProxyUrls.has(displayUrl));
    if (alreadyLoaded) {
      setLoadedUrl(displayUrl);
      setInstantUrl(displayUrl);
      return undefined;
    }
    const node = imgRef.current;
    if (!node || !node.complete || node.naturalWidth <= 0) return undefined;
    if (stage === 'oss-direct' || stage === 'raw-direct') {
      rememberLoadedUrl(loadedDirectUrls, displayUrl);
    } else if (stage === 'proxy' || stage === 'proxy-refresh') {
      rememberLoadedUrl(loadedProxyUrls, displayUrl);
    }
    setLoadedUrl(displayUrl);
    setInstantUrl(displayUrl);
    return undefined;
  }, [displayUrl, stage]);

  const handleLoad = useCallback(() => {
    if (!displayUrl) return;
    if (stage === 'oss-direct' || stage === 'raw-direct') {
      rememberLoadedUrl(loadedDirectUrls, displayUrl);
    } else if (stage === 'proxy' || stage === 'proxy-refresh') {
      rememberLoadedUrl(loadedProxyUrls, displayUrl);
    }
    setLoadedUrl(displayUrl);
    if (activeProxy) {
      void rememberSpuThumbnail(cleanSrc, size, activeProxy.selection.result).catch(() => undefined);
    }
  }, [displayUrl, stage, activeProxy, cleanSrc, size]);

  const handleError = useCallback(() => {
    if (displayUrl) {
      loadedDirectUrls.delete(displayUrl);
      loadedProxyUrls.delete(displayUrl);
    }
    setLoadedUrl(null);
    setInstantUrl(null);
    setProxyResult(null);
    if (stage === 'oss-direct') {
      setStage('proxy');
    } else if (stage === 'proxy') {
      const source = activeProxy?.selection.result.source;
      if (source === 'idb' || source === 'memory') {
        setStage('proxy-refresh');
      } else if (canUseServerThumbnail(cleanSrc)) {
        setStage('failed');
        onAllFailed?.();
      } else {
        setStage('raw-direct');
      }
    } else if (stage === 'proxy-refresh') {
      if (canUseServerThumbnail(cleanSrc)) {
        setStage('failed');
        onAllFailed?.();
      } else {
        setStage('raw-direct');
      }
    } else {
      setStage('failed');
      onAllFailed?.();
    }
  }, [displayUrl, stage, activeProxy, onAllFailed]);

  const isLoaded = Boolean(displayUrl && loadedUrl === displayUrl);
  const isInstant = Boolean(displayUrl && instantUrl === displayUrl);

  return (
    <span ref={slotRef} className="spu-lazy-img-slot">
      {displayUrl && stage !== 'failed' ? (
        <Image
          ref={imgRef}
          src={displayUrl}
          alt={alt}
          className={cn('spu-lazy-img bg-none', className)}
          data-loaded={isLoaded ? 'true' : 'false'}
          data-instant={isInstant ? 'true' : undefined}
          loading="eager"
          decoding={isInstant ? 'auto' : 'async'}
          fetchPriority={fetchPriority}
          onLoad={handleLoad}
          onError={handleError}
        />
      ) : null}
    </span>
  );
});

export const SpuCardImage = memo(function SpuCardImage(props: SpuCardImageProps) {
  const key = `${props.size ?? 'card'}:${String(props.src || '').trim()}`;
  return <SpuCardImageInner key={key} {...props} />;
});

export function resetSpuCardImageCacheForTest(): void {
  loadedDirectUrls.clear();
  loadedProxyUrls.clear();
}

export default SpuCardImage;
