import React, { memo, useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Layers,
  X,
  Plus,
  Trash2,
  Check,
  Search,
  Sparkles,
  Sliders,
  BarChart3,
  RotateCcw,
  Lock,
  ShieldCheck,
  Info,
  Loader2,
  AlertTriangle,
  History,
  CheckCircle2,
  AlertCircle,
  Minus,
  ExternalLink,
  Clock,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import { Input } from '@client/src/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@client/src/components/ui/select';
import { toast } from 'sonner';
import { tStatic, tdStatic, useLocale } from '@/i18n';
import { CountryFilterPopover } from '../../components/business-ui/SpuFilterPopovers';
import { useInventoryAccess } from '@client/src/hooks/use-inventory-access';
import type { CountrySizeCurvePreset, DecisionCountryName } from '@shared/daily-inventory-v2';
import { normalizeCategoryName, normalizeCountryName } from '@shared/color-size-allocation';
import { compareReplenishmentSizesAsc } from '@shared/style-code-format';
import { formatAuditTimestamp } from './config-change-service';
import {
  ALLOCATION_COUNTRIES,
  getCachedSizeCurves,
  fetchCountrySizeCurves,
  fetchSmoothedSizeCurveReference,
  saveCustomSizeCurve,
  deleteCustomSizeCurve,
  resetOfficialSizeCurve,
  setDefaultSizeCurve,
  setSizeCurveActive,
  restoreSizeCurveVersion,
  fetchSizeCurveHistory,
  fetchAllSizeCurveHistory,
  isOfficialSizeCurveModified,
  type SizeCurveHistoryEntry,
  type SmoothedSizeCurveReferenceItem,
  type SmoothedSizeCurveReferenceOutput,
} from './allocation-config-service';
import { UniversalLink } from '@/platform-kit/components/UniversalLink';
import { MaintenanceProgress } from './MaintenanceProgress';
import { MAINTENANCE_SAVED_MESSAGE } from '@shared/maintenance-batch';
import { formatCurvePercent, toPercentRatios, toStoredRatios } from '@shared/size-curve-ratio-scale';
import { parseActorIdentity } from '@client/src/lib/user-id';
import { ApprovalUserAvatar, ApprovalUserName } from './ApprovalUserAvatar';

interface SizeCurveDrawerProps {
  open: boolean;
  onClose: () => void;
  selectedCountry: DecisionCountryName;
  onApplyCurveToSpu?: (curve: CountrySizeCurvePreset) => void;
  currentTemplateId?: string;
}

export function deriveCurveSizeSegment(
  curve: Pick<CountrySizeCurvePreset, 'sizeSegment' | 'ratios'>,
): string | null {
  const explicit = String(curve.sizeSegment ?? '').trim();
  if (explicit) return explicit;
  const nums = Object.keys(curve.ratios ?? {})
    .map((key) => Number.parseInt(key.replace(/[^\d]/g, ''), 10))
    .filter((num) => Number.isFinite(num) && num >= 20 && num <= 50)
    .sort((a, b) => a - b);
  if (nums.length === 0) return null;
  return `${nums[0]}-${nums[nums.length - 1]}`;
}

export function matchSmoothedReferenceForCurve(
  curve: Pick<CountrySizeCurvePreset, 'id' | 'country' | 'category' | 'sizeSegment' | 'ratios'>,
  reference: SmoothedSizeCurveReferenceOutput | null | undefined,
): SmoothedSizeCurveReferenceItem | null {
  if (!reference || reference.status !== 'ready' || !Array.isArray(reference.items)) {
    return null;
  }
  const targetCountry = normalizeCountryName(curve.country);
  const byId = reference.items.find(
    (item) =>
      item.currentTemplateId &&
      item.currentTemplateId === curve.id &&
      normalizeCountryName(item.country) === targetCountry,
  );
  if (byId) return byId;

  const targetCategory = normalizeCategoryName(curve.category);
  const targetSegment = deriveCurveSizeSegment(curve);
  if (!targetSegment) return null;
  return (
    reference.items.find(
      (item) =>
        normalizeCountryName(item.country) === targetCountry &&
        normalizeCategoryName(item.category) === targetCategory &&
        String(item.sizeSegment ?? '').trim() === targetSegment,
    ) ?? null
  );
}

export function buildDraftFromSmoothedReference(
  editingCurve: CountrySizeCurvePreset,
  smoothedItem: SmoothedSizeCurveReferenceItem,
): {
  nextCurve: CountrySizeCurvePreset;
  nextInputDrafts: Record<string, string>;
} {
  const existingKeys = Object.keys(editingCurve.ratios ?? {});
  const preferSuffix = existingKeys.some((k) => k.trim().endsWith('码'));
  const existingByCleanSize = new Map<string, string>();
  for (const key of existingKeys) {
    const clean = key.replace(/码$/, '').trim();
    if (clean && !existingByCleanSize.has(clean)) {
      existingByCleanSize.set(clean, key);
    }
  }

  const nextRatios: Record<string, number> = {};
  const nextInputDrafts: Record<string, string> = {};
  const sortedEntries = Object.entries(smoothedItem.smoothedRatios ?? {}).sort(([a], [b]) =>
    compareReplenishmentSizesAsc(a, b),
  );

  for (const [rawSize, rawPct] of sortedEntries) {
    const cleanSize = rawSize.replace(/码$/, '').trim();
    if (!cleanSize) continue;
    const pct = Math.max(0, Number((Number(rawPct) || 0).toFixed(2)));
    const targetKey =
      existingByCleanSize.get(cleanSize) ?? (preferSuffix ? `${cleanSize}码` : cleanSize);
    nextRatios[targetKey] = pct;
    nextInputDrafts[targetKey] = formatCurvePercent(pct);
  }

  return {
    nextCurve: {
      ...editingCurve,
      ratios: nextRatios,
    },
    nextInputDrafts,
  };
}

export function computeDraftSmoothedDeviations(
  draftRatiosPct: Readonly<Record<string, number>>,
  smoothedItem: SmoothedSizeCurveReferenceItem,
) {
  const draftByCleanSize = new Map<string, number>();
  for (const [rawSize, val] of Object.entries(draftRatiosPct ?? {})) {
    const clean = rawSize.replace(/码$/, '').trim();
    if (!clean) continue;
    draftByCleanSize.set(clean, Number(val) || 0);
  }

  const allSizes = [
    ...new Set([
      ...Object.keys(smoothedItem.smoothedRatios ?? {}).map((s) => s.replace(/码$/, '').trim()),
      ...draftByCleanSize.keys(),
    ]),
  ]
    .filter(Boolean)
    .sort(compareReplenishmentSizesAsc);

  const deviations = allSizes.map((size) => {
    const smoothedPct = Number((smoothedItem.smoothedRatios[size] ?? 0).toFixed(2));
    const draftPct = Number((draftByCleanSize.get(size) ?? 0).toFixed(2));
    const diffPct = Number((smoothedPct - draftPct).toFixed(2));
    return {
      size,
      smoothedPct,
      draftPct,
      diffPct,
      absDiffPct: Math.abs(diffPct),
    };
  });

  const maxDeviation =
    deviations.length > 0
      ? deviations.reduce((best, item) => (item.absDiffPct > best.absDiffPct ? item : best), deviations[0])
      : null;

  return { deviations, maxDeviation };
}

function deriveSizeSegmentFromRatios(ratios: Record<string, number>, fallback = ''): string {
  const nums = Object.keys(ratios)
    .map((key) => parseFloat(key.replace(/[^\d.]/g, '')))
    .filter((num) => Number.isFinite(num))
    .sort((a, b) => a - b);
  if (nums.length === 0) return fallback;
  return `${nums[0]}-${nums[nums.length - 1]}`;
}

function historyActionBadgeClass(actionType: SizeCurveHistoryEntry['actionType']): string {
  switch (actionType) {
    case 'enable':
    case 'create':
      return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    case 'disable':
      return 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30';
    case 'delete':
      return 'bg-destructive/10 text-destructive border-destructive/30';
    case 'reset':
    case 'restore':
      return 'bg-primary/10 text-primary border-primary/30';
    case 'baseline':
      return 'bg-muted text-muted-foreground border-border';
    case 'update':
    default:
      return 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30';
  }
}

function historySourceBadgeClass(source: SizeCurveHistoryEntry['source']): string {
  switch (source) {
    case 'bitable_sync':
      return 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30';
    case 'approval':
      return 'bg-primary/10 text-primary border-primary/30';
    case 'baseline':
      return 'bg-muted text-muted-foreground border-border';
    case 'web':
    default:
      return 'bg-muted/60 text-foreground border-border/70';
  }
}

function filterHistoryEntries(
  entries: readonly SizeCurveHistoryEntry[],
  filter: 'all' | 'ratio' | 'status' | 'bitable_sync',
): SizeCurveHistoryEntry[] {
  return entries.filter((entry) => {
    if (filter === 'all') return true;
    if (filter === 'bitable_sync') return entry.source === 'bitable_sync';
    if (filter === 'status') {
      return entry.actionType === 'enable' || entry.actionType === 'disable' || Boolean(entry.statusChange);
    }
    return entry.ratioDiffs.length > 0 || entry.actionType === 'update' || entry.actionType === 'reset' || entry.actionType === 'restore' || entry.actionType === 'create';
  });
}

const SizeCurveHistoryRowCard: React.FC<{
  row: SizeCurveHistoryEntry;
  showTemplateHeader?: boolean;
  canRestoreAction?: boolean;
  isBusy?: boolean;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onRestoreClick?: () => void;
}> = ({
  row,
  showTemplateHeader = false,
  canRestoreAction = false,
  isBusy = false,
  isExpanded,
  onToggleExpand,
  onRestoreClick,
}) => {
  const { t, tf, td } = useLocale();
  const versionText =
    typeof row.previousVersion === 'number' &&
    typeof row.version === 'number' &&
    row.previousVersion !== row.version
      ? `v${row.previousVersion} → v${row.version}`
      : typeof row.version === 'number'
        ? `v${row.version}`
        : '-';
  const ratioEntries = row.ratios
    ? Object.entries(row.ratios).sort(([a], [b]) => compareReplenishmentSizesAsc(a, b))
    : [];
  const actor = parseActorIdentity(row.actorId, t('系统', 'System'));
  const actionDisplay =
    row.actionLabel === '设为默认' ? t('设为默认', 'Set Default') : td(row.actionLabel);

  return (
    <div className="flex flex-col gap-1.5 border border-border/70 rounded-sm px-2.5 py-2 text-[11px] bg-background">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className={`inline-flex items-center px-1.5 py-0.5 rounded-sm border text-[10px] font-medium ${historyActionBadgeClass(row.actionType)}`}>
            {actionDisplay}
          </span>
          <span className={`inline-flex items-center px-1.5 py-0.5 rounded-sm border text-[10px] ${historySourceBadgeClass(row.source)}`}>
            {td(row.sourceLabel)}
          </span>
          <span className="font-mono font-semibold text-foreground">{versionText}</span>
          {row.isActive !== null && (
            <span className="text-[10px] px-1 rounded-sm bg-muted text-muted-foreground">
              {row.isActive ? t('启用', 'Enabled') : t('停用', 'Disabled')}
            </span>
          )}
          {showTemplateHeader && (
            <span className="font-medium text-foreground truncate max-w-[200px]" title={td(row.templateName)}>
              {td(row.templateName)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px] font-mono text-muted-foreground flex items-center gap-1">
            <Clock className="w-2.5 h-2.5" />
            {row.createdAt ? formatAuditTimestamp(row.createdAt) : t('初始基准', 'Initial Baseline')}
          </span>
          {canRestoreAction && row.canRestore && onRestoreClick && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-6 text-[10.5px] px-2 shrink-0"
              disabled={isBusy}
              onClick={onRestoreClick}
            >
              {t('回退到此版本', 'Rollback to Version')}
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5" title={row.actorId || t('系统', 'System')}>
          <ApprovalUserAvatar
            userId={actor.userId}
            userName={actor.userName}
            size={16}
            system={actor.isSystem}
          />
          <ApprovalUserName
            userId={actor.userId}
            userName={actor.userName}
            fallback={actor.displayName}
            className="font-medium text-foreground/90"
          />
          {actor.tag && (
            <Badge variant="outline" className="text-[10px] h-4 px-1 font-normal">
              {td(actor.tag)}
            </Badge>
          )}
        </span>
        {row.remark && (
          <span className="text-foreground/85 truncate max-w-[360px]" title={td(row.remark)}>
            {tf('备注：{remark}', 'Note: {remark}', { remark: td(row.remark) })}
          </span>
        )}
      </div>

      {row.statusChange && (
        <div className="flex items-center gap-1.5 text-[10.5px] px-2 py-1 rounded-sm bg-muted/40 border border-border/50 w-fit">
          <span className="text-muted-foreground">{t('状态流转：', 'Status: ')}</span>
          <span className="text-muted-foreground">{row.statusChange.from ? t('启用', 'Enabled') : t('停用', 'Disabled')}</span>
          <ArrowRight className="w-3 h-3 text-muted-foreground" />
          <span className="font-semibold text-foreground">{row.statusChange.to ? t('启用', 'Enabled') : t('停用', 'Disabled')}</span>
        </div>
      )}

      {row.ratioDiffs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {row.ratioDiffs.map((diff) => {
            const oldStr = diff.oldRatio === null ? '-' : `${formatCurvePercent(diff.oldRatio * 100)}%`;
            const newStr = diff.newRatio === null ? t('已删', 'Removed') : `${formatCurvePercent(diff.newRatio * 100)}%`;
            const deltaStr = `${diff.deltaPp >= 0 ? '+' : ''}${formatCurvePercent(diff.deltaPp)}pp`;
            const sizeLabel = diff.size === '均码' ? t('均码', 'One Size') : tf('{sz}码', 'Size {sz}', { sz: diff.size });
            return (
              <span
                key={diff.size}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm bg-muted/40 border border-border/60 font-mono text-[10px]"
              >
                <span className="font-semibold text-foreground">{sizeLabel}</span>
                <span className="text-muted-foreground">{oldStr}</span>
                <ArrowRight className="w-2.5 h-2.5 text-muted-foreground" />
                <span className="text-foreground">{newStr}</span>
                <span className={diff.deltaPp >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                  ({deltaStr})
                </span>
              </span>
            );
          })}
        </div>
      )}

      {ratioEntries.length > 0 && (
        <div className="flex flex-col gap-1 pt-0.5">
          <button
            type="button"
            onClick={onToggleExpand}
            className="inline-flex items-center gap-1 text-[10px] text-primary hover:underline w-fit cursor-pointer"
          >
            {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            {isExpanded ? t('收起完整比例快照', 'Collapse Full Snapshot') : tf('查看当时完整比例 ({count}码)', 'View Full Snapshot ({count} sizes)', { count: ratioEntries.length })}
          </button>
          {isExpanded && (
            <div className="flex flex-wrap items-center gap-1 p-1.5 rounded-sm bg-muted/30 border border-border/50">
              {ratioEntries.map(([sz, r]) => (
                <span key={sz} className="px-1.5 py-0.5 rounded-sm bg-background border border-border/60 font-mono text-[10px]">
                  {sz === '均码' ? t('均码', 'One Size') : tf('{sz}码', 'Size {sz}', { sz: sz.replace(/码$/, '') })}: <strong>{formatCurvePercent(Number(r) * 100)}%</strong>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export function renderSmoothedEmptyReason(refOutput: SmoothedSizeCurveReferenceOutput | null): string {
  if (!refOutput) return tStatic('7 日平滑参考加载中或暂未返回数据，可继续手动维护。', '7D smoothed reference is loading or unavailable; manual editing remains available.');
  if (refOutput.status === 'table_not_ready') {
    return refOutput.message
      ? tdStatic(refOutput.message)
      : tStatic('尺码曲线每日原始归档表尚未就绪，暂展示现行模板。', 'Daily size-curve archive table is not ready yet; showing active templates.');
  }
  if (refOutput.status === 'degraded') {
    return refOutput.message
      ? tdStatic(refOutput.message)
      : tStatic('7 日平滑参考暂不可用，不影响当前模板维护。', '7D smoothed reference unavailable; template editing is unaffected.');
  }
  if (refOutput.status === 'empty') {
    return refOutput.message
      ? tdStatic(refOutput.message)
      : tStatic('暂无 7 日平滑归档数据（需先累计每日快照归档）。', 'No 7D smoothed archive data yet (requires daily snapshot accumulation).');
  }
  return tStatic('当前条件暂无对应的 7 日平滑参考项。', 'No matching 7D smoothed reference for current criteria.');
}

export const SizeCurveDrawer: React.FC<SizeCurveDrawerProps> = memo(({
  open,
  onClose,
  selectedCountry,
  onApplyCurveToSpu,
  currentTemplateId,
}) => {
  const { t, tf, td, tc } = useLocale();
  const [activeCountry, setActiveCountry] = useState<DecisionCountryName>(selectedCountry);
  const [curves, setCurves] = useState<CountrySizeCurvePreset[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [loadState, setLoadState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editingCurve, setEditingCurve] = useState<CountrySizeCurvePreset | null>(null);
  const [editingRemark, setEditingRemark] = useState('');
  const [newSizeName, setNewSizeName] = useState('');
  // 输入框原始文本缓冲：受控回写会把 "0." 之类中间态抹掉，导致 0.03 打不进去
  const [sizeInputDrafts, setSizeInputDrafts] = useState<Record<string, string>>({});
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'reset'; curve: CountrySizeCurvePreset }
    | { type: 'toggle'; curve: CountrySizeCurvePreset; isActive: boolean }
    | { type: 'restore'; curve: CountrySizeCurvePreset; version?: number | null; auditId?: string | null }
    | null
  >(null);
  const [actionRemark, setActionRemark] = useState('');
  const [historyCurve, setHistoryCurve] = useState<CountrySizeCurvePreset | null>(null);
  const [historyRows, setHistoryRows] = useState<SizeCurveHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'ratio' | 'status'>('all');
  const [expandedSnapshotIds, setExpandedSnapshotIds] = useState<Set<string>>(new Set());
  const [allHistoryOpen, setAllHistoryOpen] = useState(false);
  const [allHistoryRows, setAllHistoryRows] = useState<SizeCurveHistoryEntry[]>([]);
  const [allHistoryTotal, setAllHistoryTotal] = useState(0);
  const [allHistoryLimit, setAllHistoryLimit] = useState(120);
  const [allHistoryLoading, setAllHistoryLoading] = useState(false);
  const [allHistoryError, setAllHistoryError] = useState<string | null>(null);
  const [allHistoryFilter, setAllHistoryFilter] = useState<'all' | 'ratio' | 'status' | 'bitable_sync'>('all');
  const [smoothedRef, setSmoothedRef] = useState<SmoothedSizeCurveReferenceOutput | null>(null);
  const [smoothedLoading, setSmoothedLoading] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const listReqIdRef = useRef(0);
  const curveHistoryReqIdRef = useRef(0);
  const allHistoryReqIdRef = useRef(0);
  const activeCountryRef = useRef(activeCountry);
  activeCountryRef.current = activeCountry;
  const historyCurveIdRef = useRef<string | null>(historyCurve?.id ?? null);
  historyCurveIdRef.current = historyCurve?.id ?? null;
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
    }, 200);
  }, []);

  useEffect(() => {
    if (!open) {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
      closingRef.current = false;
      setIsClosing(false);
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (editingCurve) {
        if (pendingAction !== 'save') setEditingCurve(null);
        return;
      }
      handleClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [open, handleClose, editingCurve, pendingAction]);

  const access = useInventoryAccess();
  const isAdmin = access.canApplyDirectly || access.role === 'inventory_admin';
  const canApplyDirectly = access.canApplyDirectly;
  const canSubmit = access.canSubmitApproval;

  React.useEffect(() => {
    if (!open) {
      listReqIdRef.current += 1;
      curveHistoryReqIdRef.current += 1;
      allHistoryReqIdRef.current += 1;
      setEditingCurve(null);
      setEditingRemark('');
      setSizeInputDrafts({});
      setConfirmAction(null);
      setActionRemark('');
      setHistoryCurve(null);
      setHistoryRows([]);
      setHistoryError(null);
      setHistoryLoading(false);
      setAllHistoryOpen(false);
      setAllHistoryRows([]);
      setAllHistoryTotal(0);
      setAllHistoryLimit(120);
      setAllHistoryError(null);
      setAllHistoryLoading(false);
    }
  }, [open]);

  React.useEffect(() => {
    setActiveCountry(selectedCountry);
  }, [selectedCountry]);

  // 曲线唯一来源是服务端；加载失败直接显示失败态与重试，不回退 8.17 或本地缓存
  const reload = useCallback(async (country: DecisionCountryName, force = false): Promise<CountrySizeCurvePreset[]> => {
    const reqId = ++listReqIdRef.current;
    if (!getCachedSizeCurves(country)) {
      setLoadState('loading');
    }
    setLoadError(null);
    try {
      const items = await fetchCountrySizeCurves(country, force);
      if (reqId !== listReqIdRef.current || country !== activeCountryRef.current) {
        return [];
      }
      const countryCurves = items.filter((c) => c.country === country);
      setCurves(countryCurves);
      setHistoryCurve((prev) => (prev ? countryCurves.find((c) => c.id === prev.id) ?? prev : null));
      setLoadState('ready');
      return countryCurves;
    } catch (err) {
      if (reqId !== listReqIdRef.current || country !== activeCountryRef.current) {
        return [];
      }
      setCurves([]);
      setLoadState('error');
      const errMsg = (err as Error).message;
      setLoadError(errMsg ? tdStatic(errMsg) : tStatic('尺码曲线加载失败', 'Failed to load size curves'));
      return [];
    }
  }, []);

  const loadAllHistory = useCallback(async (country: DecisionCountryName, limit = allHistoryLimit) => {
    const reqId = ++allHistoryReqIdRef.current;
    setAllHistoryLoading(true);
    setAllHistoryError(null);
    try {
      const res = await fetchAllSizeCurveHistory(country, limit);
      if (reqId !== allHistoryReqIdRef.current || country !== activeCountryRef.current) {
        return;
      }
      setAllHistoryRows(res.items);
      setAllHistoryTotal(res.total);
    } catch (err) {
      if (reqId !== allHistoryReqIdRef.current || country !== activeCountryRef.current) {
        return;
      }
      const errMsg = (err as Error).message;
      setAllHistoryError(errMsg ? tdStatic(errMsg) : tStatic('全部历史流水读取失败', 'Failed to load full history'));
    } finally {
      if (reqId === allHistoryReqIdRef.current && country === activeCountryRef.current) {
        setAllHistoryLoading(false);
      }
    }
  }, [allHistoryLimit]);

  React.useEffect(() => {
    if (!open) return;
    curveHistoryReqIdRef.current += 1;
    allHistoryReqIdRef.current += 1;
    setConfirmAction(null);
    setActionRemark('');
    setHistoryCurve(null);
    setHistoryRows([]);
    setHistoryError(null);
    setHistoryLoading(false);
    setAllHistoryRows([]);
    setAllHistoryTotal(0);
    setAllHistoryLimit(120);
    setAllHistoryError(null);
    setAllHistoryLoading(false);
    // 每次打开或切国都强制回读服务端，避免展示过期缓存
    void reload(activeCountry, true);
  }, [open, activeCountry, reload]);

  React.useEffect(() => {
    if (!open || !allHistoryOpen) return;
    void loadAllHistory(activeCountry, allHistoryLimit);
  }, [open, activeCountry, allHistoryOpen, allHistoryLimit, loadAllHistory]);

  React.useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setSmoothedLoading(true);
    void fetchSmoothedSizeCurveReference(7)
      .then((res) => {
        if (!cancelled) setSmoothedRef(res);
      })
      .finally(() => {
        if (!cancelled) setSmoothedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // 新建自定义曲线（统一走码段模板同步表契约）
  const handleCreateNew = useCallback(() => {
    if (!isAdmin) {
      toast.error(t('仅管理员具备新建或修改尺码曲线模板的权限', 'Only admins can create or modify size curve templates'));
      return;
    }
    const newCurve: CountrySizeCurvePreset = {
      id: `custom-curve-${Date.now()}`,
      name: tf('自定义 {country} 尺码曲线', 'Custom {country} Size Curve', { country: tc(activeCountry) }),
      country: activeCountry,
      category: '女鞋',
      sizeSegment: '35-40',
      isOfficial: false,
      isOfficial817: false,
      kind: 'segment',
      isActive: true,
      ratios: { '35码': 5, '36码': 15, '37码': 30, '38码': 30, '39码': 15, '40码': 5 },
    };
    setEditingRemark('');
    setEditingCurve(newCurve);
  }, [activeCountry, isAdmin, t, tf, tc]);

  // 开始编辑已有曲线；运营提交审批，管理员直接保存。
  const handleStartEdit = useCallback((curve: CountrySizeCurvePreset) => {
    if (!canSubmit) {
      toast.error(t('当前账号权限不足，无法提交尺码模板变更', 'Insufficient permissions to submit size curve changes'));
      return;
    }
    const pctRatios = toPercentRatios(curve.ratios);
    setSizeInputDrafts({});
    setEditingRemark('');
    setEditingCurve({
      ...curve,
      ratios: pctRatios,
    });
  }, [canSubmit, t]);

  // 仅将 7 日平滑参考比例载入编辑草稿与输入缓冲，严禁自动保存或绕过审批链路
  const handleLoadSmoothedToDraft = useCallback(
    (smoothedItem: SmoothedSizeCurveReferenceItem) => {
      if (!editingCurve) return;
      const { nextCurve, nextInputDrafts } = buildDraftFromSmoothedReference(
        editingCurve,
        smoothedItem,
      );
      setEditingCurve(nextCurve);
      setSizeInputDrafts(nextInputDrafts);
      toast.info(t('已将 7 日平滑参考比例载入草稿，请核对后提交', 'Loaded 7D smoothed reference into draft. Review before submitting.'));
    },
    [editingCurve, t],
  );

  // 动态添加尺码
  const handleAddSize = useCallback((customName?: string) => {
    if (!editingCurve) return;
    const raw = (customName || newSizeName).trim();
    if (!raw) return;
    const num = parseFloat(raw.replace(/[^\d.]/g, ''));
    const sName = Number.isFinite(num) && num > 0 ? String(num) : raw.replace(/码$/, '');
    if (editingCurve.ratios[sName] !== undefined || editingCurve.ratios[`${sName}码`] !== undefined) {
      toast.error(tf('尺码【{size}】已存在', 'Size [{size}] already exists', { size: sName }));
      return;
    }
    const nextRatios = {
      ...editingCurve.ratios,
      [sName]: 0,
    };
    const isAutoCustomSegment =
      !editingCurve.isOfficial &&
      !editingCurve.isOfficial817 &&
      (!editingCurve.sizeSegment || editingCurve.sizeSegment === deriveSizeSegmentFromRatios(editingCurve.ratios));
    setEditingCurve({
      ...editingCurve,
      ratios: nextRatios,
      ...(isAutoCustomSegment ? { sizeSegment: deriveSizeSegmentFromRatios(nextRatios, editingCurve.sizeSegment) } : {}),
    });
    setNewSizeName('');
  }, [editingCurve, newSizeName, tf]);

  // 删除单个尺码
  const handleRemoveSize = useCallback((sz: string) => {
    if (!editingCurve) return;
    const keys = Object.keys(editingCurve.ratios);
    if (keys.length <= 1) {
      toast.error(t('尺码曲线至少需要保留 1 个有效尺码', 'Size curve must retain at least 1 active size'));
      return;
    }
    const next = { ...editingCurve.ratios };
    delete next[sz];
    const isAutoCustomSegment =
      !editingCurve.isOfficial &&
      !editingCurve.isOfficial817 &&
      (!editingCurve.sizeSegment || editingCurve.sizeSegment === deriveSizeSegmentFromRatios(editingCurve.ratios));
    setEditingCurve({
      ...editingCurve,
      ratios: next,
      ...(isAutoCustomSegment ? { sizeSegment: deriveSizeSegmentFromRatios(next, editingCurve.sizeSegment) } : {}),
    });
  }, [editingCurve, t]);

  // 一键配平到 100%（采用万分比最大余数法均匀消差，避免尾差集中到最后一码；并清空输入草稿缓冲）
  const handleAutoBalance = useCallback(() => {
    if (!editingCurve) return;
    const entries = Object.entries(editingCurve.ratios);
    if (entries.length === 0) return;

    const totalBp = 10_000;
    const weights = entries.map(([, v]) => Math.max(0, Number(v) || 0));
    const sumInPct = weights.reduce((sum, v) => sum + v, 0);
    const shares = weights.map((w) => {
      const exactBp = sumInPct > 0 ? (w / sumInPct) * totalBp : totalBp / entries.length;
      const floorBp = Math.floor(exactBp);
      return { floorBp, rem: exactBp - floorBp };
    });
    const baseSum = shares.reduce((sum, item) => sum + item.floorBp, 0);
    const missing = totalBp - baseSum;
    const order = shares
      .map((item, idx) => ({ idx, rem: item.rem }))
      .sort((a, b) => b.rem - a.rem || a.idx - b.idx);
    for (let i = 0; i < missing; i += 1) {
      const target = order[i % order.length];
      shares[target.idx].floorBp += 1;
    }

    const nextRatios: Record<string, number> = {};
    entries.forEach(([sz], idx) => {
      nextRatios[sz] = Number((shares[idx].floorBp / 100).toFixed(2));
    });
    setSizeInputDrafts({});
    setEditingCurve({
      ...editingCurve,
      ratios: nextRatios,
    });
    toast.success(t('已自动按比例配平为 100%', 'Auto-balanced proportionally to 100%'));
  }, [editingCurve, t]);

  const handleOpenHistory = useCallback(async (curve: CountrySizeCurvePreset) => {
    const reqId = ++curveHistoryReqIdRef.current;
    historyCurveIdRef.current = curve.id;
    setHistoryCurve(curve);
    setHistoryRows([]);
    setHistoryError(null);
    setHistoryFilter('all');
    setExpandedSnapshotIds(new Set());
    setHistoryLoading(true);
    try {
      const output = await fetchSizeCurveHistory(curve.id);
      if (
        reqId !== curveHistoryReqIdRef.current ||
        historyCurveIdRef.current !== curve.id ||
        curve.country !== activeCountryRef.current
      ) {
        return;
      }
      setHistoryRows(output.items);
    } catch (err) {
      if (
        reqId !== curveHistoryReqIdRef.current ||
        historyCurveIdRef.current !== curve.id ||
        curve.country !== activeCountryRef.current
      ) {
        return;
      }
      const errMsg = (err as Error).message;
      setHistoryError(errMsg ? tdStatic(errMsg) : tStatic('历史版本读取失败', 'Failed to load version history'));
    } finally {
      if (
        reqId === curveHistoryReqIdRef.current &&
        historyCurveIdRef.current === curve.id &&
        curve.country === activeCountryRef.current
      ) {
        setHistoryLoading(false);
      }
    }
  }, []);

  // 保存正在编辑的模板：失败保留草稿，不做乐观成功
  const handleSaveEditing = useCallback(async () => {
    if (!editingCurve) return;
    if (!canSubmit) {
      toast.error(t('当前账号权限不足，无法提交尺码模板变更', 'Insufficient permissions to submit size curve changes'));
      return;
    }
    const sumPct = Object.values(editingCurve.ratios).reduce((acc, v) => acc + (Number(v) || 0), 0);
    if (Math.abs(sumPct - 100) > 0.01) {
      toast.error(tf('尺码比例之和当前为 {pct}%，必须配平为 100% 才能保存', 'Size ratios sum to {pct}%; must equal 100% to save', { pct: formatCurvePercent(sumPct) }));
      return;
    }
    // 保存时不改变尺码键名，只把百分比换算回 0~1，避免键名重写引入重复尺码
    const orderedKeys = Object.keys(editingCurve.ratios)
      .sort((a, b) => (parseFloat(a.replace(/[^\d.]/g, '')) || 0) - (parseFloat(b.replace(/[^\d.]/g, '')) || 0));
    const normalizedRatios = toStoredRatios(
      Object.fromEntries(orderedKeys.map((key) => [key, editingCurve.ratios[key]])),
    );

    const resolvedSegment = (editingCurve.sizeSegment || '').trim() || deriveSizeSegmentFromRatios(normalizedRatios);
    const finalCurve: CountrySizeCurvePreset = {
      ...editingCurve,
      sizeSegment: resolvedSegment,
      ratios: normalizedRatios,
    };
    const targetCountry = activeCountry;
    const remarkText = editingRemark.trim() || undefined;

    setPendingAction('save');
    try {
      const receipt = await saveCustomSizeCurve(finalCurve, remarkText);
      if (receipt.mode === 'collecting') throw new Error(t('变更仍在收集，尚未提交审批', 'Changes are still collecting and not yet submitted for approval'));
      setEditingCurve(null);
      setEditingRemark('');
      setSizeInputDrafts({});
      if (receipt.mode === 'pending') {
        toast.info(t('已提交尺码模板变更审批，审批通过后生效', 'Submitted size curve change for approval; takes effect once approved'));
        return;
      }
      if (activeCountryRef.current === targetCountry) {
        const refreshedCurves = await reload(targetCountry, true);
        const updatedCurve = refreshedCurves.find((c) => c.id === finalCurve.id);
        if (
          activeCountryRef.current === targetCountry &&
          historyCurveIdRef.current === finalCurve.id &&
          updatedCurve
        ) {
          void handleOpenHistory(updatedCurve);
        }
        if (activeCountryRef.current === targetCountry && allHistoryOpen) {
          void loadAllHistory(targetCountry);
        }
      }
      toast.success(td(MAINTENANCE_SAVED_MESSAGE));
    } catch (err) {
      toast.error(tf('提交失败，草稿已保留：{msg}', 'Submit failed (draft preserved): {msg}', { msg: td((err as Error).message) }));
    } finally {
      setPendingAction(null);
    }
  }, [editingCurve, editingRemark, canSubmit, activeCountry, reload, handleOpenHistory, allHistoryOpen, loadAllHistory, t, tf, td]);

  // 删除自定义模板
  const handleDelete = useCallback(async (curve: CountrySizeCurvePreset, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isAdmin) {
      toast.error(t('仅管理员具备删除模板权限', 'Only admins can delete templates'));
      return;
    }
    const targetCountry = activeCountry;
    setPendingAction(`delete-${curve.id}`);
    try {
      await deleteCustomSizeCurve(curve);
      if (historyCurveIdRef.current === curve.id) {
        curveHistoryReqIdRef.current += 1;
        historyCurveIdRef.current = null;
        setHistoryCurve(null);
        setHistoryRows([]);
        setHistoryLoading(false);
      }
      if (activeCountryRef.current === targetCountry) {
        await reload(targetCountry, true);
        if (activeCountryRef.current === targetCountry && allHistoryOpen) {
          void loadAllHistory(targetCountry);
        }
      }
      toast.info(canApplyDirectly ? td(MAINTENANCE_SAVED_MESSAGE) : t('已提交删除尺码模板的变更', 'Submitted request to delete size curve template'));
    } catch (err) {
      toast.error(tf('删除失败：{msg}', 'Delete failed: {msg}', { msg: td((err as Error).message) }));
    } finally {
      setPendingAction(null);
    }
  }, [activeCountry, isAdmin, canApplyDirectly, reload, allHistoryOpen, loadAllHistory, t, tf, td]);

  // 设为默认基准
  const handleSetDefault = useCallback(async (curve: CountrySizeCurvePreset, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canSubmit) {
      toast.error(t('当前账号权限不足，无法变更默认基准', 'Insufficient permissions to change default baseline'));
      return;
    }
    const targetCountry = activeCountry;
    setPendingAction(`default-${curve.id}`);
    try {
      await setDefaultSizeCurve(curve);
      if (activeCountryRef.current === targetCountry) {
        await reload(targetCountry, true);
      }
      if (canApplyDirectly) {
        toast.success(tf('已将【{name}】设为 {category} 默认基准', 'Set [{name}] as default baseline for {category}', { name: td(curve.name), category: td(curve.category) }));
      } else {
        toast.info(t('已提交设为默认基准的审批申请', 'Submitted approval request to set default baseline'));
      }
    } catch (err) {
      toast.error(tf('设为默认基准失败：{msg}', 'Failed to set default baseline: {msg}', { msg: td((err as Error).message) }));
    } finally {
      setPendingAction(null);
    }
  }, [activeCountry, canSubmit, canApplyDirectly, reload, t, tf, td]);

  // 确认后执行的重置 / 启停 / 回退
  const handleConfirmPendingAction = useCallback(async () => {
    if (!confirmAction || pendingAction !== null) return;
    const { curve } = confirmAction;
    const targetCountry = activeCountry;
    const remarkText = actionRemark.trim() || undefined;
    setPendingAction('confirm');
    try {
      if (confirmAction.type === 'reset') {
        await resetOfficialSizeCurve(curve, remarkText);
        toast.info(canApplyDirectly ? td(MAINTENANCE_SAVED_MESSAGE) : t('已提交重置模板审批，保存后待下一次定时快照用于计算', 'Submitted template reset for approval; takes effect on next snapshot update'));
      } else if (confirmAction.type === 'toggle') {
        await setSizeCurveActive(curve, confirmAction.isActive, remarkText);
        toast.info(canApplyDirectly ? td(MAINTENANCE_SAVED_MESSAGE) : confirmAction.isActive ? t('已提交启用该码段模板的变更', 'Submitted request to enable template') : t('已提交停用该码段模板的变更', 'Submitted request to disable template'));
      } else {
        const versionParam =
          typeof confirmAction.version === 'number' && Number.isFinite(confirmAction.version) && confirmAction.version > 0
            ? confirmAction.version
            : undefined;
        await restoreSizeCurveVersion(curve, versionParam, remarkText, confirmAction.auditId ?? undefined);
        const label = versionParam ? `v${versionParam}` : t('历史快照', 'historical snapshot');
        toast.info(canApplyDirectly ? td(MAINTENANCE_SAVED_MESSAGE) : tf('已提交回退到 {label} 的审批，保存后待下一次定时快照用于计算', 'Submitted rollback to {label} for approval; takes effect on next snapshot update', { label }));
      }
      setConfirmAction(null);
      setActionRemark('');
      if (activeCountryRef.current === targetCountry) {
        const refreshedCurves = await reload(targetCountry, true);
        const updatedCurve = refreshedCurves.find((c) => c.id === curve.id);
        if (
          activeCountryRef.current === targetCountry &&
          historyCurveIdRef.current === curve.id &&
          updatedCurve
        ) {
          void handleOpenHistory(updatedCurve);
        }
        if (activeCountryRef.current === targetCountry && allHistoryOpen) {
          void loadAllHistory(targetCountry);
        }
      }
    } catch (err) {
      toast.error(tf('提交失败：{msg}', 'Submit failed: {msg}', { msg: td((err as Error).message) }));
    } finally {
      setPendingAction(null);
    }
  }, [confirmAction, pendingAction, actionRemark, canApplyDirectly, activeCountry, reload, handleOpenHistory, allHistoryOpen, loadAllHistory, t, tf, td]);

  const editingSumPct = useMemo(() => {
    if (!editingCurve) return 0;
    return Object.values(editingCurve.ratios).reduce((acc, v) => acc + (Number(v) || 0), 0);
  }, [editingCurve]);
  const isEditingBalanced = Math.abs(editingSumPct - 100) < 0.01;

  const editingMatchedSmoothed = useMemo(() => {
    if (!editingCurve) return null;
    return matchSmoothedReferenceForCurve(editingCurve, smoothedRef);
  }, [editingCurve, smoothedRef]);

  const editingSmoothedDiff = useMemo(() => {
    if (!editingCurve || !editingMatchedSmoothed) return null;
    return computeDraftSmoothedDeviations(editingCurve.ratios, editingMatchedSmoothed);
  }, [editingCurve, editingMatchedSmoothed]);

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
        className={`aw-drawer-panel w-full max-w-[640px] ${isClosing ? 'is-closing' : ''}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="size-curve-drawer-title"
      >
        {/* 1. 标准抽屉头部 */}
        <div className="aw-drawer-header">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-primary shrink-0" />
            <h2 id="size-curve-drawer-title" className="text-sm font-semibold text-foreground m-0 shrink-0">
              {t('标准尺码曲线模板库', 'Standard Size Curve Templates')}
            </h2>
            <span className="text-[11px] text-muted-foreground font-mono truncate">
              {tf('{country} · {count} 个模板', '{country} · {count} templates', { country: tc(activeCountry), count: curves.length })}
            </span>
            {!canApplyDirectly && (
              <span className="inline-flex items-center gap-0.5 text-[10px] text-muted-foreground shrink-0">
                {!canSubmit && <Lock aria-hidden="true" className="w-2.5 h-2.5" />}
                {access.loading ? t('核验权限中', 'Checking access') : canSubmit ? t('可提审', 'Can Submit') : t('只读', 'Read-only')}
              </span>
            )}
            <UniversalLink
              to="https://example.invalid/opsgrid/sources/size-curves"
              target="_blank"
              rel="noopener noreferrer"
              title={t('打开在线多维表格【标准尺码曲线】底座数据表', 'Open online base table [Standard Size Curves]')}
              className="ml-auto shrink-0 inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-primary transition-colors"
            >
              <ExternalLink className="w-3 h-3" />
              {t('底座表', 'Base Sheet')}
            </UniversalLink>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => {
              e.stopPropagation();
              handleClose();
            }}
            aria-label={t('关闭抽屉', 'Close drawer')}
            className="h-7 w-7 text-muted-foreground hover:text-foreground shrink-0"
          >
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* 2. 顶部固定工具栏：搜索 + 国家选择 + 新建按钮 */}
        <div className="aw-drawer-toolbar shrink-0 flex items-center gap-2 px-4 py-2.5 border-b border-border bg-card">
          <div className="relative flex-1 min-w-0 flex items-center">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('搜索模板名称或尺码段...', 'Search template name or size range...')}
              className="w-full h-8 text-xs pl-8 pr-7 bg-background border border-border rounded-sm focus:outline-none focus:ring-1 focus:ring-primary"
            />
            {searchTerm && (
              <button
                type="button"
                className="absolute right-2 flex items-center justify-center w-4 h-4 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted"
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={() => setSearchTerm('')}
                aria-label={t('清空搜索', 'Clear search')}
                title={t('清空搜索', 'Clear search')}
              >
                <X size={12} />
              </button>
            )}
          </div>

          <CountryFilterPopover
            value={activeCountry}
            options={ALLOCATION_COUNTRIES.map((c) => ({ key: c, label: c }))}
            onChange={(val) => setActiveCountry(val as DecisionCountryName)}
            label={t('国家:', 'Site:')}
            title={t('销售国家切换', 'Switch Sales Market')}
            allKey=""
            showIcon={false}
          />

          <Button
            size="sm"
            variant={allHistoryOpen ? 'default' : 'outline'}
            onClick={() => setAllHistoryOpen((prev) => !prev)}
            className="h-8 text-xs px-2.5 gap-1 rounded-[var(--radius-sm,6px)] font-medium shrink-0"
            title={t('查看当前国家尺码曲线的全部修改、启停与多维表同步流水', 'View all size curve edits, status changes & sheet sync logs')}
          >
            <History className="w-3.5 h-3.5" />
            {t('全部历史', 'All History')}
          </Button>

          {isAdmin && canSubmit && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleCreateNew}
              className="h-8 text-xs px-2.5 gap-1 text-primary hover:text-primary hover:bg-primary/10 border-primary/40 rounded-[var(--radius-sm,6px)] font-medium shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('新建曲线', 'New Curve')}
            </Button>
          )}
        </div>

        {/* 3. 抽屉主体 */}
        <div className="aw-drawer-body">
          <MaintenanceProgress domain="size-curve" canManage={canApplyDirectly} onSaved={() => { void reload(activeCountry, true); }} />

          {/* 新增/编辑弹层（全屏遮罩 + 毛玻璃模态面板） */}
          {editingCurve &&
            typeof document !== 'undefined' &&
            createPortal(
              <div
                className="glass-modal-backdrop fixed inset-0 z-[1200] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
                onClick={() => {
                  if (pendingAction !== 'save') setEditingCurve(null);
                }}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label={t('编辑尺码模板', 'Edit size curve template')}
                  onClick={(e) => e.stopPropagation()}
                  className="glass-modal-panel w-[min(680px,94vw)] max-h-[88vh] overflow-y-auto p-0 border border-border/80 rounded-xl bg-card text-foreground flex flex-col shadow-2xl"
                >
                  {/* 弹窗顶部栏 */}
                  <div className="glass-modal-header sticky top-0 z-10 flex items-center justify-between px-5 py-3.5 border-b border-border/60 bg-card/95 backdrop-blur-sm">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold">
                    <Sliders className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-foreground tracking-tight">
                      {t('编辑尺码曲线模板', 'Edit Size Curve Template')}
                    </div>
                    <div className="text-[11px] text-muted-foreground flex items-center gap-2 mt-0.5">
                      <span>{tc(editingCurve.country)}</span>
                      <span>•</span>
                      <span>{td(editingCurve.category)}</span>
                      <span>•</span>
                      <span className="font-mono text-primary font-medium">{td(editingCurve.name)}</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => pendingAction !== 'save' && setEditingCurve(null)}
                  disabled={pendingAction === 'save'}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 flex flex-col gap-4">
                {/* 模板基本属性卡片 */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-muted/30 border border-border/50 rounded-lg">
                  <div>
                    <label className="text-[11px] font-medium text-foreground block mb-1">{t('模板名称', 'Template Name')}</label>
                    <Input
                      value={editingCurve.name}
                      onChange={(e) => setEditingCurve({ ...editingCurve, name: e.target.value })}
                      className="h-8 text-xs bg-background"
                      placeholder={t('输入模板名称，如：印度尼西亚 女鞋 35-41', "Enter name, e.g., Indonesia Women's 35-41")}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-foreground block mb-1">{t('品类属性', 'Category')}</label>
                    <Select
                      value={editingCurve.category}
                      onValueChange={(value) => setEditingCurve({ ...editingCurve, category: value as CountrySizeCurvePreset['category'] })}
                    >
                      <SelectTrigger className="h-8 w-full px-2.5 text-xs bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="frosted-popover">
                        <SelectItem value="女鞋">{td('女鞋')}</SelectItem>
                        <SelectItem value="男鞋">{td('男鞋')}</SelectItem>
                        <SelectItem value="童鞋">{td('童鞋')}</SelectItem>
                        <SelectItem value="通用">{td('通用')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <label className="text-[11px] font-medium text-foreground block mb-1">{t('尺码段', 'Size Range')}</label>
                    <Input
                      value={editingCurve.sizeSegment || ''}
                      onChange={(e) => setEditingCurve({ ...editingCurve, sizeSegment: e.target.value })}
                      className="h-8 text-xs bg-background font-mono"
                      placeholder={t('如 35-41', 'e.g. 35-41')}
                    />
                  </div>
                </div>

                {/* 动态条形预览图 (Live Curve Preview) */}
                {(() => {
                  const sortedEntries = Object.entries(editingCurve.ratios).sort(([a], [b]) => {
                    const numA = parseFloat(a.replace(/[^\d.]/g, '')) || 0;
                    const numB = parseFloat(b.replace(/[^\d.]/g, '')) || 0;
                    return numA - numB;
                  });
                  const maxRatioVal = Math.max(...sortedEntries.map(([, v]) => Number(v) || 0), 1);

                  return (
                    <div className="p-3 bg-muted/20 border border-border/40 rounded-lg flex flex-col gap-2">
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span className="flex items-center gap-1 font-medium text-foreground">
                          <BarChart3 className="w-3.5 h-3.5 text-primary" />
                          {t('实时曲线分布预览', 'Live Curve Preview')}
                        </span>
                        <span className="text-[10px]">{t('柱高依比例自适应联动', 'Bar heights scale with ratios')}</span>
                      </div>
                      <div className="flex items-end justify-between gap-1.5 h-20 pt-2 px-2 border-b border-border/30">
                        {sortedEntries.map(([sz, val]) => {
                          const numVal = Number(val) || 0;
                          const heightPercent = Math.min(100, Math.max(8, (numVal / maxRatioVal) * 100));
                          const isMax = numVal === maxRatioVal && maxRatioVal > 0;
                          return (
                            <div key={sz} className="flex-1 flex flex-col items-center justify-end h-full gap-1 group">
                              <span className="text-[10px] font-mono text-muted-foreground group-hover:text-primary transition-colors">
                                {formatCurvePercent(numVal)}%
                              </span>
                              <div
                                style={{ height: `${heightPercent}%` }}
                                className={`w-full rounded-t transition-all duration-200 ${
                                  isMax
                                    ? 'bg-primary'
                                    : 'bg-primary/30 group-hover:bg-primary/50'
                                }`}
                              />
                              <span className="text-[11px] font-medium font-mono text-foreground pt-0.5">
                                {sz.replace(/码$/, '')}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

                {/* V10 7 日平滑参考对照区（只读对照 + 手动载入草稿，不自动保存） */}
                <div
                  className="p-3 rounded-lg border border-border/70 bg-muted/25 flex flex-col gap-2.5"
                  data-testid="size-curve-smoothed-panel"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <BarChart3 className="w-3.5 h-3.5 text-primary shrink-0" />
                        {t('V10 7 日平滑参考', 'V10 7D Smoothed Reference')}
                      </span>
                      {editingMatchedSmoothed && (
                        <span className="px-1.5 py-0.5 rounded-sm text-[10.5px] font-mono bg-primary/10 text-primary font-medium">
                          {td(editingMatchedSmoothed.sourceLabel)}
                        </span>
                      )}
                    </div>
                    {editingMatchedSmoothed && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => handleLoadSmoothedToDraft(editingMatchedSmoothed)}
                        className="h-[30px] min-h-[30px] text-xs px-3 gap-1.5 rounded-[var(--radius-sm,6px)] border-primary/40 text-primary hover:bg-primary/10 shrink-0"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {t('载入 7 日参考到草稿', 'Load 7D Ref to Draft')}
                      </Button>
                    )}
                  </div>

                  {smoothedLoading && !smoothedRef ? (
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                      <span>{t('正在读取近 7 日平滑参考数据…', 'Loading 7D smoothed reference…')}</span>
                    </div>
                  ) : editingMatchedSmoothed && editingSmoothedDiff ? (
                    <>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground font-mono">
                        <span>{tf('参与 {days} 天', '{days}d included', { days: editingMatchedSmoothed.participatingDays })}</span>
                        <span>{tf('样本 {count} SKU', 'Sample {count} SKUs', { count: editingMatchedSmoothed.latestSampleSkuCount })}</span>
                        <span>
                          {editingSmoothedDiff.maxDeviation && editingSmoothedDiff.maxDeviation.absDiffPct > 0.01
                            ? tf('最大偏移：{size} ({sign}{diff}%)', 'Max offset: {size} ({sign}{diff}%)', {
                              size: editingSmoothedDiff.maxDeviation.size === '均码' ? t('均码', 'One Size') : tf('{sz}码', 'Size {sz}', { sz: editingSmoothedDiff.maxDeviation.size }),
                              sign: editingSmoothedDiff.maxDeviation.diffPct >= 0 ? '+' : '',
                              diff: formatCurvePercent(editingSmoothedDiff.maxDeviation.diffPct),
                            })
                            : t('当前草稿与 7 日平滑一致', 'Draft matches 7D smoothed curve')}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                        {editingSmoothedDiff.deviations.map((dev) => {
                          const isMax =
                            editingSmoothedDiff.maxDeviation?.size === dev.size &&
                            dev.absDiffPct > 0.01;
                          return (
                            <div
                              key={dev.size}
                              className={`px-2 py-1.5 rounded-md border text-[10.5px] font-mono flex flex-col gap-0.5 ${
                                isMax
                                  ? 'border-amber-500/40 bg-amber-500/10'
                                  : 'border-border/60 bg-background/70'
                              }`}
                            >
                              <div className="flex items-center justify-between text-foreground font-semibold">
                                <span>{dev.size === '均码' ? t('均码', 'One Size') : tf('{sz}码', 'Size {sz}', { sz: dev.size })}</span>
                                <span className="text-primary">{formatCurvePercent(dev.smoothedPct)}%</span>
                              </div>
                              <div className="text-[10px] text-muted-foreground flex items-center justify-between">
                                <span>{tf('草稿 {pct}%', 'Draft {pct}%', { pct: formatCurvePercent(dev.draftPct) })}</span>
                                <span>
                                  {dev.diffPct >= 0 ? '+' : ''}
                                  {formatCurvePercent(dev.diffPct)}%
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Info className="w-3.5 h-3.5 shrink-0" />
                      <span>{renderSmoothedEmptyReason(smoothedRef)}</span>
                    </div>
                  )}
                </div>

                {/* 配平状态指示条 */}
                <div
                  className={`p-3 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                    isEditingBalanced
                      ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-950 dark:text-emerald-100'
                      : 'bg-amber-500/10 border-amber-500/30 text-amber-950 dark:text-amber-100'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {isEditingBalanced ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    )}
                    <div className="text-xs">
                      <span className="font-semibold">
                        {tf('当前合计: {pct}%', 'Current Total: {pct}%', { pct: formatCurvePercent(editingSumPct) })}
                      </span>
                      <span className="ml-2 font-mono text-[11px] opacity-80">
                        {isEditingBalanced
                          ? t('(完全配平 100%)', '(Balanced 100%)')
                          : tf('(偏差 {dir} {diff}%)', '(Diff {dir} {diff}%)', {
                            dir: 100 - editingSumPct > 0 ? t('少', '-') : t('多', '+'),
                            diff: formatCurvePercent(Math.abs(100 - editingSumPct)),
                          })}
                      </span>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant={isEditingBalanced ? 'outline' : 'default'}
                    size="sm"
                    onClick={handleAutoBalance}
                    className={`h-7 text-xs px-3 gap-1.5 shrink-0 ${
                      isEditingBalanced
                        ? 'border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10'
                        : 'bg-amber-600 hover:bg-amber-700 text-white shadow-xs'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {t('一键配平到100%', 'Balance to 100%')}
                  </Button>
                </div>

                {/* 尺码比例输入网格 (按自然尺码升序卡片化) */}
                <div className="flex flex-col gap-2">
                  <div className="text-xs font-medium text-foreground flex items-center justify-between">
                    <span>{t('尺码比例列表 (百分比 %)', 'Size Ratio List (%)')}</span>
                    <span className="text-[11px] text-muted-foreground font-normal">{t('支持步进微调与直接输入', 'Step or type ratios')}</span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                    {Object.entries(editingCurve.ratios)
                      .sort(([a], [b]) => {
                        const numA = parseFloat(a.replace(/[^\d.]/g, '')) || 0;
                        const numB = parseFloat(b.replace(/[^\d.]/g, '')) || 0;
                        return numA - numB;
                      })
                      .map(([sz, val]) => {
                        const currentVal = Number(val) || 0;
                        const inputText = sizeInputDrafts[sz] ?? formatCurvePercent(currentVal);
                        return (
                          <div
                            key={sz}
                            className="p-2.5 rounded-lg border border-border/70 bg-card hover:border-primary/40 hover:shadow-xs transition-all flex flex-col gap-1.5"
                          >
                            <div className="flex items-center justify-between">
                              <span className="px-1.5 py-0.5 rounded text-[11px] font-mono font-bold bg-primary/10 text-primary">
                                {sz === '均码' ? t('均码', 'One Size') : tf('{sz}码', 'Size {sz}', { sz: sz.replace(/码$/, '') })}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveSize(sz)}
                                className="w-5 h-5 rounded flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                                title={tf('删除 {sz}', 'Remove {sz}', { sz: sz === '均码' ? t('均码', 'One Size') : td(sz) })}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  const nextVal = Math.max(0, Number((currentVal - 0.5).toFixed(2)));
                                  setSizeInputDrafts((drafts) => {
                                    const next = { ...drafts };
                                    delete next[sz];
                                    return next;
                                  });
                                  setEditingCurve({
                                    ...editingCurve,
                                    ratios: {
                                      ...editingCurve.ratios,
                                      [sz]: nextVal,
                                    },
                                  });
                                }}
                                className="w-5 h-7 rounded border border-border text-muted-foreground hover:bg-muted flex items-center justify-center text-[10px] shrink-0"
                                title={t('减少 0.5%', 'Decrease 0.5%')}
                              >
                                <Minus className="w-2.5 h-2.5" />
                              </button>

                              <div className="relative flex-1">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={inputText}
                                  onChange={(e) => {
                                    const raw = e.target.value;
                                    setSizeInputDrafts((drafts) => ({ ...drafts, [sz]: raw }));
                                    const numVal = Math.max(0, parseFloat(raw) || 0);
                                    setEditingCurve({
                                      ...editingCurve,
                                      ratios: {
                                        ...editingCurve.ratios,
                                        [sz]: numVal,
                                      },
                                    });
                                  }}
                                  onBlur={() =>
                                    setSizeInputDrafts((drafts) => {
                                      const next = { ...drafts };
                                      delete next[sz];
                                      return next;
                                    })
                                  }
                                  className="w-full h-7 text-xs font-mono font-medium text-center bg-background border border-border rounded px-1 pr-4 focus:ring-1 focus:ring-primary outline-none"
                                />
                                <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground font-mono">
                                  %
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  const nextVal = Number((currentVal + 0.5).toFixed(2));
                                  setSizeInputDrafts((drafts) => {
                                    const next = { ...drafts };
                                    delete next[sz];
                                    return next;
                                  });
                                  setEditingCurve({
                                    ...editingCurve,
                                    ratios: {
                                      ...editingCurve.ratios,
                                      [sz]: nextVal,
                                    },
                                  });
                                }}
                                className="w-5 h-7 rounded border border-border text-muted-foreground hover:bg-muted flex items-center justify-center text-[10px] shrink-0"
                                title={t('增加 0.5%', 'Increase 0.5%')}
                              >
                                <Plus className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>

                {/* 增加尺码与快捷加码 */}
                <div className="p-3 bg-muted/20 border border-border/40 rounded-lg flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>{t('添加其他尺码', 'Add Other Size')}</span>
                    <span>{t('点击快捷添加常见尺码', 'Quick-add common sizes')}</span>
                  </div>

                  {/* 快捷推荐常用码 */}
                  {(() => {
                    const commonSizes = ['34', '35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45'];
                    const existingKeys = Object.keys(editingCurve.ratios).map((k) => k.replace(/码$/, ''));
                    const missingSizes = commonSizes.filter((s) => !existingKeys.includes(s));
                    if (missingSizes.length === 0) return null;
                    return (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {missingSizes.slice(0, 8).map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            onClick={() => handleAddSize(sz)}
                            className="h-6 px-2 rounded border border-dashed border-border/80 hover:border-primary/60 hover:bg-primary/5 text-[11px] font-mono text-muted-foreground hover:text-primary transition-colors flex items-center gap-1"
                          >
                            <Plus className="w-2.5 h-2.5" />
                            {tf('{sz}码', 'Size {sz}', { sz })}
                          </button>
                        ))}
                      </div>
                    );
                  })()}

                  <div className="flex items-center gap-2 mt-0.5">
                    <Input
                      placeholder={t('输入任意自定义尺码，如: 42 或 42码', 'Enter custom size, e.g. 42')}
                      value={newSizeName}
                      onChange={(e) => setNewSizeName(e.target.value)}
                      className="h-8 text-xs max-w-[240px] bg-background"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddSize();
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleAddSize()}
                      className="h-8 text-xs px-3 gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {t('添加尺码', 'Add Size')}
                    </Button>
                  </div>
                </div>
              </div>

              {/* 弹窗底部操作栏 */}
              <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-t border-border/60 bg-card/95 backdrop-blur-sm">
                <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                  <Input
                    value={editingRemark}
                    onChange={(e) => setEditingRemark(e.target.value)}
                    placeholder={t('变更原因或备注（可选）...', 'Change reason or note (optional)...')}
                    className="h-7 text-xs bg-background max-w-[260px]"
                  />
                  {!isEditingBalanced && (
                    <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium shrink-0">
                      {t('提示: 比例和需配平为 100% 才能保存', 'Note: Total must equal 100% to save')}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditingCurve(null)}
                    disabled={pendingAction === 'save'}
                    className="h-8 text-xs px-3"
                  >
                    {t('取消', 'Cancel')}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void handleSaveEditing()}
                    disabled={!canSubmit || pendingAction === 'save'}
                    className="h-8 text-xs px-4 gap-1.5 bg-primary text-primary-foreground font-medium shadow-sm hover:opacity-90"
                  >
                    {pendingAction === 'save' ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        {canApplyDirectly ? t('保存中…', 'Saving…') : t('提交中…', 'Submitting…')}
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        {canApplyDirectly ? t('保存模板', 'Save Template') : t('提交审批', 'Submit Approval')}
                      </>
                    )}
                  </Button>
                </div>
              </div>
                </div>
              </div>,
              document.body,
            )}

          {/* 模板列表 */}
          <div className="flex flex-col gap-2.5">
            {loadState === 'loading' && curves.length === 0 && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground p-3 border border-border rounded-sm bg-muted/20">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                {t('正在加载服务端尺码曲线…', 'Loading server size curves…')}
              </div>
            )}
            {loadState === 'error' && (
              <div className="flex items-center justify-between gap-2 text-xs p-3 border border-destructive/40 rounded-sm bg-destructive/5">
                <span className="text-destructive flex items-center gap-1.5 min-w-0">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{tf('曲线加载失败：{err}', 'Failed to load curves: {err}', { err: loadError ? td(loadError) : '' })}</span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs shrink-0"
                  onClick={() => void reload(activeCountry, true)}
                >
                  {t('重试', 'Retry')}
                </Button>
              </div>
            )}
            {loadState === 'ready' && curves.length === 0 && (
              <div className="text-xs text-muted-foreground p-3 border border-border rounded-sm bg-muted/20">
                {t('该国家暂无尺码曲线模板，请由管理员新增或等待权威源导入。', 'No size curve templates for this site yet. Ask an admin to create or import them.')}
              </div>
            )}

            {smoothedRef && smoothedRef.status !== 'ready' && (
              <div
                className="flex items-center gap-1.5 text-[11px] text-muted-foreground px-3 py-2 border border-border/70 rounded-sm bg-muted/20"
                data-testid="size-curve-smoothed-empty"
              >
                <Info className="w-3.5 h-3.5 shrink-0" />
                <span>{renderSmoothedEmptyReason(smoothedRef)}</span>
              </div>
            )}
            {smoothedRef?.status === 'ready' && smoothedRef.sourceLabel && (
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground px-3 py-1.5 border border-border/60 rounded-sm bg-muted/20 font-mono">
                <span className="text-foreground font-medium">
                  {tf('V10 平滑参考：{label}', 'V10 Smoothed Ref: {label}', { label: td(smoothedRef.sourceLabel) })}
                </span>
                <span>{tf('近 {days} 天归档', '{days}D archive', { days: smoothedRef.participatingDays })}</span>
              </div>
            )}

            {allHistoryOpen && (
              <div
                className="flex flex-col gap-2 p-3 border border-border rounded-sm bg-muted/20"
                data-testid="size-curve-all-history-panel"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <History className="w-3.5 h-3.5 text-primary" />
                    <span>{tf('{country} · 全部修改与启停历史', '{country} · All Edit & Status History', { country: tc(activeCountry) })}</span>
                    <span className="text-[10.5px] font-mono text-muted-foreground font-normal">
                      {tf('(已加载 {loaded} / 共 {total} 条，筛选命中 {matched} 条)', '(Loaded {loaded} / {total}, {matched} matched)', {
                        loaded: allHistoryRows.length,
                        total: Math.max(allHistoryTotal, allHistoryRows.length),
                        matched: filterHistoryEntries(allHistoryRows, allHistoryFilter).length,
                      })}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {([
                      ['all', t('全部', 'All')],
                      ['ratio', t('比例修改', 'Ratios')],
                      ['status', t('启停变更', 'Status')],
                      ['bitable_sync', t('多维表同步', 'Sheet Sync')],
                    ] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setAllHistoryFilter(key)}
                        className={`px-2 py-0.5 rounded-sm text-[10.5px] border transition-colors ${
                          allHistoryFilter === key
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background text-muted-foreground border-border hover:text-foreground'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => void loadAllHistory(activeCountry)}
                      disabled={allHistoryLoading}
                      className="h-6 w-6 text-muted-foreground hover:text-foreground"
                      title={t('刷新历史流水', 'Refresh history')}
                    >
                      <RefreshCw className={`w-3 h-3 ${allHistoryLoading ? 'animate-spin' : ''}`} />
                    </Button>
                    <button
                      type="button"
                      onClick={() => setAllHistoryOpen(false)}
                      className="text-muted-foreground hover:text-foreground p-0.5"
                      aria-label={t('收起全部历史', 'Close all history')}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {allHistoryLoading && allHistoryRows.length === 0 && (
                  <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 py-2">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    {t('正在读取全量修改与同步历史…', 'Loading full edit & sync history…')}
                  </div>
                )}
                {allHistoryError && (
                  <span className="text-[11px] text-destructive">{tf('历史读取失败：{err}', 'Failed to load history: {err}', { err: td(allHistoryError) })}</span>
                )}
                {!allHistoryLoading && !allHistoryError && filterHistoryEntries(allHistoryRows, allHistoryFilter).length === 0 && (
                  <span className="text-[11px] text-muted-foreground py-1">{t('当前筛选条件下暂无变更记录。', 'No history entries match current filter.')}</span>
                )}
                <div className="flex flex-col gap-1.5 max-h-[340px] overflow-y-auto pr-0.5">
                  {filterHistoryEntries(allHistoryRows, allHistoryFilter).map((row) => (
                    <SizeCurveHistoryRowCard
                      key={`all-${row.id}`}
                      row={row}
                      showTemplateHeader
                      isExpanded={expandedSnapshotIds.has(`all-${row.id}`)}
                      onToggleExpand={() => {
                        setExpandedSnapshotIds((prev) => {
                          const next = new Set(prev);
                          const k = `all-${row.id}`;
                          if (next.has(k)) next.delete(k);
                          else next.add(k);
                          return next;
                        });
                      }}
                    />
                  ))}
                  {!allHistoryLoading && allHistoryRows.length < allHistoryTotal && (
                    <div className="flex justify-center pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setAllHistoryLimit((prev) => prev + 120)}
                        className="h-7 text-[11px] px-3"
                      >
                        {tf('加载更多历史（还有 {count} 条）', 'Load more ({count} remaining)', { count: allHistoryTotal - allHistoryRows.length })}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {curves
              .filter((c) => {
                if (searchTerm) {
                  const term = searchTerm.toLowerCase();
                  return (
                    c.name.toLowerCase().includes(term) ||
                    c.id.toLowerCase().includes(term) ||
                    (c.sizeSegment && c.sizeSegment.toLowerCase().includes(term))
                  );
                }
                return true;
              })
              .sort((a, b) => {
                if (currentTemplateId) {
                  if (a.id === currentTemplateId) return -1;
                  if (b.id === currentTemplateId) return 1;
                }
                return 0;
              })
              .map((curve) => {
              const isCurrentHit = currentTemplateId && curve.id === currentTemplateId;
              const isOfficialModified = isOfficialSizeCurveModified(curve);

              return (
                <div
                  key={curve.id}
                  className={`border rounded-sm p-3 bg-card flex flex-col gap-2.5 transition-colors shadow-sm ${
                    isCurrentHit
                      ? 'border-primary ring-2 ring-primary/30 bg-primary/[0.03]'
                      : 'border-border hover:border-primary/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-semibold text-foreground text-xs truncate">{td(curve.name)}</span>
                        {isCurrentHit && (
                          <span className="shrink-0 inline-flex items-center text-[10px] leading-4 px-1.5 rounded-sm bg-primary text-primary-foreground font-medium">
                            {t('当前命中', 'Matched')}
                          </span>
                        )}
                        {curve.isActive === false && (
                          <span className="shrink-0 text-[10px] leading-4 px-1.5 rounded-sm border border-border text-muted-foreground">
                            {t('已停用', 'Disabled')}
                          </span>
                        )}
                        {isOfficialModified && (
                          <span className="shrink-0 inline-flex items-center gap-0.5 text-[10px] leading-4 px-1.5 rounded-sm border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                            <AlertCircle className="w-2.5 h-2.5" />
                            {t('已调整', 'Modified')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground font-mono truncate">
                        {curve.sizeSegment && <span>{curve.sizeSegment}</span>}
                        <span>{curve.kind === 'segment' ? t('码段模板', 'Segment Template') : curve.isOfficial817 ? t('尺码模板', 'Size Template') : t('自定义', 'Custom')}</span>
                        <span className="opacity-40">/</span>
                        <span>{td(curve.category)}</span>
                        {typeof curve.sourceRevision === 'number' && (
                          <>
                            <span className="opacity-40">/</span>
                            <span>rev {curve.sourceRevision}</span>
                          </>
                        )}
                        {typeof curve.version === 'number' && <span>v{curve.version}</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {onApplyCurveToSpu && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            onApplyCurveToSpu(curve);
                            toast.success(tf('已选择【{name}】尺码曲线', 'Selected [{name}] size curve', { name: td(curve.name) }));
                          }}
                          className="h-6 text-[11px] px-2 text-primary hover:text-primary hover:bg-primary/10 gap-1"
                          title={t('套用到当前款', 'Apply to current style')}
                        >
                          <Sparkles className="w-3 h-3" />
                          {t('套用', 'Apply')}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => {
                          if (historyCurve?.id === curve.id) {
                            curveHistoryReqIdRef.current += 1;
                            historyCurveIdRef.current = null;
                            setHistoryCurve(null);
                            setHistoryRows([]);
                            setHistoryError(null);
                            setHistoryLoading(false);
                          } else {
                            void handleOpenHistory(curve);
                          }
                        }}
                        className={`h-6 w-6 hover:bg-muted ${historyCurve?.id === curve.id ? 'text-primary bg-primary/10' : 'text-muted-foreground hover:text-foreground'}`}
                        title={t('查看修改、启停与多维表同步历史', 'View edit, status, and sheet sync history')}
                      >
                        <History className="w-3 h-3" />
                      </Button>
                      {canSubmit && (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleStartEdit(curve)}
                            className="h-6 w-6 text-muted-foreground hover:text-primary hover:bg-muted"
                            aria-label={tf('修改模板：{name}', 'Edit template: {name}', { name: td(curve.name) })}
                            title={canApplyDirectly ? t('修改模板', 'Edit template') : t('编辑并提交审批', 'Edit & submit for approval')}
                          >
                            <Sliders aria-hidden="true" className="w-3 h-3" />
                          </Button>
                          {isAdmin && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                setActionRemark('');
                                setConfirmAction({ type: 'toggle', curve, isActive: curve.isActive === false });
                              }}
                              disabled={pendingAction !== null}
                              className="h-6 w-6 text-muted-foreground hover:text-foreground hover:bg-muted"
                              title={curve.isActive === false ? t('启用该码段模板', 'Enable template') : t('停用该码段模板', 'Disable template')}
                            >
                              {curve.isActive === false ? (
                                <CheckCircle2 className="w-3 h-3" />
                              ) : (
                                <Minus className="w-3 h-3" />
                              )}
                            </Button>
                          )}
                          {curve.kind === 'segment' && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                if (!isOfficialModified) {
                                  toast.info(t('当前模板未作修改，无需重置', 'Template is unmodified; no reset needed'));
                                  return;
                                }
                                setActionRemark('');
                                setConfirmAction({ type: 'reset', curve });
                              }}
                              disabled={pendingAction !== null || !isOfficialModified}
                              className="h-6 w-6 text-muted-foreground hover:text-amber-600 hover:bg-amber-500/10 disabled:opacity-30"
                              title={isOfficialModified ? t('重置为初始标准模板比例', 'Reset to initial baseline ratios') : t('当前模板未修改，无需重置', 'Unmodified; no reset needed')}
                            >
                              <RotateCcw className="w-3 h-3" />
                            </Button>
                          )}
                          {isAdmin && !curve.isOfficial817 && !curve.isOfficial && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={(e) => void handleDelete(curve, e)}
                              disabled={pendingAction !== null}
                              className="h-6 w-6 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                              title={t('删除自定义模板', 'Delete custom template')}
                            >
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* 柱状可视化：柱高 = 该尺码占总额的份额（按合计归一化），可与 100% 轨道直接对照 */}
                  {(() => {
                    const sortedRatios = Object.entries(curve.ratios).sort(([a], [b]) =>
                      compareReplenishmentSizesAsc(a, b),
                    );
                    const total = sortedRatios.reduce((acc, [, v]) => acc + (Number(v) || 0), 0);
                    const isBalanced = Math.abs(total - 1) < 0.005;
                    const matchedSmoothed = matchSmoothedReferenceForCurve(curve, smoothedRef);
                    return (
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground">{t('柱高 = 占总份额（满格 100%）', 'Bar height = share of total (100% scale)')}</span>
                          <span className={`font-mono ${isBalanced ? 'text-muted-foreground' : 'text-amber-600 dark:text-amber-400'}`}>
                            {tf('合计 {pct}%', 'Total {pct}%', { pct: formatCurvePercent(total * 100) })}{isBalanced ? '' : t(' · 未配平', ' · Unbalanced')}
                          </span>
                        </div>
                        <div className="flex items-end gap-1.5 px-1 pb-1 border-b border-border/70">
                          {sortedRatios.map(([size, ratio]) => {
                            const share = total > 0 ? (Number(ratio) || 0) / total : 0;
                            return (
                              <div
                                key={size}
                                className="flex-1 flex flex-col items-center gap-1 group cursor-default min-w-0"
                                title={tf('{sz}码：占 {share}%（原始比例 {raw}%）', 'Size {sz}: {share}% share (raw {raw}%)', {
                                  sz: size.replace('码', ''),
                                  share: formatCurvePercent(share * 100),
                                  raw: formatCurvePercent((Number(ratio) || 0) * 100),
                                })}
                              >
                                <span className="text-[10px] font-mono text-muted-foreground group-hover:text-foreground transition-colors">
                                  {formatCurvePercent(share * 100)}%
                                </span>
                                {/* 100% 轨道作为参照系，柱体填充高度即份额 */}
                                <div className="w-full h-16 bg-muted/60 rounded-t-[var(--radius-xs,4px)] flex items-end overflow-hidden">
                                  <div
                                    className="w-full bg-primary/60 group-hover:bg-primary rounded-t-[var(--radius-xs,4px)] transition-all"
                                    style={{ height: `${Math.max(share * 100, 1.5)}%` }}
                                  />
                                </div>
                                <span className="text-[10px] font-mono text-muted-foreground">
                                  {size.replace('码', '')}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        {matchedSmoothed && (
                          <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5 rounded-sm bg-muted/30 border border-border/50 text-[10.5px] font-mono text-muted-foreground">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="text-primary font-medium">
                                {td(matchedSmoothed.sourceLabel)}
                              </span>
                              <span>{tf('参与 {days} 天', '{days}d included', { days: matchedSmoothed.participatingDays })}</span>
                              <span>{tf('样本 {count} SKU', 'Sample {count} SKUs', { count: matchedSmoothed.latestSampleSkuCount })}</span>
                              {matchedSmoothed.maxDeviation && (
                                <span>
                                  {tf('最大偏移 {size} ', 'Max offset {size} ', {
                                    size: matchedSmoothed.maxDeviation.size === '均码' ? t('均码', 'One Size') : tf('{sz}码', 'Size {sz}', { sz: matchedSmoothed.maxDeviation.size }),
                                  })}
                                  {matchedSmoothed.maxDeviation.diffPct >= 0 ? '+' : ''}
                                  {formatCurvePercent(matchedSmoothed.maxDeviation.diffPct)}%
                                </span>
                              )}
                            </div>
                            {canSubmit && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleStartEdit(curve)}
                                className="h-[22px] min-h-[22px] px-2 text-[10.5px] rounded-[var(--radius-sm,4px)] shrink-0"
                              >
                                {t('编辑载入参考', 'Edit & Load Ref')}
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                    {/* 卡片内联确认栏 */}
                    {confirmAction && confirmAction.curve.id === curve.id && (
                      <div className="flex flex-col gap-2 p-2.5 border border-amber-500/40 rounded-sm bg-amber-500/10 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-amber-700 dark:text-amber-300 font-medium">
                            {confirmAction.type === 'reset' && tf('确认将【{name}】重置为初始标准模板比例？', 'Reset [{name}] to initial baseline ratios?', { name: td(confirmAction.curve.name) })}
                            {confirmAction.type === 'toggle' && (confirmAction.isActive
                              ? tf('确认启用【{name}】？', 'Enable [{name}]?', { name: td(confirmAction.curve.name) })
                              : tf('确认停用【{name}】？', 'Disable [{name}]?', { name: td(confirmAction.curve.name) }))}
                            {confirmAction.type === 'restore' &&
                              tf('确认将【{name}】回退到 {ver} 快照（同时恢复比例与启停状态）？', 'Rollback [{name}] to {ver} snapshot (restores ratios & status)?', {
                                name: td(confirmAction.curve.name),
                                ver: typeof confirmAction.version === 'number' && confirmAction.version > 0
                                  ? `v${confirmAction.version}`
                                  : t('该条历史', 'this historical'),
                              })}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 text-[11px]"
                              disabled={pendingAction !== null}
                              onClick={() => {
                                setConfirmAction(null);
                                setActionRemark('');
                              }}
                            >
                              {t('取消', 'Cancel')}
                            </Button>
                            <Button
                              size="sm"
                              className="h-6 text-[11px]"
                              disabled={pendingAction !== null}
                              onClick={() => void handleConfirmPendingAction()}
                            >
                              {pendingAction === 'confirm' ? t('提交中…', 'Submitting…') : t('确认提交', 'Confirm')}
                            </Button>
                          </div>
                        </div>
                        <Input
                          value={actionRemark}
                          onChange={(e) => setActionRemark(e.target.value)}
                          placeholder={t('填写变更备注（可选）...', 'Add note (optional)...')}
                          className="h-6 text-[11px] bg-background"
                        />
                      </div>
                    )}

                    {/* 卡片内联历史记录面板 */}
                    {historyCurve && historyCurve.id === curve.id && (
                      <div className="flex flex-col gap-2 p-2.5 border border-border rounded-sm bg-muted/20">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold">
                          <span className="text-primary flex items-center gap-1.5">
                            <History className="w-3.5 h-3.5" />
                            {tf('历史变更记录 · {name}', 'Change History · {name}', { name: td(historyCurve.name) })}
                          </span>
                          <div className="flex items-center gap-1 font-normal">
                            {([
                              ['all', t('全部', 'All')],
                              ['ratio', t('比例修改', 'Ratios')],
                              ['status', t('启停变更', 'Status')],
                            ] as const).map(([key, label]) => (
                              <button
                                key={key}
                                type="button"
                                onClick={() => setHistoryFilter(key)}
                                className={`px-1.5 py-0.5 rounded-sm text-[10px] border transition-colors ${
                                  historyFilter === key
                                    ? 'bg-primary text-primary-foreground border-primary'
                                    : 'bg-background text-muted-foreground border-border hover:text-foreground'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                            <button
                              type="button"
                              onClick={() => {
                                curveHistoryReqIdRef.current += 1;
                                historyCurveIdRef.current = null;
                                setHistoryCurve(null);
                                setHistoryRows([]);
                                setHistoryError(null);
                                setHistoryLoading(false);
                              }}
                              className="text-muted-foreground hover:text-foreground p-0.5 ml-1"
                              aria-label={t('关闭历史版本', 'Close history')}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                        {historyLoading && (
                          <span className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            {t('正在读取修改、启停与多维表同步历史…', 'Loading edit, status & sheet sync history…')}
                          </span>
                        )}
                        {historyError && (
                          <span className="text-[11px] text-destructive">{tf('历史版本读取失败：{err}', 'Failed to load history: {err}', { err: td(historyError) })}</span>
                        )}
                        {!historyLoading && !historyError && filterHistoryEntries(historyRows, historyFilter).length === 0 && (
                          <span className="text-[11px] text-muted-foreground">{t('暂无符合条件的变更历史记录。', 'No matching history records.')}</span>
                        )}
                        {filterHistoryEntries(historyRows, historyFilter).map((row) => {
                          const hasValidRestoreTarget =
                            row.templateId === historyCurve.id &&
                            (Boolean(row.restoreAuditId) ||
                              (typeof row.restoreVersion === 'number' &&
                                Number.isFinite(row.restoreVersion) &&
                                row.restoreVersion > 0));
                          return (
                            <SizeCurveHistoryRowCard
                              key={row.id}
                              row={row}
                              canRestoreAction={canSubmit && hasValidRestoreTarget}
                              isBusy={pendingAction !== null}
                              isExpanded={expandedSnapshotIds.has(row.id)}
                              onToggleExpand={() => {
                                setExpandedSnapshotIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(row.id)) next.delete(row.id);
                                  else next.add(row.id);
                                  return next;
                                });
                              }}
                              onRestoreClick={() => {
                                if (!hasValidRestoreTarget || row.templateId !== historyCurve.id) {
                                  return;
                                }
                                setActionRemark('');
                                setConfirmAction({
                                  type: 'restore',
                                  curve: historyCurve,
                                  version:
                                    typeof row.restoreVersion === 'number' &&
                                    Number.isFinite(row.restoreVersion) &&
                                    row.restoreVersion > 0
                                      ? row.restoreVersion
                                      : null,
                                  auditId: row.restoreAuditId ?? null,
                                });
                              }}
                            />
                          );
                        })}
                      </div>
                    )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
});

export default SizeCurveDrawer;
