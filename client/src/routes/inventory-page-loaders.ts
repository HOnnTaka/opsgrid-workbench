import {
  type ComponentType,
  lazy,
  memo,
} from 'react';
import { INVENTORY_ROUTES } from './inventory-routes';

/**
 * 带指数退避重试的动态导入封装，避免弱网或容器开发环境热重载时动态分块加载失败
 */
function retryImport<T>(
  fn: () => Promise<T>,
  retries = 2,
  delay = 600,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const attempt = (remaining: number, currentDelay: number) => {
      fn()
        .then(resolve)
        .catch((error: unknown) => {
          if (remaining <= 0) {
            reject(error);
            return;
          }
          setTimeout(() => {
            attempt(remaining - 1, currentDelay * 1.5);
          }, currentDelay);
        });
    };
    attempt(retries, delay);
  });
}

// 核心业务页面（升正与标准化命名）
export const loadSpuOperationsPage = () =>
  retryImport(() => import('../pages/DailyInventory/SpuOperationsPage'));
export const loadHomePage = () =>
  retryImport(() => import('../pages/DailyInventory/HomePageB'));
export const loadSpuHierarchyPage = () =>
  retryImport(() => import('../pages/DailyInventory/SpuHierarchyPageNew'));
export const loadRankingsPage = () =>
  retryImport(() => import('../pages/DailyInventory/RankingsPage'));
export const loadFourCountryReplenishmentPage = () =>
  retryImport(() => import('../pages/DailyInventory/FourCountryReplenishmentPage'));
export const loadDeliveryTrackingPage = () =>
  retryImport(() => import('../pages/DailyInventory/DeliveryTrackingPage'));
export const loadReplenishmentWorkflowPage = () =>
  retryImport(() => import('../pages/DailyInventory/ReplenishmentWorkflowPage'));
export const loadRawDataPage = () =>
  retryImport(() => import('../pages/DailyInventory/RawDataPage'));
export const loadHistoryBaseSalesPage = () =>
  retryImport(() => import('../pages/DailyInventory/HistoryBaseSalesPage'));

// 配置页面
export const loadTargetMonthlyConfigPage = () =>
  retryImport(() => import('../pages/DailyInventory/TargetMonthlyConfigPage'));
export const loadStyleColorPositionConfigPage = () =>
  retryImport(() => import('../pages/DailyInventory/StyleColorPositionConfigPage'));
export const loadReorderAllocationConfigPage = () =>
  retryImport(() => import('../pages/DailyInventory/ReorderAllocationConfigPage'));
export const loadInventoryAdminPage = () =>
  retryImport(() => import('../pages/DailyInventory/InventoryAdminPage'));

// 懒加载组件包装
export const SpuOperationsPage = memo(lazy(loadSpuOperationsPage));
export const HomePage = memo(lazy(loadHomePage));
export const SpuHierarchyPage = memo(lazy(loadSpuHierarchyPage));
export const RankingsPage = memo(lazy(loadRankingsPage));
export const FourCountryReplenishmentPage = memo(lazy(loadFourCountryReplenishmentPage));
export const DeliveryTrackingPage = memo(lazy(loadDeliveryTrackingPage));
export const ReplenishmentWorkflowPage = memo(lazy(loadReplenishmentWorkflowPage));
export const RawDataPage = memo(lazy(loadRawDataPage));
export const HistoryBaseSalesPage = memo(lazy(loadHistoryBaseSalesPage));
export const TargetMonthlyConfigPage = memo(lazy(loadTargetMonthlyConfigPage));
export const StyleColorPositionConfigPage = memo(lazy(loadStyleColorPositionConfigPage));
export const ReorderAllocationConfigPage = memo(lazy(loadReorderAllocationConfigPage));
export const InventoryAdminPage = memo(lazy(loadInventoryAdminPage));

export const ROUTE_LOADERS: Record<string, () => Promise<unknown>> = {
  [INVENTORY_ROUTES.operations]: loadSpuOperationsPage,
  [INVENTORY_ROUTES.home]: loadHomePage,
  [INVENTORY_ROUTES.homeAlias]: loadHomePage,
  [INVENTORY_ROUTES.spuAnalysis]: loadSpuHierarchyPage,
  [INVENTORY_ROUTES.rankings]: loadRankingsPage,
  '/workbench/replenishment': loadFourCountryReplenishmentPage,
  [INVENTORY_ROUTES.fourCountryReplenishment]: loadFourCountryReplenishmentPage,
  [INVENTORY_ROUTES.deliveryTracking]: loadDeliveryTrackingPage,
  [INVENTORY_ROUTES.replenishmentWorkflow]: loadReplenishmentWorkflowPage,
  [INVENTORY_ROUTES.rawData]: loadRawDataPage,
  [INVENTORY_ROUTES.historySnapshots]: loadHistoryBaseSalesPage,
  [INVENTORY_ROUTES.targetMonthlyConfig]: loadTargetMonthlyConfigPage,
  [INVENTORY_ROUTES.styleColorPositionConfig]: loadStyleColorPositionConfigPage,
  [INVENTORY_ROUTES.reorderAllocationConfig]: loadReorderAllocationConfigPage,
  '/config/turnover-days': loadInventoryAdminPage,
  // 计算配置已并入系统管理页，历史路径预加载直接预热系统管理组件包
  [INVENTORY_ROUTES.calculationConfig]: loadInventoryAdminPage,
  [INVENTORY_ROUTES.admin]: loadInventoryAdminPage,
};

const preloadedRoutes = new Set<string>();

/**
 * 路由级别轻量按需预加载：仅当用户悬停（Hover/Focus）侧边栏时触发
 */
export function preloadRoute(path: string) {
  if (!path) return;
  const normalized = path.replace(/\/$/, '') || '/';
  if (preloadedRoutes.has(normalized)) return;
  const loader =
    ROUTE_LOADERS[normalized] ||
    (normalized === '/' ? ROUTE_LOADERS[INVENTORY_ROUTES.operations] : undefined);
  if (loader) {
    preloadedRoutes.add(normalized);
    loader().catch(() => {
      preloadedRoutes.delete(normalized);
    });
  }
}

// 核心优化：首屏启动时立即并行预加载当前路由页面 Chunk，与快照加载完全并发
if (typeof window !== 'undefined' && window.location) {
  try {
    const initialPath = window.location.pathname.replace(/\/$/, '') || '/';
    preloadRoute(initialPath);
  } catch (err) {
    /* 初始路由预加载失败不影响页面正常挂载 */
    void err;
  }
}
