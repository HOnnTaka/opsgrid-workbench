import { getAppZoomFactor, getZoomedBoundingClientRect, getZoomedViewportSize } from '@/lib/viewport-zoom';
import { LanguageSwitcher } from '@/components/ui/language-switcher';
import { useLocale } from '@/i18n';
import {
  type ReactNode,
  lazy,
  Suspense,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  BarChart3,
  Bell,
  BellOff,
  BellRing,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Download,
  FileSpreadsheet,
  History,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Percent,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Tags,
  Target,
} from 'lucide-react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { ThemeSwitcher } from '@client/src/components/ui/theme-switcher';
import { useThemeStyle, useGlassMode } from '@client/src/hooks/use-theme-style';
import { GlobalFilterPopover } from '../../components/business-ui/GlobalFilterPopover';
import { CountryScopeSelectPopover } from '../../components/business-ui/CountryScopeSelectPopover';
import type { CountryScope } from './types';
import { SnapshotFreshness } from './SnapshotFreshness';
import {
  useDailyInventoryCoreData,
  useDailyInventoryExport,
  useDailyInventorySnapshotProgress,
  useDailyInventoryTransition,
} from './DailyInventoryProvider';
import { INVENTORY_ROUTES } from '../../routes/inventory-routes';
import { preloadRoute } from '../../routes/inventory-page-loaders';
import { ApprovalUserAvatar } from './ApprovalUserAvatar';

const LazyInventoryExportDialog = lazy(() =>
  import('./InventoryExportDialog').then((m) => ({
    default: m.InventoryExportDialog,
  })),
);

function SnapshotRefreshProgressText({ snapshotDate }: { snapshotDate: string }) {
  const { td } = useLocale();
  const snapshotProgress = useDailyInventorySnapshotProgress();
  return (
    <>
      {snapshotDate}：{td(snapshotProgress.label)}
      {snapshotProgress.detail ? ` (${td(snapshotProgress.detail)})` : ''}
    </>
  );
}

function SnapshotRefreshProgressBar() {
  const { tf } = useLocale();
  const snapshotProgress = useDailyInventorySnapshotProgress();
  return (
    <span
      className="snapshot-refresh-progress"
      aria-label={tf('刷新进度 {val}%', 'Refresh progress {val}%', { val: snapshotProgress.value })}
    >
      <i style={{ width: `${snapshotProgress.value}%` }} />
    </span>
  );
}

function InventoryExportDialogHost({
  mounted,
  open,
  onClose,
  onReopen,
}: {
  mounted: boolean;
  open: boolean;
  onClose: () => void;
  onReopen: () => void;
}) {
  const { allSheet, filteredItems, dataFreshness, summary } = useDailyInventoryCoreData();
  const { countryScope } = useDailyInventoryTransition();
  const { activeExportItems } = useDailyInventoryExport();

  if (!mounted) return null;

  return (
    <Suspense fallback={null}>
      <LazyInventoryExportDialog
        open={open}
        onClose={onClose}
        onReopen={onReopen}
        items={activeExportItems !== undefined ? activeExportItems : filteredItems}
        allSheetItems={allSheet?.items}
        countryScope={countryScope}
        dateStr={dataFreshness?.snapshotDate || summary?.snapshotDate || undefined}
      />
    </Suspense>
  );
}
import { INVENTORY_ROLE_LABELS } from '@shared/inventory-access';
import { useInventoryAccess, describeAdminAccessDenial } from '../../hooks/use-inventory-access';
import { useAppBuildUpdate } from '../../hooks/use-app-build-update';
import { toast } from 'sonner';
import './daily-inventory.css';

const COUNTRY_SCOPES: ReadonlyArray<readonly [CountryScope, string]> = [
  ['summary', '汇总'],
  ['thai', '泰国'],
  ['philippines', '菲律宾'],
  ['indonesia', '印尼'],
  ['malaysia', '马来'],
  ['vietnam', '越南'],
];

type NavItem = readonly [
  icon: typeof LayoutDashboard,
  label: string,
  path: string,
];

interface NavGroup {
  id: string;
  ariaLabel: string;
  items: ReadonlyArray<NavItem>;
}

// 统一标准命名与路径映射：彻底清除 -G、WorkbenchB、New 等历史遗留字符
const NAV_GROUPS: ReadonlyArray<NavGroup> = [
  {
    id: 'operations',
    ariaLabel: '运营看板与货期补货',
    items: [
      [Sparkles, '库销看板', INVENTORY_ROUTES.operations],
      [LayoutDashboard, '总览（beta）', INVENTORY_ROUTES.home],
      [BarChart3, '排行（beta）', INVENTORY_ROUTES.rankings],
      // [Sparkles, '决策分析', INVENTORY_ROUTES.spuAnalysis],
      [Clock, '货期跟踪', INVENTORY_ROUTES.deliveryTracking],
      [ClipboardList, '四国补货', INVENTORY_ROUTES.fourCountryReplenishment],
    ],
  },
  {
    id: 'planning',
    ariaLabel: '补货下单与业务维护',
    items: [
      [ClipboardCheck, '补货下单', INVENTORY_ROUTES.replenishmentWorkflow],
      [Target, '目标维护', INVENTORY_ROUTES.targetMonthlyConfig],
      [Tags, '定位维护', INVENTORY_ROUTES.styleColorPositionConfig],
      [Percent, '比例维护', INVENTORY_ROUTES.reorderAllocationConfig],
    ],
  },
  {
    id: 'data-and-settings',
    ariaLabel: '数据与系统设置',
    items: [
      [FileSpreadsheet, '原始数据', INVENTORY_ROUTES.rawData],
      [History, '历史快照', INVENTORY_ROUTES.historySnapshots],
      [ShieldCheck, '系统管理', INVENTORY_ROUTES.admin],
    ],
  },
];

export function DailyInventoryLayout({ children }: { children: ReactNode }) {
  const { locale, t, tf, td, tc, tr } = useLocale();
  const navigate = useNavigate();
  const location = useLocation();
  const { themeStyle, setThemeStyle } = useThemeStyle();
  const { glassMode, toggleGlassMode } = useGlassMode();
  const access = useInventoryAccess();
  const roleLabel = access.loading
    ? t('核验中', 'Checking')
    : access.role
      ? tr(INVENTORY_ROLE_LABELS[access.role])
      : tr('只读');
  const navGroups = useMemo<ReadonlyArray<NavGroup>>(
    () => [
      {
        id: 'operations',
        ariaLabel: t('运营看板与货期补货', 'Operations HUD & Delivery'),
        items: [
          [Sparkles, t('库销看板', 'Inventory HUD'), INVENTORY_ROUTES.operations],
          [LayoutDashboard, t('总览（beta）', 'Overview (beta)'), INVENTORY_ROUTES.home],
          [BarChart3, t('排行（beta）', 'Rankings (beta)'), INVENTORY_ROUTES.rankings],
          [Clock, t('货期跟踪', 'Delivery Tracking'), INVENTORY_ROUTES.deliveryTracking],
          [ClipboardList, t('四国补货', '4-Site Replenish'), INVENTORY_ROUTES.fourCountryReplenishment],
        ],
      },
      {
        id: 'planning',
        ariaLabel: t('补货下单与业务维护', 'Planning & Maintenance'),
        items: [
          [ClipboardCheck, t('补货下单', 'Replenishment'), INVENTORY_ROUTES.replenishmentWorkflow],
          [Target, t('目标维护', 'Sales Targets'), INVENTORY_ROUTES.targetMonthlyConfig],
          [Tags, t('定位维护', 'Positioning'), INVENTORY_ROUTES.styleColorPositionConfig],
          [Percent, t('比例维护', 'Alloc Ratios'), INVENTORY_ROUTES.reorderAllocationConfig],
        ],
      },
      {
        id: 'data-and-settings',
        ariaLabel: t('数据与系统设置', 'Data & System Settings'),
        items: [
          [FileSpreadsheet, t('原始数据', 'Raw Data'), INVENTORY_ROUTES.rawData],
          [History, t('历史快照', 'Snapshots'), INVENTORY_ROUTES.historySnapshots],
          [ShieldCheck, t('系统管理', 'System Admin'), INVENTORY_ROUTES.admin],
        ],
      },
    ],
    [t],
  );
  const roleKind = access.canApplyDirectly
    ? 'admin'
    : access.canSubmitApproval
      ? 'operator'
      : 'reader';
  const {
    summary,
    allSheet,
    filteredItems,
    dataFreshness,
    loading,
    checkingUpdate,
    error,
    snapshotUpdateNotice,
    notificationPermission,
    notificationMuted,
    requestNotificationPermission,
    toggleNotificationPermission,
    loadDashboard,
    checkForSnapshotUpdate,
    refreshToLatestSnapshot,
    selectedSku,
  } = useDailyInventoryCoreData();
  const {
    hasBuildUpdate,
    dismissed: buildUpdateDismissed,
    reloadPage,
    dismissBuildUpdate,
  } = useAppBuildUpdate();
  const {
    countryScope,
    setCountryScope,
    globalFilter,
    handleGlobalFilterChange,
    isScopeTransitioning,
    configRefreshState,
  } = useDailyInventoryTransition();

  const [exportDialogMounted, setExportDialogMounted] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(typeof window !== 'undefined' ? window.innerWidth <= 768 : false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsContainerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverPos, setPopoverPos] = useState<{
    left: number;
    bottom: number;
    width: number;
  } | null>(null);

  // 顶部国家 Tab 滑块已转由纯 CSS 变量 (--tab-active-index) 与 GPU 硬件加速驱动，彻底消除强制同步重排 (Forced Reflow)
  const activeCountryIndex = Math.max(
    0,
    COUNTRY_SCOPES.findIndex(([scope]) => scope === countryScope),
  );

  const updatePopoverPos = useCallback(() => {
    if (settingsContainerRef.current) {
      const zoom = getAppZoomFactor();
      const { height: vh } = getZoomedViewportSize(zoom);
      const rect = getZoomedBoundingClientRect(settingsContainerRef.current, zoom);
      if (sidebarCollapsed) {
        setPopoverPos({
          left: Math.round(rect.right + 8),
          bottom: Math.round(vh - rect.bottom),
          width: 240,
        });
      } else {
        setPopoverPos({
          left: Math.round(rect.left),
          bottom: Math.round(vh - rect.top + 6),
          width: Math.round(rect.width),
        });
      }
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (settingsOpen) {
      updatePopoverPos();
      let rafId: number | null = null;
      const throttledUpdate = () => {
        if (rafId !== null) return;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          updatePopoverPos();
        });
      };
      window.addEventListener('resize', throttledUpdate, { passive: true });
      window.addEventListener('scroll', throttledUpdate, true);
      return () => {
        if (rafId !== null) cancelAnimationFrame(rafId);
        window.removeEventListener('resize', throttledUpdate);
        window.removeEventListener('scroll', throttledUpdate, true);
      };
    }
    return undefined;
  }, [settingsOpen, updatePopoverPos]);

  // 窗口 resize 统一 250ms 防抖调度，阻断图表高频重绘
  useEffect(() => {
    let timer: number | null = null;
    const onResize = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        window.dispatchEvent(new CustomEvent('dashboard:resize-charts'));
      }, 250);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  useEffect(() => {
    if (!settingsOpen) return undefined;
    const handlePointerDown = (event: PointerEvent | MouseEvent) => {
      const target = event.target as Node;
      if (
        settingsContainerRef.current &&
        !settingsContainerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setSettingsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [settingsOpen]);

  const currentPath = location.pathname;
  const normalizedCurrentPath =
    currentPath === '/' ? '/' : currentPath.replace(/\/+$/, '');
  const isDeliveryTrackingPage =
    normalizedCurrentPath === INVENTORY_ROUTES.deliveryTracking;
  const isReplenishmentWorkflowPage =
    normalizedCurrentPath === INVENTORY_ROUTES.replenishmentWorkflow;
  // 顶栏上下文类型判定：系统管理（含历史计算配置入口）为全局配置页，货期跟踪与补货下单流程为全站口径工作台，其余业务与计划页面展示国家切换与全局筛选
  const isGlobalConfigPage =
    normalizedCurrentPath === INVENTORY_ROUTES.calculationConfig ||
    normalizedCurrentPath === INVENTORY_ROUTES.admin;
  const isDashboardPage =
    !isGlobalConfigPage &&
    !isDeliveryTrackingPage &&
    !isReplenishmentWorkflowPage;

  const navigateTo = useCallback(
    (targetPath: string) => {
      if (
        targetPath === INVENTORY_ROUTES.admin &&
        !access.loading &&
        !access.canAccessAdmin
      ) {
        toast.info(describeAdminAccessDenial(access));
        return;
      }
      preloadRoute(targetPath);
      let destination = targetPath;
      if (
        (targetPath === INVENTORY_ROUTES.operations || targetPath === '/operations') &&
        selectedSku
      ) {
        const skuCode = String(selectedSku.cells.skuCode || selectedSku.id || '').trim();
        if (skuCode) {
          destination = `${targetPath === '/' ? '/' : targetPath}?sku=${encodeURIComponent(skuCode)}`;
        }
      }
      startTransition(() => {
        navigate(destination);
      });
      if (typeof window !== 'undefined' && window.innerWidth <= 768) {
        setSidebarCollapsed(true);
      }
    },
    [navigate, selectedSku, access],
  );

  const progressInfo = useMemo(() => {
    const now = new Date();
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const currentDay = now.getDate();
    return `${Math.round((currentDay / daysInMonth) * 100)}%`;
  }, []);

  const isCurrentRoute = (path: string) => {
    const norm = currentPath === '/' ? '/' : currentPath.replace(/\/+$/, '');
    if (path === INVENTORY_ROUTES.operations) {
      return norm === '/' || norm === '/operations';
    }
    if (path === INVENTORY_ROUTES.home) {
      return norm === '/home' || norm === '/overview';
    }
    if (path === INVENTORY_ROUTES.spuAnalysis) {
      return norm === '/analysis/spu' || norm === '/planning/spu';
    }
    return norm === path;
  };

  // 侧边导航滑块：测量当前激活项的位置与尺寸，用 CSS 变量驱动与顶部国家 Tab 同款的滑动选中态
  const menuRef = useRef<HTMLElement | null>(null);
  const [menuSlider, setMenuSlider] = useState({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    ready: false,
  });
  const [menuSliderStatic, setMenuSliderStatic] = useState(true);

  const measureMenuSlider = useCallback(() => {
    const menu = menuRef.current;
    const activeItem = menu?.querySelector<HTMLButtonElement>('.lt-menu-item.active');
    if (!menu || !activeItem) {
      setMenuSlider((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return;
    }
    const next = {
      x: activeItem.offsetLeft,
      y: activeItem.offsetTop,
      width: activeItem.offsetWidth,
      height: activeItem.offsetHeight,
      ready: true,
    };
    setMenuSlider((prev) =>
      prev.ready === next.ready &&
      prev.x === next.x &&
      prev.y === next.y &&
      prev.width === next.width &&
      prev.height === next.height
        ? prev
        : next,
    );
  }, []);

  // 路由、权限、主题或折叠状态变化后，提交首帧前同步重新测量，避免滑块闪现旧位置
  useLayoutEffect(() => {
    measureMenuSlider();
  }, [
    measureMenuSlider,
    location.pathname,
    sidebarCollapsed,
    access.loading,
    access.canAccessAdmin,
    themeStyle,
    locale,
  ]);

  // 字体加载、容器尺寸变化与新增菜单项都会改变激活项偏移，用 ResizeObserver 同步跟随
  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return undefined;
    let cancelled = false;
    let frameId: number | null = null;
    const scheduleMeasure = () => {
      if (cancelled || frameId !== null) return;
      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        if (!cancelled) measureMenuSlider();
      });
    };
    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(menu);
    menu.querySelectorAll('.lt-menu-group').forEach((group) => {
      observer.observe(group);
    });
    const activeItem = menu.querySelector<HTMLButtonElement>('.lt-menu-item.active');
    if (activeItem) {
      observer.observe(activeItem);
    }
    window.addEventListener('resize', scheduleMeasure, { passive: true });
    document.fonts?.ready.then(scheduleMeasure).catch(() => undefined);
    return () => {
      cancelled = true;
      if (frameId !== null) window.cancelAnimationFrame(frameId);
      observer.disconnect();
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [
    measureMenuSlider,
    location.pathname,
    sidebarCollapsed,
    access.loading,
    access.canAccessAdmin,
  ]);

  // 侧边栏展开/收起期间暂停滑块位移动画，让它逐帧贴合宽度过渡，避免追赶产生拖影
  useLayoutEffect(() => {
    setMenuSliderStatic(true);
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => {
      setMenuSliderStatic(false);
      measureMenuSlider();
    }, reduceMotion ? 0 : 240);
    return () => window.clearTimeout(timer);
  }, [sidebarCollapsed, measureMenuSlider]);

  return (
    <div className={`hud-app theme-${themeStyle}`}>
      <div className="crosshair crosshair-tl" />
      <div className="crosshair crosshair-tr" />
      <div className="crosshair crosshair-bl" />
      <div className="crosshair crosshair-br" />

      {!sidebarCollapsed && (
        <div
          className="lt-mobile-sidebar-overlay"
          onClick={() => setSidebarCollapsed(true)}
          aria-hidden="true"
        />
      )}

      {/* 侧边栏 */}
      <aside
        className={`lt-sidebar ${sidebarCollapsed ? 'collapsed' : ''}`}
        onTransitionEnd={(e) => {
          if (e.target === e.currentTarget && e.propertyName === 'width') {
            window.dispatchEvent(new CustomEvent('dashboard:resize-charts'));
          }
        }}
      >
        <div className="lt-sidebar-header">
          <div className="lt-logo-container">
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <div className="lt-logo-text">{t('每日库销看板', 'Inventory HUD')}</div>
            </div>
            <div className="lt-logo-subtitle">{t('智能决策系统', 'Decision System')}</div>
          </div>
          <button
            className="lt-sidebar-toggle"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label={sidebarCollapsed ? t('展开侧边栏', 'Expand sidebar') : t('折叠侧边栏', 'Collapse sidebar')}
            title={sidebarCollapsed ? t('展开侧边栏', 'Expand sidebar') : t('折叠侧边栏', 'Collapse sidebar')}
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen size={16} />
            ) : (
              <PanelLeftClose size={16} />
            )}
          </button>
        </div>

        <nav className="lt-menu" aria-label={t('库销看板导航', 'Inventory Navigation')} ref={menuRef}>
          <span
            className={`lt-menu-slider${menuSlider.ready ? ' is-ready' : ''}${
              menuSliderStatic ? ' is-static' : ''
            }`}
            aria-hidden="true"
            style={
              {
                '--lt-menu-slider-x': `${menuSlider.x}px`,
                '--lt-menu-slider-y': `${menuSlider.y}px`,
                '--lt-menu-slider-width': `${menuSlider.width}px`,
                '--lt-menu-slider-height': `${menuSlider.height}px`,
              } as React.CSSProperties
            }
          />
          {navGroups.map((group) => {
            const visibleItems = group.items.filter(([_, __, path]) => {
              if (path === INVENTORY_ROUTES.admin) {
                return access.loading || access.canAccessAdmin;
              }
              return true;
            });
            if (visibleItems.length === 0) return null;
            return (
              <div
                className="lt-menu-group"
                key={group.id}
                role="group"
                aria-label={group.ariaLabel}
              >
                {visibleItems.map(([Icon, label, path]) => {
                  const isItemActive = isCurrentRoute(path);
                  return (
                    <button
                      className={`lt-menu-item ${isItemActive ? 'active' : ''}`}
                      key={path}
                      aria-current={isItemActive ? 'page' : undefined}
                      onPointerEnter={() => {
                        if (path !== INVENTORY_ROUTES.admin || access.canAccessAdmin) {
                          preloadRoute(path);
                        }
                      }}
                      onMouseEnter={() => {
                        if (path !== INVENTORY_ROUTES.admin || access.canAccessAdmin) {
                          preloadRoute(path);
                        }
                      }}
                      onFocus={() => {
                        if (path !== INVENTORY_ROUTES.admin || access.canAccessAdmin) {
                          preloadRoute(path);
                        }
                      }}
                      onClick={() => navigateTo(path)}
                      title={sidebarCollapsed ? label : undefined}
                    >
                      <Icon size={16} style={{ flexShrink: 0 }} />
                      <span className="menu-label">{label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* 底部用户信息与设置入口 */}
        <div className="lt-sidebar-settings-footer" ref={settingsContainerRef}>
          <div className="lt-sidebar-user-row">
            <div
              className="lt-sidebar-user-identity"
              title={
                sidebarCollapsed
                  ? `${access.userName || access.userId || t('未登录', 'Signed out')} · ${roleLabel}`
                  : undefined
              }
            >
              <ApprovalUserAvatar
                userId={access.userId}
                userName={access.userName}
                size={sidebarCollapsed ? 28 : 30}
                className="lt-sidebar-user-avatar"
              />
              {!sidebarCollapsed && (
                <span className="lt-sidebar-user-meta">
                  <span className="lt-sidebar-user-name">
                    {access.userName || access.userId || t('未登录', 'Signed out')}
                  </span>
                  <span className={`lt-sidebar-user-role is-${roleKind}`}>
                    {roleLabel}
                  </span>
                </span>
              )}
            </div>
            <button
              type="button"
              className={`lt-sidebar-settings-icon ${settingsOpen ? 'active' : ''}`}
              onClick={() => setSettingsOpen((open) => !open)}
              title={t('系统设置', 'Settings')}
              aria-expanded={settingsOpen}
              aria-label={t('系统设置', 'Settings')}
            >
              <Settings2 size={16} />
            </button>
          </div>

          {settingsOpen &&
            popoverPos &&
            createPortal(
              <div
                className={`lt-settings-popover ${sidebarCollapsed ? 'in-collapsed' : ''}`}
                ref={popoverRef}
                style={{
                  position: 'fixed',
                  left: popoverPos.left,
                  bottom: popoverPos.bottom,
                  width: popoverPos.width,
                  zIndex: 9999,
                }}
              >
                <div className="lt-settings-popover-header">
                  <span className="lt-settings-popover-title">{t('视觉风格与偏好', 'Appearance & Preferences')}</span>
                </div>
                <div className="lt-settings-popover-body">
                  <div className="lt-settings-section">
                    <div className="lt-theme-style-cards">
                      {[
                        ['modern', t('晴空微光', 'Skyline'), t('全站默认', 'Default')],
                        ['arc', t('晨雾青岚', 'Arc Mist'), t('柔和圆角', 'Soft Radius')],
                        ['classic', t('素笺锐影', 'Classic Paper'), t('HUD 工业', 'HUD Grid')],
                      ].map(([st, name, desc]) => (
                        <button
                          key={st}
                          type="button"
                          className={`lt-theme-style-card ${themeStyle === st ? 'active' : ''}`}
                          onClick={() => {
                            setThemeStyle(st as 'modern' | 'arc' | 'classic');
                          }}
                        >
                          <div className="lt-card-radio">
                            <div className="lt-card-radio-inner" />
                          </div>
                          <div className="lt-card-content">
                            <span className="lt-card-name">{name}</span>
                            <span className="lt-card-desc">{desc}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="lt-settings-section">
                    <div className="lt-settings-lang-switcher-wrapper">
                      <LanguageSwitcher />
                    </div>
                  </div>
                  <div className="lt-settings-section">
                    <button
                      type="button"
                      className={`lt-notification-toggle-btn lt-glass-toggle-btn ${glassMode ? 'is-enabled' : ''}`}
                      onClick={toggleGlassMode}
                      aria-pressed={glassMode}
                      title={
                        glassMode
                          ? t('毛玻璃浅微光已开启，点击恢复默认实色', 'Glassmorphism enabled, click to switch back to solid')
                          : t('点击开启毛玻璃浅微光样式（实验性）', 'Enable subtle glassmorphism style (experimental)')
                      }
                    >
                      <div className="lt-notification-info">
                        <Sparkles size={14} className={glassMode ? 'glass-active-icon' : ''} />
                        <span className="lt-notification-label">{t('毛玻璃微光', 'Glassmorphism')}</span>
                      </div>
                      <span className="lt-notification-badge">
                        {glassMode ? t('已开启', 'On') : t('已关闭', 'Off')}
                      </span>
                    </button>
                  </div>
                  <div className="lt-settings-section">
                    <button
                      type="button"
                      className={`lt-notification-toggle-btn ${
                        notificationPermission === 'granted'
                          ? notificationMuted
                            ? 'muted'
                            : 'granted'
                          : notificationPermission === 'denied'
                            ? 'denied'
                            : 'default'
                      }`}
                      onClick={toggleNotificationPermission}
                      title={
                        notificationPermission === 'granted'
                          ? notificationMuted
                            ? t('桌面通知已暂停，点击恢复', 'Desktop alerts muted, click to unmute')
                            : t('桌面通知已开启，点击可静音', 'Desktop alerts enabled, click to mute')
                          : t('点击开启桌面通知', 'Enable desktop notifications')
                      }
                    >
                      <div className="lt-notification-info">
                        {notificationPermission === 'granted' ? (
                          notificationMuted ? (
                            <BellOff size={14} className="bell-off-icon" />
                          ) : (
                            <BellRing size={14} className="bell-active-icon" />
                          )
                        ) : notificationPermission === 'denied' ? (
                          <BellOff size={14} className="bell-off-icon" />
                        ) : (
                          <Bell size={14} />
                        )}
                        <span className="lt-notification-label">{t('桌面更新通知', 'Desktop Alerts')}</span>
                      </div>
                      <span className="lt-notification-badge">
                        {notificationPermission === 'granted'
                          ? notificationMuted
                            ? t('已静音', 'Muted')
                            : t('已开启', 'On')
                          : notificationPermission === 'denied'
                            ? t('已阻止', 'Blocked')
                            : t('未开启', 'Off')}
                      </span>
                    </button>
                  </div>
                </div>
              </div>,
              document.body,
            )}
        </div>
      </aside>

      {/* 主工作区 */}
      <main className="lt-main-container">
        {/* 顶部遥测与范围工具栏 */}
        <header className="lt-top-telemetry">
          <div className="lt-top-telemetry-left">
            <button
              className="lt-mobile-menu-toggle"
              onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              aria-label={t('打开导航菜单', 'Open navigation menu')}
            >
              <Menu size={16} />
            </button>

            {/* 业务看板与计划维护模式：展示国家切换 Tab、全局筛选 Popover 与月度销售进度条 */}
            {isDashboardPage && (
              <>
                <div
                  className="top-country-tabs"
                  style={
                    {
                      '--tab-count': COUNTRY_SCOPES.length,
                      '--tab-active-index':
                        activeCountryIndex >= 0 ? activeCountryIndex : 0,
                    } as React.CSSProperties
                  }
                  role="tablist"
                  aria-label={t('汇总及各国数据范围', 'Summary & site scopes')}
                >
                  <span
                    className="top-country-tab-slider"
                    aria-hidden="true"
                  />
                  {COUNTRY_SCOPES.map(([scope, label]) => (
                    <button
                      key={scope}
                      type="button"
                      role="tab"
                      aria-selected={countryScope === scope}
                      className={countryScope === scope ? 'active' : ''}
                      onClick={() => setCountryScope(scope)}
                    >
                      {scope === 'summary' ? t('汇总', 'All Sites') : tc(label, true)}
                    </button>
                  ))}
                </div>
                <CountryScopeSelectPopover
                  value={countryScope}
                  onChange={setCountryScope}
                />
                <span className="telemetry-v-divider" aria-hidden="true" />
                <GlobalFilterPopover
                  filter={globalFilter}
                  onChange={handleGlobalFilterChange}
                  totalSkuCount={allSheet?.items?.length || 0}
                  filteredSkuCount={filteredItems.length}
                />
                {isScopeTransitioning && (
                  <span
                    className="telemetry-transition-pill inline-flex items-center gap-1.5 px-2 py-0.5 rounded-sm text-[11px] font-medium bg-primary/10 text-primary border border-primary/25 animate-pulse whitespace-nowrap shrink-0"
                    role="status"
                    aria-live="polite"
                  >
                    <RefreshCw size={11} className="animate-spin shrink-0" />
                    <span>{t('正在切换筛选视图…', 'Updating view…')}</span>
                  </span>
                )}
                <span className="telemetry-v-divider" aria-hidden="true" />
                <div className="telemetry-item telemetry-progress">
                  <span className="font-mono telemetry-progress-label">
                    {tf('月度进度：{progress}', 'MTD Progress: {progress}', { progress: progressInfo })}
                  </span>
                  <span
                    className="telemetry-progress-track"
                    aria-label={tf('本月进度 {progress}', 'Month progress {progress}', { progress: progressInfo })}
                  >
                    <i style={{ width: progressInfo }} />
                  </span>
                </div>
              </>
            )}

            {/* 全局计算配置与系统管理模式：纯净面包屑导航，彻底杜绝国家高亮误导与不相关筛选 */}
            {isGlobalConfigPage && (
              <div className="telemetry-page-breadcrumb">
                <span className="telemetry-breadcrumb-parent">{t('数据与设置', 'Data & Settings')}</span>
                <ChevronRight size={12} className="telemetry-breadcrumb-sep" />
                <span className="telemetry-breadcrumb-title">
                  {t('系统管理', 'System Admin')}
                </span>
                <span className="telemetry-breadcrumb-badge">
                  {t('配置与运维', 'Config & Ops')}
                </span>
              </div>
            )}

            {/* 货期跟踪全站口径模式：隐藏顶栏国家切换避免误导 */}
            {isDeliveryTrackingPage && (
              <div className="telemetry-page-breadcrumb">
                <span className="telemetry-breadcrumb-parent">{t('计划', 'Planning')}</span>
                <ChevronRight size={12} className="telemetry-breadcrumb-sep" />
                <span className="telemetry-breadcrumb-title">
                  {t('货期跟踪', 'Delivery Tracking')}
                </span>
              </div>
            )}

            {/* 补货下单流程全站四站模式：隐藏顶栏国家切换与全局筛选避免误导 */}
            {isReplenishmentWorkflowPage && (
              <div className="telemetry-page-breadcrumb">
                <span className="telemetry-breadcrumb-parent">{t('计划', 'Planning')}</span>
                <ChevronRight size={12} className="telemetry-breadcrumb-sep" />
                <span className="telemetry-breadcrumb-title">
                  {t('补货下单流程', 'Replenishment Workflow')}
                </span>
                <span className="telemetry-breadcrumb-badge">
                  {t('四站协同 · 6 阶段工作台', '4-Site Sync · 6-Stage Workbench')}
                </span>
              </div>
            )}
          </div>

          <div className="lt-top-telemetry-right">
            <SnapshotFreshness
              className="telemetry-snapshot"
              freshness={dataFreshness}
              fallbackSnapshotDate={summary?.snapshotDate}
              checkingUpdate={checkingUpdate}
              onCheckUpdate={checkForSnapshotUpdate}
            />

            {/* 仅在数据看板与决策页面展示报表导出按钮 */}
            {isDashboardPage && (
              <button
                type="button"
                className="top-export-btn font-mono"
                onClick={() => {
                  setExportDialogMounted(true);
                  setExportDialogOpen(true);
                }}
                aria-label={t('导出数据报表', 'Export Excel Report')}
                title={t(
                  '导出数据报表 (原始数据、海外在途明细、采购生产明细等，含高清缩略图)',
                  'Export data reports (Raw data, in-transit, purchase details with thumbnails)',
                )}
              >
                <Download size={13} />
                <span>{t('导出报表', 'Export')}</span>
              </button>
            )}

            <ThemeSwitcher />
            <LanguageSwitcher />
          </div>
        </header>

        <InventoryExportDialogHost
          mounted={exportDialogMounted}
          open={exportDialogOpen}
          onClose={() => setExportDialogOpen(false)}
          onReopen={() => {
            setExportDialogMounted(true);
            setExportDialogOpen(true);
          }}
        />
          

        {/* 页面代码发布版本更新提示横幅 */}
        {hasBuildUpdate && !buildUpdateDismissed && (
          <section
            className="snapshot-update-notice available"
            aria-live="polite"
          >
            <div>
              <strong>{t('发现页面新版本', 'New App Version Available')}</strong>
              <span>{t('请先保存修改，再刷新页面使用新版本。', 'Please save edits and reload to use the latest version.')}</span>
            </div>
            <div className="snapshot-notice-actions">
              <button
                type="button"
                className="hud-btn hud-btn-ghost snapshot-notify-action"
                onClick={dismissBuildUpdate}
                title={t('跳过此版本，后续版本仍会提醒', 'Skip this build update')}
              >
                {t('稍后', 'Later')}
              </button>
              <button
                type="button"
                className="hud-btn snapshot-update-action"
                onClick={reloadPage}
              >
                <RefreshCw size={14} />
                {t('立即刷新', 'Reload Now')}
              </button>
            </div>
          </section>
        )}

        {/* 快照更新通知横幅 */}
        {snapshotUpdateNotice && (
          <section
            className={`snapshot-update-notice ${snapshotUpdateNotice.state}`}
            aria-live="polite"
          >
            <div>
              <strong>
                {snapshotUpdateNotice.state === 'available'
                  ? t('发现新数据', 'New Snapshot Ready')
                  : snapshotUpdateNotice.state === 'refreshing'
                    ? t('正在更新数据', 'Updating Snapshot')
                    : snapshotUpdateNotice.state === 'ready'
                      ? t('数据已更新', 'Snapshot Updated')
                      : snapshotUpdateNotice.state === 'failed'
                        ? t('更新失败', 'Update Failed')
                        : t('数据同步中', 'Syncing Snapshot')}
              </strong>
              <span>
                {snapshotUpdateNotice.state === 'syncing'
                  ? snapshotUpdateNotice.readyAt
                    ? tf('后台同步中，预计 {time} 完成。', 'Background sync running, ETA {time}.', {
                        time: new Date(snapshotUpdateNotice.readyAt).toLocaleTimeString(
                          locale === 'en' ? 'en-US' : 'zh-CN',
                          { hour: '2-digit', minute: '2-digit' },
                        ),
                      })
                    : t('后台同步中。', 'Background sync running.')
                  : snapshotUpdateNotice.state === 'available'
                    ? tf('{date} 数据已准备好。', 'Snapshot {date} is ready.', {
                        date: snapshotUpdateNotice.manifest.snapshotDate,
                      })
                    : snapshotUpdateNotice.state === 'refreshing'
                      ? <SnapshotRefreshProgressText snapshotDate={snapshotUpdateNotice.manifest.snapshotDate} />
                      : snapshotUpdateNotice.state === 'ready'
                        ? tf('已更新至 {date} 数据。', 'Updated to snapshot {date}.', {
                            date: snapshotUpdateNotice.manifest.snapshotDate,
                          })
                        : snapshotUpdateNotice.message}
              </span>
              {snapshotUpdateNotice.state === 'refreshing' && (
                <SnapshotRefreshProgressBar />
              )}
            </div>
            {(snapshotUpdateNotice.state === 'available' ||
              snapshotUpdateNotice.state === 'failed') && (
              <div className="snapshot-notice-actions">
                {notificationPermission === 'default' && (
                  <button
                    className="hud-btn hud-btn-ghost snapshot-notify-action"
                    onClick={requestNotificationPermission}
                    title={t(
                      '开启桌面通知，有更新时自动在电脑弹出提醒',
                      'Enable desktop notifications for automatic update alerts',
                    )}
                  >
                    <Bell size={14} />
                    {t('开启桌面通知', 'Enable Desktop Alerts')}
                  </button>
                )}
                <button
                  className="hud-btn snapshot-update-action"
                  disabled={loading}
                  onClick={refreshToLatestSnapshot}
                >
                  <RefreshCw size={14} />
                  {loading
                    ? t('正在刷新…', 'Refreshing…')
                    : snapshotUpdateNotice.state === 'failed'
                      ? t('重试加载', 'Retry')
                      : t('刷新到新版', 'Load Latest')}
                </button>
              </div>
            )}
          </section>
        )}

        {/* 配置同步状态横幅 */}
        {configRefreshState !== 'idle' && (
          <section
            className={`config-refresh-notice ${configRefreshState}`}
            aria-live="polite"
          >
            {configRefreshState === 'refreshing'
              ? t('正在保存配置…', 'Saving configuration…')
              : configRefreshState === 'ready'
                ? t('配置已保存并生效。', 'Configuration saved and active.')
                : configRefreshState === 'pending'
                  ? t('配置已保存，将在下次快照生成后生效。', 'Saved; active on next snapshot.')
                  : t('保存失败，请重试。', 'Save failed, please retry.')}
          </section>
        )}

        {/* 页面内容挂载区 */}
        <div className="lt-page-stage relative">
          {isScopeTransitioning && (
            <div
              className="pointer-events-none absolute inset-x-0 top-0 z-50 h-0.5 bg-primary/80 animate-pulse"
              aria-hidden="true"
            />
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
