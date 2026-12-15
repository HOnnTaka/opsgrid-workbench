import { useId, useState } from 'react';
import { Maximize2, RotateCcw, SlidersHorizontal, Trash2 } from 'lucide-react';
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
const GRID_LINE_OPTIONS: Array<{ id: RawGridLinesMode; label: string }> = [
  { id: 'both', label: 'Excel 全框线' },
  { id: 'horizontal', label: '简约横线' },
];

export function RawStyleSettingsPopover({
  appearance,
  hasCustomLayout,
  onUpdateAppearance,
  onAutoSizeAllColumns,
  onResetCurrentScopeLayout,
  onResetAllPreferences,
}: RawStyleSettingsPopoverProps) {
  const [open, setOpen] = useState(false);
  const condId = useId();
  const barId = useId();
  const wrapId = useId();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="raw-wb-action-btn"
          aria-label="表格样式与记忆设置"
          title="调整密度、网格线、条件格式、数据条与列宽记忆"
        >
          <SlidersHorizontal size={14} aria-hidden="true" />
          <span>样式</span>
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
            <strong>工作表样式与记忆</strong>
            <span>列宽、列序与排序自动记忆</span>
          </div>
        </div>

        <div className="raw-wb-style-body">
          <div className="raw-wb-style-section">
            <span className="raw-wb-style-label">行高密度</span>
            <div
              className="raw-wb-seg-group"
              role="group"
              aria-label="行高密度"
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
            <span className="raw-wb-style-label">单元格网格线</span>
            <div
              className="raw-wb-seg-group"
              role="group"
              aria-label="网格线模式"
            >
              {GRID_LINE_OPTIONS.map((option) => (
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
                <strong>条件着色</strong>
                <span>预警状态、变化趋势、覆盖天数与补货突出</span>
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
                <strong>销量与下单数据条</strong>
                <span>基于 P95 分位自动缩放条形比例</span>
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
                <strong>表头自动换行</strong>
                <span>折行展示超长列标题</span>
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
              <span>自动适配当前全部列宽</span>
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
              <span>恢复当前切面默认列宽与排序</span>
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
              <span>重置全页面所有已保存偏好</span>
            </button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
