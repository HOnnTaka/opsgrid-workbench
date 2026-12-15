import React, { memo, useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { SlidersHorizontal, X, RotateCcw, Check, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import type { ColorReviewRuleConfig } from './allocation-config-service';
import { DEFAULT_COLOR_RATIO_DIVERGENCE_THRESHOLDS } from '@shared/daily-inventory-semantics';

export interface ColorRatioThresholdDialogProps {
  open: boolean;
  onClose: () => void;
  rule: ColorReviewRuleConfig;
  onSave: (updates: Partial<ColorReviewRuleConfig>) => void;
}

export const ColorRatioThresholdDialog: React.FC<ColorRatioThresholdDialogProps> = memo(({
  open,
  onClose,
  rule,
  onSave,
}) => {
  const [fewColorsThreshold, setFewColorsThreshold] = useState<number>(
    rule.thresholdFewColors ?? DEFAULT_COLOR_RATIO_DIVERGENCE_THRESHOLDS.thresholdFewColors,
  );
  const [manyColorsThreshold, setManyColorsThreshold] = useState<number>(
    rule.thresholdManyColors ?? DEFAULT_COLOR_RATIO_DIVERGENCE_THRESHOLDS.thresholdManyColors,
  );

  useEffect(() => {
    if (open) {
      setFewColorsThreshold(
        rule.thresholdFewColors ?? DEFAULT_COLOR_RATIO_DIVERGENCE_THRESHOLDS.thresholdFewColors,
      );
      setManyColorsThreshold(
        rule.thresholdManyColors ?? DEFAULT_COLOR_RATIO_DIVERGENCE_THRESHOLDS.thresholdManyColors,
      );
    }
  }, [open, rule.thresholdFewColors, rule.thresholdManyColors]);

  const handleReset = useCallback(() => {
    setFewColorsThreshold(DEFAULT_COLOR_RATIO_DIVERGENCE_THRESHOLDS.thresholdFewColors);
    setManyColorsThreshold(DEFAULT_COLOR_RATIO_DIVERGENCE_THRESHOLDS.thresholdManyColors);
    toast.info('已恢复默认阈值（≤3色 10%，>3色 5%），点击保存后生效');
  }, []);

  const handleSave = useCallback(() => {
    const few = Number(fewColorsThreshold);
    const many = Number(manyColorsThreshold);

    if (!Number.isFinite(few) || few < 1 || few > 100) {
      toast.error('单款3色内偏离阈值必须在 1% 至 100% 之间');
      return;
    }
    if (!Number.isFinite(many) || many < 1 || many > 100) {
      toast.error('单款3色以上偏离阈值必须在 1% 至 100% 之间');
      return;
    }

    onSave({
      thresholdFewColors: few,
      thresholdManyColors: many,
    });
    toast.success(`偏离阈值已保存生效：≤3色 ${few}%，>3色 ${many}%`);
    onClose();
  }, [fewColorsThreshold, manyColorsThreshold, onSave, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="threshold-dialog-title"
      className="glass-modal-backdrop fixed inset-0 z-[1200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="glass-modal-panel relative w-full max-w-md bg-card text-card-foreground border border-border rounded-xl shadow-xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 头部 */}
        <div className="glass-modal-header flex items-center justify-between px-5 py-4 border-b border-border bg-muted/30">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-primary/10 text-primary">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <div>
              <h3 id="threshold-dialog-title" className="text-base font-semibold leading-tight">
                30d 比例偏差告警阈值设置
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                根据单款颜色数量动态匹配告警偏离阈值
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            aria-label="关闭弹窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 表单内容 */}
        <div className="p-5 space-y-4">
          <div className="rounded-lg border border-border bg-muted/10 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="few-colors-threshold" className="text-sm font-medium text-foreground">
                单款 3 色及以内（≤3色）偏离阈值
              </label>
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                默认 10%
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              适用于颜色数 ≤ 3 的款式，当颜色 30d 比例偏差绝对值达到此阈值时预警。
            </p>
            <div className="flex items-center gap-2 pt-1">
              <div className="relative flex-1">
                <input
                  id="few-colors-threshold"
                  type="number"
                  min={1}
                  max={100}
                  step={0.5}
                  value={fewColorsThreshold}
                  onChange={(e) => setFewColorsThreshold(parseFloat(e.target.value) || 0)}
                  className="w-full h-9 px-3 pr-8 rounded-md border border-input bg-background text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-mono">
                  %
                </span>
              </div>
              <span className="text-xs text-muted-foreground font-mono whitespace-nowrap">
                (即 ±{(fewColorsThreshold || 0).toFixed(1)}pp)
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-muted/10 p-3.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="many-colors-threshold" className="text-sm font-medium text-foreground">
                单款 3 色以上（&gt;3色）偏离阈值
              </label>
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                默认 5%
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              适用于多颜色款式（4色及以上），当颜色 30d 比例偏差绝对值达到此阈值时预警。
            </p>
            <div className="flex items-center gap-2 pt-1">
              <div className="relative flex-1">
                <input
                  id="many-colors-threshold"
                  type="number"
                  min={1}
                  max={100}
                  step={0.5}
                  value={manyColorsThreshold}
                  onChange={(e) => setManyColorsThreshold(parseFloat(e.target.value) || 0)}
                  className="w-full h-9 px-3 pr-8 rounded-md border border-input bg-background text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-mono">
                  %
                </span>
              </div>
              <span className="text-xs text-muted-foreground font-mono whitespace-nowrap">
                (即 ±{(manyColorsThreshold || 0).toFixed(1)}pp)
              </span>
            </div>
          </div>

          <div className="flex items-start gap-2 p-3 rounded-md bg-primary/5 border border-primary/20 text-xs text-muted-foreground leading-relaxed">
            <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-foreground">生效规则与逻辑口径说明：</p>
              <p className="mt-0.5">
                • 偏离计算：<span className="font-mono text-foreground font-medium">30d 比例偏差 = 当前确认比例 − 30d 销量参考比例</span>。
              </p>
              <p className="mt-0.5">
                • 预警效果：超出阈值的颜色在“比例偏差”列标红预警，并纳入顶部状态筛选中的“30d偏离款”。
              </p>
            </div>
          </div>
        </div>

        {/* 底部按钮栏 */}
        <div className="flex items-center justify-between px-5 py-3.5 border-t border-border bg-muted/20">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="text-xs gap-1.5 text-muted-foreground hover:text-foreground"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            恢复默认
          </Button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              className="text-xs"
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSave}
              className="text-xs gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              保存并生效
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
});

ColorRatioThresholdDialog.displayName = 'ColorRatioThresholdDialog';
