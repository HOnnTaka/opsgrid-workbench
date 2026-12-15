import { useCallback, useEffect, useMemo, useRef } from 'react';
import type ReactECharts from 'echarts-for-react';

export const DASHBOARD_RESIZE_EVENT = 'dashboard:resize-charts';

export interface UseEChartsAutoResizeResult {
  (node: HTMLDivElement | null): void;
  setContainerRef: (node: HTMLDivElement | null) => void;
  forceResize: (directInstance?: any) => void;
}

/**
 * 图表自适应尺寸 Hook：
 * 1. ResizeObserver 生命周期直接与回调 Ref 同步，解决条件挂载/重建节点后的漏监听缺陷；
 * 2. 返回稳定引用的回调函数与方法对象，消除父组件重渲染导致的 Ref 卸载/重绑抖动；
 * 3. 从隐藏/离屏保活态（0×0）恢复可见时同步在下一动画帧立刻校准，切页回显零延迟、零残影；
 * 4. 容器连续调整尺寸期间用 rAF + 80ms 防抖合帧重绘，阻断 Canvas 并发绘制风暴。
 */
export function useEChartsAutoResize(
  chartRef: React.RefObject<ReactECharts | null>,
): UseEChartsAutoResizeResult {
  const containerNodeRef = useRef<HTMLDivElement | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const pendingSizeRef = useRef<{ width: number; height: number } | null>(null);
  const lastSizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });

  const clearRetry = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const clearSettle = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const resizeChart = useCallback(
    (size?: { width: number; height: number }, directInstance?: any) => {
      const node = containerNodeRef.current;
      const targetWidth = Math.floor(
        size?.width ?? node?.clientWidth ?? node?.getBoundingClientRect?.().width ?? 0,
      );
      const targetHeight = Math.floor(
        size?.height ?? node?.clientHeight ?? node?.getBoundingClientRect?.().height ?? 0,
      );

      if (targetWidth <= 0 || targetHeight <= 0) return false;

      try {
        const instance = directInstance || chartRef.current?.getEchartsInstance?.();
        if (!instance || instance.isDisposed?.()) {
          pendingSizeRef.current = { width: targetWidth, height: targetHeight };
          return false;
        }

        instance.resize({
          width: targetWidth,
          height: targetHeight,
          silent: true,
        });
        clearRetry();
        pendingSizeRef.current = null;
        return true;
      } catch {
        return false;
      }
    },
    [chartRef, clearRetry],
  );

  const scheduleRetry = useCallback(
    (attempt = 0, directInstance?: any) => {
      clearRetry();
      const delays = [50, 120, 240, 500, 1000];
      if (attempt >= delays.length) return;

      retryTimerRef.current = window.setTimeout(() => {
        const success = resizeChart(pendingSizeRef.current || undefined, directInstance);
        if (!success) {
          scheduleRetry(attempt + 1, directInstance);
        }
      }, delays[attempt]);
    },
    [clearRetry, resizeChart],
  );

  const handleGlobalResize = useCallback(
    (directInstance?: any) => {
      const node = containerNodeRef.current;
      if (!node) return;
      const width = Math.floor(node.clientWidth || node.getBoundingClientRect?.().width || 0);
      const height = Math.floor(node.clientHeight || node.getBoundingClientRect?.().height || 0);
      if (width > 0 && height > 0) {
        lastSizeRef.current = { width, height };
        const success = resizeChart({ width, height }, directInstance);
        if (!success) {
          scheduleRetry(0, directInstance);
        }
      } else {
        scheduleRetry(0, directInstance);
      }
    },
    [resizeChart, scheduleRetry],
  );

  const scheduleObservedResize = useCallback(
    (width: number, height: number, immediateFromZero: boolean) => {
      lastSizeRef.current = { width, height };
      if (immediateFromZero) {
        if (rafIdRef.current !== null) window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = window.requestAnimationFrame(() => {
          rafIdRef.current = null;
          const success = resizeChart({ width, height });
          if (!success) {
            scheduleRetry(0);
          }
        });
      }

      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        const success = resizeChart({ width, height });
        if (!success) {
          scheduleRetry(0);
        }
      }, 80);
    },
    [resizeChart, scheduleRetry],
  );

  // 1. 全局事件监听：监听原生 window resize、移动端屏幕旋转 orientationchange 与业务广播
  useEffect(() => {
    const onResize = () => handleGlobalResize();
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onResize, { passive: true });
    window.addEventListener(DASHBOARD_RESIZE_EVENT, onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      window.removeEventListener(DASHBOARD_RESIZE_EVENT, onResize);
      observerRef.current?.disconnect();
      observerRef.current = null;
      clearSettle();
      clearRetry();
    };
  }, [handleGlobalResize, clearSettle, clearRetry]);

  // 2. 原生 ResizeObserver 精准侦测（生命周期直接绑定在 Callback Ref 中）
  const setContainerRefCallback = useCallback(
    (node: HTMLDivElement | null) => {
      if (containerNodeRef.current === node) return;

      if (observerRef.current) {
        observerRef.current.disconnect();
        observerRef.current = null;
      }
      clearSettle();
      clearRetry();
      lastSizeRef.current = { width: 0, height: 0 };
      containerNodeRef.current = node;

      if (!node) return;

      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const width = Math.floor(entry.contentRect.width);
            const height = Math.floor(entry.contentRect.height);
            if (width <= 0 || height <= 0) {
              lastSizeRef.current = { width: 0, height: 0 };
              clearSettle();
              continue;
            }
            const prev = lastSizeRef.current;
            const fromZero = prev.width <= 0 || prev.height <= 0;
            if (fromZero || Math.abs(width - prev.width) >= 2 || Math.abs(height - prev.height) >= 2) {
              scheduleObservedResize(width, height, fromZero);
            }
          }
        });
        observer.observe(node);
        observerRef.current = observer;
      }

      const width = Math.floor(node.clientWidth || node.getBoundingClientRect?.().width || 0);
      const height = Math.floor(node.clientHeight || node.getBoundingClientRect?.().height || 0);
      if (width > 0 && height > 0) {
        lastSizeRef.current = { width, height };
        const success = resizeChart({ width, height });
        if (!success) {
          scheduleRetry(0);
        }
      } else {
        scheduleRetry(0);
      }
    },
    [clearRetry, clearSettle, resizeChart, scheduleObservedResize, scheduleRetry],
  );

  const forceResize = useCallback(
    (directInstance?: any) => {
      handleGlobalResize(directInstance);
    },
    [handleGlobalResize],
  );

  return useMemo(() => {
    const fn = ((node: HTMLDivElement | null) => setContainerRefCallback(node)) as UseEChartsAutoResizeResult;
    fn.setContainerRef = setContainerRefCallback;
    fn.forceResize = forceResize;
    return fn;
  }, [setContainerRefCallback, forceResize]);
}
