import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useDropzone } from 'react-dropzone';
import { getAppZoomFactor, getZoomedViewportSize, toZoomedCssPx } from '@/lib/viewport-zoom';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  CloudDownload,
  Download,
  Eye,
  Info,
  LoaderCircle,
  Save,
  Search,
  Settings2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { MoldingFactoryStrategy } from '@shared/injection-molding';
import {
  formatDisplayStyleCode,
  formatWorkflowSizeLabel,
  type ReplenishmentDecisionRowDto,
  type WorkflowCraftType,
} from '@shared/replenishment-workflow';
import {
  MaintenanceContextMenu,
  shouldIgnoreContextMenuEvent,
  type MaintenanceContextMenuTarget,
} from '@/components/business-ui/MaintenanceContextMenu';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import ImagePreviewModal, {
  ImageHoverPreviewCard,
  useImageHoverPreview,
  useImagePreview,
} from '../ImagePreviewModal';
import { WorkflowSkuThumb } from './WorkflowSharedCells';
import {
  WorkflowFrostedSelect,
  type WorkflowFrostedSelectOption,
} from './WorkflowFrostedPickers';
import {
  createWorkflowImageResolver,
  type WorkflowCatalogImageSource,
} from './workflow-image-lookup';
import { useLocale, tStatic, tfStatic, tdStatic, type AppLocale } from '@/i18n';
import {
  downloadMoldingRulesTemplate,
  extractWorkflowErrorMessage,
  formatDateTimeShort,
  listMoldingRules,
  syncMoldingRulesFromFeishu,
  translateWorkflowDynamicText,
  updateMoldingRule,
  uploadMoldingRulesExcel,
  type MoldingRuleEntityDto,
} from './workflow-api';

export interface MoldingRulesDrawerProps {
  open: boolean;
  rows?: readonly ReplenishmentDecisionRowDto[];
  catalogItems?: readonly WorkflowCatalogImageSource[];
  initialSearch?: string;
  initialSearchToken?: number;
  isReadOnly: boolean;
  onNotifyReadOnly: () => void;
  onClose: () => void;
  onRulesChanged: (total: number) => void;
}

interface RuleDraftEdit {
  mergeGroupKey: string;
  factoryMode: MoldingFactoryStrategy;
  forceCraft: WorkflowCraftType | '';
  fixedRangeText: string;
}

const VIRTUAL_ROW_HEIGHT = 76;

interface HoveredRuleMeta {
  rule: MoldingRuleEntityDto;
  effectiveKey: string;
  isDraftOverride: boolean;
  x: number;
  y: number;
}

interface MergeGroupVisualMeta {
  modeLabel: string;
  modeVariant: 'cross' | 'partial' | 'shared' | 'single';
  displayStyle: string;
  currentMemberTag: string;
  members: string[];
  skuCount: number;
  crossStyleLabels: string[];
  summaryText: string;
}

function resolveMergeGroupVisualMeta(
  rule: MoldingRuleEntityDto,
  effectiveKey: string,
  locale: AppLocale,
): MergeGroupVisualMeta {
  const displayStyle = rule.displaySpu || formatDisplayStyleCode(rule.spu);
  const currentMemberTag = `${displayStyle}·${rule.color}`;
  const rawMembers = Array.isArray(rule.mergeGroupMembers)
    ? rule.mergeGroupMembers.filter(Boolean)
    : [];
  const members = rawMembers.length > 0 ? rawMembers : [currentMemberTag];
  const skuCount =
    typeof rule.mergeGroupSkuCount === 'number' && rule.mergeGroupSkuCount > 0
      ? rule.mergeGroupSkuCount
      : 1;

  const isCustomGroupKey =
    Boolean(effectiveKey) &&
    !effectiveKey.startsWith('SINGLE:') &&
    !effectiveKey.startsWith('PARTIAL:') &&
    !effectiveKey.startsWith('STYLE:') &&
    !effectiveKey.startsWith('SHARED:') &&
    !effectiveKey.startsWith('CROSS:');

  const modeVariant: MergeGroupVisualMeta['modeVariant'] =
    effectiveKey.startsWith('CROSS:')
      ? 'cross'
      : effectiveKey.startsWith('PARTIAL:') || isCustomGroupKey
        ? 'partial'
        : effectiveKey.startsWith('STYLE:') ||
            effectiveKey.startsWith('SHARED:')
          ? 'shared'
          : 'single';
  const modeLabel: MergeGroupVisualMeta['modeLabel'] =
    modeVariant === 'cross'
      ? tStatic('跨款并组', 'Cross-Style', locale)
      : modeVariant === 'shared'
        ? tStatic('全款通用', 'Style-Wide', locale)
        : isCustomGroupKey
          ? tStatic('自定义并组', 'Custom Group', locale)
          : modeVariant === 'partial'
            ? tStatic('部分并组', 'Partial Merge', locale)
            : tStatic('单色独用', 'Single Color', locale);

  const shortLabels = members.map((member) => {
    const clean = member.trim();
    if (clean.startsWith(`${displayStyle} · `)) {
      return tdStatic(clean.slice(`${displayStyle} · `.length), locale);
    }
    if (clean.startsWith(`${displayStyle}·`)) {
      return tdStatic(clean.slice(`${displayStyle}·`.length), locale);
    }
    return tdStatic(clean, locale);
  });

  const sep = locale === 'en' ? ', ' : '、';
  const translatedSingles =
    rule.parsedSingleColors?.map((c) => tdStatic(c, locale)) ?? [];
  const summaryText =
    modeVariant === 'single'
      ? tfStatic(
          '单用 · {skuCount}SKU{suffix}',
          'Single · {skuCount} SKU{suffix}',
          {
            skuCount,
            suffix: translatedSingles.length
              ? tfStatic(
                  '（单用色：{colors}）',
                  ' (Single: {colors})',
                  { colors: translatedSingles.join(sep) },
                  locale,
                )
              : '',
          },
          locale,
        )
      : tfStatic(
          '{modeLabel} · {memberCount}色/{skuCount}SKU：{labels}',
          '{modeLabel} · {memberCount} Colors / {skuCount} SKU: {labels}',
          {
            modeLabel,
            memberCount: members.length,
            skuCount,
            labels: shortLabels.join(sep),
          },
          locale,
        );

  const crossStyleLabels =
    Array.isArray(rule.parsedCrossStyles) && rule.parsedCrossStyles.length > 1
      ? rule.parsedCrossStyles.map((code) => formatDisplayStyleCode(code))
      : [];

  return {
    modeLabel,
    modeVariant,
    displayStyle,
    currentMemberTag,
    members,
    skuCount,
    crossStyleLabels,
    summaryText,
  };
}

const RuleMergeHoverCard = memo(function RuleMergeHoverCard({
  hovered,
}: {
  hovered: HoveredRuleMeta;
}) {
  const { locale, isEn, t, tf, td } = useLocale();
  const { rule, effectiveKey, isDraftOverride, x, y } = hovered;
  const visual = resolveMergeGroupVisualMeta(rule, effectiveKey, locale);
  const caps = rule.factoryCaps || {};
  const hasParsedDetails = Boolean(
    rule.parsedCommonColors?.length ||
      rule.parsedSingleColors?.length ||
      visual.crossStyleLabels.length > 0,
  );

  const cardWidth = 430;
  const estimatedHeight = 320;
  const zoom = getAppZoomFactor();
  const { width: vw, height: vh } = getZoomedViewportSize(zoom);
  const zoomedX = toZoomedCssPx(x, zoom);
  const zoomedY = toZoomedCssPx(y, zoom);
  const left =
    typeof window !== 'undefined'
      ? Math.max(12, Math.min(zoomedX + 14, vw - cardWidth - 12))
      : zoomedX + 14;
  const top =
    typeof window !== 'undefined'
      ? zoomedY + estimatedHeight + 16 > vh
        ? Math.max(12, zoomedY - estimatedHeight - 10)
        : Math.max(12, zoomedY + 14)
      : zoomedY + 14;

  return (
    <div
      className="rw-rule-hover-card frosted-popover"
      style={{ left: `${left}px`, top: `${top}px` }}
      role="tooltip"
    >
      <div className="rw-rule-hover-head">
        <div>
          <strong className="font-mono">{rule.sku}</strong>
          <div className="rw-rule-hover-sub font-mono">
            {visual.displayStyle} · {td(rule.color)} ·{' '}
            {td(formatWorkflowSizeLabel(rule.size))}
          </div>
        </div>
        <span
          className={`rw-rule-mode-pill rw-rule-mode-pill--${visual.modeVariant}`}
        >
          {visual.modeLabel}
        </span>
      </div>

      <div className="rw-rule-hover-section">
        <span className="rw-rule-hover-label">{t('完整并组键', 'Full Merge Group Key')}</span>
        <code className="rw-rule-hover-code font-mono">
          {effectiveKey || rule.parsedMergeGroupKey || 'SINGLE'}
        </code>
        {isDraftOverride && (
          <div className="rw-rule-hover-hint">
            {t(
              '当前输入框尚未保存；保存后将按新并组键重算成员集合',
              'Unsaved input; saving will recompute group members by the new key',
            )}
          </div>
        )}
      </div>

      <div className="rw-rule-hover-section">
        <span className="rw-rule-hover-label">
          {tf(
            '同组共享模位成员（{groupCount} 组 / {skuCount} SKU）',
            'Shared-Mold Group Members ({groupCount} groups / {skuCount} SKU)',
            { groupCount: visual.members.length, skuCount: visual.skuCount },
          )}
        </span>
        <div className="rw-rule-member-chips">
          {visual.members.map((member) => {
            const isCurrent =
              member === rule.color ||
              member === visual.currentMemberTag ||
              member === `${visual.displayStyle} · ${rule.color}`;
            return (
                <span
                  key={member}
                  className={`rw-rule-member-chip font-mono${
                    isCurrent ? ' is-current' : ''
                  }`}
                >
                  {member
                    .split(' · ')
                    .map((part) => td(part))
                    .join(' · ')}
                </span>
            );
          })}
        </div>
      </div>

      {hasParsedDetails && (
        <div className="rw-rule-hover-parsed">
          {rule.parsedCommonColors?.length ? (
            <div>
              <strong>{t('通用/并组色：', 'Shared/Merged Colors: ')}</strong>
              <span>
                {rule.parsedCommonColors
                  .map((c) => td(c))
                  .join(isEn ? ', ' : '、')}
              </span>
            </div>
          ) : null}
          {rule.parsedSingleColors?.length ? (
            <div>
              <strong>{t('单用配比色：', 'Single-Color Mold: ')}</strong>
              <span>
                {rule.parsedSingleColors
                  .map((c) => td(c))
                  .join(isEn ? ', ' : '、')}
              </span>
            </div>
          ) : null}
          {visual.crossStyleLabels.length > 0 ? (
            <div>
              <strong>{t('跨款并组：', 'Cross-Style Merge: ')}</strong>
              <span>{visual.crossStyleLabels.join(isEn ? ', ' : '、')}</span>
            </div>
          ) : null}
        </div>
      )}

      <div className="rw-rule-hover-section">
        <span className="rw-rule-hover-label">
          {tf(
            '云表配比规则 · 三厂模位（Apex {apex} / Meridian {meridian} / Vanguard {vanguard}）',
            'Cloud Matrix Rules · Factory Caps (Apex {apex} / Meridian {meridian} / Vanguard {vanguard})',
            {
              apex: caps['Apex Mold Works'] ?? 0,
              meridian: caps['Meridian Craft'] ?? 0,
              vanguard: caps['Vanguard Sole Lab'] ?? 0,
            },
          )}
        </span>
        <div className="rw-rule-hover-raw">
          {rule.ruleText
            ? translateWorkflowDynamicText(rule.ruleText, locale)
            : t('无配比规则说明', 'No molding ratio notes')}
        </div>
      </div>
    </div>
  );
});

function formatFixedRange(range: [number, number] | null): string {
  if (!range || range.length !== 2) return '';
  return `${range[0]}-${range[1]}`;
}

function parseFixedRange(raw: string): [number, number] | null | 'invalid' {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  const match = cleaned.match(/^(\d+)\s*[-~至,，]\s*(\d+)$/);
  if (!match) return 'invalid';
  const min = Number.parseInt(match[1], 10);
  const max = Number.parseInt(match[2], 10);
  if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min) {
    return 'invalid';
  }
  return [min, max];
}

export const MoldingRulesDrawer = memo(function MoldingRulesDrawer({
  open,
  rows = [],
  catalogItems = [],
  initialSearch,
  initialSearchToken,
  isReadOnly,
  onNotifyReadOnly,
  onClose,
  onRulesChanged,
}: MoldingRulesDrawerProps) {
  const { locale, t, tf, td } = useLocale();
  const scrollRef = useRef<HTMLDivElement>(null);

  const factoryModeOptions = useMemo<readonly WorkflowFrostedSelectOption[]>(
    () => [
      { value: 'auto_single', label: t('单厂优先', 'Single Plant First') },
      { value: 'split_two', label: t('双厂拆单', 'Split Two Plants') },
      { value: 'multi_by_size', label: t('按码分厂', 'By Size / Plant') },
    ],
    [t],
  );

  const forceCraftOptions = useMemo<readonly WorkflowFrostedSelectOption[]>(
    () => [
      { value: '', label: t('自动', 'Auto') },
      { value: '注塑', label: td('注塑') },
      { value: '冷粘', label: td('冷粘') },
      { value: '待补', label: td('待补') },
    ],
    [t, td],
  );
  const [rules, setRules] = useState<MoldingRuleEntityDto[]>([]);
  const [total, setTotal] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [syncingFeishu, setSyncingFeishu] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [downloadingTpl, setDownloadingTpl] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feishuScopeMessage, setFeishuScopeMessage] = useState<string | null>(
    null,
  );
  const [drafts, setDrafts] = useState<Record<string, RuleDraftEdit>>({});
  const [hoveredRule, setHoveredRule] = useState<HoveredRuleMeta | null>(null);
  const [contextMenuTarget, setContextMenuTarget] =
    useState<MaintenanceContextMenuTarget | null>(null);

  const imageResolver = useMemo(
    () => createWorkflowImageResolver(rows, catalogItems),
    [rows, catalogItems],
  );
  const hasImageLibrary = rows.length > 0 || catalogItems.length > 0;

  const {
    hoveredImage,
    handleImageMouseEnter,
    handleImageMouseMove,
    handleImageMouseLeave,
    clearImageHover,
  } = useImageHoverPreview();
  const { activeImage, openImagePreview, closeImagePreview } =
    useImagePreview();

  useEffect(() => {
    if (!open) {
      setHoveredRule(null);
      setContextMenuTarget(null);
      clearImageHover();
    }
  }, [open, clearImageHover]);

  useEffect(() => {
    if (!open || initialSearch === undefined) return;
    setSearch(initialSearch);
  }, [open, initialSearch, initialSearchToken]);

  const handleRuleHoverEnter = useCallback(
    (
      event: MouseEvent<HTMLElement>,
      rule: MoldingRuleEntityDto,
      effectiveKey: string,
      isDraftOverride: boolean,
    ) => {
      setHoveredRule({
        rule,
        effectiveKey,
        isDraftOverride,
        x: event.clientX,
        y: event.clientY,
      });
    },
    [],
  );

  const handleRuleHoverMove = useCallback((event: MouseEvent<HTMLElement>) => {
    setHoveredRule((prev) =>
      prev ? { ...prev, x: event.clientX, y: event.clientY } : null,
    );
  }, []);

  const handleRuleHoverLeave = useCallback(() => {
    setHoveredRule(null);
  }, []);

  const fetchRules = useCallback(
    async (query: string) => {
      setLoading(true);
      try {
        const res = await listMoldingRules(query);
        setHoveredRule(null);
        setRules(res.rules);
        setTotal(res.total);
        setLastSyncedAt(res.lastSyncedAt);
        onRulesChanged(res.total);
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(
            error,
            tStatic('加载注塑配码规则库失败', 'Failed to load molding rules'),
          ),
        );
      } finally {
        setLoading(false);
      }
    },
    [onRulesChanged],
  );

  useEffect(() => {
    if (!open) return undefined;
    const timer = window.setTimeout(() => {
      void fetchRules(search);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, search, fetchRules]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleSyncFeishu = async () => {
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    setSyncingFeishu(true);
    setFeishuScopeMessage(null);
    try {
      const res = await syncMoldingRulesFromFeishu();
      if (res.synced === false) {
        if (res.code === 'FEISHU_SHEET_SCOPE_PENDING') {
          setFeishuScopeMessage(
            res.message
              ? tdStatic(res.message)
              : tStatic(
                  '云端电子表格读取权限正在审核中（FEISHU_SHEET_SCOPE_PENDING），请先使用下方「上传配码表 (.xlsx)」直接导入规则数据。',
                  'Cloud spreadsheet read scope is pending review (FEISHU_SHEET_SCOPE_PENDING). Use "Upload Ratio Sheet (.xlsx)" below to import rules directly.',
                ),
          );
          return;
        }
        setFeishuScopeMessage(
          res.message
            ? tdStatic(res.message)
            : tStatic(
                '云端同步暂未完成，建议改用「上传配码表 (.xlsx)」导入规则。',
                'Cloud sync could not complete; try importing via "Upload Ratio Sheet (.xlsx)".',
              ),
        );
        return;
      }
      toast.success(
        tfStatic(
          '已从云端同步 {count} 条注塑配码规则',
          'Synced {count} injection molding rules from cloud',
          { count: res.count ?? res.rules?.length ?? 0 },
        ),
      );
      setDrafts({});
      await fetchRules(search);
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('云端同步失败', 'Cloud sync failed'),
        ),
      );
    } finally {
      setSyncingFeishu(false);
    }
  };

  const onDropRuleExcel = useCallback(
    async (acceptedFiles: File[]) => {
      if (isReadOnly) {
        onNotifyReadOnly();
        return;
      }
      const file = acceptedFiles[0];
      if (!file) return;
      setUploading(true);
      try {
        const res = await uploadMoldingRulesExcel(file);
        setFeishuScopeMessage(null);
        setDrafts({});
        toast.success(
          tfStatic(
            '配码规则导入成功：共 {count} 条 SKU 规则',
            'Molding rules imported: {count} SKU rules',
            { count: res.count },
          ),
        );
        await fetchRules(search);
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(
            error,
            tStatic('导入注塑配码规则表失败', 'Failed to import molding rules sheet'),
          ),
        );
      } finally {
        setUploading(false);
      }
    },
    [fetchRules, isReadOnly, onNotifyReadOnly, search],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: onDropRuleExcel,
    accept: {
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [
        '.xlsx',
      ],
      'application/vnd.ms-excel': ['.xls'],
    },
    maxFiles: 1,
    disabled: isReadOnly || uploading,
  });

  const handleDownloadTemplate = async () => {
    setDownloadingTpl(true);
    try {
      const name = await downloadMoldingRulesTemplate();
      toast.success(
        tfStatic('已下载模板：{name}', 'Template downloaded: {name}', { name }),
      );
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('下载模板失败', 'Failed to download template'),
        ),
      );
    } finally {
      setDownloadingTpl(false);
    }
  };

  const getRuleDraft = (rule: MoldingRuleEntityDto): RuleDraftEdit => {
    return (
      drafts[rule.id] ?? {
        mergeGroupKey: rule.mergeGroupKey || '',
        factoryMode: rule.factoryMode || 'auto_single',
        forceCraft: rule.forceCraft ?? '',
        fixedRangeText: formatFixedRange(rule.fixedMoldRange),
      }
    );
  };

  const updateRuleDraft = (
    rule: MoldingRuleEntityDto,
    patch: Partial<RuleDraftEdit>,
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [rule.id]: { ...getRuleDraft(rule), ...patch },
    }));
  };

  const handleSaveRule = async (rule: MoldingRuleEntityDto) => {
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    const draft = getRuleDraft(rule);
    const parsedRange = parseFixedRange(draft.fixedRangeText);
    if (parsedRange === 'invalid') {
      toast.error(
        tStatic(
          '固定模位范围格式需为 “最小-最大”，例如 10-10 或 10-12',
          'Fixed mold range must use "min-max" format, e.g. 10-10 or 10-12',
        ),
      );
      return;
    }
    setSavingId(rule.id);
    try {
      const { rule: updated } = await updateMoldingRule(rule.id, {
        mergeGroupKey: draft.mergeGroupKey.trim(),
        factoryMode: draft.factoryMode,
        forceCraft: draft.forceCraft || null,
        fixedMoldRange: parsedRange,
      });
      setRules((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[rule.id];
        return next;
      });
      await fetchRules(search);
      toast.success(
        tfStatic(
          '已保存 {sku} 配码规则覆写',
          'Saved rule override for {sku}',
          { sku: updated.sku },
        ),
      );
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('保存规则修改失败', 'Failed to save rule changes'),
        ),
      );
    } finally {
      setSavingId(null);
    }
  };

  const rowVirtualizer = useVirtualizer({
    count: rules.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => VIRTUAL_ROW_HEIGHT,
    overscan: 8,
    getItemKey: (index) => rules[index]?.id ?? index,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const paddingTop = virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    virtualItems.length > 0
      ? Math.max(0, totalSize - virtualItems[virtualItems.length - 1].end)
      : 0;

  const [isClosing, setIsClosing] = useState(false);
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
      if (event.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [open, handleClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`rw-drawer-overlay ${isClosing ? 'is-closing' : ''}`}
      onClick={(event) => {
        event.stopPropagation();
        handleClose();
      }}
      role="presentation"
    >
      <div
        className={`rw-drawer-panel ${isClosing ? 'is-closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rw-molding-rules-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="rw-drawer-header">
          <div className="rw-drawer-heading">
            <div className="rw-drawer-icon-badge">
              <Settings2 size={16} />
            </div>
            <div>
              <h2 id="rw-molding-rules-title">
                {t('注塑配码规则库', 'Injection Molding Rules Library')}
              </h2>
              <p className="font-mono">
                {tf(
                  '共 {total} 条 SKU 规则 · 上次同步 {time}',
                  '{total} SKU rules · Last sync {time}',
                  { total, time: formatDateTimeShort(lastSyncedAt) },
                )}
              </p>
            </div>
          </div>
          <div className="rw-drawer-header-actions">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rw-secondary-btn"
              disabled={downloadingTpl}
              onClick={handleDownloadTemplate}
            >
              {downloadingTpl ? (
                <LoaderCircle size={13} className="animate-spin" />
              ) : (
                <Download size={13} />
              )}
              <span>{t('下载模板', 'Download Template')}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              className="rw-primary-btn"
              disabled={isReadOnly || syncingFeishu}
              onClick={handleSyncFeishu}
            >
              {syncingFeishu ? (
                <LoaderCircle size={13} className="animate-spin" />
              ) : (
                <CloudDownload size={13} />
              )}
              <span>{t('从云端一键同步', 'Sync from Cloud')}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="rw-icon-btn-sm"
              onClick={(event) => {
                event.stopPropagation();
                handleClose();
              }}
              aria-label={t('关闭配码规则库抽屉', 'Close molding rules drawer')}
            >
              <X size={16} />
            </Button>
          </div>
        </header>

        <div className="rw-drawer-body">
          {feishuScopeMessage && (
            <Alert className="rw-warning-banner">
              <div className="rw-alert-row">
                <Info
                  size={16}
                  className="rw-alert-icon-warn"
                  aria-hidden="true"
                />
                <div>
                  <AlertTitle className="rw-alert-title">
                    {t(
                      '云端表格权限审核中 — 请先使用本地导入',
                      'Cloud Sheet Permission Pending — Use Local Import',
                    )}
                  </AlertTitle>
                  <AlertDescription>{feishuScopeMessage}</AlertDescription>
                </div>
              </div>
            </Alert>
          )}

          <div
            {...getRootProps()}
            className={`rw-dropzone rw-dropzone--compact${
              isDragActive ? ' is-drag-active' : ''
            }${isReadOnly ? ' is-disabled' : ''}`}
          >
            <input {...getInputProps()} />
            <div className="rw-dropzone-icon">
              {uploading ? (
                <LoaderCircle size={18} className="animate-spin" />
              ) : (
                <Upload size={18} />
              )}
            </div>
            <div className="rw-dropzone-copy">
              <strong>
                {uploading
                  ? t('正在清洗导入配码规则表…', 'Parsing and importing molding ratio sheet…')
                  : t(
                      '上传配码表 (.xlsx) — 拖拽或点击选择 `补货规则-注塑配码.xlsx`',
                      'Upload Molding Rules (.xlsx) — Drop or click to select ratio workbook',
                    )}
              </strong>
              <span>
                {t(
                  '自动兼容脏表头与「规格」拆解，保留手工编辑过的并组键/工厂模式/固定模位',
                  'Auto-handles noisy headers & spec parsing while preserving manual merge keys, factory modes, and fixed molds',
                )}
              </span>
            </div>
          </div>

          <div className="rw-drawer-search-bar">
            <div className="rw-search-box rw-search-box--wide">
              <Search size={13} className="rw-search-icon" aria-hidden="true" />
              <input
                type="text"
                className="rw-search-input"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t(
                  '按 SKU / 款号 / 颜色 / 并组键 / 规则文案搜索...',
                  'Search SKU / Style / Color / Merge Key / Rule text...',
                )}
                aria-label={t('搜索配码规则', 'Search molding rules')}
              />
              {search && (
                <button
                  type="button"
                  className="rw-search-clear"
                  onClick={() => setSearch('')}
                  aria-label={t('清空搜索', 'Clear search')}
                >
                  <X size={11} />
                </button>
              )}
            </div>
            <span className="rw-count-hint font-mono">
              {tf('命中 {count} 条', '{count} matched', { count: rules.length })}
            </span>
          </div>

          <div
            ref={scrollRef}
            className="rw-drawer-table-scroll"
            onScroll={() => setHoveredRule(null)}
          >
            <table className="rw-table rw-table--rules">
              <colgroup>
                <col className="rw-col-rule-sku" />
                <col className="rw-col-rule-caps" />
                <col className="rw-col-rule-merge" />
                <col className="rw-col-rule-mode" />
                <col className="rw-col-rule-craft" />
                <col className="rw-col-rule-range" />
                <col className="rw-col-rule-save" />
              </colgroup>
              <thead>
                <tr>
                  <th>{t('SKU / 款号 / 色码', 'SKU / Style / Color-Size')}</th>
                  <th
                    className="text-center"
                    title={t(
                      '三厂模位上限（Apex / Meridian / Vanguard）',
                      '3-Plant Mold Caps (Apex / Meridian / Vanguard)',
                    )}
                  >
                    {t('三厂模位 (汇/文/超)', 'Mold Caps (A/M/V)')}
                  </th>
                  <th>{t('并组键 (mergeGroupKey)', 'Merge Group Key')}</th>
                  <th>{t('工厂模式', 'Plant Mode')}</th>
                  <th>{t('强制工艺', 'Force Craft')}</th>
                  <th>{t('固定模位', 'Fixed Mold')}</th>
                  <th className="text-center">{t('保存', 'Save')}</th>
                </tr>
              </thead>
              <tbody>
                {loading && rules.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="rw-table-empty">
                      {t('正在加载注塑配码规则…', 'Loading injection molding rules…')}
                    </td>
                  </tr>
                ) : rules.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="rw-table-empty">
                      {t(
                        '暂无配码规则，请先从云端同步或上传 `.xlsx` 配码表',
                        'No molding rules yet. Sync from cloud or upload a `.xlsx` ratio workbook.',
                      )}
                    </td>
                  </tr>
                ) : (
                  <>
                    {paddingTop > 0 && (
                      <tr aria-hidden="true" className="rw-virtual-spacer">
                        <td
                          colSpan={7}
                          style={{ height: `${paddingTop}px` }}
                        />
                      </tr>
                    )}
                    {virtualItems.map((virtualRow) => {
                      const rule = rules[virtualRow.index];
                      if (!rule) return null;
                      const draft = getRuleDraft(rule);
                      const isDirty = Boolean(drafts[rule.id]);
                      const caps = rule.factoryCaps || {};
                      const capText = `${caps['Apex Mold Works'] ?? 0} / ${caps['Meridian Craft'] ?? 0} / ${caps['Vanguard Sole Lab'] ?? 0}`;
                      const effectiveKey =
                        draft.mergeGroupKey.trim() ||
                        rule.mergeGroupKey ||
                        rule.parsedMergeGroupKey ||
                        '';
                      const isDraftOverride =
                        draft.mergeGroupKey.trim() !==
                        (rule.mergeGroupKey || '').trim();
                      const visual = resolveMergeGroupVisualMeta(
                        rule,
                        effectiveKey,
                        locale,
                      );
                      const displaySpu =
                        rule.displaySpu || formatDisplayStyleCode(rule.spu);
                      const sizeLabel = td(formatWorkflowSizeLabel(rule.size));
                      const imgUrl = hasImageLibrary
                        ? imageResolver.resolveImageUrl(
                            rule.sku,
                            rule.spu,
                            rule.color,
                          )
                        : '';
                      const previewTitle = `${rule.sku} · ${displaySpu} · ${td(rule.color)} · ${sizeLabel}`;

                      return (
                        <tr
                          key={rule.id}
                          className="rw-virtual-row"
                          onContextMenu={(event) => {
                            if (shouldIgnoreContextMenuEvent(event.target)) {
                              return;
                            }
                            event.preventDefault();
                            event.stopPropagation();
                            setHoveredRule(null);
                            clearImageHover();
                            setContextMenuTarget({
                              type: 'sku',
                              sku: rule.sku,
                              spu: rule.spu || displaySpu,
                              color: rule.color,
                              size: sizeLabel,
                              x: event.clientX,
                              y: event.clientY,
                              customActions: [
                                {
                                  key: 'search-same-spu',
                                  label: tf(
                                    '筛选同款规则 ({spu})',
                                    'Filter Style Rules ({spu})',
                                    { spu: displaySpu },
                                  ),
                                  desc: t(
                                    '在当前规则库中检索该款号全部色码',
                                    'Filter all colors and sizes for this style',
                                  ),
                                  icon: Search,
                                  iconColor: 'text-primary',
                                  onSelect: () => setSearch(displaySpu),
                                },
                                ...(imgUrl
                                  ? [
                                      {
                                        key: 'preview-image',
                                        label: t('预览商品大图', 'Preview Product Image'),
                                        icon: Eye,
                                        iconColor: 'text-blue-500',
                                        onSelect: () =>
                                          openImagePreview(imgUrl, previewTitle),
                                      },
                                    ]
                                  : []),
                              ],
                              extraCopyItems: [
                                ...(effectiveKey
                                  ? [
                                      {
                                        key: 'copy-merge-key',
                                        label: tf(
                                          '复制并组键 ({key})',
                                          'Copy Merge Key ({key})',
                                          { key: effectiveKey },
                                        ),
                                        value: effectiveKey,
                                      },
                                    ]
                                  : []),
                                ...(rule.ruleText
                                  ? [
                                      {
                                        key: 'copy-rule-text',
                                        label: t(
                                          '复制在线配比规则原文',
                                          'Copy Raw Cloud Rule Text',
                                        ),
                                        value: rule.ruleText,
                                      },
                                    ]
                                  : []),
                              ],
                            });
                          }}
                        >
                          <td
                            onMouseEnter={(event) =>
                              handleRuleHoverEnter(
                                event,
                                rule,
                                effectiveKey,
                                isDraftOverride,
                              )
                            }
                            onMouseMove={handleRuleHoverMove}
                            onMouseLeave={handleRuleHoverLeave}
                          >
                            <div className="rw-rule-identity-row">
                              {hasImageLibrary && (
                                <WorkflowSkuThumb
                                  src={imgUrl}
                                  title={previewTitle}
                                  onHoverEnter={handleImageMouseEnter}
                                  onHoverMove={handleImageMouseMove}
                                  onHoverLeave={handleImageMouseLeave}
                                  onPreview={openImagePreview}
                                />
                              )}
                              <div className="rw-identity-cell">
                                <div className="rw-identity-top font-mono">
                                  <strong>{rule.sku}</strong>
                                </div>
                                <div className="rw-identity-sub font-mono">
                                  {displaySpu} · {td(rule.color)} · {sizeLabel}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td
                            className="text-center font-mono"
                            onMouseEnter={(event) =>
                              handleRuleHoverEnter(
                                event,
                                rule,
                                effectiveKey,
                                isDraftOverride,
                              )
                            }
                            onMouseMove={handleRuleHoverMove}
                            onMouseLeave={handleRuleHoverLeave}
                          >
                            {capText}
                          </td>
                          <td
                            onMouseEnter={(event) =>
                              handleRuleHoverEnter(
                                event,
                                rule,
                                effectiveKey,
                                isDraftOverride,
                              )
                            }
                            onMouseMove={handleRuleHoverMove}
                            onMouseLeave={handleRuleHoverLeave}
                          >
                            <div className="rw-rule-merge-cell">
                              <input
                                type="text"
                                className="rw-inline-text font-mono"
                                value={draft.mergeGroupKey}
                                disabled={isReadOnly}
                                placeholder={
                                  rule.parsedMergeGroupKey || 'SINGLE:...'
                                }
                                onChange={(event) =>
                                  updateRuleDraft(rule, {
                                    mergeGroupKey: event.target.value,
                                  })
                                }
                              />
                              <div className="rw-rule-merge-hint">
                                {visual.summaryText}
                              </div>
                            </div>
                          </td>
                          <td>
                            <WorkflowFrostedSelect
                              value={draft.factoryMode}
                              options={factoryModeOptions}
                              disabled={isReadOnly}
                              ariaLabel={tf(
                                '{sku} 工厂模式',
                                '{sku} Plant Mode',
                                { sku: rule.sku },
                              )}
                              onChange={(val) =>
                                updateRuleDraft(rule, {
                                  factoryMode: val as MoldingFactoryStrategy,
                                })
                              }
                            />
                          </td>
                          <td>
                            <WorkflowFrostedSelect
                              value={draft.forceCraft}
                              options={forceCraftOptions}
                              disabled={isReadOnly}
                              ariaLabel={tf(
                                '{sku} 强制工艺',
                                '{sku} Force Craft',
                                { sku: rule.sku },
                              )}
                              onChange={(val) =>
                                updateRuleDraft(rule, {
                                  forceCraft: val as WorkflowCraftType | '',
                                })
                              }
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              className="rw-inline-text font-mono"
                              value={draft.fixedRangeText}
                              disabled={isReadOnly}
                              placeholder={t('如 10-10', 'e.g. 10-10')}
                              onChange={(event) =>
                                updateRuleDraft(rule, {
                                  fixedRangeText: event.target.value,
                                })
                              }
                            />
                          </td>
                          <td className="text-center">
                            <Button
                              type="button"
                              size="sm"
                              variant={isDirty ? 'default' : 'outline'}
                              className="rw-inline-save-btn"
                              disabled={
                                isReadOnly || !isDirty || savingId === rule.id
                              }
                              onClick={() => handleSaveRule(rule)}
                            >
                              {savingId === rule.id ? (
                                <LoaderCircle
                                  size={12}
                                  className="animate-spin"
                                />
                              ) : (
                                <Save size={12} />
                              )}
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                    {paddingBottom > 0 && (
                      <tr aria-hidden="true" className="rw-virtual-spacer">
                        <td
                          colSpan={7}
                          style={{ height: `${paddingBottom}px` }}
                        />
                      </tr>
                    )}
                  </>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      {hoveredRule ? <RuleMergeHoverCard hovered={hoveredRule} /> : null}
      <ImageHoverPreviewCard image={hoveredImage} />
      <ImagePreviewModal image={activeImage} onClose={closeImagePreview} />
      {open && contextMenuTarget && (
        <MaintenanceContextMenu
          target={contextMenuTarget}
          onClose={() => setContextMenuTarget(null)}
          currentPage="replenishmentWorkflow"
        />
      )}
    </div>,
    document.body,
  );
});

export default MoldingRulesDrawer;
