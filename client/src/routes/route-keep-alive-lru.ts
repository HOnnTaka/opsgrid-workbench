/** 默认在保活容器中同时挂载的最近访问路由上限。 */
export const MAX_KEEP_ALIVE_ROUTES = 3;

/**
 * 基于最近最少使用（LRU）策略维护已挂载路由顺序列表。
 *
 * - 将当前激活路由移动至队尾（最近访问）；
 * - 当总数超过 `maxSize` 时，从队头（最久未访问）依次淘汰非当前、非固定（pinned）的路由；
 * - 若列表未发生变化（元素顺序与长度均一致），尽量返回原引用以便 React 跳过重渲染。
 */
export function updateKeepAliveRouteOrder<K extends string>(
  order: readonly K[],
  active: K,
  maxSize = MAX_KEEP_ALIVE_ROUTES,
  pinned?: ReadonlySet<K>,
): K[] {
  const safeMax = Math.max(1, Math.trunc(maxSize));
  if (order.length <= safeMax && order[order.length - 1] === active) {
    return order as K[];
  }

  const next = order.filter((route) => route !== active);
  next.push(active);

  if (next.length > safeMax) {
    let index = 0;
    while (next.length > safeMax && index < next.length) {
      const candidate = next[index];
      if (candidate !== active && !pinned?.has(candidate)) {
        next.splice(index, 1);
      } else {
        index += 1;
      }
    }
  }

  if (
    next.length === order.length &&
    next.every((route, idx) => route === order[idx])
  ) {
    return order as K[];
  }
  return next;
}
