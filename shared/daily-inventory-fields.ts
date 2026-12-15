import { FOUR_COUNTRY_REPLENISHMENT_WIDE_FIELDS } from './four-country-replenishment-wide-fields';

export type InventoryScope =
  | 'summary'
  | 'thai'
  | 'philippines'
  | 'indonesia'
  | 'malaysia'
  | 'vietnam';

export interface InventoryFieldDefinition {
  key: string;
  label: string;
  group: string;
  type: string;
  legacyHidden?: boolean;
}

export type InventoryDecisionDisplayKind =
  | 'currency'
  | 'number'
  | 'percentage'
  | 'percentage_change'
  | 'status'
  | 'order'
  | 'text';

export type InventoryDecisionField = {
  key: string;
  label: string;
  type: InventoryDecisionDisplayKind;
};

export type InventoryScopeFields = {
  label: string;
  available: string;
  availableRatio: string;
  overseasTransit: string;
  productionTransit: string;
  totalInventory: string;
  totalRatio: string;
  sales90d: string;
  sales30d: string;
  sales7d: string;
  salesYesterday?: string;
  dailySales: string;
  price30d?: string;
  productPosition?: string;
  spuPosition?: string;
  skuPosition?: string;
  trend: string;
  reorderQuantity: string;
  inventoryStatus: string;
  stockoutDate: string;
  transitStockoutDate: string;
  safetyStock: string;
  safetyReorder: string;
  safetyReplenish?: string;
  reorderedRatio: string;
  nearThreeTarget: string;
  targetDifference: string;
};

type FieldDefinition = readonly [key: string, label: string, type?: string];

/**
 * 旧 V2 推导字段（已被四国补货 v9 替换）：默认在底表/原始数据/常规导出中隐藏，
 * 保留字段定义与后端兼容写入以防破坏历史快照、多维表宽表及 MCP 契约。
 * 注意：productionInTransit 与各国 *ProductionInTransit 已接入 v9 分货，严禁隐藏。
 */
export const LEGACY_HIDDEN_INVENTORY_FIELD_KEYS: ReadonlySet<string> = new Set([
  // 汇总（12个）
  'appOrderJudgment',
  'dailySalesSafetyStock',
  'siteStockOutDay',
  'siteInTransitStockPossibleOutDay',
  'safetyStock',
  'inventoryStatus',
  'safetyStockReorderQty',
  'totalOrderStock',
  'totalOrderStockSaleRatio',
  'siteSummaryOrder',
  'orderStockSaleRatioEstDaily',
  'orderStockSaleRatio30d',
  // 泰国（10个）
  'thailandDailySaleSafetyStock',
  'thaiReorderType',
  'thaiSiteStockOutDate',
  'thaiSiteInTransitStockOutDate',
  'thaiSafetyStock',
  'thaiInventoryStatus',
  'thaiSafetyStockReorder',
  'thaiSafetyStockReplenish',
  'thailand4monthStockSalesReorderQty',
  'thailandReorderedStockSalesRatio',
  // 菲律宾（10个）
  'philippinesDailySalesSafetyStock',
  'philippinesReorderType',
  'philippinesStockOutDay',
  'phSiteInTransitStockRiskDay',
  'phSafetyStock',
  'phInventoryStatus',
  'phSafetyStockReorder',
  'phSafetyStockReplenish',
  'ph4mStockReorderQty',
  'phReorderStockRatio',
  // 印度尼西亚（10个）
  'idDailySalesSafetyStock',
  'idReorderType',
  'idnSiteStockOutDay',
  'idnSiteInTransitStockOutDay',
  'idSafetyStock',
  'idInventoryStatus',
  'idSafetyStockReorder',
  'idSafetyStockReplenish',
  'id4mSrReorder',
  'idReorderSr',
  // 马来西亚（10个）
  'malaysiaDailySalesSafetyStock',
  'malaysiaReorderType',
  'malaysiaSiteStockOutDay',
  'malaysiaSiteInTransitStockPossibleOutOfStockDay',
  'malaysiaSafetyStock',
  'malaysiaInventoryStatus',
  'malaysiaSafetyStockReplenish',
  'malaysiaSafetyStockReplenish137',
  'malaysia4monthStockDemandReorder',
  'malaysiaReorderStockRatio',
  // 越南（10个）
  'vietnamDailySalesSafetyStock',
  'vietnamReorderType',
  'vietnamSiteStockOutDay',
  'vietnamSiteInTransitStockPossibleOutOfStockDay',
  'vietnamSafetyStock',
  'vietnamInventoryStatus',
  'vietnamSafetyStockReplenish',
  'vietnamSafetyStockReplenish137',
  'vietnam4monthStockDemandReorder',
  'vietnamReorderStockRatio',
]);

export const isLegacyHiddenInventoryField = (key: string): boolean =>
  LEGACY_HIDDEN_INVENTORY_FIELD_KEYS.has(key);

const field = (
  group: string,
  [key, label, type = 'Number']: FieldDefinition,
): InventoryFieldDefinition =>
  LEGACY_HIDDEN_INVENTORY_FIELD_KEYS.has(key)
    ? { key, label, group, type, legacyHidden: true }
    : { key, label, group, type };

const base: FieldDefinition[] = [
  ['image', '图片', 'Attachment'],
  ['appSpu', 'SPU', 'Text'],
  ['skuCode', 'SKU', 'Text'],
  ['size', '尺码', 'Text'],
  ['color', '颜色', 'Text'],
  ['category', '品类', 'Text'],
  ['cost', '成本'],
  ['price30d', '近30天客单价'],
  ['appReorderTypePmcCategory', '工艺', 'Text'],
  ['firstOrderDate', '首次下单日期', 'Date'],
  ['enabledStatus', '启用状态', 'Text'],
  ['productStatus', '商品状态', 'Text'],
  ['appOrderJudgment', '下单判断', 'Text'],
  ['dailySalesSafetyStock', '日均销量（安全库存）'],
  ['salesYesterday', '昨日销量'],
  ['sales90d', '近90天销量'],
  ['sales30d', '近30天销量'],
  ['sales7d', '近7天销量'],
  ['appStyleSalesShare', '款号销量占比'],
  ['trend', '变化趋势', 'Text'],
  ['totalAvailableStock', '本地库存'],
  ['availableStockSaleRatioMonthly', '可用库销比(按月)'],
  ['siteStockOutDay', '站点库存断货日', 'Text'],
  ['allocatedInTransit', '已分配在途'],
  ['siteInTransitStockPossibleOutDay', '站点+在途库存可能断货日', 'Text'],
  ['productionInTransit', '生产在途'],
  ['totalInventory', '总库存'],
  ['totalInventorySalesRatio', '总库销比'],
  ['currentMonthStyleTarget', '7月款号目标'],
  ['targetCompletionStatus', '目标完成情况', 'Text'],
  ['targetJudgment', '目标判断', 'Text'],
  ['appNearThreeMonthTarget', '近三月目标'],
  ['targetInventoryDifference', '目标库存差值'],
  ['safetyStock', '安全库存'],
  ['inventoryStatus', '库存情况', 'Text'],
  ['safetyStockReorderQty', '安全库存返单数量'],
  ['totalOrderStock', '总需下单库存'],
  ['totalOrderStockSaleRatio', '总下单后库销比'],
  ['siteSummaryOrder', '站点汇总下单'],
  ['orderStockSaleRatioEstDaily', '下单后库销比(预估日均)'],
  ['orderStockSaleRatio30d', '下单后库销比(近30天)'],
];

const thailand: FieldDefinition[] = [
  ['overseasTotalStock', '海外总库存'],
  ['thailandDailySaleSafetyStock', '日均销量（安全库存）'],
  ['thailandSalesYesterday', '昨日销量'],
  ['thailand90dSale', '近90天销量'],
  ['thailand30dSale', '近30天销量'],
  ['thailand7dSale', '近7天销量'],
  ['thaiPrice30d', '近30天客单价'],
  ['thaiProductPosition', '产品定位', 'Text'],
  ['thaiSpuPosition', '款式定位', 'Text'],
  ['thaiReorderType', '返单类型', 'Text'],
  ['thaiTrendChange', '变化趋势', 'Text'],
  ['thaiAvailableStock', '可用库存'],
  ['thaiAvailableStockRatio', '可用库销比'],
  ['thaiSiteStockOutDate', '站点库存断货日', 'Text'],
  ['thaiOverseasInTransit', '海外在途'],
  ['thaiSiteInTransitStockOutDate', '站点+在途库存可能断货日', 'Text'],
  ['thaiProductionInTransit', '生产在途'],
  ['thaiTotalStock', '总库存'],
  ['thailandTotalStockSalesRatio', '总库销比'],
  ['thailandCurrentMonthStyleTarget', '7月款号目标'],
  ['thailandTargetCompletion', '目标完成情况', 'Text'],
  ['thailandTargetJudgment', '目标判断', 'Text'],
  ['thailandNearThreeMonthTarget', '近三月目标'],
  ['thailandStockTargetDiffReorder', '库存目标差（返单）'],
  ['thailandTargetDelivery', '目标（发货）'],
  ['thaiSafetyStock', '安全库存'],
  ['thaiInventoryStatus', '库存情况', 'Text'],
  ['thaiSafetyStockReorder', '安全库存补充数（返单）'],
  ['thaiSafetyStockReplenish', '安全库存补充数'],
  ['thailand4monthStockSalesReorderQty', '4个月库销需返单数量'],
  ['thailandReorderedStockSalesRatio', '返单后库销比'],
];

const philippines: FieldDefinition[] = [
  ['philippinesOverseasTotalStock', '海外总库存'],
  ['philippinesDailySalesSafetyStock', '日均销量（安全库存）'],
  ['philippinesSalesYesterday', '昨日销量'],
  ['philippines90dSales', '近90天销量'],
  ['philippines30dSales', '近30天销量'],
  ['philippines7dSales', '近7天销量'],
  ['philippinesPrice30d', '近30天客单价'],
  ['philippinesProductPosition', '产品定位', 'Text'],
  ['philippinesSpuPosition', '款式定位', 'Text'],
  ['philippinesReorderType', '返单类型', 'Text'],
  ['philippinesTrend', '变化趋势', 'Text'],
  ['philippinesAvailableStock', '可用库存'],
  ['philippinesStockSalesRatio', '可用库销比'],
  ['philippinesStockOutDay', '站点库存断货日', 'Text'],
  ['philippinesOverseasInTransit', '海外在途'],
  ['phSiteInTransitStockRiskDay', '站点+在途库存可能断货日', 'Text'],
  ['phProductionInTransit', '生产在途'],
  ['phTotalStock', '总库存'],
  ['phTotalStockSalesRatio', '总库销比'],
  ['phMonthlyStyleTarget', '7月款号目标'],
  ['phTargetCompletion', '目标完成情况', 'Text'],
  ['phTargetJudgment', '目标判断', 'Text'],
  ['philippinesNearThreeMonthTarget', '近三月目标'],
  ['phTargetStockDiffReorder', '目标库存差值（返单）'],
  ['phTargetDelivery', '目标（发货）'],
  ['phSafetyStock', '安全库存'],
  ['phInventoryStatus', '库存情况', 'Text'],
  ['phSafetyStockReorder', '安全库存补充数（返单）'],
  ['phSafetyStockReplenish', '安全库存补充数'],
  ['ph4mStockReorderQty', '4个月库销需返单数量'],
  ['phReorderStockRatio', '返单后库销比'],
];

const indonesia: FieldDefinition[] = [
  ['idOverseaTotalStock', '海外总库存'],
  ['idDailySalesSafetyStock', '日均销量（安全库存）'],
  ['idSalesYesterday', '昨日销量'],
  ['id90dSalesVolume', '近90天销量'],
  ['id30dSalesVolume', '近30天销量'],
  ['id7dSalesVolume', '近7天销量'],
  ['idPrice30d', '近30天客单价'],
  ['idProductPosition', '产品定位', 'Text'],
  ['idSpuPosition', '款式定位', 'Text'],
  ['idReorderType', '返单类型', 'Text'],
  ['idTrendChange', '变化趋势', 'Text'],
  ['idAvailableStock', '可用库存'],
  ['idnAvailableStockRatio', '可用库销比'],
  ['idnSiteStockOutDay', '站点库存断货日', 'Text'],
  ['idnOverseasInTransit', '海外在途'],
  ['idnSiteInTransitStockOutDay', '站点+在途库存可能断货日', 'Text'],
  ['idnProductionInTransit', '生产在途'],
  ['idnTotalStock', '总库存'],
  ['idnTotalStockRatio', '总库销比'],
  ['idnMonthlyStyleTarget', '7月款号目标'],
  ['idnTargetCompletion', '目标完成情况', 'Text'],
  ['idnTargetJudgment', '目标判断', 'Text'],
  ['idNearThreeMonthTarget', '近三月目标'],
  ['idTargetInventoryDiffReorder', '目标库存差值（返单）'],
  ['idTargetDelivery', '目标（发货）'],
  ['idSafetyStock', '安全库存'],
  ['idInventoryStatus', '库存情况', 'Text'],
  ['idSafetyStockReorder', '安全库存补充数（返单）'],
  ['idSafetyStockReplenish', '安全库存补充数'],
  ['id4mSrReorder', '4个月库销需返单数量'],
  ['idReorderSr', '返单后库销比'],
];

const malaysia: FieldDefinition[] = [
  ['myOverseasTotalStock', '海外总库存'],
  ['malaysiaDailySalesSafetyStock', '日均销量（安全库存）'],
  ['malaysiaSalesYesterday', '昨日销量'],
  ['malaysia90dSales', '近90天销量'],
  ['malaysia30dSales', '近30天销量'],
  ['myPrice30d', '近30天客单价'],
  ['malaysia7dSales', '近7天销量'],
  ['malaysiaProductPosition', '产品定位', 'Text'],
  ['malaysiaSpuPosition', '款式定位', 'Text'],
  ['malaysiaReorderType', '返单类型', 'Text'],
  ['malaysiaTrendChange', '变化趋势', 'Text'],
  ['malaysiaAvailableStock', '可用库存'],
  ['malaysiaAvailableStockRatio', '可用库销比'],
  ['malaysiaSiteStockOutDay', '站点库存断货日', 'Text'],
  ['malaysiaOverseasInTransit', '海外在途'],
  [
    'malaysiaSiteInTransitStockPossibleOutOfStockDay',
    '站点+在途库存可能断货日',
    'Text',
  ],
  ['malaysiaProductionInTransit', '生产在途'],
  ['malaysiaTotalInventory', '总库存'],
  ['malaysiaTotalInventorySalesRatio', '总库销比'],
  ['malaysiaCurrentMonthStyleTarget', '7月款号目标'],
  ['malaysiaTargetCompletionStatus', '目标完成情况', 'Text'],
  ['malaysiaTargetJudgment', '目标判断', 'Text'],
  ['malaysiaNearThreeMonthTarget', '近三月目标'],
  ['malaysiaTargetInventoryDifferenceReorder', '目标库存差值（返单）'],
  ['malaysiaTargetDelivery', '目标（发货）'],
  ['malaysiaSafetyStock', '安全库存'],
  ['malaysiaInventoryStatus', '库存情况', 'Text'],
  ['malaysiaSafetyStockReplenish', '安全库存补充数（返单）'],
  ['malaysiaSafetyStockReplenish137', '安全库存补充数'],
  ['malaysia4monthStockDemandReorder', '4个月库销需返单数量'],
  ['malaysiaReorderStockRatio', '返单后库销比'],
];

const vietnam: FieldDefinition[] = [
  ['vnOverseasTotalStock', '海外总库存'],
  ['vietnamDailySalesSafetyStock', '日均销量（安全库存）'],
  ['vietnamSalesYesterday', '昨日销量'],
  ['vietnam90dSales', '近90天销量'],
  ['vietnam30dSales', '近30天销量'],
  ['vnPrice30d', '近30天客单价'],
  ['vietnam7dSales', '近7天销量'],
  ['vietnamProductPosition', '产品定位', 'Text'],
  ['vietnamSpuPosition', '款式定位', 'Text'],
  ['vietnamReorderType', '返单类型', 'Text'],
  ['vietnamTrendChange', '变化趋势', 'Text'],
  ['vietnamAvailableStock', '可用库存'],
  ['vietnamAvailableStockRatio', '可用库销比'],
  ['vietnamSiteStockOutDay', '站点库存断货日', 'Text'],
  ['vietnamOverseasInTransit', '海外在途'],
  [
    'vietnamSiteInTransitStockPossibleOutOfStockDay',
    '站点+在途库存可能断货日',
    'Text',
  ],
  ['vietnamProductionInTransit', '生产在途'],
  ['vietnamTotalInventory', '总库存'],
  ['vietnamTotalInventorySalesRatio', '总库销比'],
  ['vietnamCurrentMonthStyleTarget', '7月款号目标'],
  ['vietnamTargetCompletionStatus', '目标完成情况', 'Text'],
  ['vietnamTargetJudgment', '目标判断', 'Text'],
  ['vietnamNearThreeMonthTarget', '近三月目标'],
  ['vietnamTargetInventoryDifferenceReorder', '目标库存差值（返单）'],
  ['vietnamTargetDelivery', '目标（发货）'],
  ['vietnamSafetyStock', '安全库存'],
  ['vietnamInventoryStatus', '库存情况', 'Text'],
  ['vietnamSafetyStockReplenish', '安全库存补充数（返单）'],
  ['vietnamSafetyStockReplenish137', '安全库存补充数'],
  ['vietnam4monthStockDemandReorder', '4个月库销需返单数量'],
  ['vietnamReorderStockRatio', '返单后库销比'],
];

export const DAILY_INVENTORY_COLUMNS: InventoryFieldDefinition[] = [
  ...base.map((definition) => field('汇总数据', definition)),
  ...thailand.map((definition) => field('泰国', definition)),
  ...philippines.map((definition) => field('菲律宾', definition)),
  ...indonesia.map((definition) => field('印度尼西亚', definition)),
  ...malaysia.map((definition) => field('马来西亚', definition)),
  ...vietnam.map((definition) => field('越南', definition)),
  ...FOUR_COUNTRY_REPLENISHMENT_WIDE_FIELDS,
];

export const INVENTORY_SCOPE_FIELDS: Record<
  InventoryScope,
  InventoryScopeFields
> = {
  summary: {
    label: '汇总',
    available: 'totalAvailableStock',
    availableRatio: 'availableStockSaleRatioMonthly',
    overseasTransit: 'allocatedInTransit',
    productionTransit: 'productionInTransit',
    totalInventory: 'totalInventory',
    totalRatio: 'totalInventorySalesRatio',
    salesYesterday: 'salesYesterday',
    sales90d: 'sales90d',
    sales30d: 'sales30d',
    sales7d: 'sales7d',
    dailySales: 'dailySalesSafetyStock',
    price30d: 'price30d',
    trend: 'trend',
    reorderQuantity: 'totalOrderStock',
    inventoryStatus: 'inventoryStatus',
    stockoutDate: 'siteStockOutDay',
    transitStockoutDate: 'siteInTransitStockPossibleOutDay',
    safetyStock: 'safetyStock',
    safetyReorder: 'safetyStockReorderQty',
    reorderedRatio: 'totalOrderStockSaleRatio',
    nearThreeTarget: 'appNearThreeMonthTarget',
    targetDifference: 'targetInventoryDifference',
  },
  thai: {
    label: '泰国',
    available: 'thaiAvailableStock',
    availableRatio: 'thaiAvailableStockRatio',
    overseasTransit: 'thaiOverseasInTransit',
    productionTransit: 'thaiProductionInTransit',
    totalInventory: 'thaiTotalStock',
    totalRatio: 'thailandTotalStockSalesRatio',
    salesYesterday: 'thailandSalesYesterday',
    sales90d: 'thailand90dSale',
    sales30d: 'thailand30dSale',
    sales7d: 'thailand7dSale',
    dailySales: 'thailandDailySaleSafetyStock',
    price30d: 'thaiPrice30d',
    productPosition: 'thaiProductPosition',
    spuPosition: 'thaiSpuPosition',
    skuPosition: 'thaiProductPosition',
    trend: 'thaiTrendChange',
    reorderQuantity: 'thailand4monthStockSalesReorderQty',
    inventoryStatus: 'thaiInventoryStatus',
    stockoutDate: 'thaiSiteStockOutDate',
    transitStockoutDate: 'thaiSiteInTransitStockOutDate',
    safetyStock: 'thaiSafetyStock',
    safetyReorder: 'thaiSafetyStockReorder',
    safetyReplenish: 'thaiSafetyStockReplenish',
    reorderedRatio: 'thailandReorderedStockSalesRatio',
    nearThreeTarget: 'thailandNearThreeMonthTarget',
    targetDifference: 'thailandStockTargetDiffReorder',
  },
  philippines: {
    label: '菲律宾',
    available: 'philippinesAvailableStock',
    availableRatio: 'philippinesStockSalesRatio',
    overseasTransit: 'philippinesOverseasInTransit',
    productionTransit: 'phProductionInTransit',
    totalInventory: 'phTotalStock',
    totalRatio: 'phTotalStockSalesRatio',
    salesYesterday: 'philippinesSalesYesterday',
    sales90d: 'philippines90dSales',
    sales30d: 'philippines30dSales',
    sales7d: 'philippines7dSales',
    dailySales: 'philippinesDailySalesSafetyStock',
    price30d: 'philippinesPrice30d',
    productPosition: 'philippinesProductPosition',
    spuPosition: 'philippinesSpuPosition',
    skuPosition: 'philippinesProductPosition',
    trend: 'philippinesTrend',
    reorderQuantity: 'ph4mStockReorderQty',
    inventoryStatus: 'phInventoryStatus',
    stockoutDate: 'philippinesStockOutDay',
    transitStockoutDate: 'phSiteInTransitStockRiskDay',
    safetyStock: 'phSafetyStock',
    safetyReorder: 'phSafetyStockReorder',
    safetyReplenish: 'phSafetyStockReplenish',
    reorderedRatio: 'phReorderStockRatio',
    nearThreeTarget: 'philippinesNearThreeMonthTarget',
    targetDifference: 'phTargetStockDiffReorder',
  },
  indonesia: {
    label: '印尼',
    available: 'idAvailableStock',
    availableRatio: 'idnAvailableStockRatio',
    overseasTransit: 'idnOverseasInTransit',
    productionTransit: 'idnProductionInTransit',
    totalInventory: 'idnTotalStock',
    totalRatio: 'idnTotalStockRatio',
    salesYesterday: 'idSalesYesterday',
    sales90d: 'id90dSalesVolume',
    sales30d: 'id30dSalesVolume',
    sales7d: 'id7dSalesVolume',
    dailySales: 'idDailySalesSafetyStock',
    price30d: 'idPrice30d',
    productPosition: 'idProductPosition',
    spuPosition: 'idSpuPosition',
    skuPosition: 'idProductPosition',
    trend: 'idTrendChange',
    reorderQuantity: 'id4mSrReorder',
    inventoryStatus: 'idInventoryStatus',
    stockoutDate: 'idnSiteStockOutDay',
    transitStockoutDate: 'idnSiteInTransitStockOutDay',
    safetyStock: 'idSafetyStock',
    safetyReorder: 'idSafetyStockReorder',
    safetyReplenish: 'idSafetyStockReplenish',
    reorderedRatio: 'idReorderSr',
    nearThreeTarget: 'idNearThreeMonthTarget',
    targetDifference: 'idTargetInventoryDiffReorder',
  },
  malaysia: {
    label: '马来西亚',
    available: 'malaysiaAvailableStock',
    availableRatio: 'malaysiaAvailableStockRatio',
    overseasTransit: 'malaysiaOverseasInTransit',
    productionTransit: 'malaysiaProductionInTransit',
    totalInventory: 'malaysiaTotalInventory',
    totalRatio: 'malaysiaTotalInventorySalesRatio',
    salesYesterday: 'malaysiaSalesYesterday',
    sales90d: 'malaysia90dSales',
    sales30d: 'malaysia30dSales',
    sales7d: 'malaysia7dSales',
    dailySales: 'malaysiaDailySalesSafetyStock',
    price30d: 'myPrice30d',
    productPosition: 'malaysiaProductPosition',
    spuPosition: 'malaysiaSpuPosition',
    skuPosition: 'malaysiaProductPosition',
    trend: 'malaysiaTrendChange',
    reorderQuantity: 'malaysia4monthStockDemandReorder',
    inventoryStatus: 'malaysiaInventoryStatus',
    stockoutDate: 'malaysiaSiteStockOutDay',
    transitStockoutDate: 'malaysiaSiteInTransitStockPossibleOutOfStockDay',
    safetyStock: 'malaysiaSafetyStock',
    safetyReorder: 'malaysiaSafetyStockReplenish',
    safetyReplenish: 'malaysiaSafetyStockReplenish137',
    reorderedRatio: 'malaysiaReorderStockRatio',
    nearThreeTarget: 'malaysiaNearThreeMonthTarget',
    targetDifference: 'malaysiaTargetInventoryDifferenceReorder',
  },
  vietnam: {
    label: '越南',
    available: 'vietnamAvailableStock',
    availableRatio: 'vietnamAvailableStockRatio',
    overseasTransit: 'vietnamOverseasInTransit',
    productionTransit: 'vietnamProductionInTransit',
    totalInventory: 'vietnamTotalInventory',
    totalRatio: 'vietnamTotalInventorySalesRatio',
    salesYesterday: 'vietnamSalesYesterday',
    sales90d: 'vietnam90dSales',
    sales30d: 'vietnam30dSales',
    sales7d: 'vietnam7dSales',
    dailySales: 'vietnamDailySalesSafetyStock',
    price30d: 'vnPrice30d',
    productPosition: 'vietnamProductPosition',
    spuPosition: 'vietnamSpuPosition',
    skuPosition: 'vietnamProductPosition',
    trend: 'vietnamTrendChange',
    reorderQuantity: 'vietnam4monthStockDemandReorder',
    inventoryStatus: 'vietnamInventoryStatus',
    stockoutDate: 'vietnamSiteStockOutDay',
    transitStockoutDate: 'vietnamSiteInTransitStockPossibleOutOfStockDay',
    safetyStock: 'vietnamSafetyStock',
    safetyReorder: 'vietnamSafetyStockReplenish',
    safetyReplenish: 'vietnamSafetyStockReplenish137',
    reorderedRatio: 'vietnamReorderStockRatio',
    nearThreeTarget: 'vietnamNearThreeMonthTarget',
    targetDifference: 'vietnamTargetInventoryDifferenceReorder',
  },
};

const COUNTRY_PRODUCT_POSITION_FIELDS: readonly string[] = Object.values(INVENTORY_SCOPE_FIELDS)
  .flatMap(({ productPosition }: InventoryScopeFields) => productPosition ? [productPosition] : []);

/** 汇总保留至少一国明确为「保留」的 SKU；款式定位不参与判断。 */
export function matchesRetainedProductPosition(
  cells: Record<string, unknown> | undefined,
  scope: InventoryScope,
): boolean {
  const isRetained = (field: string): boolean => String(cells?.[field] ?? '').trim() === '保留';
  if (scope === 'summary') return COUNTRY_PRODUCT_POSITION_FIELDS.some(isRetained);
  const field: string | undefined = INVENTORY_SCOPE_FIELDS[scope].productPosition;
  return field !== undefined && isRetained(field);
}

const summaryDecisionFields: Array<
  [string, string, InventoryDecisionDisplayKind]
> = [
  ['cost', '成本', 'currency'],
  ['appReorderTypePmcCategory', '工艺', 'text'],
  ['firstOrderDate', '首次下单日期', 'text'],
  ['enabledStatus', '启用状态', 'text'],
  ['productStatus', '商品状态', 'text'],
  ['appOrderJudgment', '下单判断', 'order'],
  ['dailySalesSafetyStock', '日均销量（安全库存）', 'number'],
  ['salesYesterday', '昨日销量', 'number'],
  ['sales90d', '近90天销量', 'number'],
  ['sales30d', '近30天销量', 'number'],
  ['sales7d', '近7天销量', 'number'],
  ['appStyleSalesShare', '款号销量占比', 'percentage'],
  ['trend', '变化趋势', 'percentage_change'],
  ['totalAvailableStock', '本地库存', 'number'],
  ['availableStockSaleRatioMonthly', '可用库销比(按月)', 'number'],
  ['siteStockOutDay', '站点库存断货日', 'text'],
  ['allocatedInTransit', '已分配在途', 'number'],
  ['siteInTransitStockPossibleOutDay', '站点+在途库存可能断货日', 'text'],
  ['productionInTransit', '生产在途', 'number'],
  ['totalInventory', '总库存', 'number'],
  ['totalInventorySalesRatio', '总库销比', 'number'],
  ['currentMonthStyleTarget', '当月款号目标', 'number'],
  ['targetCompletionStatus', '目标完成情况', 'text'],
  ['targetJudgment', '目标判断', 'text'],
  ['appNearThreeMonthTarget', '近三月目标', 'number'],
  ['targetInventoryDifference', '目标库存差值', 'number'],
  ['safetyStock', '安全库存', 'number'],
  ['inventoryStatus', '库存情况', 'status'],
  ['safetyStockReorderQty', '安全库存返单数量', 'number'],
  ['totalOrderStock', '总需下单库存', 'number'],
  ['totalOrderStockSaleRatio', '总下单后库销比', 'number'],
  ['siteSummaryOrder', '站点汇总下单', 'number'],
  ['orderStockSaleRatioEstDaily', '下单后库销比(预估日均)', 'number'],
  ['orderStockSaleRatio30d', '下单后库销比(近30天)', 'number'],
];

const countryDecisionRoles: Array<
  [keyof InventoryScopeFields, string, InventoryDecisionDisplayKind]
> = [
  ['available', '可用库存', 'number'],
  ['availableRatio', '可用库销比', 'number'],
  ['overseasTransit', '海外在途', 'number'],
  ['productionTransit', '生产在途', 'number'],
  ['totalInventory', '总库存', 'number'],
  ['totalRatio', '总库销比', 'number'],
  ['salesYesterday', '昨日销量', 'number'],
  ['sales90d', '近90天销量', 'number'],
  ['sales30d', '近30天销量', 'number'],
  ['sales7d', '近7天销量', 'number'],
  ['productPosition', '产品定位', 'text'],
  ['trend', '变化趋势', 'percentage_change'],
  ['stockoutDate', '站点库存断货日', 'text'],
  ['transitStockoutDate', '站点+在途库存可能断货日', 'text'],
  ['safetyStock', '安全库存', 'number'],
  ['inventoryStatus', '库存情况', 'status'],
  ['safetyReorder', '安全库存补充数（返单）', 'number'],
  ['safetyReplenish', '安全库存补充数', 'number'],
  ['reorderQuantity', '4个月库销需返单数量', 'number'],
  ['reorderedRatio', '返单后库销比', 'number'],
];

export const getInventoryDecisionFields = (
  scope: InventoryScope,
): InventoryDecisionField[] => {
  if (scope === 'summary')
    return summaryDecisionFields.map(([key, label, type]) => ({
      key,
      label,
      type,
    }));
  const fields = INVENTORY_SCOPE_FIELDS[scope];
  return countryDecisionRoles.flatMap(([role, label, type]) => {
    const key = fields[role];
    return typeof key === 'string' ? [{ key, label, type }] : [];
  });
};

export const INVENTORY_FORMULA_NOTES: Record<string, string> = {
  cost: '计算逻辑：原表 SKU 对应的单位采购',
  appReorderTypePmcCategory:
    '计算逻辑：鞋类生产工艺分类（冷粘 / 注塑）',
  dailySalesSafetyStock:
    '计算逻辑：用于计算安全库存的日均销量基础（如近7日/30日销量加权）',
  salesYesterday: '计算逻辑：昨日各站点实际出库销量之和',
  sales90d: '计算逻辑：近 90 天各站点销量之和',
  sales30d: '计算逻辑：近 30 天五个站点销量之和',
  sales7d: '计算逻辑：近 7 天五个站点销量之和',
  appStyleSalesShare:
    '计算逻辑：当前 SKU 销量占该款号（SPU）下所有 SKU 总销量的比例',
  trend: '计算逻辑：销量环比或趋势判断（如上升/平稳/下降）',
  totalAvailableStock:
    '计算逻辑：五个站点（泰、菲、印尼、马、越）的可用库存合计',
  availableStockSaleRatioMonthly: '计算逻辑：本地库存 ÷ 近30天销量',
  siteStockOutDay:
    '计算逻辑：可用库存消耗完毕的预估日期（按当前日均销售速度推算）',
  allocatedInTransit: '计算逻辑：已分配海外在途库存总量（总的海外在途 = tms在途 + 待发货）',
  siteInTransitStockPossibleOutDay:
    '计算逻辑：（可用库存 + 在途库存）消耗完毕的预估日期',
  productionInTransit: '计算逻辑：处于生产或在制状态的在途库存',
  totalInventory: '计算逻辑：总库存 = 本地库存 + 已分配在途 + 生产在途',
  totalInventorySalesRatio: '计算逻辑：总库销比 = 总库存 ÷ 近30天销量',
  currentMonthStyleTarget: '计算逻辑：当前月份设定的该款号销售目标数量',
  targetCompletionStatus: '计算逻辑：已完成销量相对于月度目标的比例及状态',
  targetJudgment: '计算逻辑：根据当前进度判断月度目标是否能达成',
  safetyStockReorderQty: '计算逻辑：为恢复至安全库存所需补充的数量',
  totalOrderStock: '计算逻辑：汇总返单量 = IF(生产在途 + Σ四站缺口 ≥ 0, 0, CEILING(|生产在途 + Σ四站缺口|, 20))',
  totalOrderStockSaleRatio: '计算逻辑：（当前总库存 + 建议下单量）÷ 近30天销量',
  orderStockSaleRatioEstDaily:
    '计算逻辑：（总库存 + 建议下单量）÷ 预估日均销量',
  orderStockSaleRatio30d: '计算逻辑：（总库存 + 建议下单量）÷ 近30天销量',
};

const fieldByKey = new Map(
  DAILY_INVENTORY_COLUMNS.map((definition) => [definition.key, definition]),
);
const displayAliases: Record<string, string> = {
  skuCode: 'SKU编码',
  appSpu: '款式编码',
  costPrice: '成本价',
  replenishType: '补货类型',
  dailySalesSpeed: '日销量速度',
  thaiOrderStock: '泰国建议下单',
  phOrderStock: '菲律宾建议下单',
  idnOrderStock: '印尼建议下单',
  mysOrderStock: '马来建议下单',
  vnOrderStock: '越南建议下单',
  thaiSales30d: '泰国30天销量',
  phSales30d: '菲律宾30天销量',
  idnSales30d: '印尼30天销量',
  mysSales30d: '马来30天销量',
  vnSales30d: '越南30天销量',
  totalAvailableStock: '本地库存',
};

export const inventoryFieldDisplayLabel = (key: string): string => {
  if (displayAliases[key]) return displayAliases[key];
  const definition = fieldByKey.get(key);
  if (!definition) return key;
  if (definition.group === '汇总数据') return definition.label;
  const prefix =
    definition.group === '印度尼西亚'
      ? '印尼'
      : definition.group === '马来西亚'
        ? '马来'
        : definition.group;
  if (
    definition.label.startsWith('四国补货') ||
    definition.label.startsWith(prefix) ||
    definition.label.startsWith(definition.group)
  ) {
    return definition.label;
  }
  return `${prefix}${definition.label}`;
};
