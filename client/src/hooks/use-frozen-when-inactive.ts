import { useRef } from 'react';

/**
 * 离屏冻结 Hook：
 * 当页面处于激活态（isActive === true）时持续同步最新引用；
 * 当页面退入离屏保活态（isActive === false）时冻结返回上次激活态的值引用，
 * 阻止上层 Context 更新穿透至后台保活路由导致无意义的过滤与图表重绘。
 */
export function useFrozenWhenInactive<T>(value: T, isActive: boolean): T {
  const frozenRef = useRef<T>(value);
  if (isActive) {
    frozenRef.current = value;
  }
  return isActive ? value : frozenRef.current;
}
