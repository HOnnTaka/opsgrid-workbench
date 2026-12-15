import React, { memo } from 'react';
import {
  type ColorStatus,
  COLOR_STATUSES,
  COLOR_STATUS_CONFIGS,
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
    return (
      <div
        className={`inline-flex items-center rounded-md p-0.5 bg-muted/60 border border-border/70 select-none shrink-0 ${
          isDraft ? 'ring-1 ring-amber-400/50 border-amber-400 bg-amber-500/5' : ''
        } ${disabled ? 'opacity-50 pointer-events-none' : ''} ${className}`}
        role="group"
        aria-label="产品在售状态"
      >
        {COLOR_STATUSES.map((status) => {
          const isSelected = value === status;
          const config = COLOR_STATUS_CONFIGS[status];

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
                  ? `待提交草稿: 原【${originalValue}】 → 现【${value}】(${config.desc})`
                  : `${config.label}: ${config.desc}`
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
              <span className="truncate">{mini ? config.shortLabel : config.label}</span>
            </button>
          );
        })}
      </div>
    );
  },
);

ColorStatusSelector.displayName = 'ColorStatusSelector';
export default ColorStatusSelector;
