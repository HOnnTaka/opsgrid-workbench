import React, { memo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { CountryScope } from "@/pages/DailyInventory/types";
import { useLocale } from "@/i18n";

export interface CountryScopeOption {
  key: CountryScope;
  label: string;
  shortLabel: string;
  desc: string;
}

export const COUNTRY_SCOPE_OPTIONS: readonly CountryScopeOption[] = [
  { key: "summary", label: "汇总", shortLabel: "汇总", desc: "全站点汇总" },
  { key: "thai", label: "泰国", shortLabel: "泰", desc: "Thailand" },
  { key: "philippines", label: "菲律宾", shortLabel: "菲", desc: "Philippines" },
  { key: "indonesia", label: "印尼", shortLabel: "印", desc: "Indonesia" },
  { key: "malaysia", label: "马来", shortLabel: "马", desc: "Malaysia" },
  { key: "vietnam", label: "越南", shortLabel: "越", desc: "Vietnam" },
] as const;

export interface CountryScopeSelectPopoverProps {
  value: CountryScope;
  onChange: (value: CountryScope) => void;
  className?: string;
}

export const CountryScopeSelectPopover = memo<CountryScopeSelectPopoverProps>(
  function CountryScopeSelectPopover({ value, onChange, className = "" }) {
    const { t, tc } = useLocale();
    const [open, setOpen] = useState(false);
    const current =
      COUNTRY_SCOPE_OPTIONS.find((opt) => opt.key === value) ||
      COUNTRY_SCOPE_OPTIONS[0];

    return (
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={`top-country-select-wrapper font-mono ${open ? "is-active" : ""} ${className}`}
            aria-label={t("切换国家数据范围", "Switch country scope")}
          >
            <span className="select-label">{t("范围:", "Scope:")}</span>
            <span className="select-current-value">{tc(current.label)}</span>
            <ChevronDown
              size={12}
              className={`select-icon transition-transform duration-200 ${open ? "rotate-180" : ""}`}
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={6}
          className="country-scope-popover-content spu-filter-popover-content font-mono"
        >
          <div className="country-scope-popover-header">
            <span className="popover-title">{t("切换业务站点范围", "Switch Business Site Scope")}</span>
          </div>
          <div className="country-scope-option-list">
            {COUNTRY_SCOPE_OPTIONS.map((opt) => {
              const isSelected = value === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  className={`country-scope-option-item ${isSelected ? "selected" : ""}`}
                  onClick={() => {
                    onChange(opt.key);
                    setOpen(false);
                  }}
                >
                  <div className="country-item-left">
                    <span className="country-item-label">{tc(opt.label)}</span>
                    <span className="country-item-desc">
                      {opt.key === "summary" ? t("全站点汇总", "All 5 Sites") : opt.desc}
                    </span>
                  </div>
                  {isSelected && (
                    <span className="country-item-check" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    );
  }
);

CountryScopeSelectPopover.displayName = "CountryScopeSelectPopover";
