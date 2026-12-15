import dayjs from 'dayjs';
import { INVENTORY_SCOPE_FIELDS } from '@shared/daily-inventory-fields';
import {
  explainFourCountryReplenishmentWideField,
  readFourCountryProductionAllocation,
  readFourCountryUnallocatedPool,
  resolveScopeInventoryDisplayLabels,
  resolveV9CellDecision,
} from '@shared/four-country-replenishment-wide-fields';
import { REPLENISHMENT_V9_COUNTRIES } from '@shared/replenishment-v9';
import * as React from 'react';
import { useState, useMemo } from 'react';
import {
  AlertTriangle,
} from 'lucide-react';
import type { DecisionRowV2 } from '@shared/daily-inventory-v2';
import { HudStatusBadge, type StatusVariant } from '@/components/ui/HudStatusBadge';
import { PositionBadge } from '@/pages/DailyInventory/SkuCountryComparisonDrawer';
import type { Config, CountryScope, Item } from '@/pages/DailyInventory/types';
import { createSkuDecisionModel } from '@/pages/DailyInventory/sku-decision-semantics';
import {
  ContextualFormulaCard,
  formatFormulaClipboardText,
} from './ContextualFormulaCard';
import type { FormulaPopoverState, BreakdownItem, SkuDecisionDockMode } from './types';

export { formatRuleVersionBadge } from './ContextualFormulaCard';

interface SkuDecisionSectionCardsProps {
  mode?: SkuDecisionDockMode;
  item: Item;
  rows?: Item[];
  countryScope: CountryScope;
  configs?: Config[];
  decisionRow?: DecisionRowV2;
  pinnedFormula: FormulaPopoverState | null;
  onPinFormula: (formula: FormulaPopoverState | null) => void;
}

const formatNum = (raw: unknown): string => {
  if (raw === undefined || raw === null || raw === '') return '—';
  const num = Number(raw);
  if (!Number.isFinite(num)) return String(raw);
  return Number.isInteger(num)
    ? num.toLocaleString('zh-CN')
    : num.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const formatTrendDisplay = (trend: unknown): { text: string; className: string } => {
  if (typeof trend !== 'number' || !Number.isFinite(trend)) {
    return { text: String(trend || '—'), className: '' };
  }
  const absPct = Math.abs(trend * 100).toFixed(1);
  if (absPct === '0.0') {
    return { text: '0.0%', className: '' };
  }
  return {
    text: trend > 0 ? `↑ ${absPct}%` : `↓ ${absPct}%`,
    className: trend > 0 ? 'text-success font-semibold' : 'text-destructive font-semibold',
  };
};

const HERO_KEYS = new Set([
  'salesReorder',
  'targetReorder',
  'safetyReorder',
  'totalOrderStock',
  'reorderedRatio',
  'reorderQuantity',
]);

const INVENTORY_KEYS = new Set([
  'available',
  'overseasTransit',
  'productionTransit',
  'totalInTransit',
  'totalInventory',
  'availableRatio',
  'stockoutDate',
  'transitStockoutDate',
]);

const SALES_KEYS = new Set([
  'salesYesterday',
  'sales90d',
  'sales7d',
  'sales30d',
  'trend',
  'dailySalesSafetyStock',
  'dailySales',
  'appStyleSalesShare',
]);

const TARGET_KEYS = new Set([
  'currentMonthStyleTarget',
  'safetyStock',
  'targetCompletionStatus',
  'targetJudgment',
  'appNearThreeMonthTarget',
  'targetInventoryDifference',
]);

const COVERAGE_KEYS = new Set([
  'coverageDays',
  'safetyDays',
  'targetPlanningCycle',
  'gapQuantity',
]);

export const SkuDecisionSectionCards: React.FC<SkuDecisionSectionCardsProps> = ({
  mode = 'sku',
  item,
  rows = [],
  countryScope,
  configs = [],
  decisionRow,
  pinnedFormula,
  onPinFormula,
}) => {
  const [copied, setCopied] = useState(false);

  // 构造决策模型
  const model = useMemo(() => {
    return createSkuDecisionModel({
      item,
      rows,
      countryScope,
      configs,
      decisionRow,
    });
  }, [item, rows, countryScope, configs, decisionRow]);

  const {
    country,
    target,
    available,
    total,
    order,
    ratio,
    valueFor,
    formulaFor,
  } = model;

  const cells = item.cells || {};
  const isCountry = Boolean(country);
  const v9Decision = useMemo(
    () => resolveV9CellDecision(cells, countryScope),
    [cells, countryScope],
  );
  const useV9 = v9Decision.supported && v9Decision.ready;
  const effectiveOrder = useV9 ? v9Decision.orderQuantity : order;
  const ratioTone = ratio < 1 ? 'risk' : ratio > target ? 'high' : 'steady';
  const v9StatusVariant: StatusVariant = !useV9
    ? 'neutral'
    : v9Decision.statusRank >= 6
      ? 'alarm'
      : v9Decision.statusRank >= 4
        ? 'warning'
        : v9Decision.statusRank >= 2
          ? 'below'
          : v9Decision.statusRank === 1
            ? 'safe'
            : 'neutral';
  const v9CountryCode = countryScope === 'thai'
    ? 'TH'
    : countryScope === 'philippines'
      ? 'PH'
      : countryScope === 'indonesia'
        ? 'ID'
        : countryScope === 'malaysia'
          ? 'MY'
          : undefined;

  // 提取工艺与下单判断关键字段
  const reorderType = String(valueFor({ key: 'appReorderTypePmcCategory', label: '工艺', type: 'text' }) || cells.appReorderTypePmcCategory || '—');
  const orderJudgment = String(valueFor({ key: 'appOrderJudgment', label: '下单判断', type: 'text' }) || cells.appOrderJudgment || '—');
  const salesReorder = useV9
    ? v9Decision.orderQuantity
    : Number(valueFor({ key: isCountry ? 'reorderQuantity' : 'totalOrderStock', label: '销量返单', type: 'number' })) || 0;
  const targetDiffRaw = Number(valueFor({ key: isCountry ? 'targetDifference' : 'targetInventoryDifference', label: '目标差返单', type: 'number' }));
  const targetReorder = Number.isFinite(targetDiffRaw) ? Math.max(0, -targetDiffRaw) : 0;
  const safetyReorder = Number(valueFor({ key: isCountry ? 'safetyReorder' : 'safetyStockReorderQty', label: '安全库存返单', type: 'number' })) || 0;
  const reorderedRatio = Number(valueFor({ key: isCountry ? 'reorderedRatio' : 'totalOrderStockSaleRatio', label: '返单后库销比', type: 'number' }));

  const scopeFields = INVENTORY_SCOPE_FIELDS[countryScope] || INVENTORY_SCOPE_FIELDS.summary;
  const effectiveMode: SkuDecisionDockMode =
    mode ||
    (item.id.startsWith('SPU-')
      ? 'spu'
      : item.id.startsWith('COLOR-')
        ? 'color'
        : 'sku');

  const { isVietnam, productionLabel, totalInventoryLabel } = resolveScopeInventoryDisplayLabels(countryScope);
  const rawUnallocatedPool = readFourCountryUnallocatedPool(cells);
  const q8AllocatedSum = readFourCountryProductionAllocation(cells);
  const v9CountryAllocation = v9CountryCode ? readFourCountryProductionAllocation(cells, v9CountryCode) : null;
  const isAllocationReady = isCountry ? (!isVietnam && v9CountryAllocation !== null) : q8AllocatedSum !== null;
  const fourCountryAllocatedSum = q8AllocatedSum ?? 0;
  const poolProductionTotal = Number(cells.productionInTransit) || 0;
  const sharedPoolQty = isAllocationReady
    ? (rawUnallocatedPool ?? (q8AllocatedSum !== null ? Math.max(0, poolProductionTotal - q8AllocatedSum) : 0))
    : 0;

  // 提取库存与在途明细
  const overseasTransit = Number(valueFor({ key: isCountry ? (scopeFields.overseasTransit || 'overseasTransit') : 'allocatedInTransit', label: '海外在途', type: 'number' })) || 0;
  const productionTransit = isCountry
    ? (isVietnam ? 0 : (v9CountryAllocation ?? 0))
    : (Number(valueFor({ key: 'productionInTransit', label: productionLabel, type: 'number' })) || 0);
  const effectiveProductionTransit = isVietnam ? 0 : productionTransit;
  const totalInTransit = overseasTransit + effectiveProductionTransit;

  const rawStockoutKey = scopeFields.stockoutDate || (isCountry ? `${country.key}SiteStockOutDate` : 'siteStockOutDay');
  const rawTransitStockoutKey = scopeFields.transitStockoutDate || (isCountry ? `${country.key}SiteInTransitStockOutDate` : 'siteInTransitStockPossibleOutDay');

  // 提取动销
  const salesYesterday =
    Number(
      valueFor({
        key: isCountry ? (scopeFields.salesYesterday || 'salesYesterday') : 'salesYesterday',
        label: '昨日销量',
        type: 'number',
      }),
    ) ||
    Number(cells[isCountry ? (scopeFields.salesYesterday || 'salesYesterday') : 'salesYesterday']) ||
    Number(cells.salesYesterday) ||
    0;
  const sales90d = Number(valueFor({ key: isCountry ? (scopeFields.sales90d || 'sales90d') : 'sales90d', label: '近90天销量', type: 'number' })) || Number(cells.sales90d) || 0;
  const sales7d = Number(valueFor({ key: isCountry ? (scopeFields.sales7d || 'sales7d') : 'sales7d', label: '近7天销量', type: 'number' })) || 0;
  const sales30d = Number(valueFor({ key: isCountry ? (scopeFields.sales30d || 'sales30d') : 'sales30d', label: '近30天销量', type: 'number' })) || 0;
  const dailySales = Number(valueFor({ key: isCountry ? (scopeFields.dailySales || 'dailySales') : 'dailySalesSafetyStock', label: '日均动销', type: 'number' })) || 0;
  const effectiveDailySales = useV9 ? v9Decision.realDaily : dailySales;
  const trend = valueFor({ key: isCountry ? (scopeFields.trend || 'trend') : 'trend', label: '变化趋势', type: 'percentage_change' });

  let stockoutDate = String(cells[rawStockoutKey] || valueFor({ key: rawStockoutKey, label: '站点库存断货日', type: 'text' }) || '');
  let transitStockoutDate = String(cells[rawTransitStockoutKey] || valueFor({ key: rawTransitStockoutKey, label: '含在途可能断货日', type: 'text' }) || '');
  const inventoryStatus = useV9
    ? v9Decision.primaryStatus
    : String(valueFor({ key: isCountry ? (scopeFields.inventoryStatus || 'inventoryStatus') : 'inventoryStatus', label: '库存情况', type: 'text' }) || '充足');

  // 推演补全断货日
  if (useV9) {
    stockoutDate = v9Decision.currentStockout
      ? '已缺货'
      : v9Decision.firstStockoutDate
        ? v9Decision.firstStockoutDate
        : v9Decision.riskStatus === 'ELIMINATED'
          ? '已淘汰'
          : v9Decision.riskStatus === 'HOLD'
            ? '特殊封存'
            : v9Decision.riskStatus === 'NO_SALES'
              ? '无销量'
              : v9Decision.riskStatus === 'UNCLASSIFIED'
                ? '无定位'
                : '不断货';
    transitStockoutDate =
      v9Decision.fullCoverageDays !== null
        ? `${v9Decision.fullCoverageDays} 天`
        : v9Decision.shippingCoverageDays !== null
          ? `发货 ${v9Decision.shippingCoverageDays} 天`
          : '不可判';
  } else {
    if (!stockoutDate || stockoutDate === '—' || stockoutDate === 'undefined' || stockoutDate === 'null') {
      if (available > 0 && dailySales > 0) {
        const days = Math.round(available / dailySales);
        const baseDate = String(cells.dataDate || cells.snapshotDate || '2026-08-24');
        stockoutDate = dayjs(baseDate).add(days, 'day').format('YYYY-MM-DD');
      } else if (available <= 0) {
        stockoutDate = '已断货';
      } else {
        stockoutDate = '> 180天';
      }
    }

    if (!transitStockoutDate || transitStockoutDate === '—' || transitStockoutDate === 'undefined' || transitStockoutDate === 'null') {
      const totalAvailInTransit = available + totalInTransit;
      if (totalAvailInTransit > 0 && dailySales > 0) {
        const days = Math.round(totalAvailInTransit / dailySales);
        const baseDate = String(cells.dataDate || cells.snapshotDate || '2026-08-24');
        transitStockoutDate = dayjs(baseDate).add(days, 'day').format('YYYY-MM-DD');
      } else if (totalAvailInTransit <= 0) {
        transitStockoutDate = '已断货';
      } else {
        transitStockoutDate = '> 180天';
      }
    }
  }

  // 提取目标与定位
  const currentMonthTarget = Number(valueFor({ key: isCountry ? (scopeFields.nearThreeTarget || 'nearThreeTarget') : 'currentMonthStyleTarget', label: '当月款号目标', type: 'number' })) || 0;
  const targetCompletion = valueFor({ key: 'targetCompletionStatus', label: '目标完成情况', type: 'text' });
  const targetJudgment = valueFor({ key: 'targetJudgment', label: '目标判断', type: 'text' });
  const productPosition = String(valueFor({ key: isCountry ? (scopeFields.productPosition || 'position') : 'productPosition', label: '产品定位', type: 'text' }) || cells.productPosition || '—');
  const safetyStock = Number(valueFor({ key: scopeFields.safetyStock || 'safetyStock', label: '安全库存基准', type: 'number' })) || 0;

  // 款号销量占比及 SPU 整体
  const styleSalesShareInfo = useMemo(() => {
    const rawVal = valueFor({ key: 'appStyleSalesShare', label: '款号销量占比', type: 'text' });
    if (rawVal && rawVal !== '—' && rawVal !== '0') {
      const num = Number(rawVal);
      if (Number.isFinite(num)) {
        return { text: `${(num * 100).toFixed(1)}%`, isNumeric: true, totalSpu: 0, currentSku: sales30d };
      }
      return { text: String(rawVal), isNumeric: false, totalSpu: 0, currentSku: sales30d };
    }
    const currentSkuSales = sales30d;
    const totalSpuSales = rows.reduce((acc, r) => {
      if (String(r.cells?.appSpu || '') === String(cells.appSpu || '')) {
        return acc + (Number(r.cells?.sales30d || r.cells?.thailand30dSale) || 0);
      }
      return acc;
    }, 0);

    if (totalSpuSales > 0 && currentSkuSales > 0) {
      const pct = (currentSkuSales / totalSpuSales) * 100;
      return { text: `${pct.toFixed(1)}%`, isNumeric: true, totalSpu: totalSpuSales, currentSku: currentSkuSales };
    }
    return { text: '—', isNumeric: false, totalSpu: totalSpuSales, currentSku: currentSkuSales };
  }, [valueFor, sales30d, rows, cells.appSpu, cells.sales30d, cells.thailand30dSale]);

  // 构造标准算式与构成元数据
  const getStandardMathFormula = (fieldKey: string, label: string): FormulaPopoverState => {
    // 辅助：提取 5 国拆解
    const getBreakdown = (thKey: string, phKey: string, idKey: string, myKey: string, vnKey?: string, unit = '件') => {
      const th = Number(cells[thKey]) || 0;
      const ph = Number(cells[phKey]) || 0;
      const id = Number(cells[idKey]) || 0;
      const my = Number(cells[myKey]) || 0;
      const vn = vnKey ? (Number(cells[vnKey]) || 0) : 0;
      const totalSum = th + ph + id + my + vn;
      const items: BreakdownItem[] = [
        { countryName: '泰国', countryCode: 'TH', value: th, unit, percentage: totalSum > 0 ? (th / totalSum) * 100 : 0 },
        { countryName: '菲律宾', countryCode: 'PH', value: ph, unit, percentage: totalSum > 0 ? (ph / totalSum) * 100 : 0 },
        { countryName: '印尼', countryCode: 'ID', value: id, unit, percentage: totalSum > 0 ? (id / totalSum) * 100 : 0 },
        { countryName: '马来西亚', countryCode: 'MY', value: my, unit, percentage: totalSum > 0 ? (my / totalSum) * 100 : 0 },
      ];
      if (vnKey) {
        items.push({ countryName: '越南', countryCode: 'VN', value: vn, unit, percentage: totalSum > 0 ? (vn / totalSum) * 100 : 0 });
      }
      return { items, totalSum };
    };

    // 1. 可用库存
    if (fieldKey === 'available') {
      if (!isCountry) {
        const { items, totalSum } = getBreakdown('thaiAvailableStock', 'philippinesAvailableStock', 'idAvailableStock', 'malaysiaAvailableStock', 'vietnamAvailableStock');
        return {
          fieldKey,
          fullLabel: '可用库存 (5国汇总)',
          cardKind: 'breakdown',
          desc: '各站点海外仓 WMS 实际可供直接销售出库的现货实物库存加总。',
          breakdownItems: items,
          breakdownTotal: available || totalSum,
          source: '各站点 WMS 实时库存',
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: `${country.name}站点 可用库存`,
        cardKind: 'fact',
        desc: `${country.name}站点当前海外仓实际可供销售扣减的实物现货数量。`,
        factValue: `${formatNum(available)} 件`,
        source: '站点海外仓 WMS 实时库存',
        isPinned: true,
      };
    }

    // 2. 海外在途
    if (fieldKey === 'overseasTransit') {
      if (!isCountry) {
        const { items, totalSum } = getBreakdown(
          INVENTORY_SCOPE_FIELDS.thai.overseasTransit,
          INVENTORY_SCOPE_FIELDS.philippines.overseasTransit,
          INVENTORY_SCOPE_FIELDS.indonesia.overseasTransit,
          INVENTORY_SCOPE_FIELDS.malaysia.overseasTransit,
          INVENTORY_SCOPE_FIELDS.vietnam.overseasTransit,
        );
        return {
          fieldKey,
          fullLabel: '海外在途 (5国汇总)',
          cardKind: 'breakdown',
          desc: '海外在途总量（包含 TMS 物流在途及工厂待发货占用数：总的海外在途 = tms在途 + 待发货）。',
          breakdownItems: items,
          breakdownTotal: overseasTransit || totalSum,
          source: '表2海外在途（TMS已发货在途 + 待发货占用）',
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: `${country.name}站点 海外在途`,
        cardKind: 'fact',
        desc: `发往${country.name}站点的海外在途库存（总的海外在途 = tms在途 + 待发货）。`,
        factValue: `${formatNum(overseasTransit)} 件`,
        source: '表2海外在途（TMS物流单 + 待发货占用）',
        isPinned: true,
      };
    }

    // 3. 采购生产 / 分到生产
    if (fieldKey === 'productionTransit') {
      if (!isCountry) {
        if (!isAllocationReady) {
          return {
            fieldKey,
            fullLabel: '采购生产 (生产池全量)',
            cardKind: 'fact',
            desc: '表5A采购生产池总量；当前四国补货分货尚未就绪，暂不拆分为四国已分与共享余池。',
            factValue: `${formatNum(productionTransit)} 件`,
            source: '表5A采购生产（四国补货快照未就绪）',
            isPinned: true,
          };
        }
        const countryAllocList = [
          { code: 'TH' as const, name: '泰国' },
          { code: 'PH' as const, name: '菲律宾' },
          { code: 'ID' as const, name: '印尼' },
          { code: 'MY' as const, name: '马来西亚' },
        ];
        const countryValues = countryAllocList.map((entry) => ({
          countryName: entry.name,
          countryCode: entry.code,
          value: readFourCountryProductionAllocation(cells, entry.code) ?? 0,
        }));
        const allocatedTotal = countryValues.reduce((sum, entry) => sum + entry.value, 0);
        const poolTotal = productionTransit || (allocatedTotal + sharedPoolQty);
        const sharedPool = sharedPoolQty;
        const breakdownItems: BreakdownItem[] = [
          ...countryValues.map((entry) => ({
            ...entry,
            unit: '件',
            percentage: poolTotal > 0 ? (entry.value / poolTotal) * 100 : 0,
          })),
          ...(sharedPool > 0
            ? [{
                countryName: '共享余池',
                countryCode: 'POOL',
                value: sharedPool,
                unit: '件',
                percentage: poolTotal > 0 ? (sharedPool / poolTotal) * 100 : 0,
              }]
            : []),
        ];
        return {
          fieldKey,
          fullLabel: '采购生产 (生产池全量)',
          cardKind: 'breakdown',
          breakdownLabel: '【四国已分 + 共享余池】',
          desc: '表5A采购生产池总量 = 四国预测分货合计 + 共享余池（尚未分配给任何国家的余量）。',
          breakdownItems,
          breakdownTotal: poolTotal,
          source: '表5A采购生产 × 四国补货分货结果',
          isPinned: true,
        };
      }
      if (isVietnam) {
        return {
          fieldKey,
          fullLabel: '越南站点 分到生产',
          cardKind: 'fact',
          desc: '越南站点第一阶段暂不参与四国生产池分货，生产库存按 0 计。',
          factValue: '—（暂不参与）',
          source: '四国补货分货规则（越南第一阶段隔离）',
          isPinned: true,
        };
      }
      if (!isAllocationReady) {
        return {
          fieldKey,
          fullLabel: `${country.name}站点 分到生产 (未就绪)`,
          cardKind: 'fact',
          desc: `四国补货快照未就绪，暂未分配${country.name}站点生产数量；旧版生产在途字段不再作为回退展示。`,
          factValue: poolProductionTotal > 0 ? `—（全池采购生产 ${formatNum(poolProductionTotal)} 件）` : '—（快照未就绪）',
          source: '四国补货快照（未就绪）',
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: `${country.name}站点 分到生产 (预测分货)`,
        cardKind: 'math',
        desc: `表5A采购生产池由四国共享，此处展示同快照四国补货算法按缺口预测分配给${country.name}的数量；共享余池不计入任何单国。`,
        formula: `${country.name}分到生产 = 同快照四国补货预测分货（${country.name}）`,
        steps: `生产池全量 ${formatNum(poolProductionTotal)} 件 · 本国分到 ${formatNum(effectiveProductionTransit)} 件 · 四国已分合计 ${formatNum(fourCountryAllocatedSum)} 件 · 共享余池 ${formatNum(sharedPoolQty)} 件`,
        resultBadge: `${formatNum(effectiveProductionTransit)} 件`,
        source: '表5A采购生产 × 四国补货分货结果',
        isPinned: true,
      };
    }

    // 4. 在途合计
    if (fieldKey === 'totalInTransit') {
      return {
        fieldKey,
        fullLabel: !isCountry
          ? '在途合计 (海外在途 + 采购生产)'
          : isVietnam
            ? '越南 在途合计 (仅海外在途)'
            : `${country.name} 在途合计 (海外在途 + 分到生产)`,
        cardKind: 'math',
        desc: !isCountry
          ? '供应链全链路上所有尚未进入海外仓可售状态的在途资产总和。'
          : isVietnam
            ? '越南站点暂不参与四国生产池分配，在途仅计海外在途。'
            : !isAllocationReady
              ? `${country.name}站点尚未进入海外仓的供给合计（当前四国补货快照未就绪，暂未分配本国生产数量）。`
              : `${country.name}站点尚未进入海外仓的供给合计（含海外在途与四国补货分到生产）。`,
        formula: !isCountry
          ? '在途合计 = 海外在途 + 采购生产（全池）'
          : isVietnam
            ? '在途合计 = 海外在途'
            : '在途合计 = 海外在途 + 分到生产',
        steps: isVietnam
          ? `${formatNum(overseasTransit)} (海外在途)`
          : isCountry && !isAllocationReady
            ? `${formatNum(overseasTransit)} (海外在途) + — (分到生产未就绪，按 0 计)`
            : `${formatNum(overseasTransit)} (海外在途) + ${formatNum(effectiveProductionTransit)} (${productionLabel})`,
        resultBadge: `${formatNum(totalInTransit)} 件`,
        source: 'TMS物流与四国补货生产聚合',
        isPinned: true,
      };
    }

    // 5. 全链总库存 / 站点总库存
    if (fieldKey === 'totalInventory') {
      return {
        fieldKey,
        fullLabel: !isCountry
          ? '全链总库存 (可用 + 海外在途 + 采购生产全池)'
          : isVietnam
            ? '越南 站点总库存 (可用 + 海外在途)'
            : `${country.name} 站点总库存 (可用 + 海外在途 + 分到生产)`,
        cardKind: 'math',
        desc: !isCountry
          ? '全链路已拥有及已锁定的实物与在途总资产（采购生产含四国已分与共享余池）。'
          : isVietnam
            ? '越南站点当前可用与海外在途总资产（第一阶段暂不参与四国生产池分配）。'
            : `${country.name}站点可动用供给总资产（分到生产取自同快照四国补货分配，不含共享余池）。`,
        formula: !isCountry
          ? '全链总库存 = 站点可用库存 + 海外在途 + 采购生产（全池）'
          : isVietnam
            ? '站点总库存 = 可用库存 + 海外在途'
            : '站点总库存 = 可用库存 + 海外在途 + 分到生产',
        steps: !isCountry
          ? (isAllocationReady && sharedPoolQty > 0
              ? `${formatNum(available)} (可用) + ${formatNum(overseasTransit)} (海外) + ${formatNum(productionTransit)} (采购生产，含余池 ${formatNum(sharedPoolQty)})`
              : `${formatNum(available)} (可用) + ${formatNum(overseasTransit)} (海外) + ${formatNum(productionTransit)} (采购生产)`)
          : isVietnam
            ? `${formatNum(available)} (可用) + ${formatNum(overseasTransit)} (海外)`
            : !isAllocationReady
              ? `${formatNum(available)} (可用) + ${formatNum(overseasTransit)} (海外)（分到生产未就绪，按 0 计）`
              : (sharedPoolQty > 0
                  ? `${formatNum(available)} (可用) + ${formatNum(overseasTransit)} (海外) + ${formatNum(effectiveProductionTransit)} (分到生产)；另有共享余池 ${formatNum(sharedPoolQty)} 件未计入单国`
                  : `${formatNum(available)} (可用) + ${formatNum(overseasTransit)} (海外) + ${formatNum(effectiveProductionTransit)} (分到生产)`),
        resultBadge: `${formatNum(total)} 件`,
        source: '全链库存聚合计算',
        isPinned: true,
      };
    }

    // 6. 可用库销比
    if (fieldKey === 'availableRatio') {
      return {
        fieldKey,
        fullLabel: '可用库销比 (海外仓现货支撑度)',
        cardKind: 'math',
        desc: '衡量仅依靠当前海外仓现货实物库存可以支撑的销售月数。',
        formula: '可用库销比 = 站点可用库存 ÷ 近30天销量',
        steps: sales30d > 0 ? `${formatNum(available)} ÷ ${formatNum(sales30d)}` : '近30天销量为 0',
        resultBadge: sales30d > 0 ? `${(ratio || 0).toFixed(2)} 月` : '—',
        source: 'WMS可用库存与30天销售聚合',
        isPinned: true,
      };
    }

    // 7. 建议下单总量 (四国补货) / 销量动销返单
    if (fieldKey === 'totalOrderStock' || fieldKey === 'reorderQuantity' || fieldKey === 'salesReorder') {
      const isSalesSpecific = fieldKey === 'salesReorder';
      const info = formulaFor({ key: isCountry ? scopeFields.reorderQuantity : 'totalOrderStock', label: isSalesSpecific ? '销量返单' : '建议返单量', type: 'number' });
      return {
        fieldKey,
        fullLabel: useV9
          ? (isCountry ? `${country?.name || ''} 建议下单总量 (四国补货)` : '建议下单总量 (四国汇总)')
          : isCountry
            ? (isSalesSpecific ? `${country?.name || ''} 销量动销返单` : `${country?.name || ''} 建议返单量`)
            : (isSalesSpecific ? '销量动销返单 (全链汇总)' : '建议返单总量 (全链汇总)'),
        cardKind: 'math',
        desc: info.desc || (isCountry
          ? `基于${country?.name || ''}可用与海外在途库存以及国家周转天数计算返单缺口。`
          : '基于四国周转天数缺口与采购生产合并计算，并按20件向上取整。'),
        formula: info.formula || (isCountry
          ? '返单缺口 = (可用库存 + 海外在途) − 加权日均销量 × 国家周转天数'
          : '汇总返单量 = IF(采购生产 + Σ四站缺口 ≥ 0, 0, CEILING(|采购生产 + Σ四站缺口|, 20))'),
        steps: info.steps || `建议下单: ${formatNum(effectiveOrder)} 件`,
        resultBadge: `${formatNum(effectiveOrder)} 件`,
        source: info.source || 'PMC 动销返单决策模型 (在线库销表口径)',
        ruleVersion: info.ruleVersion,
        missingReason: info.missingReason,
        isPinned: true,
      };
    }

    // 8. 目标差返单
    if (fieldKey === 'targetReorder') {
      const info = formulaFor({ key: isCountry ? 'targetDifference' : 'targetInventoryDifference', label: '目标差返单', type: 'number' });
      return {
        fieldKey,
        fullLabel: isCountry ? `${country?.name || ''} 目标差返单` : '目标差返单 (全链汇总)',
        cardKind: 'math',
        desc: info.desc || '基于商品企划当月款号销售目标与现有库存的差额补货量。',
        formula: info.formula || (isCountry ? '单国目标库存差值 = 当前总库存 − 近三月目标（负数表示库存低于目标需补货）' : '汇总目标库存差值 = Σ四站（当前总库存 − 近三月目标）'),
        steps: info.steps || (targetReorder > 0 ? `当前目标差额: ${formatNum(targetReorder)} 件` : '库存已满足目标，无需因目标返单'),
        resultBadge: `${formatNum(targetReorder)} 件`,
        source: info.source || '商品企划月度目标与库存差额 (在线库销表口径)',
        ruleVersion: info.ruleVersion,
        missingReason: info.missingReason,
        isPinned: true,
      };
    }

    // 10. 安全库存补充
    if (fieldKey === 'safetyReorder') {
      return {
        fieldKey,
        fullLabel: '安全库存补充',
        cardKind: 'math',
        desc: '保障供应链不断货的最低安全库存基准与全链库存的差额补充。',
        formula: '安全库存补充 = max(0, 安全库存基准 − 全链总库存)',
        steps: `max(0, ${formatNum(safetyStock)} − ${formatNum(total)})`,
        resultBadge: `${formatNum(safetyReorder)} 件`,
        source: '安全库存基准算法',
        isPinned: true,
      };
    }

    // 10.4 昨日销量
    if (fieldKey === 'salesYesterday') {
      if (!isCountry) {
        const { items, totalSum } = getBreakdown(
          'thailandSalesYesterday',
          'philippinesSalesYesterday',
          'idSalesYesterday',
          'malaysiaSalesYesterday',
          'vietnamSalesYesterday',
        );
        return {
          fieldKey,
          fullLabel: '昨日销量 (5国汇总)',
          cardKind: 'breakdown',
          desc: '昨日 1 个自然日内实际产生的出库销售总件数，反映最新即时动销。',
          breakdownItems: items,
          breakdownTotal: salesYesterday || totalSum,
          source: '各站点电商销售系统',
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: `${country.name} 昨日销量`,
        cardKind: 'fact',
        desc: `${country.name}站点昨日 1 个自然日内出库销售件数。`,
        factValue: `${formatNum(salesYesterday)} 件`,
        source: '站点电商交易订单',
        isPinned: true,
      };
    }

    // 10.5 近90天销量
    if (fieldKey === 'sales90d') {
      if (!isCountry) {
        const { items, totalSum } = getBreakdown('thailand90dSale', 'philippines90dSales', 'id90dSalesVolume', 'malaysia90dSales', 'vietnam90dSales');
        return {
          fieldKey,
          fullLabel: '近90天销量 (5国汇总)',
          cardKind: 'breakdown',
          desc: '过去 90 个自然日内累计出库销售总件数，作为季度长期动销基准。',
          breakdownItems: items,
          breakdownTotal: sales90d || totalSum,
          source: '各站点电商销售系统',
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: `${country.name} 近90天销量`,
        cardKind: 'fact',
        desc: `${country.name}站点过去 90 个自然日内累计出库销售件数。`,
        factValue: `${formatNum(sales90d)} 件`,
        source: '站点电商交易订单',
        isPinned: true,
      };
    }

    // 11. 近7天销量
    if (fieldKey === 'sales7d') {
      if (!isCountry) {
        const { items, totalSum } = getBreakdown(
          INVENTORY_SCOPE_FIELDS.thai.sales7d,
          INVENTORY_SCOPE_FIELDS.philippines.sales7d,
          INVENTORY_SCOPE_FIELDS.indonesia.sales7d,
          INVENTORY_SCOPE_FIELDS.malaysia.sales7d,
          INVENTORY_SCOPE_FIELDS.vietnam.sales7d,
        );
        return {
          fieldKey,
          fullLabel: '近7天销量 (5国汇总)',
          cardKind: 'breakdown',
          desc: '过去 7 个自然日内实际产生的成交出库总件数，反映短期爆发力。',
          breakdownItems: items,
          breakdownTotal: sales7d || totalSum,
          source: '各站点电商销售系统',
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: `${country.name} 近7天销量`,
        cardKind: 'fact',
        desc: `${country.name}站点过去 7 个自然日内累计出库销售件数。`,
        factValue: `${formatNum(sales7d)} 件`,
        source: '站点电商交易订单',
        isPinned: true,
      };
    }

    // 12. 近30天销量
    if (fieldKey === 'sales30d') {
      if (!isCountry) {
        const { items, totalSum } = getBreakdown('thailand30dSale', 'philippines30dSales', 'id30dSalesVolume', 'malaysia30dSales', 'vietnam30dSales');
        return {
          fieldKey,
          fullLabel: '近30天销量 (5国汇总)',
          cardKind: 'breakdown',
          desc: '过去 30 个自然日内累计出库销售件数，作为月化动销基准。',
          breakdownItems: items,
          breakdownTotal: sales30d || totalSum,
          source: '各站点电商销售系统',
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: `${country.name} 近30天销量`,
        cardKind: 'fact',
        desc: `${country.name}站点过去 30 个自然日内累计出库销售件数。`,
        factValue: `${formatNum(sales30d)} 件`,
        source: '站点电商交易订单',
        isPinned: true,
      };
    }

    // 13. 变化趋势
    if (fieldKey === 'trend') {
      const isEligible = sales7d >= 10 && sales30d > 0;
      return {
        fieldKey,
        fullLabel: '销量变化趋势',
        cardKind: 'math',
        desc: '将近7天短期爆发速度折算为月化速度，与过去30天基准对比的增速。',
        formula: '变化趋势 = (近7天销量 × 30 ÷ 7) ÷ 近30天销量 − 1',
        steps: isEligible ? `(${sales7d} × 30 ÷ 7 = ${((sales7d * 30) / 7).toFixed(1)}) ÷ ${sales30d} − 1` : `近7天销量(${sales7d}) < 10 或 近30天销量(${sales30d}) = 0，不满足计算门槛`,
        resultBadge: formatTrendDisplay(trend).text,
        source: '动销短期加速度模型',
        isPinned: true,
      };
    }

    // 14. 真实日均 (四国补货) / 加权日均动销
    if (fieldKey === 'dailySalesSafetyStock' || fieldKey === 'dailySales') {
      if (useV9) {
        if (v9CountryCode) {
          const exp = explainFourCountryReplenishmentWideField(cells, `q8${v9CountryCode}RealDaily`);
          if (exp) {
            return {
              fieldKey,
              fullLabel: `${country?.name || ''} 真实日均 (四国补货)`,
              cardKind: 'math',
              desc: exp.description,
              formula: exp.formula,
              steps: exp.steps,
              resultBadge: `${effectiveDailySales.toFixed(2)} 双/天`,
              source: exp.source,
              ruleVersion: exp.ruleVersion,
              isPinned: true,
            };
          }
        }
        const items = REPLENISHMENT_V9_COUNTRIES.map((code) => {
          const val = Number(cells[`q8${code}RealDaily`]) || 0;
          const labelMap: Record<string, string> = { TH: '泰国', PH: '菲律宾', ID: '印尼', MY: '马来西亚' };
          return {
            countryName: labelMap[code],
            countryCode: code,
            value: Number(val.toFixed(2)),
            unit: '双/天',
            percentage: effectiveDailySales > 0 ? (val / effectiveDailySales) * 100 : 0,
          };
        });
        return {
          fieldKey,
          fullLabel: '四国真实日均汇总',
          cardKind: 'breakdown',
          breakdownLabel: '【四国保留 SKU 真实日均构成】',
          desc: '四国补货真实日均销量之和（已剔除淘汰 SKU，断货期间自动去污染重估）。',
          breakdownItems: items,
          breakdownTotal: Number(effectiveDailySales.toFixed(2)),
          source: '四国补货快照宽表',
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: '加权日均动销',
        cardKind: 'math',
        desc: '采用 7天高权重 (90%) + 30天平滑权重 (10%) 算法生成的平滑日销模型。',
        formula: '加权日均动销 = 0.9 × (近7日销 ÷ 7) + 0.1 × (近30日销 ÷ 30)',
        steps: `0.9 × (${sales7d} ÷ 7 = ${(sales7d / 7).toFixed(1)}) + 0.1 × (${sales30d} ÷ 30 = ${(sales30d / 30).toFixed(1)})`,
        resultBadge: `${dailySales.toFixed(1)} 件/天`,
        source: '加权移动平均算法',
        isPinned: true,
      };
    }

    // 15. 站点断货日 / 首次缺货日
    if (fieldKey === 'stockoutDate') {
      if (useV9) {
        if (v9CountryCode) {
          const exp = explainFourCountryReplenishmentWideField(cells, `q8${v9CountryCode}FirstStockoutDate`);
          if (exp) {
            return {
              fieldKey,
              fullLabel: `${country?.name || ''} 首次缺货日 (四国补货)`,
              cardKind: 'math',
              desc: exp.description,
              formula: exp.formula,
              steps: exp.steps,
              resultBadge: stockoutDate,
              source: exp.source,
              ruleVersion: exp.ruleVersion,
              isPinned: true,
            };
          }
        }
        return {
          fieldKey,
          fullLabel: '最早首次缺货日 (四国补货)',
          cardKind: 'math',
          desc: '取四国（泰/菲/印/马）中保留非封存 SKU 最早发生需求大于可用库存的日期。',
          formula: '最早缺货日 = min(泰, 菲, 印, 马 首次缺货日)',
          steps: `当前判定：${stockoutDate}${v9Decision.warnings.length ? ` · 预警：${v9Decision.warnings.join('、')}` : ''}`,
          resultBadge: stockoutDate,
          source: '四国补货逐日风险推演',
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: '站点库存断货日',
        cardKind: 'math',
        desc: '不考虑任何在途补充的情况下，海外仓现货消耗殆尽的预估日期。',
        formula: '站点断货日 = 当前快照日 + (可用库存 ÷ 加权日均动销) 天',
        steps: dailySales > 0 ? `快照日 + (${formatNum(available)} ÷ ${dailySales.toFixed(1)}件/天 = ${Math.round(available / dailySales)}天)` : stockoutDate,
        resultBadge: `预计断货: ${stockoutDate}`,
        source: 'WMS可用库存消耗测算',
        isPinned: true,
      };
    }

    // 16. 含在途断货日 / 全供给覆盖天数
    if (fieldKey === 'transitStockoutDate') {
      if (useV9) {
        if (v9CountryCode) {
          const exp = explainFourCountryReplenishmentWideField(cells, `q8${v9CountryCode}FullCoverageDays`);
          if (exp) {
            return {
              fieldKey,
              fullLabel: `${country?.name || ''} 全供给覆盖天数 (四国补货)`,
              cardKind: 'math',
              desc: exp.description,
              formula: exp.formula,
              steps: exp.steps,
              resultBadge: transitStockoutDate,
              source: exp.source,
              ruleVersion: exp.ruleVersion,
              isPinned: true,
            };
          }
        }
        return {
          fieldKey,
          fullLabel: '四国木桶全供给覆盖天数',
          cardKind: 'math',
          desc: '计入当前库存、全部在途与预测分货后，有销量国家中最短可支撑天数。',
          formula: '全供给覆盖 = min(有销量国家的本地 + 在途 + 预测分货逐日推演支撑天数)',
          steps: `发货覆盖 ${v9Decision.shippingCoverageDays ?? '—'} 天 · 全供给覆盖 ${v9Decision.fullCoverageDays ?? '—'} 天`,
          resultBadge: transitStockoutDate,
          source: '四国补货逐日风险推演',
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: '含在途断货日',
        cardKind: 'math',
        desc: '全链路在途全部顺利入库后的最晚断货预估日期。',
        formula: '含在途断货日 = 当前快照日 + ((可用库存 + 在途合计) ÷ 加权日均动销) 天',
        steps: dailySales > 0 ? `快照日 + ((${formatNum(available)} + ${formatNum(totalInTransit)}) ÷ ${dailySales.toFixed(1)} = ${Math.round((available + totalInTransit) / dailySales)}天)` : transitStockoutDate,
        resultBadge: `预计断货: ${transitStockoutDate}`,
        source: '全链库存消耗测算',
        isPinned: true,
      };
    }

    // 17. 库存覆盖天数
    if (fieldKey === 'coverageDays') {
      return {
        fieldKey,
        fullLabel: '现有库存覆盖天数',
        cardKind: 'math',
        desc: '在没有新补货到达前，当前全链总库存可以支撑的销售天数。',
        formula: '现有库存覆盖 = 全链总库存 ÷ 加权日均动销',
        steps: dailySales > 0 ? `${formatNum(total)} ÷ ${dailySales.toFixed(1)} 件/天` : '日均动销为 0',
        resultBadge: dailySales > 0 ? `${Math.round(total / dailySales)} 天` : '—',
        source: '总库存周转天数测算',
        isPinned: true,
      };
    }

    // 18. 安全基准覆盖
    if (fieldKey === 'safetyDays') {
      const hasDailySales = dailySales > 0;
      const days = hasDailySales ? Math.round(safetyStock / dailySales) : null;
      return {
        fieldKey,
        fullLabel: '安全基准覆盖天数',
        cardKind: 'math',
        desc: '系统设定的最低安全库存所能折算出的防御天数。',
        formula: '安全基准覆盖 = 安全库存基准 ÷ 加权日均动销',
        steps: hasDailySales
          ? `${formatNum(safetyStock)} ÷ ${dailySales.toFixed(1)} 件/天`
          : '加权日均动销为 0 件/天',
        resultBadge: days !== null ? `${days} 天` : '—',
        source: '安全库存覆盖测算',
        isPinned: true,
      };
    }

    // 19. 目标备货周期
    if (fieldKey === 'targetPlanningCycle') {
      return {
        fieldKey,
        fullLabel: '目标备货周期',
        cardKind: 'math',
        desc: '公司 PMC 库销控制标准所约定的总备货健康周转周期。',
        formula: '目标备货周期 = 目标控制月度 × 30 天',
        steps: `${target.toFixed(1)} 月 × 30 天`,
        resultBadge: `${Math.round(target * 30)} 天`,
        source: 'PMC 库销控制月数配置',
        isPinned: true,
      };
    }

    // 20. 供需缺口
    if (fieldKey === 'gapQuantity') {
      const targetQty = Math.round(target * dailySales * 30);
      const gap = total - targetQty;
      return {
        fieldKey,
        fullLabel: '供需平衡缺口',
        cardKind: 'math',
        desc: '当前全链总库存与目标备货量之间的绝对件数盈亏差距。',
        formula: '供需缺口 = 全链总库存 − (目标月度 × 日均动销 × 30天)',
        steps: `${formatNum(total)} − (${target.toFixed(1)} × ${dailySales.toFixed(1)} × 30 = ${formatNum(targetQty)})`,
        resultBadge: `${gap > 0 ? '+' : ''}${formatNum(gap)} 件 (${gap < 0 ? '缺口预警' : gap > 0 ? '超储关注' : '供需平衡'})`,
        source: '全链供需平衡测算',
        isPinned: true,
      };
    }

    // 21. 当月款号目标
    if (fieldKey === 'currentMonthStyleTarget') {
      return {
        fieldKey,
        fullLabel: '当月款号目标',
        cardKind: 'fact',
        desc: '商品企划部门录入的当月 SPU 款号整体销售目标。',
        factValue: currentMonthTarget > 0 ? `${formatNum(currentMonthTarget)} 件` : '未设定目标',
        source: '商品企划月度目标维护表',
        isPinned: true,
      };
    }

    // 22. 安全库存基准
    if (fieldKey === 'safetyStock') {
      return {
        fieldKey,
        fullLabel: '安全库存基准',
        cardKind: 'math',
        desc: '根据服务水平系数、需求波动与供应交期计算出的安全库存防护底线。',
        formula: '安全库存 = 加权日均动销 × (基准备货覆盖天数 + 供应链补货周期)',
        steps: `${dailySales.toFixed(1)} 件/天 × (70天基准 + 60天补货周期)`,
        resultBadge: `${formatNum(safetyStock)} 件`,
        source: '安全库存基准模型',
        isPinned: true,
      };
    }

    // 默认事实回退
    const info = formulaFor({ key: fieldKey, label, type: 'number' });
    return {
      fieldKey,
      fullLabel: info.fullLabel || label,
      cardKind: 'fact',
      desc: info.desc ? info.desc.replace(/^来源：|^计算逻辑：/, '') : `${label} 的底表采录口径`,
      factValue: `${formatNum(cells[fieldKey] ?? valueFor({ key: fieldKey, label, type: 'text' }))}`,
      source: info.source || '底层业务数据表',
      missingReason: info.missingReason,
      ruleVersion: info.ruleVersion,
      isPinned: true,
    };
  };

  const handleItemClick = (fieldKey: string, label: string) => {
    if (pinnedFormula?.fieldKey === fieldKey) {
      onPinFormula(null);
    } else {
      const mathFormula = getStandardMathFormula(fieldKey, label);
      onPinFormula(mathFormula);
    }
  };

  const handleCopyFormula = () => {
    if (!pinnedFormula) return;
    const text = formatFormulaClipboardText(pinnedFormula);
    navigator.clipboard?.writeText?.(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const activeKey = pinnedFormula?.fieldKey;

  return (
    <div className="sku-decision-cards-stream">
      {/* ========================================================
          1. 核心决策建议与算法拆解 (Hero Decision Engine)
          ======================================================== */}
      <section className="hero-decision-card">
        <div className="hero-decision-head">
          <div className="hero-title-group">
            <span className="hero-main-title">{useV9 ? '四国补货决策引擎' : '返单建议决策引擎'}</span>
            {useV9 ? (
              <HudStatusBadge
                status={v9Decision.primaryStatus}
                variant={v9StatusVariant}
                className="text-[10px]"
              >
                {v9Decision.primaryStatus}
              </HudStatusBadge>
            ) : (
              <span className={`status-pill-badge tone-${ratioTone}`}>
                <span className="pulse-dot" />
                {ratioTone === 'risk' ? '断货预警' : ratioTone === 'high' ? '积压关注' : '供需稳健'}
              </span>
            )}
          </div>
          <div className="hero-meta-group">
            {reorderType !== '—' && (
              <span className="hero-meta-tag" title="生产工艺">
                {reorderType}
              </span>
            )}
            {useV9 && v9Decision.warnings.length > 0 && (
              <span className="hero-meta-tag" title={`动作预警：${v9Decision.warnings.join('、')}`}>
                {v9Decision.warnings.slice(0, 2).join(' · ')}
              </span>
            )}
            {orderJudgment !== '—' && (
              <span className="hero-meta-tag" title="下单判断">
                {orderJudgment}
              </span>
            )}
          </div>
        </div>

        {/* 建议汇总与预期覆盖 */}
        <div className="hero-summary-strip">
          <div className="hero-reorder-total">
            <span className="hero-strip-label">{useV9 ? '建议下单总量:' : '建议返单总量:'}</span>
            <strong className="hero-strip-val font-mono">
              {effectiveOrder > 0
                ? `+${effectiveOrder.toLocaleString('zh-CN')} 件`
                : `0 件 (${useV9 ? '无需下单' : '无需返单'})`}
            </strong>
          </div>
          <div className="hero-ratio-summary">
            <span className="hero-strip-label">{useV9 ? '全供给覆盖:' : '返单后预期库销比:'}</span>
            <span className="hero-ratio-val font-mono">
              {useV9
                ? (v9Decision.fullCoverageDays !== null ? `${v9Decision.fullCoverageDays} 天` : '—')
                : (Number.isFinite(reorderedRatio) && reorderedRatio > 0 ? `${reorderedRatio.toFixed(2)} 月` : '—')}
            </span>
          </div>
        </div>

        {/* 3 大算法拆解列 */}
        <div className="hero-kpi-columns">
          <div
            className={`hero-kpi-col ${activeKey === 'salesReorder' || activeKey === 'totalOrderStock' || activeKey === 'reorderQuantity' ? 'is-selected' : ''}`}
            onClick={() => handleItemClick(isCountry ? 'reorderQuantity' : 'totalOrderStock', useV9 ? '建议下单总量' : (isCountry ? '建议返单量' : '建议返单总量'))}
            title={useV9 ? '点击查看四国补货建议下单推演' : '点击查看动销返单推演公式'}
          >
            <div className="hero-kpi-label">{useV9 ? '1. 四国建议下单' : '1. 动销返单'}</div>
            <div className="hero-kpi-num">{salesReorder > 0 ? `+${salesReorder.toLocaleString('zh-CN')}` : '0'}</div>
            <div className="hero-kpi-desc">
              {useV9
                ? (v9Decision.nextOrderDate ? `首单 ${v9Decision.nextOrderDate.slice(5)}` : '四国补货净需求')
                : (isCountry ? '周转天数基准' : '周转缺口与在途合并')}
            </div>
          </div>

          <div
            className={`hero-kpi-col ${activeKey === 'targetReorder' ? 'is-selected' : ''}`}
            onClick={() => handleItemClick('targetReorder', '目标差返单')}
            title="点击查看目标返单推演公式"
          >
            <div className="hero-kpi-label">2. 目标返单</div>
            <div className="hero-kpi-num">{targetReorder > 0 ? `+${targetReorder.toLocaleString('zh-CN')}` : '0'}</div>
            <div className="hero-kpi-desc">月度目标差额</div>
          </div>

          <div
            className={`hero-kpi-col ${activeKey === 'safetyReorder' ? 'is-selected' : ''}`}
            onClick={() => handleItemClick('safetyReorder', '安全库存补充')}
            title="点击查看安全库存补充推演公式"
          >
            <div className="hero-kpi-label">3. 安全库存补充</div>
            <div className="hero-kpi-num">{safetyReorder > 0 ? `+${safetyReorder.toLocaleString('zh-CN')}` : '0'}</div>
            <div className="hero-kpi-desc">基准差额补充</div>
          </div>
        </div>

        {/* Hero 区域就地内嵌算式展开卡片 */}
        {pinnedFormula && activeKey && HERO_KEYS.has(activeKey) && (
          <ContextualFormulaCard
            formula={pinnedFormula}
            onClose={() => onPinFormula(null)}
            onCopy={handleCopyFormula}
            copied={copied}
          />
        )}
      </section>

      {/* ========================================================
          2. 站点库存与在途构成
          ======================================================== */}
      <section className="fluid-section">
        <div className="fluid-section-head">
          <span className="fluid-section-title">站点库存与在途构成</span>
          {useV9 ? (
            <HudStatusBadge status={inventoryStatus} variant={v9StatusVariant}>
              {inventoryStatus}
            </HudStatusBadge>
          ) : (
            <span className="section-status-tag">
              {inventoryStatus}
            </span>
          )}
        </div>

        <div className="fluid-card-body">
          <div className="fluid-grid-3">
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'available' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('available', '可用库存')}
            >
              <span className="metric-label">可用库存</span>
              <span className="metric-val">{formatNum(available)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'overseasTransit' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('overseasTransit', '海外在途')}
            >
              <span className="metric-label">海外在途</span>
              <span className="metric-val">{formatNum(overseasTransit)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'productionTransit' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('productionTransit', productionLabel)}
            >
              <span className="metric-label">{productionLabel}</span>
              {isVietnam ? (
                <span className="metric-val text-muted-foreground" title="越南暂不参与四国生产池分配">
                  —
                </span>
              ) : isCountry && !isAllocationReady ? (
                <span className="metric-val text-muted-foreground" title="四国补货快照未就绪，暂未分配本国生产数量">
                  —
                </span>
              ) : (
                <span className="metric-val-stack">
                  <span className="metric-val">{formatNum(productionTransit)}</span>
                  {isAllocationReady && sharedPoolQty > 0 && (
                    <span className="metric-sub-hint">
                      {isCountry ? `余池 ${formatNum(sharedPoolQty)}` : `含余池 ${formatNum(sharedPoolQty)}`}
                    </span>
                  )}
                </span>
              )}
            </div>
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'totalInTransit' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('totalInTransit', '在途合计')}
            >
              <span className="metric-label">在途合计</span>
              <span className="metric-val">{formatNum(totalInTransit)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'totalInventory' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('totalInventory', totalInventoryLabel)}
            >
              <span className="metric-label font-medium">{totalInventoryLabel}</span>
              <span className="metric-val font-bold text-primary">{formatNum(total)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'availableRatio' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('availableRatio', '可用库销比')}
            >
              <span className="metric-label">可用库销比</span>
              <span className="metric-val">{Number.isFinite(ratio) && ratio > 0 ? `${ratio.toFixed(2)}月` : '—'}</span>
            </div>
          </div>

          {/* 断货预警紧凑条 */}
          <div className="fluid-grid-2 pt-1 border-t border-border/40">
            <div
              className={`stockout-alert-box ${(useV9 ? (v9Decision.currentStockout || Boolean(v9Decision.firstStockoutDate)) : (stockoutDate === '已断货' || stockoutDate.startsWith('2026'))) ? '' : 'is-normal'} ${activeKey === 'stockoutDate' ? 'is-selected ring-1 ring-primary' : ''}`}
              onClick={() => handleItemClick('stockoutDate', useV9 ? '首次缺货日 (四国补货)' : '站点库存断货日')}
            >
              <span className="stockout-label">{useV9 ? '首次缺货日' : '站点库存断货'}</span>
              <strong className="stockout-val font-mono">{stockoutDate}</strong>
            </div>
            <div
              className={`stockout-alert-box is-normal ${activeKey === 'transitStockoutDate' ? 'is-selected ring-1 ring-primary' : ''}`}
              onClick={() => handleItemClick('transitStockoutDate', useV9 ? '全供给覆盖 (四国补货)' : '含在途断货日')}
            >
              <span className="stockout-label">{useV9 ? '全供给覆盖' : '含在途断货'}</span>
              <strong className="stockout-val font-mono">{transitStockoutDate}</strong>
            </div>
          </div>
        </div>

        {/* 站点库存区域就地内嵌算式展开卡片 */}
        {pinnedFormula && activeKey && INVENTORY_KEYS.has(activeKey) && (
          <ContextualFormulaCard
            formula={pinnedFormula}
            onClose={() => onPinFormula(null)}
            onCopy={handleCopyFormula}
            copied={copied}
          />
        )}
      </section>

      {/* ========================================================
          3. 动销速度与走势分析
          ======================================================== */}
      <section className="fluid-section">
        <div className="fluid-section-head">
          <span className="fluid-section-title">动销速度与走势</span>
          <span className="fluid-section-sub">
            SPU贡献: <strong className="font-mono text-foreground font-semibold">{styleSalesShareInfo.text}</strong>
          </span>
        </div>

        <div className="fluid-card-body">
          <div className="fluid-grid-6 text-center">
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'salesYesterday' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('salesYesterday', '昨日销量')}
            >
              <span className="metric-label text-[10px]">昨日销量</span>
              <span className="metric-val text-xs mt-0.5">{formatNum(salesYesterday)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'sales90d' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('sales90d', '近90天销量')}
            >
              <span className="metric-label text-[10px]">近 90 天销量</span>
              <span className="metric-val text-xs mt-0.5">{formatNum(sales90d)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'sales30d' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('sales30d', '近30天销量')}
            >
              <span className="metric-label text-[10px]">近 30 天销量</span>
              <span className="metric-val text-xs mt-0.5">{formatNum(sales30d)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'sales7d' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('sales7d', '近7天销量')}
            >
              <span className="metric-label text-[10px]">近 7 天销量</span>
              <span className="metric-val text-xs mt-0.5">{formatNum(sales7d)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'trend' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('trend', '销量变化趋势')}
            >
              <span className="metric-label text-[10px]">变化趋势</span>
              <span className="metric-val text-xs mt-0.5">
                {(() => {
                  const { text, className } = formatTrendDisplay(trend);
                  return <span className={className}>{text}</span>;
                })()}
              </span>
            </div>
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'dailySalesSafetyStock' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('dailySalesSafetyStock', useV9 ? '真实日均 (四国补货)' : '加权日均动销')}
            >
              <span className="metric-label text-[10px]">{useV9 ? '真实日均' : '日均动销(基准)'}</span>
              <span className="metric-val text-xs mt-0.5">{effectiveDailySales > 0 ? effectiveDailySales.toFixed(1) : '0.0'}</span>
            </div>
          </div>

          {effectiveMode === 'sku' && styleSalesShareInfo.totalSpu > 0 && (
            <div className="flex items-center justify-between text-[11px] pt-1 px-1 border-t border-border/40 text-muted-foreground">
              <span>本SKU近30天销量 {sales30d.toLocaleString('zh-CN')} 件</span>
              <span>SPU款号总销量 {styleSalesShareInfo.totalSpu.toLocaleString('zh-CN')} 件</span>
            </div>
          )}
        </div>

        {/* 动销速度区域就地内嵌算式展开卡片 */}
        {pinnedFormula && activeKey && SALES_KEYS.has(activeKey) && (
          <ContextualFormulaCard
            formula={pinnedFormula}
            onClose={() => onPinFormula(null)}
            onCopy={handleCopyFormula}
            copied={copied}
          />
        )}
      </section>

      {/* ========================================================
          4. 目标达成与产品定位
          ======================================================== */}
      <section className="fluid-section">
        <div className="fluid-section-head">
          <span className="fluid-section-title">目标达成与产品定位</span>
          {productPosition && productPosition !== '-' && productPosition !== '—' && (
            <PositionBadge tier={productPosition} />
          )}
        </div>

        <div className="fluid-card-body">
          <div className="fluid-grid-2">
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'currentMonthStyleTarget' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('currentMonthStyleTarget', '当月款号目标')}
            >
              <span className="metric-label">当月款号目标</span>
              <span className="metric-val">{currentMonthTarget > 0 ? formatNum(currentMonthTarget) : '—'}</span>
            </div>

            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'safetyStock' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('safetyStock', '安全库存基准')}
            >
              <span className="metric-label">安全库存基准</span>
              <span className="metric-val">{formatNum(safetyStock)}</span>
            </div>
          </div>

          {/* 异常态规范化微胶囊 (解决脏数据打印) */}
          <div className="fluid-grid-2 pt-1 border-t border-border/40">
            <div className="fluid-metric-row">
              <span className="metric-label">目标完成情况</span>
              <span className="metric-val">
                {(() => {
                  const text = String(targetCompletion || '');
                  if (text.includes('重复') || text.includes('冲突')) {
                    return (
                      <span className="semantic-warn-pill" title={text}>
                        <AlertTriangle size={10} /> 目标配置冲突
                      </span>
                    );
                  }
                  if (text.includes('数据不足') || text.includes('配比为0') || !text || text === '—') {
                    return <span className="text-muted-foreground font-mono">—</span>;
                  }
                  return text;
                })()}
              </span>
            </div>

            <div className="fluid-metric-row">
              <span className="metric-label">目标判断</span>
              <span className="metric-val">
                {(() => {
                  const text = String(targetJudgment || '');
                  if (text.includes('重复') || text.includes('冲突')) {
                    return (
                      <span className="semantic-warn-pill" title={text}>
                        <AlertTriangle size={10} /> 目标记录重复
                      </span>
                    );
                  }
                  if (text.includes('数据不足') || text.includes('配比为0') || !text || text === '—') {
                    return <span className="text-muted-foreground font-mono">—</span>;
                  }
                  return text;
                })()}
              </span>
            </div>
          </div>
        </div>

        {/* 目标区域就地内嵌算式展开卡片 */}
        {pinnedFormula && activeKey && TARGET_KEYS.has(activeKey) && (
          <ContextualFormulaCard
            formula={pinnedFormula}
            onClose={() => onPinFormula(null)}
            onCopy={handleCopyFormula}
            copied={copied}
          />
        )}
      </section>

      {/* ========================================================
          5. 供需平衡与健康度评估
          ======================================================== */}
      <section className="fluid-section">
        <div className="fluid-section-head">
          <span className="fluid-section-title">供需平衡与健康覆盖</span>
          <span
            className={`font-mono text-xs font-semibold cursor-pointer ${activeKey === 'gapQuantity' ? 'text-primary underline' : ''}`}
            onClick={() => handleItemClick('gapQuantity', '供需平衡缺口')}
            title="点击查看供需缺口推导"
          >
            {(() => {
              const targetQty = Math.round(target * dailySales * 30);
              const gap = total - targetQty;
              if (gap < 0) return <span className="text-destructive font-medium">{gap.toLocaleString('zh-CN')} 件 (缺口)</span>;
              if (gap > 0) return <span className="text-success font-medium">+{gap.toLocaleString('zh-CN')} 件 (超储)</span>;
              return <span className="text-muted-foreground">0 件 (平衡)</span>;
            })()}
          </span>
        </div>

        <div className="fluid-card-body">
          <div className="fluid-grid-3 text-center">
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'coverageDays' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('coverageDays', '库存覆盖天数')}
            >
              <span className="metric-label text-[10px]">现有库存覆盖</span>
              <span className="metric-val font-semibold text-xs mt-0.5">
                {dailySales > 0 ? `${Math.round(total / dailySales)} 天` : '—'}
              </span>
            </div>

            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'safetyDays' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('safetyDays', '安全库存覆盖')}
            >
              <span className="metric-label text-[10px]">安全基准覆盖</span>
              <span className="metric-val font-semibold text-xs mt-0.5">
                {dailySales > 0 ? `${Math.round(safetyStock / dailySales)} 天` : '—'}
              </span>
            </div>

            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'targetPlanningCycle' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('targetPlanningCycle', '目标备货周期')}
            >
              <span className="metric-label text-[10px]">目标备货周期</span>
              <span className="metric-val font-semibold text-xs mt-0.5">{Math.round(target * 30)} 天</span>
            </div>
          </div>
        </div>

        {/* 供需平衡区域就地内嵌算式展开卡片 */}
        {pinnedFormula && activeKey && COVERAGE_KEYS.has(activeKey) && (
          <ContextualFormulaCard
            formula={pinnedFormula}
            onClose={() => onPinFormula(null)}
            onCopy={handleCopyFormula}
            copied={copied}
          />
        )}
      </section>

      {/* ========================================================
          6. 5国供需分布速览
          ======================================================== */}
      <section className="fluid-section">
        <div className="fluid-section-head">
          <span className="fluid-section-title">5国供需分布速览</span>
          <span className="fluid-section-sub">可用 / 在途 / 30天销</span>
        </div>

        <div className="five-country-fluid-grid">
          {[
            { scope: 'thai', label: '泰国', availKey: 'thaiAvailableStock', transitKey: INVENTORY_SCOPE_FIELDS.thai.overseasTransit, legacyTransitKey: 'thaiInTransitStock', saleKey: 'thailand30dSale' },
            { scope: 'philippines', label: '菲律宾', availKey: 'philippinesAvailableStock', transitKey: INVENTORY_SCOPE_FIELDS.philippines.overseasTransit, legacyTransitKey: 'philippinesInTransitStock', saleKey: 'philippines30dSales' },
            { scope: 'indonesia', label: '印尼', availKey: 'idAvailableStock', transitKey: INVENTORY_SCOPE_FIELDS.indonesia.overseasTransit, legacyTransitKey: 'idInTransitStock', saleKey: 'id30dSalesVolume' },
            { scope: 'malaysia', label: '马来', availKey: 'malaysiaAvailableStock', transitKey: INVENTORY_SCOPE_FIELDS.malaysia.overseasTransit, legacyTransitKey: 'malaysiaInTransitStock', saleKey: 'malaysia30dSales' },
            { scope: 'vietnam', label: '越南', availKey: 'vietnamAvailableStock', transitKey: INVENTORY_SCOPE_FIELDS.vietnam.overseasTransit, legacyTransitKey: 'vietnamOverseasInTransit', saleKey: 'vietnam30dSales' },
          ].map((c) => {
            const avail = Number(cells[c.availKey]) || 0;
            const transit = Number(cells[c.transitKey] ?? cells[c.legacyTransitKey]) || 0;
            const sale = Number(cells[c.saleKey]) || 0;
            const cRatio = sale > 0 ? (avail / sale).toFixed(1) : (avail > 0 ? '充足' : '0.0');
            const isCur = countryScope === c.scope;

            return (
              <div
                key={c.scope}
                className={`country-micro-card ${isCur ? 'is-current' : ''}`}
                title={`${c.label}: 可用 ${avail.toLocaleString('zh-CN')}, 在途 ${transit.toLocaleString('zh-CN')}, 30天销 ${sale.toLocaleString('zh-CN')}, 库销比 ${cRatio}月`}
              >
                <div className="country-micro-head">
                  <span className="country-micro-name">{c.label}</span>
                  <span className="country-micro-ratio">{cRatio}月</span>
                </div>
                <div className="country-micro-stats">
                  <div className="country-stat-row">
                    <span className="stat-dim">存</span>
                    <span className="stat-num">{avail.toLocaleString('zh-CN')}</span>
                  </div>
                  <div className="country-stat-row">
                    <span className="stat-dim">途</span>
                    <span className="stat-num">{transit.toLocaleString('zh-CN')}</span>
                  </div>
                  <div className="country-stat-row">
                    <span className="stat-dim">销</span>
                    <span className="stat-num">{sale.toLocaleString('zh-CN')}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

export default SkuDecisionSectionCards;
