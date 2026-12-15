import React, { useCallback, useEffect, useRef, useState } from 'react';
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
    } catch (err: any) {
      if (version !== requestVersionRef.current) return;
      const msg = err?.response?.data?.message || err?.message || '拉取新品自动定位预览失败';
      setError(String(msg));
    } finally {
      if (version === requestVersionRef.current) setLoading(false);
    }
  }, []);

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
          ? `新品自动定位同步完成：定位写入 ${applied.styleUpdated + applied.styleCreated} 行，比例写入 ${applied.allocationUpdated + applied.allocationCreated} 行（已记入修改历史）`
          : '本次无需补齐的新品定位或返单比例',
      );
      onSynced?.();
      await fetchPreview();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || '执行新品自动定位同步失败';
      setError(String(msg));
      toast.error(String(msg));
    } finally {
      setExecuting(false);
    }
  }, [canExecute, executing, fetchPreview, onSynced]);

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
                新品自动定位与比例同步（干跑预览）
              </h3>
              <p className="text-[11px] text-muted-foreground m-0 mt-0.5">
                仅「已流转品牌」且有下单数量生效 · 新品自动设「新品 / 保留 / 首单比例」 · 新加色仅设「保留」 · 已有人工值绝不覆盖
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="关闭弹窗"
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
              <div className="text-[11px] text-muted-foreground">待设新品（款×国）</div>
              <div className="text-lg font-bold font-mono text-foreground mt-0.5">
                {summary ? summary.stylePositionCount : '—'}
              </div>
            </div>
            <div className="p-2.5 rounded-lg border border-border/80 bg-muted/20">
              <div className="text-[11px] text-muted-foreground">待设保留（款色×国）</div>
              <div className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                {summary ? summary.colorRetentionCount : '—'}
              </div>
            </div>
            <div className="p-2.5 rounded-lg border border-border/80 bg-muted/20">
              <div className="text-[11px] text-muted-foreground">待填新品比例（款色×国）</div>
              <div className="text-lg font-bold font-mono text-primary mt-0.5">
                {summary ? summary.allocationRatioCount : '—'}
              </div>
            </div>
            <div className="p-2.5 rounded-lg border border-border/80 bg-muted/20">
              <div className="text-[11px] text-muted-foreground">未建档 / 已跳过</div>
              <div className="text-lg font-bold font-mono text-muted-foreground mt-0.5">
                {summary ? `${summary.unresolvedColorCount} / ${summary.skippedCount}` : '—'}
              </div>
            </div>
          </div>

          {data?.lastRun && (
            <div className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-md bg-muted/30 border border-border/60 text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                上次正式同步：{new Date(data.lastRun.executedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })} · 操作人：{data.lastRun.operator}
              </span>
              <span className="font-mono">
                定位 {data.lastRun.styleRowsApplied} 行 / 比例 {data.lastRun.allocationRowsApplied} 行
              </span>
            </div>
          )}

          {/* 选项卡 */}
          <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { id: 'style', label: `款式定位 (${data?.plan.stylePositionActions.length ?? 0})` },
                  { id: 'color', label: `颜色保留 (${data?.plan.colorRetentionActions.length ?? 0})` },
                  { id: 'ratio', label: `新品比例 (${data?.plan.allocationRatioActions.length ?? 0})` },
                  { id: 'skipped', label: `跳过/未建档 (${data?.plan.skipped.length ?? 0})` },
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
              刷新预览
            </Button>
          </div>

          {/* 列表区 */}
          {loading ? (
            <div className="flex items-center justify-center py-12 text-xs text-muted-foreground gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>正在拉取云端新品下单表并比对定位与比例存量...</span>
            </div>
          ) : activeTab === 'style' ? (
            data?.plan.stylePositionActions.length ? (
              <div className="border border-border/80 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">款号</th>
                      <th className="text-left px-3 py-2 font-medium">国家</th>
                      <th className="text-right px-3 py-2 font-medium">首单总量</th>
                      <th className="text-left px-3 py-2 font-medium">目标定位</th>
                      <th className="text-left px-3 py-2 font-medium">写入方式</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {data.plan.stylePositionActions.map((item) => (
                      <tr key={`${item.spu}-${item.countryKey}`}>
                        <td className="px-3 py-1.5 font-mono font-semibold text-foreground">{item.spu}</td>
                        <td className="px-3 py-1.5">{item.countryName}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{item.totalOrderQty.toLocaleString()}</td>
                        <td className="px-3 py-1.5">
                          <Badge variant="secondary" className="text-[10px] h-4 px-1.5">{item.after}</Badge>
                        </td>
                        <td className="px-3 py-1.5 text-muted-foreground">
                          {item.mode === 'create' ? '新建款色行' : '补空更新已有行'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-center py-8 text-xs text-muted-foreground">暂无待设为「新品」的款式</div>
            )
          ) : activeTab === 'color' ? (
            data?.plan.colorRetentionActions.length ? (
              <div className="border border-border/80 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">款号 / 颜色</th>
                      <th className="text-left px-3 py-2 font-medium">国家</th>
                      <th className="text-left px-3 py-2 font-medium">来源类型</th>
                      <th className="text-right px-3 py-2 font-medium">下单数量</th>
                      <th className="text-left px-3 py-2 font-medium">目标产品定位</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {data.plan.colorRetentionActions.map((item) => (
                      <tr key={`${item.spu}-${item.color}-${item.countryKey}`}>
                        <td className="px-3 py-1.5 font-mono">
                          <span className="font-semibold text-foreground">{item.spu}</span>
                          <span className="text-muted-foreground"> / {item.color}</span>
                        </td>
                        <td className="px-3 py-1.5">{item.countryName}</td>
                        <td className="px-3 py-1.5">
                          <Badge variant="outline" className="text-[10px] h-4 px-1.5">
                            {item.orderType}
                          </Badge>
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">{item.orderQty.toLocaleString()}</td>
                        <td className="px-3 py-1.5">
                          <Badge variant="outline" className="text-[10px] h-4 px-1.5 bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800">
                            {item.after}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-center py-8 text-xs text-muted-foreground">暂无待设为「保留」的款色</div>
            )
          ) : activeTab === 'ratio' ? (
            data?.plan.allocationRatioActions.length ? (
              <div className="border border-border/80 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/40 text-muted-foreground">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">款号 / 颜色</th>
                      <th className="text-left px-3 py-2 font-medium">国家</th>
                      <th className="text-right px-3 py-2 font-medium">首单数量</th>
                      <th className="text-right px-3 py-2 font-medium">填入新品比例</th>
                      <th className="text-left px-3 py-2 font-medium">写入方式</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {data.plan.allocationRatioActions.map((item) => (
                      <tr key={`${item.spu}-${item.color}-${item.countryKey}`}>
                        <td className="px-3 py-1.5 font-mono">
                          <span className="font-semibold text-foreground">{item.spu}</span>
                          <span className="text-muted-foreground"> / {item.color}</span>
                        </td>
                        <td className="px-3 py-1.5">{item.countryName}</td>
                        <td className="px-3 py-1.5 text-right font-mono">{item.orderQty.toLocaleString()}</td>
                        <td className="px-3 py-1.5 text-right font-mono font-semibold text-primary">
                          {(item.ratio * 100).toFixed(2)}%
                        </td>
                        <td className="px-3 py-1.5 text-muted-foreground">
                          {item.mode === 'create' ? '新增款色行' : '补空更新该国列'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-center py-8 text-xs text-muted-foreground">暂无待自动填入的新品比例</div>
            )
          ) : data?.plan.skipped.length ? (
            <div className="border border-border/80 rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">款号 / 颜色 / SKU</th>
                    <th className="text-left px-3 py-2 font-medium">国家</th>
                    <th className="text-left px-3 py-2 font-medium">类型</th>
                    <th className="text-left px-3 py-2 font-medium">跳过说明</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {data.plan.skipped.slice(0, 200).map((item, idx) => (
                    <tr key={`${item.spu}-${item.color || ''}-${item.country || ''}-${item.reason}-${idx}`}>
                      <td className="px-3 py-1.5 font-mono">
                        {item.spu}
                        {item.color ? ` / ${item.color}` : ''}
                        {item.sku ? ` (${item.sku})` : ''}
                      </td>
                      <td className="px-3 py-1.5">{item.country || '—'}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">{item.orderType || '—'}</td>
                      <td className="px-3 py-1.5 text-muted-foreground">{item.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-center py-8 text-xs text-muted-foreground">暂无跳过或未建档项</div>
          )}
        </div>

        {/* 底部 */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-border bg-muted/20">
          <span className="text-[11px] text-muted-foreground">
            定时快照前会自动静默执行一次；每次正式写入均会记录到对应维护页的「修改历史」
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose} className="h-8 text-xs px-3">
              关闭
            </Button>
            {canExecute && (
              <Button
                size="sm"
                onClick={() => void handleRun()}
                disabled={loading || executing || !hasPendingWork}
                className="h-8 text-xs px-3.5 gap-1.5"
              >
                {executing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{executing ? '同步写入中...' : '立即执行同步'}</span>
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
