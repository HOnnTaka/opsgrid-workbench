import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  RotateCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  InventoryConfigChange,
  InventoryConfigChangeSummary,
} from '@shared/api.interface';
import { INVENTORY_ROLE_LABELS } from '@shared/inventory-access';
import { INVENTORY_ROUTES } from '@client/src/routes/inventory-routes';
import {
  CONFIG_CHANGE_DOMAIN_LABELS,
  CONFIG_CHANGE_STATUS_LABELS,
  describeConfigChangeNode,
  fetchInventoryConfigChangeDetail,
  fetchInventoryConfigChanges,
  formatAuditTimestamp,
} from '@client/src/pages/DailyInventory/config-change-service';
import type { ConfigChangePanelProps } from './types';
import './config-change-panel.css';
import { ApprovalUserAvatar, ApprovalUserName } from '@/pages/DailyInventory/ApprovalUserAvatar';
import { MaintenanceProgress } from '@/pages/DailyInventory/MaintenanceProgress';
import { tStatic, useLocale } from '@/i18n';

/** 服务端异常可能把结构体写进 error 字段，直接渲染对象会让整个面板崩成错误边界。 */
function reasonText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') {
    const message = (value as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return value ? tStatic('失败原因未知，请查看服务端日志。', 'Unknown failure reason; see server logs.') : '';
}

function formatMoment(value: string | null): string {
  if (!value) return '—';
  const formatted = formatAuditTimestamp(value);
  return formatted === '-' ? value : formatted.slice(0, 16);
}

/**
 * 三个配置维护页共用的权限提示与配置变更记录面板。
 * 阅读者只看不写；运营提交后在此跟踪审批进度；管理员可直接生效并复核全部变更。
 */
export const ConfigChangePanel = ({
  domain,
  access,
  refreshToken = 0,
  actions,
  onRefreshData,
  hideBar = false,
  drawerOpen: controlledDrawerOpen,
  onDrawerOpenChange,
  onPendingCountChange,
}: ConfigChangePanelProps) => {
  const { t, tf, td, tr } = useLocale();
  const [uncontrolledDrawerOpen, setUncontrolledDrawerOpen] = useState(false);
  const isDrawerControlled = controlledDrawerOpen !== undefined;
  const drawerOpen = isDrawerControlled
    ? Boolean(controlledDrawerOpen)
    : uncontrolledDrawerOpen;
  const setDrawerOpen = useCallback(
    (next: boolean) => {
      if (!isDrawerControlled) setUncontrolledDrawerOpen(next);
      onDrawerOpenChange?.(next);
    },
    [isDrawerControlled, onDrawerOpenChange],
  );
  const [isClosing, setIsClosing] = useState(false);
  const [changes, setChanges] = useState<InventoryConfigChangeSummary[]>([]);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<InventoryConfigChange | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const navigate = useNavigate();
  const appliedIdsRef = useRef<Set<string> | null>(null);
  const listRequestRef = useRef(0);
  const detailRequestRef = useRef(0);

  const handleJumpToApproval = useCallback(
    (approvalRequestId?: string | null) => {
      if (!access.canAccessAdmin) {
        toast.info(
          t(
            '当前账号未登录或权限校验失败，无法访问系统管理页。',
            'Not signed in or authorization failed; cannot open System Admin.',
          ),
        );
        return;
      }
      const searchParams = new URLSearchParams({ tab: 'approval' });
      if (approvalRequestId) {
        searchParams.set('requestId', approvalRequestId);
      }
      navigate(`${INVENTORY_ROUTES.admin}?${searchParams.toString()}`);
    },
    [navigate, access.canAccessAdmin],
  );

  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);

  const handleCloseDrawer = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setIsClosing(true);
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      closingRef.current = false;
      setDrawerOpen(false);
      setIsClosing(false);
    }, 200);
  }, [setDrawerOpen]);

  useEffect(() => {
    if (!drawerOpen) {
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
        handleCloseDrawer();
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
  }, [drawerOpen, handleCloseDrawer]);

  const loadChanges = useCallback(async () => {
    const version = ++listRequestRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchInventoryConfigChanges(domain, 100);
      if (version !== listRequestRef.current) return;
      setChanges(next);

      const currentApplied = next.filter((item) => item.status === 'applied');
      if (appliedIdsRef.current === null) {
        appliedIdsRef.current = new Set(currentApplied.map((item) => item.id));
      } else {
        const newlyApplied = currentApplied.filter((item) => !appliedIdsRef.current!.has(item.id));
        if (newlyApplied.length > 0) {
          let refreshed: void | boolean;
          try {
            refreshed = await onRefreshData?.();
          } catch {
            if (version === listRequestRef.current) toast.error(t('配置数据刷新失败，请重试；审批记录已更新。', 'Config refresh failed; approval log updated.'));
            return;
          }
          if (version !== listRequestRef.current) return;
          if (refreshed === false) return;
          for (const item of newlyApplied) {
            appliedIdsRef.current.add(item.id);
          }
          if (refreshed === true) toast.info(t('检测到配置变更已审批生效，页面数据已自动同步更新。', 'Approved config changes applied; data synced automatically.'));
        }
      }
    } catch {
      if (version === listRequestRef.current) setLoadError(t('变更记录加载失败，请重试；当前保留上次成功读取的记录。', 'Failed to load change history; showing previous results.'));
    } finally {
      if (version === listRequestRef.current) setLoading(false);
    }
  }, [domain, onRefreshData, t]);

  useEffect(() => {
    appliedIdsRef.current = null;
    listRequestRef.current += 1;
    detailRequestRef.current += 1;
    setChanges([]);
    setDetailId(null);
    setDetail(null);
    setDetailError(null);
    setLoadError(null);
    return () => {
      listRequestRef.current += 1;
      detailRequestRef.current += 1;
    };
  }, [domain]);

  useEffect(() => {
    if (access.loading) return;
    void loadChanges();
  }, [access.loading, loadChanges, refreshToken]);

  // 当存在待处理申请（pending）时，启动 4 秒自动轻量轮询，审批生效后无感知自动刷新页面数据
  useEffect(() => {
    if (access.loading) return;
    const hasPending = changes.some((item) => item.status === 'pending');
    if (!hasPending) return;

    const timer = setInterval(() => {
      void loadChanges();
    }, 4000);

    return () => clearInterval(timer);
  }, [access.loading, changes, loadChanges]);

  const openDetail = useCallback(
    async (id: string) => {
      const version = ++detailRequestRef.current;
      setDetailError(null);
      if (detailId === id) {
        setDetailId(null);
        setDetail(null);
        return;
      }
      setDetailId(id);
      setDetail(null);
      try {
        const next = await fetchInventoryConfigChangeDetail(id);
        if (version !== detailRequestRef.current) return;
        if (next?.id !== id || !Array.isArray(next.updates)) throw new Error(t('变更明细响应格式无效', 'Invalid change detail payload'));
        setDetail(next);
      } catch {
        if (version === detailRequestRef.current) setDetailError(t('变更明细加载失败，请收起后重新展开重试。', 'Failed to load details; collapse and expand to retry.'));
      }
    },
    [detailId, t],
  );

  const pendingCount = changes.filter((item) => item.status === 'pending').length;

  useEffect(() => {
    onPendingCountChange?.(pendingCount);
  }, [onPendingCountChange, pendingCount]);

  // 由页面工具栏的「更多操作 → 变更记录」打开抽屉：打开瞬间拉取一次最新记录
  const wasControlledOpenRef = useRef(false);
  useEffect(() => {
    const justOpened = drawerOpen && !wasControlledOpenRef.current;
    wasControlledOpenRef.current = drawerOpen;
    if (!justOpened || !isDrawerControlled || access.loading) return;
    void loadChanges();
  }, [drawerOpen, isDrawerControlled, access.loading, loadChanges]);

  const roleLabel = tr(access.role ? INVENTORY_ROLE_LABELS[access.role] : '只读');
  const roleKind = access.canApplyDirectly
    ? 'admin'
    : access.canSubmitApproval
      ? 'operator'
      : 'reader';
  const hint = access.canApplyDirectly
    ? t('可编辑并批量保存；已保存，待下一次快照更新后用于计算。', 'Editable with direct batch save; active on next snapshot.')
    : access.canSubmitApproval
      ? t('可编辑配置，但保存会转为变更申请；管理员审批通过后自动生效。', 'Editable; saves create approval requests and apply upon admin sign-off.')
      : tf('当前角色对{domain}仅有阅读权限，无法编辑或保存。', 'Read-only access for {domain}.', {
          domain: td(CONFIG_CHANGE_DOMAIN_LABELS[domain]),
        });

  return (
    <>
    <MaintenanceProgress domain={domain} canManage={access.canApplyDirectly} onSaved={onRefreshData} />
    {!hideBar && (
    <section className={`config-change-panel is-${roleKind}`} aria-label={t('配置权限与变更记录', 'Permissions & Change History')}>
      <div className="ccp-bar">
        <span className="ccp-role">{roleLabel}</span>
        <span className="ccp-hint">{hint}</span>
        {actions && <div className="ccp-actions">{actions}</div>}
        {onRefreshData && (
          <button
            type="button"
            className="ccp-bar-jump-btn"
            onClick={async () => {
              try {
                const refreshed = await onRefreshData();
                if (refreshed === true) toast.success(t('已刷新最新配置数据', 'Configuration refreshed'));
              } catch (error) {
                toast.error(error instanceof Error ? td(error.message) : t('配置数据刷新失败', 'Failed to refresh configuration'));
              }
              void loadChanges();
            }}
            title={t('重新拉取最新生效的配置数据', 'Reload active configuration')}
          >
            <RotateCw size={13} />
            <span>{t('刷新数据', 'Refresh')}</span>
          </button>
        )}
        {pendingCount > 0 && access.canAccessAdmin && (
          <button
            type="button"
            className="ccp-bar-jump-btn"
            onClick={() => handleJumpToApproval()}
            title={t('跳转至系统管理审批中心', 'Open Approval Center in System Admin')}
          >
            <ShieldCheck size={13} />
            <span>{t('跳转审批', 'Approvals')}</span>
          </button>
        )}
        <button
          type="button"
          className="ccp-toggle"
          onClick={() => {
            setDrawerOpen(true);
            void loadChanges();
          }}
          aria-expanded={drawerOpen}
          title={t('在侧边抽屉中查看变更历史', 'View change history in side drawer')}
        >
          <Clock size={14} />
          <span>{t('变更记录', 'Change Log')}</span>
          {pendingCount > 0 && <span className="ccp-pending">{tf('待审批 {n}', '{n} Pending', { n: pendingCount })}</span>}
        </button>
      </div>
    </section>
    )}

      {/* 侧边抽屉 Drawer：独立浮层，不挤占页面首屏垂直空间 */}
      {drawerOpen && typeof document !== 'undefined' && createPortal(
        <div
          className={`aw-drawer-overlay aw-drawer-overlay--full ${isClosing ? 'is-closing' : ''}`}
          onClick={(event) => {
            event.stopPropagation();
            handleCloseDrawer();
          }}
          role="presentation"
        >
          <div
            className={`aw-drawer-panel ccp-drawer-panel ${isClosing ? 'is-closing' : ''}`}
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="ccp-drawer-title"
          >
            {/* 1. 抽屉顶部标题栏 */}
            <div className="aw-drawer-header ccp-drawer-header">
              <div className="ccp-drawer-header-left">
                <Clock className="w-4 h-4 text-primary" />
                <h2 id="ccp-drawer-title" className="ccp-drawer-title">
                  {t('配置变更记录', 'Configuration Change Log')}
                </h2>
                <span className="ccp-drawer-domain-badge">
                  {td(CONFIG_CHANGE_DOMAIN_LABELS[domain])}
                </span>
                <span className="ccp-drawer-count">{tf('共 {n} 条', '{n} items', { n: changes.length })}</span>
                {pendingCount > 0 && (
                  <span className="ccp-pending">{tf('待审批 {n}', '{n} Pending', { n: pendingCount })}</span>
                )}
                {loading && (
                  <RotateCw className="w-3.5 h-3.5 animate-spin text-muted-foreground ml-1" />
                )}
              </div>
              <div className="ccp-drawer-header-right">
                {pendingCount > 0 && access.canAccessAdmin && (
                  <button
                    type="button"
                    className="ccp-bar-jump-btn"
                    onClick={() => handleJumpToApproval()}
                    title={t('跳转至系统管理审批中心', 'Open Approval Center')}
                  >
                    <ShieldCheck size={13} />
                    <span>{t('跳转审批', 'Approvals')}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="ccp-drawer-icon-btn"
                  onClick={() => void loadChanges()}
                  title={t('刷新变更记录', 'Refresh change log')}
                  aria-label={t('刷新变更记录', 'Refresh change log')}
                >
                  <RotateCw size={14} className={loading ? 'animate-spin' : ''} />
                </button>
                <button
                  type="button"
                  className="ccp-drawer-close-btn"
                  onClick={(event) => {
                    event.stopPropagation();
                    handleCloseDrawer();
                  }}
                  aria-label={t('关闭抽屉', 'Close drawer')}
                  title={t('关闭 (Esc)', 'Close (Esc)')}
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* 2. 抽屉说明提示栏 */}
            <div className="ccp-drawer-subheader">
              <span className="ccp-role">{roleLabel}</span>
              <span className="ccp-hint">{hint}</span>
              <span className="ccp-hint">{t('展示最近 100 条申请，包含旧 SKU 迁移历史及失败记录。', 'Showing latest 100 entries, including legacy migrations and failures.')}</span>
            </div>

            {/* 3. 抽屉主体：变更记录列表 */}
            <div className="aw-drawer-body ccp-drawer-body">
              {loadError && <p role="alert" className="ccp-detail-error">{loadError}</p>}
              {loading && changes.length === 0 ? (
                <p className="ccp-empty">{t('正在加载变更记录…', 'Loading change log…')}</p>
              ) : loadError && changes.length === 0 ? (
                <p className="ccp-empty">{t('尚未成功读取服务端变更记录。', 'No change log data fetched yet.')}</p>
              ) : changes.length === 0 ? (
                <div className="ccp-empty-state">
                  <Clock className="w-8 h-8 text-muted-foreground/40 mb-2" />
                  <p className="ccp-empty">{t('暂无配置变更记录。', 'No configuration changes yet.')}</p>
                  <span className="ccp-empty-desc">
                    {t('提交后的待审批、已生效及失败记录均会在此展示。', 'Pending, applied, and failed requests will appear here.')}
                  </span>
                </div>
              ) : (
                <div className="ccp-list">
                  {changes.map((item) => (
                    <article className="ccp-row" key={item.id}>
                      <button
                        type="button"
                        className="ccp-row-main"
                        onClick={() => void openDetail(item.id)}
                      >
                        <div className="ccp-row-title-bar">
                          <strong>{td(item.title)}</strong>
                          {detailId === item.id ? (
                            <ChevronDown size={14} className="text-muted-foreground" />
                          ) : (
                            <ChevronRight size={14} className="text-muted-foreground" />
                          )}
                        </div>
                        <span className="ccp-row-meta">
                          <ApprovalUserAvatar
                            userId={item.requester}
                            userName={item.requesterName}
                            size={16}
                          />
                          <ApprovalUserName
                            userId={item.requester}
                            userName={item.requesterName}
                            fallback={item.requesterName || item.requester}
                            className="ccp-row-requester"
                          />
                          <span>
                            · {formatMoment(item.createdAt)}
                            {item.appliedAt ? ` · ${tf('生效 {time}', 'Applied {time}', { time: formatMoment(item.appliedAt) })}` : ''}
                          </span>
                        </span>
                      </button>
                      <div className="ccp-row-actions">
                        <span className={`ccp-status is-${item.status}`}>
                          {td(CONFIG_CHANGE_STATUS_LABELS[item.status])}
                        </span>
                        {(item.status === 'pending' || Boolean(item.approvalRequestId)) && access.canAccessAdmin && (
                          <button
                            type="button"
                            className="ccp-jump-btn"
                            onClick={(event) => {
                              event.stopPropagation();
                              handleJumpToApproval(item.approvalRequestId);
                            }}
                            title={t('跳转审批中心查看或处理该单', 'Open in Approval Center')}
                          >
                            <ExternalLink size={12} />
                            <span>{t('跳转审批', 'Approvals')}</span>
                          </button>
                        )}
                      </div>

                      {reasonText(item.error) && <p className="ccp-detail-error">{tf('应用失败原因：{msg}', 'Failure Reason: {msg}', { msg: td(reasonText(item.error)) })}</p>}
                      {detailId === item.id && (
                        <div className="ccp-detail">
                          {detailError ? (
                            <p role="alert" className="ccp-detail-error">{detailError}</p>
                          ) : detail ? (
                            <>
                              {detail.updates.map((node) => {
                                const view = describeConfigChangeNode(detail.domain, node);
                                return (
                                  <div className="ccp-detail-item" key={view.key}>
                                    <div className="ccp-detail-title">{td(view.title)}</div>
                                    {view.historical && (
                                      <p className="ccp-detail-remark">
                                        {t(
                                          '旧 SKU 迁移历史：仅供核对，当前请按国家、款号和颜色重新提交。',
                                          'Legacy SKU migration record: reference only; submit changes by country, style, and color.',
                                        )}
                                      </p>
                                    )}
                                    {view.lines.map((line) => (
                                      <div className="ccp-detail-line" key={line.label}>
                                        <span className="ccp-detail-label">{td(line.label)}</span>
                                        <span className="ccp-detail-before">{td(line.before)}</span>
                                        <span className="ccp-detail-arrow">→</span>
                                        <span className="ccp-detail-after">{td(line.after)}</span>
                                      </div>
                                    ))}
                                  </div>
                                );
                              })}
                              {detail.remark && (
                                <p className="ccp-detail-remark">{tf('申请说明：{text}', 'Remark: {text}', { text: td(detail.remark) })}</p>
                              )}
                              {reasonText(detail.error) && reasonText(detail.error) !== reasonText(item.error) && (
                                <p className="ccp-detail-error">{tf('应用失败原因：{msg}', 'Failure Reason: {msg}', { msg: td(reasonText(detail.error)) })}</p>
                              )}
                            </>
                          ) : (
                            <p className="ccp-empty">{t('正在加载变更明细…', 'Loading change details…')}</p>
                          )}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>

            {/* 4. 抽屉底部 */}
            <div className="ccp-drawer-footer">
              <span className="ccp-drawer-footer-hint">
                {t('待审批单据审批通过后页面将自动刷新', 'Page refreshes automatically once pending requests are approved')}
              </span>
              <button
                type="button"
                className="ccp-bar-jump-btn"
                onClick={handleCloseDrawer}
              >
                <span>{t('关闭', 'Close')}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default ConfigChangePanel;
