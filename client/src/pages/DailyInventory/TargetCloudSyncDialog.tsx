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
import { useLocale } from '@/i18n';
import { previewTargetCloudSync, runTargetCloudSync } from './target-monthly-service';
import './target-cloud-sync-dialog.css';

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

export const TargetCloudSyncDialog: React.FC<TargetCloudSyncDialogProps> = ({
  open,
  onClose,
  canExecute,
  unsavedDraftCount = 0,
  onSynced,
}) => {
  const { locale, isEn, t, tf, td, tc, nf } = useLocale();
  const shanghaiDateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-CN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Shanghai',
      }),
    [locale],
  );
  const formatNumberCell = useCallback(
    (value: number | null | undefined): string => {
      if (value === null || value === undefined || !Number.isFinite(value)) return t('空白', 'Blank');
      return nf(value);
    },
    [nf, t],
  );
  const formatDiffDelta = useCallback(
    (value: number): string => {
      if (!Number.isFinite(value) || value === 0) return '0';
      const formatted = nf(Math.abs(value));
      return value > 0 ? `+${formatted}` : `-${formatted}`;
    },
    [nf],
  );
  const formatExtraMeta = useCallback(
    (item: TargetCloudSyncDiffItem): string => {
      const parts: string[] = [];
      if (item.customerPrice !== null && item.customerPrice !== item.oldCustomerPrice) {
        parts.push(tf('客价 {price}', 'ASP {price}', { price: nf(item.customerPrice) }));
      }
      if (item.remark) {
        parts.push(td(item.remark));
      }
      return parts.join(' · ') || '—';
    },
    [nf, td, tf],
  );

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
      setError(
        td(
          extractRequestErrorMessage(
            err,
            t('读取云表格差异预览失败，请稍后重试。', 'Failed to load cloud sheet sync preview. Please try again later.'),
          ),
        ),
      );
    } finally {
      if (version === requestVersionRef.current) setLoading(false);
    }
  }, [t, td]);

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
        toast.error(result.message ? td(result.message) : t('从云表同步失败', 'Cloud sync failed'));
        return;
      }
      toast.success(
        result.applied
          ? td(result.message)
          : t('云表与当前看板月度目标已完全一致，无需写入。', 'Cloud sheet matches current workbench monthly targets; no updates needed.'),
      );
      onSynced?.();
      await fetchPreview();
    } catch (err: unknown) {
      const msg = td(
        extractRequestErrorMessage(
          err,
          t('执行云表同步失败，请稍后重试。', 'Failed to execute cloud sync. Please try again later.'),
        ),
      );
      setError(msg);
      toast.error(msg);
      onSynced?.();
      await fetchPreview({ preserveError: true });
    } finally {
      setExecuting(false);
    }
  }, [canExecute, executing, loading, fetchPreview, onSynced, t, td]);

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
        tc(item.country).toLowerCase().includes(kw) ||
        item.month.toLowerCase().includes(kw) ||
        (item.remark ? item.remark.toLowerCase().includes(kw) || td(item.remark).toLowerCase().includes(kw) : false)
      );
    });
  }, [diffs, activeTab, keyword, tc, td]);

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
            <h1 id="target-cloud-sync-title">{t('从云表同步月度目标', 'Sync Monthly Targets from Cloud Sheet')}</h1>
            <p id="target-cloud-sync-desc">
              {t(
                '单向对齐云端表格「四国目标表」中明确标为「目标」的月份列，云表空白与表外历史月保持不变',
                'One-way sync of columns labeled "Target" from the cloud "4-Site Target Sheet". Blank cells and prior historical months remain unchanged.',
              )}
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
            <span>{t('打开云端源表', 'Open Cloud Source')}</span>
            <ExternalLink size={12} aria-hidden="true" />
          </UniversalLink>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            disabled={executing}
            aria-label={t('关闭弹窗', 'Close dialog')}
            title={t('关闭', 'Close')}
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
              <p className="target-cloud-sync-alert-title">{t('请求未完成', 'Request Incomplete')}</p>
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
                  ? t('云端表格暂未向当前应用开放查看权限', 'Cloud sheet view permission is not granted to this app')
                  : t('云表格读取未通过', 'Failed to read cloud sheet')}
              </p>
              <div>{td(data.message)}</div>
              {isPermissionError && (
                <ol className="target-cloud-sync-alert-steps">
                  <li>
                    {t(
                      '点击右上角「打开云端源表」进入云端表格「四国目标表」；',
                      'Click "Open Cloud Source" at the top right to open the "4-Site Target Sheet";',
                    )}
                  </li>
                  <li>
                    {tf(
                      '点击表格右上角「分享」，将工作台应用{app}添加为「可阅读」协作者；',
                      'Click "Share" at the top right of the sheet and add {app} as a "Can View" collaborator;',
                      {
                        app: data.appName
                          ? isEn
                            ? `"${data.appName}"`
                            : `「${data.appName}」`
                          : t('（当前看板应用）', ' (current workbench app)'),
                      },
                    )}
                  </li>
                  <li>
                    {t(
                      '回到本窗口点击下方「重新读取云表」即可完成对比与同步。',
                      'Return to this window and click "Reload Cloud Sheet" below to compare and sync.',
                    )}
                  </li>
                </ol>
              )}
            </div>
          </div>
        )}

        {unsavedDraftCount > 0 && (
          <div role="status" className="target-cloud-sync-notice">
            <Info size={14} className="shrink-0 text-primary" aria-hidden="true" />
            <span>
              {tf(
                '当前页面有 {count} 项未保存草稿；从云表同步仅更新后端权威目标，不会覆盖本地未提交草稿。',
                'You have {count} unsaved draft(s) on this page; cloud sync updates only authoritative backend targets and will not overwrite local drafts.',
                { count: unsavedDraftCount },
              )}
            </span>
          </div>
        )}

        {summary && (
          <div className="target-cloud-sync-kpis">
            <div className="target-cloud-sync-kpi">
              <div className="target-cloud-sync-kpi-label">{t('云表有效目标', 'Valid Cloud Targets')}</div>
              <div className="target-cloud-sync-kpi-value font-mono">
                {nf(summary.validEntryCount)}
              </div>
              <div className="target-cloud-sync-kpi-sub font-mono">
                {tf('{rows} 组款×站 · {months} 个目标月', '{rows} style-sites · {months} months', {
                  rows: summary.dataRowCount,
                  months: summary.monthCount,
                })}
                {summary.skippedRows > 0
                  ? tf(' · 略过 {skipped} 行', ' · skipped {skipped}', { skipped: summary.skippedRows })
                  : ''}
              </div>
            </div>
            <div className="target-cloud-sync-kpi">
              <div className="target-cloud-sync-kpi-label">{t('待新增', 'To Create')}</div>
              <div className="target-cloud-sync-kpi-value is-primary font-mono">
                {nf(summary.createdCount)}
              </div>
              <div className="target-cloud-sync-kpi-sub">{t('看板尚无该月目标', 'No existing workbench target')}</div>
            </div>
            <div className="target-cloud-sync-kpi">
              <div className="target-cloud-sync-kpi-label">{t('待更新', 'To Update')}</div>
              <div className="target-cloud-sync-kpi-value font-mono">
                {nf(summary.updatedCount)}
              </div>
              <div className="target-cloud-sync-kpi-sub">{t('数值 / 客价 / 备注有差异', 'Target / ASP / Remark differs')}</div>
            </div>
            <div className="target-cloud-sync-kpi">
              <div className="target-cloud-sync-kpi-label">{t('已一致', 'Unchanged')}</div>
              <div className="target-cloud-sync-kpi-value font-mono">
                {nf(summary.unchangedCount)}
              </div>
              <div className="target-cloud-sync-kpi-sub">{t('无需重复写入', 'Already in sync')}</div>
            </div>
          </div>
        )}

        {data?.lastRun && (
          <div className="target-cloud-sync-last-run">
            <span className="target-cloud-sync-last-run-left">
              <CheckCircle2 size={14} className="target-cloud-sync-status-success" aria-hidden="true" />
              <span>
                {tf('上次云表同步：{time} · 操作人：{operator}', 'Last cloud sync: {time} · Operator: {operator}', {
                  time: shanghaiDateFormat.format(new Date(data.lastRun.executedAt)),
                  operator: td(data.lastRun.operator),
                })}
              </span>
            </span>
            <span className="font-mono">
              {tf('已同步 {applied} 项（新增 {created} / 更新 {updated}）', 'Synced {applied} ({created} new / {updated} updated)', {
                applied: nf(data.lastRun.appliedCount),
                created: nf(data.lastRun.createdCount),
                updated: nf(data.lastRun.updatedCount),
              })}
            </span>
          </div>
        )}

        {loading && !data ? (
          <div className="target-cloud-sync-empty" role="status">
            <Loader2 size={22} className="animate-spin text-primary" aria-hidden="true" />
            <span>
              {t(
                '正在读取云端表格「四国目标表」并比对当前月度目标...',
                'Reading cloud "4-Site Target Sheet" and comparing with current monthly targets...',
              )}
            </span>
          </div>
        ) : data?.ok && diffs.length === 0 ? (
          <div className="target-cloud-sync-empty" role="status">
            <CheckCircle2 size={24} className="target-cloud-sync-status-success" aria-hidden="true" />
            <span>
              {t(
                '云表格「四国目标表」与当前看板月度目标完全一致，无需同步。',
                'Cloud "4-Site Target Sheet" matches current workbench monthly targets; no sync needed.',
              )}
            </span>
          </div>
        ) : data?.ok && diffs.length > 0 ? (
          <>
            <div className="target-cloud-sync-controls">
              <div className="target-cloud-sync-tabs" role="tablist" aria-label={t('变更类型筛选', 'Filter by change type')}>
                {(
                  [
                    { id: 'all', label: tf('全部变更 ({count})', 'All ({count})', { count: diffs.length }) },
                    { id: 'create', label: tf('仅新增 ({count})', 'Create ({count})', { count: summary?.createdCount ?? 0 }) },
                    { id: 'update', label: tf('仅更新 ({count})', 'Update ({count})', { count: summary?.updatedCount ?? 0 }) },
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
                  placeholder={t('筛选款号 / 站点 / 月份 / 备注...', 'Filter style / site / month / remark...')}
                  aria-label={t('筛选差异明细', 'Filter diff details')}
                />
              </div>
            </div>

            {filteredDiffs.length === 0 ? (
              <div className="target-cloud-sync-empty">{t('暂无匹配当前筛选条件的变更明细', 'No changes match the current filter')}</div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label={t('云表目标同步差异明细', 'Cloud target sync diff details')}
                className="target-cloud-sync-table-wrap"
              >
                <table className="target-cloud-sync-table">
                  <thead>
                    <tr>
                      <th>{t('款号', 'Style')}</th>
                      <th>{t('站点', 'Market')}</th>
                      <th>{t('目标月份', 'Month')}</th>
                      <th>{t('类型', 'Action')}</th>
                      <th className="is-num">{t('当前目标', 'Current')}</th>
                      <th className="is-num">{t('云表目标', 'Cloud')}</th>
                      <th className="is-num">{t('差值', 'Diff')}</th>
                      <th>{t('客价 / 备注', 'ASP / Remark')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedDiffs.map((item: TargetCloudSyncDiffItem) => {
                      const extraText = formatExtraMeta(item);
                      return (
                        <tr key={item.key}>
                          <td className="font-mono font-semibold text-foreground">{item.spu}</td>
                          <td>{tc(item.country)}</td>
                          <td className="font-mono">{item.month}</td>
                          <td>
                            <Badge
                              variant={item.action === 'create' ? 'default' : 'secondary'}
                              className="text-[10px] h-4 px-1.5"
                            >
                              {item.action === 'create' ? t('新增', 'New') : t('更新', 'Update')}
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
                      {tf('加载更多明细（已展示 {shown} / 共 {total} 项）', 'Load more ({shown} / {total} shown)', {
                        shown: displayedDiffs.length,
                        total: filteredDiffs.length,
                      })}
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
            ? t(
                '当前账号为运营角色，仅支持预览差异；请由「管理员」或「维护」角色执行写入同步',
                'Operators have preview-only access; please ask an Admin or Maintainer to execute the sync',
              )
            : executing
              ? t(
                  '正在同步写入云端「目标月度」多维表并核验数据库提交，请稍候...',
                  'Syncing to cloud Monthly Target sheet and verifying database commit...',
                )
              : summary && summary.batchCount > 1
                ? tf(
                    '共 {count} 项差异，将自动分 {batches} 批（每批 ≤ 500 项）写入多维表与数据库',
                    '{count} diffs will be written in {batches} batches (<= 500 items/batch) to sheet & database',
                    { count: summary.changeCount, batches: summary.batchCount },
                  )
                : t(
                    '确认后同步写入云端「目标月度」多维表与数据库，待下一次快照更新后用于计算',
                    'Once confirmed, updates will sync to the cloud Monthly Target sheet and database for the next snapshot.',
                  )}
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
            <span>{t('重新读取云表', 'Reload Cloud Sheet')}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={executing}
            className="h-8 text-xs px-3"
          >
            {t('关闭', 'Close')}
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
                  ? t('同步写入中...', 'Syncing...')
                  : hasChange && summary
                    ? tf('确认同步 ({count})', 'Confirm Sync ({count})', { count: summary.changeCount })
                    : t('确认同步', 'Confirm Sync')}
              </span>
            </Button>
          )}
        </div>
      </footer>
    </dialog>
  );
};

export default TargetCloudSyncDialog;
