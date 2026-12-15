import { capabilityClient } from '@/platform-kit';
import { logger } from '@/platform-kit/logger';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { getActiveLocale, tStatic, tdStatic, tfStatic, translateCountryScope, type AppLocale } from '@/i18n';
import { saveMaintenanceBatch } from './maintenance-batch-service';
import { loadXlsx } from './load-xlsx';
import type {
  StyleColorLocationUpdateItem,
  TargetCloudAutoSyncConfig,
  TargetCloudSyncResult,
} from '@shared/api.interface';
import type { DecisionCountryName } from '@shared/daily-inventory-v2';
import { parseMonthlyTargetRows } from '@shared/monthly-target-import';
import { TARGET_SITES, TARGET_SITE_SCOPE, targetWorkbookRowKey, type TargetSite } from '@shared/target-workbook';
import { matchesRetainedProductPosition } from '@shared/daily-inventory-fields';
import { readTargetPositionSnapshot, TARGET_POSITION_DRAFT_PREFIX, writeTargetPositionSnapshot } from './maintenance-draft-state';
import {
  captureSupersededPositionPageDrafts,
  clearCapturedPositionPageDrafts,
  clearSupersededTargetAndAllocationPositionDrafts,
  type CrossPagePositionChange,
} from './position-cross-page-drafts';
import {
  COUNTRY_PROP_MAP,
  fetchStylePositionsFromBackend,
  saveStylePositionsToBackend,
  type PositionTier,
  type StyleColorPositionItem,
} from './style-position-service';
import type { Item } from './types';
import { buildExcelImageFormula } from './inventory-image-source';

export interface TargetSeedItem {
  targetSales: number;
  customerPrice: number | null;
  remark: string;
  spu: string;
  country: string;
  targetMonth: string;
  updatedAt?: string | null;
}

export const TARGET_CAPABILITY_ID = 'opsgrid_table_manage_crud_targets';
export const TARGET_STORAGE_KEY = 'daily_inventory_target_monthly_v3';
export const TARGET_DRAFT_STORAGE_PREFIX = 'daily_inventory_target_drafts_v3_';
const TARGET_WORKBOOK_DRAFT_PREFIX = 'daily_inventory_target_drafts_v4_';
export { TARGET_POSITION_DRAFT_PREFIX };

export const DEFAULT_TARGET_MONTHS = [
  '2026-05',
  '2026-06',
  '2026-07',
  '2026-08',
  '2026-09',
  '2026-10',
  '2026-11',
  '2026-12',
] as const;

export interface RollingFourMonthMeta {
  baseDate: string;
  currentMonthKey: string;
  targetFourMonths: string[];
  currentMonthRemainingRatio: number;
  futureMonthPassedRatio: number;
  formulaTooltip: string;
}

/**
 * 根据数据基准日期推导4个月加权折算元信息
 * @param baseDate 形如 '2026-10-14'，若未提供或非法则取当前系统日期
 */
export function getRollingFourMonthMeta(baseDate?: string): RollingFourMonthMeta {
  const dStr =
    baseDate && /^\d{4}-\d{2}-\d{2}/.test(baseDate)
      ? baseDate.slice(0, 10)
      : new Date().toISOString().slice(0, 10);

  const [y, m, d] = dStr.split('-').map(Number);
  const currentMonthKey = `${y}-${String(m).padStart(2, '0')}`;

  // 当月总天数
  const daysInMonth = new Date(y, m, 0).getDate();
  const currentDay = Math.min(Math.max(d, 1), daysInMonth);
  // 快照当天计入未来未完成区间：剩余天数 = 总天数 - 当天 + 1
  const remainingDays = Math.max(daysInMonth - currentDay + 1, 0);
  const remainingRatio = Number((remainingDays / daysInMonth).toFixed(2));
  const passedRatio = Number((1 - remainingRatio).toFixed(2));

  // 推导当月及未来3个月共4个月
  const targetFourMonths: string[] = [];
  for (let offset = 0; offset < 4; offset++) {
    const targetDate = new Date(y, m - 1 + offset, 1);
    const ty = targetDate.getFullYear();
    const tm = targetDate.getMonth() + 1;
    targetFourMonths.push(`${ty}-${String(tm).padStart(2, '0')}`);
  }

  const activeLocale = getActiveLocale();
  const formatMonthTag = (monthStr: string) => {
    const monthNum = parseInt(monthStr.split('-')[1], 10);
    return activeLocale === 'en' ? `M${monthNum}` : `${monthNum}月`;
  };
  const m0Name = formatMonthTag(targetFourMonths[0]);
  const m1Name = formatMonthTag(targetFourMonths[1]);
  const m2Name = formatMonthTag(targetFourMonths[2]);
  const m3Name = formatMonthTag(targetFourMonths[3]);

  const formulaTooltip = tfStatic(
    '加权折算未来4个月目标销量 ({r0}*{m0} + {m1} + {m2} + {r3}*{m3})',
    'Weighted 4-month rolling target ({r0}*{m0} + {m1} + {m2} + {r3}*{m3})',
    { r0: remainingRatio, m0: m0Name, m1: m1Name, m2: m2Name, r3: passedRatio, m3: m3Name },
    activeLocale,
  );

  return {
    baseDate: dStr,
    currentMonthKey,
    targetFourMonths,
    currentMonthRemainingRatio: remainingRatio,
    futureMonthPassedRatio: passedRatio,
    formulaTooltip,
  };
}

/**
 * 根据所选年份获取目标月份列表（2026 年保留 05~12 企划区间；其他年份提供 1~12 月完整视图）
 */
export function getTargetMonthsForYear(year: number | string): string[] {
  const y = String(year);
  if (y === '2026') {
    return [
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ];
  }
  return Array.from(
    { length: 12 },
    (_, i) => y + '-' + String(i + 1).padStart(2, '0'),
  );
}

/**
 * 从已持久化目标中推导所有可用年份列表
 */
export function getAvailableYears(
  savedTargets: Record<string, TargetSeedItem> = {},
): number[] {
  const yearSet = new Set<number>([2025, 2026, 2027, 2028]);
  Object.keys(savedTargets).forEach((k) => {
    const parts = k.split('|');
    if (parts[2]) {
      const y = parseInt(parts[2].slice(0, 4), 10);
      if (!isNaN(y) && y >= 2020 && y <= 2040) {
        yearSet.add(y);
      }
    }
  });
  return Array.from(yearSet).sort((a, b) => a - b);
}

// 站点预测月增长率（提取自 8.17 增长率表 2026.08 ~ 2026.12 平均增长率）
export const COUNTRY_DEFAULT_GROWTH_RATES: Record<string, number> = {
  泰国: 0.05,
  菲律宾: 0.08,
  印度尼西亚: 0.06,
  马来西亚: 0.04,
  越南: 0.05,
};

export type TargetCountryName = TargetSite;

function targetStyleOf(item: Item): string {
  return String(item.cells?.appSpu || String(item.cells?.spuCode || '').split('-')[0] || '').trim();
}

export function retainedTargetRowKeys(items: readonly Item[]): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const item of items) {
    const spu: string = targetStyleOf(item);
    if (!spu) continue;
    for (const site of TARGET_SITES) {
      if (matchesRetainedProductPosition(item.cells, TARGET_SITE_SCOPE[site])) {
        keys.add(targetWorkbookRowKey(spu, site));
      }
    }
  }
  return keys;
}

export interface TargetMatrixItem {
  key: string; // spu|country
  spu: string;
  country: TargetCountryName;
  customerPrice: number | null;
  craft: string | null;
  category?: string | null;
  leafCategory?: string | null;
  pmcCategory?: string | null;
  image?: string;
  dailySales30d: number;
  sales30d: number;
  monthlyTargets: Record<string, number | null>; // monthStr -> targetSales
  baseRecordIds: Record<string, string>; // monthStr -> baseRecordId
  weightedFourMonthTarget?: number | null;
  firstOrderDate?: string | null;
}

export interface TargetDiffItem {
  key: string; // spu|country|month
  spu: string;
  country: TargetCountryName;
  month: string;
  oldSales: number | null;
  newSales: number | null;
  diffSales: number;
  percentChange: number | null;
  remark?: string;
  needsReview?: boolean;
}

export type TargetSortField =
  | 'sales'
  | 'firstOrderDate'
  | 'daily'
  | 'current_month'
  | 'target'
  | 'spu'
  | 'draft_first';

export type TargetSortKey =
  | TargetSortField
  | 'sales_desc'
  | 'sales_asc'
  | 'daily_desc'
  | 'daily_asc'
  | 'target_desc'
  | 'target_asc'
  | 'current_month_desc'
  | 'current_month_asc'
  | 'spu_asc'
  | 'spu_desc';

export interface TargetSortOptionItem {
  key: TargetSortKey;
  label: string;
  shortLabel?: string;
}

export const TARGET_FIELD_SORT_OPTIONS: TargetSortOptionItem[] = [
  { key: 'sales', label: '近30天动销', shortLabel: '30d动销' },
  { key: 'firstOrderDate', label: '首次下单顺序', shortLabel: '首次下单' },
  { key: 'daily', label: '日均销量', shortLabel: '日均销量' },
  { key: 'current_month', label: '当月目标销量', shortLabel: '当月目标' },
  { key: 'target', label: '4个月折算目标', shortLabel: '4个月目标' },
  { key: 'spu', label: '款号代码字典序', shortLabel: '款号字典序' },
  { key: 'draft_first', label: '待存草稿优先', shortLabel: '草稿优先' },
];

export const TARGET_SORT_OPTIONS: TargetSortOptionItem[] = [
  { key: 'sales_desc', label: '近30天动销降序 (默认)', shortLabel: '30d动销降序' },
  { key: 'sales_asc', label: '近30天动销升序', shortLabel: '30d动销升序' },
  { key: 'firstOrderDate', label: '首次下单顺序', shortLabel: '首次下单' },
  { key: 'daily_desc', label: '日均销量降序', shortLabel: '日均销量降序' },
  { key: 'daily_asc', label: '日均销量升序', shortLabel: '日均销量升序' },
  { key: 'target_desc', label: '4个月折算目标降序', shortLabel: '4个月目标降序' },
  { key: 'target_asc', label: '4个月折算目标升序', shortLabel: '4个月目标升序' },
  { key: 'current_month_desc', label: '当月目标销量降序', shortLabel: '当月目标降序' },
  { key: 'current_month_asc', label: '当月目标销量升序', shortLabel: '当月目标升序' },
  { key: 'spu_asc', label: '款号代码字典序 (A-Z)', shortLabel: '款号字典序' },
  { key: 'spu_desc', label: '款号代码字典序 (Z-A)', shortLabel: '款号倒序' },
  { key: 'draft_first', label: '待存草稿优先', shortLabel: '草稿优先' },
];

export function getTargetSortOptions(locale?: AppLocale): TargetSortOptionItem[] {
  return [
    { key: 'sales_desc', label: tStatic('近30天动销降序 (默认)', '30D Sales Desc (Default)', locale), shortLabel: tStatic('30d动销降序', '30D Sales Desc', locale) },
    { key: 'sales_asc', label: tStatic('近30天动销升序', '30D Sales Asc', locale), shortLabel: tStatic('30d动销升序', '30D Sales Asc', locale) },
    { key: 'firstOrderDate', label: tStatic('首次下单顺序', 'First Order Date', locale), shortLabel: tStatic('首次下单', 'First Order', locale) },
    { key: 'daily_desc', label: tStatic('日均销量降序', 'Daily Avg Sales Desc', locale), shortLabel: tStatic('日均销量降序', 'Daily Avg Desc', locale) },
    { key: 'daily_asc', label: tStatic('日均销量升序', 'Daily Avg Sales Asc', locale), shortLabel: tStatic('日均销量升序', 'Daily Avg Asc', locale) },
    { key: 'target_desc', label: tStatic('4个月折算目标降序', '4M Rolling Target Desc', locale), shortLabel: tStatic('4个月目标降序', '4M Target Desc', locale) },
    { key: 'target_asc', label: tStatic('4个月折算目标升序', '4M Rolling Target Asc', locale), shortLabel: tStatic('4个月目标升序', '4M Target Asc', locale) },
    { key: 'current_month_desc', label: tStatic('当月目标销量降序', 'Current Month Target Desc', locale), shortLabel: tStatic('当月目标降序', 'Curr Mo Target Desc', locale) },
    { key: 'current_month_asc', label: tStatic('当月目标销量升序', 'Current Month Target Asc', locale), shortLabel: tStatic('当月目标升序', 'Curr Mo Target Asc', locale) },
    { key: 'spu_asc', label: tStatic('款号代码字典序 (A-Z)', 'Style Code A-Z', locale), shortLabel: tStatic('款号字典序', 'Style A-Z', locale) },
    { key: 'spu_desc', label: tStatic('款号代码字典序 (Z-A)', 'Style Code Z-A', locale), shortLabel: tStatic('款号倒序', 'Style Z-A', locale) },
    { key: 'draft_first', label: tStatic('待存草稿优先', 'Unsaved Drafts First', locale), shortLabel: tStatic('草稿优先', 'Drafts First', locale) },
  ];
}

export interface TargetSortableEntity {
  spu: string;
  sales30d: number;
  dailySales: number;
  weightedTarget: number;
  currentMonthTarget: number;
  hasDraft: boolean;
  firstOrderDate?: string | null;
}

export function compareTargetSortable(
  a: TargetSortableEntity,
  b: TargetSortableEntity,
  sortKey: TargetSortKey | string,
  sortOrder: 'desc' | 'asc' = 'desc',
): number {
  let field = sortKey;
  let order = sortOrder;
  if (sortKey.endsWith('_asc')) {
    field = sortKey.slice(0, -4);
    order = 'asc';
  } else if (sortKey.endsWith('_desc')) {
    field = sortKey.slice(0, -5);
    order = 'desc';
  }

  if (field === 'firstOrderDate') {
    const valA = a.firstOrderDate?.trim();
    const valB = b.firstOrderDate?.trim();
    const isInvalidA = !valA || valA === '-' || valA === '—' || valA === '未标注';
    const isInvalidB = !valB || valB === '-' || valB === '—' || valB === '未标注';
    if (isInvalidA && isInvalidB) return a.spu.localeCompare(b.spu);
    if (isInvalidA) return 1;
    if (isInvalidB) return -1;
    const tsA = Date.parse(valA!.replace(/[./]/g, '-'));
    const tsB = Date.parse(valB!.replace(/[./]/g, '-'));
    const validTsA = !isNaN(tsA);
    const validTsB = !isNaN(tsB);
    if (!validTsA && !validTsB) return a.spu.localeCompare(b.spu);
    if (!validTsA) return 1;
    if (!validTsB) return -1;
    const diff = tsA - tsB;
    if (diff !== 0) return order === 'asc' ? diff : -diff;
    return a.spu.localeCompare(b.spu);
  }

  if (field === 'spu') {
    return order === 'desc'
      ? b.spu.localeCompare(a.spu)
      : a.spu.localeCompare(b.spu);
  }

  if (field === 'daily') {
    const diff = a.dailySales - b.dailySales;
    return (order === 'asc' ? diff : -diff) || a.spu.localeCompare(b.spu);
  }

  if (field === 'target') {
    const diff = a.weightedTarget - b.weightedTarget;
    return (order === 'asc' ? diff : -diff) || a.spu.localeCompare(b.spu);
  }

  if (field === 'current_month') {
    const diff = a.currentMonthTarget - b.currentMonthTarget;
    return (order === 'asc' ? diff : -diff) || a.spu.localeCompare(b.spu);
  }

  if (field === 'draft_first') {
    const draftDiff = (b.hasDraft ? 1 : 0) - (a.hasDraft ? 1 : 0);
    const effectiveDraftDiff = order === 'asc' ? -draftDiff : draftDiff;
    if (effectiveDraftDiff !== 0) return effectiveDraftDiff;
    const diff = a.sales30d - b.sales30d;
    return (order === 'asc' ? diff : -diff) || a.spu.localeCompare(b.spu);
  }

  const diff = a.sales30d - b.sales30d;
  return (order === 'asc' ? diff : -diff) || a.spu.localeCompare(b.spu);
}

/**
 * 对月度目标矩阵行进行排序：
 * 汇总模式下按款号分组并对款号聚合指标排序，保持同一款号下各国记录连续；
 * 单国模式下直接按单行指标排序。
 */
export function sortTargetMatrixRows(
  rows: TargetMatrixItem[],
  sortKey: TargetSortKey | string,
  isSummary: boolean,
  currentMonthKey: string,
  drafts: Record<string, number | null> = {},
  targetMonths: readonly string[] = [],
  sortOrder: 'desc' | 'asc' = 'desc',
  getSales30d: (row: TargetMatrixItem) => number = (row) => row.sales30d,
): TargetMatrixItem[] {
  if (rows.length <= 1) return rows;

  if (isSummary) {
    const spuRowMap = new Map<string, TargetMatrixItem[]>();
    for (const row of rows) {
      let list = spuRowMap.get(row.spu);
      if (!list) {
        list = [];
        spuRowMap.set(row.spu, list);
      }
      list.push(row);
    }

    const spuEntities: (TargetSortableEntity & { rows: TargetMatrixItem[] })[] = [];
    for (const [spu, spuRows] of spuRowMap.entries()) {
      let sales30d = 0;
      let dailySales = 0;
      let weightedTarget = 0;
      let currentMonthTarget = 0;
      let hasDraft = false;
      let firstOrderDate: string | null = null;

      for (const r of spuRows) {
        sales30d += Number(getSales30d(r)) || 0;
        dailySales += Number(r.dailySales30d) || 0;
        weightedTarget += Number(r.weightedFourMonthTarget) || 0;
        currentMonthTarget += Number(r.monthlyTargets[currentMonthKey]) || 0;
        if (!hasDraft) {
          hasDraft = targetMonths.some(
            (m) => `${r.spu}|${r.country}|${m}` in drafts,
          );
        }
        if (r.firstOrderDate) {
          const norm = r.firstOrderDate.trim();
          if (norm && norm !== '-' && norm !== '—' && norm !== '未标注') {
            if (!firstOrderDate) {
              firstOrderDate = norm;
            } else {
              const tsNew = Date.parse(norm.replace(/[./]/g, '-'));
              const tsOld = Date.parse(firstOrderDate.replace(/[./]/g, '-'));
              if (!isNaN(tsNew) && (!isNaN(tsOld) ? tsNew < tsOld : true)) {
                firstOrderDate = norm;
              }
            }
          }
        }
      }

      spuEntities.push({
        spu,
        rows: spuRows,
        sales30d,
        dailySales: Math.round(dailySales * 10) / 10,
        weightedTarget,
        currentMonthTarget,
        hasDraft,
        firstOrderDate,
      });
    }

    spuEntities.sort((a, b) => compareTargetSortable(a, b, sortKey, sortOrder));

    return spuEntities.flatMap((item) => item.rows);
  }

  const rowEntities = rows.map((r) => {
    const hasDraft = targetMonths.some(
      (m) => `${r.spu}|${r.country}|${m}` in drafts,
    );
    return {
      spu: r.spu,
      row: r,
      sales30d: Number(getSales30d(r)) || 0,
      dailySales: Number(r.dailySales30d) || 0,
      weightedTarget: Number(r.weightedFourMonthTarget) || 0,
      currentMonthTarget: Number(r.monthlyTargets[currentMonthKey]) || 0,
      hasDraft,
      firstOrderDate: r.firstOrderDate || null,
    };
  });

  rowEntities.sort((a, b) => compareTargetSortable(a, b, sortKey, sortOrder));

  return rowEntities.map((item) => item.row);
}
export function getSavedTargets(): Record<string, TargetSeedItem> {
  try {
    const raw = localStorage.getItem(TARGET_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
export function saveTargetsToLocal(
  targets: Record<string, TargetSeedItem>,
): void {
  try {
    localStorage.setItem(TARGET_STORAGE_KEY, JSON.stringify(targets));
  } catch (err) {
    logger.error('Failed to save targets to localStorage', err);
  }
}

export function getTargetDrafts(
  country?: string,
): Record<string, number | null> {
  return readTargetDraftState(country).drafts;
}

type TargetDraftState = {
  drafts: Record<string, number | null>;
  baselines: Record<string, number | null>;
};

export function readTargetDraftState(country?: string): TargetDraftState {
  try {
    const scope = country || 'all';
    const state = localStorage.getItem(TARGET_WORKBOOK_DRAFT_PREFIX + scope);
    if (state) return JSON.parse(state);
    const legacy = localStorage.getItem(TARGET_DRAFT_STORAGE_PREFIX + scope);
    return { drafts: legacy ? JSON.parse(legacy) : {}, baselines: {} };
  } catch {
    return { drafts: {}, baselines: {} };
  }
}

export function saveTargetDrafts(
  drafts: Record<string, number | null>,
  country?: string,
): void {
  saveTargetDraftState({ drafts, baselines: {} }, country);
}

export function saveTargetDraftState(state: TargetDraftState, country?: string): void {
  try {
    localStorage.setItem(TARGET_WORKBOOK_DRAFT_PREFIX + (country || 'all'), JSON.stringify(state));
  } catch (error) {
    logger.error('Failed to save target drafts to localStorage', error);
  }
}

export function clearTargetDrafts(country?: string): void {
  try {
    for (const scope of country ? [country] : ['all', '泰国', '菲律宾', '印度尼西亚', '马来西亚', '越南']) {
      localStorage.removeItem(TARGET_DRAFT_STORAGE_PREFIX + scope);
      localStorage.removeItem(TARGET_WORKBOOK_DRAFT_PREFIX + scope);
    }
  } catch (err) {
    logger.error('Failed to clear target drafts from localStorage', err);
  }
}

/** 仅移除本次已提交的值，保留其它范围及请求期间继续编辑的草稿。 */
export function clearSubmittedTargetDrafts(diffs: TargetDiffItem[]): void {
  for (const country of ['all', '泰国', '菲律宾', '印度尼西亚', '马来西亚', '越南']) {
    const { drafts, baselines } = readTargetDraftState(country);
    let changed = false;
    for (const diff of diffs) {
      if (Object.prototype.hasOwnProperty.call(drafts, diff.key) && drafts[diff.key] === diff.newSales) {
        delete drafts[diff.key];
        delete baselines[diff.key];
        changed = true;
      }
    }
    if (changed) {
      saveTargetDraftState({ drafts, baselines }, country);
    }
  }
}

/**
 * 异步从后端或多维表格拉取最新目标数据
 */
export async function fetchPersistedTargets(
  country?: string,
): Promise<Record<string, TargetSeedItem>> {
  try {
    const res = await axiosForBackend.get<any[]>(
      '/api/daily-inventory/targets',
      {
        params: country && country !== 'all' ? { country } : undefined,
      },
    );
    if (!Array.isArray(res.data)) throw new Error(tStatic('目标接口返回格式异常，请重试。', 'Unexpected targets API response format. Please try again.'));
    const result: Record<string, TargetSeedItem> = {};
    res.data.forEach((item) => {
      if (item.appTargetKey && item.appStyleNo && item.country) {
        result[item.appTargetKey] = {
          targetSales: item.targetSales,
          customerPrice: item.customerPrice,
          remark: item.remark || '',
          spu: item.appStyleNo,
          country: item.country,
          targetMonth:
            item.targetMonth || item.appTargetKey.split('|')[2] + '-01',
          updatedAt: item.updatedAt,
        };
      }
    });
    // 本次查询范围以服务端为准，不能将已删除的目标从旧缓存中合并回来。
    const retained = country && country !== 'all'
      ? Object.fromEntries(Object.entries(getSavedTargets()).filter(([, item]) => item.country !== country))
      : {};
    const merged = { ...retained, ...result };
    saveTargetsToLocal(merged);
    return merged;
  } catch (error) {
    logger.warn(
      'Failed to fetch targets from backend API',
      error,
    );
    throw error;
  }
}

/**
 * 解析品类路径提取性别与第三级末尾品类 (如 "女鞋/运动休闲/阿甘鞋" -> leaf: "阿甘鞋")
 */
export function parseCategory(rawCat: string): {
  gender: string;
  leaf: string;
} {
  const normalized = (rawCat || '').trim();
  if (!normalized || normalized === '未分类') {
    return { gender: '其他', leaf: '未分类' };
  }
  const parts = normalized
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);
  let gender = '其他';
  const first = parts[0] || '';
  if (first.includes('女') || first.startsWith('女')) {
    gender = '女鞋';
  } else if (first.includes('男') || first.startsWith('男')) {
    gender = '男鞋';
  } else if (first.includes('童') || first.startsWith('童')) {
    gender = '童鞋';
  }

  const leaf = parts.length > 0 ? parts[parts.length - 1] : '未分类';
  return { gender, leaf };
}

function extractPositivePrice(rawPrice: unknown): number | null {
  if (rawPrice === undefined || rawPrice === null || rawPrice === '') return null;
  const parsed = Number(rawPrice);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function extractCountrySales(
  cells: Record<string, any> = {},
  country: TargetCountryName,
): { sales30d: number; dailySales: number; price30d: number | null } {
  let s30 = 0;
  let dSales = 0;
  let price30d: number | null = null;

  if (country === '泰国') {
    s30 = Number(
      cells.thailand30dSale ??
        cells.thaiSales30d ??
        cells.thai30dSale ??
        cells.thailandSales30d ??
        0,
    );
    const rawDaily =
      cells.thailandDailySaleSafetyStock ??
      cells.thaiDailySales ??
      cells.thaiDailySaleSafetyStock ??
      cells.thailandDailySales;
    dSales =
      rawDaily !== undefined && rawDaily !== null && rawDaily !== ''
        ? Number(rawDaily)
        : s30 > 0
          ? Math.round((s30 / 30) * 10) / 10
          : 0;
    price30d = extractPositivePrice(cells.thaiPrice30d ?? cells.thailandPrice30d);
  } else if (country === '菲律宾') {
    s30 = Number(
      cells.philippines30dSales ??
        cells.philippinesSales30d ??
        cells.ph30dSales ??
        cells.phSales30d ??
        0,
    );
    const rawDaily =
      cells.philippinesDailySalesSafetyStock ??
      cells.philippinesDailySales ??
      cells.phDailySalesSafetyStock;
    dSales =
      rawDaily !== undefined && rawDaily !== null && rawDaily !== ''
        ? Number(rawDaily)
        : s30 > 0
          ? Math.round((s30 / 30) * 10) / 10
          : 0;
    price30d = extractPositivePrice(cells.philippinesPrice30d ?? cells.phPrice30d);
  } else if (country === '印度尼西亚') {
    s30 = Number(
      cells.id30dSalesVolume ??
        cells.idSales30d ??
        cells.idn30dSales ??
        cells.indonesiaSales30d ??
        cells.indonesia30dSales ??
        0,
    );
    const rawDaily =
      cells.idDailySalesSafetyStock ??
      cells.idDailySales ??
      cells.idnDailySalesSafetyStock ??
      cells.indonesiaDailySales;
    dSales =
      rawDaily !== undefined && rawDaily !== null && rawDaily !== ''
        ? Number(rawDaily)
        : s30 > 0
          ? Math.round((s30 / 30) * 10) / 10
          : 0;
    price30d = extractPositivePrice(cells.idPrice30d ?? cells.indonesiaPrice30d ?? cells.idnPrice30d);
  } else if (country === '马来西亚') {
    s30 = Number(
      cells.malaysia30dSales ??
        cells.malaysiaSales30d ??
        cells.my30dSales ??
        cells.mysSales30d ??
        0,
    );
    const rawDaily =
      cells.malaysiaDailySalesSafetyStock ??
      cells.malaysiaDailySales ??
      cells.myDailySalesSafetyStock;
    dSales =
      rawDaily !== undefined && rawDaily !== null && rawDaily !== ''
        ? Number(rawDaily)
        : s30 > 0
          ? Math.round((s30 / 30) * 10) / 10
          : 0;
    price30d = extractPositivePrice(cells.myPrice30d ?? cells.malaysiaPrice30d ?? cells.mysPrice30d);
  } else if (country === '越南') {
    s30 = Number(
      cells.vietnam30dSales ??
        cells.vietnamSales30d ??
        cells.vn30dSales ??
        0,
    );
    const rawDaily =
      cells.vietnamDailySalesSafetyStock ??
      cells.vietnamDailySales ??
      cells.vnDailySalesSafetyStock;
    dSales =
      rawDaily !== undefined && rawDaily !== null && rawDaily !== ''
        ? Number(rawDaily)
        : s30 > 0
          ? Math.round((s30 / 30) * 10) / 10
          : 0;
    price30d = extractPositivePrice(cells.vnPrice30d ?? cells.vietnamPrice30d);
  }

  return {
    sales30d: isNaN(s30) ? 0 : s30,
    dailySales: isNaN(dSales) ? 0 : dSales,
    price30d,
  };
}

/**
 * 构建款号 x 国家的目标矩阵列表
 */
export function buildTargetMatrix(
  items: Item[] = [],
  savedTargets: Record<string, TargetSeedItem> = {},
  drafts: Record<string, number | null> = {},
  countryFilter?: string,
  searchKeyword?: string,
  months: readonly string[] = DEFAULT_TARGET_MONTHS,
  baseDate?: string,
  visibleStyleSites?: ReadonlySet<string>,
): TargetMatrixItem[] {
  // 提取数据基准日期：优先显式指定，其次从 items 中提取最大 dataDate/snapshotDate，兜底为当前系统日期
  let resolvedBaseDate = baseDate;
  if (!resolvedBaseDate) {
    let latestDate = '';
    for (const item of items) {
      const d = String(item.cells?.dataDate || item.cells?.snapshotDate || '');
      if (d && d > latestDate) latestDate = d;
    }
    resolvedBaseDate = latestDate || new Date().toISOString().slice(0, 10);
  }

  const rollingMeta = getRollingFourMonthMeta(resolvedBaseDate);

  // 1. 收集所有 SPU 及其动销与元数据 (使用大写规范化 Key 实现完全大小写不敏感匹配)
  const spuMetaMap = new Map<
    string,
    {
      canonicalSpu: string;
      craft: string;
      pmcCategory: string;
      leafCategory: string;
      category: string;
      image: string;
      firstOrderDate?: string | null;
    }
  >();
  const spuSalesMap = new Map<
    string,
    Record<
      string,
      {
        sales30d: number;
        dailySales: number;
        pricedSales30d: number;
        totalAmount30d: number;
        priceSum: number;
        priceCount: number;
      }
    >
  >();

  items.forEach((item) => {
    const spuRaw: string = targetStyleOf(item);
    if (!spuRaw) return;
    const spuUpper = spuRaw.toUpperCase();

    const rawCategory = String(
      item.cells?.category || item.cells?.appCategory || '',
    );
    const { leaf: leafCat } = parseCategory(rawCategory);
    const rawPmc = String(
      item.cells?.appReorderTypePmcCategory ||
        item.cells?.appPmcCategory ||
        item.cells?.pmcCategory ||
        item.cells?.craft ||
        item.cells?.craftType ||
        '',
    ).trim();
    const rawCraft = String(item.cells?.craft || item.cells?.craftType || rawPmc).trim();

    const rawImg: unknown =
      item.cells?.image ||
      item.cells?.colorImage ||
      item.cells?.skuImage ||
      item.cells?.imageUrl ||
      item.cells?.spuImage ||
      item.cells?.img;
    let imgStr = '';
    if (typeof rawImg === 'string') {
      imgStr = rawImg.trim();
    } else if (rawImg !== null && typeof rawImg === 'object' && 'url' in rawImg) {
      const imgUrl = (rawImg as { url?: unknown }).url;
      if (imgUrl) {
        imgStr = String(imgUrl).trim();
      }
    }

    const rawFirstOrder = item.cells?.firstOrderDate ? String(item.cells.firstOrderDate).trim() : null;

    if (!spuMetaMap.has(spuUpper)) {
      spuMetaMap.set(spuUpper, {
        canonicalSpu: spuRaw,
        craft: rawCraft,
        pmcCategory: rawPmc,
        leafCategory: leafCat,
        firstOrderDate: rawFirstOrder && rawFirstOrder !== '-' && rawFirstOrder !== '—' && rawFirstOrder !== '未标注' ? rawFirstOrder : null,
        category: rawCategory,
        image: imgStr,
      });
    } else {
      const existing = spuMetaMap.get(spuUpper)!;
      if (!existing.image && imgStr) existing.image = imgStr;
      if (!existing.craft && rawCraft) existing.craft = rawCraft;
      if (!existing.pmcCategory && rawPmc) existing.pmcCategory = rawPmc;
      if (!existing.category && rawCategory) {
        existing.category = rawCategory;
        existing.leafCategory = leafCat;
      }
      if (rawFirstOrder && rawFirstOrder !== '-' && rawFirstOrder !== '—' && rawFirstOrder !== '未标注') {
        if (!existing.firstOrderDate) {
          existing.firstOrderDate = rawFirstOrder;
        } else {
          const tsNew = Date.parse(rawFirstOrder.replace(/[./]/g, '-'));
          const tsOld = Date.parse(existing.firstOrderDate.replace(/[./]/g, '-'));
          if (!isNaN(tsNew) && (!isNaN(tsOld) ? tsNew < tsOld : true)) {
            existing.firstOrderDate = rawFirstOrder;
          }
        }
      }
    }

    if (!spuSalesMap.has(spuUpper)) {
      spuSalesMap.set(spuUpper, {
        泰国: { sales30d: 0, dailySales: 0, pricedSales30d: 0, totalAmount30d: 0, priceSum: 0, priceCount: 0 },
        菲律宾: { sales30d: 0, dailySales: 0, pricedSales30d: 0, totalAmount30d: 0, priceSum: 0, priceCount: 0 },
        印度尼西亚: { sales30d: 0, dailySales: 0, pricedSales30d: 0, totalAmount30d: 0, priceSum: 0, priceCount: 0 },
        马来西亚: { sales30d: 0, dailySales: 0, pricedSales30d: 0, totalAmount30d: 0, priceSum: 0, priceCount: 0 },
        越南: { sales30d: 0, dailySales: 0, pricedSales30d: 0, totalAmount30d: 0, priceSum: 0, priceCount: 0 },
      });
    }

    const currentCountrySales = spuSalesMap.get(spuUpper)!;
    const cells = item.cells || {};
    const countriesList: TargetCountryName[] = [
      '泰国',
      '菲律宾',
      '印度尼西亚',
      '马来西亚',
      '越南',
    ];
    countriesList.forEach((c) => {
      const stats = extractCountrySales(cells, c);
      const bucket = currentCountrySales[c];
      bucket.sales30d += stats.sales30d;
      bucket.dailySales += stats.dailySales;
      if (stats.price30d !== null) {
        bucket.priceSum += stats.price30d;
        bucket.priceCount += 1;
        if (stats.sales30d > 0) {
          bucket.pricedSales30d += stats.sales30d;
          bucket.totalAmount30d += stats.sales30d * stats.price30d;
        }
      }
    });
  });

  // 2. 从 savedTargets 与 drafts 中建立大小写不敏感索引并补全 SPU
  const savedTargetsByUpperKey = new Map<string, TargetSeedItem>();
  const draftsByUpperKey = new Map<string, number | null>();
  const allSpusUpper = new Set<string>([...spuMetaMap.keys()]);

  Object.entries(savedTargets).forEach(([k, t]) => {
    savedTargetsByUpperKey.set(k.toUpperCase(), t);
    // 有已保存目标的 SPU（含 0），或 items 为空时，作为备选 SPU 加入集合
    // 保证已保存的目标数据不会因物料状态（如淘汰/停售商品）过滤而在目标矩阵中静默丢失
    if (t?.spu && (items.length === 0 || t.targetSales != null)) {
      allSpusUpper.add(t.spu.trim().toUpperCase());
    }
  });

  Object.entries(drafts).forEach(([k, v]) => {
    draftsByUpperKey.set(k.toUpperCase(), v);
    if (v !== null && v !== undefined) {
      const spuFromKey = k.split('|')[0];
      if (spuFromKey) {
        allSpusUpper.add(spuFromKey.trim().toUpperCase());
      }
    }
  });

  const prices = new Map<string, TargetSeedItem>();
  for (const target of Object.values(savedTargets)) {
    if (typeof target.customerPrice !== 'number' || !Number.isFinite(target.customerPrice) || target.customerPrice < 0) continue;
    const key = targetWorkbookRowKey(target.spu, target.country);
    const previous = prices.get(key);
    if (!previous || (target.updatedAt || target.targetMonth) > (previous.updatedAt || previous.targetMonth) ||
        (target.updatedAt === previous.updatedAt && target.targetMonth > previous.targetMonth)) prices.set(key, target);
  }
  const countries = TARGET_SITES;
  const matrixRows: TargetMatrixItem[] = [];

  allSpusUpper.forEach((spuUpper) => {
    if (!spuUpper) return;
    const meta = spuMetaMap.get(spuUpper) || {
      canonicalSpu: spuUpper,
      craft: '',
      pmcCategory: '',
      leafCategory: '',
      category: '',
      image: '',
    };
    const spu = meta.canonicalSpu || spuUpper;

    countries.forEach((country) => {
      if (
        countryFilter &&
        countryFilter !== 'all' &&
        country !== countryFilter
      ) {
        return;
      }

      if (visibleStyleSites && !visibleStyleSites.has(targetWorkbookRowKey(spu, country))) return;

      const rowKey = `${spu}|${country}`;
      const monthlyTargets: Record<string, number | null> = {};
      const baseRecordIds: Record<string, string> = {};

      const countrySales = spuSalesMap.get(spuUpper)?.[country] || {
        sales30d: 0,
        dailySales: 0,
        pricedSales30d: 0,
        totalAmount30d: 0,
        priceSum: 0,
        priceCount: 0,
      };
      const rowCraft = meta.craft;
      const liveCustomerPrice =
        countrySales.pricedSales30d > 0
          ? Number((countrySales.totalAmount30d / countrySales.pricedSales30d).toFixed(2))
          : countrySales.priceCount > 0
            ? Number((countrySales.priceSum / countrySales.priceCount).toFixed(2))
            : null;
      const rowPrice = liveCustomerPrice ?? prices.get(targetWorkbookRowKey(spu, country))?.customerPrice ?? null;

      months.forEach((m) => {
        const targetKey = `${spu}|${country}|${m}`;
        const targetKeyUpper = `${spuUpper}|${country}|${m}`.toUpperCase();
        const saved =
          savedTargets[targetKey] || savedTargetsByUpperKey.get(targetKeyUpper);
        if (targetKey in drafts) {
          monthlyTargets[m] = drafts[targetKey];
        } else if (draftsByUpperKey.has(targetKeyUpper)) {
          monthlyTargets[m] = draftsByUpperKey.get(targetKeyUpper)!;
        } else if (
          saved &&
          saved.targetSales !== null &&
          saved.targetSales !== undefined
        ) {
          monthlyTargets[m] = saved.targetSales;
        } else {
          monthlyTargets[m] = null;
        }
      });

      // 4个月滚动折算目标：动态以基准日期当月及未来4个月为核心折算
      // 公式：当月剩余比例 * M0 + M1 + M2 + (1 - 当月剩余比例) * M3
      const getTargetVal = (monthKey: string): number => {
        if (
          monthKey in monthlyTargets &&
          monthlyTargets[monthKey] !== null &&
          monthlyTargets[monthKey] !== undefined
        ) {
          return monthlyTargets[monthKey]!;
        }
        const targetKey = `${spu}|${country}|${monthKey}`;
        const targetKeyUpper = `${spuUpper}|${country}|${monthKey}`.toUpperCase();
        if (
          targetKey in drafts &&
          drafts[targetKey] !== null &&
          drafts[targetKey] !== undefined
        ) {
          return drafts[targetKey]!;
        }
        if (draftsByUpperKey.has(targetKeyUpper)) {
          const dv = draftsByUpperKey.get(targetKeyUpper);
          if (dv !== null && dv !== undefined) return dv;
        }
        const saved =
          savedTargets[targetKey] || savedTargetsByUpperKey.get(targetKeyUpper);
        if (
          saved &&
          saved.targetSales !== null &&
          saved.targetSales !== undefined
        ) {
          return saved.targetSales;
        }
        return 0;
      };

      let weightedFourMonthTarget: number | null = null;
      const [m0Key, m1Key, m2Key, m3Key] = rollingMeta.targetFourMonths;
      const m0Val = getTargetVal(m0Key);
      const m1Val = getTargetVal(m1Key);
      const m2Val = getTargetVal(m2Key);
      const m3Val = getTargetVal(m3Key);

      const dynamicSum = Math.round(
        rollingMeta.currentMonthRemainingRatio * m0Val +
          m1Val +
          m2Val +
          rollingMeta.futureMonthPassedRatio * m3Val,
      );

      if (dynamicSum > 0) {
        weightedFourMonthTarget = dynamicSum;
      } else if (months.length >= 4) {
        const f0 = getTargetVal(months[0]);
        const f1 = getTargetVal(months[1]);
        const f2 = getTargetVal(months[2]);
        const f3 = getTargetVal(months[3]);
        const fallbackSum = Math.round(0.48 * f0 + f1 + f2 + 0.52 * f3);
        weightedFourMonthTarget = fallbackSum > 0 ? fallbackSum : null;
      }

      matrixRows.push({
        key: rowKey,
        spu,
        country,
        customerPrice: rowPrice,
        craft: rowCraft,
        category: meta.category,
        leafCategory: meta.leafCategory,
        pmcCategory: meta.pmcCategory || rowCraft,
        image: meta.image || undefined,
        sales30d: countrySales.sales30d,
        dailySales30d: parseFloat(countrySales.dailySales.toFixed(1)),
        monthlyTargets,
        baseRecordIds,
        weightedFourMonthTarget,
        firstOrderDate: meta.firstOrderDate || null,
      });
    });
  });

  // 3. 关键词过滤 (大小写不敏感)
  if (searchKeyword && searchKeyword.trim()) {
    const kw = searchKeyword.trim().toLowerCase();
    const keywords = kw.split(/[,\s]+/).filter(Boolean);
    return matrixRows.filter((r) =>
      keywords.some(
        (k) =>
          r.spu.toLowerCase().includes(k) ||
          r.country.toLowerCase().includes(k) ||
          (r.craft && r.craft.toLowerCase().includes(k)) ||
          (r.category && r.category.toLowerCase().includes(k)),
      ),
    );
  }

  return matrixRows;
}

export function calculateTargetDiffs(
  savedTargets: Record<string, TargetSeedItem>,
  drafts: Record<string, number | null>,
  baselines: Record<string, number | null> = {},
): TargetDiffItem[] {
  const diffs: TargetDiffItem[] = [];

  const byKey = new Map(Object.entries(savedTargets).map(([key, target]) => [key.toUpperCase(), target]));
  Object.entries(drafts).forEach(([targetKey, newSales]) => {
    const parts = targetKey.split('|');
    if (parts.length < 3) return;
    const [spu, country, month] = parts;
    const oldSaved = byKey.get(targetKey.toUpperCase());
    const needsReview = !Object.prototype.hasOwnProperty.call(baselines, targetKey);
    const current = oldSaved?.targetSales ?? null;
    const oldSales = needsReview ? current : baselines[targetKey];

    if (newSales !== current) {
      const oldVal = oldSales ?? 0;
      const newVal = newSales ?? 0;
      const diffSales = newVal - oldVal;
      const percentChange =
        oldVal > 0 ? ((newVal - oldVal) / oldVal) * 100 : null;

      diffs.push({
        key: targetKey,
        spu,
        country: country as TargetCountryName,
        month,
        oldSales,
        newSales,
        diffSales,
        percentChange:
          percentChange !== null ? parseFloat(percentChange.toFixed(1)) : null,
        remark: oldSaved?.remark || '',
        needsReview,
      });
    }
  });

  return diffs;
}

/**
 * 批量持久化目标更新
 */
export async function persistTargetUpdates(
  diffs: TargetDiffItem[],
  customRemark?: string,
  operator?: string,
  onRequestId?: (id: string) => void,
): Promise<{ success: boolean; count: number; targets: Record<string, TargetSeedItem> }> {
  if (diffs.length === 0) return { success: true, count: 0, targets: getSavedTargets() };
  if (diffs.some((diff) => diff.needsReview)) throw new Error(tStatic('请先核对旧草稿的当前目标。', 'Please confirm current target values for older drafts first.'));

  const updates = diffs.map((d) => ({
    spu: d.spu,
    country: d.country,
    month: d.month,
    targetSales: d.newSales,
    remark: customRemark || d.remark || '维护页手动修改',
    oldTargetSales: d.oldSales,
  }));

  try {
    const input = { domain: 'target' as const,
      updates,
      remark: customRemark || '工作台保存目标配置',
      operator,
    };
    await (onRequestId ? saveMaintenanceBatch(input, onRequestId) : saveMaintenanceBatch(input));

    // 直接交回权威回读结果，页面不依赖本地缓存写入成功。
    const targets = await fetchPersistedTargets();
    clearSubmittedTargetDrafts(diffs);
    return { success: true, count: diffs.length, targets };
  } catch (error) {
    logger.error('Failed to persist targets to backend', error);
    throw error;
  }
}

/**
 * 自动推导预测目标（近30天销量 x 预测增长率）
 */
export function deriveForecastTargets(
  matrixRows: TargetMatrixItem[],
  savedTargets: Record<string, TargetSeedItem>,
  currentDrafts: Record<string, number | null>,
  protectExisting = true,
  forecastMonths: string[] = ['2026-09', '2026-10', '2026-11', '2026-12'],
): Record<string, number | null> {
  const newDrafts = { ...currentDrafts };

  matrixRows.forEach((row) => {
    const growthRate = COUNTRY_DEFAULT_GROWTH_RATES[row.country] || 0.05;
    const baseSales = row.sales30d > 0 ? row.sales30d : row.dailySales30d * 30;
    if (baseSales <= 0) return;

    forecastMonths.forEach((m, idx) => {
      const key = `${row.spu}|${row.country}|${m}`;
      const hasSaved =
        savedTargets[key] && savedTargets[key].targetSales !== null;

      // 若保护已有手工目标且已有值，则跳过
      if (protectExisting && hasSaved) {
        return;
      }

      // 复合增长预测: baseSales * (1 + rate)^(idx + 1)
      const projected = Math.round(
        baseSales * Math.pow(1 + growthRate, idx + 1),
      );
      // 向上取整到百位
      const rounded = Math.ceil(projected / 100) * 100;
      newDrafts[key] = rounded;
    });
  });

  return newDrafts;
}

/**
 * 导出目标矩阵为 Excel 文件
 */
export async function exportTargetsToExcel(
  rows: TargetMatrixItem[],
  months: readonly string[] = DEFAULT_TARGET_MONTHS,
  filename = tStatic('AetherStep_OpsGrid_月度销售目标维护表.xlsx', 'AetherStep_OpsGrid_Monthly_Sales_Targets.xlsx'),
): Promise<void> {
  const XLSX = await loadXlsx();
  const header = [
    tStatic('款号', 'Style'),
    tStatic('销售国家', 'Market'),
    tStatic('商品图', 'Image'),
    tStatic('客价', 'ASP'),
    tStatic('工艺/分类', 'Craft / Category'),
    tStatic('近30天动销', '30D Sales'),
    tStatic('日均销量', 'Daily Avg Sales'),
    ...months.map((m) => tfStatic('{month}目标', '{month} Target', { month: m })),
  ];
  const data = rows.map((r) => {
    const formula = buildExcelImageFormula(r.image);
    return [
      r.spu,
      translateCountryScope(r.country),
      formula ? { t: 's', f: formula } : '',
      r.customerPrice ?? '',
      r.craft ? tdStatic(r.craft) : r.category ? tdStatic(r.category) : '',
      r.sales30d,
      r.dailySales30d,
      ...months.map((m) => r.monthlyTargets[m] ?? ''),
    ];
  });

  const worksheet = XLSX.utils.aoa_to_sheet([header, ...data]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, tStatic('月度目标表', 'Monthly Targets'));
  XLSX.writeFile(workbook, filename);
}

/**
 * 从上传的 Excel 文件中解析出月度目标数据
 */
export async function parseTargetsFromExcel(
  file: File,
): Promise<Record<string, number>> {
  const XLSX = await loadXlsx();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const buffer = e.target?.result;
        const workbook = XLSX.read(buffer, { type: 'binary' });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const rows: any[][] = XLSX.utils.sheet_to_json(sheet, {
          header: 1,
          defval: null,
        });

        if (rows.length < 2) {
          throw new Error(tStatic('Excel 文件内容为空或缺少表头行。', 'Excel file is empty or missing a header row.'));
        }

        resolve(parseMonthlyTargetRows(rows));
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = reject;
    reader.readAsBinaryString(file);
  });
}

export type TargetPositionDraftState = {
  drafts: Record<string, PositionTier>;
  baselines: Record<string, PositionTier>;
};

export interface TargetPositionDiffItem {
  key: string; // spu|country
  spu: string;
  country: TargetCountryName;
  oldTier: PositionTier;
  newTier: PositionTier;
  needsReview?: boolean;
}

export function readTargetPositionDraftState(country?: string): TargetPositionDraftState {
  const { drafts, baselines } = readTargetPositionSnapshot<PositionTier>(TARGET_POSITION_DRAFT_PREFIX + (country || 'all'));
  return { drafts, baselines };
}

export function saveTargetPositionDraftState(state: TargetPositionDraftState, country?: string): void {
  try {
    writeTargetPositionSnapshot(TARGET_POSITION_DRAFT_PREFIX + (country || 'all'), state);
  } catch (error) {
    logger.error('Failed to save target position drafts to localStorage', error);
  }
}

export function clearTargetPositionDrafts(country?: string): void {
  try {
    for (const scope of country ? [country] : ['all', '泰国', '菲律宾', '印度尼西亚', '马来西亚', '越南']) {
      localStorage.removeItem(TARGET_POSITION_DRAFT_PREFIX + scope);
    }
  } catch (err) {
    logger.error('Failed to clear target position drafts from localStorage', err);
  }
}

/** 仅清除本次已提交的定位草稿，保留未提交或请求期间继续修改的值。 */
export function clearSubmittedTargetPositionDrafts(diffs: TargetPositionDiffItem[]): void {
  for (const country of ['all', '泰国', '菲律宾', '印度尼西亚', '马来西亚', '越南']) {
    const { drafts, baselines } = readTargetPositionDraftState(country);
    let changed = false;
    for (const diff of diffs) {
      if (Object.prototype.hasOwnProperty.call(drafts, diff.key) && drafts[diff.key] === diff.newTier) {
        delete drafts[diff.key];
        delete baselines[diff.key];
        changed = true;
      }
    }
    if (changed) {
      saveTargetPositionDraftState({ drafts, baselines }, country);
    }
  }
}

/** 计算待保存的款级定位变更列表。 */
export function calculateTargetPositionDiffs(
  getSavedTier: (spu: string, country: TargetCountryName) => PositionTier,
  drafts: Record<string, PositionTier>,
  baselines: Record<string, PositionTier> = {},
): TargetPositionDiffItem[] {
  const diffs: TargetPositionDiffItem[] = [];
  for (const [key, newTier] of Object.entries(drafts)) {
    const sep = key.lastIndexOf('|');
    if (sep <= 0) continue;
    const spu = key.slice(0, sep);
    const country = key.slice(sep + 1) as TargetCountryName;
    if (!TARGET_SITES.includes(country)) continue;
    const current = getSavedTier(spu, country);
    if (newTier === current) continue;
    const hasBaseline = Object.prototype.hasOwnProperty.call(baselines, key);
    const baselineTier = hasBaseline ? baselines[key] : current;
    const needsReview = !hasBaseline || baselineTier !== current;
    diffs.push({
      key,
      spu,
      country,
      oldTier: needsReview ? current : baselineTier,
      newTier,
      needsReview,
    });
  }
  return diffs;
}

/** 按款号合并各站点定位变更，构造后端可受理的 SPU 款级更新载荷。 */
export function buildTargetPositionLocationUpdates(
  diffs: TargetPositionDiffItem[],
  remark?: string,
): StyleColorLocationUpdateItem[] {
  const grouped = new Map<string, StyleColorLocationUpdateItem>();
  for (const diff of diffs) {
    const spuKey = diff.spu.trim().toUpperCase();
    let entry = grouped.get(spuKey);
    if (!entry) {
      entry = {
        spu: diff.spu.trim(),
        color: null,
        type: 'spu',
        oldPositions: {},
        remark: remark?.trim() || '目标维护页修改款式定位',
      };
      grouped.set(spuKey, entry);
    }
    const prop = COUNTRY_PROP_MAP[diff.country];
    const spuField = `${prop}Spu` as const;
    entry[spuField] = diff.newTier;
    entry.oldPositions![spuField] = diff.oldTier === '未找到' ? '-' : diff.oldTier;
  }
  return Array.from(grouped.values());
}

/** 批量持久化款级定位更新并回读权威定位映射。 */
export async function persistTargetPositionUpdates(
  diffs: TargetPositionDiffItem[],
  customRemark?: string,
  onRequestId?: (id: string) => void,
): Promise<{ success: boolean; count: number; positions: Record<string, StyleColorPositionItem> }> {
  if (diffs.length === 0) {
    return { success: true, count: 0, positions: await fetchStylePositionsFromBackend() };
  }
  if (diffs.some((diff) => diff.needsReview)) {
    throw new Error(tStatic('部分款式定位的原值已变化，请核对当前定位后再保存。', 'Some style tier baselines have changed. Please review current tiers before saving.'));
  }
  const updates = buildTargetPositionLocationUpdates(diffs, customRemark);
  const crossPageChanges: CrossPagePositionChange[] = diffs.map((diff) => ({
    kind: 'spu',
    spu: diff.spu,
    country: diff.country,
    oldTier: diff.oldTier,
    newTier: diff.newTier,
  }));
  const captured = captureSupersededPositionPageDrafts(crossPageChanges);
  const positions = await saveStylePositionsToBackend(updates, customRemark || '目标维护页保存款式定位', onRequestId);
  const verified = clearCapturedPositionPageDrafts(captured, positions);
  clearSupersededTargetAndAllocationPositionDrafts(verified, captured.related, { skipTarget: true });
  clearSubmittedTargetPositionDrafts(diffs);
  return { success: true, count: diffs.length, positions };
}

/** 预览云表格「四国目标表」与当前看板月度目标的差异（只读干跑）。 */
export async function previewTargetCloudSync(): Promise<TargetCloudSyncResult> {
  const res = await axiosForBackend.get<TargetCloudSyncResult>(
    '/api/daily-inventory/targets/cloud-sync/preview',
    { timeout: 60_000 },
  );
  return res.data;
}

/** 执行云表格「四国目标表」单向同步至数据表与数据库。 */
export async function runTargetCloudSync(): Promise<TargetCloudSyncResult> {
  const res = await axiosForBackend.post<TargetCloudSyncResult>(
    '/api/daily-inventory/targets/cloud-sync/run',
    {},
    { timeout: 240_000 },
  );
  return res.data;
}

/** 读取云表格「四国目标表」自动同步开关状态。 */
export async function fetchTargetCloudAutoSyncConfig(): Promise<TargetCloudAutoSyncConfig> {
  const res = await axiosForBackend.get<TargetCloudAutoSyncConfig>(
    '/api/daily-inventory/targets/cloud-sync/auto-config',
    { timeout: 15_000 },
  );
  return res.data;
}

/** 更新云表格「四国目标表」自动同步开关状态。 */
export async function updateTargetCloudAutoSyncConfig(
  enabled: boolean,
): Promise<TargetCloudAutoSyncConfig> {
  const res = await axiosForBackend.patch<TargetCloudAutoSyncConfig>(
    '/api/daily-inventory/targets/cloud-sync/auto-config',
    { enabled },
    { timeout: 15_000 },
  );
  return res.data;
}
