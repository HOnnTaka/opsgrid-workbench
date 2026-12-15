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
import { useState, useMemo, useEffect, useRef } from 'react';
import {
  AlertTriangle,
} from 'lucide-react';
import type { DecisionRowV2 } from '@shared/daily-inventory-v2';
import { useLocale } from '@/i18n';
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
  const { locale, isEn, t, tf, td, tc, nf } = useLocale();
  const [copied, setCopied] = useState(false);

  const formatNum = (raw: unknown): string => {
    if (raw === undefined || raw === null || raw === '') return '—';
    const num = Number(raw);
    if (!Number.isFinite(num)) return String(raw);
    return Number.isInteger(num)
      ? nf(num)
      : nf(num, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };

  // 构造决策模型
  const model = useMemo(() => {
    return createSkuDecisionModel({
      item,
      rows,
      countryScope,
      configs,
      decisionRow,
    });
  }, [item, rows, countryScope, configs, decisionRow, locale]);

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
  const countryDisplayName = country ? tc(country.name) : '';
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
  const displayProductionLabel = td(productionLabel);
  const displayTotalInventoryLabel = td(totalInventoryLabel);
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

  const rawCellStockoutDate = String(cells[rawStockoutKey] || valueFor({ key: rawStockoutKey, label: '站点库存断货日', type: 'text' }) || '');
  const rawCellTransitStockoutDate = String(cells[rawTransitStockoutKey] || valueFor({ key: rawTransitStockoutKey, label: '含在途可能断货日', type: 'text' }) || '');
  const inventoryStatus = useV9
    ? v9Decision.primaryStatus
    : String(valueFor({ key: isCountry ? (scopeFields.inventoryStatus || 'inventoryStatus') : 'inventoryStatus', label: '库存情况', type: 'text' }) || '充足');

  let stockoutDate = rawCellStockoutDate;
  let transitStockoutDate = rawCellTransitStockoutDate;
  let isStockoutAlertBox = false;

  // 推演补全断货日
  if (useV9) {
    isStockoutAlertBox = v9Decision.currentStockout || Boolean(v9Decision.firstStockoutDate);
    stockoutDate = v9Decision.currentStockout
      ? t('已缺货', 'Out of Stock')
      : v9Decision.firstStockoutDate
        ? v9Decision.firstStockoutDate
        : v9Decision.riskStatus === 'ELIMINATED'
          ? t('已淘汰', 'Discontinued')
          : v9Decision.riskStatus === 'HOLD'
            ? t('特殊封存', 'On Hold')
            : v9Decision.riskStatus === 'NO_SALES'
              ? t('无销量', 'No Sales')
              : v9Decision.riskStatus === 'UNCLASSIFIED'
                ? t('无定位', 'Untiered')
                : t('不断货', 'No Stockout');
    transitStockoutDate =
      v9Decision.fullCoverageDays !== null
        ? tf('{days} 天', '{days} d', { days: nf(v9Decision.fullCoverageDays) })
        : v9Decision.shippingCoverageDays !== null
          ? tf('发货 {days} 天', 'Ship {days} d', { days: nf(v9Decision.shippingCoverageDays) })
          : t('不可判', 'Undetermined');
  } else {
    if (!stockoutDate || stockoutDate === '—' || stockoutDate === 'undefined' || stockoutDate === 'null') {
      if (available > 0 && dailySales > 0) {
        const days = Math.round(available / dailySales);
        const baseDate = String(cells.dataDate || cells.snapshotDate || '2026-08-24');
        stockoutDate = dayjs(baseDate).add(days, 'day').format('YYYY-MM-DD');
        isStockoutAlertBox = stockoutDate.startsWith('2026');
      } else if (available <= 0) {
        isStockoutAlertBox = true;
        stockoutDate = t('已断货', 'Stockout');
      } else {
        stockoutDate = t('> 180天', '> 180d');
      }
    } else {
      isStockoutAlertBox = stockoutDate === '已断货' || stockoutDate.startsWith('2026');
      stockoutDate = td(stockoutDate);
    }

    if (!transitStockoutDate || transitStockoutDate === '—' || transitStockoutDate === 'undefined' || transitStockoutDate === 'null') {
      const totalAvailInTransit = available + totalInTransit;
      if (totalAvailInTransit > 0 && dailySales > 0) {
        const days = Math.round(totalAvailInTransit / dailySales);
        const baseDate = String(cells.dataDate || cells.snapshotDate || '2026-08-24');
        transitStockoutDate = dayjs(baseDate).add(days, 'day').format('YYYY-MM-DD');
      } else if (totalAvailInTransit <= 0) {
        transitStockoutDate = t('已断货', 'Stockout');
      } else {
        transitStockoutDate = t('> 180天', '> 180d');
      }
    } else {
      transitStockoutDate = td(transitStockoutDate);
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
    const unitPcs = t('件', 'pcs');
    // 辅助：提取 5 国拆解
    const getBreakdown = (thKey: string, phKey: string, idKey: string, myKey: string, vnKey?: string, unit = unitPcs) => {
      const th = Number(cells[thKey]) || 0;
      const ph = Number(cells[phKey]) || 0;
      const id = Number(cells[idKey]) || 0;
      const my = Number(cells[myKey]) || 0;
      const vn = vnKey ? (Number(cells[vnKey]) || 0) : 0;
      const totalSum = th + ph + id + my + vn;
      const items: BreakdownItem[] = [
        { countryName: tc('泰国'), countryCode: 'TH', value: th, unit, percentage: totalSum > 0 ? (th / totalSum) * 100 : 0 },
        { countryName: tc('菲律宾'), countryCode: 'PH', value: ph, unit, percentage: totalSum > 0 ? (ph / totalSum) * 100 : 0 },
        { countryName: tc('印尼'), countryCode: 'ID', value: id, unit, percentage: totalSum > 0 ? (id / totalSum) * 100 : 0 },
        { countryName: tc('马来西亚'), countryCode: 'MY', value: my, unit, percentage: totalSum > 0 ? (my / totalSum) * 100 : 0 },
      ];
      if (vnKey) {
        items.push({ countryName: tc('越南'), countryCode: 'VN', value: vn, unit, percentage: totalSum > 0 ? (vn / totalSum) * 100 : 0 });
      }
      return { items, totalSum };
    };

    // 1. 可用库存
    if (fieldKey === 'available') {
      if (!isCountry) {
        const { items, totalSum } = getBreakdown('thaiAvailableStock', 'philippinesAvailableStock', 'idAvailableStock', 'malaysiaAvailableStock', 'vietnamAvailableStock');
        return {
          fieldKey,
          fullLabel: t('可用库存 (5国汇总)', 'Available Stock (5-Site Total)'),
          cardKind: 'breakdown',
          desc: t('各站点海外仓 WMS 实际可供直接销售出库的现货实物库存加总。', 'Total physical on-hand stock across all overseas WMS warehouses ready for order fulfillment.'),
          breakdownItems: items,
          breakdownTotal: available || totalSum,
          source: t('各站点 WMS 实时库存', 'Real-time WMS Stock Across Sites'),
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: tf('{country}站点 可用库存', '{country} Available Stock', { country: countryDisplayName }),
        cardKind: 'fact',
        desc: tf('{country}站点当前海外仓实际可供销售扣减的实物现货数量。', 'Physical sellable stock currently available in {country} overseas warehouse.', { country: countryDisplayName }),
        factValue: tf('{val} 件', '{val} pcs', { val: formatNum(available) }),
        source: t('站点海外仓 WMS 实时库存', 'Site Overseas WMS Real-Time Stock'),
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
          fullLabel: t('海外在途 (5国汇总)', 'Overseas Transit (5-Site Total)'),
          cardKind: 'breakdown',
          desc: t('海外在途总量（包含 TMS 物流在途及工厂待发货占用数：总的海外在途 = tms在途 + 待发货）。', 'Total overseas in-transit inventory (TMS logistics transit + factory pending dispatch: Total Overseas Transit = TMS In-Transit + Pending Dispatch).'),
          breakdownItems: items,
          breakdownTotal: overseasTransit || totalSum,
          source: t('表2海外在途（TMS已发货在途 + 待发货占用）', 'Table 2 Overseas Transit (TMS Shipped + Pending Dispatch)'),
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: tf('{country}站点 海外在途', '{country} Overseas Transit', { country: countryDisplayName }),
        cardKind: 'fact',
        desc: tf('发往{country}站点的海外在途库存（总的海外在途 = tms在途 + 待发货）。', 'Overseas in-transit inventory bound for {country} (Total Overseas Transit = TMS In-Transit + Pending Dispatch).', { country: countryDisplayName }),
        factValue: tf('{val} 件', '{val} pcs', { val: formatNum(overseasTransit) }),
        source: t('表2海外在途（TMS物流单 + 待发货占用）', 'Table 2 Overseas Transit (TMS Waybills + Pending Dispatch)'),
        isPinned: true,
      };
    }

    // 3. 采购生产 / 分到生产
    if (fieldKey === 'productionTransit') {
      if (!isCountry) {
        if (!isAllocationReady) {
          return {
            fieldKey,
            fullLabel: t('采购生产 (生产池全量)', 'Production Pool (Full Pool)'),
            cardKind: 'fact',
            desc: t('表5A采购生产池总量；当前四国补货分货尚未就绪，暂不拆分为四国已分与共享余池。', 'Table 5A total procurement/production pool. 4-country allocation is not ready yet, so split into allocated vs. shared pool is unavailable.'),
            factValue: tf('{val} 件', '{val} pcs', { val: formatNum(productionTransit) }),
            source: t('表5A采购生产（四国补货快照未就绪）', 'Table 5A Production (4-Country Snapshot Not Ready)'),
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
          countryName: tc(entry.name),
          countryCode: entry.code,
          value: readFourCountryProductionAllocation(cells, entry.code) ?? 0,
        }));
        const allocatedTotal = countryValues.reduce((sum, entry) => sum + entry.value, 0);
        const poolTotal = productionTransit || (allocatedTotal + sharedPoolQty);
        const sharedPool = sharedPoolQty;
        const breakdownItems: BreakdownItem[] = [
          ...countryValues.map((entry) => ({
            ...entry,
            unit: unitPcs,
            percentage: poolTotal > 0 ? (entry.value / poolTotal) * 100 : 0,
          })),
          ...(sharedPool > 0
            ? [{
                countryName: t('共享余池', 'Shared Pool'),
                countryCode: 'POOL',
                value: sharedPool,
                unit: unitPcs,
                percentage: poolTotal > 0 ? (sharedPool / poolTotal) * 100 : 0,
              }]
            : []),
        ];
        return {
          fieldKey,
          fullLabel: t('采购生产 (生产池全量)', 'Production Pool (Full Pool)'),
          cardKind: 'breakdown',
          breakdownLabel: t('【四国已分 + 共享余池】', '[4-Country Allocated + Shared Pool]'),
          desc: t('表5A采购生产池总量 = 四国预测分货合计 + 共享余池（尚未分配给任何国家的余量）。', 'Table 5A total production pool = Sum of 4-country forecast allocations + Shared Pool (unallocated remainder).'),
          breakdownItems,
          breakdownTotal: poolTotal,
          source: t('表5A采购生产 × 四国补货分货结果', 'Table 5A Production × 4-Country Allocation'),
          isPinned: true,
        };
      }
      if (isVietnam) {
        return {
          fieldKey,
          fullLabel: t('越南站点 分到生产', 'Vietnam Allocated Production'),
          cardKind: 'fact',
          desc: t('越南站点第一阶段暂不参与四国生产池分货，生产库存按 0 计。', 'Vietnam is excluded from Phase-1 4-country production pool allocation; production stock is counted as 0.'),
          factValue: t('—（暂不参与）', '— (Excluded)'),
          source: t('四国补货分货规则（越南第一阶段隔离）', '4-Country Allocation Rule (Vietnam Phase-1 Isolation)'),
          isPinned: true,
        };
      }
      if (!isAllocationReady) {
        return {
          fieldKey,
          fullLabel: tf('{country}站点 分到生产 (未就绪)', '{country} Allocated Production (Not Ready)', { country: countryDisplayName }),
          cardKind: 'fact',
          desc: tf('四国补货快照未就绪，暂未分配{country}站点生产数量；旧版生产在途字段不再作为回退展示。', '4-country snapshot not ready; no production qty allocated to {country}. Legacy production transit field is no longer used as fallback.', { country: countryDisplayName }),
          factValue: poolProductionTotal > 0
            ? tf('—（全池采购生产 {val} 件）', '— (Full Pool {val} pcs)', { val: formatNum(poolProductionTotal) })
            : t('—（快照未就绪）', '— (Snapshot Not Ready)'),
          source: t('四国补货快照（未就绪）', '4-Country Snapshot (Not Ready)'),
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: tf('{country}站点 分到生产 (预测分货)', '{country} Allocated Production (Forecast)', { country: countryDisplayName }),
        cardKind: 'math',
        desc: tf('表5A采购生产池由四国共享，此处展示同快照四国补货算法按缺口预测分配给{country}的数量；共享余池不计入任何单国。', 'Table 5A production pool is shared across 4 countries. Shows forecast qty allocated to {country} by the same snapshot; shared remainder is excluded from single sites.', { country: countryDisplayName }),
        formula: tf('{country}分到生产 = 同快照四国补货预测分货（{country}）', '{country} Allocated Prod = Same-Snapshot 4-Country Forecast Allocation ({country})', { country: countryDisplayName }),
        steps: tf('生产池全量 {pool} 件 · 本国分到 {alloc} 件 · 四国已分合计 {allAlloc} 件 · 共享余池 {shared} 件', 'Full Pool {pool} pcs · Site {alloc} pcs · 4-Site Alloc {allAlloc} pcs · Shared Pool {shared} pcs', {
          pool: formatNum(poolProductionTotal),
          alloc: formatNum(effectiveProductionTransit),
          allAlloc: formatNum(fourCountryAllocatedSum),
          shared: formatNum(sharedPoolQty),
        }),
        resultBadge: tf('{val} 件', '{val} pcs', { val: formatNum(effectiveProductionTransit) }),
        source: t('表5A采购生产 × 四国补货分货结果', 'Table 5A Production × 4-Country Allocation'),
        isPinned: true,
      };
    }

    // 4. 在途合计
    if (fieldKey === 'totalInTransit') {
      return {
        fieldKey,
        fullLabel: !isCountry
          ? t('在途合计 (海外在途 + 采购生产)', 'Total In-Transit (Overseas + Production)')
          : isVietnam
            ? t('越南 在途合计 (仅海外在途)', 'Vietnam Total In-Transit (Overseas Only)')
            : tf('{country} 在途合计 (海外在途 + 分到生产)', '{country} Total In-Transit (Overseas + Allocated Prod)', { country: countryDisplayName }),
        cardKind: 'math',
        desc: !isCountry
          ? t('供应链全链路上所有尚未进入海外仓可售状态的在途资产总和。', 'Sum of all supply-chain in-transit inventory not yet sellable in overseas warehouses.')
          : isVietnam
            ? t('越南站点暂不参与四国生产池分配，在途仅计海外在途。', 'Vietnam is excluded from 4-country production pool allocation; only overseas transit is counted.')
            : !isAllocationReady
              ? tf('{country}站点尚未进入海外仓的供给合计（当前四国补货快照未就绪，暂未分配本国生产数量）。', 'Total supply not yet in {country} overseas warehouse (4-country snapshot not ready; site production allocation unavailable).', { country: countryDisplayName })
              : tf('{country}站点尚未进入海外仓的供给合计（含海外在途与四国补货分到生产）。', 'Total supply not yet in {country} overseas warehouse (overseas transit + 4-country allocated production).', { country: countryDisplayName }),
        formula: !isCountry
          ? t('在途合计 = 海外在途 + 采购生产（全池）', 'Total In-Transit = Overseas Transit + Production Pool (Full Pool)')
          : isVietnam
            ? t('在途合计 = 海外在途', 'Total In-Transit = Overseas Transit')
            : t('在途合计 = 海外在途 + 分到生产', 'Total In-Transit = Overseas Transit + Allocated Production'),
        steps: isVietnam
          ? tf('{val} (海外在途)', '{val} (Overseas)', { val: formatNum(overseasTransit) })
          : isCountry && !isAllocationReady
            ? tf('{val} (海外在途) + — (分到生产未就绪，按 0 计)', '{val} (Overseas) + — (Allocation not ready, 0)', { val: formatNum(overseasTransit) })
            : tf('{overseas} (海外在途) + {prod} ({prodLabel})', '{overseas} (Overseas) + {prod} ({prodLabel})', {
                overseas: formatNum(overseasTransit),
                prod: formatNum(effectiveProductionTransit),
                prodLabel: displayProductionLabel,
              }),
        resultBadge: tf('{val} 件', '{val} pcs', { val: formatNum(totalInTransit) }),
        source: t('TMS物流与四国补货生产聚合', 'TMS Logistics & 4-Country Production Aggregation'),
        isPinned: true,
      };
    }

    // 5. 全链总库存 / 站点总库存
    if (fieldKey === 'totalInventory') {
      return {
        fieldKey,
        fullLabel: !isCountry
          ? t('全链总库存 (可用 + 海外在途 + 采购生产全池)', 'Full-Chain Inventory (Avail + Overseas + Full Prod Pool)')
          : isVietnam
            ? t('越南 站点总库存 (可用 + 海外在途)', 'Vietnam Site Inventory (Avail + Overseas Transit)')
            : tf('{country} 站点总库存 (可用 + 海外在途 + 分到生产)', '{country} Site Inventory (Avail + Overseas + Allocated Prod)', { country: countryDisplayName }),
        cardKind: 'math',
        desc: !isCountry
          ? t('全链路已拥有及已锁定的实物与在途总资产（采购生产含四国已分与共享余池）。', 'Total end-to-end physical and committed in-transit stock (production pool includes 4-country allocated + shared remainder).')
          : isVietnam
            ? t('越南站点当前可用与海外在途总资产（第一阶段暂不参与四国生产池分配）。', 'Total available and overseas in-transit inventory for Vietnam (Phase-1 isolated from 4-country production pool).')
            : tf('{country}站点可动用供给总资产（分到生产取自同快照四国补货分配，不含共享余池）。', 'Total usable supply for {country} (allocated production from same snapshot, excluding shared remainder pool).', { country: countryDisplayName }),
        formula: !isCountry
          ? t('全链总库存 = 站点可用库存 + 海外在途 + 采购生产（全池）', 'Full-Chain Inventory = Available + Overseas Transit + Production Pool')
          : isVietnam
            ? t('站点总库存 = 可用库存 + 海外在途', 'Site Inventory = Available + Overseas Transit')
            : t('站点总库存 = 可用库存 + 海外在途 + 分到生产', 'Site Inventory = Available + Overseas Transit + Allocated Prod'),
        steps: !isCountry
          ? (isAllocationReady && sharedPoolQty > 0
              ? tf('{avail} (可用) + {overseas} (海外) + {prod} (采购生产，含余池 {pool})', '{avail} (Avail) + {overseas} (Overseas) + {prod} (Production, incl. Pool {pool})', {
                  avail: formatNum(available),
                  overseas: formatNum(overseasTransit),
                  prod: formatNum(productionTransit),
                  pool: formatNum(sharedPoolQty),
                })
              : tf('{avail} (可用) + {overseas} (海外) + {prod} (采购生产)', '{avail} (Avail) + {overseas} (Overseas) + {prod} (Production)', {
                  avail: formatNum(available),
                  overseas: formatNum(overseasTransit),
                  prod: formatNum(productionTransit),
                }))
          : isVietnam
            ? tf('{avail} (可用) + {overseas} (海外)', '{avail} (Avail) + {overseas} (Overseas)', {
                avail: formatNum(available),
                overseas: formatNum(overseasTransit),
              })
            : !isAllocationReady
              ? tf('{avail} (可用) + {overseas} (海外)（分到生产未就绪，按 0 计）', '{avail} (Avail) + {overseas} (Overseas) (Allocation not ready, 0)', {
                  avail: formatNum(available),
                  overseas: formatNum(overseasTransit),
                })
              : (sharedPoolQty > 0
                  ? tf('{avail} (可用) + {overseas} (海外) + {prod} (分到生产)；另有共享余池 {pool} 件未计入单国', '{avail} (Avail) + {overseas} (Overseas) + {prod} (Allocated); Shared Pool {pool} pcs excluded', {
                      avail: formatNum(available),
                      overseas: formatNum(overseasTransit),
                      prod: formatNum(effectiveProductionTransit),
                      pool: formatNum(sharedPoolQty),
                    })
                  : tf('{avail} (可用) + {overseas} (海外) + {prod} (分到生产)', '{avail} (Avail) + {overseas} (Overseas) + {prod} (Allocated)', {
                      avail: formatNum(available),
                      overseas: formatNum(overseasTransit),
                      prod: formatNum(effectiveProductionTransit),
                    })),
        resultBadge: tf('{val} 件', '{val} pcs', { val: formatNum(total) }),
        source: t('全链库存聚合计算', 'Full-Chain Inventory Aggregation'),
        isPinned: true,
      };
    }

    // 6. 可用库销比
    if (fieldKey === 'availableRatio') {
      return {
        fieldKey,
        fullLabel: t('可用库销比 (海外仓现货支撑度)', 'Available Stock-to-Sales Ratio (On-Hand Months)'),
        cardKind: 'math',
        desc: t('衡量仅依靠当前海外仓现货实物库存可以支撑的销售月数。', 'Months of sales supported solely by current overseas warehouse on-hand stock.'),
        formula: t('可用库销比 = 站点可用库存 ÷ 近30天销量', 'Available Ratio = Available Stock ÷ 30D Sales'),
        steps: sales30d > 0 ? `${formatNum(available)} ÷ ${formatNum(sales30d)}` : t('近30天销量为 0', '30D sales is 0'),
        resultBadge: sales30d > 0 ? tf('{val} 月', '{val} mo', { val: (ratio || 0).toFixed(2) }) : '—',
        source: t('WMS可用库存与30天销售聚合', 'WMS Available Stock & 30D Sales'),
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
          ? (isCountry
              ? tf('{country} 建议下单总量 (四国补货)', '{country} Recommended Order Qty (4-Country)', { country: countryDisplayName })
              : t('建议下单总量 (四国汇总)', 'Recommended Order Qty (4-Country Total)'))
          : isCountry
            ? (isSalesSpecific
                ? tf('{country} 销量动销返单', '{country} Sales-Driven Reorder', { country: countryDisplayName })
                : tf('{country} 建议返单量', '{country} Recommended Reorder', { country: countryDisplayName }))
            : (isSalesSpecific ? t('销量动销返单 (全链汇总)', 'Sales-Driven Reorder (Full Chain)') : t('建议返单总量 (全链汇总)', 'Recommended Reorder Qty (Full Chain)')),
        cardKind: 'math',
        desc: (info.desc ? td(info.desc) : '') || (isCountry
          ? tf('基于{country}可用与海外在途库存以及国家周转天数计算返单缺口。', 'Calculates reorder gap from {country} available + overseas transit stock and target turnover days.', { country: countryDisplayName })
          : t('基于四国周转天数缺口与采购生产合并计算，并按20件向上取整。', 'Combines 4-country turnover-day gaps with production pool, rounded up to multiples of 20 pcs.')),
        formula: (info.formula ? td(info.formula) : '') || (isCountry
          ? t('返单缺口 = (可用库存 + 海外在途) − 加权日均销量 × 国家周转天数', 'Reorder Gap = (Available + Overseas Transit) − Weighted Daily Sales × Country Turnover Days')
          : t('汇总返单量 = IF(采购生产 + Σ四站缺口 ≥ 0, 0, CEILING(|采购生产 + Σ四站缺口|, 20))', 'Total Reorder = IF(Production + Σ4-Site Gaps ≥ 0, 0, CEILING(|Production + Σ4-Site Gaps|, 20))')),
        steps: (info.steps ? td(info.steps) : '') || tf('建议下单: {val} 件', 'Recommended Order: {val} pcs', { val: formatNum(effectiveOrder) }),
        resultBadge: tf('{val} 件', '{val} pcs', { val: formatNum(effectiveOrder) }),
        source: (info.source ? td(info.source) : '') || t('PMC 动销返单决策模型 (在线库销表口径)', 'PMC Sales-Velocity Reorder Model (Sheet Rules)'),
        ruleVersion: info.ruleVersion ? td(info.ruleVersion) : undefined,
        missingReason: info.missingReason ? td(info.missingReason) : undefined,
        isPinned: true,
      };
    }

    // 8. 目标差返单
    if (fieldKey === 'targetReorder') {
      const info = formulaFor({ key: isCountry ? 'targetDifference' : 'targetInventoryDifference', label: '目标差返单', type: 'number' });
      return {
        fieldKey,
        fullLabel: isCountry
          ? tf('{country} 目标差返单', '{country} Target-Gap Reorder', { country: countryDisplayName })
          : t('目标差返单 (全链汇总)', 'Target-Gap Reorder (Full Chain)'),
        cardKind: 'math',
        desc: (info.desc ? td(info.desc) : '') || t('基于商品企划当月款号销售目标与现有库存的差额补货量。', 'Replenishment quantity based on the gap between monthly merchandise planning style target and current stock.'),
        formula: (info.formula ? td(info.formula) : '') || (isCountry
          ? t('单国目标库存差值 = 当前总库存 − 近三月目标（负数表示库存低于目标需补货）', 'Site Target Gap = Total Stock − Near-3M Target (negative indicates replenishment needed)')
          : t('汇总目标库存差值 = Σ四站（当前总库存 − 近三月目标）', 'Total Target Gap = Σ4 Sites (Total Stock − Near-3M Target)')),
        steps: (info.steps ? td(info.steps) : '') || (targetReorder > 0
          ? tf('当前目标差额: {val} 件', 'Current target shortfall: {val} pcs', { val: formatNum(targetReorder) })
          : t('库存已满足目标，无需因目标返单', 'Inventory meets target; no target-gap reorder needed')),
        resultBadge: tf('{val} 件', '{val} pcs', { val: formatNum(targetReorder) }),
        source: (info.source ? td(info.source) : '') || t('商品企划月度目标与库存差额 (在线库销表口径)', 'Merchandise Monthly Target & Inventory Variance'),
        ruleVersion: info.ruleVersion ? td(info.ruleVersion) : undefined,
        missingReason: info.missingReason ? td(info.missingReason) : undefined,
        isPinned: true,
      };
    }

    // 10. 安全库存补充
    if (fieldKey === 'safetyReorder') {
      return {
        fieldKey,
        fullLabel: t('安全库存补充', 'Safety Stock Top-Up'),
        cardKind: 'math',
        desc: t('保障供应链不断货的最低安全库存基准与全链库存的差额补充。', 'Top-up needed when total chain stock falls below minimum safety stock baseline.'),
        formula: t('安全库存补充 = max(0, 安全库存基准 − 全链总库存)', 'Safety Top-Up = max(0, Safety Baseline − Total Chain Inventory)'),
        steps: `max(0, ${formatNum(safetyStock)} − ${formatNum(total)})`,
        resultBadge: tf('{val} 件', '{val} pcs', { val: formatNum(safetyReorder) }),
        source: t('安全库存基准算法', 'Safety Stock Baseline Formula'),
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
          fullLabel: t('昨日销量 (5国汇总)', 'Yesterday Sales (5-Site Total)'),
          cardKind: 'breakdown',
          desc: t('昨日 1 个自然日内实际产生的出库销售总件数，反映最新即时动销。', 'Actual outbound sales units yesterday across all sites, reflecting immediate demand.'),
          breakdownItems: items,
          breakdownTotal: salesYesterday || totalSum,
          source: t('各站点电商销售系统', 'E-Commerce Sales Systems Across Sites'),
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: tf('{country} 昨日销量', '{country} Yesterday Sales', { country: countryDisplayName }),
        cardKind: 'fact',
        desc: tf('{country}站点昨日 1 个自然日内出库销售件数。', 'Outbound sales units yesterday in {country}.', { country: countryDisplayName }),
        factValue: tf('{val} 件', '{val} pcs', { val: formatNum(salesYesterday) }),
        source: t('站点电商交易订单', 'Site E-Commerce Orders'),
        isPinned: true,
      };
    }

    // 10.5 近90天销量
    if (fieldKey === 'sales90d') {
      if (!isCountry) {
        const { items, totalSum } = getBreakdown('thailand90dSale', 'philippines90dSales', 'id90dSalesVolume', 'malaysia90dSales', 'vietnam90dSales');
        return {
          fieldKey,
          fullLabel: t('近90天销量 (5国汇总)', '90D Sales (5-Site Total)'),
          cardKind: 'breakdown',
          desc: t('过去 90 个自然日内累计出库销售总件数，作为季度长期动销基准。', 'Cumulative outbound sales over the last 90 days, used as a quarterly demand baseline.'),
          breakdownItems: items,
          breakdownTotal: sales90d || totalSum,
          source: t('各站点电商销售系统', 'E-Commerce Sales Systems Across Sites'),
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: tf('{country} 近90天销量', '{country} 90D Sales', { country: countryDisplayName }),
        cardKind: 'fact',
        desc: tf('{country}站点过去 90 个自然日内累计出库销售件数。', 'Cumulative outbound sales over the last 90 days in {country}.', { country: countryDisplayName }),
        factValue: tf('{val} 件', '{val} pcs', { val: formatNum(sales90d) }),
        source: t('站点电商交易订单', 'Site E-Commerce Orders'),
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
          fullLabel: t('近7天销量 (5国汇总)', '7D Sales (5-Site Total)'),
          cardKind: 'breakdown',
          desc: t('过去 7 个自然日内实际产生的成交出库总件数，反映短期爆发力。', 'Cumulative outbound sales over the last 7 days, capturing short-term demand spikes.'),
          breakdownItems: items,
          breakdownTotal: sales7d || totalSum,
          source: t('各站点电商销售系统', 'E-Commerce Sales Systems Across Sites'),
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: tf('{country} 近7天销量', '{country} 7D Sales', { country: countryDisplayName }),
        cardKind: 'fact',
        desc: tf('{country}站点过去 7 个自然日内累计出库销售件数。', 'Cumulative outbound sales over the last 7 days in {country}.', { country: countryDisplayName }),
        factValue: tf('{val} 件', '{val} pcs', { val: formatNum(sales7d) }),
        source: t('站点电商交易订单', 'Site E-Commerce Orders'),
        isPinned: true,
      };
    }

    // 12. 近30天销量
    if (fieldKey === 'sales30d') {
      if (!isCountry) {
        const { items, totalSum } = getBreakdown('thailand30dSale', 'philippines30dSales', 'id30dSalesVolume', 'malaysia30dSales', 'vietnam30dSales');
        return {
          fieldKey,
          fullLabel: t('近30天销量 (5国汇总)', '30D Sales (5-Site Total)'),
          cardKind: 'breakdown',
          desc: t('过去 30 个自然日内累计出库销售件数，作为月化动销基准。', 'Cumulative outbound sales over the last 30 days, serving as the monthly demand baseline.'),
          breakdownItems: items,
          breakdownTotal: sales30d || totalSum,
          source: t('各站点电商销售系统', 'E-Commerce Sales Systems Across Sites'),
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: tf('{country} 近30天销量', '{country} 30D Sales', { country: countryDisplayName }),
        cardKind: 'fact',
        desc: tf('{country}站点过去 30 个自然日内累计出库销售件数。', 'Cumulative outbound sales over the last 30 days in {country}.', { country: countryDisplayName }),
        factValue: tf('{val} 件', '{val} pcs', { val: formatNum(sales30d) }),
        source: t('站点电商交易订单', 'Site E-Commerce Orders'),
        isPinned: true,
      };
    }

    // 13. 变化趋势
    if (fieldKey === 'trend') {
      const isEligible = sales7d >= 10 && sales30d > 0;
      return {
        fieldKey,
        fullLabel: t('销量变化趋势', 'Sales Velocity Trend'),
        cardKind: 'math',
        desc: t('将近7天短期爆发速度折算为月化速度，与过去30天基准对比的增速。', 'Annualizes/monthly-scales 7-day sales velocity and compares growth against the 30-day baseline.'),
        formula: t('变化趋势 = (近7天销量 × 30 ÷ 7) ÷ 近30天销量 − 1', 'Trend = (7D Sales × 30 ÷ 7) ÷ 30D Sales − 1'),
        steps: isEligible
          ? `(${sales7d} × 30 ÷ 7 = ${((sales7d * 30) / 7).toFixed(1)}) ÷ ${sales30d} − 1`
          : tf('近7天销量({s7}) < 10 或 近30天销量({s30}) = 0，不满足计算门槛', '7D Sales ({s7}) < 10 or 30D Sales ({s30}) = 0; below threshold', {
              s7: sales7d,
              s30: sales30d,
            }),
        resultBadge: formatTrendDisplay(trend).text,
        source: t('动销短期加速度模型', 'Short-Term Sales Acceleration Model'),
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
              fullLabel: tf('{country} 真实日均 (四国补货)', '{country} True Daily Sales (4-Country)', { country: countryDisplayName }),
              cardKind: 'math',
              desc: td(exp.description),
              formula: td(exp.formula),
              steps: td(exp.steps),
              resultBadge: tf('{val} 双/天', '{val} prs/d', { val: effectiveDailySales.toFixed(2) }),
              source: td(exp.source),
              ruleVersion: exp.ruleVersion ? td(exp.ruleVersion) : undefined,
              isPinned: true,
            };
          }
        }
        const unitDaily = t('双/天', 'prs/d');
        const labelMap: Record<string, string> = { TH: '泰国', PH: '菲律宾', ID: '印尼', MY: '马来西亚' };
        const items = REPLENISHMENT_V9_COUNTRIES.map((code) => {
          const val = Number(cells[`q8${code}RealDaily`]) || 0;
          return {
            countryName: tc(labelMap[code]),
            countryCode: code,
            value: Number(val.toFixed(2)),
            unit: unitDaily,
            percentage: effectiveDailySales > 0 ? (val / effectiveDailySales) * 100 : 0,
          };
        });
        return {
          fieldKey,
          fullLabel: t('四国真实日均汇总', '4-Country True Daily Total'),
          cardKind: 'breakdown',
          breakdownLabel: t('【四国保留 SKU 真实日均构成】', '[Active SKU True Daily Sales Breakdown]'),
          desc: t('四国补货真实日均销量之和（已剔除淘汰 SKU，断货期间自动去污染重估）。', 'Sum of true daily sales across 4 countries (discontinued SKUs excluded; out-of-stock days decontaminated).'),
          breakdownItems: items,
          breakdownTotal: Number(effectiveDailySales.toFixed(2)),
          source: t('四国补货快照宽表', '4-Country Replenishment Snapshot Wide Table'),
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: t('加权日均动销', 'Weighted Daily Sales'),
        cardKind: 'math',
        desc: t('采用 7天高权重 (90%) + 30天平滑权重 (10%) 算法生成的平滑日销模型。', 'Smoothed daily velocity model using 7D high weight (90%) + 30D smoothing weight (10%).'),
        formula: t('加权日均动销 = 0.9 × (近7日销 ÷ 7) + 0.1 × (近30日销 ÷ 30)', 'Weighted Daily = 0.9 × (7D Sales ÷ 7) + 0.1 × (30D Sales ÷ 30)'),
        steps: `0.9 × (${sales7d} ÷ 7 = ${(sales7d / 7).toFixed(1)}) + 0.1 × (${sales30d} ÷ 30 = ${(sales30d / 30).toFixed(1)})`,
        resultBadge: tf('{val} 件/天', '{val} pcs/d', { val: dailySales.toFixed(1) }),
        source: t('加权移动平均算法', 'Weighted Moving Average Algorithm'),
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
              fullLabel: tf('{country} 首次缺货日 (四国补货)', '{country} 1st Stockout Date (4-Country)', { country: countryDisplayName }),
              cardKind: 'math',
              desc: td(exp.description),
              formula: td(exp.formula),
              steps: td(exp.steps),
              resultBadge: stockoutDate,
              source: td(exp.source),
              ruleVersion: exp.ruleVersion ? td(exp.ruleVersion) : undefined,
              isPinned: true,
            };
          }
        }
        const warningText = v9Decision.warnings.map((w) => td(w)).join(isEn ? ', ' : '、');
        return {
          fieldKey,
          fullLabel: t('最早首次缺货日 (四国补货)', 'Earliest 1st Stockout Date (4-Country)'),
          cardKind: 'math',
          desc: t('取四国（泰/菲/印/马）中保留非封存 SKU 最早发生需求大于可用库存的日期。', 'Earliest date among active non-held SKUs across TH/PH/ID/MY when demand exceeds available stock.'),
          formula: t('最早缺货日 = min(泰, 菲, 印, 马 首次缺货日)', 'Earliest Stockout = min(TH, PH, ID, MY 1st Stockout Date)'),
          steps: tf('当前判定：{status}{warn}', 'Current Status: {status}{warn}', {
            status: stockoutDate,
            warn: warningText ? tf(' · 预警：{w}', ' · Alerts: {w}', { w: warningText }) : '',
          }),
          resultBadge: stockoutDate,
          source: t('四国补货逐日风险推演', '4-Country Daily Risk Simulation'),
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: t('站点库存断货日', 'Site Stockout Date'),
        cardKind: 'math',
        desc: t('不考虑任何在途补充的情况下，海外仓现货消耗殆尽的预估日期。', 'Estimated date when overseas warehouse on-hand stock runs out, excluding any in-transit supply.'),
        formula: t('站点断货日 = 当前快照日 + (可用库存 ÷ 加权日均动销) 天', 'Site Stockout Date = Snapshot Date + (Available ÷ Weighted Daily) days'),
        steps: dailySales > 0
          ? tf('快照日 + ({avail} ÷ {daily}件/天 = {days}天)', 'Snapshot + ({avail} ÷ {daily} pcs/d = {days} d)', {
              avail: formatNum(available),
              daily: dailySales.toFixed(1),
              days: Math.round(available / dailySales),
            })
          : stockoutDate,
        resultBadge: tf('预计断货: {date}', 'Est. Stockout: {date}', { date: stockoutDate }),
        source: t('WMS可用库存消耗测算', 'WMS On-Hand Depletion Calculation'),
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
              fullLabel: tf('{country} 全供给覆盖天数 (四国补货)', '{country} Full Supply Cover Days (4-Country)', { country: countryDisplayName }),
              cardKind: 'math',
              desc: td(exp.description),
              formula: td(exp.formula),
              steps: td(exp.steps),
              resultBadge: transitStockoutDate,
              source: td(exp.source),
              ruleVersion: exp.ruleVersion ? td(exp.ruleVersion) : undefined,
              isPinned: true,
            };
          }
        }
        return {
          fieldKey,
          fullLabel: t('四国木桶全供给覆盖天数', '4-Country Bottleneck Full Cover Days'),
          cardKind: 'math',
          desc: t('计入当前库存、全部在途与预测分货后，有销量国家中最短可支撑天数。', 'Minimum coverage days among countries with sales after counting on-hand stock, all transit, and forecast allocations.'),
          formula: t('全供给覆盖 = min(有销量国家的本地 + 在途 + 预测分货逐日推演支撑天数)', 'Full Cover = min(Daily Simulated Cover Days for Countries w/ Sales)'),
          steps: tf('发货覆盖 {ship} 天 · 全供给覆盖 {full} 天', 'Shipping Cover {ship} d · Full Supply Cover {full} d', {
            ship: v9Decision.shippingCoverageDays ?? '—',
            full: v9Decision.fullCoverageDays ?? '—',
          }),
          resultBadge: transitStockoutDate,
          source: t('四国补货逐日风险推演', '4-Country Daily Risk Simulation'),
          isPinned: true,
        };
      }
      return {
        fieldKey,
        fullLabel: t('含在途断货日', 'Stockout Date (Incl. Transit)'),
        cardKind: 'math',
        desc: t('全链路在途全部顺利入库后的最晚断货预估日期。', 'Latest estimated stockout date assuming all end-to-end in-transit inventory arrives on time.'),
        formula: t('含在途断货日 = 当前快照日 + ((可用库存 + 在途合计) ÷ 加权日均动销) 天', 'Stockout Date w/ Transit = Snapshot + ((Available + Total Transit) ÷ Weighted Daily) days'),
        steps: dailySales > 0
          ? tf('快照日 + (({avail} + {transit}) ÷ {daily} = {days}天)', 'Snapshot + (({avail} + {transit}) ÷ {daily} = {days} d)', {
              avail: formatNum(available),
              transit: formatNum(totalInTransit),
              daily: dailySales.toFixed(1),
              days: Math.round((available + totalInTransit) / dailySales),
            })
          : transitStockoutDate,
        resultBadge: tf('预计断货: {date}', 'Est. Stockout: {date}', { date: transitStockoutDate }),
        source: t('全链库存消耗测算', 'Full-Chain Depletion Calculation'),
        isPinned: true,
      };
    }

    // 17. 库存覆盖天数
    if (fieldKey === 'coverageDays') {
      return {
        fieldKey,
        fullLabel: t('现有库存覆盖天数', 'Current Inventory Coverage Days'),
        cardKind: 'math',
        desc: t('在没有新补货到达前，当前全链总库存可以支撑的销售天数。', 'Days of sales current total chain inventory can support before new replenishment arrives.'),
        formula: t('现有库存覆盖 = 全链总库存 ÷ 加权日均动销', 'On-Hand Coverage = Total Chain Inventory ÷ Weighted Daily Sales'),
        steps: dailySales > 0
          ? tf('{total} ÷ {daily} 件/天', '{total} ÷ {daily} pcs/d', { total: formatNum(total), daily: dailySales.toFixed(1) })
          : t('日均动销为 0', 'Daily sales is 0'),
        resultBadge: dailySales > 0 ? tf('{days} 天', '{days} d', { days: Math.round(total / dailySales) }) : '—',
        source: t('总库存周转天数测算', 'Total Inventory Turnover Days'),
        isPinned: true,
      };
    }

    // 18. 安全基准覆盖
    if (fieldKey === 'safetyDays') {
      const hasDailySales = dailySales > 0;
      const days = hasDailySales ? Math.round(safetyStock / dailySales) : null;
      return {
        fieldKey,
        fullLabel: t('安全基准覆盖天数', 'Safety Baseline Coverage Days'),
        cardKind: 'math',
        desc: t('系统设定的最低安全库存所能折算出的防御天数。', 'Protective days of coverage equivalent to the minimum configured safety stock.'),
        formula: t('安全基准覆盖 = 安全库存基准 ÷ 加权日均动销', 'Safety Coverage = Safety Baseline ÷ Weighted Daily Sales'),
        steps: hasDailySales
          ? tf('{safety} ÷ {daily} 件/天', '{safety} ÷ {daily} pcs/d', { safety: formatNum(safetyStock), daily: dailySales.toFixed(1) })
          : t('加权日均动销为 0 件/天', 'Weighted daily sales is 0 pcs/d'),
        resultBadge: days !== null ? tf('{days} 天', '{days} d', { days }) : '—',
        source: t('安全库存覆盖测算', 'Safety Stock Coverage Calculation'),
        isPinned: true,
      };
    }

    // 19. 目标备货周期
    if (fieldKey === 'targetPlanningCycle') {
      return {
        fieldKey,
        fullLabel: t('目标备货周期', 'Target Planning Cycle'),
        cardKind: 'math',
        desc: t('公司 PMC 库销控制标准所约定的总备货健康周转周期。', 'Healthy stock turnover cycle defined by company PMC stock-to-sales control standards.'),
        formula: t('目标备货周期 = 目标控制月度 × 30 天', 'Target Cycle = Target Months × 30 days'),
        steps: tf('{months} 月 × 30 天', '{months} mo × 30 d', { months: target.toFixed(1) }),
        resultBadge: tf('{days} 天', '{days} d', { days: Math.round(target * 30) }),
        source: t('PMC 库销控制月数配置', 'PMC Stock-to-Sales Month Policy'),
        isPinned: true,
      };
    }

    // 20. 供需缺口
    if (fieldKey === 'gapQuantity') {
      const targetQty = Math.round(target * dailySales * 30);
      const gap = total - targetQty;
      const statusSuffix = gap < 0
        ? t('缺口预警', 'Shortage Alert')
        : gap > 0
          ? t('超储关注', 'Overstock Watch')
          : t('供需平衡', 'Balanced');
      return {
        fieldKey,
        fullLabel: t('供需平衡缺口', 'Supply-Demand Balance Gap'),
        cardKind: 'math',
        desc: t('当前全链总库存与目标备货量之间的绝对件数盈亏差距。', 'Absolute unit surplus or shortfall between total chain inventory and target stocking volume.'),
        formula: t('供需缺口 = 全链总库存 − (目标月度 × 日均动销 × 30天)', 'Supply Gap = Total Chain Stock − (Target Months × Daily Sales × 30d)'),
        steps: `${formatNum(total)} − (${target.toFixed(1)} × ${dailySales.toFixed(1)} × 30 = ${formatNum(targetQty)})`,
        resultBadge: tf('{sign}{val} 件 ({status})', '{sign}{val} pcs ({status})', {
          sign: gap > 0 ? '+' : '',
          val: formatNum(gap),
          status: statusSuffix,
        }),
        source: t('全链供需平衡测算', 'Full-Chain Supply-Demand Balance'),
        isPinned: true,
      };
    }

    // 21. 当月款号目标
    if (fieldKey === 'currentMonthStyleTarget') {
      return {
        fieldKey,
        fullLabel: t('当月款号目标', 'Monthly Style Sales Target'),
        cardKind: 'fact',
        desc: t('商品企划部门录入的当月 SPU 款号整体销售目标。', 'Overall monthly SPU sales target maintained by merchandise planning.'),
        factValue: currentMonthTarget > 0 ? tf('{val} 件', '{val} pcs', { val: formatNum(currentMonthTarget) }) : t('未设定目标', 'No Target Set'),
        source: t('商品企划月度目标维护表', 'Merchandise Monthly Target Table'),
        isPinned: true,
      };
    }

    // 22. 安全库存基准
    if (fieldKey === 'safetyStock') {
      return {
        fieldKey,
        fullLabel: t('安全库存基准', 'Safety Stock Baseline'),
        cardKind: 'math',
        desc: t('根据服务水平系数、需求波动与供应交期计算出的安全库存防护底线。', 'Minimum protective inventory floor calculated from service level, demand volatility, and supply lead time.'),
        formula: t('安全库存 = 加权日均动销 × (基准备货覆盖天数 + 供应链补货周期)', 'Safety Stock = Weighted Daily × (Base Cover Days + Supply Lead Time)'),
        steps: tf('{daily} 件/天 × (70天基准 + 60天补货周期)', '{daily} pcs/d × (70d base + 60d lead time)', { daily: dailySales.toFixed(1) }),
        resultBadge: tf('{val} 件', '{val} pcs', { val: formatNum(safetyStock) }),
        source: t('安全库存基准模型', 'Safety Stock Baseline Model'),
        isPinned: true,
      };
    }

    // 默认事实回退
    const info = formulaFor({ key: fieldKey, label, type: 'number' });
    const displayFallbackLabel = td(label);
    return {
      fieldKey,
      fullLabel: (info.fullLabel ? td(info.fullLabel) : '') || displayFallbackLabel,
      cardKind: 'fact',
      desc: info.desc
        ? td(info.desc.replace(/^来源：|^计算逻辑：/, ''))
        : tf('{label} 的底表采录口径', 'Source sheet metric definition for {label}', { label: displayFallbackLabel }),
      factValue: `${formatNum(cells[fieldKey] ?? valueFor({ key: fieldKey, label, type: 'text' }))}`,
      source: (info.source ? td(info.source) : '') || t('底层业务数据表', 'Base Operational Sheet'),
      missingReason: info.missingReason ? td(info.missingReason) : undefined,
      ruleVersion: info.ruleVersion ? td(info.ruleVersion) : undefined,
      isPinned: true,
    };
  };

  const refreshPinnedOnLocaleRef = useRef<(() => void) | null>(null);
  refreshPinnedOnLocaleRef.current = () => {
    if (
      pinnedFormula?.fieldKey &&
      (HERO_KEYS.has(pinnedFormula.fieldKey) ||
        INVENTORY_KEYS.has(pinnedFormula.fieldKey) ||
        SALES_KEYS.has(pinnedFormula.fieldKey) ||
        TARGET_KEYS.has(pinnedFormula.fieldKey) ||
        COVERAGE_KEYS.has(pinnedFormula.fieldKey))
    ) {
      onPinFormula(getStandardMathFormula(pinnedFormula.fieldKey, pinnedFormula.fullLabel));
    }
  };
  const prevLocaleRef = useRef(locale);
  useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;
    refreshPinnedOnLocaleRef.current?.();
  }, [locale]);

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
            <span className="hero-main-title">
              {useV9 ? t('四国补货决策引擎', '4-Country Replenishment Engine') : t('返单建议决策引擎', 'Reorder Recommendation Engine')}
            </span>
            {useV9 ? (
              <HudStatusBadge
                status={v9Decision.primaryStatus}
                variant={v9StatusVariant}
                className="text-[10px]"
              >
                {td(v9Decision.primaryStatus)}
              </HudStatusBadge>
            ) : (
              <span className={`status-pill-badge tone-${ratioTone}`}>
                <span className="pulse-dot" />
                {ratioTone === 'risk'
                  ? t('断货预警', 'Stockout Alert')
                  : ratioTone === 'high'
                    ? t('积压关注', 'Overstock Watch')
                    : t('供需稳健', 'Healthy Balance')}
              </span>
            )}
          </div>
          <div className="hero-meta-group">
            {reorderType !== '—' && (
              <span className="hero-meta-tag" title={t('生产工艺', 'Process Type')}>
                {td(reorderType)}
              </span>
            )}
            {useV9 && v9Decision.warnings.length > 0 && (
              <span
                className="hero-meta-tag"
                title={tf('动作预警：{warnings}', 'Action Alerts: {warnings}', {
                  warnings: v9Decision.warnings.map((w) => td(w)).join(isEn ? ', ' : '、'),
                })}
              >
                {v9Decision.warnings.slice(0, 2).map((w) => td(w)).join(' · ')}
              </span>
            )}
            {orderJudgment !== '—' && (
              <span className="hero-meta-tag" title={t('下单判断', 'Order Decision')}>
                {td(orderJudgment)}
              </span>
            )}
          </div>
        </div>

        {/* 建议汇总与预期覆盖 */}
        <div className="hero-summary-strip">
          <div className="hero-reorder-total">
            <span className="hero-strip-label">
              {useV9 ? t('建议下单总量:', 'Recommended Order:') : t('建议返单总量:', 'Recommended Reorder:')}
            </span>
            <strong className="hero-strip-val font-mono">
              {effectiveOrder > 0
                ? tf('+{val} 件', '+{val} pcs', { val: nf(effectiveOrder) })
                : useV9
                  ? t('0 件 (无需下单)', '0 pcs (No Order Needed)')
                  : t('0 件 (无需返单)', '0 pcs (No Reorder Needed)')}
            </strong>
          </div>
          <div className="hero-ratio-summary">
            <span className="hero-strip-label">
              {useV9 ? t('全供给覆盖:', 'Full Supply Cover:') : t('返单后预期库销比:', 'Post-Reorder Ratio:')}
            </span>
            <span className="hero-ratio-val font-mono">
              {useV9
                ? (v9Decision.fullCoverageDays !== null ? tf('{days} 天', '{days} d', { days: nf(v9Decision.fullCoverageDays) }) : '—')
                : (Number.isFinite(reorderedRatio) && reorderedRatio > 0 ? tf('{val} 月', '{val} mo', { val: reorderedRatio.toFixed(2) }) : '—')}
            </span>
          </div>
        </div>

        {/* 3 大算法拆解列 */}
        <div className="hero-kpi-columns">
          <div
            className={`hero-kpi-col ${activeKey === 'salesReorder' || activeKey === 'totalOrderStock' || activeKey === 'reorderQuantity' ? 'is-selected' : ''}`}
            onClick={() => handleItemClick(isCountry ? 'reorderQuantity' : 'totalOrderStock', useV9 ? '建议下单总量' : (isCountry ? '建议返单量' : '建议返单总量'))}
            title={useV9 ? t('点击查看四国补货建议下单推演', 'Click to view 4-country replenishment order calculation') : t('点击查看动销返单推演公式', 'Click to view sales-driven reorder formula')}
          >
            <div className="hero-kpi-label">{useV9 ? t('1. 四国建议下单', '1. 4-Site Order') : t('1. 动销返单', '1. Sales Reorder')}</div>
            <div className="hero-kpi-num">{salesReorder > 0 ? `+${nf(salesReorder)}` : '0'}</div>
            <div className="hero-kpi-desc">
              {useV9
                ? (v9Decision.nextOrderDate
                    ? tf('首单 {date}', '1st {date}', { date: v9Decision.nextOrderDate.slice(5) })
                    : t('四国补货净需求', '4-Country Net Demand'))
                : (isCountry ? t('周转天数基准', 'Turnover Days Base') : t('周转缺口与在途合并', 'Gap + Transit Combined'))}
            </div>
          </div>

          <div
            className={`hero-kpi-col ${activeKey === 'targetReorder' ? 'is-selected' : ''}`}
            onClick={() => handleItemClick('targetReorder', '目标差返单')}
            title={t('点击查看目标返单推演公式', 'Click to view target-gap reorder formula')}
          >
            <div className="hero-kpi-label">{t('2. 目标返单', '2. Target Reorder')}</div>
            <div className="hero-kpi-num">{targetReorder > 0 ? `+${nf(targetReorder)}` : '0'}</div>
            <div className="hero-kpi-desc">{t('月度目标差额', 'Monthly Target Gap')}</div>
          </div>

          <div
            className={`hero-kpi-col ${activeKey === 'safetyReorder' ? 'is-selected' : ''}`}
            onClick={() => handleItemClick('safetyReorder', '安全库存补充')}
            title={t('点击查看安全库存补充推演公式', 'Click to view safety stock top-up formula')}
          >
            <div className="hero-kpi-label">{t('3. 安全库存补充', '3. Safety Top-Up')}</div>
            <div className="hero-kpi-num">{safetyReorder > 0 ? `+${nf(safetyReorder)}` : '0'}</div>
            <div className="hero-kpi-desc">{t('基准差额补充', 'Baseline Shortfall')}</div>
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
          <span className="fluid-section-title">{t('站点库存与在途构成', 'Site Inventory & In-Transit')}</span>
          {useV9 ? (
            <HudStatusBadge status={inventoryStatus} variant={v9StatusVariant}>
              {td(inventoryStatus)}
            </HudStatusBadge>
          ) : (
            <span className="section-status-tag">
              {td(inventoryStatus)}
            </span>
          )}
        </div>

        <div className="fluid-card-body">
          <div className="fluid-grid-3">
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'available' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('available', '可用库存')}
            >
              <span className="metric-label">{t('可用库存', 'Available Stock')}</span>
              <span className="metric-val">{formatNum(available)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'overseasTransit' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('overseasTransit', '海外在途')}
            >
              <span className="metric-label">{t('海外在途', 'Overseas Transit')}</span>
              <span className="metric-val">{formatNum(overseasTransit)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'productionTransit' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('productionTransit', productionLabel)}
            >
              <span className="metric-label">{displayProductionLabel}</span>
              {isVietnam ? (
                <span className="metric-val text-muted-foreground" title={t('越南暂不参与四国生产池分配', 'Vietnam is excluded from 4-country production pool')}>
                  —
                </span>
              ) : isCountry && !isAllocationReady ? (
                <span className="metric-val text-muted-foreground" title={t('四国补货快照未就绪，暂未分配本国生产数量', '4-country snapshot not ready; site production allocation unavailable')}>
                  —
                </span>
              ) : (
                <span className="metric-val-stack">
                  <span className="metric-val">{formatNum(productionTransit)}</span>
                  {isAllocationReady && sharedPoolQty > 0 && (
                    <span className="metric-sub-hint">
                      {isCountry
                        ? tf('余池 {val}', 'Pool {val}', { val: formatNum(sharedPoolQty) })
                        : tf('含余池 {val}', 'Incl. Pool {val}', { val: formatNum(sharedPoolQty) })}
                    </span>
                  )}
                </span>
              )}
            </div>
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'totalInTransit' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('totalInTransit', '在途合计')}
            >
              <span className="metric-label">{t('在途合计', 'Total In-Transit')}</span>
              <span className="metric-val">{formatNum(totalInTransit)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'totalInventory' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('totalInventory', totalInventoryLabel)}
            >
              <span className="metric-label font-medium">{displayTotalInventoryLabel}</span>
              <span className="metric-val font-bold text-primary">{formatNum(total)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'availableRatio' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('availableRatio', '可用库销比')}
            >
              <span className="metric-label">{t('可用库销比', 'Available Ratio')}</span>
              <span className="metric-val">{Number.isFinite(ratio) && ratio > 0 ? tf('{val}月', '{val}mo', { val: ratio.toFixed(2) }) : '—'}</span>
            </div>
          </div>

          {/* 断货预警紧凑条 */}
          <div className="fluid-grid-2 pt-1 border-t border-border/40">
            <div
              className={`stockout-alert-box ${isStockoutAlertBox ? '' : 'is-normal'} ${activeKey === 'stockoutDate' ? 'is-selected ring-1 ring-primary' : ''}`}
              onClick={() => handleItemClick('stockoutDate', useV9 ? '首次缺货日 (四国补货)' : '站点库存断货日')}
            >
              <span className="stockout-label">{useV9 ? t('首次缺货日', '1st Stockout Date') : t('站点库存断货', 'Site Stockout')}</span>
              <strong className="stockout-val font-mono">{stockoutDate}</strong>
            </div>
            <div
              className={`stockout-alert-box is-normal ${activeKey === 'transitStockoutDate' ? 'is-selected ring-1 ring-primary' : ''}`}
              onClick={() => handleItemClick('transitStockoutDate', useV9 ? '全供给覆盖 (四国补货)' : '含在途断货日')}
            >
              <span className="stockout-label">{useV9 ? t('全供给覆盖', 'Full Supply Cover') : t('含在途断货', 'W/ Transit Stockout')}</span>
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
          <span className="fluid-section-title">{t('动销速度与走势', 'Sales Velocity & Trend')}</span>
          <span className="fluid-section-sub">
            {t('SPU贡献:', 'SPU Share:')} <strong className="font-mono text-foreground font-semibold">{styleSalesShareInfo.text}</strong>
          </span>
        </div>

        <div className="fluid-card-body">
          <div className="fluid-grid-6 text-center">
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'salesYesterday' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('salesYesterday', '昨日销量')}
            >
              <span className="metric-label text-[10px]">{t('昨日销量', 'Yesterday')}</span>
              <span className="metric-val text-xs mt-0.5">{formatNum(salesYesterday)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'sales90d' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('sales90d', '近90天销量')}
            >
              <span className="metric-label text-[10px]">{t('近 90 天销量', '90D Sales')}</span>
              <span className="metric-val text-xs mt-0.5">{formatNum(sales90d)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'sales30d' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('sales30d', '近30天销量')}
            >
              <span className="metric-label text-[10px]">{t('近 30 天销量', '30D Sales')}</span>
              <span className="metric-val text-xs mt-0.5">{formatNum(sales30d)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'sales7d' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('sales7d', '近7天销量')}
            >
              <span className="metric-label text-[10px]">{t('近 7 天销量', '7D Sales')}</span>
              <span className="metric-val text-xs mt-0.5">{formatNum(sales7d)}</span>
            </div>
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'trend' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('trend', '销量变化趋势')}
            >
              <span className="metric-label text-[10px]">{t('变化趋势', 'Trend')}</span>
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
              <span className="metric-label text-[10px]">{useV9 ? t('真实日均', 'True Daily') : t('日均动销(基准)', 'Weighted Daily')}</span>
              <span className="metric-val text-xs mt-0.5">{effectiveDailySales > 0 ? effectiveDailySales.toFixed(1) : '0.0'}</span>
            </div>
          </div>

          {effectiveMode === 'sku' && styleSalesShareInfo.totalSpu > 0 && (
            <div className="flex items-center justify-between text-[11px] pt-1 px-1 border-t border-border/40 text-muted-foreground">
              <span>{tf('本SKU近30天销量 {val} 件', 'SKU 30D Sales {val} pcs', { val: nf(sales30d) })}</span>
              <span>{tf('SPU款号总销量 {val} 件', 'SPU Total Sales {val} pcs', { val: nf(styleSalesShareInfo.totalSpu) })}</span>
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
          <span className="fluid-section-title">{t('目标达成与产品定位', 'Target & Positioning')}</span>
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
              <span className="metric-label">{t('当月款号目标', 'Monthly Style Target')}</span>
              <span className="metric-val">{currentMonthTarget > 0 ? formatNum(currentMonthTarget) : '—'}</span>
            </div>

            <div
              className={`fluid-metric-row is-interactive ${activeKey === 'safetyStock' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('safetyStock', '安全库存基准')}
            >
              <span className="metric-label">{t('安全库存基准', 'Safety Baseline')}</span>
              <span className="metric-val">{formatNum(safetyStock)}</span>
            </div>
          </div>

          {/* 异常态规范化微胶囊 (解决脏数据打印) */}
          <div className="fluid-grid-2 pt-1 border-t border-border/40">
            <div className="fluid-metric-row">
              <span className="metric-label">{t('目标完成情况', 'Target Completion')}</span>
              <span className="metric-val">
                {(() => {
                  const text = String(targetCompletion || '');
                  if (text.includes('重复') || text.includes('冲突')) {
                    return (
                      <span className="semantic-warn-pill" title={td(text)}>
                        <AlertTriangle size={10} /> {t('目标配置冲突', 'Target Config Conflict')}
                      </span>
                    );
                  }
                  if (text.includes('数据不足') || text.includes('配比为0') || !text || text === '—') {
                    return <span className="text-muted-foreground font-mono">—</span>;
                  }
                  return td(text);
                })()}
              </span>
            </div>

            <div className="fluid-metric-row">
              <span className="metric-label">{t('目标判断', 'Target Status')}</span>
              <span className="metric-val">
                {(() => {
                  const text = String(targetJudgment || '');
                  if (text.includes('重复') || text.includes('冲突')) {
                    return (
                      <span className="semantic-warn-pill" title={td(text)}>
                        <AlertTriangle size={10} /> {t('目标记录重复', 'Duplicate Target')}
                      </span>
                    );
                  }
                  if (text.includes('数据不足') || text.includes('配比为0') || !text || text === '—') {
                    return <span className="text-muted-foreground font-mono">—</span>;
                  }
                  return td(text);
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
          <span className="fluid-section-title">{t('供需平衡与健康覆盖', 'Supply Balance & Coverage')}</span>
          <span
            className={`font-mono text-xs font-semibold cursor-pointer ${activeKey === 'gapQuantity' ? 'text-primary underline' : ''}`}
            onClick={() => handleItemClick('gapQuantity', '供需平衡缺口')}
            title={t('点击查看供需缺口推导', 'Click to view supply-demand gap calculation')}
          >
            {(() => {
              const targetQty = Math.round(target * dailySales * 30);
              const gap = total - targetQty;
              if (gap < 0) return <span className="text-destructive font-medium">{tf('{val} 件 (缺口)', '{val} pcs (Short)', { val: nf(gap) })}</span>;
              if (gap > 0) return <span className="text-success font-medium">{tf('+{val} 件 (超储)', '+{val} pcs (Excess)', { val: nf(gap) })}</span>;
              return <span className="text-muted-foreground">{t('0 件 (平衡)', '0 pcs (Balanced)')}</span>;
            })()}
          </span>
        </div>

        <div className="fluid-card-body">
          <div className="fluid-grid-3 text-center">
            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'coverageDays' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('coverageDays', '库存覆盖天数')}
            >
              <span className="metric-label text-[10px]">{t('现有库存覆盖', 'On-Hand Cover')}</span>
              <span className="metric-val font-semibold text-xs mt-0.5">
                {dailySales > 0 ? tf('{days} 天', '{days} d', { days: Math.round(total / dailySales) }) : '—'}
              </span>
            </div>

            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'safetyDays' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('safetyDays', '安全库存覆盖')}
            >
              <span className="metric-label text-[10px]">{t('安全基准覆盖', 'Safety Cover')}</span>
              <span className="metric-val font-semibold text-xs mt-0.5">
                {dailySales > 0 ? tf('{days} 天', '{days} d', { days: Math.round(safetyStock / dailySales) }) : '—'}
              </span>
            </div>

            <div
              className={`fluid-metric-row is-interactive flex-col items-center py-1 ${activeKey === 'targetPlanningCycle' ? 'is-selected' : ''}`}
              onClick={() => handleItemClick('targetPlanningCycle', '目标备货周期')}
            >
              <span className="metric-label text-[10px]">{t('目标备货周期', 'Target Cycle')}</span>
              <span className="metric-val font-semibold text-xs mt-0.5">{tf('{days} 天', '{days} d', { days: Math.round(target * 30) })}</span>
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
          <span className="fluid-section-title">{t('5国供需分布速览', '5-Site Supply Overview')}</span>
          <span className="fluid-section-sub">{t('可用 / 在途 / 30天销', 'Avail / Transit / 30D')}</span>
        </div>

        <div className="five-country-fluid-grid">
          {[
            { scope: 'thai', label: '泰国', shortLabel: '泰', fullLabel: '泰国', availKey: 'thaiAvailableStock', transitKey: INVENTORY_SCOPE_FIELDS.thai.overseasTransit, legacyTransitKey: 'thaiInTransitStock', saleKey: 'thailand30dSale' },
            { scope: 'philippines', label: '菲律宾', shortLabel: '菲', fullLabel: '菲律宾', availKey: 'philippinesAvailableStock', transitKey: INVENTORY_SCOPE_FIELDS.philippines.overseasTransit, legacyTransitKey: 'philippinesInTransitStock', saleKey: 'philippines30dSales' },
            { scope: 'indonesia', label: '印尼', shortLabel: '印', fullLabel: '印尼', availKey: 'idAvailableStock', transitKey: INVENTORY_SCOPE_FIELDS.indonesia.overseasTransit, legacyTransitKey: 'idInTransitStock', saleKey: 'id30dSalesVolume' },
            { scope: 'malaysia', label: '马来', shortLabel: '马', fullLabel: '马来西亚', availKey: 'malaysiaAvailableStock', transitKey: INVENTORY_SCOPE_FIELDS.malaysia.overseasTransit, legacyTransitKey: 'malaysiaInTransitStock', saleKey: 'malaysia30dSales' },
            { scope: 'vietnam', label: '越南', shortLabel: '越', fullLabel: '越南', availKey: 'vietnamAvailableStock', transitKey: INVENTORY_SCOPE_FIELDS.vietnam.overseasTransit, legacyTransitKey: 'vietnamOverseasInTransit', saleKey: 'vietnam30dSales' },
          ].map((c) => {
            const avail = Number(cells[c.availKey]) || 0;
            const transit = Number(cells[c.transitKey] ?? cells[c.legacyTransitKey]) || 0;
            const sale = Number(cells[c.saleKey]) || 0;
            const cRatioRaw = sale > 0 ? (avail / sale).toFixed(1) : (avail > 0 ? '充足' : '0.0');
            const cRatioLabel = cRatioRaw === '充足'
              ? t('充足', 'Good')
              : tf('{val}月', '{val}mo', { val: cRatioRaw });
            const isCur = countryScope === c.scope;

            return (
              <div
                key={c.scope}
                className={`country-micro-card ${isCur ? 'is-current' : ''}`}
                title={tf('{country}: 可用 {avail}, 在途 {transit}, 30天销 {sale}, 库销比 {ratio}', '{country}: Avail {avail}, Transit {transit}, 30D {sale}, Ratio {ratio}', {
                  country: tc(c.fullLabel),
                  avail: nf(avail),
                  transit: nf(transit),
                  sale: nf(sale),
                  ratio: cRatioLabel,
                })}
              >
                <div className="country-micro-head">
                  <span className="country-micro-name">{isEn ? tc(c.shortLabel, true) : c.label}</span>
                  <span className="country-micro-ratio">{cRatioLabel}</span>
                </div>
                <div className="country-micro-stats">
                  <div className="country-stat-row">
                    <span className="stat-dim">{t('存', 'Avl')}</span>
                    <span className="stat-num">{nf(avail)}</span>
                  </div>
                  <div className="country-stat-row">
                    <span className="stat-dim">{t('途', 'Trn')}</span>
                    <span className="stat-num">{nf(transit)}</span>
                  </div>
                  <div className="country-stat-row">
                    <span className="stat-dim">{t('销', 'Sls')}</span>
                    <span className="stat-num">{nf(sale)}</span>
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
