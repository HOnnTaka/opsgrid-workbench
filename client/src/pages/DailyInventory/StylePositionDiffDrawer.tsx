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

const renderCountryDiffCell = (
  countryName: string,
  data: { old: string | null; current: string | null; changed: boolean } | undefined,
  isColorType = false,
) => {
  if (!data) return null;
  const flag = COUNTRY_FLAG_MAP[countryName] || '';
  if (!data.changed) {
    return (
      <div className="flex min-w-0 items-center justify-between rounded border border-border/40 bg-muted/30 px-2 py-1 text-[11px] text-muted-foreground/75">
        <span className="text-[10px] font-medium text-slate-500">{flag} {countryName}</span>
        {isColorType ? (
          <span className="rounded bg-muted/60 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            {data.current || '保留'}
          </span>
        ) : (
          <PositionBadge tier={data.current || '未找到'} mini />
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
          {flag} {countryName}
        </span>
        {isEliminated && (
          <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">清0拦截</span>
        )}
      </div>
      <div className="flex items-center gap-1.5">
        {isColorType ? (
          <span className="rounded bg-background/80 px-1.5 py-0.5 text-[10px] text-muted-foreground line-through">
            {data.old || '保留'}
          </span>
        ) : (
          <PositionBadge tier={data.old || '未找到'} mini />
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
            {data.current || '保留'}
          </span>
        ) : (
          <PositionBadge tier={data.current || '未找到'} mini />
        )}
      </div>
    </div>
  );
};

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
    const access = useInventoryAccess('style-location');
    const autoOperator = access.userName || access.userId || '当前登录用户';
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
        title="款号定位与产品定位修改确认"
        titleId="style-position-diff-drawer-title"
        icon={FileCheck2}
        subtitle="核对修改差异，确认无误后保存并同步更新数据"
        badge={(
          <Badge variant="outline" className="border-primary/25 bg-primary/10 font-semibold text-primary">
            {diffs.length} 项修改待保存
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
            title="放弃当前所有修改并关闭抽屉"
          >
            <RotateCcw className="size-3.5" />
            清空草稿
          </Button>
        ) : undefined}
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
                  htmlFor="style-position-remark-input"
                  className="shrink-0 text-[11px] text-muted-foreground"
                >
                  变更批准备注
                </label>
                <Input
                  id="style-position-remark-input"
                  value={batchRemark}
                  onChange={(e) => setBatchRemark(e.target.value)}
                  placeholder="例如：依据企划会议定位更新"
                  className="aw-drawer-audit-remark aw-drawer-audit-remark--inline"
                />
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>取消</Button>
            <Button
              size="sm"
              onClick={handleSubmit}
              disabled={saving || diffs.length === 0}
              className="gap-1.5 font-semibold"
            >
              <Save className="size-3.5" />
              {saving
                ? requiresApproval ? '正在提交审批...' : '正在保存...'
                : requiresApproval
                  ? `确认并提交审批 (${diffs.length})`
                  : error
                    ? `重试保存 (${diffs.length})`
                    : `确认并保存 (${diffs.length})`}
            </Button>
          </>
        )}
      >
        <div className="shrink-0 grid grid-cols-2 gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs sm:grid-cols-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">涉及款数 (SPU)</span>
            <span className="flex items-center gap-1 font-mono text-sm font-bold text-foreground">
              <Layers className="size-3.5 text-primary" />
              {affectedSpuCount} 款
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">涉及款色 (SKC)</span>
            <span className="flex items-center gap-1 font-mono text-sm font-bold text-foreground">
              <Tags className="size-3.5 text-blue-600" />
              {affectedSkcCount} 色
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">单码微调 (SKU)</span>
            <span className="flex items-center gap-1 font-mono text-sm font-bold text-foreground">
              <SlidersHorizontal className="size-3.5 text-amber-500" />
              {skuOverrideCount} 项
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span
              className="text-muted-foreground"
              title="涉及款式或规格在部分/全部站点处于淘汰状态（仅淘汰站点建议返单清零，正常在售站点不受影响）"
            >
              包含淘汰站点
            </span>
            <span
              className="flex items-center gap-1 font-mono text-sm font-bold text-rose-600"
              title="涉及款式或规格在部分/全部站点处于淘汰状态（仅淘汰站点建议返单清零，正常在售站点不受影响）"
            >
              <ShieldAlert className="size-3.5 text-rose-600" />
              {totalEliminatedCount} 项
            </span>
          </div>
        </div>

        {error && (
          <Alert variant="destructive" className="shrink-0">
            <AlertTriangle className="size-4" />
            <AlertTitle>本次保存未完成</AlertTitle>
            <AlertDescription className="text-xs leading-relaxed">
              {error.includes('草稿已保留') ? error : `${error} 草稿已保留，可直接重试保存。`}
            </AlertDescription>
          </Alert>
        )}

        {diffs.length === 0 ? (
          <div className="shrink-0 flex flex-col items-center gap-2 py-16 text-center text-xs text-muted-foreground">
            <CheckCircle2 className="size-8 text-emerald-500/60" />
            <span>当前草稿区干净，没有待保存的定位修改。</span>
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
                        {group.category}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    包含 {group.diffs.length} 项修改 (款式定位 / 产品定位)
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
                              SPU 款式定位 (全款级联)
                            </span>
                          ) : isSkuType ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
                                单尺码 SKU 产品定位 · {diff.size || '单码'} ({diff.sku})
                              </span>
                              <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                                颜色: {diff.color}
                              </span>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full border border-indigo-500/25 bg-indigo-500/10 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                                款色产品定位: {diff.color}
                              </span>
                              <span className="rounded border border-border/50 bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground">
                                已级联同步该颜色下全部 {diff.skuCount || (diff.skuCodes ? diff.skuCodes.length : 1)} 个 SKU (底层按 SKU 存储)
                              </span>
                            </div>
                          )}

                          {diff.hasEliminated && (
                            <span className="flex items-center gap-1 rounded-full border border-rose-500/25 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-600">
                              <ShieldAlert className="size-3" />
                              包含淘汰站点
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
                              title={isSpuType ? '撤销该款定位修改' : isSkuType ? '撤销该SKU产品定位修改' : '撤销该颜色产品定位修改'}
                            >
                              <RotateCcw className="size-3" />
                              {isSpuType ? '撤销全款定位' : isSkuType ? '撤销此码定位' : '撤销此色定位'}
                            </button>
                          )}
                        </div>
                      </div>

                      {diff.productStatus?.changed && (
                        <div className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-xs">
                          <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                            <Sparkles className="size-3.5 text-amber-500" />
                            商品状态变更:
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-muted/60 px-2 py-0.5 text-[11px] text-muted-foreground line-through">
                              {diff.productStatus.old || '未设置'}
                            </span>
                            <ArrowRight className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                            <span
                              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                                diff.productStatus.current === '停售'
                                  ? 'border border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                  : 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {diff.productStatus.current || '在售 (未设置)'}
                            </span>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-5">
                        {renderCountryDiffCell('泰国', diff.thailand, isColorType || isSkuType)}
                        {renderCountryDiffCell('菲律宾', diff.philippines, isColorType || isSkuType)}
                        {renderCountryDiffCell('印度尼西亚', diff.indonesia, isColorType || isSkuType)}
                        {renderCountryDiffCell('马来西亚', diff.malaysia, isColorType || isSkuType)}
                        {renderCountryDiffCell('越南', diff.vietnam, isColorType || isSkuType)}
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
