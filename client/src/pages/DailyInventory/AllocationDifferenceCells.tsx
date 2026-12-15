import type { AllocationSalesDifference } from '@shared/daily-inventory-semantics';

const OVER_THRESHOLD_PILL_CLASS =
  'inline-flex items-center justify-center h-[22px] px-2 rounded-[var(--radius-xs,4px)] bg-destructive/14 text-destructive font-semibold leading-none';

export function AllocationSalesDifferenceCell({ value }: { value?: AllocationSalesDifference }) {
  const label = value?.deltaRatio != null
    ? `${value.deltaRatio > 0 ? '+' : ''}${(value.deltaRatio * 100).toFixed(1)}%`
    : value?.status === 'first_seen' ? '首次'
      : value?.status === 'baseline_zero' && (value.currentSales30d ?? 0) > 0 ? '新增销量' : '-';
  const baselineLabel = value?.baselineDate ? `上次30d销量(${value.baselineDate})` : '上次30d销量';
  const comparisonText = value?.baselineDate ? `与上次${value.baselineDate}复核核对比较` : '与上次5/20日复核核对比较';
  const title = !value || value.status === 'unavailable'
    ? '无可比成功批次，或批次与当前快照销量尚未对齐'
    : `${baselineLabel} ${value.baselineSales30d ?? '无历史'} → 本次30d销量 ${value.currentSales30d}；${value.isOverThreshold ? '严格超过系统配置阈值' : comparisonText}`;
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
          title={isTriPeriod ? '无 7d/30d/90d 销量参考比例' : '无 30d/90d 销量参考比例'}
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
        ? `${p.label}偏差: ${formatPp(p.ratio)}`
        : `${p.label}: 无参考`,
    );

    const periodLabelsText = isTriPeriod ? '7d、30d、90d' : '30d、90d';
    const mainTitle = isOverThreshold30d
      ? `【30d偏离预警】30d比例偏差超过阈值(±${threshold30dPercent ?? 10}%)；确认比例分别减去 ${periodLabelsText} 销量参考比例（${titleParts.join(' / ')}），单位：百分点`
      : `当前确认比例分别减去 ${periodLabelsText} 销量参考比例（${titleParts.join(' / ')}），单位：百分点`;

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
                  ? `30d比例偏差 ${formatPp(p.ratio)} 超过告警阈值(±${threshold30dPercent ?? 10}%)`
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
          ? `【30d偏离预警】当前确认比例 − 30d/90d销量参考比例超过阈值(±${threshold30dPercent ?? 10}%)`
          : '当前确认比例 − 90d销量参考比例，单位：百分点'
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
