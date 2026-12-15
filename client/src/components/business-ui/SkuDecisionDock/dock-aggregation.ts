import {
  DAILY_INVENTORY_COLUMNS,
  INVENTORY_SCOPE_FIELDS,
  type InventoryScope,
} from '@shared/daily-inventory-fields';
import {
  aggregateFourCountryReplenishmentWideCells,
  resolveV9CellDecision,
} from '@shared/four-country-replenishment-wide-fields';
import { calculateTrend } from '@shared/daily-inventory-semantics';
import type { Item } from '@/pages/DailyInventory/types';

export const INVENTORY_SCOPES: InventoryScope[] = [
  'summary',
  'thai',
  'philippines',
  'indonesia',
  'malaysia',
  'vietnam',
];

const STATUS_PRIORITY_ORDER: Record<string, number> = {
  '库存预警且需要补单': 4,
  '低于安全库存': 3,
  '库存预警': 2,
  '库存充足': 1,
};

/**
 * 选取最早断货日
 */
export function pickEarliestDate(
  dates: (string | number | undefined | null)[],
): string {
  let earliestTimestamp = Infinity;
  let earliestStr = '';

  for (const d of dates) {
    if (d === undefined || d === null) continue;
    const str = String(d).trim();
    if (
      !str ||
      str === '-' ||
      str === '—' ||
      str === '无' ||
      str === '未标注' ||
      str.includes('销量为0') ||
      str.includes('不计算')
    ) {
      continue;
    }
    const normalized = str.replace(/[./]/g, '-');
    const ts = Date.parse(normalized);
    if (!isNaN(ts)) {
      if (ts < earliestTimestamp) {
        earliestTimestamp = ts;
        earliestStr = str;
      }
    } else if (!earliestStr) {
      earliestStr = str;
    }
  }

  return earliestStr || '-';
}

/**
 * 选取最严状态优先级（库存预警且需要补单 > 低于安全库存 > 库存预警 > 库存充足）
 */
export function pickStrictestStatus(
  statuses: (string | number | undefined | null)[],
): string {
  let highestScore = 0;
  let bestStatus = '';

  for (const s of statuses) {
    if (s === undefined || s === null) continue;
    const str = String(s).trim();
    if (!str || str === '-' || str === '—' || str === '未标注') continue;
    const score = STATUS_PRIORITY_ORDER[str] ?? 0;
    if (score > highestScore) {
      highestScore = score;
      bestStatus = str;
    } else if (!bestStatus) {
      bestStatus = str;
    }
  }

  return bestStatus || '库存充足';
}


const readNum = (it: Item, primaryKey: string, aliasKeys: string[] = []): number => {
  const val = it.cells?.[primaryKey];
  if (val !== undefined && val !== null && val !== '') return num(val);
  for (const alias of aliasKeys) {
    const aVal = it.cells?.[alias];
    if (aVal !== undefined && aVal !== null && aVal !== '') return num(aVal);
  }
  return 0;
};
const num = (val: unknown): number => {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
};

const normalizePosition = (raw: unknown): string => {
  if (!raw) return '';
  const str = String(raw).trim();
  if (
    !str ||
    str === '-' ||
    str === '—' ||
    str === 'NONE' ||
    str === '未标注' ||
    str === '无'
  ) {
    return '';
  }
  return str;
};

export interface AggregateMeta {
  id: string;
  spuCode: string;
  color?: string;
  size?: string;
  category?: string;
  image?: string;
}

/**
 * 将属于同一款号 (SPU) 或同一颜色组的一批 Item 聚合为一个合成 Item (Synthetic Item)
 * 供 createSkuDecisionModel 及决策卡片直接消费
 */
export function aggregateItemsToSyntheticItem(
  items: Item[],
  meta: AggregateMeta,
): Item {
  const cells: Record<string, string | number> = {};
  const safeItems = items || [];
  const firstItem = safeItems[0];
  const firstCells = firstItem?.cells || {};

  // 1. 累加 5 国数值字段并处理状态与断货日
  INVENTORY_SCOPES.forEach((scope) => {
    const fields = INVENTORY_SCOPE_FIELDS[scope];
    if (!fields) return;

    // 数值字段累加
    const isSummary = scope === 'summary';
    const countryAvailAliases = scope === 'thai' ? ['thaiAvailable', 'thaiAvailableStock']
      : scope === 'philippines' ? ['philippinesAvailable', 'philippinesAvailableStock']
      : scope === 'indonesia' ? ['idAvailable', 'idAvailableStock']
      : scope === 'malaysia' ? ['malaysiaAvailable', 'malaysiaAvailableStock']
      : scope === 'vietnam' ? ['vietnamAvailable', 'vietnamAvailableStock']
      : [];
    const countryTransitAliases = scope === 'thai' ? ['thaiOverseasInTransit']
      : scope === 'philippines' ? ['philippinesOverseasInTransit']
      : scope === 'indonesia' ? ['idOverseasInTransit']
      : scope === 'malaysia' ? ['malaysiaOverseasInTransit']
      : scope === 'vietnam' ? ['vietnamOverseasInTransit']
      : [];
    const countrySales30dAliases = scope === 'thai' ? ['thaiSales30d', 'thailand30dSale']
      : scope === 'philippines' ? ['philippinesSales30d', 'philippines30dSale']
      : scope === 'indonesia' ? ['idSales30d', 'indonesia30dSale']
      : scope === 'malaysia' ? ['malaysiaSales30d', 'malaysia30dSale']
      : scope === 'vietnam' ? ['vietnamSales30d', 'vietnam30dSales']
      : [];
    const countrySales7dAliases = scope === 'thai' ? ['thaiSales7d', 'thailand7dSale']
      : scope === 'philippines' ? ['philippinesSales7d', 'philippines7dSale']
      : scope === 'indonesia' ? ['idSales7d', 'indonesia7dSale']
      : scope === 'malaysia' ? ['malaysiaSales7d', 'malaysia7dSale']
      : scope === 'vietnam' ? ['vietnamSales7d', 'vietnam7dSales']
      : [];
    const countrySalesYesterdayAliases = scope === 'thai' ? ['thaiSalesYesterday', 'thailandSalesYesterday']
      : scope === 'philippines' ? ['philippinesSalesYesterday', 'phSalesYesterday']
      : scope === 'indonesia' ? ['idSalesYesterday', 'indonesiaSalesYesterday']
      : scope === 'malaysia' ? ['malaysiaSalesYesterday', 'mySalesYesterday']
      : scope === 'vietnam' ? ['vietnamSalesYesterday', 'vnSalesYesterday']
      : [];

    const available = safeItems.reduce(
      (sum, it) => sum + readNum(it, fields.available, isSummary ? ['available', 'totalAvailableStock'] : countryAvailAliases),
      0,
    );
    const overseasTransit = safeItems.reduce(
      (sum, it) => sum + readNum(it, fields.overseasTransit, isSummary ? ['allocatedInTransit', 'overseasTransit'] : countryTransitAliases),
      0,
    );
    const productionTransit = safeItems.reduce(
      (sum, it) => sum + readNum(it, fields.productionTransit, isSummary ? ['productionInTransit', 'productionTransit'] : []),
      0,
    );
    const totalInventory = safeItems.reduce(
      (sum, it) => sum + num(it.cells[fields.totalInventory]),
      0,
    );
    const salesYesterday = safeItems.reduce(
      (sum, it) => sum + readNum(it, fields.salesYesterday, isSummary ? ['salesYesterday'] : countrySalesYesterdayAliases),
      0,
    );
    const sales90d = safeItems.reduce(
      (sum, it) => sum + num(it.cells[fields.sales90d]),
      0,
    );
    const sales30d = safeItems.reduce(
      (sum, it) => sum + readNum(it, fields.sales30d, isSummary ? ['sales30d'] : countrySales30dAliases),
      0,
    );
    const sales7d = safeItems.reduce(
      (sum, it) => sum + readNum(it, fields.sales7d, isSummary ? ['sales7d'] : countrySales7dAliases),
      0,
    );
    const dailySales = safeItems.reduce(
      (sum, it) => sum + num(it.cells[fields.dailySales]),
      0,
    );
    const reorderQuantity = safeItems.reduce(
      (sum, it) => sum + readNum(it, fields.reorderQuantity, isSummary ? ['reorderQuantity', 'totalOrderStock'] : []),
      0,
    );
    const safetyStock = safeItems.reduce(
      (sum, it) => sum + num(it.cells[fields.safetyStock]),
      0,
    );
    const safetyReorder = safeItems.reduce(
      (sum, it) => sum + num(it.cells[fields.safetyReorder]),
      0,
    );
    const nearThreeTarget = safeItems.reduce(
      (sum, it) => sum + num(it.cells[fields.nearThreeTarget]),
      0,
    );
    const targetDifference = safeItems.reduce(
      (sum, it) => sum + num(it.cells[fields.targetDifference]),
      0,
    );

    cells[fields.available] = available;
    if (isSummary) {
      cells.totalAvailableStock = available;
      cells.salesYesterday = salesYesterday;
      cells.allocatedInTransit = overseasTransit;
      cells.productionInTransit = productionTransit;
      cells.totalInventory = totalInventory;
      cells.totalOrderStock = reorderQuantity;
    }
    cells[fields.overseasTransit] = overseasTransit;
    cells[fields.productionTransit] = productionTransit;
    cells[fields.totalInventory] = totalInventory;
    if (fields.salesYesterday) {
      cells[fields.salesYesterday] = salesYesterday;
    }
    cells[fields.sales90d] = sales90d;
    cells[fields.sales30d] = sales30d;
    cells[fields.sales7d] = sales7d;
    cells[fields.dailySales] = dailySales;
    cells[fields.reorderQuantity] = reorderQuantity;
    cells[fields.safetyStock] = safetyStock;
    cells[fields.safetyReorder] = safetyReorder;
    cells[fields.nearThreeTarget] = nearThreeTarget;
    cells[fields.targetDifference] = targetDifference;

    if (fields.safetyReplenish) {
      cells[fields.safetyReplenish] = safeItems.reduce(
        (sum, it) => sum + num(it.cells[fields.safetyReplenish!]),
        0,
      );
    }

    // 重新计算各站点可用库销比 (available / sales30d，单位：月) 与总库销比
    const availableRatio =
      sales30d > 0 ? Number((available / sales30d).toFixed(2)) : 0;
    const totalRatio =
      sales30d > 0 ? Number((totalInventory / sales30d).toFixed(2)) : 0;
    cells[fields.availableRatio] = availableRatio;
    cells[fields.totalRatio] = totalRatio;

    // 返单后库销比
    const effectiveDaily = dailySales > 0 ? dailySales : sales30d / 30;
    cells[fields.reorderedRatio] =
      effectiveDaily > 0
        ? Number(((totalInventory + reorderQuantity) / (effectiveDaily * 30)).toFixed(2))
        : 0;

    // 选取最早断货日
    cells[fields.stockoutDate] = pickEarliestDate(
      safeItems.map((it) => it.cells[fields.stockoutDate]),
    );
    cells[fields.transitStockoutDate] = pickEarliestDate(
      safeItems.map((it) => it.cells[fields.transitStockoutDate]),
    );

    // 最严状态优先级（库存预警且需要补单 > 低于安全库存 > 库存预警 > 库存充足）
    cells[fields.inventoryStatus] = pickStrictestStatus(
      safeItems.map((it) => it.cells[fields.inventoryStatus]),
    );

    // 趋势
    cells[fields.trend] = calculateTrend(sales7d, sales30d);

    // 定位去重合并
    if (fields.productPosition) {
      const positions = Array.from(
        new Set(
          safeItems
            .map((it) => normalizePosition(it.cells[fields.productPosition!]))
            .filter(Boolean),
        ),
      );
      cells[fields.productPosition] =
        positions.length > 0 ? positions.join('/') : '-';
    }
    if (fields.spuPosition) {
      const positions = Array.from(
        new Set(
          safeItems
            .map((it) => normalizePosition(it.cells[fields.spuPosition!]))
            .filter(Boolean),
        ),
      );
      cells[fields.spuPosition] =
        positions.length > 0 ? positions.join('/') : '-';
    }
    if (fields.skuPosition && fields.skuPosition !== fields.productPosition) {
      const positions = Array.from(
        new Set(
          safeItems
            .map((it) => normalizePosition(it.cells[fields.skuPosition!]))
            .filter(Boolean),
        ),
      );
      cells[fields.skuPosition] =
        positions.length > 0 ? positions.join('/') : '-';
    }
  });

  // 2. 补齐核心身份与标准原表字段（严禁写入未在 DAILY_INVENTORY_COLUMNS 注册的别名 key，避免底表出现「其他未归类」）
  cells.skuCode = meta.id;
  cells.appSpu = meta.spuCode;
  cells.inventoryStatus = String(cells[INVENTORY_SCOPE_FIELDS.summary.inventoryStatus] || '库存充足');
  cells.allocatedInTransit = num(cells[INVENTORY_SCOPE_FIELDS.summary.overseasTransit]);
  cells.productionInTransit = num(cells[INVENTORY_SCOPE_FIELDS.summary.productionTransit]);
  cells.totalInventory = num(cells[INVENTORY_SCOPE_FIELDS.summary.totalInventory]);
  cells.salesYesterday = num(cells[INVENTORY_SCOPE_FIELDS.summary.salesYesterday]);
  cells.sales30d = num(cells[INVENTORY_SCOPE_FIELDS.summary.sales30d]);
  cells.sales7d = num(cells[INVENTORY_SCOPE_FIELDS.summary.sales7d]);

  cells.thaiOverseasInTransit = num(cells[INVENTORY_SCOPE_FIELDS.thai.overseasTransit]);
  cells.thailandSalesYesterday = num(cells[INVENTORY_SCOPE_FIELDS.thai.salesYesterday]);
  cells.philippinesSalesYesterday = num(cells[INVENTORY_SCOPE_FIELDS.philippines.salesYesterday]);
  cells.idSalesYesterday = num(cells[INVENTORY_SCOPE_FIELDS.indonesia.salesYesterday]);
  cells.malaysiaSalesYesterday = num(cells[INVENTORY_SCOPE_FIELDS.malaysia.salesYesterday]);
  cells.vietnamSalesYesterday = num(cells[INVENTORY_SCOPE_FIELDS.vietnam.salesYesterday]);
  cells.color = meta.color ?? String(firstCells.color || '');
  cells.size =
    meta.size ??
    (safeItems.length > 1
      ? `${safeItems.length} 码汇总`
      : String(firstCells.size || ''));
  cells.category =
    meta.category ?? String(firstCells.category || '');
  cells.image = meta.image ?? String(firstCells.image || '');

  // 3. 汇总表附加字段
  cells.cost =
    safeItems.length > 0
      ? Number(
          (
            safeItems.reduce((s, it) => s + num(it.cells.cost), 0) /
            safeItems.length
          ).toFixed(2),
        )
      : 0;
  cells.appReorderTypePmcCategory = String(
    firstCells.appReorderTypePmcCategory || '冷粘',
  );
  cells.firstOrderDate = pickEarliestDate(
    safeItems.map((it) => it.cells.firstOrderDate),
  );
  cells.enabledStatus = '启用';
  cells.productStatus = String(firstCells.productStatus || '在售');

  const totalReorder = num(
    cells[INVENTORY_SCOPE_FIELDS.summary.reorderQuantity],
  );
  cells.appOrderJudgment = totalReorder > 0 ? '建议下单' : '观察';
  cells.siteSummaryOrder = (
    ['thai', 'philippines', 'indonesia', 'malaysia'] as const
  ).reduce(
    (sum, c) =>
      sum + num(cells[INVENTORY_SCOPE_FIELDS[c].reorderQuantity]),
    0,
  );
  cells.currentMonthStyleTarget = safeItems.reduce(
    (sum, it) => sum + num(it.cells.currentMonthStyleTarget),
    0,
  );
  cells.totalOrderStockSaleRatio =
    cells[INVENTORY_SCOPE_FIELDS.summary.reorderedRatio] ?? 0;
  cells.orderStockSaleRatioEstDaily =
    cells[INVENTORY_SCOPE_FIELDS.summary.reorderedRatio] ?? 0;
  cells.orderStockSaleRatio30d =
    cells[INVENTORY_SCOPE_FIELDS.summary.reorderedRatio] ?? 0;

  // 4. 聚合全部 65 个四国补货 v9 宽表字段 (q8*)，并用 resolveV9CellDecision 对齐建议下单、状态与优先级
  const wideCells = aggregateFourCountryReplenishmentWideCells(
    safeItems.map((it) => it.cells ?? {}),
  );
  Object.assign(cells, wideCells);

  const summaryV9 = resolveV9CellDecision(cells, 'summary');
  if (summaryV9.supported && summaryV9.ready) {
    cells.totalOrderStock = summaryV9.orderQuantity;
    cells.siteSummaryOrder = summaryV9.orderQuantity;
    cells.inventoryStatus = summaryV9.primaryStatus;
    cells.appOrderJudgment =
      summaryV9.orderQuantity > 0
        ? '建议下单'
        : summaryV9.warnings.length > 0
          ? summaryV9.warnings[0]
          : '观察';
    const summaryDaily =
      summaryV9.realDaily > 0
        ? summaryV9.realDaily
        : num(cells[INVENTORY_SCOPE_FIELDS.summary.dailySales]) ||
          num(cells.sales30d) / 30;
    const summaryReorderedRatio =
      summaryDaily > 0
        ? Number(
            (
              (num(cells.totalInventory) + summaryV9.orderQuantity) /
              (summaryDaily * 30)
            ).toFixed(2),
          )
        : 0;
    cells.totalOrderStockSaleRatio = summaryReorderedRatio;
    cells.orderStockSaleRatioEstDaily = summaryReorderedRatio;
    cells.orderStockSaleRatio30d =
      num(cells.sales30d) > 0
        ? Number(
            (
              (num(cells.totalInventory) + summaryV9.orderQuantity) /
              num(cells.sales30d)
            ).toFixed(2),
          )
        : summaryReorderedRatio;
  }

  for (const scope of ['thai', 'philippines', 'indonesia', 'malaysia'] as const) {
    const scopeV9 = resolveV9CellDecision(cells, scope);
    if (!scopeV9.supported || !scopeV9.ready) continue;
    const fields = INVENTORY_SCOPE_FIELDS[scope];
    cells[fields.reorderQuantity] = scopeV9.orderQuantity;
    cells[fields.inventoryStatus] = scopeV9.primaryStatus;
    const scopeDaily =
      scopeV9.realDaily > 0
        ? scopeV9.realDaily
        : num(cells[fields.dailySales]) || num(cells[fields.sales30d]) / 30;
    cells[fields.reorderedRatio] =
      scopeDaily > 0
        ? Number(
            (
              (num(cells[fields.totalInventory]) + scopeV9.orderQuantity) /
              (scopeDaily * 30)
            ).toFixed(2),
          )
        : 0;
  }

  // 5. 补齐输入中已存在但上述逻辑未写入的其他标准列，消除 SPU/颜色 模式下字段数量跳变
  for (const col of DAILY_INVENTORY_COLUMNS) {
    if (cells[col.key] !== undefined || col.key.startsWith('q8')) continue;
    const hasAny = safeItems.some((it) => it.cells?.[col.key] !== undefined);
    if (!hasAny) continue;
    if (col.key.toLowerCase().includes('price')) {
      const nums = safeItems
        .map((it) => Number(it.cells?.[col.key]))
        .filter((val) => Number.isFinite(val) && val > 0);
      cells[col.key] =
        nums.length > 0
          ? Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2))
          : 0;
    } else if (col.type === 'Number') {
      const total = safeItems.reduce((sum, it) => sum + num(it.cells?.[col.key]), 0);
      cells[col.key] = Number(total.toFixed(4));
    } else {
      const texts = Array.from(
        new Set(
          safeItems
            .map((it) => String(it.cells?.[col.key] ?? '').trim())
            .filter((text) => text && text !== '-' && text !== '—'),
        ),
      );
      cells[col.key] = texts.length > 0 ? texts.join('/') : '';
    }
  }

  return {
    id: meta.id,
    cells,
  };
}
