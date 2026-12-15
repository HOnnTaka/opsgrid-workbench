/**
 * 计算将选中项水平居中到滚动容器正中所需的 scrollLeft。
 * 优先基于 getBoundingClientRect() 计算相对容器可视左边缘的偏移，
 * 避免容器缺少 position: relative 时 offsetLeft 相对祖父元素产生偏差；
 * 在无真实布局几何（如 JSDOM 零宽高 Mock）时回退到 offsetLeft/offsetWidth。
 */
export function computeCenteredHorizontalScrollLeft(
  container: HTMLElement,
  item: HTMLElement,
): number | null {
  const containerRect =
    typeof container.getBoundingClientRect === 'function'
      ? container.getBoundingClientRect()
      : null;
  const itemRect =
    typeof item.getBoundingClientRect === 'function'
      ? item.getBoundingClientRect()
      : null;

  const useRectGeometry =
    Boolean(containerRect && itemRect) &&
    ((containerRect?.width ?? 0) > 0 || (itemRect?.width ?? 0) > 0);

  const containerWidth =
    container.clientWidth > 0
      ? container.clientWidth
      : (containerRect?.width ?? 0);
  const itemWidth = useRectGeometry
    ? itemRect!.width || item.offsetWidth || 0
    : item.offsetWidth || 0;

  if (containerWidth <= 0 && container.scrollWidth <= 0) {
    return null;
  }

  const maxScrollLeft = Math.max(0, container.scrollWidth - containerWidth);
  if (maxScrollLeft <= 0) {
    return 0;
  }

  const rawTargetLeft = useRectGeometry
    ? container.scrollLeft +
      (itemRect!.left - containerRect!.left) -
      (containerWidth - itemWidth) / 2
    : item.offsetLeft - (containerWidth - itemWidth) / 2;

  return Math.max(0, Math.min(maxScrollLeft, rawTargetLeft));
}

/**
 * 将横向滚动容器中的目标元素居中滚入视野。
 * 统一使用容器自身的 scrollTo，避免 scrollIntoView() 触发外层容器误滚动
 * 或与其它平滑滚动并发时被中断导致滚动距离不够。
 */
export function centerHorizontalItem(
  container: HTMLElement | null | undefined,
  item: HTMLElement | null | undefined,
  behavior: ScrollBehavior = 'smooth',
): boolean {
  if (!container || !item) return false;
  const targetLeft = computeCenteredHorizontalScrollLeft(container, item);
  if (targetLeft === null) return false;

  if (Math.abs(targetLeft - container.scrollLeft) < 1) {
    return true;
  }

  if (typeof container.scrollTo === 'function') {
    container.scrollTo({ left: targetLeft, behavior });
  } else {
    container.scrollLeft = targetLeft;
  }
  return true;
}

/**
 * 在下一帧将横向容器内匹配选择器的选中项滚动到容器中间。
 * 返回取消函数，可直接作为 useEffect 清理回调。
 */
export function scheduleCenterSelectedInContainer(
  container: HTMLElement | null | undefined,
  selectedSelector: string,
  behavior: ScrollBehavior = 'smooth',
): (() => void) | undefined {
  if (!container || typeof window === 'undefined') return undefined;
  let rafId = 0;
  const run = () => {
    const selected = container.querySelector<HTMLElement>(selectedSelector);
    if (selected) {
      centerHorizontalItem(container, selected, behavior);
    }
  };
  if (typeof window.requestAnimationFrame === 'function') {
    rafId = window.requestAnimationFrame(run);
    return () => window.cancelAnimationFrame(rafId);
  }
  run();
  return undefined;
}
