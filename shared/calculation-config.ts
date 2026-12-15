import { normalizeDecisionCountry } from './daily-inventory-v2';

export const CALCULATION_CONFIG_CONTRACT_VERSION = 'calculation-config-v1';
export const RETIRED_CALCULATION_CONFIG_CODES = [
  'safety_service_factor', 'demand_variability_factor', 'replenishment_lead_time',
  'safety_fixed_factor', 'base_coverage_days', 'production_in_transit_allocation_ratio',
] as const;

export type CalculationConfigSyncStatus =
  | 'unknown' | 'pending' | 'base_verified' | 'base_failed'
  | 'database_failed' | 'conflict' | 'discarded' | 'synced';

export type CalculationConfigDefinition = {
  country: string; code: string; domain: string; name: string;
  value: number; unit: string; min: number; max: number; integer?: boolean;
};

export const REQUIRED_CALCULATION_CONFIGS: readonly CalculationConfigDefinition[] = [
  ...[
    ['泰国', 110], ['菲律宾', 105], ['印度尼西亚', 120], ['马来西亚', 110], ['越南', 110],
  ].map(([country, value]) => ({
    country: String(country), code: 'turnover_days', domain: '返单规则',
    name: '周转天数', value: Number(value), unit: '天', min: 1, max: 730, integer: true,
  })),
  { country: '全局', code: 'reorder_batch_multiple', domain: '返单规则', name: '返单取整倍数', value: 20, unit: '双', min: 1, max: 10000, integer: true },
  { country: '全局', code: 'target_deviation_tolerance', domain: '返单规则', name: '目标偏差容忍度', value: 0.3, unit: '比例', min: 0.01, max: 1 },
];

export const COLOR_REVIEW_CONFIG_DEFINITIONS: readonly CalculationConfigDefinition[] = [
  { country: '全局', code: 'color_review_cycle_days', domain: '返单规则', name: '颜色比例复核周期日', value: 5, unit: '日', min: 1, max: 31, integer: true },
  { country: '全局', code: 'color_divergence_alert_threshold', domain: '返单规则', name: '颜色销量异动告警阈值', value: 20, unit: '%', min: 1, max: 100, integer: true },
];

export const canonicalConfigCountry = (country: unknown): string => {
  const value = String(country ?? '').trim();
  if (!value || value.toLowerCase() === 'global' || value === '全局') return 'GLOBAL';
  if (['越南', 'vn', 'vietnam'].includes(value.toLowerCase())) return 'VN';
  return normalizeDecisionCountry(value)?.code ?? value;
};

export const isRetiredVietnamConfig = (code: string, country: unknown): boolean =>
  canonicalConfigCountry(country) === 'VN' && ['sales_30d_weight', 'sales_7d_weight'].includes(code);

export const isRetiredCalculationConfig = (code: string, country: unknown): boolean =>
  isRetiredVietnamConfig(code, country) ||
  (RETIRED_CALCULATION_CONFIG_CODES as readonly string[]).includes(code);

export function validateCalculationConfigValue(code: string, country: unknown, value: unknown): void {
  if (isRetiredCalculationConfig(code, country)) throw new Error('旧计算配置已退役，不能恢复保存。');
  validatePersistedCalculationConfigValue(code, country, value);
}

export function validatePersistedCalculationConfigValue(code: string, country: unknown, value: unknown): void {
  const definition = [...REQUIRED_CALCULATION_CONFIGS, ...COLOR_REVIEW_CONFIG_DEFINITIONS].find((item) =>
    item.code === code && canonicalConfigCountry(item.country) === canonicalConfigCountry(country));
  if (!definition) {
    const ratios = ['sales_30d_weight', 'sales_7d_weight', 'production_in_transit_allocation_ratio'];
    const nonnegativeIntegers = ['unordered_sku_threshold', 'site_demand_threshold', 'replenishment_lead_time', 'base_coverage_days'];
    const nonnegativeNumbers = ['safety_service_factor', 'demand_variability_factor', 'safety_fixed_factor'];
    const known = [...ratios, ...nonnegativeIntegers, ...nonnegativeNumbers, 'order_inventory_sales_ratio_control'];
    if (!known.includes(code)) throw new Error('该配置不在计算参数写入白名单中。');
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 ||
      (ratios.includes(code) && value > 1) ||
      (nonnegativeIntegers.includes(code) && !Number.isInteger(value))) throw new Error('计算参数必须为有效范围内的非负数字，比例不得超过 1，计数和天数必须为整数。');
    return;
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < definition.min || value > definition.max || (definition.integer && !Number.isInteger(value))) {
    throw new Error(`${definition.country}${definition.name}必须为 ${definition.min} 至 ${definition.max} 的${definition.integer ? '整数' : '数字'}。`);
  }
}

/** 同步时间改变不等于业务参数改变；版本只覆盖可写内容和稳定记录键。 */
export function calculationConfigVersion(config: {
  id: string; baseRecordId?: string | null; code?: string; country?: string | null;
  value?: unknown; textValue?: unknown; enabled?: unknown; remark?: unknown;
}): string {
  const value = config.value === null || config.value === undefined || config.value === '' ? null : Number(config.value);
  const source = JSON.stringify([
    config.id, config.baseRecordId ?? null, config.code ?? '', canonicalConfigCountry(config.country),
    value, String(config.textValue ?? ''), config.enabled !== false, String(config.remark ?? ''),
  ]);
  // 非加密内容指纹，仅用于乐观并发；不是认证或签名。
  let hash = 2166136261;
  for (let i = 0; i < source.length; i += 1) hash = Math.imul(hash ^ source.charCodeAt(i), 16777619);
  return `${CALCULATION_CONFIG_CONTRACT_VERSION}:${(hash >>> 0).toString(16)}`;
}
