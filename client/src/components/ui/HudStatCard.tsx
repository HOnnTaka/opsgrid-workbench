import React, { useEffect, useRef, useState } from 'react';
import { num } from '../../pages/DailyInventory/types';
import { useLocale } from '@/i18n';

/**
 * 平滑无刷新数字动画
 */
export function AnimatedNumber({
  value: targetVal,
  formatter = num,
  decimals = 0,
  prefix = '',
  suffix = '',
}: {
  value: number;
  formatter?: (val: number) => string;
  decimals?: number;
  prefix?: string;
  suffix?: string;
}) {
  const [displayValue, setDisplayValue] = useState(targetVal);
  const animRef = useRef<{ startVal: number; endVal: number; startTime: number; duration: number } | null>(null);

  useEffect(() => {
    const startVal = displayValue;
    const endVal = targetVal;
    if (Math.abs(startVal - endVal) < (decimals > 0 ? 0.001 : 0.5)) {
      setDisplayValue(endVal);
      return;
    }

    const duration = 380;
    const startTime = performance.now();
    animRef.current = { startVal, endVal, startTime, duration };

    let animationFrameId: number;
    const update = (now: number) => {
      if (!animRef.current) return;
      const elapsed = now - animRef.current.startTime;
      const progress = Math.min(elapsed / animRef.current.duration, 1);
      const easeProgress = 1 - (1 - progress) * (1 - progress);
      const current = animRef.current.startVal + (animRef.current.endVal - animRef.current.startVal) * easeProgress;

      setDisplayValue(current);

      if (progress < 1) {
        animationFrameId = requestAnimationFrame(update);
      } else {
        setDisplayValue(endVal);
      }
    };

    animationFrameId = requestAnimationFrame(update);

    return () => {
      cancelAnimationFrame(animationFrameId);
    };
  }, [targetVal, decimals]);

  const formatted = decimals > 0
    ? displayValue.toFixed(decimals)
    : formatter(Math.round(displayValue));

  return <>{prefix}{formatted}{suffix}</>;
}

export interface HudStatCardProps {
  label: string;
  value: number;
  unit?: string;
  decimals?: number;
  prefix?: string;
  cardType?: 'asset' | 'ratio' | 'transit' | 'action';
  metaText?: React.ReactNode;
  actionText?: string;
  onClick?: () => void;
  className?: string;
}

/**
 * 统一的 HUD KPI 指标卡片组件
 */
export const HudStatCard: React.FC<HudStatCardProps> = ({
  label,
  value,
  unit,
  decimals = 0,
  prefix = '',
  cardType = 'asset',
  metaText,
  actionText,
  onClick,
  className = '',
}) => {
  const { td, t } = useLocale();
  const displayUnit = unit === undefined ? t('件', 'pcs') : td(unit);
  return (
    <div
      className={`kpi-card kpi-card--${cardType} ${onClick ? 'is-clickable' : ''} ${className}`}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
    >
      <div className="kpi-label">
        <span>{label}</span>
        <i aria-hidden="true" />
      </div>
      <div className="kpi-value">
        <AnimatedNumber value={value} decimals={decimals} prefix={prefix} />
        {displayUnit && <small>{displayUnit}</small>}
      </div>
      <div className="kpi-meta">
        {metaText && <span>{metaText}</span>}
        {actionText && <span className="kpi-action-link">{actionText} →</span>}
      </div>
    </div>
  );
};

export default HudStatCard;
