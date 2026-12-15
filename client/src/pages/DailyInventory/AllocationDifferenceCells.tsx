import type { AllocationSalesDifference } from '@shared/daily-inventory-semantics';
import { useLocale } from '@/i18n';

const OVER_THRESHOLD_PILL_CLASS =
  'inline-flex items-center justify-center h-[22px] px-2 rounded-[var(--radius-xs,4px)] bg-destructive/14 text-destructive font-semibold leading-none';

export function AllocationSalesDifferenceCell({ value }: { value?: AllocationSalesDifference }) {
  const { t, tf } = useLocale();
  const label = value?.deltaRatio != null
    ? `${value.deltaRatio > 0 ? '+' : ''}${(value.deltaRatio * 100).toFixed(1)}%`
    : value?.status === 'first_seen' ? t('首次', 'First Seen')
      : value?.status === 'baseline_zero' && (value.currentSales30d ?? 0) > 0 ? t('新增销量', 'New Sales') : '-';
  const baselineLabel = value?.baselineDate
    ? tf('上次30d销量({date})', 'Prev 30D Sales ({date})', { date: value.baselineDate })
    : t('上次30d销量', 'Prev 30D Sales');
  const comparisonText = value?.baselineDate
    ? tf('与上次{date}复核核对比较', 'Compared with {date} review', { date: value.baselineDate })
    : t('与上次5/20日复核核对比较', 'Compared with 5/20 review');
  const title = !value || value.status === 'unavailable'
    ? t('无可比成功批次，或批次与当前快照销量尚未对齐', 'No comparable batch or batch sales not yet aligned with snapshot')
    : tf('{baselineLabel} {baselineSales} → 本次30d销量 {currentSales}；{note}', '{baselineLabel} {baselineSales} → Current 30D Sales {currentSales}; {note}', {
      baselineLabel,
      baselineSales: value.baselineSales30d ?? t('无历史', 'No History'),
      currentSales: value.currentSales30d,
      note: value.isOverThreshold ? t('严格超过系统配置阈值', 'Strictly exceeds configured threshold') : comparisonText,
    });
  return <span title={title} className={`font-mono text-[11px] whitespace-nowrap tabular-nums ${value?.isOverThreshold
    ? OVER_THRESHOLD_PILL_CLASS : 'text-muted-foreground'}`}>{label}</span>;
}

export function AllocationRatioDeviationCell({
  ratio,
  hasReference,
  ratio7d,
  ratio30d,
  ratio90d,
  hasReference7d,
  hasReference30d,
  hasReference90d,
  isOverThreshold30d,
  threshold30dPercent,
}: {
  ratio?: number;
  hasReference?: boolean;
  ratio7d?: number;
  ratio30d?: number;
  ratio90d?: number;
  hasReference7d?: boolean;
  hasReference30d?: boolean;
  hasReference90d?: boolean;
  isOverThreshold30d?: boolean;
  threshold30dPercent?: number;
}) {
  const { t, tf } = useLocale();
  const isMultiPeriodMode =
    ratio7d !== undefined ||
    ratio30d !== undefined ||
    ratio90d !== undefined ||
    hasReference7d !== undefined ||
    hasReference30d !== undefined ||
    hasReference90d !== undefined;

  if (isMultiPeriodMode) {
    const isTriPeriod = hasReference7d !== undefined || ratio7d !== undefined;
    const periods = isTriPeriod
      ? [
          { label: '7d', ratio: ratio7d, hasReference: Boolean(hasReference7d) },
          { label: '30d', ratio: ratio30d, hasReference: Boolean(hasReference30d) },
          { label: '90d', ratio: ratio90d, hasReference: Boolean(hasReference90d) },
        ]
      : [
          { label: '30d', ratio: ratio30d, hasReference: Boolean(hasReference30d) },
          { label: '90d', ratio: ratio90d, hasReference: Boolean(hasReference90d) },
        ];

    const hasAnyReference = periods.some((p) => p.hasReference);
    if (!hasAnyReference) {
      return (
        <span
          title={isTriPeriod ? t('无 7d/30d/90d 销量参考比例', 'No 7D/30D/90D sales reference ratios') : t('无 30d/90d 销量参考比例', 'No 30D/90D sales reference ratios')}
          className="font-mono text-[11px] text-muted-foreground whitespace-nowrap tabular-nums block w-full text-center"
        >
          -
        </span>
      );
    }

    const formatPp = (val?: number) => {
      if (val === undefined || isNaN(val)) return '-';
      return `${val > 0 ? '+' : ''}${(val * 100).toFixed(1)}pp`;
    };

    const titleParts = periods.map((p) =>
      p.hasReference && p.ratio !== undefined
        ? tf('{label}偏差: {val}', '{label} div: {val}', { label: p.label, val: formatPp(p.ratio) })
        : tf('{label}: 无参考', '{label}: No ref', { label: p.label }),
    );

    const periodLabelsText = isTriPeriod ? t('7d、30d、90d', '7D, 30D, 90D') : t('30d、90d', '30D, 90D');
    const mainTitle = isOverThreshold30d
      ? tf('【30d偏离预警】30d比例偏差超过阈值(±{threshold}%)；确认比例分别减去 {periods} 销量参考比例（{parts}），单位：百分点', '[30D Divergence Alert] 30D divergence exceeds ±{threshold}%; Confirmed Ratio minus {periods} sales ref ratios ({parts}), in pp', { threshold: threshold30dPercent ?? 10, periods: periodLabelsText, parts: titleParts.join(' / ') })
      : tf('当前确认比例分别减去 {periods} 销量参考比例（{parts}），单位：百分点', 'Confirmed Ratio minus {periods} sales ref ratios ({parts}), in pp', { periods: periodLabelsText, parts: titleParts.join(' / ') });

    return (
      <span
        title={mainTitle}
        className={`font-mono text-[11px] text-muted-foreground whitespace-nowrap tabular-nums grid ${
          isTriPeriod ? 'grid-cols-3' : 'grid-cols-2'
        } items-center gap-1 w-full`}
      >
        {periods.map((p) => {
          const isHighlight = p.label === '30d' && isOverThreshold30d;
          const text = p.hasReference ? formatPp(p.ratio) : '-';
          return (
            <span
              key={p.label}
              className={
                isHighlight
                  ? `${OVER_THRESHOLD_PILL_CLASS} justify-self-end`
                  : 'text-right'
              }
              title={
                isHighlight
                  ? tf('30d比例偏差 {val} 超过告警阈值(±{threshold}%)', '30D divergence {val} exceeds threshold (±{threshold}%)', { val: formatPp(p.ratio), threshold: threshold30dPercent ?? 10 })
                  : undefined
              }
            >
              {text}
            </span>
          );
        })}
      </span>
    );
  }

  return (
    <span
      title={
        isOverThreshold30d
          ? tf('【30d偏离预警】当前确认比例 − 30d/90d销量参考比例超过阈值(±{threshold}%)', '[30D Divergence Alert] Confirmed − 30D/90D sales ref exceeds ±{threshold}%', { threshold: threshold30dPercent ?? 10 })
          : t('当前确认比例 − 90d销量参考比例，单位：百分点', 'Confirmed Ratio − 90D sales ref ratio (pp)')
      }
      className={`font-mono text-[11px] whitespace-nowrap tabular-nums ${
        isOverThreshold30d
          ? OVER_THRESHOLD_PILL_CLASS
          : 'text-muted-foreground'
      }`}
    >
      {hasReference && ratio !== undefined ? `${ratio > 0 ? '+' : ''}${(ratio * 100).toFixed(1)}pp` : '-'}
    </span>
  );
}
