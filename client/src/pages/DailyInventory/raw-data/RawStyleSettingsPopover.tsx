import { useId, useState } from 'react';
import { Maximize2, RotateCcw, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useLocale } from '@/i18n';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import {
  DENSITY_METRICS,
  type RawAppearancePreference,
  type RawDensity,
  type RawGridLinesMode,
} from './raw-data-preferences';

interface RawStyleSettingsPopoverProps {
  appearance: RawAppearancePreference;
  hasCustomLayout: boolean;
  onUpdateAppearance: (patch: Partial<RawAppearancePreference>) => void;
  onAutoSizeAllColumns: () => void;
  onResetCurrentScopeLayout: () => void;
  onResetAllPreferences: () => void;
}

const DENSITY_OPTIONS: RawDensity[] = ['compact', 'standard', 'comfortable'];

export function RawStyleSettingsPopover({
  appearance,
  hasCustomLayout,
  onUpdateAppearance,
  onAutoSizeAllColumns,
  onResetCurrentScopeLayout,
  onResetAllPreferences,
}: RawStyleSettingsPopoverProps) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const condId = useId();
  const barId = useId();
  const wrapId = useId();

  const gridLineOptions: Array<{ id: RawGridLinesMode; label: string }> = [
    { id: 'both', label: t('Excel 全框线', 'Full Grid') },
    { id: 'horizontal', label: t('简约横线', 'Horizontal Only') },
  ];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="raw-wb-action-btn"
          aria-label={t('表格样式与记忆设置', 'Sheet style & layout settings')}
          title={t(
            '调整密度、网格线、条件格式、数据条与列宽记忆',
            'Adjust density, grid lines, conditional formatting, data bars & layout memory',
          )}
        >
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span>{t('样式', 'Style')}</span>
          {hasCustomLayout && (
            <span className="raw-wb-dot-indicator" aria-hidden="true" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        collisionPadding={12}
        className="raw-wb-popover raw-wb-style-popover frosted-popover p-0"
      >
        <div className="raw-wb-popover-head">
          <div className="raw-wb-popover-title">
            <strong>{t('工作表样式与记忆', 'Sheet Style & Memory')}</strong>
            <span>{t('列宽、列序与排序自动记忆', 'Auto-saves column widths, order & sort')}</span>
          </div>
        </div>

        <div className="raw-wb-style-body">
          <div className="raw-wb-style-section">
            <span className="raw-wb-style-label">{t('行高密度', 'Row Density')}</span>
            <div
              className="raw-wb-seg-group"
              role="group"
              aria-label={t('行高密度', 'Row density')}
            >
              {DENSITY_OPTIONS.map((density) => (
                <button
                  key={density}
                  type="button"
                  className="raw-wb-seg-btn"
                  aria-pressed={appearance.density === density}
                  onClick={() => onUpdateAppearance({ density })}
                >
                  {DENSITY_METRICS[density].label}
                </button>
              ))}
            </div>
          </div>

          <div className="raw-wb-style-section">
            <span className="raw-wb-style-label">{t('单元格网格线', 'Grid Lines')}</span>
            <div
              className="raw-wb-seg-group"
              role="group"
              aria-label={t('网格线模式', 'Grid line mode')}
            >
              {gridLineOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className="raw-wb-seg-btn"
                  aria-pressed={appearance.gridLines === option.id}
                  onClick={() => onUpdateAppearance({ gridLines: option.id })}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="raw-wb-style-switches">
            <div className="raw-wb-switch-row">
              <label htmlFor={condId}>
                <strong>{t('条件着色', 'Conditional Formatting')}</strong>
                <span>{t('预警状态、变化趋势、覆盖天数与补货突出', 'Highlight alerts, trends, coverage & orders')}</span>
              </label>
              <Switch
                id={condId}
                checked={appearance.conditionalFormatting}
                onCheckedChange={(checked) =>
                  onUpdateAppearance({ conditionalFormatting: checked })
                }
              />
            </div>

            <div className="raw-wb-switch-row">
              <label htmlFor={barId}>
                <strong>{t('销量与下单数据条', 'Sales & Order Data Bars')}</strong>
                <span>{t('基于 P95 分位自动缩放条形比例', 'Auto-scaled bar width based on P95')}</span>
              </label>
              <Switch
                id={barId}
                checked={appearance.dataBars}
                onCheckedChange={(checked) =>
                  onUpdateAppearance({ dataBars: checked })
                }
              />
            </div>

            <div className="raw-wb-switch-row">
              <label htmlFor={wrapId}>
                <strong>{t('表头自动换行', 'Wrap Header Text')}</strong>
                <span>{t('折行展示超长列标题', 'Wrap long column headers')}</span>
              </label>
              <Switch
                id={wrapId}
                checked={appearance.wrapHeader}
                onCheckedChange={(checked) =>
                  onUpdateAppearance({ wrapHeader: checked })
                }
              />
            </div>
          </div>

          <div className="raw-wb-style-footer">
            <button
              type="button"
              className="raw-wb-footer-btn"
              onClick={() => {
                onAutoSizeAllColumns();
                setOpen(false);
              }}
            >
              <Maximize2 size={13} aria-hidden="true" />
              <span>{t('自动适配当前全部列宽', 'Auto-fit All Column Widths')}</span>
            </button>
            <button
              type="button"
              className="raw-wb-footer-btn"
              onClick={() => {
                onResetCurrentScopeLayout();
                setOpen(false);
              }}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>{t('恢复当前切面默认列宽与排序', 'Reset View Layout & Sort')}</span>
            </button>
            <button
              type="button"
              className="raw-wb-footer-btn raw-wb-footer-btn--danger"
              onClick={() => {
                onResetAllPreferences();
                setOpen(false);
              }}
            >
              <Trash2 size={13} aria-hidden="true" />
              <span>{t('重置全页面所有已保存偏好', 'Reset All Saved Preferences')}</span>
            </button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
