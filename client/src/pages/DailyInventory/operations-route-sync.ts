import { createSearchParams, type URLSearchParamsInit } from 'react-router-dom';
import { INVENTORY_ROUTES } from '../../routes/inventory-routes';

/**
 * 构造绑定库销看板绝对路径（/）的 URL 查询参数同步函数，
 * 消除相对路径导航（navigate("?" + ...)）在并发切页过渡时被前序维护页基准解析而漂移的隐患。
 * 执行时读取保活状态，阻止切页前创建的回调在后台抢回首页。
 */
export function createOperationsQuerySync(
  navigate: (to: string, options?: { replace?: boolean }) => void,
  searchParams: URLSearchParams,
  isActive: () => boolean = () => true,
) {
  return (
    nextInit:
      | URLSearchParamsInit
      | ((prev: URLSearchParams) => URLSearchParams),
    options?: { replace?: boolean },
  ) => {
    if (!isActive()) return;
    const current = new URLSearchParams(searchParams);
    const next =
      typeof nextInit === 'function'
        ? nextInit(current)
        : createSearchParams(nextInit);
    if (next.toString() === current.toString()) return;
    const query = next.toString() ? `?${next.toString()}` : '';
    navigate(`${INVENTORY_ROUTES.operations}${query}`, {
      replace: options?.replace ?? true,
    });
  };
}
