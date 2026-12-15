import React, { memo, type ReactNode } from 'react';
import { RotateCcw, Save, Sparkles, type LucideIcon } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import { Spinner } from '@client/src/components/ui/spinner';
import { useLocale } from '@/i18n';

interface DraftDockProps {
  /** 主提示文案，例如「待保存修改 5 款色」 */
  message: ReactNode;
  /** 次要说明，例如折合 SKU 数或涉及 SPU 数 */
  hint?: ReactNode;
  icon?: LucideIcon;
  discardLabel?: string;
  onDiscard: () => void;
  commitLabel: ReactNode;
  onCommit: () => void;
  saving?: boolean;
}

/**
 * 三个配置页共用的底部待保存草稿坞：统一样式、层级与交互顺序（先放弃、后提交）。
 */
export const DraftDock: React.FC<DraftDockProps> = memo(({
  message,
  hint,
  icon: Icon = Sparkles,
  discardLabel,
  onDiscard,
  commitLabel,
  onCommit,
  saving = false,
}) => {
  const { t } = useLocale();
  return (
    <div className="aw-floating-draft-dock" role="status" aria-live="polite">
      <div className="aw-dock-info">
        <span className="aw-dock-icon"><Icon className="size-4" /></span>
        <span className="aw-dock-text">
          <span className="font-semibold text-foreground">{message}</span>
          {hint && <span className="ml-1.5 text-xs text-muted-foreground">{hint}</span>}
        </span>
      </div>
      <div className="aw-dock-actions">
        <Button
          variant="ghost"
          size="sm"
          onClick={onDiscard}
          disabled={saving}
          className="h-8 gap-1.5 px-3 text-xs text-muted-foreground hover:text-destructive"
        >
          <RotateCcw className="size-3.5" />
          {discardLabel ?? t('放弃修改', 'Discard')}
        </Button>
        <Button
          size="sm"
          onClick={onCommit}
          disabled={saving}
          className="h-8 gap-1.5 px-4 text-xs font-semibold shadow-sm"
        >
          {saving ? <Spinner aria-label={t('正在保存', 'Saving')} /> : <Save className="size-3.5" />}
          {commitLabel}
        </Button>
      </div>
    </div>
  );
});

DraftDock.displayName = 'DraftDock';
export default DraftDock;
