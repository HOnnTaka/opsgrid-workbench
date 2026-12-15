import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { UniversalLink } from '@/platform-kit/components/UniversalLink';
import { toast } from 'sonner';
import type { TargetCloudSyncDiffItem, TargetCloudSyncResult } from '@shared/api.interface';
import { buildTargetSpreadsheetUrl } from '@shared/target-sheet-sync';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { previewTargetCloudSync, runTargetCloudSync } from './target-monthly-service';
import './target-cloud-sync-dialog.css';

const SHANGHAI_DATE_FORMAT = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Shanghai',
});

const NUMBER_FORMAT = new Intl.NumberFormat('zh-CN');
const INITIAL_VISIBLE_ROWS = 200;
const LOAD_MORE_STEP = 200;

type DiffFilterTab = 'all' | 'create' | 'update';

export interface TargetCloudSyncDialogProps {
  open: boolean;
  onClose: () => void;
  /** 仅管理员和维护角色允许正式写入；运营角色仅可预览 */
  canExecute: boolean;
  unsavedDraftCount?: number;
  onSynced?: () => void;
}

function extractRequestErrorMessage(err: unknown, fallback: string): string {
  if (!err || typeof err !== 'object') return fallback;
  const data = (err as {
    response?: {
      data?: {
        error?: { message?: unknown; fieldErrors?: Record<string, unknown> };
        message?: unknown;
      };
    };
  }).response?.data;
  const nested = data?.error?.message;
  if (typeof nested === 'string' && nested.trim()) return nested.trim();
  const fieldErrors = data?.error?.fieldErrors;
  if (fieldErrors && typeof fieldErrors === 'object') {
    for (const value of Object.values(fieldErrors)) {
      if (Array.isArray(value) && typeof value[0] === 'string' && value[0].trim()) {
        return value[0].trim();
      }
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
  }
  if (typeof data?.message === 'string' && data.message.trim()) return data.message.trim();
  return fallback;
}

function formatNumberCell(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '空白';
  return NUMBER_FORMAT.format(value);
}

function formatDiffDelta(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  const formatted = NUMBER_FORMAT.format(Math.abs(value));
  return value > 0 ? `+${formatted}` : `-${formatted}`;
}

function formatExtraMeta(item: TargetCloudSyncDiffItem): string {
  const parts: string[] = [];
  if (item.customerPrice !== null && item.customerPrice !== item.oldCustomerPrice) {
    parts.push(`客价 ${NUMBER_FORMAT.format(item.customerPrice)}`);
  }
  if (item.remark) {
    parts.push(item.remark);
  }
  return parts.join(' · ') || '—';
}

export const TargetCloudSyncDialog: React.FC<TargetCloudSyncDialogProps> = ({
  open,
  onClose,
  canExecute,
  unsavedDraftCount = 0,
  onSynced,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);
  const requestVersionRef = useRef(0);

  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<TargetCloudSyncResult | null>(null);
  const [previewConfirmed, setPreviewConfirmed] = useState(false);
  const [activeTab, setActiveTab] = useState<DiffFilterTab>('all');
  const [keyword, setKeyword] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_ROWS);

  const fetchPreview = useCallback(async (options?: { preserveError?: boolean }) => {
    const version = ++requestVersionRef.current;
    setLoading(true);
    setPreviewConfirmed(false);
    if (!options?.preserveError) setError(null);
    setVisibleLimit(INITIAL_VISIBLE_ROWS);
    try {
      const result = await previewTargetCloudSync();
      if (version !== requestVersionRef.current) return;
      setData(result);
      setPreviewConfirmed(Boolean(result.ok));
    } catch (err: unknown) {
      if (version !== requestVersionRef.current) return;
      setData(null);
      setPreviewConfirmed(false);
      setError(extractRequestErrorMessage(err, '读取云表格差异预览失败，请稍后重试。'));
    } finally {
      if (version === requestVersionRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const element = dialogRef.current;
    if (!open) {
      requestVersionRef.current += 1;
      setPreviewConfirmed(false);
      setData(null);
      if (element?.open) element.close();
      return;
    }
    if (element && !element.open) {
      element.showModal();
    }
    setActiveTab('all');
    setKeyword('');
    void fetchPreview();
    return () => {
      requestVersionRef.current += 1;
      if (element?.open) element.close();
    };
  }, [open, fetchPreview]);

  const handleRun = useCallback(async () => {
    if (!canExecute || executing || loading) return;
    setExecuting(true);
    setError(null);
    try {
      const result = await runTargetCloudSync();
      if (!result.ok) {
        setData(result);
        toast.error(result.message || '从云表同步失败');
        return;
      }
      toast.success(
        result.applied
          ? result.message
          : '云表与当前看板月度目标已完全一致，无需写入。',
      );
      onSynced?.();
      await fetchPreview();
    } catch (err: unknown) {
      const msg = extractRequestErrorMessage(err, '执行云表同步失败，请稍后重试。');
      setError(msg);
      toast.error(msg);
      onSynced?.();
      await fetchPreview({ preserveError: true });
    } finally {
      setExecuting(false);
    }
  }, [canExecute, executing, loading, fetchPreview, onSynced]);

  const outsideDialog = (event: {
    clientX: number;
    clientY: number;
    currentTarget: HTMLDialogElement;
  }): boolean => {
    const rect = event.currentTarget.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };

  const summary = data?.summary ?? null;
  const sourceUrl = data?.sourceUrl || buildTargetSpreadsheetUrl();
  const diffs = useMemo(() => data?.diffs ?? [], [data]);

  const filteredDiffs = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return diffs.filter((item: TargetCloudSyncDiffItem) => {
      if (activeTab !== 'all' && item.action !== activeTab) return false;
      if (!kw) return true;
      return (
        item.spu.toLowerCase().includes(kw) ||
        item.country.toLowerCase().includes(kw) ||
        item.month.toLowerCase().includes(kw) ||
        (item.remark ? item.remark.toLowerCase().includes(kw) : false)
      );
    });
  }, [diffs, activeTab, keyword]);

  const displayedDiffs = useMemo(
    () => filteredDiffs.slice(0, visibleLimit),
    [filteredDiffs, visibleLimit],
  );

  if (!open) return null;

  const isPermissionError = data?.ok === false && data.code === 'FEISHU_SHEET_NO_PERMISSION';
  const hasChange = Boolean(previewConfirmed && data?.ok && summary && summary.changeCount > 0);

  return (
    <dialog
      ref={dialogRef}
      className="target-cloud-sync-dialog glass-modal-panel"
      closedby={executing ? 'none' : 'any'}
      aria-labelledby="target-cloud-sync-title"
      aria-describedby="target-cloud-sync-desc"
      onCancel={(event) => {
        if (executing) {
          event.preventDefault();
          return;
        }
        onClose();
      }}
      onClose={(event) => {
        if (!event.currentTarget.open && !executing) onClose();
      }}
      onPointerDown={(event) => {
        if (!executing && !('closedBy' in HTMLDialogElement.prototype)) {
          pressedOutsideRef.current = outsideDialog(event);
        }
      }}
      onPointerUp={(event) => {
        if (
          !executing &&
          !('closedBy' in HTMLDialogElement.prototype) &&
          pressedOutsideRef.current &&
          outsideDialog(event)
        ) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
    >
      <header className="target-cloud-sync-header glass-modal-header">
        <div className="target-cloud-sync-heading">
          <div className="target-cloud-sync-icon" aria-hidden="true">
            <CloudDownload size={16} />
          </div>
          <div className="target-cloud-sync-titles">
            <h1 id="target-cloud-sync-title">从云表同步月度目标</h1>
            <p id="target-cloud-sync-desc">
              单向对齐云端表格「四国目标表」中明确标为「目标」的月份列，云表空白与表外历史月保持不变
            </p>
          </div>
        </div>
        <div className="target-cloud-sync-header-actions">
          <UniversalLink
            to={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="target-cloud-sync-source-link"
          >
            <span>打开云端源表</span>
            <ExternalLink size={12} aria-hidden="true" />
          </UniversalLink>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            disabled={executing}
            aria-label="关闭弹窗"
            title="关闭"
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
          >
            <X size={16} aria-hidden="true" />
          </Button>
        </div>
      </header>

      <div className="target-cloud-sync-body" aria-busy={loading || executing}>
        {error && (
          <div role="alert" className="target-cloud-sync-alert">
            <AlertTriangle size={16} className="target-cloud-sync-alert-icon" aria-hidden="true" />
            <div className="target-cloud-sync-alert-content">
              <p className="target-cloud-sync-alert-title">请求未完成</p>
              <div>{error}</div>
            </div>
          </div>
        )}

        {data && !data.ok && (
          <div
            role="alert"
            className={`target-cloud-sync-alert ${isPermissionError ? 'is-permission' : ''}`}
          >
            <AlertTriangle size={16} className="target-cloud-sync-alert-icon" aria-hidden="true" />
            <div className="target-cloud-sync-alert-content">
              <p className="target-cloud-sync-alert-title">
                {isPermissionError
                  ? '云端表格暂未向当前应用开放查看权限'
                  : '云表格读取未通过'}
              </p>
              <div>{data.message}</div>
              {isPermissionError && (
                <ol className="target-cloud-sync-alert-steps">
                  <li>点击右上角「打开云端源表」进入云端表格「四国目标表」；</li>
                  <li>
                    点击表格右上角「分享」，将工作台应用
                    {data.appName ? `「${data.appName}」` : '（当前看板应用）'}
                    添加为「可阅读」协作者；
                  </li>
                  <li>回到本窗口点击下方「重新读取云表」即可完成对比与同步。</li>
                </ol>
              )}
            </div>
          </div>
        )}

        {unsavedDraftCount > 0 && (
          <div role="status" className="target-cloud-sync-notice">
            <Info size={14} className="shrink-0 text-primary" aria-hidden="true" />
            <span>
              当前页面有 {unsavedDraftCount} 项未保存草稿；从云表同步仅更新后端权威目标，不会覆盖本地未提交草稿。
            </span>
          </div>
        )}

        {summary && (
          <div className="target-cloud-sync-kpis">
            <div className="target-cloud-sync-kpi">
              <div className="target-cloud-sync-kpi-label">云表有效目标</div>
              <div className="target-cloud-sync-kpi-value font-mono">
                {NUMBER_FORMAT.format(summary.validEntryCount)}
              </div>
              <div className="target-cloud-sync-kpi-sub font-mono">
                {summary.dataRowCount} 组款×站 · {summary.monthCount} 个目标月
                {summary.skippedRows > 0 ? ` · 略过 ${summary.skippedRows} 行` : ''}
              </div>
            </div>
            <div className="target-cloud-sync-kpi">
              <div className="target-cloud-sync-kpi-label">待新增</div>
              <div className="target-cloud-sync-kpi-value is-primary font-mono">
                {NUMBER_FORMAT.format(summary.createdCount)}
              </div>
              <div className="target-cloud-sync-kpi-sub">看板尚无该月目标</div>
            </div>
            <div className="target-cloud-sync-kpi">
              <div className="target-cloud-sync-kpi-label">待更新</div>
              <div className="target-cloud-sync-kpi-value font-mono">
                {NUMBER_FORMAT.format(summary.updatedCount)}
              </div>
              <div className="target-cloud-sync-kpi-sub">数值 / 客价 / 备注有差异</div>
            </div>
            <div className="target-cloud-sync-kpi">
              <div className="target-cloud-sync-kpi-label">已一致</div>
              <div className="target-cloud-sync-kpi-value font-mono">
                {NUMBER_FORMAT.format(summary.unchangedCount)}
              </div>
              <div className="target-cloud-sync-kpi-sub">无需重复写入</div>
            </div>
          </div>
        )}

        {data?.lastRun && (
          <div className="target-cloud-sync-last-run">
            <span className="target-cloud-sync-last-run-left">
              <CheckCircle2 size={14} className="target-cloud-sync-status-success" aria-hidden="true" />
              <span>
                上次云表同步：{SHANGHAI_DATE_FORMAT.format(new Date(data.lastRun.executedAt))} · 操作人：
                {data.lastRun.operator}
              </span>
            </span>
            <span className="font-mono">
              已同步 {data.lastRun.appliedCount} 项（新增 {data.lastRun.createdCount} / 更新{' '}
              {data.lastRun.updatedCount}）
            </span>
          </div>
        )}

        {loading && !data ? (
          <div className="target-cloud-sync-empty" role="status">
            <Loader2 size={22} className="animate-spin text-primary" aria-hidden="true" />
            <span>正在读取云端表格「四国目标表」并比对当前月度目标...</span>
          </div>
        ) : data?.ok && diffs.length === 0 ? (
          <div className="target-cloud-sync-empty" role="status">
            <CheckCircle2 size={24} className="target-cloud-sync-status-success" aria-hidden="true" />
            <span>云表格「四国目标表」与当前看板月度目标完全一致，无需同步。</span>
          </div>
        ) : data?.ok && diffs.length > 0 ? (
          <>
            <div className="target-cloud-sync-controls">
              <div className="target-cloud-sync-tabs" role="tablist" aria-label="变更类型筛选">
                {(
                  [
                    { id: 'all', label: `全部变更 (${diffs.length})` },
                    { id: 'create', label: `仅新增 (${summary?.createdCount ?? 0})` },
                    { id: 'update', label: `仅更新 (${summary?.updatedCount ?? 0})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    onClick={() => {
                      setActiveTab(tab.id);
                      setVisibleLimit(INITIAL_VISIBLE_ROWS);
                    }}
                    className={`target-cloud-sync-tab ${activeTab === tab.id ? 'is-active' : ''}`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="target-cloud-sync-search">
                <Search size={13} className="target-cloud-sync-search-icon" aria-hidden="true" />
                <Input
                  type="search"
                  className="target-cloud-sync-search-input"
                  value={keyword}
                  onChange={(event) => {
                    setKeyword(event.target.value);
                    setVisibleLimit(INITIAL_VISIBLE_ROWS);
                  }}
                  placeholder="筛选款号 / 站点 / 月份 / 备注..."
                  aria-label="筛选差异明细"
                />
              </div>
            </div>

            {filteredDiffs.length === 0 ? (
              <div className="target-cloud-sync-empty">暂无匹配当前筛选条件的变更明细</div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="云表目标同步差异明细"
                className="target-cloud-sync-table-wrap"
              >
                <table className="target-cloud-sync-table">
                  <thead>
                    <tr>
                      <th>款号</th>
                      <th>站点</th>
                      <th>目标月份</th>
                      <th>类型</th>
                      <th className="is-num">当前目标</th>
                      <th className="is-num">云表目标</th>
                      <th className="is-num">差值</th>
                      <th>客价 / 备注</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedDiffs.map((item: TargetCloudSyncDiffItem) => {
                      const extraText = formatExtraMeta(item);
                      return (
                        <tr key={item.key}>
                          <td className="font-mono font-semibold text-foreground">{item.spu}</td>
                          <td>{item.country}</td>
                          <td className="font-mono">{item.month}</td>
                          <td>
                            <Badge
                              variant={item.action === 'create' ? 'default' : 'secondary'}
                              className="text-[10px] h-4 px-1.5"
                            >
                              {item.action === 'create' ? '新增' : '更新'}
                            </Badge>
                          </td>
                          <td className="is-num font-mono text-muted-foreground">
                            {formatNumberCell(item.oldTargetSales)}
                          </td>
                          <td className="is-num font-mono font-semibold text-foreground">
                            {formatNumberCell(item.newTargetSales)}
                          </td>
                          <td
                            className={`is-num font-mono ${
                              item.diffSales > 0
                                ? 'target-cloud-sync-status-success'
                                : item.diffSales < 0
                                  ? 'target-cloud-sync-status-warning'
                                  : 'text-muted-foreground'
                            }`}
                          >
                            {formatDiffDelta(item.diffSales)}
                          </td>
                          <td className="target-cloud-sync-remark-cell" title={extraText}>
                            {extraText}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {filteredDiffs.length > displayedDiffs.length && (
                  <div className="target-cloud-sync-more-row">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => setVisibleLimit((prev) => prev + LOAD_MORE_STEP)}
                    >
                      加载更多明细（已展示 {displayedDiffs.length} / 共 {filteredDiffs.length} 项）
                    </Button>
                  </div>
                )}
              </div>
            )}
          </>
        ) : null}
      </div>

      <footer className="target-cloud-sync-footer">
        <span className="target-cloud-sync-footer-hint">
          {!canExecute
            ? '当前账号为运营角色，仅支持预览差异；请由「管理员」或「维护」角色执行写入同步'
            : executing
              ? '正在同步写入云端「目标月度」多维表并核验数据库提交，请稍候...'
              : summary && summary.batchCount > 1
                ? `共 ${summary.changeCount} 项差异，将自动分 ${summary.batchCount} 批（每批 ≤ 500 项）写入多维表与数据库`
                : '确认后同步写入云端「目标月度」多维表与数据库，待下一次快照更新后用于计算'}
        </span>
        <div className="target-cloud-sync-footer-actions">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void fetchPreview()}
            disabled={loading || executing}
            className="h-8 text-xs px-3 gap-1.5"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : undefined} aria-hidden="true" />
            <span>重新读取云表</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={executing}
            className="h-8 text-xs px-3"
          >
            关闭
          </Button>
          {canExecute && (
            <Button
              type="button"
              size="sm"
              onClick={() => void handleRun()}
              disabled={loading || executing || !hasChange}
              className="h-8 text-xs px-3.5 gap-1.5"
            >
              {executing && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
              <span>
                {executing
                  ? '同步写入中...'
                  : hasChange && summary
                    ? `确认同步 (${summary.changeCount})`
                    : '确认同步'}
              </span>
            </Button>
          )}
        </div>
      </footer>
    </dialog>
  );
};

export default TargetCloudSyncDialog;
