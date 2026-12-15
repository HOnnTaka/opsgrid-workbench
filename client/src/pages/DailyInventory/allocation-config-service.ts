import { useState, useEffect, useCallback } from 'react';
import { getActiveLocale, tStatic, tdStatic, tfStatic, translateCountryScope } from '@/i18n';
import type {
  GetAllSizeCurveHistoryOutput,
  GetSizeCurveHistoryOutput,
  SizeCurveActionType,
  SizeCurveHistoryEntry,
  SizeCurveHistorySource,
  SizeCurveUpdateItem,
  SubmitInventoryConfigChangeResult,
} from '@shared/api.interface';
import {
  buildSizeCurveAuditSnapshot,
  classifySizeCurveAuditAction,
  computeSizeCurveRatioDiffs,
  hasSizeCurveMetaChange,
  inferSizeCurveAuditSource,
  resolveSizeCurveSourceLabel,
} from '@shared/size-curve-sync-model';
import type { ColorReviewCycleStatePayload } from '@shared/color-review-cycle';
import { DEFAULT_OFFICIAL_SIZE_CURVES, type SizeCategoryType } from '@shared/size-curve-constants';
import { capabilityClient } from '@/platform-kit';
import { logger } from '@/platform-kit/logger';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { fetchInventoryAccess, toInventoryAccessState } from '@/hooks/use-inventory-access';
import { completeMaintenanceReadback, saveMaintenanceBatch } from './maintenance-batch-service';
import { formatAuditTimestamp } from './config-change-service';
import type { MaintenanceReceipt } from '@shared/maintenance-batch';

type SizeCurveSaveResult = SubmitInventoryConfigChangeResult | { mode: 'applied'; batch: MaintenanceReceipt };
import {
  type DecisionCountryName,
  type DecisionRowV2,
  type ProductPositionTier,
  type SkuAllocationOverrideItem,
  type SpuAllocationGroup,
  type ConfigAuditLogEntry,
  type CountrySizeCurvePreset,
  type SpuPositionTier,
  type SkuPositionStatus,
  normalizeProductPositionTier,
  normalizeSpuPositionTier,
  normalizeSkuPositionStatus,
} from '@shared/daily-inventory-v2';

export const isPositionObsolete = (pos?: string | null): boolean => {
  if (!pos) return false;
  const s = String(pos).trim();
  if (!s || s === '-' || s === '未标注' || s === '未找到') return false;
  // 「停售」是商品状态而非定位淘汰：停售色仍可能有 T0/T1/T2 经营分级，按淘汰处理会误清空比例。
  return (
    s === '不返单' ||
    s === '淘汰' ||
    normalizeProductPositionTier(s) === '淘汰' ||
    s.includes('淘汰') ||
    s.includes('不返单')
  );
};
import type { ColorRatioUpdateItem, SkuAllocationUpdateItem } from '@shared/api.interface';
import type { Item, Config } from './types';
import { persistInventoryConfigs } from './inventory-config-persistence';
import { INVENTORY_SCOPE_FIELDS } from '@shared/daily-inventory-fields';
import {
  getSavedStylePositions,
  type StyleColorPositionItem,
} from './style-position-service';
import { colorAllocationKey, indexColorAllocations, normalizeAllocationSizeLabel, normalizeCountryName } from '@shared/color-size-allocation';

import type {
  ColorPositioningStatus,
  ColorRatioSyncStatus,
  ConfirmedColorRatioRecord,
} from '@shared/daily-inventory-semantics';
import {
  classifyColorPositioning,
  inferShoeCategoryBySpuOrSizes,
  OFFICIAL_31_SIZE_CURVE_TEMPLATES,
} from '@shared/daily-inventory-semantics';
import type { ColorAllocationDiff } from './allocation-maintenance';
const ALLOCATION_CAPABILITY_ID = 'opsgrid_table_manage_crud_allocation';
const toNum = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = parseFloat(value.replace(/,/g, '').trim());
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};

export const ALLOCATION_COUNTRIES: readonly DecisionCountryName[] = [
  '泰国',
  '菲律宾',
  '印度尼西亚',
  '马来西亚',
  '越南',
] as const;

export type AllocationCountryScope = 'thai' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam';

export const COUNTRY_NAME_TO_SCOPE: Record<DecisionCountryName, AllocationCountryScope> = {
  '泰国': 'thai',
  '菲律宾': 'philippines',
  '印度尼西亚': 'indonesia',
  '马来西亚': 'malaysia',
  '越南': 'vietnam',
};

export const SCOPE_TO_COUNTRY_NAME: Record<AllocationCountryScope, DecisionCountryName> = {
  'thai': '泰国',
  'philippines': '菲律宾',
  'indonesia': '印度尼西亚',
  'malaysia': '马来西亚',
  'vietnam': '越南',
};

const SCOPE_TO_POSITION_PROP: Record<AllocationCountryScope, 'thailand' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam'> = {
  thai: 'thailand',
  philippines: 'philippines',
  indonesia: 'indonesia',
  malaysia: 'malaysia',
  vietnam: 'vietnam',
};

const SCOPE_TO_COUNTRY_CODE: Record<AllocationCountryScope, 'TH' | 'PH' | 'ID' | 'MY' | 'VN'> = {
  thai: 'TH',
  philippines: 'PH',
  indonesia: 'ID',
  malaysia: 'MY',
  vietnam: 'VN',
};

export type AllocationDraftValue = {
  overrideRatio: number | null; // 0.0 ~ 1.0 or null (for clearing)
  remark?: string;
  isCustomManual?: boolean;
  colorBaseline?: { version: string; confirmedRatio: number | null };
};

export type AllocationDiffItem = {
  key: string;
  sku: string;
  spu: string;
  color: string;
  size: string;
  country: DecisionCountryName;
  productPosition?: string;
  oldRatio: number;
  newRatio: number;
  diffRatio: number;
  oldSource: 'manual-override' | 'auto-sales';
  newSource: 'manual-override' | 'auto-sales';
  remark: string;
  isBalancedAfterSave?: boolean;
  colorBaseline?: AllocationDraftValue['colorBaseline'];
};

const DRAFT_STORAGE_PREFIX = 'daily_inventory_allocation_drafts_';
const SAVED_OVERRIDES_STORAGE_KEY = 'daily_inventory_sku_manual_overrides_v3';
const AUDIT_LOGS_STORAGE_KEY = 'daily_inventory_config_audit_logs_v3';
// 离线备用 Mock 数据（当未加载快照时保证页面功能完备）
const MOCK_ITEMS_FALLBACK: Item[] = [
  // 款号 1: AST-101 (女鞋)
  { id: '1', cells: { skuCode: 'AST-101-43', appSpu: 'AST-101', color: '米灰拼藏青色', size: '36码', category: '女鞋', thaiSales7d: 18, thaiSales30d: 82, thaiDailySales: 2.7, thaiSpuPosition: 'T0', thaiProductPosition: '保留', philippinesSales7d: 12, philippinesSales30d: 55, philippinesDailySales: 1.8, philippinesSpuPosition: 'T0', philippinesProductPosition: '保留', idSales7d: 25, idSales30d: 110, idDailySales: 3.6, idSpuPosition: 'T0', idProductPosition: '保留', malaysiaSales7d: 5, malaysiaSales30d: 22, malaysiaDailySales: 0.7, malaysiaSpuPosition: 'T0', malaysiaProductPosition: '保留', vietnam7dSales: 6, vietnam30dSales: 24, vietnam90dSales: 60, vietnamDailySalesSafetyStock: 0.8, vietnamSpuPosition: 'T1', vietnamProductPosition: '保留', vietnamAvailableStock: 20 } },
  { id: '2', cells: { skuCode: 'AST-101-44', appSpu: 'AST-101', color: '米灰拼藏青色', size: '37码', category: '女鞋', thaiSales7d: 35, thaiSales30d: 150, thaiDailySales: 5.0, thaiSpuPosition: 'T0', thaiProductPosition: '保留', philippinesSales7d: 22, philippinesSales30d: 98, philippinesDailySales: 3.2, philippinesSpuPosition: 'T0', philippinesProductPosition: '保留', idSales7d: 40, idSales30d: 180, idDailySales: 5.9, idSpuPosition: 'T0', idProductPosition: '保留', malaysiaSales7d: 10, malaysiaSales30d: 45, malaysiaDailySales: 1.5, malaysiaSpuPosition: 'T0', malaysiaProductPosition: '保留', vietnam7dSales: 12, vietnam30dSales: 48, vietnam90dSales: 120, vietnamDailySalesSafetyStock: 1.6, vietnamSpuPosition: 'T1', vietnamProductPosition: '保留', vietnamAvailableStock: 35 } },
  { id: '3', cells: { skuCode: 'AST-101-45', appSpu: 'AST-101', color: '米灰拼藏青色', size: '38码', category: '女鞋', thaiSales7d: 52, thaiSales30d: 230, thaiDailySales: 7.7, thaiSpuPosition: 'T0', thaiProductPosition: '保留', philippinesSales7d: 38, philippinesSales30d: 165, philippinesDailySales: 5.5, philippinesSpuPosition: 'T0', philippinesProductPosition: '保留', idSales7d: 65, idSales30d: 290, idDailySales: 9.6, idSpuPosition: 'T0', idProductPosition: '保留', malaysiaSales7d: 15, malaysiaSales30d: 68, malaysiaDailySales: 2.2, malaysiaSpuPosition: 'T0', malaysiaProductPosition: '保留' } },
  { id: '4', cells: { skuCode: 'AST-101-46', appSpu: 'AST-101', color: '米灰拼藏青色', size: '39码', category: '女鞋', thaiSales7d: 70, thaiSales30d: 310, thaiDailySales: 10.3, thaiSpuPosition: 'T0', thaiProductPosition: '保留', philippinesSales7d: 45, philippinesSales30d: 200, philippinesDailySales: 6.6, philippinesSpuPosition: 'T0', philippinesProductPosition: '保留', idSales7d: 80, idSales30d: 360, idDailySales: 11.9, idSpuPosition: 'T0', idProductPosition: '保留', malaysiaSales7d: 20, malaysiaSales30d: 90, malaysiaDailySales: 3.0, malaysiaSpuPosition: 'T0', malaysiaProductPosition: '保留' } },
  { id: '5', cells: { skuCode: 'AST-101-47', appSpu: 'AST-101', color: '米灰拼藏青色', size: '40码', category: '女鞋', thaiSales7d: 95, thaiSales30d: 420, thaiDailySales: 14.0, thaiSpuPosition: 'T0', thaiProductPosition: '保留', philippinesSales7d: 60, philippinesSales30d: 270, philippinesDailySales: 8.9, philippinesSpuPosition: 'T0', philippinesProductPosition: '保留', idSales7d: 110, idSales30d: 490, idDailySales: 16.2, idSpuPosition: 'T0', idProductPosition: '保留', malaysiaSales7d: 28, malaysiaSales30d: 125, malaysiaDailySales: 4.1, malaysiaSpuPosition: 'T0', malaysiaProductPosition: '保留' } },

  // 款号 2: AST-102 (男鞋 - 包含淘汰色)
  { id: '6', cells: { skuCode: 'AST-102-01', appSpu: 'AST-102', color: '米黄配黑色', size: '39码', category: '男鞋', thaiSales7d: 4, thaiSales30d: 18, thaiDailySales: 0.6, thaiSpuPosition: 'T1', thaiProductPosition: '淘汰', philippinesSales7d: 2, philippinesSales30d: 10, philippinesDailySales: 0.3, philippinesSpuPosition: 'T1', philippinesProductPosition: '淘汰', idSales7d: 12, idSales30d: 64, idDailySales: 2.1, idSpuPosition: 'T1', idProductPosition: '淘汰', malaysiaSales7d: 1, malaysiaSales30d: 5, malaysiaDailySales: 0.2, malaysiaSpuPosition: 'T1', malaysiaProductPosition: '淘汰' } },
  { id: '7', cells: { skuCode: 'AST-102-02', appSpu: 'AST-102', color: '浅蓝配灰色', size: '40码', category: '男鞋', thaiSales7d: 88, thaiSales30d: 390, thaiDailySales: 12.9, thaiSpuPosition: 'T1', thaiProductPosition: '保留', philippinesSales7d: 70, philippinesSales30d: 310, philippinesDailySales: 10.3, philippinesSpuPosition: 'T1', philippinesProductPosition: '保留', idSales7d: 260, idSales30d: 1204, idDailySales: 39.8, idSpuPosition: 'T1', idProductPosition: '保留', malaysiaSales7d: 35, malaysiaSales30d: 155, malaysiaDailySales: 5.1, malaysiaSpuPosition: 'T1', malaysiaProductPosition: '保留' } },
  { id: '8', cells: { skuCode: 'AST-102-03', appSpu: 'AST-102', color: '米白拼棕色', size: '41码', category: '男鞋', thaiSales7d: 22, thaiSales30d: 95, thaiDailySales: 3.1, thaiSpuPosition: 'T1', thaiProductPosition: '保留', philippinesSales7d: 18, philippinesSales30d: 80, philippinesDailySales: 2.6, philippinesSpuPosition: 'T1', philippinesProductPosition: '保留', idSales7d: 60, idSales30d: 289, idDailySales: 9.5, idSpuPosition: 'T1', idProductPosition: '保留', malaysiaSales7d: 8, malaysiaSales30d: 36, malaysiaDailySales: 1.2, malaysiaSpuPosition: 'T1', malaysiaProductPosition: '保留' } },
  { id: '9', cells: { skuCode: 'AST-102-04', appSpu: 'AST-102', color: '米白色', size: '42码', category: '男鞋', thaiSales7d: 20, thaiSales30d: 92, thaiDailySales: 3.0, thaiSpuPosition: 'T1', thaiProductPosition: '保留', philippinesSales7d: 19, philippinesSales30d: 85, philippinesDailySales: 2.8, philippinesSpuPosition: 'T1', philippinesProductPosition: '保留', idSales7d: 62, idSales30d: 290, idDailySales: 9.6, idSpuPosition: 'T1', idProductPosition: '保留', malaysiaSales7d: 9, malaysiaSales30d: 38, malaysiaDailySales: 1.2, malaysiaSpuPosition: 'T1', malaysiaProductPosition: '保留' } },
  { id: '10', cells: { skuCode: 'AST-102-05', appSpu: 'AST-102', color: '黑色拼米白', size: '43码', category: '男鞋', thaiSales7d: 9, thaiSales30d: 40, thaiDailySales: 1.3, thaiSpuPosition: 'T1', thaiProductPosition: '保留', philippinesSales7d: 8, philippinesSales30d: 35, philippinesDailySales: 1.1, philippinesSpuPosition: 'T1', philippinesProductPosition: '保留', idSales7d: 25, idSales30d: 121, idDailySales: 4.0, idSpuPosition: 'T1', idProductPosition: '保留', malaysiaSales7d: 4, malaysiaSales30d: 18, malaysiaDailySales: 0.6, malaysiaSpuPosition: 'T1', malaysiaProductPosition: '保留' } },

  // 款号 3: AST-103 (全自动动销兜底款)
  { id: '11', cells: { skuCode: 'AST-103-01', appSpu: 'AST-103', color: '藏蓝色', size: '38码', category: '女鞋', thaiSales7d: 15, thaiSales30d: 68, thaiDailySales: 2.2, thaiSpuPosition: 'T1', thaiProductPosition: '保留', philippinesSales7d: 10, philippinesSales30d: 45, philippinesDailySales: 1.5, philippinesSpuPosition: 'T1', philippinesProductPosition: '保留', idSales7d: 18, idSales30d: 80, idDailySales: 2.6, idSpuPosition: 'T1', idProductPosition: '保留', malaysiaSales7d: 6, malaysiaSales30d: 28, malaysiaDailySales: 0.9, malaysiaSpuPosition: 'T1', malaysiaProductPosition: '保留' } },
  { id: '12', cells: { skuCode: 'AST-103-02', appSpu: 'AST-103', color: '藏蓝色', size: '39码', category: '女鞋', thaiSales7d: 28, thaiSales30d: 125, thaiDailySales: 4.1, thaiSpuPosition: 'T1', thaiProductPosition: '保留', philippinesSales7d: 20, philippinesSales30d: 90, philippinesDailySales: 2.9, philippinesSpuPosition: 'T1', philippinesProductPosition: '保留', idSales7d: 35, idSales30d: 155, idDailySales: 5.1, idSpuPosition: 'T1', idProductPosition: '保留', malaysiaSales7d: 12, malaysiaSales30d: 55, malaysiaDailySales: 1.8, malaysiaSpuPosition: 'T1', malaysiaProductPosition: '保留' } },
  { id: '13', cells: { skuCode: 'AST-103-03', appSpu: 'AST-103', color: '藏蓝色', size: '40码', category: '女鞋', thaiSales7d: 40, thaiSales30d: 180, thaiDailySales: 5.9, thaiSpuPosition: 'T1', thaiProductPosition: '保留', philippinesSales7d: 30, philippinesSales30d: 135, philippinesDailySales: 4.4, philippinesSpuPosition: 'T1', philippinesProductPosition: '保留', idSales7d: 50, idSales30d: 220, idDailySales: 7.2, idSpuPosition: 'T1', idProductPosition: '保留', malaysiaSales7d: 18, malaysiaSales30d: 80, malaysiaDailySales: 2.6, malaysiaSpuPosition: 'T1', malaysiaProductPosition: '保留' } },
];

/**
 * 读取已持久化的人工覆盖配置字典
 */
/**
 * 从 NestJS 后端数据库异步拉取真实已持久化的人工覆盖配置字典
 */
export async function fetchPersistedAllocations(country?: string): Promise<Record<string, { ratio: number; remark: string }>> {
  try {
    const res = await axiosForBackend.get<any[]>('/api/daily-inventory/allocations', {
      params: country ? { country } : undefined,
    });
    if (Array.isArray(res.data) && res.data.length > 0) {
      const overrides: Record<string, { ratio: number; remark: string }> = {};
      res.data.forEach((item) => {
        if (item.skuCode && item.country && item.skuReorderAllocationRatio !== null && item.skuReorderAllocationRatio !== undefined) {
          const key = `${item.skuCode}|${item.country}`;
          overrides[key] = {
            ratio: Number(item.skuReorderAllocationRatio),
            remark: item.remark || (item.source === 'manual_override' ? '人工覆盖比例' : '系统核定比例'),
          };
        }
      });
      const current = getSavedManualOverrides();
      const currentCountry = country?.trim();
      const previousOtherCountries = currentCountry
        ? Object.fromEntries(
            Object.entries(current).filter(
              ([key]) => !key.endsWith(`|${currentCountry}`),
            ),
          )
        : {};
      const next = { ...previousOtherCountries, ...overrides };
      saveManualOverrides(next);
      return next;
    }
  } catch (error) {
    logger.warn('Failed to fetch persisted allocations from backend, fallback to local', error);
  }
  return getSavedManualOverrides();
}

export function getSavedManualOverrides(): Record<string, { ratio: number; remark: string }> {
  try {
    const raw = localStorage.getItem(SAVED_OVERRIDES_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/**
 * 保存人工覆盖字典到 LocalStorage
 */
export function saveManualOverrides(overrides: Record<string, { ratio: number; remark: string }>): void {
  try {
    localStorage.setItem(SAVED_OVERRIDES_STORAGE_KEY, JSON.stringify(overrides));
  } catch (error) {
    logger.error('Failed to save manual overrides to localStorage', error);
  }
}

/**
 * 把分摊差异转换为批量接口载荷：审批申请与实际落库共用同一套映射口径。
 */
export function buildAllocationOverrideUpdates(
  diffs: AllocationDiffItem[],
  batchRemark?: string,
): SkuAllocationUpdateItem[] {
  return diffs.map((diff) => ({
    skuCode: diff.sku,
    spu: diff.spu,
    country: diff.country,
    ratio: diff.newSource === 'manual-override' ? diff.newRatio : null,
    remark:
      diff.remark ||
      batchRemark ||
      (diff.newSource === 'manual-override'
        ? '人工覆盖比例'
        : '恢复主表日均动销自动算'),
    oldRatio: diff.oldSource === 'manual-override' ? diff.oldRatio : null,
  }));
}

/**
 * 双写持久化 SKU 返单分摊覆盖到云端数据表与本地 PostgreSQL 数据库
 */
export async function persistAllocationOverrides(
  diffs: AllocationDiffItem[],
  operator = '当前操作人',
  batchRemark?: string,
): Promise<void> {
  if (diffs.length === 0) return;

  // 1. 调用 NestJS 后端原子批量接口 (写入 PostgreSQL 并落盘审计日志)
  const backendUpdates = buildAllocationOverrideUpdates(diffs, batchRemark);

  try {
    await axiosForBackend.patch('/api/daily-inventory/allocation/batch', {
      updates: backendUpdates,
      actorId: operator,
      batchId: `batch-${Date.now()}`,
      remark: batchRemark,
    });
  } catch (error: unknown) {
    logger.warn('颜色比例保存失败，保留草稿', error);
    throw error;
  }

  // 2. 更新本地缓存
  const current = getSavedManualOverrides();
  diffs.forEach((diff) => {
    if (diff.newSource === 'manual-override') {
      current[diff.key] = {
        ratio: diff.newRatio,
        remark: diff.remark || batchRemark || '人工覆盖比例',
      };
    } else {
      delete current[diff.key];
    }
  });
  saveManualOverrides(current);

  // 3. 记录本地审计日志 (用于客户端即时查看)
  const auditEntries: Array<Omit<ConfigAuditLogEntry, 'id' | 'timestamp'>> = diffs.map((diff) => ({
    operator,
    domain: 'reorder-allocation',
    domainName: 'SKU返单分摊',
    country: diff.country,
    spu: diff.spu,
    sku: diff.sku,
    fieldName: '人工覆盖比例',
    oldValue: diff.oldSource === 'manual-override' ? `${(diff.oldRatio * 100).toFixed(2)}%` : null,
    newValue: diff.newSource === 'manual-override' ? `${(diff.newRatio * 100).toFixed(2)}%` : null,
    changeType: diff.oldSource === 'manual-override'
      ? diff.newSource === 'manual-override' ? 'update' : 'delete'
      : 'create',
    remark: diff.remark || batchRemark || (diff.newSource === 'manual-override' ? '人工覆盖比例变更' : '恢复主表日均动销自动算'),
  }));
  addAuditLogs(auditEntries);
}

/**
 * 读取特定国家的前端临时草稿字典
 */
export function getCountryDrafts(country: DecisionCountryName): Record<string, AllocationDraftValue> {
  try {
    const raw = localStorage.getItem(`${DRAFT_STORAGE_PREFIX}${country}`);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

/**
 * 保存特定国家的前端临时草稿字典
 */
export function saveCountryDrafts(country: DecisionCountryName, drafts: Record<string, AllocationDraftValue>): void {
  try {
    const key = `${DRAFT_STORAGE_PREFIX}${country}`;
    if (Object.keys(drafts).length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(drafts));
    }
  } catch (error) {
    logger.error(`Failed to save drafts for ${country}`, error);
  }
}

/**
 * 清除特定国家的草稿
 */
export function clearCountryDrafts(country: DecisionCountryName): void {
  try {
    localStorage.removeItem(`${DRAFT_STORAGE_PREFIX}${country}`);
  } catch (error) {
    logger.error(`Failed to clear drafts for ${country}`, error);
  }
}

/**
 * 读取全局审计日志列表
 */
export function getAuditLogs(): ConfigAuditLogEntry[] {
  try {
    const raw = localStorage.getItem(AUDIT_LOGS_STORAGE_KEY);
    if (!raw) {
      const initialLogs: ConfigAuditLogEntry[] = [];
      localStorage.setItem(AUDIT_LOGS_STORAGE_KEY, JSON.stringify(initialLogs));
      return initialLogs;
    }
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

/**
 * 追加一条或多条审计日志
 */
export function addAuditLogs(entries: Array<Omit<ConfigAuditLogEntry, 'id' | 'timestamp'>>): void {
  try {
    const logs = getAuditLogs();
    const newEntries: ConfigAuditLogEntry[] = entries.map((e, idx) => ({
      ...e,
      id: `audit-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
    }));
    const updated = [...newEntries, ...logs].slice(0, 500); // 保留最新 500 条
    localStorage.setItem(AUDIT_LOGS_STORAGE_KEY, JSON.stringify(updated));
  } catch (error) {
    logger.error('Failed to add audit logs', error);
  }
}

/**
 * 清空指定业务域或全部审计日志
 */
export function clearAuditLogs(domain?: string): void {
  try {
    if (!domain) {
      localStorage.removeItem(AUDIT_LOGS_STORAGE_KEY);
    } else {
      const logs = getAuditLogs().filter((log) => log.domain !== domain);
      localStorage.setItem(AUDIT_LOGS_STORAGE_KEY, JSON.stringify(logs));
    }
  } catch (error) {
    logger.error('Failed to clear audit logs', error);
  }
}

/**
 * 导出审计日志为 CSV 文本
 */
export function exportAuditLogsToCsv(logs: Array<ConfigAuditLogEntry & { color?: string }>): string {
  const isEn = getActiveLocale() === 'en';
  const headers = [
    tStatic('时间', 'Time'),
    tStatic('操作人', 'Operator'),
    tStatic('业务模块', 'Module'),
    tStatic('销售国家', 'Country / Site'),
    tStatic('款号(SPU)', 'Style (SPU)'),
    tStatic('颜色', 'Color'),
    tStatic('SKU编码', 'SKU Code'),
    tStatic('修改字段', 'Field'),
    tStatic('修改前值', 'Before'),
    tStatic('修改后值', 'After'),
    tStatic('变更类型', 'Change Type'),
    tStatic('策略备注', 'Remark'),
  ];
  const changeTypeMap: Record<string, string> = {
    create: 'Create',
    update: 'Update',
    delete: 'Delete',
  };
  const rows = logs.map((log) => [
    `"${formatAuditTimestamp(log.timestamp)}"`,
    `"${log.operator}"`,
    `"${isEn ? tdStatic(log.domainName) : log.domainName}"`,
    `"${log.country ? (isEn ? translateCountryScope(log.country) : log.country) : '-'}"`,
    `"${log.spu || '-'}"`,
    `"${(log.color || '-').replace(/"/g, '""')}"`,
    `"${log.sku || '-'}"`,
    `"${isEn ? tdStatic(log.fieldName) : log.fieldName}"`,
    `"${log.oldValue != null ? (isEn ? tdStatic(String(log.oldValue)) : log.oldValue) : '-'}"`,
    `"${log.newValue != null ? (isEn ? tdStatic(String(log.newValue)) : log.newValue) : '-'}"`,
    `"${isEn ? (changeTypeMap[log.changeType] ?? log.changeType) : log.changeType}"`,
    `"${(log.remark || '').replace(/"/g, '""')}"`,
  ]);
  return '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

export { normalizeProductPositionTier };

function readPositionProp(
  loc: Partial<StyleColorPositionItem> | Record<string, string | null | undefined> | undefined,
  prop: string,
): string | null | undefined {
  if (!loc) return undefined;
  const val = (loc as Record<string, unknown>)[prop];
  if (typeof val === 'string') return val;
  if (val === null) return null;
  return undefined;
}

/**
 * 构建特定国家下的 SPU 分摊树与 SKU 列表
 */
export function buildSpuAllocationGroups(
  rawItems: Item[] | undefined,
  country: DecisionCountryName,
  savedOverrides: Record<string, { ratio: number; remark: string }>,
  drafts: Record<string, AllocationDraftValue>,
  decisionRowsByLegacyId?: ReadonlyMap<string, DecisionRowV2> | Map<string, DecisionRowV2> | Record<string, DecisionRowV2>,
): SpuAllocationGroup[] {
  const items = Array.isArray(rawItems) ? rawItems : [];
  const scope = COUNTRY_NAME_TO_SCOPE[country] || 'thai';
  const scopeFields = INVENTORY_SCOPE_FIELDS[scope];
  const savedStylePositions = getSavedStylePositions();
  // 旧键兼容只建一次索引，避免缺定位的每个 SKU 都扫描完整配置。
  const savedPositionsByColor = new Map<string, (typeof savedStylePositions)[string]>();
  for (const position of Object.values(savedStylePositions)) {
    if (!position.spu) continue;
    const key = JSON.stringify([position.spu.trim().toUpperCase(), position.color]);
    if (!savedPositionsByColor.has(key)) savedPositionsByColor.set(key, position);
  }
  const countryProp = SCOPE_TO_POSITION_PROP[scope];

  // 按 SPU 分组
  const spuMap = new Map<string, Item[]>();
  for (const item of items) {
    const skuCode = String(item.cells.skuCode || item.cells.sku || '').trim();
    let spu = String(item.cells.appSpu || item.cells.spu || '').trim();
    if (!spu && skuCode) {
      spu = skuCode.split('-')[0];
    }
    if (!spu) continue;
    const styleKey = spu.toUpperCase();
    const list = spuMap.get(styleKey) || [];
    list.push(item);
    spuMap.set(styleKey, list);
  }

  const groups: SpuAllocationGroup[] = [];

  for (const [styleKey, spuItems] of spuMap.entries()) {
    const spu = String(spuItems[0].cells.appSpu || spuItems[0].cells.spu || styleKey).trim();
    let totalWeightedDailySales = 0;
    let totalNonObsoleteWeightedSales = 0;
    const skuRecordsDraft: Array<{
      sku: string;
      color: string;
      colorImage?: string;
      size: string;
      productPosition: SkuPositionStatus | string;
      spuPosition?: SpuPositionTier | ProductPositionTier | string;
      skuPosition?: SkuPositionStatus;
      isObsolete?: boolean;
      isDiscontinued: boolean;
      sales7d: number;
      sales30d: number;
      sales90d: number;
      weightedDailySales: number;
      overrideRatio: number | null;
      remark: string;
      isOverridden: boolean;
      isDraft: boolean;
      key: string;
      availableStock?: number;
      inTransitStock?: number;
      item: Item;
    }> = [];

    // 第一遍提取 SKU 销售与定位数据
    for (const it of spuItems) {
      const sku = String(it.cells.skuCode || it.cells.sku || it.id || '').trim();
      const color = String(it.cells.color || it.cells.colorName || '').trim();
      const size = String(it.cells.size || it.cells.sizeName || '').trim();
      const key = `${sku}|${country}`;

      let sales7d = 0;
      let sales30d = 0;
      let sales90d = 0;
      let weightedDailySales = 0;
      let posRaw = '';

      let spuPosRaw = '';
      let skuPosRaw = '';
      let isObsolete = false;
      const isDiscontinued = String(it.cells.productStatus ?? '').trim() === '停售';
      let availableStock = 0;
      let inTransitStock = 0;
      let hasResolvedCountryMetrics = false;

      // 1. 尝试从已计算的 decisionRowsByLegacyId 中获取
      if (decisionRowsByLegacyId) {
        let decisionRow: DecisionRowV2 | undefined;
        if (decisionRowsByLegacyId instanceof Map || 'get' in decisionRowsByLegacyId) {
          const decisionMap = decisionRowsByLegacyId as ReadonlyMap<string, DecisionRowV2>;
          decisionRow = decisionMap.get(it.id) || decisionMap.get(sku);
        } else {
          const decisionRecord = decisionRowsByLegacyId as Record<string, DecisionRowV2>;
          decisionRow = decisionRecord[it.id] || decisionRecord[sku];
        }

        if (decisionRow && decisionRow.countries) {
          const cData = decisionRow.countries.find(
            (c) => c.countryName === country || (country === '印度尼西亚' && (c.countryName === '印度尼西亚' || c.countryCode === 'ID')) || c.countryCode === SCOPE_TO_COUNTRY_CODE[scope]
          );
          if (cData) {
            sales7d = cData.metrics.sales7d || 0;
            sales30d = cData.metrics.sales30d || 0;
            sales90d = cData.metrics.sales90d || 0;
            weightedDailySales = cData.metrics.weightedDailySales || 0;
            posRaw = cData.productPosition.value || '';
            spuPosRaw = cData.productPosition.spuPosition || '';
            skuPosRaw = cData.productPosition.skuPosition || '';
            isObsolete = Boolean(cData.productPosition.isObsolete);
            availableStock = cData.metrics.available || 0;
            inTransitStock = cData.metrics.inbound || 0;
            hasResolvedCountryMetrics = true;
          }
        }
      }

      // 2. 若未从 decisionRows 中拿到，则从 item.cells 字段提取
      if (!weightedDailySales && !sales7d && !sales30d) {
        if (scopeFields) {
          sales7d = toNum(it.cells[scopeFields.sales7d]);
          sales30d = toNum(it.cells[scopeFields.sales30d]);
          sales90d = toNum(it.cells[scopeFields.sales90d]);
          weightedDailySales = toNum(it.cells[scopeFields.dailySales]);
          posRaw = posRaw || String((scopeFields.productPosition ? it.cells[scopeFields.productPosition] : null) || (scope === 'thai' ? it.cells.productPosition : '') || '');
          spuPosRaw = spuPosRaw || String((scopeFields.spuPosition ? it.cells[scopeFields.spuPosition] : null) || '');
          skuPosRaw = skuPosRaw || String((scopeFields.skuPosition ? it.cells[scopeFields.skuPosition] : null) || '');
        }

        // 3. 兼容历史/别名字段
        if (scope === 'thai') {
          sales7d = sales7d || toNum(it.cells.thaiSales7d) || toNum(it.cells.thailand7dSale);
          sales30d = sales30d || toNum(it.cells.thaiSales30d) || toNum(it.cells.thailand30dSale);
          sales90d = sales90d || toNum(it.cells.thaiSales90d) || toNum(it.cells.thailand90dSale);
          weightedDailySales = weightedDailySales || toNum(it.cells.thaiDailySales) || toNum(it.cells.thailandDailySaleSafetyStock);
          posRaw = posRaw || String(it.cells.thaiProductPosition || '');
          spuPosRaw = spuPosRaw || String(it.cells.thaiSpuPosition || '');
          skuPosRaw = skuPosRaw || String(it.cells.thaiSkuPosition || '');
        } else if (scope === 'philippines') {
          sales7d = sales7d || toNum(it.cells.philippinesSales7d) || toNum(it.cells.philippines7dSales);
          sales30d = sales30d || toNum(it.cells.philippinesSales30d) || toNum(it.cells.philippines30dSales);
          sales90d = sales90d || toNum(it.cells.philippinesSales90d) || toNum(it.cells.philippines90dSales);
          weightedDailySales = weightedDailySales || toNum(it.cells.philippinesDailySales) || toNum(it.cells.philippinesDailySalesSafetyStock);
          posRaw = posRaw || String(it.cells.philippinesProductPosition || '');
          spuPosRaw = spuPosRaw || String(it.cells.philippinesSpuPosition || '');
          skuPosRaw = skuPosRaw || String(it.cells.philippinesSkuPosition || '');
        } else if (scope === 'indonesia') {
          sales7d = sales7d || toNum(it.cells.idSales7d) || toNum(it.cells.id7dSalesVolume);
          sales30d = sales30d || toNum(it.cells.idSales30d) || toNum(it.cells.id30dSalesVolume);
          sales90d = sales90d || toNum(it.cells.idSales90d) || toNum(it.cells.id90dSalesVolume);
          weightedDailySales = weightedDailySales || toNum(it.cells.idDailySales) || toNum(it.cells.idDailySalesSafetyStock);
          posRaw = posRaw || String(it.cells.idProductPosition || '');
          spuPosRaw = spuPosRaw || String(it.cells.idSpuPosition || '');
          skuPosRaw = skuPosRaw || String(it.cells.idSkuPosition || '');
        } else if (scope === 'malaysia') {
          sales7d = sales7d || toNum(it.cells.malaysiaSales7d) || toNum(it.cells.malaysia7dSales);
          sales30d = sales30d || toNum(it.cells.malaysiaSales30d) || toNum(it.cells.malaysia30dSales);
          sales90d = sales90d || toNum(it.cells.malaysiaSales90d) || toNum(it.cells.malaysia90dSales);
          weightedDailySales = weightedDailySales || toNum(it.cells.malaysiaDailySales) || toNum(it.cells.malaysiaDailySalesSafetyStock);
          posRaw = posRaw || String(it.cells.malaysiaProductPosition || '');
          spuPosRaw = spuPosRaw || String(it.cells.malaysiaSpuPosition || '');
          skuPosRaw = skuPosRaw || String(it.cells.malaysiaSkuPosition || '');
        } else if (scope === 'vietnam') {
          sales7d = sales7d || toNum(it.cells.vietnam7dSales) || toNum(it.cells.vietnamSales7d);
          sales30d = sales30d || toNum(it.cells.vietnam30dSales) || toNum(it.cells.vietnamSales30d);
          sales90d = sales90d || toNum(it.cells.vietnam90dSales) || toNum(it.cells.vietnamSales90d);
          weightedDailySales = weightedDailySales || toNum(it.cells.vietnamDailySalesSafetyStock) || toNum(it.cells.vietnamDailySales);
          posRaw = posRaw || String(it.cells.vietnamProductPosition || '');
          spuPosRaw = spuPosRaw || String(it.cells.vietnamSpuPosition || '');
          skuPosRaw = skuPosRaw || String(it.cells.vietnamSkuPosition || '');
        }

        // 默认按加权公式兜底
        if (!weightedDailySales && (sales7d > 0 || sales30d > 0)) {
          weightedDailySales = sales30d > 0 ? Number((sales30d / 30).toFixed(2)) : (sales7d > 0 ? Number((sales7d / 7).toFixed(2)) : 0);
        }
      }

      const colorKey = `${spu}|${color}`;
      const upperColorKey = `${spu.toUpperCase()}|${color}`;
      const spuProp = `${countryProp}Spu` as const;
      const skuProp = `${countryProp}Sku` as const;
      const savedLoc = savedStylePositions[colorKey]
        || savedStylePositions[upperColorKey]
        || savedPositionsByColor.get(JSON.stringify([spu.toUpperCase(), color]));

      // 款级款式定位提取 (仅读取已保存定位配置，禁止跨页混入定位页未保存草稿)
      const fallbackSpuTier = readPositionProp(savedLoc, countryProp);
      const matchedSpuTier =
        readPositionProp(savedLoc, spuProp) ||
        (fallbackSpuTier && !['保留', '无', '未标注'].includes(fallbackSpuTier) ? fallbackSpuTier : '');
      if (matchedSpuTier) {
        spuPosRaw = matchedSpuTier;
      }

      // 色级产品定位提取 (仅读取已保存定位配置，禁止跨页混入定位页未保存草稿)
      const matchedSkuStatus = readPositionProp(savedLoc, skuProp);
      if (matchedSkuStatus) {
        skuPosRaw = matchedSkuStatus;
      } else if (!skuPosRaw || skuPosRaw === '-' || skuPosRaw === '未标注') {
        const fallbackStatus = readPositionProp(savedLoc, countryProp);
        if (fallbackStatus && ['保留', '淘汰', '无', '未标注'].includes(fallbackStatus)) {
          skuPosRaw = fallbackStatus;
        }
      }

      if (scope === 'thai') {
        skuPosRaw = skuPosRaw || String(it.cells.thaiProductPosition || it.cells.productPosition || '');
        spuPosRaw = spuPosRaw || String(it.cells.thaiSpuPosition || it.cells.spuPosition || '');
      }
      // 规范化款式定位与产品定位
      const spuPosition = normalizeSpuPositionTier(spuPosRaw || (posRaw && !isPositionObsolete(posRaw) && !['保留', '无'].includes(posRaw) ? posRaw : ''));
      const skuPosition = normalizeSkuPositionStatus(skuPosRaw || posRaw);
      // 产品定位（Product Position）在业务语义上为色级在售定位（保留/淘汰/无/未标注），绝不能经由 normalizeProductPositionTier 映射为 T2
      const productPosition = skuPosition;

      if (!hasResolvedCountryMetrics && scopeFields) {
        availableStock = toNum(it.cells[scopeFields.available]);
        inTransitStock = toNum(it.cells[scopeFields.overseasTransit]);
      }
      if (
        classifyColorPositioning({
          productPosition:
            productPosition && productPosition !== '未标注'
              ? productPosition
              : skuPosition && skuPosition !== '未标注'
              ? skuPosition
              : null,
          spuPosition,
          isObsolete: isObsolete || isDiscontinued,
        }).status === 'eliminated'
      ) {
        isObsolete = true;
      }

      totalWeightedDailySales += weightedDailySales;
      if (!isObsolete) {
        totalNonObsoleteWeightedSales += weightedDailySales;
      }

      // 获取覆盖值：草稿优先 > 已保存覆盖 > null
      let overrideRatio: number | null = null;
      let remark = '';
      let isDraft = false;

      if (drafts[sku] !== undefined) {
        overrideRatio = drafts[sku].overrideRatio;
        remark = drafts[sku].remark || '';
        // 淘汰色的历史草稿不再参与展示、合计与保存，避免旧草稿改写淘汰比例。
        isDraft = !isObsolete;
      } else if (savedOverrides[key]) {
        overrideRatio = savedOverrides[key].ratio;
        remark = savedOverrides[key].remark || '';
      }

      const colorImage = String(it.cells.colorImage || it.cells.skuImage || it.cells.image || it.cells.imageUrl || '').trim();
      skuRecordsDraft.push({
        sku,
        color,
        size,
        productPosition,
        spuPosition,
        skuPosition,
        isObsolete,
        isDiscontinued,
        sales7d,
        sales30d,
        sales90d,
        weightedDailySales,
        overrideRatio,
        remark,
        isOverridden: overrideRatio !== null,
        isDraft,
        colorImage,
        availableStock,
        inTransitStock,
        key,
        item: it,
      });
    }

    // 第二遍计算 autoRatio 与 finalRatio
    const skus: SkuAllocationOverrideItem[] = [];
    let spuTotalFinalRatio = 0;
    let hasOverride = false;
    let hasDraft = false;
    let hasObsoleteSku = false;

    const rawGroupSpuPos =
      skuRecordsDraft.find((s) => s.spuPosition && s.spuPosition !== '未找到')?.spuPosition ||
      skuRecordsDraft[0]?.spuPosition;
    const normalizedGroupSpuPos = normalizeSpuPositionTier(rawGroupSpuPos);
    const isGroupSpuObsolete = isPositionObsolete(rawGroupSpuPos);
    const effectiveSpuPos =
      normalizedGroupSpuPos !== '未找到'
        ? (normalizedGroupSpuPos as SpuPositionTier)
        : undefined;

    for (const record of skuRecordsDraft) {
      if (isGroupSpuObsolete) {
        record.isObsolete = true;
        if (effectiveSpuPos) record.spuPosition = effectiveSpuPos;
      } else if (!record.spuPosition || record.spuPosition === '未找到') {
        if (effectiveSpuPos) record.spuPosition = effectiveSpuPos;
      }
      const recordObsolete = isGroupSpuObsolete || isSkuObsoleteItem(record);
      if (recordObsolete) hasObsoleteSku = true;
      let autoRatio = 0;
      if (recordObsolete) {
        // 淘汰款自动比例为 0.00%
        autoRatio = 0.0;
      } else if (totalNonObsoleteWeightedSales > 0) {
        autoRatio = record.weightedDailySales / totalNonObsoleteWeightedSales;
      } else if (skuRecordsDraft.length > 0) {
        // 若全款动销均为 0，均分
        const nonObsoleteCount = skuRecordsDraft.filter((s) => !isSkuObsoleteItem(s)).length;
        autoRatio = nonObsoleteCount > 0 ? (1.0 / nonObsoleteCount) : 0.0;
      }

      // 淘汰色只读，任何草稿/历史覆盖都不进入在售色合计，也不回写底表。
      const effectiveOverrideRatio = recordObsolete ? null : record.overrideRatio;
      const finalRatio =
        effectiveOverrideRatio !== null ? effectiveOverrideRatio : autoRatio;
      const source: 'manual-override' | 'auto-sales' =
        effectiveOverrideRatio !== null ? 'manual-override' : 'auto-sales';

      if (effectiveOverrideRatio !== null) hasOverride = true;
      if (record.isDraft && !recordObsolete) hasDraft = true;

      spuTotalFinalRatio += finalRatio;

      skus.push({
        key: record.key,
        sku: record.sku,
        spu,
        color: record.color,
        size: record.size,
        category: String(record.item?.cells.category || record.item?.cells.appReorderTypePmcCategory || '').trim(),
        productPosition: record.skuPosition === '无' ? '无' : record.productPosition,
        spuPosition: record.spuPosition || normalizedGroupSpuPos,
        skuPosition: record.skuPosition,
        isObsolete: recordObsolete || record.isObsolete,
        isDiscontinued: record.isDiscontinued,
        country,
        sales7d: record.sales7d,
        sales30d: record.sales30d,
        sales90d: record.sales90d,
        weightedDailySales: record.weightedDailySales,
        autoRatio,
        overrideRatio: effectiveOverrideRatio,
        finalRatio,
        source,
        colorImage: record.colorImage,
        availableStock: record.availableStock,
        inTransitStock: record.inTransitStock,
        remark: record.remark,
        isDraft: record.isDraft && !recordObsolete,
        firstOrderDate: (() => {
          const raw = record.item?.cells?.firstOrderDate;
          if (raw === undefined || raw === null) return null;
          const norm = String(raw).trim();
          return norm && norm !== '-' && norm !== '—' && norm !== '未标注' ? norm : null;
        })(),
      });
    }

    const firstItem = spuItems[0];
    let firstOrderDate: string | null = null;
    for (const it of spuItems) {
      const rawFod = it.cells?.firstOrderDate ? String(it.cells.firstOrderDate).trim() : null;
      if (rawFod && rawFod !== '-' && rawFod !== '—' && rawFod !== '未标注') {
        if (!firstOrderDate) {
          firstOrderDate = rawFod;
        } else {
          const tsNew = Date.parse(rawFod.replace(/[./]/g, '-'));
          const tsOld = Date.parse(firstOrderDate.replace(/[./]/g, '-'));
          if (!isNaN(tsNew) && (!isNaN(tsOld) ? tsNew < tsOld : true)) {
            firstOrderDate = rawFod;
          }
        }
      }
    }
    const category = String(firstItem?.cells?.category || firstItem?.cells?.appReorderTypePmcCategory || '鞋类').trim();
    const image = String(firstItem?.cells?.image || firstItem?.cells?.imageUrl || '').trim();
    const groupSpuPosition = rawGroupSpuPos || skus.find((s) => s.spuPosition && s.spuPosition !== '未找到')?.spuPosition || skus[0]?.spuPosition || skus[0]?.productPosition;
    const isAllObsolete = isGroupSpuObsolete || (skus.length > 0 && skus.every((s) => isSkuObsoleteItem(s)));
    const hasAnyPosition = skus.some((s) => {
      const pos = normalizeProductPositionTier(s.skuPosition || s.productPosition || s.spuPosition);
      return pos !== '未找到';
    }) || (groupSpuPosition ? normalizeProductPositionTier(groupSpuPosition) !== '未找到' : false);
    const hasActiveSkuPosition = skus.some((s) => {
      const spuTier = normalizeProductPositionTier(s.spuPosition);
      const skuStatus = normalizeSkuPositionStatus(s.skuPosition || s.productPosition);
      return spuTier !== '未找到' || skuStatus === '保留';
    });
    const isSpuPositionUnassigned = !groupSpuPosition || normalizeProductPositionTier(groupSpuPosition) === '未找到';
    const isUnpositioned =
      (!hasAnyPosition || (isSpuPositionUnassigned && !hasActiveSkuPosition)) &&
      (spuTotalFinalRatio <= 0.0005 || (!hasOverride && !hasDraft));
    if (
      !isAllObsolete &&
      hasObsoleteSku &&
      !hasDraft &&
      spuTotalFinalRatio > 0.0001 &&
      Math.abs(spuTotalFinalRatio - 1.0) > 0.0005
    ) {
      const activeSkus = skus.filter((s) => !isSkuObsoleteItem(s));
      if (activeSkus.length > 0) {
        let normalizedSum = 0;
        let anchorSku = activeSkus[0];
        for (const sku of activeSkus) {
          if (sku.finalRatio >= anchorSku.finalRatio) {
            anchorSku = sku;
          }
          const scaled = Number((sku.finalRatio / spuTotalFinalRatio).toFixed(4));
          sku.finalRatio = scaled;
          normalizedSum += scaled;
        }
        const remainder = Number((1.0 - normalizedSum).toFixed(4));
        if (Math.abs(remainder) > 0) {
          anchorSku.finalRatio = Number(
            Math.max(0, anchorSku.finalRatio + remainder).toFixed(4),
          );
        }
        spuTotalFinalRatio = 1.0;
      }
    }
    const isAllNonePosition = skus.length > 0 && skus.every((s) => s.skuPosition === '无' || s.productPosition === '无');
    const isNotAvailableInCountry = isAllNonePosition && spuTotalFinalRatio <= 0.0005;
    const isRatioSumBalanced = Math.abs(spuTotalFinalRatio - 1.0) <= 0.0005;
    const isBalanced = isUnpositioned || isAllObsolete || isNotAvailableInCountry || isRatioSumBalanced;
    const diffRatio = isAllObsolete || isUnpositioned || isNotAvailableInCountry ? 0 : spuTotalFinalRatio - 1.0;

    groups.push({
      spu,
      category,
      country,
      image,
      productPosition: groupSpuPosition,
      spuPosition: groupSpuPosition,
      isAllObsolete,
      isUnpositioned,
      skus,
      totalWeightedDailySales: Number(totalWeightedDailySales.toFixed(2)),
      totalFinalRatio: Number(spuTotalFinalRatio.toFixed(4)),
      isBalanced,
      diffRatio: Number(diffRatio.toFixed(4)),
      hasOverride,
      hasDraft,
      firstOrderDate,
    });
  }

  return groups;
}

/**
 * 智能推导品类与性别（女鞋/男鞋/通用）
 */
export function inferCategoryFromSpuOrSizes(
  category?: string,
  sizes?: string[],
  spu?: string,
): '女鞋' | '男鞋' | '童鞋' | '通用' {
  return inferShoeCategoryBySpuOrSizes(category, sizes, spu);
}

function isSkuObsoleteItem(s: {
  isObsolete?: boolean;
  productPosition?: string;
  skuPosition?: string;
  spuPosition?: string;
}): boolean {
  if (s.isObsolete) return true;
  if (isPositionObsolete(s.spuPosition)) return true;
  if (isPositionObsolete(s.skuPosition)) return true;
  if (isPositionObsolete(s.productPosition)) return true;
  return (
    classifyColorPositioning({
      productPosition:
        s.skuPosition && s.skuPosition !== '未找到'
          ? s.skuPosition
          : s.productPosition,
      spuPosition: s.spuPosition,
      isObsolete: s.isObsolete,
    }).status === 'eliminated'
  );
}

export type ConfirmedColorRatioLookup =
  | ReadonlyMap<string, number | null>
  | ((color: string) => number | null | undefined);

function lookupMaintainedConfirmedRatio(
  group: Pick<SpuAllocationGroup, 'country' | 'spu'>,
  color: string,
  lookup?: ConfirmedColorRatioLookup,
): number | null | undefined {
  if (!lookup) return undefined;
  const trimmedColor = color.trim();
  if (typeof lookup === 'function') return lookup(trimmedColor);
  const spuUpper = group.spu.trim().toUpperCase();
  return (
    lookup.get(`${normalizeCountryName(group.country)}__${spuUpper}__${trimmedColor}`) ??
    lookup.get(`${group.country}__${spuUpper}__${trimmedColor}`)
  );
}

function collectInactiveUnintroducedColors(
  skus: ReadonlyArray<SkuAllocationOverrideItem>,
  group: Pick<SpuAllocationGroup, 'country' | 'spu'>,
  groupHasRetained: boolean,
  confirmedRatioLookup?: ConfirmedColorRatioLookup,
): Set<string> {
  const result = new Set<string>();
  const colorMap = new Map<string, SkuAllocationOverrideItem[]>();
  for (const sku of skus) {
    const color = sku.color || '默认色';
    const list = colorMap.get(color);
    if (list) list.push(sku);
    else colorMap.set(color, [sku]);
  }
  colorMap.forEach((colorSkus, color) => {
    if (
      colorSkus.length > 0 &&
      colorSkus.every((sku) => isSkuInactiveUnintroduced(sku, group, groupHasRetained, confirmedRatioLookup))
    ) {
      result.add(color);
    }
  });
  return result;
}

function hasRetainedSkuInPool(
  skus: ReadonlyArray<Pick<SkuAllocationOverrideItem, 'skuPosition' | 'productPosition'>>,
): boolean {
  return skus.some((sku) => sku.skuPosition === '保留' || sku.productPosition === '保留');
}

function isSkuUnintroducedPosition(
  sku: Pick<SkuAllocationOverrideItem, 'skuPosition' | 'productPosition'>,
  groupHasRetainedSku: boolean,
): boolean {
  const raw =
    sku.skuPosition && sku.skuPosition !== '-' && sku.skuPosition !== '未标注' && sku.skuPosition !== '未找到'
      ? sku.skuPosition
      : sku.productPosition;
  const pos = String(raw ?? '').trim();
  if (pos === '无' || pos === '未在售' || pos === '未上架') return true;
  if (groupHasRetainedSku && (pos === '' || pos === '-' || pos === '未标注' || pos === '未找到')) return true;
  return false;
}

function isSkuInactiveUnintroduced(
  sku: Pick<SkuAllocationOverrideItem, 'color' | 'skuPosition' | 'productPosition' | 'isDraft' | 'finalRatio'>,
  group: Pick<SpuAllocationGroup, 'country' | 'spu'>,
  groupHasRetainedSku: boolean,
  confirmedRatioLookup?: ConfirmedColorRatioLookup,
  options?: { ignoreColorConfirmedRatio?: boolean },
): boolean {
  if (!isSkuUnintroducedPosition(sku, groupHasRetainedSku)) return false;
  if (sku.isDraft) return false;
  if (Math.abs(sku.finalRatio || 0) > 0.00001) return false;
  if (!options?.ignoreColorConfirmedRatio) {
    const maintained = lookupMaintainedConfirmedRatio(group, sku.color || '默认色', confirmedRatioLookup);
    if (typeof maintained === 'number' && Number.isFinite(maintained) && maintained > 0.00001) {
      return false;
    }
  }
  return true;
}

/**
 * 针对单个 SPU 进行【一键等比自动配平到 100%】
 * 规则：
 * 1. 淘汰色只读，不参与配平，也不生成清零草稿改写其底表比例；
 * 2. 识别真实在售或已分配的有效 SKU，避免将尾差填到空款/零销量项中；
 * 3. 若只存在微小尾差 (如 99.98% 差 0.02%)，直接补齐到当前占比最高的主推 SKU，绝不污染零动销空款；
 * 4. 若存在未覆盖项，按动销等比分摊剩余预算；
 * 5. 精确到 0.0001 (0.01%)，保证款内合计严格 100.00%。
 */
export function autoBalanceSpuGroup(
  group: SpuAllocationGroup,
  confirmedRatioLookup?: ConfirmedColorRatioLookup,
): Record<string, AllocationDraftValue> {
  const result: Record<string, AllocationDraftValue> = {};

  // 淘汰色只读：不参与配平，也不生成清零草稿去改写其底表比例。
  const nonObsoleteSkus = group.skus.filter((s) => !isSkuObsoleteItem(s));
  if (nonObsoleteSkus.length === 0) return result;

  // 只在在售色内部识别有效维护对象；未引入（无）且当前占比 0、无动销、无草稿的 SKU 不生成 0% 草稿
  const groupHasRetained = hasRetainedSkuInPool(nonObsoleteSkus);
  const participatingSkus = nonObsoleteSkus.filter(
    (s) =>
      !(
        isSkuInactiveUnintroduced(s, group, groupHasRetained, confirmedRatioLookup) &&
        (s.weightedDailySales || 0) <= 0
      ),
  );
  const candidatePool = participatingSkus.length > 0 ? participatingSkus : nonObsoleteSkus;

  const hasMaintainedConfirmedRatio = (s: SkuAllocationOverrideItem) => {
    const maintained = lookupMaintainedConfirmedRatio(group, s.color || '默认色', confirmedRatioLookup);
    return typeof maintained === 'number' && Number.isFinite(maintained) && maintained > 0.00001;
  };
  const activeSkus = candidatePool.filter(
    (s) => s.finalRatio > 0 || s.weightedDailySales > 0 || s.overrideRatio !== null || hasMaintainedConfirmedRatio(s),
  );
  const targetSkus = activeSkus.length > 0 ? activeSkus : candidatePool;

  if (targetSkus.length === 0) {
    return result;
  }

  // 统计当前 targetSkus 的当前比例总和
  let currentSum = 0;
  for (const sku of targetSkus) {
    currentSum += sku.finalRatio;
  }

  // 计算差额 (例如 1.0 - 0.9998 = +0.0002 即 +0.02%)
  const delta = Number((1.0 - currentSum).toFixed(4));

  // 寻找主推款 / 销量最高 / 占比最高的有效 SKU
  let maxSku = targetSkus[0];
  for (const sku of targetSkus) {
    if (
      sku.finalRatio > maxSku.finalRatio ||
      (sku.finalRatio === maxSku.finalRatio && sku.weightedDailySales > maxSku.weightedDailySales)
    ) {
      maxSku = sku;
    }
  }

  // 3. 情况 A: 如果只存在微小尾差 (如 delta 在 ±0.05% 即 ±0.0005 之内，且所有有效 SKU 已有比例)
  if (Math.abs(delta) > 0.00001 && Math.abs(delta) <= 0.0005 && currentSum > 0) {
    for (const sku of candidatePool) {
      if (targetSkus.some((t) => t.sku === sku.sku)) {
        if (sku.sku === maxSku.sku) {
          const adjusted = Math.max(0, Number((sku.finalRatio + delta).toFixed(4)));
          result[sku.sku] = {
            overrideRatio: adjusted,
            remark: tfStatic('自动微调配平 ({delta}%)', 'Auto fine-tune balance ({delta}%)', {
              delta: `${delta > 0 ? '+' : ''}${(delta * 100).toFixed(2)}`,
            }),
          };
        } else {
          result[sku.sku] = {
            overrideRatio: Number(sku.finalRatio.toFixed(4)),
            remark: sku.remark || tStatic('保留比例', 'Keep ratio'),
          };
        }
      } else {
        result[sku.sku] = {
          overrideRatio: 0.0,
          remark: tStatic('未分配款置0%', 'Unallocated SKU set to 0%'),
        };
      }
    }
    return result;
  }

  // 4. 情况 B: 存在未覆盖 SKU 或需要全款按动销等比重算归一
  const lockedSkus = new Set<string>();
  let lockedSum = 0;
  for (const sku of targetSkus) {
    if (sku.overrideRatio !== null) {
      lockedSkus.add(sku.sku);
      lockedSum += sku.overrideRatio;
    }
  }

  const unassignedSkus = targetSkus.filter((s) => !lockedSkus.has(s.sku));
  const remainingBudget = Math.max(0, Number((1.0 - lockedSum).toFixed(4)));

  if (unassignedSkus.length === 0 || remainingBudget <= 0.0001) {
    // 若所有 SKU 都已被覆盖，但总和不为 100%，按当前比例等比放大/缩小归一
    let allocatedSum = 0;
    for (const sku of targetSkus) {
      const scaled = currentSum > 0 ? (sku.finalRatio / currentSum) : (1 / targetSkus.length);
      const rounded = Number(scaled.toFixed(4));
      allocatedSum += rounded;
      result[sku.sku] = {
        overrideRatio: rounded,
        remark: tStatic('等比归一配平 100%', 'Proportional normalization to 100%'),
      };
    }
    // 补齐尾差给 maxSku
    const resDelta = Number((1.0 - allocatedSum).toFixed(4));
    if (Math.abs(resDelta) > 0.00001 && maxSku) {
      const prev = result[maxSku.sku]?.overrideRatio ?? 0;
      result[maxSku.sku] = {
        overrideRatio: Number((prev + resDelta).toFixed(4)),
        remark: tStatic('尾差归一补齐', 'Rounding residual adjustment'),
      };
    }
    return result;
  }

  // 按动销分配剩余预算
  let totalUnassignedSales = 0;
  for (const sku of unassignedSkus) {
    totalUnassignedSales += sku.weightedDailySales;
  }

  let distributedSum = 0;
  for (const sku of unassignedSkus) {
    const share = totalUnassignedSales > 0
      ? (sku.weightedDailySales / totalUnassignedSales)
      : (1 / unassignedSkus.length);
    const finalVal = Number((remainingBudget * share).toFixed(4));
    distributedSum += finalVal;
    result[sku.sku] = {
      overrideRatio: finalVal,
      remark: tStatic('动销等比自动分配', 'Sales-weighted auto allocation'),
    };
  }

  // 尾差补入 leadSku
  const finalDelta = Number((remainingBudget - distributedSum).toFixed(4));
  if (Math.abs(finalDelta) > 0.00001 && unassignedSkus.length > 0) {
    const leadSku = unassignedSkus[0];
    const curr = result[leadSku.sku]?.overrideRatio ?? 0;
    result[leadSku.sku] = {
      overrideRatio: Number((curr + finalDelta).toFixed(4)),
      remark: tStatic('动销分配+微差平衡', 'Sales allocation + rounding balance'),
    };
  }

  // 锁定项保留
  for (const sku of targetSkus) {
    if (lockedSkus.has(sku.sku)) {
      result[sku.sku] = {
        overrideRatio: sku.overrideRatio,
        remark: sku.remark || tStatic('保留人工覆盖值', 'Keep manual override'),
      };
    }
  }

  return result;
}

/**
 * 针对款号执行【颜色×尺码自动分配（基于加权销量与标准尺码曲线）】
 * 业务三层中的第 3 层加速器：
 * 1. 各颜色权重 W_color：按该颜色下所有在售尺码的加权日均销量总和推导占比；
 * 2. 尺码曲线 S_size：引用标准尺码曲线（智能推导男女鞋官方基准）；
 * 3. 矩阵相乘：Ratio(Color, Size) = W_color * S_size；
 * 4. 淘汰款置 0%，并自动归一配平为严格 100.00%。
 */
export function autoAllocateColorBySizeCurve(
  group: SpuAllocationGroup,
  country: DecisionCountryName,
  preferredCurve?: CountrySizeCurvePreset,
): Record<string, AllocationDraftValue> {
  const result: Record<string, AllocationDraftValue> = {};

  // 1. 区分在售与淘汰
  const nonObsoleteSkus = group.skus.filter((s) => !isSkuObsoleteItem(s));
  const obsoleteSkus = group.skus.filter((s) => isSkuObsoleteItem(s));
  const isAllObsolete = nonObsoleteSkus.length === 0;

  // 淘汰款置 0%（全款淘汰时例外，纳入分配）
  if (!isAllObsolete) {
    for (const obs of obsoleteSkus) {
      if (obs.overrideRatio === null) {
        result[obs.sku] = {
          overrideRatio: 0.0,
          remark: tStatic('淘汰款未覆盖清零 (0%)', 'Unoverridden discontinued SKU cleared to 0%'),
          isCustomManual: false,
        };
      }
    }
  }

  const candidateSkus = isAllObsolete ? group.skus : nonObsoleteSkus;
  if (candidateSkus.length === 0) {
    return result;
  }

  // 2. 确定尺码曲线 (智能识别男女品类)
  const inferredCat = inferCategoryFromSpuOrSizes(
    group.category,
    group.skus.map((s) => s.size),
    group.spu,
  );
  const curves = getCountrySizeCurves(country);
  const matchedCurve = preferredCurve ||
    curves.find((c) => c.category === inferredCat) ||
    curves.find((c) => c.category === group.category) ||
    curves[0] ||
    DEFAULT_OFFICIAL_SIZE_CURVES[0];
  const sizeRatios = indexSizeCurveRatios(matchedCurve);

  // 3. 按颜色聚合在售 SKU 与计算颜色权重
  const colorMap = new Map<string, { skus: SkuAllocationOverrideItem[]; totalSales: number }>();
  let totalNonObsoleteSales = 0;

  for (const sku of candidateSkus) {
    const color = sku.color || '默认色';
    let entry = colorMap.get(color);
    if (!entry) {
      entry = { skus: [], totalSales: 0 };
      colorMap.set(color, entry);
    }
    entry.skus.push(sku);
    entry.totalSales += sku.weightedDailySales;
    totalNonObsoleteSales += sku.weightedDailySales;
  }

  const colorCount = colorMap.size;
  let allocatedSum = 0;
  let maxSalesSku = candidateSkus[0];

  // 4. 遍历各颜色分配矩阵乘积
  for (const [colorName, colorData] of colorMap.entries()) {
    const colorWeight = totalNonObsoleteSales > 0
      ? (colorData.totalSales / totalNonObsoleteSales)
      : (1 / colorCount);

    // 计算当前颜色下实际拥有的尺码在曲线中的权重和
    let curveSumForColor = 0;
    for (const sku of colorData.skus) {
      const szRatio = sizeRatios[normalizeAllocationSizeLabel(sku.size)] ?? 0;
      curveSumForColor += szRatio;
    }

    for (const sku of colorData.skus) {
      const baseCurveRatio = sizeRatios[normalizeAllocationSizeLabel(sku.size)] ?? 0;
      const normalizedSizeRatio = curveSumForColor > 0
        ? (baseCurveRatio / curveSumForColor)
        : (1 / colorData.skus.length);

      const calculatedRatio = Number((colorWeight * normalizedSizeRatio).toFixed(4));
      allocatedSum += calculatedRatio;

      result[sku.sku] = {
        overrideRatio: calculatedRatio,
        remark: tfStatic('颜色动销×{curve}自动分配', 'Color sales x {curve} auto allocation', {
          curve: tdStatic(matchedCurve.name.replace(/^8\.17\s*/, '')),
        }),
      };

      if (sku.weightedDailySales > maxSalesSku.weightedDailySales) {
        maxSalesSku = sku;
      }
    }
  }

  // 5. 尾差归一配平至严格 100.00% (1.0000)
  const residual = Number((1.0 - allocatedSum).toFixed(4));
  if (Math.abs(residual) > 0.00001 && maxSalesSku) {
    const prev = result[maxSalesSku.sku]?.overrideRatio ?? 0;
    const adjusted = Math.max(0, Number((prev + residual).toFixed(4)));
    result[maxSalesSku.sku] = {
      overrideRatio: adjusted,
      remark: tfStatic('颜色动销×{curve}自动分配 (含微差配平)', 'Color sales x {curve} auto allocation (balanced)', {
        curve: tdStatic(matchedCurve.name.replace(/^8\.17\s*/, '')),
      }),
    };
  }

  return result;
}

/**
 * 【颜色级比例维护】把运营维护的颜色占比摊分到款内各 SKU。
 * 业务口径与取值链一致：生效比例 = 颜色比例 × 尺码比例。
 * 1. 目标颜色按运营输入的占比生效；
 * 2. 其余在售颜色按各自当前占比等比吸收差额，保证款内合计 100.00%；
 * 3. 颜色内部按该颜色现有尺码结构等比摊分，结构缺失时回退标准尺码曲线；
 * 4. 淘汰颜色保持底表比例只读，不参与分配，也不生成清零草稿。
 */
export interface ApplyColorLevelRatioOptions {
  autoBalanceOthers?: boolean;
  confirmedRatioLookup?: ConfirmedColorRatioLookup;
}

function indexSizeCurveRatios(curve?: CountrySizeCurvePreset): Record<string, number> {
  return Object.fromEntries(Object.entries(curve?.ratios ?? {}).map(([size, ratio]) => [normalizeAllocationSizeLabel(size), ratio]));
}

export function applyColorLevelRatio(
  group: SpuAllocationGroup,
  country: DecisionCountryName,
  colorName: string,
  targetColorRatio: number,
  adjacentTarget?: { colorName: string; targetRatio: number },
  batchTargets?: ReadonlyMap<string, number>,
  options?: ApplyColorLevelRatioOptions,
): Record<string, AllocationDraftValue> | null {
  // 淘汰色只读：既不参与颜色分配，也不生成清零草稿覆盖其底表比例。
  const pool = group.skus.filter((sku) => !isSkuObsoleteItem(sku));
  if (pool.length === 0) return null;

  const groupHasRetained = hasRetainedSkuInPool(pool);
  const selectColorTargetSkus = (colorSkus: SkuAllocationOverrideItem[]) => {
    const active = colorSkus.filter(
      (sku) =>
        !isSkuInactiveUnintroduced(sku, group, groupHasRetained, options?.confirmedRatioLookup, {
          ignoreColorConfirmedRatio: true,
        }),
    );
    return active.length > 0 ? active : colorSkus;
  };

  const colorTotals = new Map<string, number>();
  for (const sku of pool) {
    const color = sku.color || '默认色';
    colorTotals.set(color, (colorTotals.get(color) ?? 0) + sku.finalRatio);
  }
  if (!colorTotals.has(colorName)) return null;

  const nextColorRatio = Math.max(0, Math.min(1, targetColorRatio));
  const curves = getCountrySizeCurves(country);
  const inferredCategory = inferCategoryFromSpuOrSizes(group.category, group.skus.map((sku) => sku.size), group.spu);
  const sizeRatios = indexSizeCurveRatios(curves.find((curve) => curve.category === inferredCategory)
    || curves.find((curve) => curve.category === group.category) || curves[0]);
  const curveWeight = (sku: SkuAllocationOverrideItem) => sizeRatios[normalizeAllocationSizeLabel(sku.size)] ?? 0;

  // 手动输入单颜色数值场景：不自动配平其它颜色，仅将目标颜色比例分摊至该颜色内部有效 SKU
  if (options?.autoBalanceOthers === false) {
    const colorSkus = selectColorTargetSkus(pool.filter((sku) => (sku.color || '默认色') === colorName));
    if (colorSkus.length === 0) return null;

    const innerTotal = colorSkus.reduce((sum, sku) => sum + sku.finalRatio, 0);
    const curveSum = colorSkus.reduce((sum, sku) => sum + curveWeight(sku), 0);

    let allocated = 0;
    let anchorSku = colorSkus[0];
    const result: Record<string, AllocationDraftValue> = {};

    colorSkus.forEach((sku) => {
      let share: number;
      if (innerTotal > 0.0001) {
        share = sku.finalRatio / innerTotal;
      } else if (curveSum > 0.0001) {
        share = curveWeight(sku) / curveSum;
      } else {
        share = 1 / colorSkus.length;
      }
      const ratio = Number((nextColorRatio * share).toFixed(4));
      allocated += ratio;
      if (sku.finalRatio >= anchorSku.finalRatio) anchorSku = sku;
      result[sku.sku] = {
        overrideRatio: ratio,
        remark: tfStatic('维护颜色占比 {pct}%', 'Maintained color share {pct}%', {
          pct: (nextColorRatio * 100).toFixed(2),
        }),
      };
    });

    const residual = Number((nextColorRatio - allocated).toFixed(4));
    if (Math.abs(residual) > 0.00001) {
      const prev = result[anchorSku.sku]?.overrideRatio ?? 0;
      result[anchorSku.sku] = {
        ...result[anchorSku.sku],
        overrideRatio: Math.max(0, Number((prev + residual).toFixed(4))),
      };
    }

    return result;
  }

  const inactiveUnintroducedColors = collectInactiveUnintroducedColors(
    pool,
    group,
    groupHasRetained,
    options?.confirmedRatioLookup,
  );

  const otherColors = Array.from(colorTotals.keys()).filter(
    (color) => color !== colorName && !inactiveUnintroducedColors.has(color),
  );
  const otherTotal = otherColors.reduce((sum, color) => sum + (colorTotals.get(color) ?? 0), 0);

  const colorTargets = new Map<string, number>();
  if (batchTargets) {
    batchTargets.forEach((ratio, color) => colorTargets.set(color, ratio));
  } else if (adjacentTarget && colorTotals.has(adjacentTarget.colorName)) {
    colorTotals.forEach((ratio, color) => {
      if (
        color === colorName ||
        color === adjacentTarget.colorName ||
        !inactiveUnintroducedColors.has(color)
      ) {
        colorTargets.set(color, ratio);
      }
    });
    colorTargets.set(colorName, nextColorRatio);
    colorTargets.set(
      adjacentTarget.colorName,
      Math.max(0, Math.min(1, adjacentTarget.targetRatio)),
    );
  } else if (otherColors.length === 0) {
    colorTargets.set(colorName, 1);
  } else if (otherTotal > 0.0001) {
    const scale = Math.max(0, 1 - nextColorRatio) / otherTotal;
    colorTargets.set(colorName, nextColorRatio);
    otherColors.forEach((color) => colorTargets.set(color, (colorTotals.get(color) ?? 0) * scale));
  } else {
    const evenShare = Math.max(0, 1 - nextColorRatio) / otherColors.length;
    colorTargets.set(colorName, nextColorRatio);
    otherColors.forEach((color) => colorTargets.set(color, evenShare));
  }

  const result: Record<string, AllocationDraftValue> = {};

  for (const [color, colorTarget] of colorTargets.entries()) {
    const colorSkus = selectColorTargetSkus(pool.filter((sku) => (sku.color || '默认色') === color));
    if (colorSkus.length === 0) continue;

    const innerTotal = colorSkus.reduce((sum, sku) => sum + sku.finalRatio, 0);
    const curveSum = colorSkus.reduce((sum, sku) => sum + curveWeight(sku), 0);

    let allocated = 0;
    let anchorSku = colorSkus[0];
    colorSkus.forEach((sku) => {
      let share: number;
      if (innerTotal > 0.0001) {
        share = sku.finalRatio / innerTotal;
      } else if (curveSum > 0.0001) {
        share = curveWeight(sku) / curveSum;
      } else {
        share = 1 / colorSkus.length;
      }
      const ratio = Number((colorTarget * share).toFixed(4));
      allocated += ratio;
      if (sku.finalRatio >= anchorSku.finalRatio) anchorSku = sku;
      result[sku.sku] = {
        overrideRatio: ratio,
        remark:
          color === colorName
            ? `维护颜色占比 ${(nextColorRatio * 100).toFixed(2)}%`
            : '颜色占比自动配平',
      };
    });

    const residual = Number((colorTarget - allocated).toFixed(4));
    if (Math.abs(residual) > 0.00001) {
      const prev = result[anchorSku.sku]?.overrideRatio ?? 0;
      result[anchorSku.sku] = {
        ...result[anchorSku.sku],
        overrideRatio: Math.max(0, Number((prev + residual).toFixed(4))),
      };
    }
  }

  // 款级尾差配平：颜色级维护后保证款内合计严格 100.00%（1.0000）
  const allocatedTotal = Object.values(result).reduce(
    (sum, draft) => sum + (draft.overrideRatio ?? 0),
    0,
  );
  const totalResidual = Number((1 - allocatedTotal).toFixed(4));
  if (Math.abs(totalResidual) > 0.00001) {
    const findAnchor = (allowTargetColor: boolean, allowZeroRatio: boolean) => {
      let bestSku: string | null = null;
      let bestRatio = allowZeroRatio ? -1 : 0;
      for (const sku of pool) {
        if (result[sku.sku] === undefined) continue;
        if (!allowTargetColor && (sku.color || '默认色') === colorName) continue;
        const current = result[sku.sku]?.overrideRatio ?? 0;
        if (current > bestRatio) {
          bestRatio = current;
          bestSku = sku.sku;
        }
      }
      return bestSku;
    };
    const skipTargetColor = colorTargets.size > 1 && otherColors.length > 0;
    const anchorSkuCode =
      (skipTargetColor ? findAnchor(false, false) : null) ||
      findAnchor(true, false) ||
      (skipTargetColor ? findAnchor(false, true) : null) ||
      findAnchor(true, true);
    if (anchorSkuCode) {
      const prev = result[anchorSkuCode]?.overrideRatio ?? 0;
      result[anchorSkuCode] = {
        ...result[anchorSkuCode],
        overrideRatio: Math.max(0, Number((prev + totalResidual).toFixed(4))),
      };
    }
  }

  return result;
}

export function applyColorRatioTargets(
  group: SpuAllocationGroup,
  country: DecisionCountryName,
  targets: ReadonlyMap<string, number>,
  confirmedRatioLookup?: ConfirmedColorRatioLookup,
): Record<string, AllocationDraftValue> {
  const activeSkus = group.skus.filter((sku) => !isSkuObsoleteItem(sku));
  const groupHasRetained = hasRetainedSkuInPool(activeSkus);
  const totals = new Map<string, number>();
  activeSkus.forEach((sku) => {
    const color = sku.color || '默认色';
    totals.set(color, (totals.get(color) || 0) + sku.finalRatio);
  });
  const inactiveUnintroducedColors = collectInactiveUnintroducedColors(
    activeSkus,
    group,
    groupHasRetained,
    confirmedRatioLookup,
  );
  // 参考比例中的淘汰色直接忽略，不写入、也不要求其合计为 100%；在售色再按相对占比归一。
  const obsoleteColors = new Set(
    group.skus.filter((sku) => isSkuObsoleteItem(sku)).map((sku) => sku.color || '默认色'),
  );
  const applicableTargets = new Map<string, number>();
  const skippedInactiveZeroTargets = new Map<string, number>();
  let obsoleteTargetSum = 0;
  for (const [color, ratio] of targets) {
    if (totals.has(color)) {
      if (
        inactiveUnintroducedColors.has(color) &&
        Number.isFinite(ratio) &&
        ratio >= 0 &&
        ratio <= 0.00001
      ) {
        skippedInactiveZeroTargets.set(color, ratio);
        continue;
      }
      applicableTargets.set(color, ratio);
    } else if (obsoleteColors.has(color)) {
      if (Number.isFinite(ratio) && ratio > 0) obsoleteTargetSum += ratio;
    } else throw new Error(tfStatic('【{color}】没有在售尺码，无法应用比例', '[{color}] has no active sizes; cannot apply ratio', { color }));
  }
  if (applicableTargets.size === 0 && skippedInactiveZeroTargets.size > 0) {
    skippedInactiveZeroTargets.forEach((ratio, color) => applicableTargets.set(color, ratio));
  }
  if (!applicableTargets.size || !totals.size) throw new Error(tStatic('没有可维护的在售颜色', 'No active colors available to maintain'));
  for (const [color, ratio] of applicableTargets) {
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) {
      throw new Error(tfStatic('【{color}】比例必须在 0% 到 100% 之间', '[{color}] ratio must be between 0% and 100%', { color }));
    }
  }
  const targetSum = [...applicableTargets.values()].reduce((sum, ratio) => sum + ratio, 0);
  const remainingColors = [...totals.keys()].filter(
    (color) => !applicableTargets.has(color) && !inactiveUnintroducedColors.has(color),
  );
  if ((remainingColors.length > 0 && targetSum > 1.0001) ||
      (!remainingColors.length && Math.abs(targetSum + obsoleteTargetSum - 1) > 0.005)) {
    throw new Error(tStatic('所选颜色比例合计超过 100%，或全款比例未配平，请检查后重新应用', 'Selected color ratios exceed 100% or the style is unbalanced. Please check and retry.'));
  }
  const next = new Map(applicableTargets);
  if (!remainingColors.length) {
    if (targetSum <= 0) throw new Error(tStatic('没有可应用的销量参考', 'No sales reference available to apply'));
    next.forEach((ratio, color) => next.set(color, ratio / targetSum));
  } else {
    const remainingTotal = remainingColors.reduce((sum, color) => sum + (totals.get(color) || 0), 0);
    remainingColors.forEach((color) => next.set(color,
      Math.max(0, 1 - targetSum) * (remainingTotal > 0 ? (totals.get(color) || 0) / remainingTotal : 1 / remainingColors.length),
    ));
  }
  const [firstColor, firstRatio] = [...next.entries()][0];
  return applyColorLevelRatio(group, country, firstColor, firstRatio, undefined, next, {
    confirmedRatioLookup,
  }) || {};
}

export function calculateAllocationDiffs(
  groups: SpuAllocationGroup[],
  country: DecisionCountryName,
  savedOverrides: Record<string, { ratio: number; remark: string }>,
  drafts: Record<string, AllocationDraftValue>,
): AllocationDiffItem[] {
  const diffs: AllocationDiffItem[] = [];

  for (const group of groups) {
    for (const skuItem of group.skus) {
      const draft = drafts[skuItem.sku];
      if (draft === undefined) continue;
      // 淘汰色只读：历史草稿不生成差异、不提交保存。
      if (isSkuObsoleteItem(skuItem)) continue;

      const key = `${skuItem.sku}|${country}`;
      const saved = savedOverrides[key];
      const oldRatio = saved ? saved.ratio : skuItem.autoRatio;
      if (skuItem.isDiscontinued && oldRatio === 0 && draft.overrideRatio === 0 && !draft.colorBaseline?.version) continue;
      const oldSource: 'manual-override' | 'auto-sales' = saved ? 'manual-override' : 'auto-sales';

      const newRatio = draft.overrideRatio !== null ? draft.overrideRatio : skuItem.autoRatio;
      const newSource: 'manual-override' | 'auto-sales' = draft.overrideRatio !== null ? 'manual-override' : 'auto-sales';
      const remark = draft.remark || (saved?.remark || '');

      // 如果新值与旧值相同且来源相同，不算有效变更
      if (Math.abs(oldRatio - newRatio) < 0.0001 && oldSource === newSource && remark === (saved?.remark || '')) {
        continue;
      }

      diffs.push({
        key,
        sku: skuItem.sku,
        spu: group.spu,
        color: skuItem.color,
        size: skuItem.size,
        country,
        productPosition: skuItem.productPosition,
        oldRatio: Number(oldRatio.toFixed(4)),
        newRatio: Number(newRatio.toFixed(4)),
        diffRatio: Number((newRatio - oldRatio).toFixed(4)),
        oldSource,
        newSource,
        remark,
        colorBaseline: draft.colorBaseline,
      });
    }
  }

  return diffs;
}


// ---------------------------------------------------------------------------
// 尺码曲线（服务端为唯一权威来源）
//
// 约束（P4）：
// 1. 曲线列表只来自 GET /api/daily-inventory/size-curves；失败即报错，
//    不再回退 8.17 出厂常量或 localStorage，也不把本地缓存当作保存成功；
// 2. 任何维护动作都走现有审批入口 submitSizeCurveChange，并携带 baseVersion；
// 3. 保存失败保留调用方草稿，不修改本地已生效模板；
// 4. 重置 (reset) 由服务端以初次导入的 31 条权威模板复位，前端不再回退 8.17。
// ---------------------------------------------------------------------------

export { DEFAULT_OFFICIAL_SIZE_CURVES };
export type { SizeCategoryType };

export const SIZE_CURVES_ENDPOINT = '/api/daily-inventory/size-curves';
export const SIZE_CURVES_HISTORY_ENDPOINT = '/api/daily-inventory/size-curves/history';
export const SIZE_CURVES_SMOOTHED_REF_ENDPOINT =
  '/api/daily-inventory/size-curves/smoothed-reference';
export const COLOR_RATIOS_ENDPOINT = '/api/daily-inventory/color-ratios';

export interface SmoothedSizeCurveDeviation {
  size: string;
  smoothedPct: number;
  currentPct: number;
  diffPct: number;
  absDiffPct: number;
}

export interface SmoothedSizeCurveReferenceItem {
  country: string;
  category: string;
  sizeSegment: string;
  sourceLabel: string;
  method: string;
  participatingDays: number;
  archiveDates: string[];
  latestSampleSkuCount: number;
  smoothedRatios: Record<string, number>;
  currentTemplateId: string | null;
  currentTemplateName: string | null;
  currentIsActive: boolean | null;
  currentRatios: Record<string, number> | null;
  deviations: SmoothedSizeCurveDeviation[];
  maxDeviation: SmoothedSizeCurveDeviation | null;
}

export interface SmoothedSizeCurveReferenceOutput {
  status: 'ready' | 'empty' | 'table_not_ready' | 'degraded';
  sourceLabel: string | null;
  latestArchiveDate: string | null;
  windowDays: number;
  participatingDays: number;
  archiveDates: string[];
  items: SmoothedSizeCurveReferenceItem[];
  message?: string;
}

/**
 * 只读查询近 N 日（默认 7 日）各（国家×品类×码段）等权平滑参考尺码曲线。
 * 后端或网络异常时优雅降级返回 degraded 状态，绝不阻塞模板查看/手工编辑或弹窗报错。
 */
export async function fetchSmoothedSizeCurveReference(
  windowDays = 7,
): Promise<SmoothedSizeCurveReferenceOutput> {
  const safeWindowDays = Math.max(
    1,
    Math.min(90, Math.floor(Number.isFinite(windowDays) ? windowDays : 7)),
  );
  try {
    const resp = await axiosForBackend.get<SmoothedSizeCurveReferenceOutput>(
      SIZE_CURVES_SMOOTHED_REF_ENDPOINT,
      {
        params: { windowDays: safeWindowDays },
      },
    );
    const data = resp?.data;
    if (data && typeof data === 'object' && Array.isArray(data.items)) {
      return data;
    }
    return {
      status: 'empty',
      sourceLabel: null,
      latestArchiveDate: null,
      windowDays: safeWindowDays,
      participatingDays: 0,
      archiveDates: [],
      items: [],
      message: tStatic('暂无尺码曲线每日原始归档数据。', 'No daily raw size-curve archive data available yet.'),
    };
  } catch (error) {
    logger.warn('获取 7 日平滑尺码曲线参考失败，已优雅降级', error);
    return {
      status: 'degraded',
      sourceLabel: null,
      latestArchiveDate: null,
      windowDays: safeWindowDays,
      participatingDays: 0,
      archiveDates: [],
      items: [],
      message: tStatic('平滑参考接口暂不可用，可继续手动维护或稍后重试。', 'Smoothed reference API temporarily unavailable; continue manual edits or retry later.'),
    };
  }
}

let cachedSizeCurves: CountrySizeCurvePreset[] | null = null;
let fetchPromise: Promise<CountrySizeCurvePreset[]> | null = null;

/** 曲线缓存快照；null 表示尚未成功加载（页面应显示未就绪，不得回退 8.17） */
export function getCachedSizeCurves(country?: DecisionCountryName): CountrySizeCurvePreset[] | null {
  if (!cachedSizeCurves || cachedSizeCurves.length === 0) return null;
  return country ? cachedSizeCurves.filter((c) => c.country === country) : cachedSizeCurves;
}

/** 丢弃本地曲线缓存（测试与登出场景使用） */
export function invalidateSizeCurveCache(): void {
  cachedSizeCurves = null;
  fetchPromise = null;
}

/**
 * 拉取服务端尺码曲线。请求失败时直接抛错，由页面展示失败态与重试入口。
 */
export async function fetchCountrySizeCurves(
  country?: DecisionCountryName,
  forceRefresh = false,
): Promise<CountrySizeCurvePreset[]> {
  if (cachedSizeCurves && !forceRefresh && !country) {
    return cachedSizeCurves;
  }
  if (!forceRefresh && fetchPromise) {
    return fetchPromise;
  }

  const request = (async () => {
    const resp = await axiosForBackend.get<{ items: CountrySizeCurvePreset[] }>(SIZE_CURVES_ENDPOINT, {
      params: country ? { country } : undefined,
    });
    const items = Array.isArray(resp?.data?.items) ? resp.data.items : [];
    if (!country) {
      cachedSizeCurves = items;
      return items;
    }
    const others = (cachedSizeCurves || []).filter((c) => c.country !== country);
    cachedSizeCurves = [...others, ...items];
    return items;
  })();

  fetchPromise = request;
  try {
    return await request;
  } finally {
    fetchPromise = null;
  }
}

/**
 * 同步读取已缓存的曲线；未加载或加载失败时返回空数组，不回退出厂常量。
 * 需要可靠数据的调用方请改用 fetchCountrySizeCurves 并处理失败态。
 */
export function getCountrySizeCurves(country: DecisionCountryName): CountrySizeCurvePreset[] {
  return getCachedSizeCurves(country) ?? [];
}

export interface SizeCurveMutationTarget {
  id: string;
  country?: DecisionCountryName;
  category?: SizeCategoryType;
  /** 编辑时读到的权威版本，作为审批的 baseVersion 并发校验依据 */
  version?: number;
  contentFingerprint?: string;
  sizeSegment?: string;
}

function toSizeCurveTarget(target: string | SizeCurveMutationTarget): SizeCurveMutationTarget {
  return typeof target === 'string' ? { id: target } : target;
}

function buildSizeCurveItem(
  target: string | SizeCurveMutationTarget,
  action: SizeCurveActionType,
  extra: Partial<SizeCurveUpdateItem> = {},
): SizeCurveUpdateItem {
  const base = toSizeCurveTarget(target);
  return {
    id: base.id,
    action,
    country: base.country || '泰国',
    category: base.category || '通用',
    sizeSegment: base.sizeSegment,
    baseVersion: base.version,
    ...(base.contentFingerprint ? { expectedFingerprint: base.contentFingerprint } : {}),
    ...extra,
  };
}

/** 提交曲线变更审批；提交成功后尽力刷新缓存，刷新失败不影响提交事实 */
export async function submitSizeCurveChange(
  updates: SizeCurveUpdateItem[],
  remark?: string,
): Promise<SizeCurveSaveResult> {
  const access = toInventoryAccessState(await fetchInventoryAccess(), false);
  if (access.canApplyDirectly) {
    const batch = await saveMaintenanceBatch({ domain: 'size-curve', updates, remark });
    await fetchCountrySizeCurves(undefined, true);
    return { mode: 'applied', batch };
  }
  const resp = await axiosForBackend.post<SubmitInventoryConfigChangeResult>(
    '/api/inventory-config-changes',
    {
      domain: 'size-curve',
      updates,
      remark: remark || tStatic('尺码曲线维护变更', 'Size curve update'),
    },
  );
  try {
    await fetchCountrySizeCurves(undefined, true);
  } catch (err) {
    logger.warn('尺码曲线变更已提交，但刷新服务端曲线缓存失败，页面稍后重试', err);
  }
  return resp.data;
}

/** 保存（新建/修改）模板；失败向上抛出，调用方保留草稿 */
export async function saveCustomSizeCurve(
  curve: CountrySizeCurvePreset,
  remark?: string,
): Promise<SizeCurveSaveResult> {
  const action: SizeCurveActionType = curve.version === undefined ? 'create' : 'update';
  const item = buildSizeCurveItem(
    {
      id: curve.id,
      country: curve.country,
      category: curve.category,
      version: curve.version,
      contentFingerprint: curve.contentFingerprint,
      sizeSegment: curve.sizeSegment,
    },
    action,
    {
      name: curve.name,
      ratios: curve.ratios,
      isDefault: curve.isDefault,
      onPlateSegments: curve.onPlateSegments,
      isActive: curve.isActive,
    },
  );
  return submitSizeCurveChange(
    [item],
    remark || (action === 'create' ? tStatic('新建尺码模板', 'Create size curve template') : tStatic('修改尺码模板', 'Update size curve template')),
  );
}

/** 删除模板；失败向上抛出，本地不做乐观删除 */
export async function deleteCustomSizeCurve(
  target: string | SizeCurveMutationTarget,
  remark?: string,
): Promise<SizeCurveSaveResult> {
  return submitSizeCurveChange([buildSizeCurveItem(target, 'delete')], remark || tStatic('删除自定义尺码模板', 'Delete custom size curve template'));
}

/**
 * 恢复为初次导入的 31 条权威模板比例（服务端执行）。
 * 不再使用 8.17 出厂常量，也不再写 localStorage 冒充成功。
 */
export async function resetOfficialSizeCurve(
  target: string | SizeCurveMutationTarget,
  remark?: string,
): Promise<SizeCurveSaveResult> {
  return submitSizeCurveChange(
    [buildSizeCurveItem(target, 'reset')],
    remark || tStatic('重置为初次导入的 31 条权威模板比例', 'Reset to initial 31 baseline curve templates'),
  );
}

/** 设为该国该品类默认基准 */
export async function setDefaultSizeCurve(
  target: string | SizeCurveMutationTarget,
  remark?: string,
): Promise<SizeCurveSaveResult> {
  return submitSizeCurveChange(
    [buildSizeCurveItem(target, 'set_default', { isDefault: true })],
    remark || tStatic('设为默认尺码基准', 'Set as default size curve baseline'),
  );
}

/** 启用/停用码段模板（携带 baseVersion 与 expectedFingerprint 并发校验） */
export async function setSizeCurveActive(
  target: string | SizeCurveMutationTarget,
  isActive: boolean,
  remark?: string,
): Promise<SizeCurveSaveResult> {
  return submitSizeCurveChange(
    [buildSizeCurveItem(target, 'update', { isActive })],
    remark || (isActive ? tStatic('启用码段模板', 'Enable size curve template') : tStatic('停用码段模板', 'Disable size curve template')),
  );
}

/** 回退到历史版本（action=restore，携带 restoreVersion / restoreAuditId 与 baseVersion） */
export async function restoreSizeCurveVersion(
  target: string | SizeCurveMutationTarget,
  restoreVersion?: number | null,
  remark?: string,
  restoreAuditId?: string,
): Promise<SizeCurveSaveResult> {
  const hasValidVersion =
    typeof restoreVersion === 'number' && Number.isFinite(restoreVersion) && restoreVersion > 0;
  const versionLabel = hasValidVersion ? `v${restoreVersion}` : tStatic('历史快照', 'historical snapshot');
  return submitSizeCurveChange(
    [
      buildSizeCurveItem(target, 'restore', {
        ...(hasValidVersion ? { restoreVersion } : {}),
        ...(restoreAuditId ? { restoreAuditId } : {}),
      }),
    ],
    remark || tfStatic('回退到历史版本 {version}', 'Rollback to version {version}', { version: versionLabel }),
  );
}

export type { SizeCurveHistoryEntry, GetSizeCurveHistoryOutput, GetAllSizeCurveHistoryOutput };

function normalizeLegacyOrRichHistoryEntry(
  raw: Record<string, unknown>,
  fallbackTemplateId: string,
): SizeCurveHistoryEntry {
  if (typeof raw.actionType === 'string' && typeof raw.actionLabel === 'string') {
    return raw as unknown as SizeCurveHistoryEntry;
  }

  const details = (raw.details && typeof raw.details === 'object' ? raw.details : {}) as Record<string, unknown>;
  const oldSnap = buildSizeCurveAuditSnapshot(details.oldValues as Record<string, unknown> | undefined);
  const newSnap = buildSizeCurveAuditSnapshot(details.newValues as Record<string, unknown> | undefined);
  const ratioDiffs = Array.isArray(raw.ratioDiffs)
    ? (raw.ratioDiffs as SizeCurveHistoryEntry['ratioDiffs'])
    : computeSizeCurveRatioDiffs(oldSnap?.ratios, newSnap?.ratios);

  const rawAction = String(raw.action || 'update');
  const oldActive = oldSnap ? oldSnap.isActive : null;
  const newActive = newSnap ? newSnap.isActive : typeof raw.isActive === 'boolean' ? raw.isActive : null;
  const statusChange =
    oldActive !== null && newActive !== null && oldActive !== newActive
      ? { from: oldActive, to: newActive }
      : null;

  const source = inferSizeCurveAuditSource(
    rawAction,
    details,
    (raw.actorId as string | null) ?? (raw.createdBy as string | null) ?? null,
  );

  const classified = classifySizeCurveAuditAction({
    rawAction,
    oldActive,
    newActive,
    ratioDiffs,
    hasMetaChange: hasSizeCurveMetaChange(oldSnap, newSnap),
  });

  const versionVal =
    typeof raw.version === 'number' && Number.isFinite(raw.version)
      ? raw.version
      : newSnap?.version ?? oldSnap?.version ?? null;
  const ratiosVal = (raw.ratios as Record<string, number> | null | undefined) ?? newSnap?.ratios ?? oldSnap?.ratios ?? null;
  const tplId = String(raw.templateId || raw.targetId || newSnap?.templateId || oldSnap?.templateId || fallbackTemplateId);

  return {
    id: String(raw.id || `${tplId}-${raw.createdAt || versionVal || Math.random()}`),
    templateId: tplId,
    templateName: String(raw.templateName || newSnap?.name || oldSnap?.name || tplId),
    country: String(raw.country || newSnap?.country || oldSnap?.country || ''),
    category: String(raw.category || newSnap?.category || oldSnap?.category || ''),
    sizeSegment: String(raw.sizeSegment || newSnap?.sizeSegment || oldSnap?.sizeSegment || ''),
    action: rawAction,
    actionType: classified.actionType,
    actionLabel: rawAction === 'set_default' ? '设为默认' : classified.actionLabel,
    source,
    sourceLabel: resolveSizeCurveSourceLabel(source),
    actorId: (raw.actorId as string | null) ?? (raw.createdBy as string | null) ?? null,
    remark: (raw.remark as string | null) ?? (typeof details.remark === 'string' ? details.remark : null) ?? null,
    createdAt: raw.createdAt ? String(raw.createdAt) : '',
    version: versionVal,
    previousVersion: oldSnap?.version ?? null,
    isActive: newActive,
    previousIsActive: oldActive,
    statusChange,
    ratios: ratiosVal,
    previousRatios: oldSnap?.ratios ?? null,
    ratioDiffs,
    changedFields: Array.isArray(raw.changedFields) ? (raw.changedFields as string[]) : [],
    canRestore: Boolean(ratiosVal && Object.keys(ratiosVal).length > 0 && classified.actionType !== 'delete'),
    restoreVersion: versionVal,
    restoreAuditId: raw.id ? String(raw.id) : null,
  };
}

/** 读取模板历史版本（GET /size-curves/:id/history），完整保留修改、启停与多维表同步轨迹 */
export async function fetchSizeCurveHistory(curveId: string): Promise<GetSizeCurveHistoryOutput> {
  const resp = await axiosForBackend.get<GetSizeCurveHistoryOutput | { rows?: unknown[]; items?: unknown[] } | unknown[]>(
    `${SIZE_CURVES_ENDPOINT}/${encodeURIComponent(curveId)}/history`,
  );
  const data = resp?.data as unknown;
  const rawList = Array.isArray(data)
    ? data
    : Array.isArray((data as { items?: unknown[] })?.items)
      ? (data as { items: unknown[] }).items
      : Array.isArray((data as { rows?: unknown[] })?.rows)
        ? (data as { rows: unknown[] }).rows
        : [];
  const items = rawList
    .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === 'object' && !Array.isArray(row)))
    .filter((row) => row.action !== undefined || row.version !== undefined || row.details !== undefined)
    .map((row) => normalizeLegacyOrRichHistoryEntry(row, curveId));

  const currentVersion =
    data && typeof data === 'object' && !Array.isArray(data) && typeof (data as GetSizeCurveHistoryOutput).currentVersion === 'number'
      ? (data as GetSizeCurveHistoryOutput).currentVersion
      : items[0]?.version ?? null;

  return {
    templateId: curveId,
    currentVersion,
    items,
    rows: items,
  };
}

/** 读取指定国家或全部尺码曲线的操作与同步流水（含已删除模板） */
export async function fetchAllSizeCurveHistory(
  country?: DecisionCountryName | string,
  limit = 120,
): Promise<GetAllSizeCurveHistoryOutput> {
  const resp = await axiosForBackend.get<GetAllSizeCurveHistoryOutput>(SIZE_CURVES_HISTORY_ENDPOINT, {
    params: { ...(country ? { country } : {}), limit },
  });
  const items = Array.isArray(resp?.data?.items)
    ? resp.data.items.map((row) => normalizeLegacyOrRichHistoryEntry(row as unknown as Record<string, unknown>, row.templateId || ''))
    : [];
  return {
    items,
    total: typeof resp?.data?.total === 'number' ? resp.data.total : items.length,
  };
}

/** 判断模板是否相对初次基准被修改（以服务端 isModified / initialRatios 为准） */
export function isOfficialSizeCurveModified(curveOrId: string | SizeCurveMutationTarget): boolean {
  const id = typeof curveOrId === 'string' ? curveOrId : curveOrId.id;
  const target = cachedSizeCurves?.find((c) => c.id === id) || (typeof curveOrId === 'object' ? (curveOrId as CountrySizeCurvePreset) : undefined);
  if (!target) return false;
  if (target.isModified !== undefined) return Boolean(target.isModified);
  if (target.initialRatios) {
    return JSON.stringify(target.ratios) !== JSON.stringify(target.initialRatios);
  }
  const official = OFFICIAL_31_SIZE_CURVE_TEMPLATES.find(
    (t) =>
      t.id === target.id ||
      (t.country === target.country &&
        t.category === target.category &&
        t.sizeSegment === target.sizeSegment),
  );
  if (!official) {
    return typeof target.version === 'number' && target.version > 1;
  }
  if (target.isActive !== undefined && Boolean(target.isActive) !== Boolean(official.isActive)) {
    return true;
  }
  const targetEntries = Object.entries(target.ratios || {});
  const officialEntries = Object.entries(official.weights || {});
  if (targetEntries.length !== officialEntries.length) return true;
  for (const [rawSize, rawRatio] of targetEntries) {
    const cleanSize = rawSize.replace('码', '').trim();
    const officialWeight = official.weights[cleanSize] ?? official.weights[rawSize];
    if (officialWeight === undefined) return true;
    const pct = rawRatio > 1 ? rawRatio : rawRatio * 100;
    if (Math.abs(pct - officialWeight) > 0.05) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 颜色确认比例（权威：Base 宽表 → 平台镜像；页面只写确认值本身）
// ---------------------------------------------------------------------------

/** 保存阶段：synced=Base 与镜像均完成；base_saved=Base 已保存但镜像未完成 */
export type ColorRatioSyncStage = 'synced' | 'base_saved';

/** 列表行与本地回执共享的同步状态：服务端 GET 会叠加最新保存流水 */
export type ColorRatioSyncState = ColorRatioSyncStatus | ColorRatioSyncStage;

export interface MaintainedColorRatio extends ConfirmedColorRatioRecord {
  syncStatus?: ColorRatioSyncState;
  /** 保存流水批次号；镜像未完成时用于重试同一批次 */
  requestId?: string;
  /** 保存流水中的失败原因，供页面展示处置依据 */
  syncError?: string;
  /** 服务端把最新复核 items 合并进主列表时携带的批次比较结果 */
  variation?: ColorRatioReviewVariation | null;
}

export interface ColorRatioSaveInput {
  country: string;
  spu: string;
  color: string;
  /** 0 ~ 1 小数；null 表示清空确认值（不写 0） */
  confirmedRatio: number | null;
  /** 编辑时读到的权威版本（兼容 Base 字符串版本），用于并发校验 */
  expectedVersion?: number | string;
  /** 失败重试时复用同一批次 */
  requestId?: string;
  /** 操作人标识 */
  operator?: string;
}

export interface ColorRatioSaveReceipt extends MaintainedColorRatio {
  syncStatus: ColorRatioSyncStage;
  requestId: string;
  syncError?: string;
}

/** 批次比较结果（来自最新成功销量批次，用于 ±20% 标记与原因） */
export interface ColorRatioReviewVariation {
  country?: string;
  spu?: string;
  color?: string;
  currentSales30d?: number | null;
  baselineSales30d?: number | null;
  baselineDate?: string | null;
  deltaRatio?: number | null;
  isAnomaly?: boolean;
  needsReview?: boolean;
  status?: string | null;
}

export interface ColorRatioReviewSuggestionRow {
  country?: string;
  spu?: string;
  color?: string;
  positioning?: ColorPositioningStatus | string | null;
  confirmedRatio?: number | null;
  /** 后端 items 契约字段：近 30 天建议 */
  suggestedRatio?: number | null;
  suggestedRatio30d?: number | null;
  /** 后端 items 契约字段：近 90 天参考 */
  suggestedRatio90d?: number | null;
  sales30d?: number | null;
  sales90d?: number | null;
  status?: string | null;
  reviewStatus?: string | null;
  notes?: string | null;
  reviewRequired?: boolean | null;
  reason?: string | null;
  /** 与上一成功批次的销量比较结果 */
  variation?: ColorRatioReviewVariation | null;
}

export interface ColorRatioReviewFlagRow {
  country?: string;
  spu?: string;
  color?: string;
  kind?: string | null;
  status?: string | null;
  changeRatio?: number | null;
  description?: string | null;
  batchId?: string | null;
  createdAt?: string | null;
}

export interface ColorRatioReviewSourceBatch {
  batchId?: string | null;
  salesBatchId?: string | null;
  businessDate?: string | null;
  generatedAt?: string | null;
}

export interface ColorRatioReviewBundle {
  suggestions: ColorRatioReviewSuggestionRow[];
  flags: ColorRatioReviewFlagRow[];
  sourceBatch: ColorRatioReviewSourceBatch | null;
  generatedAt: string | null;
  /** 复核周期（上海自然日，形如 2026-10-20） */
  cycle?: string | null;
  /** 上次对比基准复核周期（形如 2026-10-05） */
  baselineCycle?: string | null;
  /** 可选历史复核基准周期列表（供运营切换显示对比，如 ['2026-10-20', '2026-10-05']） */
  availableCycles?: string[];
  /** 最新成功销量批次身份 */
  batchId?: string | null;
  businessDate?: string | null;
  notification?: unknown;
  /** 周期执行状态，与已保存的建议及最新销量批次分别展示。 */
  cycleState?: ColorReviewCycleStatePayload | null;
}

/** 复核调度结果：批次未就绪时服务端返回 skipped 与原因 */
export interface ColorRatioReviewScheduleResult {
  skipped?: boolean;
  reason?: string;
  cycle?: string;
  batchId?: string;
  businessDate?: string;
  generatedAt?: string;
  items?: ColorRatioReviewSuggestionRow[];
  notification?: unknown;
}

/**
 * 批次比较是否超 ±20% 异动：优先采用服务端 isAnomaly，
 * 其次按 deltaRatio 严格超过 0.2 回退判定，最后才看状态文本。
 */
export function isColorRatioVariationAnomaly(
  variation: ColorRatioReviewVariation | null | undefined,
): boolean {
  if (!variation) return false;
  if (typeof variation.isAnomaly === 'boolean') return variation.isAnomaly;
  const deltaRatio = variation.deltaRatio;
  if (
    typeof deltaRatio === 'number' &&
    Number.isFinite(deltaRatio) &&
    Math.abs(deltaRatio) > 0.2
  ) {
    return true;
  }
  return /anomal/.test(String(variation.status ?? '').toLowerCase());
}

/** 列表行同步状态的处置口径：none=已完成；retry=可按批次重试；wait=镜像推进中；reconfirm=刷新后重新确认 */
export type ColorRatioSyncDisposition = 'none' | 'retry' | 'wait' | 'reconfirm';

export function colorRatioSyncDisposition(
  syncStatus: ColorRatioSyncState | null | undefined,
): ColorRatioSyncDisposition {
  if (!syncStatus || syncStatus === 'synced') return 'none';
  if (syncStatus === 'base_saved') return 'retry';
  if (syncStatus === 'pending_mirror') return 'wait';
  return 'reconfirm';
}

/** 依据 reviewStatus 与批次比较结果判定是否需要人工复核 */
export function isColorRatioReviewRequired(
  row: ColorRatioReviewSuggestionRow,
): boolean {
  const variation = row.variation ?? null;
  if (variation?.needsReview || isColorRatioVariationAnomaly(variation)) {
    return true;
  }
  const status = String(
    row.reviewStatus ?? row.status ?? variation?.status ?? '',
  ).toLowerCase();
  return /review|pending|flag|anomal/.test(status);
}

/** 保存批次的 requestId 复用（同一款色同一目标值失败重试不换批次） */
const pendingColorRatioRequests = new Map<string, string>();

function colorRatioRequestSignature(input: ColorRatioSaveInput): string {
  return JSON.stringify({
    country: input.country,
    spu: input.spu,
    color: input.color,
    confirmedRatio: input.confirmedRatio,
    expectedVersion:
      input.expectedVersion === undefined || input.expectedVersion === null
        ? null
        : String(input.expectedVersion),
  });
}

function readAxiosErrorMessage(error: unknown, fallback: string): string {
  const response = (error as { response?: { data?: { message?: unknown } } })?.response?.data;
  if (typeof response?.message === 'string' && response.message.trim() !== '') return tdStatic(response.message);
  const rawMessage = (error as { message?: unknown })?.message;
  if (typeof rawMessage === 'string' && rawMessage.trim() !== '') return tdStatic(rawMessage);
  return fallback;
}

/** 校验回执：身份、确认值（null 与 0 区分）与同步状态缺一不可 */
function verifyColorRatioReceipt(receipt: unknown, input: ColorRatioSaveInput): ColorRatioSaveReceipt {
  const row = receipt as Partial<ColorRatioSaveReceipt> | null;
  if (!row || typeof row !== 'object') {
    throw new Error(tStatic('保存回执为空，不能确认颜色确认值已保存。', 'Save receipt is empty; cannot confirm color ratio was saved.'));
  }
  if (row.country !== input.country || row.spu !== input.spu || row.color !== input.color) {
    throw new Error(tStatic('保存回执与提交款色不匹配，不能确认已保存。', 'Save receipt does not match submitted style/color; cannot confirm save.'));
  }
  const submitted = input.confirmedRatio === null ? null : Number(input.confirmedRatio);
  const returned = row.confirmedRatio === null || row.confirmedRatio === undefined ? null : Number(row.confirmedRatio);
  const ratioMatched =
    submitted === null ? returned === null : returned !== null && Math.abs(returned - submitted) <= 1e-6;
  if (!ratioMatched) {
    throw new Error(tStatic('保存回执确认值与提交值不一致，不能确认已保存。', 'Saved receipt ratio differs from submitted value; cannot confirm save.'));
  }
  if (row.syncStatus !== 'synced' && row.syncStatus !== 'base_saved') {
    throw new Error(tStatic('保存回执缺少同步状态，不能确认已保存。', 'Save receipt missing sync status; cannot confirm save.'));
  }
  return row as ColorRatioSaveReceipt;
}

/** 查询国家 × 款色确认比例与建议（含 baseRecordId/version/syncStatus） */
export async function fetchColorRatios(country?: string, spu?: string): Promise<MaintainedColorRatio[]> {
  const resp = await axiosForBackend.get<MaintainedColorRatio[] | { items?: MaintainedColorRatio[] }>(
    COLOR_RATIOS_ENDPOINT,
    { params: { country, spu } },
  );
  const data = resp.data;
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.items) ? data.items : [];
}

/**
 * 保存单个国家 × 款色的确认比例。
 * - 只写这一条确认值，不自动均摊、不改动同款其他颜色；
 * - 乐观锁使用 expectedVersion；
 * - 失败抛出并保留批次号，调用方保留草稿；base_saved 表示 Base 已保存、镜像未完成。
 */
export async function saveColorRatio(input: ColorRatioSaveInput): Promise<ColorRatioSaveReceipt> {
  const signature = colorRatioRequestSignature(input);
  const requestId = input.requestId || pendingColorRatioRequests.get(signature) || crypto.randomUUID();
  if (!input.requestId) pendingColorRatioRequests.set(signature, requestId);
  try {
    const resp = await axiosForBackend.post<ColorRatioSaveReceipt>(COLOR_RATIOS_ENDPOINT, {
      country: input.country,
      spu: input.spu,
      color: input.color,
      confirmedRatio: input.confirmedRatio,
      expectedVersion:
        input.expectedVersion === undefined || input.expectedVersion === null
          ? undefined
          : String(input.expectedVersion),
      requestId,
    });
    const receipt = verifyColorRatioReceipt(resp.data, input);
    // 服务端在缺失 requestId 时会自行生成权威批次号；未完成镜像时必须采用回执批次，
    // 否则重试会落到另一个批次，无法续接同一 Base 保存记录。
    const effectiveRequestId = receipt.requestId || requestId;
    if (receipt.syncStatus === 'synced') {
      pendingColorRatioRequests.delete(signature);
    } else if (!input.requestId) {
      pendingColorRatioRequests.set(signature, effectiveRequestId);
    }
    return { ...receipt, requestId: effectiveRequestId };
  } catch (error) {
    throw new Error(readAxiosErrorMessage(error, tStatic('颜色确认比例保存失败，草稿已保留，请重试。', 'Failed to save color ratio; draft preserved—please retry.')));
  }
}

/** 重试未完成的镜像同步；成功后回执为 synced */
export async function retryColorRatioSync(requestId: string): Promise<ColorRatioSaveReceipt> {
  try {
    const resp = await axiosForBackend.post<ColorRatioSaveReceipt>(
      `${COLOR_RATIOS_ENDPOINT}/retry/${encodeURIComponent(requestId)}`,
    );
    const receipt = resp.data as Partial<ColorRatioSaveReceipt> | null;
    if (!receipt || (receipt.syncStatus !== 'synced' && receipt.syncStatus !== 'base_saved')) {
      throw new Error(tStatic('重试回执缺少同步状态，不能确认已同步。', 'Retry receipt missing sync status; cannot confirm sync.'));
    }
    return { ...(receipt as ColorRatioSaveReceipt), requestId: receipt.requestId || requestId };
  } catch (error) {
    throw new Error(readAxiosErrorMessage(error, tStatic('重试镜像同步失败，请稍后重试。', 'Failed to retry mirror sync. Please try again later.')));
  }
}

interface CachedReviewEntry {
  bundle: ColorRatioReviewBundle;
  timestamp: number;
}
const reviewBundleCache = new Map<string, CachedReviewEntry>();
const inflightReviewPromises = new Map<string, Promise<ColorRatioReviewBundle>>();
const REVIEW_CACHE_TTL_MS = 30_000;
const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

/** 清空 5/20 复核建议本地内存缓存（触发新调度或手工刷新时调用） */
export function clearColorRatioReviewCache(): void {
  reviewBundleCache.clear();
  inflightReviewPromises.clear();
}

/** 查询 5/20 复核建议与销量波动标记（只读，不覆盖人工确认值） */
export async function fetchColorRatioReview(params?: { country?: string; force?: boolean; baselineCycle?: string }): Promise<ColorRatioReviewBundle> {
  const cacheKey = `${params?.country ? normalizeCountryName(params.country) : '__all__'}_${params?.baselineCycle || '__default__'}`;
  const now = Date.now();
  if (!params?.force && !isTestEnv) {
    const cached = reviewBundleCache.get(cacheKey);
    if (cached && now - cached.timestamp < REVIEW_CACHE_TTL_MS) {
      return cached.bundle;
    }
    const inflight = inflightReviewPromises.get(cacheKey);
    if (inflight) return inflight;
  }

  const promise = (async () => {
    try {
  const resp = await axiosForBackend.get<unknown>(`${COLOR_RATIOS_ENDPOINT}/review`, {
    params: {
      ...(params?.country ? { country: params.country } : {}),
      ...(params?.baselineCycle ? { baselineCycle: params.baselineCycle } : {}),
    },
  });
  const data = (resp?.data || {}) as {
    suggestions?: ColorRatioReviewSuggestionRow[];
    flags?: ColorRatioReviewFlagRow[];
    items?: ColorRatioReviewSuggestionRow[];
    sourceBatch?: ColorRatioReviewSourceBatch | null;
    cycle?: string | null;
    baselineCycle?: string | null;
    availableCycles?: string[];
    batchId?: string | null;
    businessDate?: string | null;
    generatedAt?: string | null;
    notification?: unknown;
    cycleState?: ColorReviewCycleStatePayload | null;
  };
  const rawItems = Array.isArray(data.items)
    ? data.items
    : Array.isArray(data.suggestions)
      ? data.suggestions
      : [];
  const suggestions = rawItems.map((row) => ({
    ...row,
    suggestedRatio30d: row.suggestedRatio30d ?? row.suggestedRatio ?? null,
    reviewRequired:
      row.reviewRequired === undefined || row.reviewRequired === null
        ? isColorRatioReviewRequired(row)
        : row.reviewRequired,
  }));
  const flags = Array.isArray(data.flags)
    ? data.flags
    : suggestions
        .filter((row) => row.reviewRequired)
        .map((row) => ({
          country: row.country,
          spu: row.spu,
          color: row.color,
          kind: 'review_required',
          status: row.reviewStatus ?? row.status ?? row.variation?.status ?? null,
          changeRatio:
            typeof row.variation?.deltaRatio === 'number'
              ? row.variation.deltaRatio
              : null,
          description: row.reason ?? row.notes ?? null,
          batchId: data.batchId ?? null,
          createdAt: data.generatedAt ?? null,
        }));
  const hasBatchIdentity =
    Boolean(data.batchId) || Boolean(data.businessDate) || Boolean(data.generatedAt);
  const result: ColorRatioReviewBundle = {
    suggestions,
    flags,
    sourceBatch:
      data.sourceBatch ??
      (hasBatchIdentity
        ? {
            batchId: data.batchId ?? null,
            businessDate: data.businessDate ?? null,
            generatedAt: data.generatedAt ?? null,
          }
        : null),
    generatedAt: data.generatedAt ?? null,
    cycle: data.cycle ?? null,
    baselineCycle: data.baselineCycle ?? null,
    availableCycles: Array.isArray(data.availableCycles) ? data.availableCycles : [],
    batchId: data.batchId ?? null,
    businessDate: data.businessDate ?? null,
    notification: data.notification,
    cycleState: data.cycleState ?? null,
  };
      reviewBundleCache.set(cacheKey, { bundle: result, timestamp: Date.now() });
      return result;
    } finally {
      inflightReviewPromises.delete(cacheKey);
    }
  })();

  inflightReviewPromises.set(cacheKey, promise);
  return promise;
}

/** 触发上海 5/20 复核调度；批次未就绪时返回 skipped 与原因，不伪造建议 */
export async function triggerColorReviewSchedule(
  targetDate?: string,
): Promise<ColorRatioReviewScheduleResult> {
  clearColorRatioReviewCache();
  const resp = await axiosForBackend.post<ColorRatioReviewScheduleResult>(
    `${COLOR_RATIOS_ENDPOINT}/review-schedule`,
    targetDate ? { targetDate } : {},
  );
  const data = resp?.data;
  if (!data || typeof data !== 'object') {
    throw new Error(tStatic('复核调度接口未返回结果。', 'Review schedule API returned no result.'));
  }
  return data;
}

export interface ColorReviewRuleConfig {
  scheduleDays: number[];
  divergenceThreshold: number;
  /** 单款3色及以内（≤3色）30d比例偏差告警阈值（百分比），默认 10 */
  thresholdFewColors?: number;
  /** 单款3色以上（>3色）30d比例偏差告警阈值（百分比），默认 5 */
  thresholdManyColors?: number;
  recipientGroupIds?: string[];
  recipientGroupNames?: string[];
  recipientUserIds?: string[];
  enabled?: boolean;
}

const COLOR_REVIEW_RULE_STORAGE_KEY = 'allocation_review_rule_v2';
const COLOR_REVIEW_RULE_EVENT = 'color-review-rule-updated';

export function getColorReviewRuleConfig(configs?: Config[]): ColorReviewRuleConfig {
  let scheduleDays = [5, 20];
  let divergenceThreshold = 20;
  let thresholdFewColors = 10;
  let thresholdManyColors = 5;
  let recipientGroupIds: string[] = [];
  let recipientGroupNames: string[] = [];
  let recipientUserIds: string[] = [];
  let enabled = true;

  try {
    const saved = localStorage.getItem(COLOR_REVIEW_RULE_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed?.scheduleDays) && parsed.scheduleDays.length > 0) {
        scheduleDays = parsed.scheduleDays.map(Number).filter((n: number) => Number.isFinite(n) && n >= 1 && n <= 31);
      }
      if (typeof parsed?.divergenceThreshold === 'number' && parsed.divergenceThreshold > 0) {
        divergenceThreshold = parsed.divergenceThreshold;
      }
      if (typeof parsed?.thresholdFewColors === 'number' && parsed.thresholdFewColors > 0) {
        thresholdFewColors = parsed.thresholdFewColors;
      }
      if (typeof parsed?.thresholdManyColors === 'number' && parsed.thresholdManyColors > 0) {
        thresholdManyColors = parsed.thresholdManyColors;
      }
      if (Array.isArray(parsed?.recipientGroupIds)) {
        recipientGroupIds = parsed.recipientGroupIds.filter((id: unknown) => typeof id === 'string' && id.trim().length > 0);
      }
      if (Array.isArray(parsed?.recipientGroupNames)) {
        recipientGroupNames = parsed.recipientGroupNames.filter((name: unknown) => typeof name === 'string');
      }
      if (Array.isArray(parsed?.recipientUserIds)) {
        recipientUserIds = parsed.recipientUserIds.filter((id: unknown) => typeof id === 'string' && id.trim().length > 0);
      }
      if (typeof parsed?.enabled === 'boolean') {
        enabled = parsed.enabled;
      }
    }
  } catch (err) {
    /* 本地存储不可用或规则 JSON 损坏时保留后端配置兜底 */
    void err;
  }

  if (Array.isArray(configs) && configs.length > 0) {
    const thresholdCfg = configs.find((c) => c.code === 'color_divergence_alert_threshold');
    if (thresholdCfg && thresholdCfg.value !== undefined && thresholdCfg.value !== null) {
      const v = Number(thresholdCfg.value);
      if (Number.isFinite(v) && v > 0) {
        divergenceThreshold = v <= 1 ? Math.round(v * 100) : Math.round(v);
      }
    }
    const cycleCfg = configs.find((c) => c.code === 'color_review_cycle_days');
    if (cycleCfg) {
      const rawText = String(cycleCfg.textValue || cycleCfg.value || '').trim();
      if (rawText) {
        const days = rawText
          .split(/[,/，、\s]+/)
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isFinite(n) && n >= 1 && n <= 31);
        if (days.length > 0) {
          scheduleDays = days;
        }
      }
    }
  }

  return {
    scheduleDays,
    divergenceThreshold,
    thresholdFewColors,
    thresholdManyColors,
    recipientGroupIds,
    recipientGroupNames,
    recipientUserIds,
    enabled,
  };
}

export async function saveColorReviewRuleConfig(
  updates: Partial<ColorReviewRuleConfig>,
  configs?: Config[],
): Promise<ColorReviewRuleConfig> {
  const current = getColorReviewRuleConfig(configs);
  const next: ColorReviewRuleConfig = {
    scheduleDays: updates.scheduleDays ?? current.scheduleDays,
    divergenceThreshold: updates.divergenceThreshold ?? current.divergenceThreshold,
    thresholdFewColors: updates.thresholdFewColors ?? current.thresholdFewColors ?? 10,
    thresholdManyColors: updates.thresholdManyColors ?? current.thresholdManyColors ?? 5,
    recipientGroupIds: updates.recipientGroupIds ?? current.recipientGroupIds,
    recipientGroupNames: updates.recipientGroupNames ?? current.recipientGroupNames,
    recipientUserIds: updates.recipientUserIds ?? current.recipientUserIds,
    enabled: updates.enabled ?? current.enabled,
  };

  try {
    localStorage.setItem(COLOR_REVIEW_RULE_STORAGE_KEY, JSON.stringify(next));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(COLOR_REVIEW_RULE_EVENT, { detail: next }));
    }
  } catch (err) {
    /* 无痕模式或受限环境下忽略本地缓存写入与广播异常，以服务端落库结果为准 */
    void err;
  }

  if (Array.isArray(configs) && configs.length > 0) {
    const configUpdates: Array<{
      id: string;
      input: Pick<Config, 'value' | 'textValue' | 'enabled' | 'remark'>;
    }> = [];
    const thresholdCfg = configs.find((c) => c.code === 'color_divergence_alert_threshold');
    if (thresholdCfg?.baseRecordId) {
      configUpdates.push({
        id: thresholdCfg.id,
        input: {
          value: next.divergenceThreshold,
          textValue: String(next.divergenceThreshold),
          enabled: true,
          remark: thresholdCfg.remark || '颜色销量异动告警阈值(%)',
        },
      });
    }
    const cycleCfg = configs.find((c) => c.code === 'color_review_cycle_days');
    if (cycleCfg?.baseRecordId) {
      configUpdates.push({
        id: cycleCfg.id,
        input: {
          value: next.scheduleDays[0] || 5,
          textValue: next.scheduleDays.join(','),
          enabled: true,
          remark: cycleCfg.remark || '颜色比例复核周期日',
        },
      });
    }
    if (configUpdates.length > 0) {
      try {
        await persistInventoryConfigs(configs, configUpdates);
      } catch (err) {
        logger.warn('同步复核与阈值规则至系统配置表提示（保留本地联动生效）', err);
      }
    }
  }

  return next;
}

export function subscribeColorReviewRule(
  listener: (rule: ColorReviewRuleConfig) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<ColorReviewRuleConfig>).detail;
    if (detail) listener(detail);
  };
  window.addEventListener(COLOR_REVIEW_RULE_EVENT, handler);
  return () => window.removeEventListener(COLOR_REVIEW_RULE_EVENT, handler);
}

export function useColorReviewRule(configs?: Config[]): [
  ColorReviewRuleConfig,
  (updates: Partial<ColorReviewRuleConfig>) => void,
] {
  const [rule, setRule] = useState<ColorReviewRuleConfig>(() =>
    getColorReviewRuleConfig(configs),
  );

  useEffect(() => {
    setRule(getColorReviewRuleConfig(configs));
  }, [configs]);

  useEffect(() => {
    return subscribeColorReviewRule((next) => setRule(next));
  }, []);

  const updateRule = useCallback(
    (updates: Partial<ColorReviewRuleConfig>) => {
      setRule((prev) => ({ ...prev, ...updates }));
      void saveColorReviewRuleConfig(updates, configs);
    },
    [configs],
  );

  return [rule, updateRule];
}

export interface PersistColorRatioOverridesOptions {
  colorDiffs: ColorAllocationDiff[];
  skuDiffs?: AllocationDiffItem[];
  operator?: string;
  batchRemark?: string;
}

export interface PersistColorRatioOverridesResult {
  savedCount: number;
  receipts: ColorRatioSaveReceipt[];
}

/**
 * 准备款色确认申请，始终使用编辑时冻结的原值与版本，供直接保存和审批共用。
 */
export async function prepareColorRatioUpdates(
  colorDiffs: ColorAllocationDiff[],
  batchRemark?: string,
): Promise<ColorRatioUpdateItem[]> {
  return colorDiffs.map((diff) => {
    const baseline = diff.colorBaseline;
    if (!baseline?.version) {
      throw new Error(
        tfStatic(
          '{country} {spu} {color} 草稿缺少编辑时版本，请核对最新值后撤销并重新编辑，草稿已保留',
          '{country} {spu} {color} draft lacks edit-time version; check latest value, revert and re-edit (draft preserved)',
          { country: translateCountryScope(diff.country), spu: diff.spu, color: diff.color },
        ),
      );
    }
    return {
      country: normalizeCountryName(diff.country), spu: diff.spu, color: diff.color,
      confirmedRatio: Number(diff.newRatio.toFixed(4)), oldConfirmedRatio: baseline.confirmedRatio,
      expectedVersion: baseline.version, remark: batchRemark || diff.remark,
    };
  });
}

export async function persistColorRatioOverrides(
  options: PersistColorRatioOverridesOptions,
): Promise<PersistColorRatioOverridesResult> {
  const { colorDiffs, batchRemark } = options;
  const updates = await prepareColorRatioUpdates(colorDiffs, batchRemark);
  const batch = await saveMaintenanceBatch({ domain: 'allocation', updates, remark: batchRemark });
  const records = indexColorAllocations(await fetchColorRatios());
  const receipts = updates.map((update) => {
    const identity = colorAllocationKey(update.country, update.spu, update.color);
    const record = records.get(identity);
    if (!record || record.confirmedRatio !== update.confirmedRatio) {
      throw new Error(tStatic('数据库回读与已核验确认值不一致，草稿已保留。', 'DB readback differs from verified value; draft preserved.'));
    }
    return { ...record, requestId: batch.requestId, syncStatus: 'synced' as const };
  });
  completeMaintenanceReadback(batch.requestId);
  return { savedCount: receipts.length, receipts };
}
