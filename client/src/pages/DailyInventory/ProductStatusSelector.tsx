import React, { memo, useState } from 'react';
import { Check, ChevronDown, Tag } from 'lucide-react';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@client/src/components/ui/popover';
import { useLocale } from '@/i18n';
import {
  PRODUCT_STATUS_CONFIGS,
  getProductStatusDesc,
  getProductStatusLabel,
} from './style-position-service';

export interface ProductStatusSelectorProps {
  value: string | null | undefined;
  originalValue?: string | null;
  isDraft?: boolean;
  onChange: (status: string | null) => void;
  disabled?: boolean;
  mini?: boolean;
  className?: string;
  titlePrefix?: string;
}

export const ProductStatusSelector: React.FC<ProductStatusSelectorProps> = memo(
  ({
    value,
    originalValue,
    isDraft = false,
    onChange,
    disabled = false,
    mini = false,
    className = '',
    titlePrefix,
  }) => {
    const [open, setOpen] = useState(false);
    const { locale, t, tf, td } = useLocale();
    const resolvedTitlePrefix = titlePrefix ? td(titlePrefix) : t('商品状态', 'Product Status');

    const normVal = (value || '').trim();
    const isDiscontinued = normVal === '停售';
    const currentKey = isDiscontinued ? '停售' : '在售';
    const config = PRODUCT_STATUS_CONFIGS[currentKey];
    const currentLabel = getProductStatusLabel(currentKey, locale);
    const currentDesc = getProductStatusDesc(currentKey, locale);

    const origVal = (originalValue || '').trim();
    const origKey = origVal === '停售' ? '停售' : '在售';
    const origLabel = getProductStatusLabel(origKey, locale);

    const handleSelect = (status: string | null) => {
      onChange(status);
      setOpen(false);
    };

    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            className={`maint-inline-select-trigger${isDraft ? ' is-draft' : ''} group relative inline-flex items-center justify-between gap-1 rounded-md border transition-all duration-150 outline-none select-none cursor-pointer ${
              mini ? 'px-1.5 py-0.5 text-[11px] min-w-[58px]' : 'px-2 py-0.5 text-xs min-w-[72px]'
            } ${
              isDraft
                ? 'border-amber-400 bg-amber-500/10 text-amber-950 dark:text-amber-200 shadow-xs ring-1 ring-amber-400/40 font-semibold'
                : 'border-border/70 hover:border-border hover:shadow-2xs bg-card text-foreground'
            } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${className}`}
            title={
              isDraft && originalValue !== undefined
                ? tf('待保存修改：原【{old}】 → 现【{next}】', 'Pending edit: {old} -> {next}', {
                    old: origLabel,
                    next: currentLabel,
                  })
                : `${resolvedTitlePrefix}: ${currentLabel} (${currentDesc})`
            }
          >
            <div className="flex items-center gap-1 min-w-0">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${config.dotClass} ${
                  isDraft ? 'animate-pulse' : ''
                }`}
              />
              <span className="truncate font-medium">{currentLabel}</span>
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
                title={t('待保存状态草稿', 'Unsaved status draft')}
              />
            )}
          </button>
        </PopoverTrigger>

        <PopoverContent
          align="start"
          sideOffset={4}
          className="w-40 p-1 frosted-popover border shadow-xl rounded-lg animate-in fade-in-50 zoom-in-95"
        >
          <div className="px-2 py-1 border-b mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="font-semibold text-foreground flex items-center gap-1">
              <Tag className="w-3 h-3 text-primary" />
              {tf('设置{prefix}', 'Set {prefix}', { prefix: resolvedTitlePrefix })}
            </span>
            {isDraft && (
              <span className="text-amber-600 dark:text-amber-400 text-[10px]">
                {tf('原: {old}', 'Orig: {old}', { old: origLabel })}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-0.5">
            {/* 在售 (正常在售状态，未设置停售) */}
            <button
              type="button"
              onClick={() => handleSelect(null)}
              className={`flex items-center justify-between px-2 py-1.5 rounded-md text-left transition-colors cursor-pointer text-xs ${
                !isDiscontinued
                  ? 'bg-primary/12 text-primary font-semibold'
                  : 'hover:bg-foreground/8 text-foreground'
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0 bg-emerald-500" />
                <span className="font-medium text-xs">{t('在售', 'On Sale')}</span>
              </div>
              {!isDiscontinued && <Check size={13} className="text-primary shrink-0" />}
            </button>

            {/* 停售 */}
            <button
              type="button"
              onClick={() => handleSelect('停售')}
              className={`flex items-center justify-between px-2 py-1.5 rounded-md text-left transition-colors cursor-pointer text-xs ${
                isDiscontinued
                  ? 'bg-primary/12 text-primary font-semibold'
                  : 'hover:bg-foreground/8 text-foreground'
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2 h-2 rounded-full shrink-0 bg-rose-500" />
                <span className="font-medium text-xs">{t('停售', 'Discontinued')}</span>
              </div>
              {isDiscontinued && <Check size={13} className="text-primary shrink-0" />}
            </button>
          </div>
        </PopoverContent>
      </Popover>
    );
  },
);

ProductStatusSelector.displayName = 'ProductStatusSelector';
export default ProductStatusSelector;
