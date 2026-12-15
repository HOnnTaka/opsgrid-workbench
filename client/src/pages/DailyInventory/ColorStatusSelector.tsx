import React, { memo } from 'react';
import { useLocale } from '@/i18n';
import {
  type ColorStatus,
  COLOR_STATUSES,
  COLOR_STATUS_CONFIGS,
  getColorStatusDesc,
  getColorStatusLabel,
} from './style-position-service';

export interface ColorStatusSelectorProps {
  value: ColorStatus;
  originalValue?: ColorStatus | null;
  isDraft?: boolean;
  onChange: (status: ColorStatus) => void;
  disabled?: boolean;
  mini?: boolean;
  className?: string;
}

export const ColorStatusSelector: React.FC<ColorStatusSelectorProps> = memo(
  ({
    value,
    originalValue,
    isDraft = false,
    onChange,
    disabled = false,
    mini = false,
    className = '',
  }) => {
    const { locale, t, tf } = useLocale();
    return (
      <div
        className={`inline-flex items-center rounded-md p-0.5 bg-muted/60 border border-border/70 select-none shrink-0 ${
          isDraft ? 'ring-1 ring-amber-400/50 border-amber-400 bg-amber-500/5' : ''
        } ${disabled ? 'opacity-50 pointer-events-none' : ''} ${className}`}
        role="group"
        aria-label={t('产品在售状态', 'Color selling status')}
      >
        {COLOR_STATUSES.map((status) => {
          const isSelected = value === status;
          const config = COLOR_STATUS_CONFIGS[status];
          const statusLabel = getColorStatusLabel(status, mini, locale);
          const statusFullLabel = getColorStatusLabel(status, false, locale);
          const statusDesc = getColorStatusDesc(status, locale);

          let activeStyle = '';
          if (isSelected) {
            if (status === '保留') {
              activeStyle =
                'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold shadow-xs border-emerald-500/30';
            } else if (status === '淘汰') {
              activeStyle =
                'bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold shadow-xs border-rose-500/30';
            } else {
              activeStyle =
                'bg-background text-foreground font-semibold shadow-xs border-border/80';
            }
          } else {
            activeStyle =
              'text-muted-foreground hover:text-foreground hover:bg-background/50 border-transparent';
          }

          return (
            <button
              key={status}
              type="button"
              disabled={disabled}
              onClick={() => onChange(status)}
              title={
                isSelected && isDraft && originalValue
                  ? tf('待提交草稿: 原【{old}】 → 现【{next}】({desc})', 'Pending draft: {old} -> {next} ({desc})', {
                      old: getColorStatusLabel(originalValue, false, locale),
                      next: getColorStatusLabel(value, false, locale),
                      desc: statusDesc,
                    })
                  : `${statusFullLabel}: ${statusDesc}`
              }
              className={`relative inline-flex items-center justify-center gap-1 rounded border transition-all duration-150 cursor-pointer outline-none ${
                mini
                  ? 'px-1.5 py-0.5 text-[11px] min-w-[30px]'
                  : 'px-2 py-0.5 text-xs min-w-[38px]'
              } ${activeStyle}`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${config.dotClass} ${
                  isSelected && isDraft ? 'animate-pulse' : ''
                }`}
              />
              <span className="truncate">{statusLabel}</span>
            </button>
          );
        })}
      </div>
    );
  },
);

ColorStatusSelector.displayName = 'ColorStatusSelector';
export default ColorStatusSelector;
