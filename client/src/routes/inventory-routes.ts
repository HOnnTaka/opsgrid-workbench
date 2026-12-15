export const INVENTORY_ROUTES = {
  // 核心业务页面
  operations: '/',
  home: '/home',
  homeAlias: '/overview',
  spuAnalysis: '/analysis/spu',
  rankings: '/analysis/rankings',
  fourCountryReplenishment: '/workbench/four-country-replenishment',
  deliveryTracking: '/workbench/delivery-tracking',
  replenishmentWorkflow: '/planning/replenishment-workflow',
  rawData: '/data/raw',
  historySnapshots: '/data/history',

  // 配置维护页面
  targetMonthlyConfig: '/config/targets',
  styleColorPositionConfig: '/config/style-color-position',
  reorderAllocationConfig: '/config/reorder-allocation',
  calculationConfig: '/config/calculation',
  admin: '/admin',
} as const;

export type InventoryRouteKey = keyof typeof INVENTORY_ROUTES;
export type InventoryRoutePath = (typeof INVENTORY_ROUTES)[InventoryRouteKey];
