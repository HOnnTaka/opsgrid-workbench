import {
  FOUR_COUNTRY_REPLENISHMENT_INDONESIA_HOLD_STYLE_LIST,
  type FourCountryReplenishmentCountryResult,
  type ReplenishmentV9Track,
  type ReplenishmentV9WaterfallResult,
} from '@shared/replenishment-v9';
import { getActiveLocale, tfStatic, tStatic } from '@/i18n';

export const FOUR_COUNTRY_INDONESIA_HOLD_STYLES = FOUR_COUNTRY_REPLENISHMENT_INDONESIA_HOLD_STYLE_LIST;
export const FOUR_COUNTRY_INDONESIA_HOLD_SUMMARY = `印尼冻结 ${FOUR_COUNTRY_INDONESIA_HOLD_STYLES.length} 款`;
export const FOUR_COUNTRY_INDONESIA_HOLD_NOTE =
  `印尼冻结 ${FOUR_COUNTRY_INDONESIA_HOLD_STYLES.join('、')} 共 ${FOUR_COUNTRY_INDONESIA_HOLD_STYLES.length} 款（保留库存消耗与缺货证据，暂停自动分货、发货与下单）`;
export const FOUR_COUNTRY_TARGET_TOO_LOW_LABEL = '目标过低' as const;
export const FOUR_COUNTRY_TARGET_TOO_LOW_DESCRIPTION =
  '计划轨需求大于目标轨，已按 V10 规则自动回落计划轨兜底';

export function getFourCountryIndonesiaHoldSummary(): string {
  return tfStatic('印尼冻结 {count} 款', 'ID Hold ({count} styles)', {
    count: FOUR_COUNTRY_INDONESIA_HOLD_STYLES.length,
  });
}

export function getFourCountryIndonesiaHoldNote(): string {
  const sep = getActiveLocale() === 'en' ? ', ' : '、';
  return tfStatic(
    '印尼冻结 {styles} 共 {count} 款（保留库存消耗与缺货证据，暂停自动分货、发货与下单）',
    'Indonesia Hold: {styles} ({count} styles) — stock burn & stockout tracking retained; auto-allocation, dispatch & ordering paused',
    {
      styles: FOUR_COUNTRY_INDONESIA_HOLD_STYLES.join(sep),
      count: FOUR_COUNTRY_INDONESIA_HOLD_STYLES.length,
    },
  );
}

export function getFourCountryTargetTooLowLabel(): string {
  return tStatic('目标过低', 'Target Too Low');
}

export function getFourCountryTargetTooLowDescription(): string {
  return tStatic(
    '计划轨需求大于目标轨，已按 V10 规则自动回落计划轨兜底',
    'Plan track exceeds Target track; fallen back to Plan track per V10 rules',
  );
}

const TRACK_LABELS_PAIR: Record<ReplenishmentV9Track, readonly [zh: string, en: string]> = {
  PLAN: ['计划轨', 'Plan Track'],
  TGT: ['目标轨', 'Target Track'],
  TGTx80: ['目标轨×80%', 'Target ×80%'],
  TGTx90: ['目标轨×90%', 'Target ×90%'],
  TGT_OS: ['断货启用目标轨', 'Stockout -> Target Track'],
  AVG: ['均值轨', 'Average Track'],
  MAXx80: ['取大×80%', 'Max ×80%'],
  REVIEW_REQUIRED: ['待复核', 'Review Needed'],
};

export function fourCountryReplenishmentTrackLabel(track?: ReplenishmentV9Track | null): string {
  if (!track) return '—';
  const pair = TRACK_LABELS_PAIR[track];
  return pair ? tStatic(pair[0], pair[1]) : String(track);
}

export interface FourCountryWaterfallDisplayMeta {
  level: ReplenishmentV9WaterfallResult['level'];
  label: string;
  shortLabel: string;
  isDanger: boolean;
}

export const FOUR_COUNTRY_WATERFALL_META: Record<
  ReplenishmentV9WaterfallResult['level'],
  FourCountryWaterfallDisplayMeta
> = {
  FULL: { level: 'FULL', label: '全周期拉平', shortLabel: '全周期', isDanger: false },
  '90': { level: '90', label: '90天档', shortLabel: '90天', isDanger: false },
  '60': { level: '60', label: '60天档', shortLabel: '60天', isDanger: false },
  '50': { level: '50', label: '50天档（高危<60天）', shortLabel: '50天', isDanger: true },
  '40': { level: '40', label: '40天档（高危<60天）', shortLabel: '40天', isDanger: true },
  '30': { level: '30', label: '30天档（高危<60天）', shortLabel: '30天', isDanger: true },
  '20': { level: '20', label: '20天档（高危<60天）', shortLabel: '20天', isDanger: true },
  BELOW_20: { level: 'BELOW_20', label: '不足20天（极危）', shortLabel: '<20天', isDanger: true },
  NO_NEED: { level: 'NO_NEED', label: '无需分配', shortLabel: '无需', isDanger: false },
};

const WATERFALL_EN_LABELS: Record<
  ReplenishmentV9WaterfallResult['level'],
  { label: string; shortLabel: string }
> = {
  FULL: { label: 'Full Horizon', shortLabel: 'Full' },
  '90': { label: '90D Tier', shortLabel: '90d' },
  '60': { label: '60D Tier', shortLabel: '60d' },
  '50': { label: '50D Tier (High Risk <60d)', shortLabel: '50d' },
  '40': { label: '40D Tier (High Risk <60d)', shortLabel: '40d' },
  '30': { label: '30D Tier (High Risk <60d)', shortLabel: '30d' },
  '20': { label: '20D Tier (High Risk <60d)', shortLabel: '20d' },
  BELOW_20: { label: 'Under 20d (Critical)', shortLabel: '<20d' },
  NO_NEED: { label: 'No Need', shortLabel: 'None' },
};

export function fourCountryReplenishmentWaterfallLabel(
  level?: ReplenishmentV9WaterfallResult['level'] | null,
  options?: { short?: boolean },
): string {
  if (!level) return '—';
  const meta = FOUR_COUNTRY_WATERFALL_META[level];
  if (!meta) return String(level);
  const enMeta = WATERFALL_EN_LABELS[level];
  if (getActiveLocale() === 'en' && enMeta) {
    return options?.short ? enMeta.shortLabel : enMeta.label;
  }
  return options?.short ? meta.shortLabel : meta.label;
}

export function isFourCountryWaterfallDanger(
  level?: ReplenishmentV9WaterfallResult['level'] | null,
): boolean {
  if (!level) return false;
  return Boolean(FOUR_COUNTRY_WATERFALL_META[level]?.isDanger);
}

export function formatFourCountryTrackWithFlags(
  track?: ReplenishmentV9Track | null,
  targetTooLow?: boolean,
): string {
  const base = fourCountryReplenishmentTrackLabel(track);
  return targetTooLow ? `${base} · ${getFourCountryTargetTooLowLabel()}` : base;
}

/** 只解释已计算状态，不在页面重算库存或下单。 */
export function fourCountryReplenishmentPauseReason(value: FourCountryReplenishmentCountryResult): string {
  switch (value.risk.status) {
    case 'ELIMINATED':
      return tStatic('淘汰或该国不售', 'Obsolete or not sold in this market');
    case 'HOLD':
      return tfStatic('特殊情况冻结（{note}）', 'Special Case Hold ({note})', {
        note: getFourCountryIndonesiaHoldNote(),
      });
    case 'NO_SALES':
      return tStatic('无有效销量，需人工核验', 'No valid sales; manual verification required');
    case 'UNCLASSIFIED':
      return tStatic('定位尚未匹配T0/T1/T2', 'Unassigned positioning (not T0/T1/T2)');
    case 'REVIEW_REQUIRED':
      return tStatic('比例或尺码曲线待复核', 'Color ratio or size curve pending review');
    default:
      return value.skuShare === 0
        ? tStatic('确认比例为0', 'Confirmed share is 0%')
        : tStatic('请核验输入提示', 'Please check input notices');
  }
}
