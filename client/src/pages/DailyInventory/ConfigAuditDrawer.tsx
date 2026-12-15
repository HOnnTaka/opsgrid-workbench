import React, { memo, useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  History,
  X,
  Search,
  Download,
  Trash2,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
  Clock,
  Loader2,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Tags,
  FileText,
  Package,
} from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import { SpuCardImage } from './SpuCardImage';
import {
  CountryFilterPopover,
  SimpleSelectFilterPopover,
} from '../../components/business-ui/SpuFilterPopovers';
import { logger } from '@/platform-kit/logger';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import type { ConfigAuditLogEntry } from '@shared/daily-inventory-v2';
import type { QueryInventoryAuditLogsOutput } from '@shared/api.interface';
import { normalizeCountryName } from '@shared/color-size-allocation';
import {
  resolveDisplaySkcCode,
  type DisplaySkcCodeResult,
} from '@shared/style-code-format';
import {
  buildSizeCurveAuditSnapshot,
  classifySizeCurveAuditAction,
  computeSizeCurveRatioDiffs,
  hasSizeCurveMetaChange,
} from '@shared/size-curve-sync-model';
import {
  formatAuditTimestamp,
  formatConfigChangeRatio,
  formatShanghaiDate,
} from './config-change-service';
export { formatAuditTimestamp };
import {
  getAuditLogs,
  clearAuditLogs,
  exportAuditLogsToCsv,
} from './allocation-config-service';
import { toast } from 'sonner';
import { tStatic, tdStatic, tfStatic, useLocale } from '@/i18n';
import { parseActorIdentity } from '@/lib/user-id';
import { ApprovalUserAvatar, ApprovalUserName } from './ApprovalUserAvatar';

interface ConfigAuditDrawerProps {
  open: boolean;
  onClose: () => void;
  defaultDomain?: ConfigAuditLogEntry['domain'] | 'all';
  defaultCountry?: string;
  title?: string;
  /** 解析单条变更对应的鞋图；未提供时不展示图片槽位，保持原有纯文本布局 */
  resolveStyleImage?: (log: EnrichedConfigAuditLogEntry) => string | null | undefined;
  /** 解析单条变更对应的款色编码（SKC，如 COL26302002-A01）；用于展示与色码搜索 */
  resolveSkcCode?: (log: EnrichedConfigAuditLogEntry) => DisplaySkcCodeResult | null | undefined;
  /** 点击缩略图放大预览 */
  onPreviewImage?: (imageUrl: string, title: string) => void;
  /** 缩略图悬停预览 */
  onImageHover?: (event: React.MouseEvent<HTMLElement>, imageUrl: string, title: string) => void;
  onImageHoverEnd?: () => void;
}

export type EnrichedConfigAuditLogEntry = ConfigAuditLogEntry & {
  rawDetails?: Record<string, unknown>;
  color?: string;
  batchId?: string;
  action?: string;
};

const COUNTRY_CONFIGS = [
  { key: 'thailand', name: '泰国', flag: '🇹🇭' },
  { key: 'philippines', name: '菲律宾', flag: '🇵🇭' },
  { key: 'indonesia', name: '印度尼西亚', flag: '🇮🇩' },
  { key: 'malaysia', name: '马来西亚', flag: '🇲🇾' },
  { key: 'vietnam', name: '越南', flag: '🇻🇳' },
] as const;

const AUDIT_FIELD_EN: Record<string, string> = {
  月度目标: 'Monthly Target',
  月度目标销量: 'Monthly Target Sales',
  款色确认比例: 'Color Confirmed Ratio',
  '旧 SKU 迁移历史': 'Legacy SKU History',
  历史人工覆盖比例: 'Legacy Manual Ratio',
  人工覆盖比例: 'Manual Override Ratio',
  SKU返单分摊: 'SKU Allocation Ratio',
  单SKU定位: 'Single-SKU Tier',
  单SKU产品定位: 'Single-SKU Color Status',
  款色产品定位: 'Style-Color Status',
  SPU款式定位: 'SPU Style Tier',
  计算配置: 'Calculation Config',
  配置参数: 'Config Parameter',
  '款式/产品定位': 'Style / Color Positioning',
  月度销售目标调整: 'Monthly sales target adjustment',
  款色定位配置保存: 'Saved style/color positioning',
  计算参数配置保存: 'Saved calculation parameters',
  批量分摊配置保存: 'Saved batch allocation config',
  人工覆盖比例变更: 'Manual override ratio update',
  恢复主表日均动销自动算: 'Reverted to daily sales auto-ratio',
  款色确认比例变更历史审计: 'Color Confirmed Ratio Audit History',
  配置变更审计与修改历史: 'Config Audit & Change History',
  设为默认: 'Set Default',
  未设置: 'Unset',
  已清除: 'Cleared',
  自动: 'Auto',
  恢复自动: 'Reset to Auto',
  配置项: 'Config Item',
};

function translateAuditText(
  val: string | null | undefined,
  isEn: boolean,
  tdFn: (s: string) => string,
): string {
  if (!val) return '';
  if (!isEn) return val;
  const trimmed = val.trim();
  if (AUDIT_FIELD_EN[trimmed]) return AUDIT_FIELD_EN[trimmed];
  const monthSalesMatch = trimmed.match(/^(.+?)\s+目标销量$/);
  if (monthSalesMatch) {
    return `${monthSalesMatch[1]} Target Sales`;
  }
  const pcsMatch = trimmed.match(/^([\d,]+)\s*件$/);
  if (pcsMatch) {
    return `${pcsMatch[1]} pcs`;
  }
  const curveSummaryMatch = trimmed.match(/^(启用|停用)(\s*\|\s*(.+))?$/);
  if (curveSummaryMatch) {
    const statusEn = curveSummaryMatch[1] === '启用' ? 'Enabled' : 'Disabled';
    if (!curveSummaryMatch[3]) return statusEn;
    const sizesEn = curveSummaryMatch[3]
      .replace(/(\d+(?:\.\d+)?W?)码:/g, 'Size $1:')
      .replace(/均码:/g, 'One Size:');
    return `${statusEn} | ${sizesEn}`;
  }
  const tplActionMatch = trimmed.match(/^(.+?)\s*·\s*(.+)$/);
  if (tplActionMatch) {
    const left = tdFn(tplActionMatch[1]);
    const right = AUDIT_FIELD_EN[tplActionMatch[2]] ?? tdFn(tplActionMatch[2]);
    return `${left} · ${right}`;
  }
  return tdFn(trimmed);
}

function AuditOperatorChip({
  operator,
  nameClassName,
}: {
  operator: string;
  nameClassName?: string;
}) {
  const { t, td } = useLocale();
  const identity = parseActorIdentity(operator, t('系统操作人', 'System Operator'));
  return (
    <div className="flex items-center gap-1.5 min-w-0" title={operator || t('系统操作人', 'System Operator')}>
      <ApprovalUserAvatar
        userId={identity.userId}
        userName={identity.userName}
        size={18}
        system={identity.isSystem}
      />
      <ApprovalUserName
        userId={identity.userId}
        userName={identity.userName}
        fallback={identity.displayName}
        className={nameClassName || 'font-semibold text-foreground text-xs truncate'}
      />
      {identity.tag && (
        <Badge
          variant="outline"
          className="text-[10px] h-4 px-1.5 font-normal bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800"
        >
          {td(identity.tag)}
        </Badge>
      )}
    </div>
  );
}

interface ParsedCountryDiff {
  key: string;
  name: string;
  flag: string;
  oldTier: string;
  newTier: string;
  changed: boolean;
}

type StylePositionScope = 'spu' | 'color' | 'sku';

const MISSING_POSITION_VALUES = new Set(['', '-', '/', '未找到', '未标注', '无', '未设置']);

function isEffectiveColor(color: unknown): color is string {
  if (typeof color !== 'string') return false;
  const trimmed = color.trim();
  return Boolean(trimmed) && trimmed !== '款式定位 (全款)';
}

function normalizeSpuPositionDisplay(val: unknown): string {
  if (val === undefined || val === null) return '未设置';
  const trimmed = String(val).trim();
  if (MISSING_POSITION_VALUES.has(trimmed)) return '未设置';
  return trimmed;
}

function normalizeProductPositionDisplay(val: unknown): string {
  if (val === undefined || val === null) return '无';
  const trimmed = String(val).trim();
  if (MISSING_POSITION_VALUES.has(trimmed)) return '无';
  return trimmed;
}

function normalizeProductStatusDisplay(val: unknown): string {
  if (val === undefined || val === null) return '在售';
  const trimmed = String(val).trim();
  if (!trimmed || trimmed === '-') return '在售';
  return trimmed;
}

function resolveStylePositionScope(
  rawDetails?: Record<string, unknown> | null,
  meta?: { spu?: string | null; sku?: string | null; color?: string | null; remark?: string | null },
): StylePositionScope {
  const explicitType = rawDetails?.type;
  if (explicitType === 'spu' || explicitType === 'color' || explicitType === 'sku') {
    return explicitType;
  }

  const sku =
    (typeof rawDetails?.sku === 'string' ? rawDetails.sku : null) ||
    (typeof rawDetails?.skuCode === 'string' ? rawDetails.skuCode : null) ||
    meta?.sku ||
    null;
  const spu = (typeof rawDetails?.spu === 'string' ? rawDetails.spu : null) || meta?.spu || null;
  const remark =
    (typeof rawDetails?.remark === 'string' ? rawDetails.remark : null) || meta?.remark || '';
  const color =
    (typeof rawDetails?.color === 'string' ? rawDetails.color : null) || meta?.color || '';

  if ((sku && sku.trim()) || remark.includes('单SKU') || (spu && spu.includes('-'))) {
    return 'sku';
  }
  if (remark.includes('产品定位')) {
    return 'color';
  }
  if (remark.includes('SPU款式定位') || remark.includes('款式定位')) {
    return 'spu';
  }

  const rawOld = (rawDetails?.oldPositions || {}) as Record<string, unknown>;
  const rawNew = (rawDetails?.newPositions || {}) as Record<string, unknown>;
  let skuChanged = false;
  let spuChanged = false;
  for (const c of COUNTRY_CONFIGS) {
    if (String(rawOld[`${c.key}Sku`] ?? '').trim() !== String(rawNew[`${c.key}Sku`] ?? '').trim()) {
      skuChanged = true;
    }
    if (String(rawOld[`${c.key}Spu`] ?? '').trim() !== String(rawNew[`${c.key}Spu`] ?? '').trim()) {
      spuChanged = true;
    }
  }
  if (skuChanged && !spuChanged) return 'color';
  if (spuChanged && !skuChanged) return 'spu';

  return isEffectiveColor(color) ? 'color' : 'spu';
}

function parsePositionDiffs(
  oldVal: string | number | null | undefined,
  newVal: string | number | null | undefined,
  rawDetails?: Record<string, unknown> | null,
  meta?: { spu?: string | null; sku?: string | null; color?: string | null; remark?: string | null; action?: string },
): {
  scope: StylePositionScope;
  changedItems: ParsedCountryDiff[];
  unchangedItems: ParsedCountryDiff[];
  hasAnySetting: boolean;
  statusDiff: { old: string; new: string } | null;
} {
  const scope = resolveStylePositionScope(rawDetails, meta);
  const isProductScope = scope === 'color' || scope === 'sku';
  const normalizer = isProductScope ? normalizeProductPositionDisplay : normalizeSpuPositionDisplay;
  const emptySentinel = isProductScope ? '无' : '未设置';

  const rawOld = (rawDetails?.oldPositions || {}) as Record<string, unknown>;
  const rawNew = (rawDetails?.newPositions || {}) as Record<string, unknown>;
  const hasScopedFields = [...Object.keys(rawOld), ...Object.keys(rawNew)].some(
    (k) => k.endsWith('Sku') || k.endsWith('Spu'),
  );

  const getTierFromObjOrStr = (
    key: string,
    obj: Record<string, unknown>,
    strVal: string,
  ): string => {
    let rawField: unknown;
    if (isProductScope) {
      rawField = hasScopedFields ? obj[`${key}Sku`] : obj[key];
    } else {
      rawField = obj[`${key}Spu`] !== undefined ? obj[`${key}Spu`] : obj[key];
    }
    if (rawField !== undefined && rawField !== null) {
      return normalizer(rawField);
    }
    if (strVal) {
      const cnName =
        key === 'thailand'
          ? '泰国'
          : key === 'philippines'
            ? '菲律宾'
            : key === 'indonesia'
              ? '印尼|印度尼西亚'
              : key === 'malaysia'
                ? '马来西亚'
                : '越南';
      const reg = new RegExp(`(?:${key}|${cnName})\\s*[:：]?\\s*([^,，;；\\s]+)`, 'i');
      const m = strVal.match(reg);
      if (m && m[1]) {
        return normalizer(m[1]);
      }
    }
    return emptySentinel;
  };

  const oldStr = typeof oldVal === 'string' ? oldVal : '';
  const newStr = typeof newVal === 'string' ? newVal : '';

  let allItems: ParsedCountryDiff[] = COUNTRY_CONFIGS.map((c) => {
    const oldTier = getTierFromObjOrStr(c.key, rawOld, oldStr);
    const newTier = getTierFromObjOrStr(c.key, rawNew, newStr);
    return {
      key: c.key,
      name: c.name,
      flag: c.flag,
      oldTier,
      newTier,
      changed: oldTier !== newTier,
    };
  });

  // 兼容旧版 insert_style_location：新增色级定位曾因回退同款其他颜色导致 oldPositions.*Sku 被误填为与 newPositions.*Sku 相同
  const action =
    (typeof rawDetails?.action === 'string' ? rawDetails.action : null) || meta?.action;
  if (
    action === 'insert_style_location' &&
    isProductScope &&
    allItems.every((i) => !i.changed) &&
    allItems.some((i) => i.newTier !== emptySentinel)
  ) {
    allItems = allItems.map((i) =>
      i.newTier !== emptySentinel ? { ...i, oldTier: emptySentinel, changed: true } : i,
    );
  }

  const changedItems = allItems.filter((i) => i.changed);
  const unchangedItems = allItems.filter(
    (i) => !i.changed && (i.newTier !== emptySentinel || i.oldTier !== emptySentinel),
  );
  const hasAnySetting = allItems.some(
    (i) => i.newTier !== emptySentinel || i.oldTier !== emptySentinel,
  );

  let statusDiff: { old: string; new: string } | null = null;
  if (rawDetails && ('oldProductStatus' in rawDetails || 'newProductStatus' in rawDetails)) {
    const oldStatus = normalizeProductStatusDisplay(rawDetails.oldProductStatus);
    const newStatus = normalizeProductStatusDisplay(rawDetails.newProductStatus);
    if (oldStatus !== newStatus) {
      statusDiff = { old: oldStatus, new: newStatus };
    }
  }

  return { scope, changedItems, unchangedItems, hasAnySetting, statusDiff };
}

const PositionTag: React.FC<{
  tier: string;
  isOld?: boolean;
}> = ({ tier, isOld = false }) => {
  const { t, td } = useLocale();
  const isEliminated = tier === '淘汰';
  const isRetained = tier === '保留';
  const isNone = tier === '无';
  const isUnset = tier === '未设置' || tier === '-' || !tier;
  const label = isUnset ? t('未设置', 'Unset') : td(tier);

  if (isOld) {
    return (
      <span
        className={`px-1.5 py-0.5 rounded text-[11px] font-mono line-through ${
          isEliminated
            ? 'text-rose-500/80 bg-rose-50/60 dark:bg-rose-950/30 dark:text-rose-400'
            : isRetained
              ? 'text-emerald-600/80 bg-emerald-50/60 dark:bg-emerald-950/30 dark:text-emerald-400'
              : 'text-muted-foreground/70 bg-muted/40'
        }`}
      >
        {label}
      </span>
    );
  }

  if (isEliminated) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800 shadow-2xs">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
        {td('淘汰')}
      </span>
    );
  }

  if (isRetained) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 shadow-2xs">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
        {td('保留')}
      </span>
    );
  }

  if (isNone) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-muted/60 text-muted-foreground border border-border/60">
        {td('无')}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-muted/60 text-muted-foreground border border-border/60">
      {label}
    </span>
  );
};

const StylePositionDiffViewer: React.FC<{
  oldVal: string | number | null;
  newVal: string | number | null;
  rawDetails?: Record<string, unknown> | null;
  meta?: { spu?: string | null; sku?: string | null; color?: string | null; remark?: string | null; action?: string };
}> = ({ oldVal, newVal, rawDetails, meta }) => {
  const { t, tc, td } = useLocale();
  const { changedItems, unchangedItems, hasAnySetting, statusDiff } = useMemo(
    () => parsePositionDiffs(oldVal, newVal, rawDetails, meta),
    [oldVal, newVal, rawDetails, meta?.spu, meta?.sku, meta?.color, meta?.remark, meta?.action],
  );

  if (!hasAnySetting && !statusDiff) {
    return (
      <div className="text-xs text-muted-foreground/75 py-1 px-2 rounded bg-muted/20 border border-border/40 font-mono">
        {t('暂无国家定位明细', 'No country positioning details')}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1 w-full">
      {statusDiff && (
        <div className="flex items-center justify-between px-2 py-1 rounded-md bg-amber-500/10 border border-amber-500/20 shadow-2xs text-xs">
          <span className="font-semibold text-foreground">{t('商品状态', 'Product Status')}</span>
          <div className="flex items-center gap-1.5">
            <span className="px-1.5 py-0.5 rounded text-[11px] font-mono line-through text-muted-foreground/80 bg-muted/40">
              {td(statusDiff.old)}
            </span>
            <ArrowRight className="w-3 h-3 text-muted-foreground/60 shrink-0" />
            <span
              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold border shadow-2xs ${
                statusDiff.new === '停售'
                  ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
              }`}
            >
              {td(statusDiff.new)}
            </span>
          </div>
        </div>
      )}

      {changedItems.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
          {changedItems.map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between px-2 py-1 rounded-md bg-background/90 border border-border/80 shadow-2xs"
            >
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-xs leading-none">{item.flag}</span>
                <span className="text-[11px] font-semibold text-foreground">
                  {tc(item.name)}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <PositionTag tier={item.oldTier} isOld />
                <ArrowRight className="w-3 h-3 text-muted-foreground/60 shrink-0" />
                <PositionTag tier={item.newTier} />
              </div>
            </div>
          ))}
        </div>
      ) : !statusDiff ? (
        <div className="text-xs text-muted-foreground/75 py-1 px-2 rounded bg-muted/20 border border-border/40">
          {t('全量覆盖保持一致', 'Unchanged across all markets')}
        </div>
      ) : null}

      {unchangedItems.length > 0 && (
        <div className="flex items-center gap-1 text-[10px] text-muted-foreground/70 flex-wrap px-0.5">
          <span className="text-muted-foreground/50">{t('不变:', 'Unchanged:')}</span>
          {unchangedItems.map((item) => (
            <span
              key={item.key}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-muted/40 border border-border/40 text-[10px]"
            >
              <span>{item.flag}</span>
              <span>{tc(item.name)}</span>
              <span className="font-semibold text-foreground/80">{td(item.newTier)}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

const GenericFieldDiffViewer: React.FC<{
  fieldName: string;
  oldLabel: string;
  newLabel: string;
}> = ({ fieldName, oldLabel, newLabel }) => {
  return (
    <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-background/90 border border-border/80 shadow-2xs text-xs">
      <span className="text-muted-foreground text-[11px] shrink-0 font-medium">
        {fieldName}:
      </span>
      <span className="text-muted-foreground/80 line-through text-[11px] font-mono">
        {oldLabel}
      </span>
      <ArrowRight className="w-3 h-3 text-muted-foreground/60 shrink-0" />
      <span className="font-bold text-emerald-600 dark:text-emerald-400 font-mono text-xs">
        {newLabel}
      </span>
    </div>
  );
};

function resolveFallbackSkc(log: EnrichedConfigAuditLogEntry): DisplaySkcCodeResult | null {
  const skuRaw = String(log.sku || '').trim();
  if (!skuRaw) return null;
  const derivedSpu = String(log.spu || '').trim() || skuRaw.split('-')[0] || '';
  const skc = resolveDisplaySkcCode({ spu: derivedSpu, skus: [skuRaw] });
  return skc.hasColorCode ? skc : null;
}

function parseItemIdentifier(
  log: EnrichedConfigAuditLogEntry,
  skcInfo?: DisplaySkcCodeResult | null,
) {
  const isTarget = log.domain === 'target-monthly';
  const isAllocation = log.domain === 'reorder-allocation';
  const isPosition = log.domain === 'style-position';
  const displaySpuOrSkc = skcInfo?.hasColorCode ? skcInfo.displayCode : log.spu;
  const spuLabel = tStatic('款号', 'Style');
  const itemLabel = tStatic('配置项', 'Config Item');

  if (isTarget) {
    return {
      title: `${log.spu || log.sku || spuLabel}${log.fieldName ? ` (${translateAuditText(log.fieldName, tStatic('a', 'b') === 'b', tdStatic)})` : ''}`,
      typeBadge: tStatic('月度目标', 'Monthly Target'),
      typeBadgeVariant: 'secondary' as const,
    };
  }

  if (isAllocation) {
    return {
      title: log.color
        ? `${displaySpuOrSkc || spuLabel} / ${log.color}`
        : log.sku || log.spu || log.fieldName || itemLabel,
      typeBadge: log.color
        ? tStatic('款色确认比例', 'Color Confirmed Ratio')
        : tStatic('旧 SKU 迁移历史', 'Legacy SKU History'),
      typeBadgeVariant: 'secondary' as const,
    };
  }

  if (isPosition) {
    const scope = resolveStylePositionScope(log.rawDetails, {
      spu: log.spu,
      sku: log.sku,
      color: log.color,
      remark: log.remark,
    });
    if (scope === 'sku') {
      const skuTitle =
        log.spu && isEffectiveColor(log.color) && log.sku
          ? `${displaySpuOrSkc || log.spu} / ${log.color} · ${log.sku}`
          : log.sku || log.spu || log.fieldName || itemLabel;
      return {
        title: skuTitle,
        typeBadge: tStatic('单SKU定位', 'Single-SKU Tier'),
        typeBadgeVariant: 'default' as const,
      };
    }
    if (scope === 'color') {
      return {
        title: isEffectiveColor(log.color)
          ? `${displaySpuOrSkc || spuLabel} / ${log.color}`
          : log.spu || log.fieldName || itemLabel,
        typeBadge: tStatic('产品定位', 'Color Positioning'),
        typeBadgeVariant: 'default' as const,
      };
    }
    return {
      title: log.spu || log.fieldName || itemLabel,
      typeBadge: tStatic('款式定位', 'Style Tier'),
      typeBadgeVariant: 'outline' as const,
    };
  }

  if (log.domain === 'size-curve') {
    return {
      title: tdStatic(log.fieldName) || log.spu || tStatic('尺码曲线模板', 'Size Curve Template'),
      typeBadge: log.rawDetails?.source === 'bitable_sync'
        ? tStatic('多维表同步', 'Cloud Sheet Sync')
        : tStatic('尺码曲线', 'Size Curve'),
      typeBadgeVariant: 'secondary' as const,
    };
  }

  return {
    title: log.sku || log.spu || log.fieldName || itemLabel,
    typeBadge: tdStatic(log.domainName),
    typeBadgeVariant: 'outline' as const,
  };
}

const AuditItemCard: React.FC<{
  log: EnrichedConfigAuditLogEntry;
  skcInfo?: DisplaySkcCodeResult | null;
  /** undefined 表示该调用方未启用鞋图槽位；null 表示已启用但该条记录无图 */
  imageUrl?: string | null;
  onPreviewImage?: (imageUrl: string, title: string) => void;
  onImageHover?: (event: React.MouseEvent<HTMLElement>, imageUrl: string, title: string) => void;
  onImageHoverEnd?: () => void;
}> = ({ log, skcInfo, imageUrl, onPreviewImage, onImageHover, onImageHoverEnd }) => {
  const { isEn, t, tf, td, tc } = useLocale();
  const isTarget = log.domain === 'target-monthly';
  const isAllocation = log.domain === 'reorder-allocation';
  const isPosition = log.domain === 'style-position';

  const { title, typeBadge, typeBadgeVariant } = parseItemIdentifier(log, skcInfo);
  const oldLabel = log.oldValue != null
    ? translateAuditText(String(log.oldValue), isEn, td)
    : (log.color ? t('未确认', 'Unconfirmed') : isTarget ? t('未设置', 'Unset') : isAllocation ? t('自动', 'Auto') : '-');
  const newLabel = log.newValue != null
    ? translateAuditText(String(log.newValue), isEn, td)
    : (log.color ? t('未确认', 'Unconfirmed') : isTarget ? t('已清除', 'Cleared') : isAllocation ? t('恢复自动', 'Reset to Auto') : '-');
  const imageTitle = tf('{title} 鞋图', '{title} Image', { title });

  return (
    <div className="flex items-start gap-2 p-2 rounded-lg border border-border/80 bg-card hover:border-border transition-colors shadow-2xs">
      {imageUrl !== undefined && (
        <div className="shrink-0">
          {imageUrl ? (
            <span
              className={`block w-10 h-10 rounded-md border border-border/70 bg-muted/30 overflow-hidden ${
                onPreviewImage ? 'cursor-zoom-in' : ''
              }`}
              onClick={() => onPreviewImage?.(imageUrl, imageTitle)}
              onMouseEnter={(e) => onImageHover?.(e, imageUrl, imageTitle)}
              onMouseMove={(e) => onImageHover?.(e, imageUrl, imageTitle)}
              onMouseLeave={() => onImageHoverEnd?.()}
            >
              <SpuCardImage
                src={imageUrl}
                alt={imageTitle}
                size="thumb"
                className="w-full h-full object-cover"
              />
            </span>
          ) : (
            <div
              className="w-10 h-10 rounded-md border border-dashed border-border/70 bg-muted/20 flex items-center justify-center"
              title={t('暂无鞋图', 'No image')}
              aria-label={t('暂无鞋图', 'No image')}
            >
              <Package className="w-4 h-4 text-muted-foreground/40" aria-hidden="true" />
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-1.5 min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1 min-w-0 flex-wrap">
            <Tags className="w-3 h-3 text-muted-foreground/70 shrink-0" />
            <span className="font-mono font-bold text-xs text-foreground truncate">
              {title}
            </span>
            {typeBadge && (
              <Badge
                variant={typeBadgeVariant}
                className="text-[10px] h-4 px-1.5 font-normal shrink-0"
              >
                {typeBadge}
              </Badge>
            )}
            {log.country && (
              <Badge
                variant="secondary"
                className="text-[10px] h-4 px-1.5 font-normal shrink-0"
              >
                {tc(log.country)}
              </Badge>
            )}
          </div>

          <div className="shrink-0">
            {log.changeType === 'create' ? (
              <Badge
                variant="outline"
                className="text-[10px] h-4 px-1.5 font-normal bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800"
              >
                {t('新增', 'Created')}
              </Badge>
            ) : log.changeType === 'delete' ? (
              <Badge
                variant="outline"
                className="text-[10px] h-4 px-1.5 font-normal bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800"
              >
                {t('清除', 'Cleared')}
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="text-[10px] h-4 px-1.5 font-normal bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-800"
              >
                {t('修改覆盖', 'Updated')}
              </Badge>
            )}
          </div>
        </div>

        {isPosition ? (
          <StylePositionDiffViewer
            oldVal={log.oldValue}
            newVal={log.newValue}
            rawDetails={log.rawDetails}
            meta={{
              spu: log.spu,
              sku: log.sku,
              color: log.color,
              remark: log.remark,
              action: log.action,
            }}
          />
        ) : (
          <GenericFieldDiffViewer
            fieldName={translateAuditText(log.fieldName, isEn, td) || t('配置项', 'Config Item')}
            oldLabel={String(oldLabel)}
            newLabel={String(newLabel)}
          />
        )}

        {log.remark && (
          <div className="flex items-center gap-1 text-[11px] text-muted-foreground/80 pt-0.5">
            <FileText className="w-3 h-3 text-muted-foreground/60 shrink-0" />
            <span className="truncate" title={translateAuditText(log.remark, isEn, td)}>
              {translateAuditText(log.remark, isEn, td)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

const COUNTRY_ORDER: Record<string, number> = {
  泰国: 0,
  菲律宾: 1,
  印度尼西亚: 2,
  马来西亚: 3,
  越南: 4,
};

function resolveAuditSortSpu(log: EnrichedConfigAuditLogEntry): string {
  const spu = String(log.spu || '').trim().toUpperCase();
  if (spu) return spu;
  const sku = String(log.sku || '').trim().toUpperCase();
  if (!sku) return '';
  const dashIdx = sku.indexOf('-');
  return dashIdx > 0 ? sku.slice(0, dashIdx) : sku;
}

function resolveAuditScopeOrder(log: EnrichedConfigAuditLogEntry): number {
  if (log.domain === 'style-position') {
    const scope = resolveStylePositionScope(log.rawDetails, {
      spu: log.spu,
      sku: log.sku,
      color: log.color,
      remark: log.remark,
    });
    return scope === 'spu' ? 0 : scope === 'color' ? 1 : 2;
  }
  return isEffectiveColor(log.color) ? 1 : 0;
}

/**
 * 同批次内按款号（SPU）自然升序排列；同款号内按「款级定位 → 颜色 → SKU → 国家 → 字段」稳定排序，
 * 便于对照同一款下的款级定位、各色保留状态与返单比例变更。
 */
export function sortAuditBatchItems(
  items: readonly EnrichedConfigAuditLogEntry[],
): EnrichedConfigAuditLogEntry[] {
  return [...items].sort((a, b) => {
    const spuA = resolveAuditSortSpu(a);
    const spuB = resolveAuditSortSpu(b);
    if (spuA && !spuB) return -1;
    if (!spuA && spuB) return 1;
    const spuCmp = spuA.localeCompare(spuB, 'zh-CN', { numeric: true });
    if (spuCmp !== 0) return spuCmp;

    const scopeCmp = resolveAuditScopeOrder(a) - resolveAuditScopeOrder(b);
    if (scopeCmp !== 0) return scopeCmp;

    const colorCmp = String(a.color || '').localeCompare(String(b.color || ''), 'zh-CN');
    if (colorCmp !== 0) return colorCmp;

    const skuCmp = String(a.sku || '').localeCompare(String(b.sku || ''), 'zh-CN', { numeric: true });
    if (skuCmp !== 0) return skuCmp;

    const countryA = a.country ? (COUNTRY_ORDER[a.country] ?? 99) : 99;
    const countryB = b.country ? (COUNTRY_ORDER[b.country] ?? 99) : 99;
    if (countryA !== countryB) return countryA - countryB;

    return String(a.fieldName || '').localeCompare(String(b.fieldName || ''), 'zh-CN', { numeric: true });
  });
}

export const ConfigAuditDrawer: React.FC<ConfigAuditDrawerProps> = memo(
  ({
    open,
    onClose,
    defaultDomain,
    defaultCountry,
    title = '配置变更审计与修改历史',
    resolveStyleImage,
    resolveSkcCode,
    onPreviewImage,
    onImageHover,
    onImageHoverEnd,
  }) => {
    const { isEn, t, tf, td, tc } = useLocale();
    const resolvedTitle = title === '配置变更审计与修改历史'
      ? t('配置变更审计与修改历史', 'Config Audit & Change History')
      : translateAuditText(title, isEn, td);
    const [logs, setLogs] = useState<EnrichedConfigAuditLogEntry[]>(() =>
      getAuditLogs(),
    );
    const [loading, setLoading] = useState(false);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [partialSourceWarning, setPartialSourceWarning] = useState<string | null>(null);
    const [dataSource, setDataSource] = useState<'local' | 'server'>('local');
    const [loadedPage, setLoadedPage] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const requestVersion = useRef(0);
    const loadingRef = useRef(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedDomain, setSelectedDomain] = useState<string>(
      defaultDomain || 'all',
    );
    const [selectedCountry, setSelectedCountry] = useState<string>(defaultCountry ? normalizeCountryName(defaultCountry) : 'all');
    const [selectedChangeType, setSelectedChangeType] = useState<string>('all');
    const [isClosing, setIsClosing] = useState(false);
    const [viewMode, setViewMode] = useState<'batch' | 'flat'>('batch');
    const [expandedBatches, setExpandedBatches] = useState<Set<string>>(
      new Set(),
    );
    const [popoverContainer, setPopoverContainer] = useState<HTMLDivElement | null>(null);
    const [drawerBodyEl, setDrawerBodyEl] = useState<HTMLDivElement | null>(null);
    const [loadMoreSentinelEl, setLoadMoreSentinelEl] = useState<HTMLDivElement | null>(null);

    const refreshLogs = useCallback(async (page = 0) => {
      if (page > 0 && loadingRef.current) return;
      const version = ++requestVersion.current;
      loadingRef.current = true;
      setLoading(true);
      setLoadingOlder(page > 0);
      setLoadError(null);
      setPartialSourceWarning(null);
      try {
        let targetTypeParam: string | undefined;
        if (selectedDomain === 'target-monthly') {
          targetTypeParam = 'target_monthly';
        } else if (selectedDomain === 'reorder-allocation') {
          targetTypeParam = 'sku_allocation_ratio';
        } else if (selectedDomain === 'style-position') {
          targetTypeParam = 'style_color_location';
        } else if (selectedDomain === 'turnover-days' || selectedDomain === 'algorithm-params') {
          targetTypeParam = 'daily_stock_sale_config';
        } else if (selectedDomain === 'size-curve') {
          targetTypeParam = 'size_curve';
        }

        const sourceLabelForTargetType = (targetType: string | undefined): string => {
          if (!targetType) return tStatic('通用维护日志', 'General Maintenance Log');
          if (targetType === 'color_ratio') return tStatic('颜色比例', 'Color Ratios');
          if (targetType === 'size_curve') return tStatic('尺码曲线', 'Size Curves');
          if (targetType === 'sku_allocation_ratio') return tStatic('SKU配比', 'SKU Ratios');
          if (targetType === 'sku_allocation') return tStatic('旧版SKU配比', 'Legacy SKU Ratios');
          return targetType;
        };

        // 分别读取当前颜色契约与旧 SKU 历史，避免后台快照挤占同一页结果；部分来源失败时保留成功来源。
        const targetTypes = selectedDomain === 'reorder-allocation'
          ? ['color_ratio', 'sku_allocation_ratio', 'sku_allocation']
          : selectedDomain === 'all' ? [undefined, 'color_ratio', 'size_curve'] : [targetTypeParam];
        const settled = await Promise.allSettled(
          targetTypes.map((targetType) =>
            axiosForBackend.get<QueryInventoryAuditLogsOutput>(
              '/api/daily-inventory/audit-logs',
              { params: { limit: 200, page, ...(targetType ? { targetType } : {}) } },
            ),
          ),
        );
        if (version !== requestVersion.current) return;
        const responses: Array<{ data: QueryInventoryAuditLogsOutput }> = [];
        const failedLabels: string[] = [];
        settled.forEach((result, idx) => {
          const label = sourceLabelForTargetType(targetTypes[idx]);
          if (result.status === 'fulfilled' && Array.isArray(result.value?.data?.items)) {
            responses.push(result.value);
          } else {
            failedLabels.push(label);
          }
        });
        if (responses.length === 0) {
          throw new Error(tStatic('服务端审计记录响应无效或读取失败', 'Invalid server audit response or load failed'));
        }
        if (failedLabels.length > 0) {
          setPartialSourceWarning(
            tfStatic('部分审计来源加载失败（{sources}），当前已保留其余来源记录。', 'Failed to load some audit sources ({sources}); showing remaining records.', {
              sources: failedLabels.join(tStatic('、', ', ')),
            }),
          );
        }
        {
          const serverLogs: EnrichedConfigAuditLogEntry[] = [];
          for (const record of responses.flatMap((response) => response.data.items)) {
            // 严格过滤系统自动化后台快照生成、机器人配置推送与云表同步汇总等非逐条维护日志
            if (
              record.targetType === 'inventory_snapshot' ||
              record.targetType === 'inventory_push_config' ||
              record.targetType === 'inventory_push' ||
              record.targetType === 'target_cloud_sync'
            ) {
              continue;
            }

            const d = (record.details || {}) as Record<string, unknown>;
            const isMonthlyTarget =
              record.targetType !== 'target_cloud_sync' &&
              (record.targetType === 'monthly_target' ||
                record.targetType === 'target_monthly' ||
                record.targetType === 'monthly_sales_target' ||
                String(record.targetType || '').includes('target'));

            const isSkuAllocation =
              record.targetType === 'sku_allocation_ratio' ||
              record.targetType === 'sku_allocation';
            const isColorAllocation = record.targetType === 'color_ratio';

            const isStylePosition =
              record.targetType === 'style_color_location' ||
              record.targetType === 'style_positioning';

            const isStockSaleConfig =
              record.targetType === 'daily_stock_sale_config' ||
              record.targetType === 'turnover_days';

            const isSizeCurve = record.targetType === 'size_curve';

            let domain: ConfigAuditLogEntry['domain'];
            let domainName: string;
            let fieldName: string;
            let formattedOld: string | null = null;
            let formattedNew: string | null = null;
            let changeType: ConfigAuditLogEntry['changeType'] = 'update';
            let spu: string | null = (d.spu as string) || null;
            let sku: string | null = (d.skuCode as string) || (d.sku as string) || null;
            let country: string | null = (d.country as string) || null;
            let color: string | undefined;

            if (isMonthlyTarget) {
              domain = 'target-monthly';
              domainName = '月度目标';
              const month =
                (d.month as string) ||
                (record.targetId?.includes('|') ? record.targetId.split('|')[2] : null);
              fieldName = month ? `${month} 目标销量` : '月度目标销量';
              if (!spu && record.targetId?.includes('|')) {
                spu = record.targetId.split('|')[0];
              }
              if (!country && record.targetId?.includes('|')) {
                country = record.targetId.split('|')[1];
              }
              const oldNum = d.oldSales ?? d.oldValue;
              const newNum = d.newSales ?? d.newValue;
              formattedOld =
                oldNum !== null && oldNum !== undefined
                  ? `${Number(oldNum).toLocaleString()} 件`
                  : null;
              formattedNew =
                newNum !== null && newNum !== undefined
                  ? `${Number(newNum).toLocaleString()} 件`
                  : null;
              changeType =
                formattedOld === null
                  ? 'create'
                  : formattedNew === null
                    ? 'delete'
                    : 'update';
            } else if (isColorAllocation) {
              domain = 'reorder-allocation';
              domainName = '款色确认比例';
              fieldName = '款色确认比例';
              const identity = record.targetId?.split('|') || [];
              country = country || identity[0] || null;
              spu = spu || identity[1] || null;
              color = (d.color as string) || identity.slice(2).join('|') || undefined;
              const formatRatio = (value: unknown) => value === null || value === undefined
                ? null : formatConfigChangeRatio(value, 4);
              formattedOld = formatRatio(d.before);
              formattedNew = formatRatio(d.after);
              changeType = formattedOld === null ? 'create' : formattedNew === null ? 'delete' : 'update';
            } else if (isSkuAllocation) {
              domain = 'reorder-allocation';
              domainName = '旧 SKU 迁移历史';
              fieldName = '历史人工覆盖比例';
              if (!sku && record.targetId?.includes('|')) {
                sku = record.targetId.split('|')[0];
              }
              if (!country && record.targetId?.includes('|')) {
                country = record.targetId.split('|')[1];
              }
              const oldRatio = d.oldRatio;
              const newRatio = d.newRatio;
              formattedOld =
                oldRatio !== null && oldRatio !== undefined
                  ? `${(Number(oldRatio) * 100).toFixed(2)}%`
                  : null;
              formattedNew =
                newRatio !== null && newRatio !== undefined
                  ? `${(Number(newRatio) * 100).toFixed(2)}%`
                  : null;
              changeType =
                formattedOld === null
                  ? 'create'
                  : formattedNew === null
                    ? 'delete'
                    : 'update';
            } else if (isStylePosition) {
              domain = 'style-position';
              const rawColor = typeof d.color === 'string' ? d.color.trim() : '';
              const targetParts = record.targetId?.split('|') || [];
              if (!spu && targetParts[0]) {
                spu = targetParts[0].trim();
              }
              const extractedColor =
                rawColor ||
                (targetParts.length > 1 ? targetParts.slice(1).join('|').trim() : '');
              if (isEffectiveColor(extractedColor)) {
                color = extractedColor;
              }
              const rawDetailsWithAction: Record<string, unknown> = {
                ...d,
                action: typeof d.action === 'string' && d.action ? d.action : record.action,
              };
              const scope = resolveStylePositionScope(rawDetailsWithAction, {
                spu,
                sku,
                color,
                remark: typeof d.remark === 'string' ? d.remark : '',
              });
              domainName = scope === 'spu' ? '款式定位' : '产品定位';
              fieldName =
                scope === 'sku'
                  ? '单SKU产品定位'
                  : scope === 'color'
                    ? '款色产品定位'
                    : 'SPU款式定位';
              const parsedDiffs = parsePositionDiffs(null, null, rawDetailsWithAction, {
                spu,
                sku,
                color,
                remark: typeof d.remark === 'string' ? d.remark : '',
                action: record.action,
              });
              const formatDiffSummary = (side: 'old' | 'new') => {
                const parts: string[] = [];
                for (const item of [...parsedDiffs.changedItems, ...parsedDiffs.unchangedItems]) {
                  parts.push(`${item.name}:${side === 'old' ? item.oldTier : item.newTier}`);
                }
                if (parsedDiffs.statusDiff) {
                  parts.push(
                    `商品状态:${side === 'old' ? parsedDiffs.statusDiff.old : parsedDiffs.statusDiff.new}`,
                  );
                }
                return parts.join(', ') || null;
              };
              formattedOld = formatDiffSummary('old');
              formattedNew = formatDiffSummary('new');
              changeType = record.action === 'insert_style_location' ? 'create' : 'update';
            } else if (isStockSaleConfig) {
              domain = 'turnover-days';
              domainName = '计算配置';
              fieldName = (d.name as string) || (d.code as string) || '配置参数';
              if (!country && d.country) {
                country = String(d.country);
              }
              formattedOld =
                (d.oldTextValue as string) ??
                (d.oldValue !== undefined && d.oldValue !== null ? String(d.oldValue) : null);
              formattedNew =
                (d.newTextValue as string) ??
                (d.newValue !== undefined && d.newValue !== null ? String(d.newValue) : null);
              changeType = 'update';
            } else if (isSizeCurve) {
              const oldSnap = buildSizeCurveAuditSnapshot(d.oldValues as Record<string, unknown> | undefined);
              const newSnap = buildSizeCurveAuditSnapshot(d.newValues as Record<string, unknown> | undefined);
              const ratioDiffs = computeSizeCurveRatioDiffs(oldSnap?.ratios, newSnap?.ratios);
              const classified = classifySizeCurveAuditAction({
                rawAction: record.action,
                oldActive: oldSnap ? oldSnap.isActive : null,
                newActive: newSnap ? newSnap.isActive : null,
                ratioDiffs,
                hasMetaChange: hasSizeCurveMetaChange(oldSnap, newSnap),
              });
              domain = 'size-curve';
              domainName = '尺码曲线';
              spu = newSnap?.templateId || oldSnap?.templateId || record.targetId || null;
              country = newSnap?.country || oldSnap?.country || null;
              const tplTitle = newSnap?.name || oldSnap?.name || record.targetId || '尺码模板';
              fieldName = `${tplTitle} · ${classified.actionLabel}`;
              const formatSizeSummary = (snap: ReturnType<typeof buildSizeCurveAuditSnapshot>) => {
                if (!snap) return null;
                const parts: string[] = [snap.isActive ? '启用' : '停用'];
                const shown = ratioDiffs.length > 0
                  ? ratioDiffs.slice(0, 4).map((diff) => {
                      const val = snap === oldSnap ? diff.oldRatio : diff.newRatio;
                      return val === null ? `${diff.size}码:-` : `${diff.size}码:${(val * 100).toFixed(2)}%`;
                    })
                  : Object.entries(snap.ratios)
                      .sort(([a], [b]) => Number(a) - Number(b))
                      .slice(0, 4)
                      .map(([sz, r]) => `${sz}码:${(r * 100).toFixed(2)}%`);
                if (shown.length > 0) parts.push(shown.join(' '));
                return parts.join(' | ');
              };
              formattedOld = formatSizeSummary(oldSnap);
              formattedNew = formatSizeSummary(newSnap);
              changeType = classified.actionType === 'create'
                ? 'create'
                : classified.actionType === 'delete'
                  ? 'delete'
                  : 'update';
            } else {
              continue;
            }

            serverLogs.push({
              id: record.id,
              timestamp: record.createdAt,
              operator: record.actorId || '系统操作人',
              domain,
              domainName,
              country: country ? normalizeCountryName(country) : undefined,
              spu,
              sku,
              color,
              batchId:
                typeof d.requestId === 'string'
                  ? d.requestId
                  : typeof d.batchId === 'string'
                    ? d.batchId
                    : undefined,
              action: record.action,
              fieldName,
              oldValue: formattedOld,
              newValue: formattedNew,
              changeType,
              remark: (d.remark as string) || '',
              rawDetails: {
                ...d,
                action: typeof d.action === 'string' && d.action ? d.action : record.action,
              },
            });
          }

          setLogs((previous) => {
            const merged = new Map<string, EnrichedConfigAuditLogEntry>();
            for (const item of [...(page > 0 ? previous : []), ...serverLogs]) merged.set(item.id, item);
            return [...merged.values()].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
          });
          setLoadedPage(page);
          setHasMore(responses.some((response) => response.data.total > (page + 1) * response.data.limit));
          setDataSource('server');
          return;
        }
      } catch (err) {
        if (version !== requestVersion.current) return;
        logger.warn('拉取服务端审计日志失败', err);
        setLoadError(tStatic('审计记录加载失败，请重试；当前保留上次读取结果，不能据此判断没有修改记录。', 'Failed to load audit logs. Showing previous results; retry to verify latest edits.'));
      } finally {
        if (version === requestVersion.current) {
          loadingRef.current = false;
          setLoading(false);
          setLoadingOlder(false);
        }
      }
    }, [selectedDomain]);

    const closingRef = useRef(false);
    const closeTimerRef = useRef<number | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    const handleClose = useCallback(() => {
      if (closingRef.current) return;
      closingRef.current = true;
      setIsClosing(true);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        closingRef.current = false;
        setIsClosing(false);
        onCloseRef.current();
      }, 180);
    }, []);

    useEffect(() => {
      if (open) {
        setSelectedDomain(defaultDomain || 'all');
        setSelectedCountry(defaultCountry ? normalizeCountryName(defaultCountry) : 'all');
      }
    }, [open, defaultDomain, defaultCountry]);

    useEffect(() => {
      if (!open) {
        if (closeTimerRef.current !== null) {
          window.clearTimeout(closeTimerRef.current);
          closeTimerRef.current = null;
        }
        loadingRef.current = false;
        setLoading(false);
        setLoadingOlder(false);
        setExpandedBatches(new Set());
        closingRef.current = false;
        setIsClosing(false);
        return;
      }
      refreshLogs();
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') handleClose();
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        requestVersion.current += 1;
        window.removeEventListener('keydown', handleKeyDown);
        if (closeTimerRef.current !== null) {
          window.clearTimeout(closeTimerRef.current);
          closeTimerRef.current = null;
        }
      };
    }, [open, handleClose, refreshLogs]);

    const handleExportCsv = useCallback(() => {
      try {
        const csv = exportAuditLogsToCsv(logs);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute(
          'download',
          `${t('库销配置变更审计记录', 'inventory-config-audit-logs')}_${formatShanghaiDate()}.csv`,
        );
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        toast.success(t('审计日志 CSV 已成功导出', 'Audit logs CSV exported successfully'));
      } catch {
        toast.error(t('导出审计日志失败', 'Failed to export audit logs'));
      }
    }, [logs, t]);

    const handleClearLogs = useCallback(() => {
      clearAuditLogs(selectedDomain === 'all' ? undefined : selectedDomain);
      refreshLogs();
      toast.success(t('本地审计记录已清空', 'Local audit logs cleared'));
    }, [selectedDomain, refreshLogs, t]);

    const filteredLogs = useMemo(() => {
      const term = searchTerm.trim().toLowerCase();
      return logs.filter((log) => {
        if (selectedDomain !== 'all' && log.domain !== selectedDomain)
          return false;
        if (selectedCountry !== 'all' && normalizeCountryName(log.country || '') !== selectedCountry)
          return false;
        if (
          selectedChangeType !== 'all' &&
          log.changeType !== selectedChangeType
        )
          return false;

        if (term) {
          const resolvedSkc = resolveSkcCode?.(log) ?? resolveFallbackSkc(log);
          const matchesSpu = log.spu?.toLowerCase().includes(term);
          const matchesSku = log.sku?.toLowerCase().includes(term);
          const matchesOperator = log.operator?.toLowerCase().includes(term);
          const matchesRemark = log.remark?.toLowerCase().includes(term);
          const matchesField = log.fieldName?.toLowerCase().includes(term);
          const matchesColor = log.color?.toLowerCase().includes(term);
          const matchesSkc = Boolean(
            resolvedSkc &&
              (resolvedSkc.displayCode.toLowerCase().includes(term) ||
                resolvedSkc.skcCodes.some((c) => c.toLowerCase().includes(term)) ||
                resolvedSkc.colorCodes.some((c) => c.toLowerCase().includes(term))),
          );
          if (
            !matchesSpu &&
            !matchesSku &&
            !matchesOperator &&
            !matchesRemark &&
            !matchesField &&
            !matchesColor &&
            !matchesSkc
          ) {
            return false;
          }
        }
        return true;
      });
    }, [logs, selectedDomain, selectedCountry, selectedChangeType, searchTerm, resolveSkcCode]);

    // 按操作批次聚合
    const batchedLogs = useMemo(() => {
      const groups: Array<{
        batchKey: string;
        operator: string;
        timestamp: string;
        domainName: string;
        country?: string | null;
        remark?: string;
        items: EnrichedConfigAuditLogEntry[];
      }> = [];

      const timeWindowMs = 10000;
      for (const log of filteredLogs) {
        const logTime = new Date(log.timestamp).getTime();
        let matched = groups.find(
          (g) =>
            (log.batchId ? g.batchKey === `${log.batchId}|${log.country || ''}` : !g.items[0]?.batchId &&
            g.operator === log.operator &&
            Math.abs(new Date(g.timestamp).getTime() - logTime) <
              timeWindowMs &&
            g.domainName === log.domainName) && g.country === log.country,
        );
        if (!matched) {
          const rawBatchId =
            'batchId' in log && typeof log.batchId === 'string'
              ? log.batchId
              : null;
          matched = {
            batchKey:
              (rawBatchId ? `${rawBatchId}|${log.country || ''}` : null) ||
              `batch-${log.timestamp}-${log.operator}-${log.domainName}-${log.id || groups.length}`,
            operator: log.operator,
            timestamp: log.timestamp,
            domainName: log.domainName,
            country: log.country,
            remark:
              log.remark ||
              (log.domain === 'target-monthly'
                ? '月度销售目标调整'
                : log.domain === 'style-position'
                  ? '款色定位配置保存'
                  : log.domain === 'turnover-days'
                    ? '计算参数配置保存'
                    : '批量分摊配置保存'),
            items: [],
          };
          groups.push(matched);
        } else if (matched.domainName !== log.domainName && matched.domainName !== '款式/产品定位') {
          matched.domainName = '款式/产品定位';
        }
        matched.items.push(log);
      }
      for (const group of groups) {
        group.items = sortAuditBatchItems(group.items);
      }
      return groups;
    }, [filteredLogs]);

    const toggleBatchExpand = useCallback((batchKey: string) => {
      setExpandedBatches((prev) => {
        const next = new Set(prev);
        if (next.has(batchKey)) next.delete(batchKey);
        else next.add(batchKey);
        return next;
      });
    }, []);

    const allBatchesExpanded =
      batchedLogs.length > 0 &&
      batchedLogs.every((b) => expandedBatches.has(b.batchKey));

    const toggleAllBatches = useCallback(() => {
      if (allBatchesExpanded) {
        setExpandedBatches(new Set());
      } else {
        setExpandedBatches(new Set(batchedLogs.map((b) => b.batchKey)));
      }
    }, [allBatchesExpanded, batchedLogs]);

    useEffect(() => {
      if (
        !open ||
        !hasMore ||
        loading ||
        Boolean(loadError) ||
        !drawerBodyEl ||
        !loadMoreSentinelEl ||
        typeof IntersectionObserver !== 'function'
      ) {
        return undefined;
      }
      const observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting) && !loadingRef.current) {
            void refreshLogs(loadedPage + 1);
          }
        },
        {
          root: drawerBodyEl,
          rootMargin: '160px 0px',
          threshold: 0,
        },
      );
      observer.observe(loadMoreSentinelEl);
      return () => observer.disconnect();
    }, [
      open,
      hasMore,
      loading,
      loadError,
      loadedPage,
      drawerBodyEl,
      loadMoreSentinelEl,
      refreshLogs,
    ]);

    const handleBodyScroll = useCallback(
      (e: React.UIEvent<HTMLDivElement>) => {
        if (!open || !hasMore || loadingRef.current || Boolean(loadError)) return;
        const el = e.currentTarget;
        if (el.scrollHeight - el.scrollTop - el.clientHeight <= 160) {
          void refreshLogs(loadedPage + 1);
        }
      },
      [open, hasMore, loadError, loadedPage, refreshLogs],
    );

    if (!open || typeof document === 'undefined') return null;

    return createPortal(
      <div
        className={`aw-drawer-overlay aw-drawer-overlay--full ${isClosing ? 'is-closing' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          handleClose();
        }}
        role="presentation"
      >
        <div
          className="aw-drawer-panel"
          style={{ width: 'min(820px, 94vw)', maxWidth: '820px', minHeight: 0, overflow: 'hidden' }}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="config-audit-drawer-title"
        >
          {/* 1. 标准抽屉头部 */}
          <div className="aw-drawer-header">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                <History className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 id="config-audit-drawer-title" className="text-sm font-semibold text-foreground m-0">
                    {resolvedTitle}
                  </h2>
                  <Badge variant="secondary" className="text-[10px] font-mono h-4.5 px-1.5">
                    {tf('共 {count} 条', '{count} entries', { count: filteredLogs.length })}
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground m-0 mt-0.5">
                  {t('详细记录多维配置变更前后的精准字段差异与操作轨迹', 'Detailed before/after field diffs and operator audit trail')}
                </p>
              </div>
              {loading && (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground ml-1" />
              )}
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={(e) => {
                e.stopPropagation();
                handleClose();
              }}
              aria-label={t('关闭抽屉', 'Close drawer')}
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>

          {/* 2. 抽屉主体 */}
          <div className="aw-drawer-body" ref={setDrawerBodyEl} onScroll={handleBodyScroll}>
            {loadError && <p role="alert" className="text-xs text-destructive">{td(loadError)}</p>}
            {partialSourceWarning && (
              <p role="status" className="text-xs text-warning">{td(partialSourceWarning)}</p>
            )}
            <p className="text-xs text-muted-foreground">
              {dataSource === 'server'
                ? t('数据来源：服务端审计流水，同权限账号可跨浏览器查询。', 'Source: Server audit logs (shared across browsers for authorized users).')
                : t('数据来源：当前浏览器缓存，尚未完成服务端核验。', 'Source: Local browser cache (pending server verification).')}
              {hasMore && t(' 当前仅展示已加载记录，向下滚动将自动加载较早记录。', ' Showing loaded entries only; scroll down to load older records.')}
            </p>
            {/* 工具过滤栏 */}
            <div className="flex flex-col gap-2 p-2.5 bg-muted/30 border border-border rounded-lg">
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 px-2.5 h-8 flex-1 bg-background border border-border rounded-md focus-within:border-primary">
                  <Search className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder={t('搜索款号、SKC、颜色、SKU、操作人、备注...', 'Search style, SKC, color, SKU, operator, note...')}
                    className="w-full text-xs bg-transparent border-0 outline-none p-0 text-foreground placeholder:text-muted-foreground"
                  />
                  {searchTerm && (
                    <button
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={() => setSearchTerm('')}
                      className="text-muted-foreground hover:text-foreground hover:bg-muted rounded-full shrink-0 p-0.5"
                      aria-label={t('清空搜索', 'Clear search')}
                      title={t('清空搜索', 'Clear search')}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => refreshLogs()}
                  disabled={loading}
                  className="h-8 text-xs px-3 gap-1.5 rounded-md shrink-0"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                  />
                  {t('刷新', 'Refresh')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleExportCsv}
                  className="h-8 text-xs px-3 gap-1.5 rounded-md shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t('导出 CSV', 'Export CSV')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleClearLogs}
                  className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive rounded-md shrink-0"
                  title={t('清空本地历史', 'Clear local history')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>

              <div className="flex items-center justify-between text-xs pt-1.5 border-t border-border/50">
                <div className="flex items-center gap-2">
                  <CountryFilterPopover
                    value={selectedCountry}
                    onChange={setSelectedCountry}
                    label=""
                    title={t('操作国家筛选', 'Filter by Market')}
                    portalContainer={popoverContainer}
                    options={[
                      { key: 'all', label: t('全部国家', 'All Countries') },
                      { key: '泰国', label: tc('泰国') },
                      { key: '菲律宾', label: tc('菲律宾') },
                      { key: '印度尼西亚', label: tc('印度尼西亚') },
                      { key: '马来西亚', label: tc('马来西亚') },
                      { key: '越南', label: tc('越南') },
                    ]}
                    allKey="all"
                  />

                  <SimpleSelectFilterPopover
                    label=""
                    value={selectedChangeType}
                    portalContainer={popoverContainer}
                    options={[
                      { key: 'all', label: t('全部操作类型', 'All Actions'), shortLabel: t('全部操作类型', 'All Actions') },
                      { key: 'update', label: t('仅修改 (更新)', 'Updates Only'), shortLabel: t('修改覆盖', 'Updated') },
                      { key: 'create', label: t('仅新增', 'Created Only'), shortLabel: t('新增覆盖', 'Created') },
                      {
                        key: 'delete',
                        label: t('仅删除/清空', 'Cleared Only'),
                        shortLabel: selectedDomain === 'target-monthly'
                          ? t('清除月度目标', 'Target Cleared')
                          : t('清除恢复自动', 'Reset to Auto'),
                      },
                    ]}
                    onChange={setSelectedChangeType}
                    title={t('操作类型筛选', 'Filter by Action Type')}
                    allKey="all"
                  />

                  {(selectedCountry !== 'all' || selectedChangeType !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCountry('all');
                        setSelectedChangeType('all');
                      }}
                      className="spu-v2-reset-filters-btn font-mono"
                      title={t('重置筛选条件', 'Reset filters')}
                    >
                      <RotateCcw size={12} />
                      <span>{t('重置', 'Reset')}</span>
                    </button>
                  )}
                </div>

                {/* 视图切换 */}
                <div className="aw-view-segment">
                  <button
                    type="button"
                    onClick={() => setViewMode('batch')}
                    className={`aw-segment-btn ${viewMode === 'batch' ? 'is-active' : ''}`}
                  >
                    {t('按批次', 'By Batch')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('flat')}
                    className={`aw-segment-btn ${viewMode === 'flat' ? 'is-active' : ''}`}
                  >
                    {t('平铺明细', 'Flat List')}
                  </button>
                </div>
              </div>
            </div>

            {/* 日志卡片流 */}
            <div className="flex flex-col gap-2">
              {viewMode === 'batch' && batchedLogs.length > 0 && (
                <div className="flex items-center justify-between text-xs px-1 text-muted-foreground">
                  <span>
                    {t('共 ', '')}
                    <strong className="text-foreground">{batchedLogs.length}</strong>{' '}
                    {t('个操作批次，', 'batches, ')}
                    <strong className="text-foreground">{filteredLogs.length}</strong>{' '}
                    {t('项变更明细', 'changes')}
                  </span>
                  <button
                    type="button"
                    onClick={toggleAllBatches}
                    className="text-primary hover:underline font-medium text-xs flex items-center gap-1 cursor-pointer"
                  >
                    {allBatchesExpanded ? t('全部折叠', 'Collapse All') : t('全部展开', 'Expand All')}
                  </button>
                </div>
              )}

              {filteredLogs.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground text-xs">
                  <ShieldCheck className="w-8 h-8 mx-auto mb-2 opacity-30" />
                  <p>{loading ? t('正在加载审计记录…', 'Loading audit records…') : loadError ? t('服务端记录尚未读取成功', 'Failed to load server records') : t('暂无符合筛选条件的配置变更记录', 'No matching audit records found')}</p>
                </div>
              ) : viewMode === 'batch' ? (
                batchedLogs.map((batch) => {
                  const isExpanded = expandedBatches.has(batch.batchKey);
                  return (
                    <div
                      key={batch.batchKey}
                      className="border border-border/80 rounded-lg bg-card overflow-hidden transition-all shadow-2xs"
                    >
                      <div
                        className="px-2.5 py-2 bg-muted/30 hover:bg-muted/50 cursor-pointer flex items-center justify-between text-xs select-none transition-colors border-b border-border/50"
                        onClick={() => toggleBatchExpand(batch.batchKey)}
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />
                          )}
                          <AuditOperatorChip operator={batch.operator} />

                          <Badge
                            variant="outline"
                            className="text-[10px] h-4 px-1.5 font-normal bg-background text-muted-foreground border-border/80"
                          >
                            {translateAuditText(batch.domainName, isEn, td)}
                          </Badge>

                          {batch.country && (
                            <Badge
                              variant="secondary"
                              className="text-[10px] h-4 px-1 font-normal"
                            >
                              {tc(batch.country)}
                            </Badge>
                          )}
                          <span className="text-[11px] text-muted-foreground">
                            {t('修改了 ', 'Updated ')}
                            <strong className="text-foreground">
                              {batch.items.length}
                            </strong>{' '}
                            {t('项', 'items')}
                          </span>
                        </div>

                        <span className="text-[11px] text-muted-foreground font-mono flex items-center gap-1 shrink-0">
                          <Clock className="w-3 h-3" />
                          {formatAuditTimestamp(batch.timestamp)}
                        </span>
                      </div>

                      {isExpanded && (
                        <div className="p-2 bg-muted/10 flex flex-col gap-1.5">
                          {batch.items.map((log) => (
                            <AuditItemCard
                              key={log.id}
                              log={log}
                              skcInfo={resolveSkcCode?.(log) ?? resolveFallbackSkc(log)}
                              imageUrl={
                                resolveStyleImage
                                  ? resolveStyleImage(log) ?? null
                                  : undefined
                              }
                              onPreviewImage={onPreviewImage}
                              onImageHover={onImageHover}
                              onImageHoverEnd={onImageHoverEnd}
                            />
                          ))}
                          </div>
                        )}
                    </div>
                  );
                })
              ) : (
                filteredLogs.map((log) => (
                    <div
                      key={log.id}
                      className="border border-border/80 rounded-lg bg-card p-2 shadow-2xs flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between text-xs text-muted-foreground border-b border-border/50 pb-1.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <AuditOperatorChip
                            operator={log.operator}
                            nameClassName="font-semibold text-foreground"
                          />
                          <Badge variant="outline" className="text-[10px] h-4.5 px-1 font-normal">
                            {translateAuditText(log.domainName, isEn, td)}
                          </Badge>
                          {log.country && (
                            <Badge variant="secondary" className="text-[10px] h-4.5 px-1 font-normal">
                              {tc(log.country)}
                            </Badge>
                          )}
                        </div>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {formatAuditTimestamp(log.timestamp)}
                        </span>
                      </div>
                      <AuditItemCard
                        log={log}
                        skcInfo={resolveSkcCode?.(log) ?? resolveFallbackSkc(log)}
                        imageUrl={
                          resolveStyleImage
                            ? resolveStyleImage(log) ?? null
                            : undefined
                        }
                        onPreviewImage={onPreviewImage}
                        onImageHover={onImageHover}
                        onImageHoverEnd={onImageHoverEnd}
                      />
                    </div>
                  ))
              )}
            </div>

            {hasMore && (
              <div
                ref={setLoadMoreSentinelEl}
                className="flex items-center justify-center py-2 shrink-0"
              >
                <Button
                  variant="outline"
                  size="sm"
                  disabled={loading}
                  onClick={() => refreshLogs(loadedPage + 1)}
                  className="h-8 text-xs gap-1.5"
                >
                  {loadingOlder ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {t('正在加载较早记录...', 'Loading older records...')}
                    </>
                  ) : (
                    t('加载较早记录', 'Load Older Records')
                  )}
                </Button>
              </div>
            )}
          </div>

          {/* 3. 标准抽屉底部 */}
          <div className="aw-drawer-footer">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>{t('审计流水由系统在保存时自动落盘，支持按操作批次与单项差异追溯', 'Audit logs are persisted automatically on save with batch and item traceability')}</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                handleClose();
              }}
              className="h-8 text-xs px-4"
            >
              {t('关闭', 'Close')}
            </Button>
          </div>
        </div>
        {/* 抽屉内筛选 Popover 专用挂载点：位于 .aw-drawer-overlay 层叠上下文之上且不被 panel overflow 裁切 */}
        <div ref={setPopoverContainer} onClick={(e) => e.stopPropagation()} />
      </div>,
      document.body,
    );
  },
);

export default ConfigAuditDrawer;
