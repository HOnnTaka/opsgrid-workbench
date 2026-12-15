import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { useLocale } from '@/i18n';
import type {
  AllocationRatioActionItem,
  AutoPositionSkippedItem,
  ColorRetentionActionItem,
  StylePositionActionItem,
} from '@shared/new-product-auto-positioning';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

interface AutoPositionRunPayload {
  dryRun: boolean;
  batchId: string;
  executedAt: string;
  operator: string;
  plan: {
    summary: {
      totalSourceOrders: number;
      eligibleNewProductOrders: number;
      eligibleNewColorOrders: number;
      stylePositionCount: number;
      colorRetentionCount: number;
      allocationRatioCount: number;
      styleRowMutationCount: number;
      allocationRowMutationCount: number;
      skippedCount: number;
      unresolvedColorCount: number;
    };
    stylePositionActions: StylePositionActionItem[];
    colorRetentionActions: ColorRetentionActionItem[];
    allocationRatioActions: AllocationRatioActionItem[];
    skipped: AutoPositionSkippedItem[];
    unresolvedColorSkus: string[];
  };
  applied: {
    styleUpdated: number;
    styleCreated: number;
    allocationUpdated: number;
    allocationCreated: number;
    bitableGuardedSkips: number;
  };
  lastRun: {
    batchId: string;
    executedAt: string;
    operator: string;
    stylePositionCount: number;
    colorRetentionCount: number;
    allocationRatioCount: number;
    styleRowsApplied: number;
    allocationRowsApplied: number;
  } | null;
}

type PreviewTab = 'style' | 'color' | 'ratio' | 'skipped';

export interface NewProductAutoPositionDialogProps {
  open: boolean;
  onClose: () => void;
  /** 仅管理员允许执行正式写入；非管理员仅可查看干跑预览 */
  canExecute: boolean;
  onSynced?: () => void;
}

export const NewProductAutoPositionDialog: React.FC<NewProductAutoPositionDialogProps> = ({
  open,
  onClose,
  canExecute,
  onSynced,
}) => {
  const { locale, t, tf, td, tc, nf } = useLocale();
  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'zh-CN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Shanghai',
      }),
    [locale],
  );
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AutoPositionRunPayload | null>(null);
  const [activeTab, setActiveTab] = useState<PreviewTab>('style');
  const requestVersionRef = useRef(0);

  const fetchPreview = useCallback(async () => {
    const version = ++requestVersionRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await axiosForBackend.get<AutoPositionRunPayload>(
        '/api/daily-inventory/new-product-auto-positioning/preview',
      );
      if (version !== requestVersionRef.current) return;
      setData(res.data);
    } catch (err: unknown) {
      if (version !== requestVersionRef.current) return;
      const errObj = err as { response?: { data?: { message?: unknown } }; message?: unknown };
      const rawMsg =
        errObj?.response?.data?.message ||
        errObj?.message ||
        t('拉取新品自动定位预览失败', 'Failed to load new-product auto-positioning preview');
      setError(td(String(rawMsg)));
    } finally {
      if (version === requestVersionRef.current) setLoading(false);
    }
  }, [t, td]);

  useEffect(() => {
    if (!open) {
      requestVersionRef.current += 1;
      return;
    }
    void fetchPreview();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      requestVersionRef.current += 1;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, fetchPreview, onClose]);

  const handleRun = useCallback(async () => {
    if (!canExecute || executing) return;
    setExecuting(true);
    setError(null);
    try {
      const res = await axiosForBackend.post<AutoPositionRunPayload>(
        '/api/daily-inventory/new-product-auto-positioning/run',
        { dryRun: false },
      );
      const applied = res.data.applied;
      const totalRows =
        applied.styleUpdated +
        applied.styleCreated +
        applied.allocationUpdated +
        applied.allocationCreated;
      toast.success(
        totalRows > 0
          ? tf(
              '新品自动定位同步完成：定位写入 {styleRows} 行，比例写入 {ratioRows} 行（已记入修改历史）',
              'Auto-positioning sync complete: {styleRows} tier row(s) and {ratioRows} ratio row(s) written (logged in History)',
              {
                styleRows: applied.styleUpdated + applied.styleCreated,
                ratioRows: applied.allocationUpdated + applied.allocationCreated,
              },
            )
          : t('本次无需补齐的新品定位或返单比例', 'No missing new-product tiers or allocation ratios to fill'),
      );
      onSynced?.();
      await fetchPreview();
    } catch (err: unknown) {
      const errObj = err as { response?: { data?: { message?: unknown } }; message?: unknown };
      const rawMsg =
        errObj?.response?.data?.message ||
        errObj?.message ||
        t('执行新品自动定位同步失败', 'Failed to run new-product auto-positioning sync');
      const msg = td(String(rawMsg));
      setError(msg);
      toast.error(msg);
    } finally {
      setExecuting(false);
    }
  }, [canExecute, executing, fetchPreview, onSynced, t, td, tf]);

  if (!open || typeof document === 'undefined') return null;

  const summary = data?.plan.summary;
  const hasPendingWork = Boolean(
    summary &&
      (summary.stylePositionCount > 0 ||
        summary.colorRetentionCount > 0 ||
        summary.allocationRatioCount > 0),
  );

  return createPortal(
    <div
      className="glass-modal-backdrop fixed inset-0 z-[1200] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="glass-modal-panel w-full max-w-4xl max-h-[86vh] flex flex-col bg-card border border-border rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="np-auto-pos-title"
      >
        {/* 头部 */}
        <div className="glass-modal-header flex items-center justify-between px-4 py-3 border-b border-border bg-muted/30">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 id="np-auto-pos-title" className="text-sm font-semibold text-foreground m-0">
                {t('新品自动定位与比例同步（干跑预览）', 'New-Product Auto-Positioning & Ratio Sync (Preview)')}
              </h3>
              <p className="text-[11px] text-muted-foreground m-0 mt-0.5">
                {t(
                  '仅「已流转品牌」且有下单数量生效 · 新品自动设「新品 / 保留 / 首单比例」 · 新加色仅设「保留」 · 已有人工值绝不覆盖',
                  'Applies only to "Transferred to Brand" orders with qty > 0 · New styles get "New Arrival / Retain / First-Order Ratio" · New colors get "Retain" only · Never overwrites manual values',
                )}
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label={t('关闭弹窗', 'Close dialog')}
            className="h-7 w-7 text-muted-foreground hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* 主体 */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-0">
          {error && (
            <div role="alert" className="flex items-center gap-2 px-3 py-2 rounded-lg bg-destructive/10 border border-destructive/30 text-xs text-destructive">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* 统计摘要 */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-lg border border-border/80 bg-muted/20">
              <div className="text-[11px] text-muted-foreground">{t('待设新品（款×国）', 'New Tiers (Style × Site)')}</div>
              <div className="text-lg font-bold font-mono text-foreground mt-0.5">
                {summary ? nf(summary.stylePositionCount) : '—'}
              </div>
            </div>
            <div className="p-2.5 rounded-lg border border-border/80 bg-muted/20">
              <div className="text-[11px] text-muted-foreground">{t('待设保留（款色×国）', 'Retain Colors (Color × Site)')}</div>
              <div className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                {summary ? nf(summary.colorRetentionCount) : '—'}
              </div>
            </div>
            <div className="p-2.5 rounded-lg border border-border/80 bg-muted/20">
              <div className="text-[11px] text-muted-foreground">{t('待填新品比例（款色×国）', 'New Ratios (Color × Site)')}</div>
              <div className="text-lg font-bold font-mono text-primary mt-0.5">
                {summary ? nf(summary.allocationRatioCount) : '—'}
              </div>
            </div>
            <div className="p-2.5 rounded-lg border border-border/80 bg-muted/20">
              <div className="text-[11px] text-muted-foreground">{t('未建档 / 已跳过', 'Unmapped / Skipped')}</div>
              <div className="text-lg font-bold font-mono text-muted-foreground mt-0.5">
                {summary ? `${nf(summary.unresolvedColorCount)} / ${nf(summary.skippedCount)}` : '—'}
              </div>
            </div>
          </div>

          {data?.lastRun && (
            <div className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-md bg-muted/30 border border-border/60 text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                {tf('上次正式同步：{time} · 操作人：{operator}', 'Last sync: {time} · Operator: {operator}', {
                  time: dateFormat.format(new Date(data.lastRun.executedAt)),
                  operator: td(data.lastRun.operator),
                })}
              </span>
              <span className="font-mono">
                {tf('定位 {styleRows} 行 / 比例 {ratioRows} 行', '{styleRows} tier rows / {ratioRows} ratio rows', {
                  styleRows: nf(data.lastRun.styleRowsApplied),
                  ratioRows: nf(data.lastRun.allocationRowsApplied),
                })}
              </span>
            </div>
          )}

          {/* 选项卡 */}
          <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'style', label: tf('款式定位 ({count})', 'Style Tiers ({count})', { count: data?.plan.stylePositionActions.length ?? 0 }) },
                  { id: 'color', label: tf('颜色保留 ({count})', 'Color Retain ({count})', { count: data?.plan.colorRetentionActions.length ?? 0 }) },
                  { id: 'ratio', label: tf('新品比例 ({count})', 'New Ratios ({count})', { count: data?.plan.allocationRatioActions.length ?? 0 }) },
                  { id: 'skipped', label: tf('跳过/未建档 ({count})', 'Skipped / Unmapped ({count})', { count: data?.plan.skipped.length ?? 0 }) },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs transition-colors cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-primary text-primary-foreground font-medium'
                      : 'bg-muted/40 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void fetchPreview()}
              disabled={loading || executing}
              className="h-7 text-xs px-2.5 gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              {t('刷新预览', 'Refresh Preview')}
            </Button>
          </div>

          {/* 列表区 */}
          {loading ? (
            <div className="flex items-center justify-center py-12 text-xs text-muted-foreground gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t('正在拉取云端新品下单表并比对定位与比例存量...', 'Fetching cloud new-product orders and comparing existing tiers & ratios...')}</span>
            </div>
          ) : activeTab === 'style' ? (
            data?.plan.stylePositionActions.length ? (
              <div className="border border-border/80 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">{t('款号', 'Style')}</th>
                      <th className="text-left px-3 py-2 font-medium">{t('国家', 'Market')}</th>
                      <th className="text-right px-3 py-2 font-medium">{t('首单总量', 'Initial Order Qty')}</th>
                      <th className="text-left px-3 py-2 font-medium">{t('目标定位', 'Target Tier')}</th>
                      <th className="text-left px-3 py-2 font-medium">{t('写入方式', 'Write Mode')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {data.plan.stylePositionActions.map((item) => (
                      <tr key={`${item.spu}-${item.countryKey}`}>
                        <td className="px-3 py-1.5 font-mono font-semibold text-foreground">{item.spu}</td>
                        <td className="px-3 py-1.5">{tc(item.countryName)}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{nf(item.totalOrderQty)}</td>
                        <td className="px-3 py-1.5">
                          <Badge variant="secondary" className="text-[10px] h-4 px-1.5">{td(item.after)}</Badge>
                        </td>
                        <td className="px-3 py-1.5 text-muted-foreground">
                          {item.mode === 'create' ? t('新建款色行', 'Create row') : t('补空更新已有行', 'Fill blank fields')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-center py-8 text-xs text-muted-foreground">{t('暂无待设为「新品」的款式', 'No styles pending "New Arrival" tier')}</div>
            )
          ) : activeTab === 'color' ? (
            data?.plan.colorRetentionActions.length ? (
              <div className="border border-border/80 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">{t('款号 / 颜色', 'Style / Color')}</th>
                      <th className="text-left px-3 py-2 font-medium">{t('国家', 'Market')}</th>
                      <th className="text-left px-3 py-2 font-medium">{t('来源类型', 'Order Type')}</th>
                      <th className="text-right px-3 py-2 font-medium">{t('下单数量', 'Order Qty')}</th>
                      <th className="text-left px-3 py-2 font-medium">{t('目标产品定位', 'Target Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {data.plan.colorRetentionActions.map((item) => (
                      <tr key={`${item.spu}-${item.color}-${item.countryKey}`}>
                        <td className="px-3 py-1.5 font-mono">
                          <span className="font-semibold text-foreground">{item.spu}</span>
                          <span className="text-muted-foreground"> / {td(item.color)}</span>
                        </td>
                        <td className="px-3 py-1.5">{tc(item.countryName)}</td>
                        <td className="px-3 py-1.5">
                          <Badge variant="outline" className="text-[10px] h-4 px-1.5">
                            {td(item.orderType)}
                          </Badge>
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">{nf(item.orderQty)}</td>
                        <td className="px-3 py-1.5">
                          <Badge variant="outline" className="text-[10px] h-4 px-1.5 bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800">
                            {td(item.after)}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-center py-8 text-xs text-muted-foreground">{t('暂无待设为「保留」的款色', 'No style-colors pending "Retain" status')}</div>
            )
          ) : activeTab === 'ratio' ? (
            data?.plan.allocationRatioActions.length ? (
              <div className="border border-border/80 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">{t('款号 / 颜色', 'Style / Color')}</th>
                      <th className="text-left px-3 py-2 font-medium">{t('国家', 'Market')}</th>
                      <th className="text-right px-3 py-2 font-medium">{t('首单数量', 'Initial Order Qty')}</th>
                      <th className="text-right px-3 py-2 font-medium">{t('填入新品比例', 'Fill Ratio')}</th>
                      <th className="text-left px-3 py-2 font-medium">{t('写入方式', 'Write Mode')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {data.plan.allocationRatioActions.map((item) => (
                      <tr key={`${item.spu}-${item.color}-${item.countryKey}`}>
                        <td className="px-3 py-1.5 font-mono">
                          <span className="font-semibold text-foreground">{item.spu}</span>
                          <span className="text-muted-foreground"> / {td(item.color)}</span>
                        </td>
                        <td className="px-3 py-1.5">{tc(item.countryName)}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{nf(item.orderQty)}</td>
                        <td className="px-3 py-1.5 text-right font-mono font-semibold text-primary">
                          {(item.ratio * 100).toFixed(2)}%
                        </td>
                        <td className="px-3 py-1.5 text-muted-foreground">
                          {item.mode === 'create' ? t('新增款色行', 'Create row') : t('补空更新该国列', 'Fill market column')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-center py-8 text-xs text-muted-foreground">{t('暂无待自动填入的新品比例', 'No new-product ratios pending fill')}</div>
            )
          ) : data?.plan.skipped.length ? (
            <div className="border border-border/80 rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">{t('款号 / 颜色 / SKU', 'Style / Color / SKU')}</th>
                    <th className="text-left px-3 py-2 font-medium">{t('国家', 'Market')}</th>
                    <th className="text-left px-3 py-2 font-medium">{t('类型', 'Type')}</th>
                    <th className="text-left px-3 py-2 font-medium">{t('跳过说明', 'Reason')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {data.plan.skipped.slice(0, 200).map((item, idx) => (
                    <tr key={`${item.spu}-${item.color || ''}-${item.country || ''}-${item.reason}-${idx}`}>
                      <td className="px-3 py-1.5 font-mono">
                        {item.spu}
                        {item.color ? ` / ${td(item.color)}` : ''}
                        {item.sku ? ` (${item.sku})` : ''}
                      </td>
                      <td className="px-3 py-1.5">{item.country ? tc(item.country) : '—'}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">{item.orderType ? td(item.orderType) : '—'}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">{td(item.message)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-center py-8 text-xs text-muted-foreground">{t('暂无跳过或未建档项', 'No skipped or unmapped items')}</div>
          )}
        </div>

        {/* 底部 */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-muted/20">
          <span className="text-[11px] text-muted-foreground">
            {t(
              '定时快照前会自动静默执行一次；每次正式写入均会记录到对应维护页的「修改历史」',
              'Runs silently before scheduled snapshots; every sync is recorded in the maintenance page History',
            )}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose} className="h-8 text-xs px-3">
              {t('关闭', 'Close')}
            </Button>
            {canExecute && (
              <Button
                size="sm"
                onClick={() => void handleRun()}
                disabled={loading || executing || !hasPendingWork}
                className="h-8 text-xs px-3.5 gap-1.5"
              >
                {executing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{executing ? t('同步写入中...', 'Syncing...') : t('立即执行同步', 'Run Sync Now')}</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default NewProductAutoPositionDialog;
