import React, { memo, useCallback, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X, type LucideIcon } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import { useLocale } from '@/i18n';

interface DiffDrawerShellProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle: ReactNode;
  icon: LucideIcon;
  titleId: string;
  badge?: ReactNode;
  headerActions?: ReactNode;
  saving?: boolean;
  saveStatus?: ReactNode;
  onSubmitShortcut?: () => void;
  children: ReactNode;
  footer: ReactNode;
}

/**
 * 三个配置页差异核对抽屉的统一外壳：同宽、同满高、同头部/底部与进出场动效。
 */
export const DiffDrawerShell: React.FC<DiffDrawerShellProps> = memo(({
  open,
  onClose,
  title,
  subtitle,
  icon: Icon,
  titleId,
  badge,
  headerActions,
  saving = false,
  saveStatus,
  onSubmitShortcut,
  children,
  footer,
}) => {
  const { t } = useLocale();
  const [isClosing, setIsClosing] = useState(false);
  const closingRef = React.useRef(false);
  const closeTimerRef = React.useRef<number | null>(null);
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;

  const handleClose = useCallback(() => {
    if (saving || closingRef.current) return;
    closingRef.current = true;
    setIsClosing(true);
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      closingRef.current = false;
      setIsClosing(false);
      onCloseRef.current();
    }, 200);
  }, [saving]);

  useEffect(() => {
    if (!open) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      closingRef.current = false;
      setIsClosing(false);
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleClose();
      } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        if (!saving) onSubmitShortcut?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [open, handleClose, saving, onSubmitShortcut]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`aw-drawer-overlay aw-drawer-overlay--full ${isClosing ? 'is-closing' : ''}`}
      onClick={(event) => {
        event.stopPropagation();
        handleClose();
      }}
      role="presentation"
    >
      <div
        className="aw-drawer-panel aw-drawer-panel--diff"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="aw-drawer-header">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="size-4" />
            </div>
            <div className="min-w-0">
              <div id={titleId} className="flex items-center gap-2 text-base font-semibold text-foreground">
                <span className="truncate">{title}</span>
                {badge}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">{subtitle}</div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {headerActions}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={(event) => {
                event.stopPropagation();
                handleClose();
              }}
              aria-label={t('关闭抽屉', 'Close drawer')}
              disabled={saving}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="aw-drawer-body">{children}</div>

        {saveStatus && <div className="px-4 pb-2">{saveStatus}</div>}
        <div className="aw-drawer-footer">{footer}</div>
      </div>
    </div>,
    document.body,
  );
});

DiffDrawerShell.displayName = 'DiffDrawerShell';
export default DiffDrawerShell;
