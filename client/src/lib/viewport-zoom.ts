/**
 * Utilities for translating between physical viewport pixel measurements
 * (`clientX`/`clientY`, `window.innerWidth`/`innerHeight`, `getBoundingClientRect()`)
 * and zoomed CSS layout coordinates when desktop `html { zoom: 0.9 }` is active.
 */
export function parseCssZoomValue(rawZoom: string | null | undefined): number {
  if (!rawZoom) return 1;
  const trimmed = rawZoom.trim();
  if (!trimmed || trimmed === 'normal' || trimmed === 'reset') return 1;
  if (trimmed.endsWith('%')) {
    const pct = Number.parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(pct) && pct > 0 ? pct / 100 : 1;
  }
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) && num > 0 ? num : 1;
}

export function getAppZoomFactor(): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return 1;
  }
  try {
    const computed = window.getComputedStyle(document.documentElement);
    const parsedHtml = parseCssZoomValue(computed.zoom);
    if (parsedHtml !== 1) return parsedHtml;
    const varZoom = computed.getPropertyValue('--app-zoom');
    return parseCssZoomValue(varZoom);
  } catch {
    // Fallback to 1 in minimal DOM/test runtimes without full getComputedStyle support.
    return 1;
  }
}

export function toZoomedCssPx(
  viewportPx: number,
  zoom = getAppZoomFactor(),
): number {
  if (!Number.isFinite(viewportPx)) return 0;
  if (!Number.isFinite(zoom) || zoom <= 0) return viewportPx;
  return viewportPx / zoom;
}

export function getZoomedViewportSize(zoom = getAppZoomFactor()): {
  width: number;
  height: number;
} {
  if (typeof window === 'undefined') {
    return { width: 1440, height: 900 };
  }
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return {
    width: window.innerWidth / safeZoom,
    height: window.innerHeight / safeZoom,
  };
}

export interface ZoomedClientRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export function getZoomedBoundingClientRect(
  element: Element,
  zoom = getAppZoomFactor(),
): ZoomedClientRect {
  const rect = element.getBoundingClientRect();
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return {
    left: rect.left / safeZoom,
    top: rect.top / safeZoom,
    right: rect.right / safeZoom,
    bottom: rect.bottom / safeZoom,
    width: rect.width / safeZoom,
    height: rect.height / safeZoom,
  };
}

export function scalePointerDelta(
  deltaPx: number,
  zoom = getAppZoomFactor(),
): number {
  return toZoomedCssPx(deltaPx, zoom);
}
