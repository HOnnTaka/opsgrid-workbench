import React, { memo, useState, useMemo, useEffect, useCallback } from 'react';
import { FileCheck2, AlertTriangle, CheckCircle2, Save, Database, Table2, RotateCcw } from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import { Input } from '@client/src/components/ui/input';
import { Alert, AlertTitle, AlertDescription } from '@client/src/components/ui/alert';
import { Spinner } from '@client/src/components/ui/spinner';
import { SpuCardImage } from './SpuCardImage';
import type { DecisionCountryName, SpuAllocationGroup } from '@shared/daily-inventory-v2';
import { isPositionObsolete, type AllocationDiffItem } from './allocation-config-service';
import { aggregateColorAllocationDiffs } from './allocation-maintenance';
import { useInventoryAccess } from '@client/src/hooks/use-inventory-access';
import { DiffDrawerShell } from './DiffDrawerShell';
import { MaintenanceSaveStatus } from './MaintenanceProgress';
import { ApprovalUserAvatar } from './ApprovalUserAvatar';

export interface AllocationPositionDiffItem {
  key: string;
  kind: 'spu' | 'color';
  country: DecisionCountryName;
  spu: string;
  color?: string;
  oldValue: string;
  newValue: string;
  needsReview?: boolean;
}

interface AllocationDiffDrawerProps {
  open: boolean;
  onClose: () => void;
  diffs: AllocationDiffItem[];
  positionDiffs?: AllocationPositionDiffItem[];
  groups: SpuAllocationGroup[];
  country: string;
  onConfirmSave: (operator: string, batchRemark: string) => void;
  /** 按国家 + 款号 + 颜色撤销该款色的全部比例草稿 */
  onRevertItem?: (item: { country: string; spu: string; color: string }) => void;
  onRevertPositionItem?: (item: AllocationPositionDiffItem) => void;
  onReviewPositionItem?: (item: AllocationPositionDiffItem) => void;
  resolveImage?: (params: { spu: string; color?: string }) => string | null;
  saving?: boolean;
  error?: string;
  savingDomain?: 'style-location' | 'allocation' | null;
  savingRequestId?: string;
  blockedReason?: string;
  requiresApproval?: boolean;
}

export const AllocationDiffDrawer: React.FC<AllocationDiffDrawerProps> = memo(({
  open, onClose, diffs, positionDiffs = [], groups, country, onConfirmSave, onRevertItem, onRevertPositionItem, onReviewPositionItem, resolveImage, saving = false, error = '', savingDomain, savingRequestId, blockedReason, requiresApproval = false,
}) => {
  const access = useInventoryAccess('allocation');
  const [batchRemark, setBatchRemark] = useState('');
  const colorDiffs = useMemo(() => aggregateColorAllocationDiffs(diffs, groups), [diffs, groups]);
  const affectedGroups = useMemo(() => groups.filter((group) =>
    diffs.some((diff) => diff.country === group.country && diff.spu === group.spu),
  ), [diffs, groups]);
  const { groupIndex, spuFallbackIndex } = useMemo(() => {
    const byCountrySpu = new Map<string, SpuAllocationGroup>();
    const bySpu = new Map<string, SpuAllocationGroup>();
    groups.forEach((group) => {
      const spuKey = group.spu.trim().toUpperCase();
      byCountrySpu.set(`${group.country}|${spuKey}`, group);
      if (!bySpu.has(spuKey) || (!bySpu.get(spuKey)?.image && group.image)) {
        bySpu.set(spuKey, group);
      }
    });
    return { groupIndex: byCountrySpu, spuFallbackIndex: bySpu };
  }, [groups]);
  const resolveDiffImage = useCallback(
    (rowCountry: string, spu: string, color?: string): string => {
      const spuKey = spu.trim().toUpperCase();
      const group = groupIndex.get(`${rowCountry}|${spuKey}`) || spuFallbackIndex.get(spuKey);
      if (color) {
        const exactColor = group?.skus.find((sku) => (sku.color || '默认色') === color && sku.colorImage)?.colorImage;
        if (exactColor) return exactColor;
        const indexedColor = resolveImage?.({ spu, color });
        if (indexedColor) return indexedColor;
        return group?.image || '';
      }
      return (
        group?.image ||
        resolveImage?.({ spu }) ||
        ''
      );
    },
    [groupIndex, spuFallbackIndex, resolveImage],
  );
  const isGroupObsolete = (group: SpuAllocationGroup) =>
    group.isAllObsolete || isPositionObsolete(group.spuPosition) || isPositionObsolete(group.productPosition);
  const unbalancedGroups = affectedGroups.filter((group) => !group.isBalanced && !isGroupObsolete(group));
  const reviewPending = positionDiffs.some((item) => item.needsReview);
  const totalChanges = colorDiffs.length + positionDiffs.length;
  const canSubmit = !saving && !reviewPending && !blockedReason && (diffs.length > 0 || positionDiffs.length > 0) && unbalancedGroups.length === 0 && !access.isReadOnly && Boolean(access.userId);
  useEffect(() => {
    if (!open) setBatchRemark('');
  }, [open]);

  const operator = access.userName || access.userId || '';
  const handleSubmit = useCallback(() => {
    onConfirmSave(operator, batchRemark.trim());
  }, [onConfirmSave, operator, batchRemark]);

  return (
    <DiffDrawerShell
      open={open}
      onClose={onClose}
      title={positionDiffs.length > 0 && colorDiffs.length === 0 ? '确认款色定位修改' : '确认比例与定位变更'}
      titleId="allocation-diff-drawer-title"
      icon={FileCheck2}
      subtitle={requiresApproval ? '提交管理员复核，通过后同步保存。' : '提交后同步保存到数据库和多维表，两端完成后提示成功。'}
      badge={<Badge variant="outline" className="text-[11px] font-normal">{totalChanges} 项变更</Badge>}
      saving={saving}
      saveStatus={saving && !requiresApproval && savingDomain === 'style-location'
        ? <MaintenanceSaveStatus key={savingDomain} domain="style-location" requestId={savingRequestId} />
        : undefined}
      onSubmitShortcut={() => {
        if (canSubmit) handleSubmit();
      }}
      footer={(
        <>
          <p className="mr-auto text-xs text-muted-foreground">{saving ? '正在保存，请稍候…' : '保存后于下一次快照计算生效'}</p>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>返回编辑</Button>
          <Button size="sm" onClick={handleSubmit}
            disabled={!canSubmit}>
            {saving ? <Spinner aria-label="正在保存" /> : <Save data-icon="inline-start" />}
            {saving ? '正在提交…' : requiresApproval ? '确认提交审批' : error ? '重试保存到两端' : '确认保存到两端'}
          </Button>
        </>
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{country}</Badge>
        {colorDiffs.length > 0 && <Badge variant="secondary">{affectedGroups.length} 个国家款号</Badge>}
        {colorDiffs.length > 0 && <Badge variant="secondary">{colorDiffs.length} 个款色比例</Badge>}
        {positionDiffs.length > 0 && <Badge variant="secondary">{positionDiffs.length} 项定位调整</Badge>}
      </div>
      {diffs.length > 0 && (
        <Alert variant={unbalancedGroups.length ? 'destructive' : 'default'}>
          <AlertTitle className="flex items-center gap-2">{unbalancedGroups.length ? <AlertTriangle className="size-4" /> : <CheckCircle2 className="size-4" />}{unbalancedGroups.length ? '请先完成款内配平' : '款内合计校验通过'}</AlertTitle>
          <AlertDescription>{unbalancedGroups.length ? unbalancedGroups.map((group) => `${group.country} ${group.spu}（${(group.totalFinalRatio * 100).toFixed(2)}%）`).join('、') : '已核对涉及款号的比例合计。'}</AlertDescription>
        </Alert>
      )}
      {blockedReason && <Alert variant="destructive"><AlertDescription>{blockedReason}</AlertDescription></Alert>}
      {!requiresApproval && <div className="grid grid-cols-2 gap-3 rounded-md border border-border bg-muted/30 p-3 text-xs" role="status" aria-live="polite">
        <div className="flex items-center gap-2"><Database className="size-4 text-muted-foreground" /><div>数据库<div className="mt-1 text-muted-foreground">{saving ? '等待事务提交' : '随本次提交保存'}</div></div></div>
        <div className="flex items-center gap-2"><Table2 className="size-4 text-muted-foreground" /><div>多维表<div className="mt-1 text-muted-foreground">{saving ? '保存并回读核验中' : '随本次提交同步'}</div></div></div>
      </div>}
      {error && (
        <Alert variant="destructive" className="shrink-0">
          <AlertTriangle className="size-4" />
          <AlertTitle>本次保存未完成</AlertTitle>
          <AlertDescription>
            {error.includes('草稿已保留') ? error : `${error} 草稿已保留，可重试本次提交。`}
          </AlertDescription>
        </Alert>
      )}
      {reviewPending && (
        <p role="status" className="text-sm text-muted-foreground">
          部分旧定位草稿的原值已变化，请核对当前定位后逐条确认再保存。
        </p>
      )}
      {colorDiffs.length > 0 && (
        <div className="shrink-0 overflow-auto rounded-md border border-border">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted text-muted-foreground"><tr>
              <th className="p-2">国家 / 款号</th><th className="p-2">颜色</th><th className="p-2 text-right">修改前</th><th className="p-2 text-right">修改后</th><th className="p-2 text-right">变动</th>
              {onRevertItem && <th className="p-2 text-right">操作</th>}
            </tr></thead>
            <tbody>{colorDiffs.map((row) => {
              const colorImage = resolveDiffImage(row.country, row.spu, row.color);
              return (
                <tr key={row.key} className="border-t border-border/50 hover:bg-muted/30">
                  <td className="p-2">
                    <div className="flex items-center gap-2">
                      {colorImage ? (
                        <span className="size-9 shrink-0 rounded border border-border bg-background overflow-hidden inline-block">
                          <SpuCardImage
                            src={colorImage}
                            alt={row.spu}
                            size="thumb"
                            className="w-full h-full object-cover"
                          />
                        </span>
                      ) : (
                        <div className="flex size-9 shrink-0 items-center justify-center rounded border border-border bg-muted text-[9px] font-mono text-muted-foreground">
                          SPU
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-[11px] text-muted-foreground">{row.country}</div>
                        <div className="truncate font-mono text-foreground">{row.spu}</div>
                      </div>
                    </div>
                  </td>
                  <td className="p-2">{row.color}</td>
                  <td className="p-2 text-right font-mono">{row.colorBaseline?.confirmedRatio === null ? '未确认' : `${(row.oldRatio * 100).toFixed(2)}%`}</td>
                  <td className="p-2 text-right font-mono font-semibold">{(row.newRatio * 100).toFixed(2)}%</td>
                  <td className="p-2 text-right font-mono text-primary">{row.colorBaseline?.confirmedRatio === null ? '—' : `${row.diffRatio > 0 ? '+' : ''}${(row.diffRatio * 100).toFixed(2)}%`}</td>
                  {onRevertItem && (
                    <td className="p-2 text-right">
                      <button
                        type="button"
                        onClick={() => onRevertItem({ country: row.country, spu: row.spu, color: row.color })}
                        disabled={saving}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
                        title={`撤销 ${row.country} ${row.spu} ${row.color} 的比例修改`}
                      >
                        <RotateCcw className="size-3" />
                        撤销
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
      {positionDiffs.length > 0 && (
        <div className="shrink-0 overflow-auto rounded-md border border-border">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                <th className="p-2">国家 / 款号</th>
                <th className="p-2">类型</th>
                <th className="p-2">颜色</th>
                <th className="p-2 text-center">修改前</th>
                <th className="p-2 text-center">修改后</th>
                {onRevertPositionItem && <th className="p-2 text-right">操作</th>}
              </tr>
            </thead>
            <tbody>
              {positionDiffs.map((row) => {
                const positionImage = resolveDiffImage(
                  row.country,
                  row.spu,
                  row.kind === 'color' ? row.color : undefined,
                );
                return (
                  <tr key={row.key} className="border-t border-border/50 hover:bg-muted/30">
                    <td className="p-2">
                      <div className="flex items-center gap-2">
                        {positionImage ? (
                          <span className="size-9 shrink-0 rounded border border-border bg-background overflow-hidden inline-block">
                            <SpuCardImage
                              src={positionImage}
                              alt={row.kind === 'color' && row.color ? `${row.spu} ${row.color}` : row.spu}
                              size="thumb"
                              className="w-full h-full object-cover"
                            />
                          </span>
                        ) : (
                          <div className="flex size-9 shrink-0 items-center justify-center rounded border border-border bg-muted text-[9px] font-mono text-muted-foreground">
                            SPU
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-[11px] text-muted-foreground">{row.country}</div>
                          <div className="truncate font-mono text-foreground">{row.spu}</div>
                        </div>
                      </div>
                    </td>
                    <td className="p-2 text-muted-foreground">{row.kind === 'spu' ? '款级定位' : '颜色定位'}</td>
                    <td className="p-2">{row.kind === 'spu' ? '全款' : row.color || '-'}</td>
                    <td className="p-2 text-center font-mono text-muted-foreground">
                      <span>{row.oldValue === '未找到' ? '-' : row.oldValue}</span>
                      {row.needsReview && onReviewPositionItem && (
                        <button
                          type="button"
                          onClick={() => onReviewPositionItem(row)}
                          disabled={saving}
                          className="mt-0.5 block w-full text-center text-[11px] text-primary underline disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          确认当前值
                        </button>
                      )}
                    </td>
                    <td className="p-2 text-center font-mono font-semibold text-primary">{row.newValue}</td>
                    {onRevertPositionItem && (
                      <td className="p-2 text-right">
                        <button
                          type="button"
                          onClick={() => onRevertPositionItem(row)}
                          disabled={saving}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
                          title="撤销此定位修改"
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
      )}
      <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/30 p-3">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span>操作人：</span>
          <ApprovalUserAvatar
            userId={access.userId}
            userName={access.userName}
            size={18}
          />
          <span className="font-medium text-foreground">{access.userName || access.userId || '正在核验登录身份'}</span>
          <span>（系统记录）</span>
        </div>
        <label htmlFor="allocation-remark-input" className="text-xs">修改原因 / 策略说明</label>
        <Input id="allocation-remark-input" value={batchRemark} disabled={saving} onChange={(event) => setBatchRemark(event.target.value)} placeholder="例如：新品主推色调整" />
      </div>
    </DiffDrawerShell>
  );
});
AllocationDiffDrawer.displayName = 'AllocationDiffDrawer';
export default AllocationDiffDrawer;
