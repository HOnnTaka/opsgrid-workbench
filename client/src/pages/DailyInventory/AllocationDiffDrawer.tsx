import React, { memo, useState, useMemo, useEffect, useCallback } from 'react';
import { FileCheck2, AlertTriangle, CheckCircle2, Save, Database, Table2, RotateCcw } from 'lucide-react';
import { useLocale } from '@/i18n';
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
  const { t, tf, td, tc } = useLocale();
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
      title={positionDiffs.length > 0 && colorDiffs.length === 0 ? t('确认款色定位修改', 'Confirm Style/Color Positioning Changes') : t('确认比例与定位变更', 'Confirm Ratio & Positioning Changes')}
      titleId="allocation-diff-drawer-title"
      icon={FileCheck2}
      subtitle={requiresApproval ? t('提交管理员复核，通过后同步保存。', 'Submit for admin review; saved and synced upon approval.') : t('提交后同步保存到数据库和多维表，两端完成后提示成功。', 'Saves to database & cloud sheet; success shown after both complete.')}
      badge={<Badge variant="outline" className="text-[11px] font-normal">{tf('{count} 项变更', '{count} changes', { count: totalChanges })}</Badge>}
      saving={saving}
      saveStatus={saving && !requiresApproval && savingDomain === 'style-location'
        ? <MaintenanceSaveStatus key={savingDomain} domain="style-location" requestId={savingRequestId} />
        : undefined}
      onSubmitShortcut={() => {
        if (canSubmit) handleSubmit();
      }}
      footer={(
        <>
          <p className="mr-auto text-xs text-muted-foreground">{saving ? t('正在保存，请稍候…', 'Saving, please wait…') : t('保存后于下一次快照计算生效', 'Takes effect on the next snapshot update')}</p>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>{t('返回编辑', 'Back to Edit')}</Button>
          <Button size="sm" onClick={handleSubmit}
            disabled={!canSubmit}>
            {saving ? <Spinner aria-label={t('正在保存', 'Saving')} /> : <Save data-icon="inline-start" />}
            {saving ? t('正在提交…', 'Submitting…') : requiresApproval ? t('确认提交审批', 'Submit Approval') : error ? t('重试保存到两端', 'Retry Save to Both') : t('确认保存到两端', 'Save to Both')}
          </Button>
        </>
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{tc(country)}</Badge>
        {colorDiffs.length > 0 && <Badge variant="secondary">{tf('{count} 个国家款号', '{count} site-styles', { count: affectedGroups.length })}</Badge>}
        {colorDiffs.length > 0 && <Badge variant="secondary">{tf('{count} 个款色比例', '{count} style-color ratios', { count: colorDiffs.length })}</Badge>}
        {positionDiffs.length > 0 && <Badge variant="secondary">{tf('{count} 项定位调整', '{count} positioning edits', { count: positionDiffs.length })}</Badge>}
      </div>
      {diffs.length > 0 && (
        <Alert variant={unbalancedGroups.length ? 'destructive' : 'default'}>
          <AlertTitle className="flex items-center gap-2">{unbalancedGroups.length ? <AlertTriangle className="size-4" /> : <CheckCircle2 className="size-4" />}{unbalancedGroups.length ? t('请先完成款内配平', 'Balance style ratios first') : t('款内合计校验通过', 'Style totals balanced')}</AlertTitle>
          <AlertDescription>{unbalancedGroups.length ? unbalancedGroups.map((group) => `${tc(group.country)} ${group.spu} (${(group.totalFinalRatio * 100).toFixed(2)}%)`).join(t('、', ', ')) : t('已核对涉及款号的比例合计。', 'Verified ratio totals for all affected styles.')}</AlertDescription>
        </Alert>
      )}
      {blockedReason && <Alert variant="destructive"><AlertDescription>{td(blockedReason)}</AlertDescription></Alert>}
      {!requiresApproval && <div className="grid grid-cols-2 gap-3 rounded-md border border-border bg-muted/30 p-3 text-xs" role="status" aria-live="polite">
        <div className="flex items-center gap-2"><Database className="size-4 text-muted-foreground" /><div>{t('数据库', 'Database')}<div className="mt-1 text-muted-foreground">{saving ? t('等待事务提交', 'Committing transaction') : t('随本次提交保存', 'Saved on submit')}</div></div></div>
        <div className="flex items-center gap-2"><Table2 className="size-4 text-muted-foreground" /><div>{t('多维表', 'Cloud Sheet')}<div className="mt-1 text-muted-foreground">{saving ? t('保存并回读核验中', 'Saving & verifying readback') : t('随本次提交同步', 'Synced on submit')}</div></div></div>
      </div>}
      {error && (
        <Alert variant="destructive" className="shrink-0">
          <AlertTriangle className="size-4" />
          <AlertTitle>{t('本次保存未完成', 'Save incomplete')}</AlertTitle>
          <AlertDescription>
            {error.includes('草稿已保留') || /draft.*(kept|preserved|retained)/i.test(error)
              ? td(error)
              : tf('{error} 草稿已保留，可重试本次提交。', '{error} Draft preserved; please retry.', { error: td(error) })}
          </AlertDescription>
        </Alert>
      )}
      {reviewPending && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('部分旧定位草稿的原值已变化，请核对当前定位后逐条确认再保存。', 'Original values changed for some positioning drafts. Review and confirm each item before saving.')}
        </p>
      )}
      {colorDiffs.length > 0 && (
        <div className="shrink-0 overflow-auto rounded-md border border-border">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted text-muted-foreground"><tr>
              <th className="p-2">{t('国家 / 款号', 'Site / Style')}</th><th className="p-2">{t('颜色', 'Color')}</th><th className="p-2 text-right">{t('修改前', 'Before')}</th><th className="p-2 text-right">{t('修改后', 'After')}</th><th className="p-2 text-right">{t('变动', 'Delta')}</th>
              {onRevertItem && <th className="p-2 text-right">{t('操作', 'Action')}</th>}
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
                        <div className="text-[11px] text-muted-foreground">{tc(row.country)}</div>
                        <div className="truncate font-mono text-foreground">{row.spu}</div>
                      </div>
                    </div>
                  </td>
                  <td className="p-2">{td(row.color)}</td>
                  <td className="p-2 text-right font-mono">{row.colorBaseline?.confirmedRatio === null ? t('未确认', 'Unconfirmed') : `${(row.oldRatio * 100).toFixed(2)}%`}</td>
                  <td className="p-2 text-right font-mono font-semibold">{(row.newRatio * 100).toFixed(2)}%</td>
                  <td className="p-2 text-right font-mono text-primary">{row.colorBaseline?.confirmedRatio === null ? '—' : `${row.diffRatio > 0 ? '+' : ''}${(row.diffRatio * 100).toFixed(2)}%`}</td>
                  {onRevertItem && (
                    <td className="p-2 text-right">
                      <button
                        type="button"
                        onClick={() => onRevertItem({ country: row.country, spu: row.spu, color: row.color })}
                        disabled={saving}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
                        title={tf('撤销 {country} {spu} {color} 的比例修改', 'Revert ratio edit for {country} {spu} {color}', { country: tc(row.country), spu: row.spu, color: row.color })}
                      >
                        <RotateCcw className="size-3" />
                        {t('撤销', 'Revert')}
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
                <th className="p-2">{t('国家 / 款号', 'Site / Style')}</th>
                <th className="p-2">{t('类型', 'Scope')}</th>
                <th className="p-2">{t('颜色', 'Color')}</th>
                <th className="p-2 text-center">{t('修改前', 'Before')}</th>
                <th className="p-2 text-center">{t('修改后', 'After')}</th>
                {onRevertPositionItem && <th className="p-2 text-right">{t('操作', 'Action')}</th>}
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
                          <div className="text-[11px] text-muted-foreground">{tc(row.country)}</div>
                          <div className="truncate font-mono text-foreground">{row.spu}</div>
                        </div>
                      </div>
                    </td>
                    <td className="p-2 text-muted-foreground">{row.kind === 'spu' ? t('款级定位', 'Style Tier') : t('颜色定位', 'Color Status')}</td>
                    <td className="p-2">{row.kind === 'spu' ? t('全款', 'All Colors') : row.color ? td(row.color) : '-'}</td>
                    <td className="p-2 text-center font-mono text-muted-foreground">
                      <span>{row.oldValue === '未找到' ? '-' : td(row.oldValue)}</span>
                      {row.needsReview && onReviewPositionItem && (
                        <button
                          type="button"
                          onClick={() => onReviewPositionItem(row)}
                          disabled={saving}
                          className="mt-0.5 block w-full text-center text-[11px] text-primary underline disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {t('确认当前值', 'Confirm Current')}
                        </button>
                      )}
                    </td>
                    <td className="p-2 text-center font-mono font-semibold text-primary">{td(row.newValue)}</td>
                    {onRevertPositionItem && (
                      <td className="p-2 text-right">
                        <button
                          type="button"
                          onClick={() => onRevertPositionItem(row)}
                          disabled={saving}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
                          title={t('撤销此定位修改', 'Revert this positioning edit')}
                        >
                          <RotateCcw className="size-3" />
                          {t('撤销', 'Revert')}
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
          <span>{t('操作人：', 'Operator: ')}</span>
          <ApprovalUserAvatar
            userId={access.userId}
            userName={access.userName}
            size={18}
          />
          <span className="font-medium text-foreground">{access.userName || access.userId || t('正在核验登录身份', 'Verifying identity...')}</span>
          <span>{t('（系统记录）', '(System Log)')}</span>
        </div>
        <label htmlFor="allocation-remark-input" className="text-xs">{t('修改原因 / 策略说明', 'Reason / Strategy Note')}</label>
        <Input id="allocation-remark-input" value={batchRemark} disabled={saving} onChange={(event) => setBatchRemark(event.target.value)} placeholder={t('例如：新品主推色调整', 'e.g., Hero color adjustment for new arrival')} />
      </div>
    </DiffDrawerShell>
  );
});
AllocationDiffDrawer.displayName = 'AllocationDiffDrawer';
export default AllocationDiffDrawer;
