import React, { memo, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@client/src/components/ui/popover';
import { useLocale } from '@/i18n';
import {
  POSITION_TIERS,
  POSITION_TIER_CONFIGS,
  getPositionTierDesc,
  getPositionTierLabel,
  type PositionTier,
} from './style-position-service';

const POSITION_TIERS_WITHOUT_NOT_FOUND = POSITION_TIERS.filter((t) => t !== '未找到');

interface PositionTierSelectorProps {
  value: PositionTier;
  originalValue?: PositionTier | null;
  isDraft?: boolean;
  onChange: (tier: PositionTier) => void;
  countryName?: string;
  disabled?: boolean;
  mini?: boolean;
  className?: string;
  hideNotFound?: boolean;
}

export const PositionTierSelector: React.FC<PositionTierSelectorProps> = memo(
  ({
    value,
    originalValue,
    isDraft = false,
    onChange,
    countryName,
    disabled = false,
    mini = false,
    className = '',
    hideNotFound = false,
  }) => {
    const [open, setOpen] = useState(false);
    const { locale, t, tf, tc } = useLocale();

    const safeValue = POSITION_TIER_CONFIGS[value] ? value : '未找到';
    const config = POSITION_TIER_CONFIGS[safeValue];
    const safeOrig = originalValue
      ? (POSITION_TIER_CONFIGS[originalValue] ? originalValue : '未找到')
      : null;

    const currentLabel = getPositionTierLabel(safeValue, false, locale);
    const currentShortLabel = getPositionTierLabel(safeValue, true, locale);
    const currentDesc = getPositionTierDesc(safeValue, locale);
    const origLabel = safeOrig ? getPositionTierLabel(safeOrig, false, locale) : '';
    const origShortLabel = safeOrig ? getPositionTierLabel(safeOrig, true, locale) : '';
    const resolvedCountry = countryName ? tc(countryName) : '';

    const handleSelect = (tier: PositionTier) => {
      onChange(tier);
      setOpen(false);
    };

    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            className={`maint-inline-select-trigger${isDraft ? ' is-draft' : ''} group relative inline-flex items-center justify-between gap-1 rounded-md border transition-all duration-150 outline-none select-none cursor-pointer ${
              mini ? 'px-1.5 py-0.5 text-[11px] w-[78px] h-6 shrink-0' : 'px-2.5 py-1 text-xs min-w-[96px]'
            } ${
              isDraft
                ? 'border-amber-400 bg-amber-500/10 text-amber-950 dark:text-amber-200 shadow-xs ring-1 ring-amber-400/40 font-semibold'
                : 'border-border/70 hover:border-border hover:shadow-2xs bg-card text-foreground'
            } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${className}`}
            title={
              isDraft && safeOrig
                ? tf('待保存修改：原【{old}】 → 现【{next}】', 'Pending edit: {old} -> {next}', {
                    old: origLabel,
                    next: currentLabel,
                  })
                : `${resolvedCountry ? tf('{country}定位: ', '{country} Tier: ', { country: resolvedCountry }) : ''}${currentLabel} (${currentDesc})`
            }
          >
            <div className="flex items-center gap-1 min-w-0 flex-1">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${config.dotClass} ${
                  isDraft ? 'animate-pulse' : ''
                }`}
              />
              <span className="truncate font-medium text-left">{mini ? currentShortLabel : currentLabel}</span>
            </div>

            <ChevronDown
              size={11}
              className={`text-muted-foreground transition-transform duration-150 shrink-0 ${
                open ? 'rotate-180 text-foreground' : 'group-hover:text-foreground'
              }`}
            />

            {isDraft && (
              <span
                className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-background"
                title={t('包含待提交草稿', 'Has unsaved draft')}
              />
            )}
          </button>
        </PopoverTrigger>

        <PopoverContent
          align="center"
          sideOffset={4}
          className="w-44 p-1 frosted-popover border shadow-xl rounded-lg animate-in fade-in-50 zoom-in-95"
        >
          {resolvedCountry && (
            <div className="px-2 py-1.5 border-b mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
              <span className="font-semibold text-foreground">
                {tf('选择【{country}】定位', 'Select {country} Tier', { country: resolvedCountry })}
              </span>
              {isDraft && safeOrig && (
                <span className="text-amber-600 dark:text-amber-400">
                  {tf('原: {old}', 'Orig: {old}', { old: origShortLabel })}
                </span>
              )}
            </div>
          )}

          <div className="flex flex-col gap-0.5">
            {(hideNotFound ? POSITION_TIERS_WITHOUT_NOT_FOUND : POSITION_TIERS).map((tier) => {
              const itemConfig = POSITION_TIER_CONFIGS[tier];
              const isSelected = value === tier;

              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => handleSelect(tier)}
                  className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left transition-colors cursor-pointer text-xs ${
                    isSelected
                      ? 'bg-primary/12 text-primary font-semibold'
                      : 'hover:bg-foreground/8 text-foreground'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${itemConfig.dotClass}`} />
                    <span className="font-medium text-xs text-foreground">
                      {getPositionTierLabel(tier, false, locale)}
                    </span>
                    {tier === '淘汰' && (
                      <span className="text-[10px] px-1 py-0.2 rounded bg-rose-500/10 text-rose-600 font-semibold">
                        {t('清0拦截', 'Zero-Out')}
                      </span>
                    )}
                  </div>

                  {isSelected && <Check size={14} className="text-primary shrink-0" />}
                </button>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    );
  },
);

PositionTierSelector.displayName = 'PositionTierSelector';
export default PositionTierSelector;
