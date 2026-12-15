import React, { memo, useState, useMemo, useCallback } from 'react';
import {
  FileCheck2,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Save,
  ShieldAlert,
  Tags,
  Layers,
  Sparkles,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { Alert, AlertTitle, AlertDescription } from '@client/src/components/ui/alert';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import { Input } from '@client/src/components/ui/input';
import { SpuCardImage } from './SpuCardImage';
import { PositionBadge } from './SkuCountryComparisonDrawer';
import {
  type StylePositionDiffItem,
  COUNTRY_FLAG_MAP,
} from './style-position-service';
import { useInventoryAccess } from '@client/src/hooks/use-inventory-access';
import { INVENTORY_ROLE_LABELS } from '@shared/inventory-access';
import { DiffDrawerShell } from './DiffDrawerShell';
import { MaintenanceSaveStatus } from './MaintenanceProgress';
import { ApprovalUserAvatar } from './ApprovalUserAvatar';
import { useLocale } from '@/i18n';

interface StylePositionDiffDrawerProps {
  savingRequestId?: string;
  open: boolean;
  onClose: () => void;
  diffs: StylePositionDiffItem[];
  onConfirmSave: (operator: string, batchRemark: string) => void;
  onRevertItem?: (key: string) => void;
  onClearAllDrafts?: () => void;
  saving?: boolean;
  error?: string;
  /** 运营角色提交：保存转为审批申请，审批通过后才实际生效 */
  requiresApproval?: boolean;
}

interface SpuDiffGroup {
  spu: string;
  image?: string | null;
  category?: string;
  diffs: StylePositionDiffItem[];
}

const CountryDiffCell = memo(function CountryDiffCell({
  countryName,
  data,
  isColorType = false,
}: {
  countryName: string;
  data: { old: string | null; current: string | null; changed: boolean } | undefined;
  isColorType?: boolean;
}) {
  const { t, tf, td, tc } = useLocale();
  if (!data) return null;
  const flag = COUNTRY_FLAG_MAP[countryName] || '';
  const countryLabel = tc(countryName);
  if (!data.changed) {
    return (
      <div className="flex min-w-0 items-center justify-between rounded border border-border/40 bg-muted/30 px-2 py-1 text-[11px] text-muted-foreground/75">
        <span className="text-[10px] font-medium text-slate-500">{flag} {countryLabel}</span>
        {isColorType ? (
          <span className="rounded bg-muted/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            {td(data.current || '保留')}
          </span>
        ) : (
          <PositionBadge
            tier={data.current || '未找到'}
            mini
            title={tf('定位: {tier}', 'Tier: {tier}', { tier: td(data.current || '未找到') })}
          />
        )}
      </div>
    );
  }

  const isEliminated = data.current === '淘汰';

  return (
    <div
      className={`flex min-w-0 flex-col gap-1 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
        isEliminated
          ? 'border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-200'
          : 'border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-100'
      }`}
    >
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          {flag} {countryLabel}
        </span>
        {isEliminated && (
          <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
            {t('清0拦截', 'Zero-Out')}
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        {isColorType ? (
          <span className="rounded bg-background/80 px-1.5 py-0.5 text-[10px] text-muted-foreground line-through">
            {td(data.old || '保留')}
          </span>
        ) : (
          <PositionBadge
            tier={data.old || '未找到'}
            mini
            title={tf('定位: {tier}', 'Tier: {tier}', { tier: td(data.old || '未找到') })}
          />
        )}
        <ArrowRight className="size-3 shrink-0 text-muted-foreground/60" />
        {isColorType ? (
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
              isEliminated
                ? 'border border-rose-500/30 bg-rose-500/20 text-rose-700 dark:text-rose-300'
                : 'border border-emerald-500/30 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {td(data.current || '保留')}
          </span>
        ) : (
          <PositionBadge
            tier={data.current || '未找到'}
            mini
            title={tf('定位: {tier}', 'Tier: {tier}', { tier: td(data.current || '未找到') })}
          />
        )}
      </div>
    </div>
  );
});

export const StylePositionDiffDrawer: React.FC<StylePositionDiffDrawerProps> = memo(
  ({
    open,
    onClose,
    diffs,
    onConfirmSave,
    onRevertItem,
    onClearAllDrafts,
    saving = false,
    error = '',
    savingRequestId,
    requiresApproval = false,
  }) => {
    const { t, tf, td, tr } = useLocale();
    const access = useInventoryAccess('style-location');
    const autoOperator = access.userName || access.userId || t('当前登录用户', 'Current User');
    const [batchRemark, setBatchRemark] = useState('');

    const spuGroups = useMemo<SpuDiffGroup[]>(() => {
      if (!open) return [];
      const map = new Map<string, SpuDiffGroup>();
      diffs.forEach((diff) => {
        let group = map.get(diff.spu);
        if (!group) {
          group = {
            spu: diff.spu,
            image: diff.image,
            category: diff.category,
            diffs: [],
          };
          map.set(diff.spu, group);
        }
        if (!group.image && diff.image) group.image = diff.image;
        group.diffs.push(diff);
      });
      return Array.from(map.values());
    }, [open, diffs]);

    const affectedSpuCount = spuGroups.length;

    const affectedSkcCount = useMemo(() => {
      if (!open) return 0;
      const skcKeys = new Set<string>();
      diffs.forEach((d) => {
        if (d.type === 'color' || d.type === 'sku') {
          const pureColor = (d.color || '').split(' · ')[0] || d.color;
          if (pureColor) {
            skcKeys.add(`${d.spu}|${pureColor}`);
          }
        }
      });
      return skcKeys.size;
    }, [open, diffs]);

    const skuOverrideCount = useMemo(
      () => (open ? diffs.filter((d) => d.type === 'sku').length : 0),
      [open, diffs],
    );
    const totalEliminatedCount = useMemo(
      () => (open ? diffs.filter((d) => d.hasEliminated).length : 0),
      [open, diffs],
    );

    const handleSubmit = useCallback(() => {
      onConfirmSave(autoOperator, batchRemark);
    }, [onConfirmSave, autoOperator, batchRemark]);

    const handleClearAll = useCallback(() => {
      onClearAllDrafts?.();
      onClose();
    }, [onClearAllDrafts, onClose]);

    return (
      <DiffDrawerShell
        open={open}
        onClose={onClose}
        title={t('款号定位与产品定位修改确认', 'Confirm Style & Color Positioning Changes')}
        titleId="style-position-diff-drawer-title"
        icon={FileCheck2}
        subtitle={t('核对修改差异，确认无误后保存并同步更新数据', 'Review positioning diffs before saving and syncing updates')}
        badge={(
          <Badge variant="outline" className="border-primary/25 bg-primary/10 font-semibold text-primary">
            {tf('{count} 项修改待保存', '{count} pending change(s)', { count: diffs.length })}
          </Badge>
        )}
        saving={saving}
        saveStatus={saving && !requiresApproval && <MaintenanceSaveStatus domain="style-location" requestId={savingRequestId} />}
        onSubmitShortcut={() => {
          if (diffs.length > 0) handleSubmit();
        }}
        headerActions={onClearAllDrafts && diffs.length > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleClearAll}
            disabled={saving}
            className="h-8 gap-1 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            title={t('放弃当前所有修改并关闭抽屉', 'Discard all pending changes and close drawer')}
          >
            <RotateCcw className="size-3.5" />
            {t('清空草稿', 'Clear Drafts')}
          </Button>
        ) : undefined}
        footer={(
          <>
            <div className="aw-drawer-audit-fields">
              <div
                className="aw-drawer-audit-operator"
                title={tf('操作人标识（自动获取）：{operator}', 'Operator (auto-detected): {operator}', { operator: autoOperator })}
              >
                <span className="sr-only">{t('操作人标识（自动获取）', 'Operator (auto-detected)')}</span>
                <ApprovalUserAvatar
                  userId={access.userId}
                  userName={access.userName}
                  size={18}
                />
                <span className="min-w-0 truncate">{autoOperator}</span>
                {access.role && (
                  <span className="ml-auto shrink-0 rounded border border-border/60 bg-background/80 px-1.5 py-0.5 text-[10px] text-muted-foreground">
                    {tr(INVENTORY_ROLE_LABELS[access.role])}
                  </span>
                )}
              </div>
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <label
                  htmlFor="style-position-remark-input"
                  className="shrink-0 text-[11px] text-muted-foreground"
                >
                  {t('变更批准备注', 'Batch Remark')}
                </label>
                <Input
                  id="style-position-remark-input"
                  value={batchRemark}
                  onChange={(e) => setBatchRemark(e.target.value)}
                  placeholder={t('例如：依据企划会议定位更新', 'e.g., Updated per merchandising review')}
                  className="aw-drawer-audit-remark aw-drawer-audit-remark--inline"
                />
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>{t('取消', 'Cancel')}</Button>
            <Button
              size="sm"
              onClick={handleSubmit}
              disabled={saving || diffs.length === 0}
              className="gap-1.5 font-semibold"
            >
              <Save className="size-3.5" />
              {saving
                ? requiresApproval ? t('正在提交审批...', 'Submitting...') : t('正在保存...', 'Saving...')
                : requiresApproval
                  ? tf('确认并提交审批 ({count})', 'Submit Approval ({count})', { count: diffs.length })
                  : error
                    ? tf('重试保存 ({count})', 'Retry Save ({count})', { count: diffs.length })
                    : tf('确认并保存 ({count})', 'Confirm & Save ({count})', { count: diffs.length })}
            </Button>
          </>
        )}
      >
        <div className="shrink-0 grid grid-cols-2 gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs sm:grid-cols-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">{t('涉及款数 (SPU)', 'Affected Styles (SPU)')}</span>
            <span className="flex items-center gap-1 font-mono text-sm font-bold text-foreground">
              <Layers className="size-3.5 text-primary" />
              {tf('{count} 款', '{count} styles', { count: affectedSpuCount })}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">{t('涉及款色 (SKC)', 'Affected Colors (SKC)')}</span>
            <span className="flex items-center gap-1 font-mono text-sm font-bold text-foreground">
              <Tags className="size-3.5 text-blue-600" />
              {tf('{count} 色', '{count} colors', { count: affectedSkcCount })}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">{t('单码微调 (SKU)', 'SKU Overrides')}</span>
            <span className="flex items-center gap-1 font-mono text-sm font-bold text-foreground">
              <SlidersHorizontal className="size-3.5 text-amber-500" />
              {tf('{count} 项', '{count} items', { count: skuOverrideCount })}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span
              className="text-muted-foreground"
              title={t(
                '涉及款式或规格在部分/全部站点处于淘汰状态（仅淘汰站点建议返单清零，正常在售站点不受影响）',
                'Styles or SKUs marked Obsolete in some/all markets (replenishment suggestions are zeroed only for Obsolete markets)',
              )}
            >
              {t('包含淘汰站点', 'Has Obsolete')}
            </span>
            <span
              className="flex items-center gap-1 font-mono text-sm font-bold text-rose-600"
              title={t(
                '涉及款式或规格在部分/全部站点处于淘汰状态（仅淘汰站点建议返单清零，正常在售站点不受影响）',
                'Styles or SKUs marked Obsolete in some/all markets (replenishment suggestions are zeroed only for Obsolete markets)',
              )}
            >
              <ShieldAlert className="size-3.5 text-rose-600" />
              {tf('{count} 项', '{count} items', { count: totalEliminatedCount })}
            </span>
          </div>
        </div>

        {error && (
          <Alert variant="destructive" className="shrink-0">
            <AlertTriangle className="size-4" />
            <AlertTitle>{t('本次保存未完成', 'Save Failed')}</AlertTitle>
            <AlertDescription className="text-xs leading-relaxed">
              {error.includes('草稿已保留')
                ? td(error)
                : tf('{err} 草稿已保留，可直接重试保存。', '{err} Drafts are preserved; you can retry saving.', { err: td(error) })}
            </AlertDescription>
          </Alert>
        )}

        {diffs.length === 0 ? (
          <div className="shrink-0 flex flex-col items-center gap-2 py-16 text-center text-xs text-muted-foreground">
            <CheckCircle2 className="size-8 text-emerald-500/60" />
            <span>{t('当前草稿区干净，没有待保存的定位修改。', 'No pending positioning changes in drafts.')}</span>
          </div>
        ) : (
          spuGroups.map((group) => (
            <div key={group.spu} className="shrink-0 overflow-hidden rounded-xl border border-border bg-card/80">
              <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-3 py-2">
                {group.image ? (
                  <span className="size-8 shrink-0 rounded border border-border bg-background overflow-hidden inline-block">
                    <SpuCardImage
                      src={group.image}
                      alt={group.spu}
                      size="thumb"
                      className="w-full h-full object-cover"
                    />
                  </span>
                ) : (
                  <div className="flex size-8 shrink-0 items-center justify-center rounded border border-border bg-muted text-[10px] font-mono text-muted-foreground">
                    SPU
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-foreground">{group.spu}</span>
                    {group.category && (
                      <span className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground">
                        {group.category.split(' · ').map((part) => td(part)).join(' · ')}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {tf('包含 {count} 项修改 (款式定位 / 产品定位)', '{count} change(s) (Style Tier / Color Status)', {
                      count: group.diffs.length,
                    })}
                  </span>
                </div>
              </div>

              <div className="space-y-2 divide-y divide-border/50 p-2">
                {group.diffs.map((diff) => {
                  const isSpuType = diff.type === 'spu';
                  const isColorType = diff.type === 'color';
                  const isSkuType = diff.type === 'sku';
                  const rowImage = diff.image || group.image || '';

                  return (
                    <div key={diff.key} className="flex flex-col gap-2 rounded-lg border border-border/50 bg-background/70 px-2.5 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {isSpuType ? (
                            <span className="rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
                              {t('SPU 款式定位 (全款级联)', 'Style Tier (SPU-wide)')}
                            </span>
                          ) : isSkuType ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                                {tf('单尺码 SKU 产品定位 · {size} ({sku})', 'SKU Size Status · {size} ({sku})', {
                                  size: diff.size ? td(diff.size) : t('单码', 'Size'),
                                  sku: diff.sku ?? '',
                                })}
                              </span>
                              <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                                {tf('颜色: {color}', 'Color: {color}', { color: td(diff.color) })}
                              </span>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                                {tf('款色产品定位: {color}', 'Color Status: {color}', { color: td(diff.color) })}
                              </span>
                              <span className="rounded border border-border/50 bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground">
                                {tf('已级联同步该颜色下全部 {count} 个 SKU (底层按 SKU 存储)', 'Cascades to all {count} SKU(s) under this color', {
                                  count: diff.skuCount || (diff.skuCodes ? diff.skuCodes.length : 1),
                                })}
                              </span>
                            </div>
                          )}

                          {diff.hasEliminated && (
                            <span className="flex items-center gap-1 rounded-full border border-rose-500/25 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-600">
                              <ShieldAlert className="size-3" />
                              {t('包含淘汰站点', 'Has Obsolete')}
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {rowImage && (
                            <span className="size-8 shrink-0 rounded border border-border bg-background overflow-hidden inline-block">
                              <SpuCardImage
                                src={rowImage}
                                alt={`${group.spu} ${diff.color}`}
                                size="thumb"
                                className="w-full h-full object-cover"
                              />
                            </span>
                          )}
                          {onRevertItem && (
                            <button
                              type="button"
                              onClick={() => onRevertItem(diff.key)}
                              disabled={saving}
                              className="flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
                              title={
                                isSpuType
                                  ? t('撤销该款定位修改', 'Revert style tier change')
                                  : isSkuType
                                    ? t('撤销该SKU产品定位修改', 'Revert SKU status change')
                                    : t('撤销该颜色产品定位修改', 'Revert color status change')
                              }
                            >
                              <RotateCcw className="size-3" />
                              {isSpuType
                                ? t('撤销全款定位', 'Revert Style')
                                : isSkuType
                                  ? t('撤销此码定位', 'Revert Size')
                                  : t('撤销此色定位', 'Revert Color')}
                            </button>
                          )}
                        </div>
                      </div>

                      {diff.productStatus?.changed && (
                        <div className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-xs">
                          <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                            <Sparkles className="size-3.5 text-amber-500" />
                            {t('商品状态变更:', 'Product Status:')}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground line-through">
                              {diff.productStatus.old ? td(diff.productStatus.old) : t('未设置', 'Unset')}
                            </span>
                            <ArrowRight className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                            <span
                              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                                diff.productStatus.current === '停售'
                                  ? 'border border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                  : 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {diff.productStatus.current ? td(diff.productStatus.current) : t('在售 (未设置)', 'On Sale (Unset)')}
                            </span>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-5">
                        <CountryDiffCell countryName="泰国" data={diff.thailand} isColorType={isColorType || isSkuType} />
                        <CountryDiffCell countryName="菲律宾" data={diff.philippines} isColorType={isColorType || isSkuType} />
                        <CountryDiffCell countryName="印度尼西亚" data={diff.indonesia} isColorType={isColorType || isSkuType} />
                        <CountryDiffCell countryName="马来西亚" data={diff.malaysia} isColorType={isColorType || isSkuType} />
                        <CountryDiffCell countryName="越南" data={diff.vietnam} isColorType={isColorType || isSkuType} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </DiffDrawerShell>
    );
  },
);

StylePositionDiffDrawer.displayName = 'StylePositionDiffDrawer';
export default StylePositionDiffDrawer;
