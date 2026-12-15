import React, { memo, useState, useMemo, useCallback } from 'react';
import {
  FileCheck2,
  AlertTriangle,
  CheckCircle2,
  Save,
  TrendingUp,
  TrendingDown,
  Calendar,
  RotateCcw,
} from 'lucide-react';
import { Alert, AlertTitle, AlertDescription } from '@client/src/components/ui/alert';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import { Input } from '@client/src/components/ui/input';
import { SpuCardImage } from './SpuCardImage';
import { useInventoryAccess } from '@client/src/hooks/use-inventory-access';
import { INVENTORY_ROLE_LABELS } from '@shared/inventory-access';
import { DiffDrawerShell } from './DiffDrawerShell';
import { MaintenanceSaveStatus } from './MaintenanceProgress';
import { ApprovalUserAvatar } from './ApprovalUserAvatar';
import type { TargetDiffItem, TargetPositionDiffItem } from './target-monthly-service';
import type { PositionTier } from './style-position-service';

interface TargetDiffDrawerProps {
  open: boolean;
  onClose: () => void;
  diffs: TargetDiffItem[];
  positionDiffs?: TargetPositionDiffItem[];
  countryFilter?: string;
  /** 款号 -> 鞋图 URL，用于明细行展示 */
  spuImages?: Record<string, string | null>;
  onConfirmSave: (operator: string, batchRemark: string) => void;
  /** 撤销单条目标草稿（key 为 spu|country|month） */
  onRevertItem?: (key: string) => void;
  onReviewItem?: (key: string, current: number | null) => void;
  /** 撤销单条款式定位草稿（key 为 spu|country） */
  onRevertPositionItem?: (key: string) => void;
  onReviewPositionItem?: (key: string, current: PositionTier) => void;
  saving?: boolean;
  error?: string;
  savingDomain?: 'style-location' | 'target' | null;
  savingRequestId?: string;
  /** 运营角色提交：保存转为审批申请，审批通过后才实际生效 */
  requiresApproval?: boolean;
}

export const TargetDiffDrawer: React.FC<TargetDiffDrawerProps> = memo(({
  open,
  onClose,
  diffs,
  positionDiffs = [],
  countryFilter,
  spuImages,
  onConfirmSave,
  onRevertItem,
  onReviewItem,
  onRevertPositionItem,
  onReviewPositionItem,
  saving = false,
  error = '',
  savingDomain,
  savingRequestId,
  requiresApproval = false,
}) => {
  const access = useInventoryAccess('target');
  const autoOperator = access.userName || access.userId || '当前登录用户';
  const [batchRemark, setBatchRemark] = useState('');

  const totalChanges = diffs.length + positionDiffs.length;
  const affectedSpuCount = useMemo(
    () => new Set([...diffs.map((d) => d.spu), ...positionDiffs.map((p) => p.spu)]).size,
    [diffs, positionDiffs],
  );
  const affectedMonthsCount = useMemo(() => new Set(diffs.map((d) => d.month)).size, [diffs]);
  const totalVolumeDelta = useMemo(() => diffs.reduce((sum, d) => sum + d.diffSales, 0), [diffs]);
  const reviewPending =
    diffs.some((diff) => diff.needsReview) || positionDiffs.some((diff) => diff.needsReview);

  const handleSubmit = useCallback(() => {
    if (!reviewPending && totalChanges > 0) onConfirmSave(autoOperator, batchRemark);
  }, [onConfirmSave, autoOperator, batchRemark, reviewPending, totalChanges]);

  const renderImage = (spu: string) => {
    const src = spuImages?.[spu] || spuImages?.[spu.toUpperCase()] || '';
    if (!src) {
      return (
        <div className="flex size-9 shrink-0 items-center justify-center rounded border border-border bg-muted text-[9px] font-mono text-muted-foreground">
          SPU
        </div>
      );
    }
    return (
      <span className="size-9 shrink-0 rounded border border-border bg-background overflow-hidden inline-block">
        <SpuCardImage
          src={src}
          alt={spu}
          size="thumb"
          className="w-full h-full object-cover"
        />
      </span>
    );
  };

  return (
    <DiffDrawerShell
      open={open}
      onClose={onClose}
      title="目标与定位保存前差异核对清单"
      titleId="target-diff-drawer-title"
      icon={FileCheck2}
      subtitle="请核对即将写入云端数据表与业务数据库的款式定位及月度企划/预测目标"
      badge={(
        <Badge variant="outline" className="text-[11px] font-normal">
          {countryFilter && countryFilter !== 'all' ? countryFilter : '全部站点'} · {totalChanges} 项变动
        </Badge>
      )}
      saving={saving}
      saveStatus={savingDomain && <MaintenanceSaveStatus key={savingDomain} domain={savingDomain} requestId={savingRequestId} />}
      onSubmitShortcut={() => {
        if (totalChanges > 0 && autoOperator.trim()) handleSubmit();
      }}
      footer={(
        <>
          <div className="aw-drawer-audit-fields">
            <div
              className="aw-drawer-audit-operator"
              title={`操作人标识（自动获取）：${autoOperator}`}
            >
              <span className="sr-only">操作人标识（自动获取）</span>
              <ApprovalUserAvatar
                userId={access.userId}
                userName={access.userName}
                size={18}
              />
              <span className="min-w-0 truncate">{autoOperator}</span>
              {access.role && (
                <span className="ml-auto shrink-0 rounded border border-border/60 bg-background/80 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  {INVENTORY_ROLE_LABELS[access.role]}
                </span>
              )}
            </div>
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <label
                htmlFor="target-remark-input"
                className="shrink-0 text-[11px] text-muted-foreground"
              >
                本次保存策略备注
              </label>
              <Input
                id="target-remark-input"
                value={batchRemark}
                onChange={(e) => setBatchRemark(e.target.value)}
                placeholder="如：8.17 旺季目标上调 / 算法自动推导填充"
                className="aw-drawer-audit-remark aw-drawer-audit-remark--inline"
              />
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>返回修改</Button>
          <Button
            size="sm"
            onClick={handleSubmit}
            disabled={saving || reviewPending || !autoOperator.trim() || totalChanges === 0}
            className="gap-1.5 font-semibold"
          >
            <Save className="size-3.5" />
            {saving
              ? requiresApproval ? '正在提交审批...' : '正在保存...'
              : requiresApproval ? `确认并提交审批 (${totalChanges} 项)` : error ? `重试保存 (${totalChanges} 项)` : `确认并保存 (${totalChanges} 项)`}
          </Button>
        </>
      )}
    >
      <div className="grid grid-cols-3 gap-3">
        <div className="flex items-center justify-between rounded-md border border-border bg-card p-3">
          <div>
            <div className="text-[11px] text-muted-foreground">涉及款号 / 月份</div>
            <div className="mt-0.5 text-sm font-semibold text-foreground">{affectedSpuCount} 款 · {affectedMonthsCount} 个月</div>
          </div>
          <Calendar className="size-4 text-muted-foreground" />
        </div>
        <div className="flex items-center justify-between rounded-md border border-border bg-card p-3">
          <div>
            <div className="text-[11px] text-muted-foreground">变更项目数</div>
            <div className="mt-0.5 text-sm font-semibold text-foreground">{totalChanges} 项记录</div>
          </div>
          <CheckCircle2 className="size-4 text-primary" />
        </div>
        <div className="flex items-center justify-between rounded-md border border-border bg-card p-3">
          <div>
            <div className="text-[11px] text-muted-foreground">净变动销量总量</div>
            <div className={`mt-0.5 flex items-center gap-1 font-mono text-sm font-semibold ${totalVolumeDelta >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
              {totalVolumeDelta >= 0 ? `+${totalVolumeDelta.toLocaleString()}` : totalVolumeDelta.toLocaleString()} 件
            </div>
          </div>
          {totalVolumeDelta >= 0
            ? <TrendingUp className="size-4 text-emerald-600 dark:text-emerald-400" />
            : <TrendingDown className="size-4 text-rose-600 dark:text-rose-400" />}
        </div>
      </div>

      {error && (
        <Alert variant="destructive" className="shrink-0">
          <AlertTriangle className="size-4" />
          <AlertTitle>本次保存未完成</AlertTitle>
          <AlertDescription>
            {error.includes('草稿已保留') ? error : `${error} 草稿已保留，可直接重试本次提交。`}
          </AlertDescription>
        </Alert>
      )}
      {reviewPending && <p role="status" className="text-sm text-muted-foreground">部分旧草稿的原值已变化或缺失。请核对表中的当前值后，逐条确认再保存。</p>}
      {positionDiffs.length > 0 && (
        <div className="shrink-0 overflow-hidden rounded-md border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border bg-muted px-3.5 py-2 text-xs font-semibold text-foreground">
            <span>待保存款式定位明细 ({positionDiffs.length} 项)</span>
            <span className="text-[11px] font-normal text-muted-foreground">
              涉及款号: {new Set(positionDiffs.map((p) => p.spu)).size} 个
            </span>
          </div>
          <div className="overflow-auto">
            <table className="w-full border-collapse text-left text-xs" style={{ tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: '170px' }} />
                <col style={{ width: '96px' }} />
                <col style={{ width: '110px' }} />
                <col style={{ width: '110px' }} />
                {onRevertPositionItem && <col style={{ width: '80px' }} />}
              </colgroup>
              <thead>
                <tr className="sticky top-0 border-b border-border bg-muted font-medium text-muted-foreground">
                  <th className="px-3 py-2">款号</th>
                  <th className="px-3 py-2">销售国家</th>
                  <th className="px-3 py-2">修改前定位</th>
                  <th className="px-3 py-2">修改后定位</th>
                  {onRevertPositionItem && <th className="px-3 py-2 text-right">操作</th>}
                </tr>
              </thead>
              <tbody>
                {positionDiffs.map((p) => (
                  <tr key={p.key} className="border-b border-border/50 transition-colors hover:bg-muted/40">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        {renderImage(p.spu)}
                        <div className="truncate font-semibold text-foreground">{p.spu}</div>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[11px]">{p.country}</span>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {p.oldTier === '未找到' ? '未定位' : p.oldTier}
                      {p.needsReview && onReviewPositionItem && (
                        <button
                          type="button"
                          className="block text-primary underline"
                          onClick={() => onReviewPositionItem(p.key, p.oldTier)}
                        >
                          确认当前值
                        </button>
                      )}
                    </td>
                    <td className="px-3 py-2 font-semibold text-foreground">
                      {p.newTier === '未找到' ? '未定位' : p.newTier}
                    </td>
                    {onRevertPositionItem && (
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => onRevertPositionItem(p.key)}
                          disabled={saving}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
                          title={`撤销 ${p.spu} ${p.country} 的定位修改`}
                        >
                          <RotateCcw className="size-3" />
                          撤销
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {diffs.length > 0 && (
      <div className="shrink-0 overflow-hidden rounded-md border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border bg-muted px-3.5 py-2 text-xs font-semibold text-foreground">
          <span>待保存目标明细 ({diffs.length} 项)</span>
          <span className="text-[11px] font-normal text-muted-foreground">涉及款号: {affectedSpuCount} 个</span>
        </div>
        <div className="overflow-auto">
          <table className="w-full border-collapse text-left text-xs" style={{ tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: '170px' }} />
              <col style={{ width: '86px' }} />
              <col style={{ width: '84px' }} />
              <col style={{ width: '92px' }} />
              <col style={{ width: '146px' }} />
              {onRevertItem && <col style={{ width: '80px' }} />}
            </colgroup>
            <thead>
              <tr className="sticky top-0 border-b border-border bg-muted font-medium text-muted-foreground">
                <th className="px-3 py-2">款号</th>
                <th className="px-3 py-2">销售国家</th>
                <th className="px-3 py-2">目标月份</th>
                <th className="px-3 py-2">修改前目标</th>
                <th className="px-3 py-2">修改后目标 (增减)</th>
                {onRevertItem && <th className="px-3 py-2 text-right">操作</th>}
              </tr>
            </thead>
            <tbody>
              {diffs.map((d) => {
                const isIncrease = d.diffSales > 0;
                const isDecrease = d.diffSales < 0;
                return (
                  <tr key={d.key} className="border-b border-border/50 transition-colors hover:bg-muted/40">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        {renderImage(d.spu)}
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-foreground">{d.spu}</div>
                          {d.remark && <div className="truncate text-[10px] text-muted-foreground">{d.remark}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[11px]">{d.country}</span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">{d.month}</td>
                    <td className="px-3 py-2 font-mono text-muted-foreground">
                      {d.oldSales !== null ? d.oldSales.toLocaleString() : '未设目标'}
                      {d.needsReview && onReviewItem && (
                        <button type="button" className="block text-primary underline" onClick={() => onReviewItem(d.key, d.oldSales)}>确认当前值</button>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-foreground">
                          {d.newSales !== null ? d.newSales.toLocaleString() : '清空'}
                        </span>
                        {isIncrease && (
                          <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                            (+{d.diffSales.toLocaleString()}{d.percentChange !== null ? ` ${d.percentChange}%` : ''})
                          </span>
                        )}
                        {isDecrease && (
                          <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                            ({d.diffSales.toLocaleString()}{d.percentChange !== null ? ` ${d.percentChange}%` : ''})
                          </span>
                        )}
                      </div>
                    </td>
                    {onRevertItem && (
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => onRevertItem(d.key)}
                          disabled={saving}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
                          title={`撤销 ${d.spu} ${d.country} ${d.month} 的目标修改`}
                        >
                          <RotateCcw className="size-3" />
                          撤销
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}
    </DiffDrawerShell>
  );
});

TargetDiffDrawer.displayName = 'TargetDiffDrawer';
export default TargetDiffDrawer;
