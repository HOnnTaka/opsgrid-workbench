import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import { createPortal } from 'react-dom';
import './image-preview-modal.css';
import { getAppZoomFactor, getZoomedViewportSize, toZoomedCssPx } from '@/lib/viewport-zoom';
import { Image } from '@client/src/components/ui/image';
import { SpuCardImage } from './SpuCardImage';
import { useLocale } from '@/i18n';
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

export type ImagePreview = { src: string; title: string };
export type ImageHoverPreview = ImagePreview & { x: number; y: number };
export type ImageHoverPreviewHandle = {
  readonly __hoverHandle: true;
  getSnapshot: () => ImagePreview | null;
  getCoords: () => { x: number; y: number };
  subscribe: (listener: () => void) => () => void;
  bindCardEl: (el: HTMLDivElement | null) => void;
};
export type ImageHoverPreviewInput = ImageHoverPreview | ImageHoverPreviewHandle;

function isHoverPreviewHandle(
  value: ImageHoverPreviewInput | undefined,
): value is ImageHoverPreviewHandle {
  return Boolean(value && '__hoverHandle' in value && value.__hoverHandle === true);
}

function HoverPreviewHandlePortal({ handle }: { handle: ImageHoverPreviewHandle }) {
  const preview = useSyncExternalStore(handle.subscribe, handle.getSnapshot, () => null);
  if (!preview) return null;
  const coords = handle.getCoords();
  const card = (
    <div
      ref={handle.bindCardEl}
      className="image-hover-preview-card"
      style={{ transform: `translate3d(${coords.x}px, ${coords.y}px, 0)` }}
    >
      <SpuCardImage
        src={preview.src}
        alt={preview.title}
        size="thumb"
        eager
      />
    </div>
  );
  if (typeof document !== 'undefined' && document.body) {
    return createPortal(card, document.body);
  }
  return card;
}

/** Shared lightweight image hover preview used by the raw data and hierarchy views. */
export function ImageHoverPreviewCard({ image }: { image?: ImageHoverPreviewInput }) {
  if (!image) return null;
  if (isHoverPreviewHandle(image)) {
    return <HoverPreviewHandlePortal handle={image} />;
  }
  const card = (
    <div
      className="image-hover-preview-card"
      style={{ transform: `translate3d(${image.x}px, ${image.y}px, 0)` }}
    >
      <SpuCardImage
        src={image.src}
        alt={image.title}
        size="thumb"
        eager
      />
    </div>
  );
  if (typeof document !== 'undefined' && document.body) {
    return createPortal(card, document.body);
  }
  return card;
}

function computeHoverCoords(event: ReactMouseEvent<HTMLElement>) {
  const size = 236;
  const zoom = getAppZoomFactor();
  const clientX = toZoomedCssPx(event.clientX, zoom);
  const clientY = toZoomedCssPx(event.clientY, zoom);
  const { width: vw, height: vh } = getZoomedViewportSize(zoom);
  const x =
    typeof window === 'undefined'
      ? clientX + 14
      : Math.min(vw - size - 12, clientX + 14);
  const y =
    typeof window === 'undefined'
      ? clientY + 14
      : Math.max(12, Math.min(vh - size - 12, clientY - 24));
  return { x: Math.max(12, x), y };
}

export function useImageHoverPreview() {
  const stateRef = useRef<{
    current: ImagePreview | null;
    coords: { x: number; y: number };
    cardEl: HTMLDivElement | null;
    rafId: number | null;
    listeners: Set<() => void>;
  }>({
    current: null,
    coords: { x: 0, y: 0 },
    cardEl: null,
    rafId: null,
    listeners: new Set(),
  });

  const cancelScheduledFrame = useCallback(() => {
    const state = stateRef.current;
    if (state.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(state.rafId);
      state.rafId = null;
    }
  }, []);

  const schedulePositionUpdate = useCallback(() => {
    const state = stateRef.current;
    if (!state.cardEl) return;
    if (typeof requestAnimationFrame !== 'function') {
      state.cardEl.style.transform = `translate3d(${state.coords.x}px, ${state.coords.y}px, 0)`;
      return;
    }
    if (state.rafId !== null) return;
    state.rafId = requestAnimationFrame(() => {
      state.rafId = null;
      if (state.cardEl && state.current) {
        state.cardEl.style.transform = `translate3d(${state.coords.x}px, ${state.coords.y}px, 0)`;
      }
    });
  }, []);

  const notifyListeners = useCallback(() => {
    stateRef.current.listeners.forEach((listener) => listener());
  }, []);

  const hoveredImage = useMemo<ImageHoverPreviewHandle>(
    () => ({
      __hoverHandle: true,
      getSnapshot: () => stateRef.current.current,
      getCoords: () => stateRef.current.coords,
      subscribe: (listener: () => void) => {
        const listeners = stateRef.current.listeners;
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      bindCardEl: (el: HTMLDivElement | null) => {
        stateRef.current.cardEl = el;
        if (el) {
          const { x, y } = stateRef.current.coords;
          el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        }
      },
    }),
    [],
  );

  const trackImageHover = useCallback(
    (event: ReactMouseEvent<HTMLElement>, src?: string, title?: string) => {
      if (!src) return;
      const state = stateRef.current;
      const nextTitle = title || '';
      const { x, y } = computeHoverCoords(event);
      const samePreview = Boolean(
        state.current &&
        state.current.src === src &&
        state.current.title === nextTitle,
      );
      if (!samePreview || Math.abs(state.coords.x - x) >= 2 || Math.abs(state.coords.y - y) >= 2) {
        state.coords = { x, y };
        schedulePositionUpdate();
      }
      if (!samePreview) {
        state.current = { src, title: nextTitle };
        notifyListeners();
      }
    },
    [notifyListeners, schedulePositionUpdate],
  );

  const clearImageHover = useCallback(() => {
    const state = stateRef.current;
    cancelScheduledFrame();
    if (state.current !== null) {
      state.current = null;
      notifyListeners();
    }
  }, [cancelScheduledFrame, notifyListeners]);

  const handleImageMouseMove = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      const state = stateRef.current;
      if (!state.current) return;
      const { x, y } = computeHoverCoords(event);
      if (Math.abs(state.coords.x - x) < 2 && Math.abs(state.coords.y - y) < 2) {
        return;
      }
      state.coords = { x, y };
      schedulePositionUpdate();
    },
    [schedulePositionUpdate],
  );

  useEffect(() => {
    const state = stateRef.current;
    return () => {
      cancelScheduledFrame();
      state.current = null;
      state.cardEl = null;
      state.listeners.clear();
    };
  }, [cancelScheduledFrame]);

  return {
    hoveredImage,
    trackImageHover,
    clearImageHover,
    handleImageMouseEnter: trackImageHover,
    handleImageMouseMove,
    handleImageMouseLeave: clearImageHover,
  };
}

export function useImagePreview() {
  const [activeImage, setActiveImage] = useState<ImagePreview>();
  const openImagePreview = useCallback((src: string, title: string) => setActiveImage({ src, title }), []);
  const closeImagePreview = useCallback(() => setActiveImage(undefined), []);
  return { activeImage, openImagePreview, closeImagePreview };
}

export default function ImagePreviewModal({ image, onClose }: { image?: ImagePreview; onClose: () => void }) {
  const { t, tf } = useLocale();
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [imageLoadFailed, setImageLoadFailed] = useState(false);
  const [asyncSrc, setAsyncSrc] = useState<{ forSrc: string; url: string } | null>(null);
  const [loadedForSrc, setLoadedForSrc] = useState<string | null>(null);
  const [instantForSrc, setInstantForSrc] = useState<string | null>(null);
  const loadedForSrcRef = useRef<string | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const modalStateRef = useRef<{
    sessionId: number;
    pendingFull: { forSrc: string; result: SpuThumbnailResult } | null;
    cardFallbackUrl: string | null;
    proxyFallbackTried: boolean;
    rawFallbackTried: boolean;
    controller: AbortController | null;
    releases: Array<() => void>;
  }>({
    sessionId: 0,
    pendingFull: null,
    cardFallbackUrl: null,
    proxyFallbackTried: false,
    rawFallbackTried: false,
    controller: null,
    releases: [],
  });

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    offsetX: number;
    offsetY: number;
    moved: boolean;
    targetIsBackground: boolean;
  } | undefined>(undefined);

  const cleanSrc = image ? String(image.src || '').trim() : '';
  const needsProxy = Boolean(cleanSrc) && needsProxyThumbnail(cleanSrc, 'full');
  const directCandidate = cleanSrc && !needsProxy
    ? (resolveDirectThumbnailUrl(cleanSrc, 'full') ?? cleanSrc)
    : undefined;

  const trackObjectUrl = useCallback((size: SpuThumbnailSize, targetSrc: string, blob: Blob): string | null => {
    const lease = acquireSpuThumbnailObjectUrl(targetSrc, size, blob);
    if (!lease) return null;
    modalStateRef.current.releases.push(lease.release);
    return lease.objectUrl;
  }, []);

  const cleanupModalSession = useCallback(() => {
    const state = modalStateRef.current;
    state.sessionId += 1;
    state.pendingFull = null;
    state.cardFallbackUrl = null;
    state.proxyFallbackTried = false;
    state.rawFallbackTried = false;
    state.controller?.abort();
    state.controller = null;
    for (const release of state.releases) {
      release();
    }
    state.releases = [];
  }, []);

  const applyFullThumbnailResult = useCallback((
    targetSrc: string,
    result: SpuThumbnailResult,
    sessionId: number,
  ): boolean => {
    const state = modalStateRef.current;
    if (state.sessionId !== sessionId) return false;
    const fullUrl = trackObjectUrl('full', targetSrc, result.blob);
    if (!fullUrl) return false;
    if (result.source === 'proxy') {
      state.pendingFull = { forSrc: targetSrc, result };
    }
    setAsyncSrc({ forSrc: targetSrc, url: fullUrl });
    return true;
  }, [trackObjectUrl]);

  useEffect(() => {
    if (!image) return undefined;
    setView({ scale: 1, x: 0, y: 0 });
    setImageLoadFailed(false);
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [image, onClose]);

  useLayoutEffect(() => {
    loadedForSrcRef.current = null;
    setLoadedForSrc(null);
    setInstantForSrc(null);
  }, [cleanSrc]);

  useEffect(() => {
    cleanupModalSession();
    const sessionId = modalStateRef.current.sessionId;

    if (!cleanSrc) {
      setAsyncSrc(null);
      return cleanupModalSession;
    }

    if (!needsProxy) {
      setAsyncSrc(null);
      return cleanupModalSession;
    }

    const fullBlob = peekSpuThumbnailBlob(cleanSrc, 'full');
    if (fullBlob) {
      const fullUrl = trackObjectUrl('full', cleanSrc, fullBlob);
      if (fullUrl) {
        setAsyncSrc({ forSrc: cleanSrc, url: fullUrl });
        return cleanupModalSession;
      }
    }

    const cardBlob = peekSpuThumbnailBlob(cleanSrc, 'card');
    if (cardBlob) {
      const cardUrl = trackObjectUrl('card', cleanSrc, cardBlob);
      if (cardUrl) {
        modalStateRef.current.cardFallbackUrl = cardUrl;
        setAsyncSrc({ forSrc: cleanSrc, url: cardUrl });
      } else {
        setAsyncSrc(null);
      }
    } else {
      setAsyncSrc(null);
    }

    const controller = new AbortController();
    modalStateRef.current.controller = controller;

    void loadSpuThumbnail(cleanSrc, 'full', controller.signal).then((result) => {
      if (controller.signal.aborted || modalStateRef.current.sessionId !== sessionId) return;
      if (result && applyFullThumbnailResult(cleanSrc, result, sessionId)) {
        return;
      }
      if (!modalStateRef.current.cardFallbackUrl) {
        modalStateRef.current.rawFallbackTried = true;
        setAsyncSrc({ forSrc: cleanSrc, url: cleanSrc });
      }
    });

    return cleanupModalSession;
  }, [applyFullThumbnailResult, cleanSrc, cleanupModalSession, needsProxy, trackObjectUrl]);

  const activeSrc = asyncSrc?.forSrc === cleanSrc ? asyncSrc.url : directCandidate;

  useLayoutEffect(() => {
    if (!activeSrc || !cleanSrc) return undefined;
    const node = imgRef.current;
    if (!node || !node.complete || node.naturalWidth <= 0) return undefined;
    loadedForSrcRef.current = cleanSrc;
    setLoadedForSrc(cleanSrc);
    setInstantForSrc(cleanSrc);
    return undefined;
  }, [activeSrc, cleanSrc]);

  const handleImageLoad = useCallback(() => {
    if (cleanSrc) {
      const wasLoadedForCurrentSrc = loadedForSrcRef.current === cleanSrc;
      loadedForSrcRef.current = cleanSrc;
      setLoadedForSrc(cleanSrc);
      if (wasLoadedForCurrentSrc) {
        setInstantForSrc(cleanSrc);
      }
    }
    const pending = modalStateRef.current.pendingFull;
    if (pending && pending.forSrc === cleanSrc) {
      modalStateRef.current.pendingFull = null;
      void rememberSpuThumbnail(cleanSrc, 'full', pending.result).catch(() => undefined);
    }
  }, [cleanSrc]);

  const handleImageError = useCallback(() => {
    if (!cleanSrc) {
      setImageLoadFailed(true);
      return;
    }

    const state = modalStateRef.current;
    const sessionId = state.sessionId;

    if (!needsProxy && canUseServerThumbnail(cleanSrc) && !state.proxyFallbackTried) {
      state.proxyFallbackTried = true;
      const controller = new AbortController();
      state.controller?.abort();
      state.controller = controller;
      void loadSpuThumbnail(cleanSrc, 'full', controller.signal).then((result) => {
        if (controller.signal.aborted || modalStateRef.current.sessionId !== sessionId) return;
        if (result && applyFullThumbnailResult(cleanSrc, result, sessionId)) {
          return;
        }
        if (activeSrc !== cleanSrc && !modalStateRef.current.rawFallbackTried) {
          modalStateRef.current.rawFallbackTried = true;
          setAsyncSrc({ forSrc: cleanSrc, url: cleanSrc });
        } else {
          setImageLoadFailed(true);
        }
      });
      return;
    }

    if (state.cardFallbackUrl && activeSrc !== state.cardFallbackUrl) {
      const cardUrl = state.cardFallbackUrl;
      state.cardFallbackUrl = null;
      setAsyncSrc({ forSrc: cleanSrc, url: cardUrl });
      return;
    }

    if (activeSrc && activeSrc !== cleanSrc && !state.rawFallbackTried) {
      state.rawFallbackTried = true;
      setAsyncSrc({ forSrc: cleanSrc, url: cleanSrc });
      return;
    }

    setImageLoadFailed(true);
  }, [activeSrc, applyFullThumbnailResult, cleanSrc, needsProxy]);

  const zoom = useCallback((delta: number) => {
    setView(current => ({ ...current, scale: Math.min(5, Math.max(0.5, Number((current.scale + delta).toFixed(2)))) }));
  }, []);

  const onWheel = useCallback((event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    zoom(event.deltaY > 0 ? -0.15 : 0.15);
  }, [zoom]);

  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return; // 仅响应鼠标左键拖拽或触控，放行右键菜单
    event.preventDefault();
    const targetIsBackground = event.target === event.currentTarget;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: view.x,
      offsetY: view.y,
      moved: false,
      targetIsBackground,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, [view.x, view.y]);

  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 5) {
      drag.moved = true;
    }
    setView(current => ({ ...current, x: drag.offsetX + dx, y: drag.offsetY + dy }));
  }, []);

  const endDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag && drag.pointerId === event.pointerId) {
      if (!drag.moved && drag.targetIsBackground) {
        onClose();
      }
      dragRef.current = undefined;
    }
  }, [onClose]);

  const isModalLoaded = Boolean(cleanSrc && loadedForSrc === cleanSrc);
  const isModalInstant = Boolean(cleanSrc && instantForSrc === cleanSrc);

  if (!image || typeof document === 'undefined') return null;
  return createPortal(
    <div className="raw-image-modal" role="dialog" aria-modal="true" aria-label={tf('{title} 全屏预览', '{title} Fullscreen Preview', { title: image.title })}>
      <div className="raw-image-modal-toolbar" onClick={(e) => e.stopPropagation()}>
        <span>{image.title}</span>
        <div>
          <button onClick={() => zoom(-0.2)} aria-label={t('缩小', 'Zoom Out')}><ZoomOut size={17} /></button>
          <button onClick={() => zoom(0.2)} aria-label={t('放大', 'Zoom In')}><ZoomIn size={17} /></button>
          <button onClick={() => setView({ scale: 1, x: 0, y: 0 })} aria-label={t('重置视图', 'Reset View')}><RotateCcw size={16} /></button>
          <button onClick={onClose} aria-label={t('关闭预览', 'Close Preview')}><X size={18} /></button>
        </div>
      </div>
      <div
        className="raw-image-modal-stage"
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDragStart={event => event.preventDefault()}
      >
        {imageLoadFailed ? (
          <div className="raw-image-modal-error" role="status">
            <strong>{t('图片加载失败', 'Image Failed to Load')}</strong>
            <span>{t('图片地址可能已过期或暂时不可访问。', 'The image URL may have expired or be unreachable.')}</span>
          </div>
        ) : activeSrc ? (
          <Image
            ref={imgRef}
            src={activeSrc}
            alt={image.title}
            className="spu-lazy-img bg-none"
            data-loaded={isModalLoaded ? 'true' : 'false'}
            data-instant={isModalInstant ? 'true' : undefined}
            draggable={false}
            loading="eager"
            decoding={isModalInstant ? 'auto' : 'async'}
            onLoad={handleImageLoad}
            onError={handleImageError}
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
          />
        ) : null}
      </div>
      <span className="raw-image-modal-hint">
        {t(
          '点击空白处关闭 · 滚轮缩放 · 拖拽移动 · Esc 关闭',
          'Click backdrop to close · Scroll to zoom · Drag to pan · Esc to close',
        )}
      </span>
    </div>,
    document.body,
  );
}
