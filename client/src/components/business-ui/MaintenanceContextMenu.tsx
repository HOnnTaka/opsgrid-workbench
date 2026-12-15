import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { getAppZoomFactor, getZoomedViewportSize, toZoomedCssPx } from '@/lib/viewport-zoom';
import {
  Sparkles,
  Tags,
  Percent,
  Target,
  ClipboardList,
  Truck,
  Copy,
  Check,
  ExternalLink,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { useSkuFocus } from '@/pages/DailyInventory/SkuFocusContext';
import type { Item } from '@/pages/DailyInventory/types';
import { useLocale } from '@/i18n';
import { copyToClipboard } from './CopyableCode';

export interface MaintenanceContextMenuAction {
  key: string;
  label: string;
  desc?: string;
  badge?: string;
  icon?: LucideIcon;
  iconColor?: string;
  variant?: 'default' | 'destructive';
  disabled?: boolean;
  onSelect: () => void;
}

export interface MaintenanceContextMenuCopyItem {
  key: string;
  label: string;
  value: string;
  count?: number;
}

export interface MaintenanceContextMenuTarget {
  spu?: string;
  color?: string;
  sku?: string;
  size?: string;
  pr?: string;
  pos?: string[];
  styles?: string[];
  factories?: string[];
  x: number;
  y: number;
  type?: 'spu' | 'sku' | 'pr' | 'factory';
  customActions?: MaintenanceContextMenuAction[];
  extraCopyItems?: MaintenanceContextMenuCopyItem[];
}

export type MaintenancePageType =
  | 'reorderAllocationConfig'
  | 'spuOperations'
  | 'styleColorPositionConfig'
  | 'targetMonthlyConfig'
  | 'fourCountryReplenishment'
  | 'deliveryTracking'
  | 'replenishmentWorkflow'
  | 'rankings';

export interface MaintenanceContextMenuProps {
  target: MaintenanceContextMenuTarget | null;
  onClose: () => void;
  currentPage: MaintenancePageType;
}

export function shouldIgnoreContextMenuEvent(
  eventTarget: EventTarget | null,
): boolean {
  if (typeof HTMLElement === 'undefined' || !(eventTarget instanceof HTMLElement)) {
    return false;
  }
  return Boolean(
    eventTarget.closest(
      'input, textarea, select, [contenteditable="true"], [data-no-context-menu="true"]',
    ),
  );
}

export const MaintenanceContextMenu: React.FC<MaintenanceContextMenuProps> = ({
  target,
  onClose,
  currentPage,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [copied, setCopied] = useState(false);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const { locale, t, tf, td } = useLocale();
  const {
    openSpuHierarchy,
    openStyleColorPosition,
    openTargetMonthly,
    openReorderAllocation,
    openReplenishment,
    openDeliveryTracking,
  } = useSkuFocus();

  useEffect(() => {
    setCopied(false);
  }, [target]);

  const copyTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (!target || typeof window === 'undefined') {
      setPosition(null);
      return;
    }
    const el = menuRef.current;
    const width = el?.offsetWidth || 248;
    const height = el?.offsetHeight || 400;
    const zoom = getAppZoomFactor();
    const { width: vw, height: vh } = getZoomedViewportSize(zoom);
    const left = Math.max(8, Math.min(toZoomedCssPx(target.x, zoom), vw - width - 12));
    const top = Math.max(8, Math.min(toZoomedCssPx(target.y, zoom), vh - height - 12));
    setPosition({ left, top });
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (prev && !menuRef.current?.contains(prev)) {
      previousFocusRef.current = prev;
    }
    const firstBtn = menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    firstBtn?.focus({ preventScroll: true });

    const closeAndRestoreFocus = () => {
      const origin = previousFocusRef.current;
      previousFocusRef.current = null;
      onClose();
      if (origin && origin.isConnected) {
        window.requestAnimationFrame(() => origin.focus({ preventScroll: true }));
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeAndRestoreFocus();
        return;
      }
      if (
        e.key !== 'ArrowDown' &&
        e.key !== 'ArrowUp' &&
        e.key !== 'Home' &&
        e.key !== 'End'
      ) {
        return;
      }
      const buttons = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
      );
      if (buttons.length === 0) return;
      e.preventDefault();
      const idx = buttons.findIndex((b) => b === document.activeElement);
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? buttons.length - 1
            : (idx + buttons.length + (e.key === 'ArrowDown' ? 1 : -1)) % buttons.length;
      buttons[next]?.focus({ preventScroll: true });
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        previousFocusRef.current = null;
        onClose();
      }
    };
    const handleScroll = () => {
      previousFocusRef.current = null;
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [target, onClose]);

  const handleCopy = useCallback(
    (text: string, label: string, count?: number) => {
      copyToClipboard(text).then((success) => {
        if (success) {
          setCopied(true);
          if (count && count > 1) {
            toast.success(
              tf('已复制 {count} 个 {label} (换行分隔)', 'Copied {count} {label} items (newline-separated)', {
                count,
                label,
              }),
            );
          } else {
            toast.success(
              tf('已复制{label}: {text}', 'Copied {label}: {text}', {
                label,
                text,
              }),
            );
          }
          if (copyTimerRef.current !== null) {
            window.clearTimeout(copyTimerRef.current);
          }
          copyTimerRef.current = window.setTimeout(() => {
            copyTimerRef.current = null;
            setCopied(false);
            onClose();
          }, 300);
        } else {
          toast.error(t('复制失败，请重试', 'Copy failed, please retry'));
        }
      });
    },
    [onClose, t, tf],
  );

  const effectiveSpu = target?.spu || (target?.styles && target.styles.length > 0 ? target.styles[0] : '');

  const handleNavigate = useCallback(
    (destination: MaintenancePageType) => {
      if (!target) return;
      onClose();
      const targetItem: Item = {
        id: target.sku || effectiveSpu || target.pr || '',
        cells: {
          appSpu: effectiveSpu,
          spuCode: effectiveSpu,
          color: target.color || '',
          skuCode: target.sku || '',
        },
      };

      switch (destination) {
        case 'spuOperations':
          openSpuHierarchy(targetItem);
          break;
        case 'styleColorPositionConfig':
          openStyleColorPosition(targetItem);
          break;
        case 'targetMonthlyConfig':
          openTargetMonthly(targetItem);
          break;
        case 'reorderAllocationConfig':
          openReorderAllocation(targetItem);
          break;
        case 'fourCountryReplenishment':
          openReplenishment(targetItem);
          break;
        case 'deliveryTracking':
          openDeliveryTracking(targetItem);
          break;
      }
    },
    [
      target,
      effectiveSpu,
      onClose,
      openSpuHierarchy,
      openStyleColorPosition,
      openTargetMonthly,
      openReorderAllocation,
      openReplenishment,
      openDeliveryTracking,
    ],
  );

  if (!target || typeof document === 'undefined') return null;

  const isPrMode = target.type === 'pr' || (Boolean(target.pr) && !target.spu && !target.sku);
  const isSkuMode = target.type === 'sku' && Boolean(target.sku);
  const hasPos = Boolean(target.pos && target.pos.length > 0);
  const headerMainTitle = isPrMode
    ? target.pr
    : isSkuMode
      ? target.sku
      : target.spu ||
        target.sku ||
        target.pr ||
        (target.factories?.[0]
          ? tf('工厂: {factory}', 'Factory: {factory}', { factory: target.factories[0] })
          : t('操作菜单', 'Actions Menu'));

  const menuWidth = 232;
  const menuHeight = 280;
  const fallbackLeft = Math.max(
    8,
    Math.min(
      target.x,
      (typeof window !== 'undefined' ? window.innerWidth : 1200) - menuWidth - 12,
    ),
  );
  const fallbackTop = Math.max(
    8,
    Math.min(
      target.y,
      (typeof window !== 'undefined' ? window.innerHeight : 800) - menuHeight - 12,
    ),
  );
  const customActions = target.customActions ?? [];
  const extraCopyItems = target.extraCopyItems ?? [];

  const menuItems = [
    {
      key: 'spuOperations' as const,
      label: t('库销看板', 'Inventory Board'),
      icon: Sparkles,
      iconColor: 'text-amber-500',
    },
    {
      key: 'styleColorPositionConfig' as const,
      label: t('款色定位维护', 'Style Positioning'),
      icon: Tags,
      iconColor: 'text-indigo-500',
    },
    {
      key: 'reorderAllocationConfig' as const,
      label: t('返单比例维护', 'Reorder Ratio'),
      icon: Percent,
      iconColor: 'text-emerald-500',
    },
    {
      key: 'targetMonthlyConfig' as const,
      label: t('月度目标维护', 'Monthly Targets'),
      icon: Target,
      iconColor: 'text-rose-500',
    },
    {
      key: 'fourCountryReplenishment' as const,
      label: t('四国补货', '4-Country Replenish'),
      icon: ClipboardList,
      iconColor: 'text-blue-500',
    },
    {
      key: 'deliveryTracking' as const,
      label: t('货期跟踪', 'Delivery Tracking'),
      icon: Truck,
      iconColor: 'text-primary',
    },
  ].filter((item) => item.key !== currentPage);

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={
        headerMainTitle
          ? tf('{title} 操作菜单', '{title} actions menu', { title: headerMainTitle })
          : t('操作菜单', 'Actions menu')
      }
      className="fixed z-[1300] min-w-[210px] max-w-[268px] max-h-[calc(var(--app-dvh)-24px)] overflow-y-auto rounded-lg border border-border frosted-popover p-1.5 text-popover-foreground shadow-2xl animate-in fade-in-0 zoom-in-95 text-xs select-none"
      style={{
        left: `${position?.left ?? fallbackLeft}px`,
        top: `${position?.top ?? fallbackTop}px`,
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* 头部标题信息 */}
      <div className="flex items-center justify-between border-b border-border/80 px-2 py-1.5 mb-1">
        <div className="flex flex-col min-w-0 pr-1">
          <span className="font-mono font-bold text-foreground text-xs truncate">
            {headerMainTitle}
          </span>
          {isPrMode ? (
            <span className="text-[10px] text-muted-foreground truncate">
              {target.factories && target.factories.length > 0
                ? `${target.factories.slice(0, 2).join(locale === 'en' ? ', ' : '、')} · `
                : ''}
              {hasPos
                ? tf('{count} 张 PO', '{count} POs', { count: target.pos!.length })
                : t('无PO', 'No PO')}
              {target.styles && target.styles.length > 0
                ? tf(' · {count} 款', ' · {count} styles', { count: target.styles.length })
                : ''}
            </span>
          ) : isSkuMode ? (
            <span className="text-[10px] text-muted-foreground truncate">
              {[target.spu, target.color ? td(target.color) : '', target.size].filter(Boolean).join(' · ') ||
                t('SKU 快捷操作', 'SKU Quick Actions')}
            </span>
          ) : (
            target.color ? (
              <span className="text-[10px] text-muted-foreground truncate">
                {tf('颜色：{color}', 'Color: {color}', { color: td(target.color) })}
                {target.size ? ` · ${target.size}` : ''}
              </span>
            ) : target.pr ? (
              <span className="text-[10px] text-muted-foreground truncate">
                PR：{target.pr}
              </span>
            ) : null
          )}
        </div>
        <button
          type="button"
          onClick={() => {
            const copyVal = isPrMode
              ? (target.pr || '')
              : isSkuMode
                ? (target.sku || '')
                : (target.spu || target.sku || target.pr || target.factories?.[0] || '');
            const copyLabel = isPrMode
              ? t('PR单号', 'PR No.')
              : isSkuMode
                ? 'SKU'
                : (target.spu
                    ? t('款号', 'SPU')
                    : (target.sku
                        ? 'SKU'
                        : (target.pr ? t('PR单号', 'PR No.') : t('名称', 'Name'))));
            if (copyVal) handleCopy(copyVal, copyLabel);
          }}
          className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground transition-colors shrink-0"
          title={
            isPrMode
              ? t('复制PR单号', 'Copy PR No.')
              : isSkuMode
                ? t('复制SKU', 'Copy SKU')
                : t('复制款号', 'Copy SPU')
          }
        >
          {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
        </button>
      </div>

      {/* 业务工作台当前页上下文专属操作 */}
      {customActions.length > 0 && (
        <div className="mb-1 pb-1 border-b border-border/80 space-y-0.5">
          <div className="px-2 pt-0.5 pb-0.5 text-[10px] font-medium text-muted-foreground/80">
            {t('当前页面', 'Current Page')}
          </div>
          {customActions.map((action) => {
            const Icon = action.icon;
            const isDestructive = action.variant === 'destructive';
            return (
              <button
                key={action.key}
                type="button"
                disabled={action.disabled}
                title={action.desc}
                onClick={() => {
                  if (action.disabled) return;
                  onClose();
                  action.onSelect();
                }}
                className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left transition-colors group ${
                  action.disabled
                    ? 'opacity-50 cursor-not-allowed'
                    : isDestructive
                      ? 'hover:bg-destructive/12 focus-visible:bg-destructive/12 text-destructive cursor-pointer'
                      : 'hover:bg-foreground/8 focus-visible:bg-foreground/8 text-foreground cursor-pointer'
                }`}
              >
                {Icon && (
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isDestructive ? 'text-destructive' : action.iconColor || 'text-primary'
                    }`}
                  />
                )}
                <span
                  className={`font-medium text-xs leading-tight truncate flex-1 ${
                    isDestructive
                      ? 'text-destructive'
                      : 'text-foreground group-hover:text-primary'
                  }`}
                >
                  {td(action.label)}
                </span>
                {action.badge && (
                  <span className="text-[9px] px-1 rounded bg-muted text-muted-foreground font-mono shrink-0">
                    {td(action.badge)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* 针对 PR 或具备 PO 的上下文，提供首要的「复制所有 PO 号」操作 */}
      {(isPrMode || hasPos) && (
        <div className="mb-1">
          <button
            type="button"
            disabled={!hasPos}
            title={
              hasPos
                ? tf('换行批量复制 {count} 张关联 PO 单号', 'Copy {count} linked PO numbers (newline-separated)', {
                    count: target.pos!.length,
                  })
                : t('当前 PR 下暂无有效 PO 编号', 'No valid PO number under current PR')
            }
            onClick={() => {
              if (target.pos && target.pos.length > 0) {
                handleCopy(target.pos.join('\n'), t('PO号', 'PO No.'), target.pos.length);
              }
            }}
            className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left transition-colors group ${
              hasPos
                ? 'hover:bg-foreground/8 focus-visible:bg-foreground/8 cursor-pointer bg-primary/8'
                : 'opacity-50 cursor-not-allowed'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 shrink-0 text-indigo-500" />
            <span className="font-medium text-foreground text-xs leading-tight group-hover:text-primary flex-1 truncate">
              {t('复制所有 PO 号', 'Copy All PO Numbers')}
            </span>
            {hasPos && (
              <span className="text-[9px] px-1 py-0.2 rounded bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300 font-mono font-bold shrink-0">
                {tf('{count} 张', '{count}', { count: target.pos!.length })}
              </span>
            )}
          </button>
        </div>
      )}

      {/* 页面跳转项（当存在关联款式信息时提供直达，紧凑单行无副标题） */}
      {effectiveSpu && menuItems.length > 0 && (
        <div className="space-y-0.5">
          <div className="px-2 pt-0.5 pb-0.5 text-[10px] font-medium text-muted-foreground/80">
            {t('前往', 'Go To')}
          </div>
          {menuItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleNavigate(item.key)}
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left hover:bg-foreground/8 focus-visible:bg-foreground/8 text-foreground cursor-pointer transition-colors group"
              >
                <Icon className={`w-3.5 h-3.5 shrink-0 ${item.iconColor}`} />
                <span className="font-medium text-foreground text-xs leading-tight group-hover:text-primary flex-1 truncate">
                  {item.label}
                </span>
                <ExternalLink className="w-2.5 h-2.5 text-muted-foreground/60 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-1" />
              </button>
            );
          })}
        </div>
      )}

      {/* 快捷复制与辅助操作 */}
      <div className="border-t border-border/80 mt-1 pt-1 space-y-0.5">
        {target.pr && (
          <button
            type="button"
            onClick={() => handleCopy(target.pr!, t('PR单号', 'PR No.'))}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors"
          >
            <Copy className="w-3 h-3 shrink-0" />
            <span className="truncate">{tf('复制 PR 单号 ({pr})', 'Copy PR ({pr})', { pr: target.pr })}</span>
          </button>
        )}
        {hasPos && target.pos!.length === 1 && (
          <button
            type="button"
            onClick={() => handleCopy(target.pos![0], t('PO单号', 'PO No.'))}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors"
          >
            <Copy className="w-3 h-3 shrink-0" />
            <span className="truncate">{tf('复制 PO 号 ({po})', 'Copy PO ({po})', { po: target.pos![0] })}</span>
          </button>
        )}
        {target.sku && (
          <button
            type="button"
            onClick={() => handleCopy(target.sku!, 'SKU')}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors"
          >
            <Copy className="w-3 h-3 shrink-0" />
            <span className="truncate">{tf('复制 SKU ({sku})', 'Copy SKU ({sku})', { sku: target.sku })}</span>
          </button>
        )}
        {target.spu && (
          <button
            type="button"
            onClick={() => handleCopy(target.spu!, t('款号', 'SPU'))}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors"
          >
            <Copy className="w-3 h-3 shrink-0" />
            <span className="truncate">{tf('复制款号 ({spu})', 'Copy SPU ({spu})', { spu: target.spu })}</span>
          </button>
        )}
        {target.color && target.spu && (
          <button
            type="button"
            onClick={() => handleCopy(`${target.spu} ${target.color}`, t('款色', 'Style-Color'))}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors"
          >
            <Copy className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {tf('复制款色 ({spu} {color})', 'Copy Style-Color ({spu} {color})', {
                spu: target.spu,
                color: td(target.color),
              })}
            </span>
          </button>
        )}
        {target.styles && target.styles.length > 1 && (
          <button
            type="button"
            onClick={() => handleCopy(target.styles!.join('\n'), t('所有款号', 'All SPUs'), target.styles!.length)}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors"
          >
            <Copy className="w-3 h-3 shrink-0" />
            <span className="truncate">
              {tf('复制所有款号 (共 {count} 款)', 'Copy All SPUs ({count})', { count: target.styles.length })}
            </span>
          </button>
        )}
        {extraCopyItems.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => handleCopy(item.value, td(item.label), item.count)}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors"
          >
            <Copy className="w-3 h-3 shrink-0" />
            <span className="truncate">{td(item.label)}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
};

export default MaintenanceContextMenu;
