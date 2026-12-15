import {
  FOUR_COUNTRY_REPLENISHMENT_INDONESIA_HOLD_STYLE_LIST,
  type FourCountryReplenishmentCountryResult,
  type ReplenishmentV9Track,
  type ReplenishmentV9WaterfallResult,
} from '@shared/replenishment-v9';

export const FOUR_COUNTRY_INDONESIA_HOLD_STYLES = FOUR_COUNTRY_REPLENISHMENT_INDONESIA_HOLD_STYLE_LIST;
export const FOUR_COUNTRY_INDONESIA_HOLD_SUMMARY = `印尼冻结 ${FOUR_COUNTRY_INDONESIA_HOLD_STYLES.length} 款`;
export const FOUR_COUNTRY_INDONESIA_HOLD_NOTE =
  `印尼冻结 ${FOUR_COUNTRY_INDONESIA_HOLD_STYLES.join('、')} 共 ${FOUR_COUNTRY_INDONESIA_HOLD_STYLES.length} 款（保留库存消耗与缺货证据，暂停自动分货、发货与下单）`;
export const FOUR_COUNTRY_TARGET_TOO_LOW_LABEL = '目标过低' as const;
export const FOUR_COUNTRY_TARGET_TOO_LOW_DESCRIPTION =
  '计划轨需求大于目标轨，已按 V10 规则自动回落计划轨兜底';

const TRACK_LABELS: Record<ReplenishmentV9Track, string> = {
  PLAN: '计划需求',
  TGT: '目标需求',
  TGTx80: '目标需求80%',
  TGTx90: '目标需求90%',
  TGT_OS: '目标需求(断货兜底)',
  AVG: '计划与目标均值',
  MAXx80: '较大需求80%',
  REVIEW_REQUIRED: '待复核',
};

export function fourCountryReplenishmentTrackLabel(track?: ReplenishmentV9Track | null): string {
  if (!track) return '—';
  return TRACK_LABELS[track] ?? String(track);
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

export function fourCountryReplenishmentWaterfallLabel(
  level?: ReplenishmentV9WaterfallResult['level'] | null,
  options?: { short?: boolean },
): string {
  if (!level) return '—';
  const meta = FOUR_COUNTRY_WATERFALL_META[level];
  if (!meta) return String(level);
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
  return targetTooLow ? `${base} · ${FOUR_COUNTRY_TARGET_TOO_LOW_LABEL}` : base;
}

/** 只解释已计算状态，不在页面重算库存或下单。 */
export function fourCountryReplenishmentPauseReason(value: FourCountryReplenishmentCountryResult): string {
  switch (value.risk.status) {
    case 'ELIMINATED':
      return '淘汰或该国不售';
    case 'HOLD':
      return `特殊情况冻结（${FOUR_COUNTRY_INDONESIA_HOLD_NOTE}）`;
    case 'NO_SALES':
      return '无有效销量，需人工核验';
    case 'UNCLASSIFIED':
      return '定位尚未匹配T0/T1/T2';
    case 'REVIEW_REQUIRED':
      return '比例或尺码曲线待复核';
    default:
      return value.skuShare === 0 ? '确认比例为0' : '请核验输入提示';
  }
}
