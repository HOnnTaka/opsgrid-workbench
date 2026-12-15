import { memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useDropzone } from 'react-dropzone';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  Eye,
  FileSpreadsheet,
  GitCompare,
  LoaderCircle,
  MessageSquareText,
  Percent,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Sparkles,
  Table2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useStageDraftGuard, useStageWriteLock, type StageWriteLock } from './use-workflow-reload-guard';
import {
  DECISION_ACTION_OPTIONS,
  ceilTo20,
  computeDecisionFinalQty,
  formatDisplayStyleCode,
  formatWorkflowSizeLabel,
  isV10QuantityMode,
  parseDecisionRemark,
  type DecisionAction,
  type DecisionUploadParseResult,
  type DecisionValidationSummary,
  type ReplenishmentDecisionRowDto,
} from '@shared/replenishment-workflow';
import { CopyableCode } from '@/components/business-ui/CopyableCode';
import {
  MaintenanceContextMenu,
  shouldIgnoreContextMenuEvent,
  type MaintenanceContextMenuTarget,
} from '@/components/business-ui/MaintenanceContextMenu';
import { OperationalPanel } from '@/components/business-ui/OperationalPage';
import { Button } from '@/components/ui/button';
import ImagePreviewModal, {
  ImageHoverPreviewCard,
  useImageHoverPreview,
  useImagePreview,
} from '../ImagePreviewModal';
import {
  WorkflowBitableLinkChip,
  WorkflowCountryBadge,
  WorkflowFieldHint,
  WorkflowSkuThumb,
} from './WorkflowSharedCells';
import {
  WorkflowFrostedSelect,
  type WorkflowFrostedSelectOption,
} from './WorkflowFrostedPickers';
import {
  createWorkflowImageResolver,
  type WorkflowCatalogImageSource,
} from './workflow-image-lookup';
import { useLocale, tStatic, tfStatic } from '@/i18n';
import {
  advanceToMolding,
  applyRemarkInstructions,
  extractWorkflowErrorMessage,
  formatDateTimeShort,
  formatWorkflowInt,
  patchBatchRows,
  publishDecisionBitable,
  pullDecisionBitable,
  translateWorkflowDynamicText,
  uploadDecisionExcel,
  type PatchDecisionRowItem,
  type ReplenishmentBatchViewDto,
} from './workflow-api';

export interface Stage2UploadCheckPanelProps {
  batch: ReplenishmentBatchViewDto;
  rows: ReplenishmentDecisionRowDto[];
  catalogItems?: readonly WorkflowCatalogImageSource[];
  validation: DecisionValidationSummary;
  isActive: boolean;
  isLocked: boolean;
  isReadOnly: boolean;
  onNotifyReadOnly: () => void;
  onOpenRulesDrawer: (initialSearch?: string) => void;
  onDataUpdated: () => Promise<void>;
  onRowsSaved: (result: Pick<DecisionUploadParseResult, 'rows' | 'validation'>) => void;
  onAdvancedToMolding: () => Promise<void>;
  writeLock?: StageWriteLock;
}

type DraftFields = { [K in keyof RowDraftEdit]?: { value: RowDraftEdit[K] } };

interface RowDraftEdit {
  decisionAction: DecisionAction;
  customQty: string;
  remark: string;
}

type TableQuickFilter = 'all' | 'blocking' | 'warning' | 'remark';

const VIRTUAL_ROW_HEIGHT = 60;
const VIRTUAL_OVERSCAN = 10;

function rowKey(row: Pick<ReplenishmentDecisionRowDto, 'id' | 'sku' | 'countryCode'>): string {
  return row.id || `${row.sku}__${row.countryCode}`;
}

export const Stage2UploadCheckPanel = memo(function Stage2UploadCheckPanel({
  batch,
  rows: sourceRows,
  catalogItems = [],
  validation: sourceValidation,
  isActive,
  isLocked,
  isReadOnly,
  onNotifyReadOnly,
  onOpenRulesDrawer,
  onDataUpdated,
  onRowsSaved,
  onAdvancedToMolding,
  writeLock,
}: Stage2UploadCheckPanelProps) {
  const { locale, isEn, t, tf, td } = useLocale();
  const scrollRef = useRef<HTMLDivElement>(null);
  const decisionSelectOptions = useMemo<readonly WorkflowFrostedSelectOption[]>(
    () => [
      { value: '', label: t('待确认', 'Pending') },
      ...DECISION_ACTION_OPTIONS.map((opt) => ({ value: opt, label: td(opt) })),
    ],
    [t, td],
  );
  const [uploadResult, setUploadResult] =
    useState<DecisionUploadParseResult | null>(null);
  const [uploading, setUploading] = useState(false);
  const [pullingBitable, setPullingBitable] = useState(false);
  const [publishingBitable, setPublishingBitable] = useState(false);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const [savingRows, setSavingRows] = useState(false);
  const [applyingRemark, setApplyingRemark] = useState(false);
  const [roundingAll, setRoundingAll] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const localWriteLock = useStageWriteLock(
    t(
      '补货下单阶段②正在保存，请等待保存完成后再刷新。',
      'Stage 2 is saving edits. Please wait before refreshing.',
    ),
  );
  const activeWriteLock = writeLock ?? localWriteLock;
  const writingRows = activeWriteLock.busy || savingRows || applyingRemark || roundingAll || advancing || uploading || pullingBitable || publishingBitable;
  const editLocked = isLocked || advancing || uploading || pullingBitable;

  const isV10Batch = isV10QuantityMode(batch.quantitySourceMode);
  const quantitySourceMode = batch.quantitySourceMode;
  const decisionTable = batch.bitableMeta?.tables?.decision ?? null;
  const isBitablePruned =
    Boolean(batch.bitablePrunedAt) ||
    batch.bitableMeta?.status === 'pruned_to_excel';

  const [quickFilter, setQuickFilter] = useState<TableQuickFilter>('all');
  const [keyword, setKeyword] = useState('');
  // 每步成功即接纳服务端回执。后续操作失败时也以已保存的数据为基线。
  const [receipt, setReceipt] = useState<{
    batchId: string;
    source: typeof sourceRows;
    rows: typeof sourceRows;
    validation: typeof sourceValidation;
  } | null>(null);
  const current = receipt?.batchId === batch.id && receipt.source === sourceRows ? receipt : null;
  const rows = current?.rows ?? sourceRows;
  const validation = current?.validation ?? sourceValidation;
  const [fields, setFields] = useState<Record<string, DraftFields>>({});
  const editRevision = useRef(0);
  const { drafts, remainingFields } = useMemo(() => {
    const result: Record<string, RowDraftEdit> = {};
    let remaining = fields;
    for (const row of rows) {
      const key = rowKey(row);
      const edited = fields[key];
      if (!edited) continue;
      // 写入期间改回旧值仍算新编辑，等回执确定新基线后再清理已一致的字段。
      if (!writingRows) {
        const actionMatches = edited.decisionAction?.value === (row.decisionAction ?? '');
        const qtyMatches = edited.customQty?.value === String(row.customQty ?? '');
        const remarkMatches = edited.remark?.value === (row.remark ?? '');
        if (actionMatches || qtyMatches || remarkMatches) {
          if (remaining === fields) remaining = { ...fields };
          const next = { ...edited };
          if (actionMatches) delete next.decisionAction;
          if (qtyMatches) delete next.customQty;
          if (remarkMatches) delete next.remark;
          if (Object.keys(next).length) remaining[key] = next;
          else delete remaining[key];
        }
      }
      if (!remaining[key]) continue;
      result[key] = {
        decisionAction: edited.decisionAction?.value ?? row.decisionAction ?? '',
        customQty: edited.customQty?.value ?? String(row.customQty ?? ''),
        remark: edited.remark?.value ?? row.remark ?? '',
      };
    }
    return { drafts: result, remainingFields: remaining };
  }, [fields, rows, writingRows]);
  useEffect(() => {
    if (remainingFields !== fields) setFields(prev => prev === fields ? remainingFields : prev);
  }, [fields, remainingFields]);

  // 仅保留请求发出后改过的字段，避免新备注把取整或补码前的数量带回去。
  const clearSubmittedDrafts = useCallback(() => {
    setFields((latest) => {
      const kept: Record<string, DraftFields> = {};
      for (const [key, edited] of Object.entries(latest)) {
        const remaining = { ...edited };
        for (const field of Object.keys(edited) as (keyof RowDraftEdit)[]) {
          if (edited[field] === fields[key]?.[field]) delete remaining[field];
        }
        if (Object.keys(remaining).length) kept[key] = remaining;
      }
      return kept;
    });
  }, [fields]);

  const installRows = useCallback((result: Pick<DecisionUploadParseResult, 'rows' | 'validation'>) => {
    onRowsSaved(result);
    setReceipt({ batchId: batch.id, source: sourceRows, rows: result.rows, validation: result.validation });
  }, [batch.id, onRowsSaved, sourceRows]);

  const acceptRows = (result: Awaited<ReturnType<typeof patchBatchRows>>) => {
    installRows(result);
    clearSubmittedDrafts();
  };
  // 上传和拉取没有提交页面编辑。只更新行基线，让本地修改继续按字段叠加。
  const acceptImport = useCallback((result: DecisionUploadParseResult) => {
    installRows(result);
    setUploadResult(result);
  }, [installRows]);
  const [contextMenuTarget, setContextMenuTarget] =
    useState<MaintenanceContextMenuTarget | null>(null);

  useEffect(() => {
    setFields({});
    setReceipt(null);
    setUploadResult(null);
    setContextMenuTarget(null);
  }, [batch.id]);

  useEffect(() => {
    if (!isActive) {
      setContextMenuTarget(null);
    }
  }, [isActive]);

  const {
    hoveredImage,
    handleImageMouseEnter,
    handleImageMouseMove,
    handleImageMouseLeave,
    clearImageHover,
  } = useImageHoverPreview();
  const { activeImage, openImagePreview, closeImagePreview } =
    useImagePreview();

  const onDropDecisionFile = useCallback(
    async (acceptedFiles: File[]) => {
      if (isReadOnly) {
        onNotifyReadOnly();
        return;
      }
      if (isLocked) {
        toast.info(
          tStatic(
            '当前批次已封存归档，不可覆盖上传',
            'This batch is archived and locked against overwrite upload.',
          ),
        );
        return;
      }
      const file = acceptedFiles[0];
      if (!file) return;
      if (writingRows) return;
      if (!activeWriteLock.acquire()) return;
      setUploading(true);
      try {
        const result = await uploadDecisionExcel(batch.id, file);
        acceptImport(result);
        toast.success(
          tfStatic(
            '解析完成：匹配 {matched} 行，更新 {updated} 行{added}',
            'Parsed: matched {matched} rows, updated {updated} rows{added}',
            {
              matched: result.matchedRows,
              updated: result.updatedRowCount,
              added:
                result.addedRemarkRowCount > 0
                  ? tfStatic(
                      '，备注补码新增 {count} 行',
                      ', +{count} added via remarks',
                      { count: result.addedRemarkRowCount },
                    )
                  : '',
            },
          ),
        );
        await onDataUpdated();
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(
            error,
            tStatic('上传并解析决策表失败', 'Failed to upload & parse decision sheet'),
          ),
        );
      } finally {
        setUploading(false);
        activeWriteLock.release();
      }
    },
    [acceptImport, activeWriteLock, batch.id, isLocked, isReadOnly, onDataUpdated, onNotifyReadOnly, writingRows],
  );

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: onDropDecisionFile,
    accept: {
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [
        '.xlsx',
      ],
      'application/vnd.ms-excel': ['.xls'],
    },
    maxFiles: 1,
    disabled: isLocked || writingRows,
  });

  const dirtyUpdates = useMemo<PatchDecisionRowItem[]>(() => {
    const items: PatchDecisionRowItem[] = [];
    for (const row of rows) {
      const key = rowKey(row);
      const draft = drafts[key];
      if (!draft) continue;
      const origAction = row.decisionAction ?? '';
      const origCustom =
        row.customQty !== null && row.customQty !== undefined
          ? String(row.customQty)
          : '';
      const origRemark = row.remark ?? '';
      if (
        draft.decisionAction === origAction &&
        draft.customQty === origCustom &&
        draft.remark === origRemark
      ) {
        continue;
      }
      const parsedCustom =
        draft.customQty.trim() === ''
          ? null
          : Number.parseInt(draft.customQty.trim(), 10);
      items.push({
        id: row.id,
        sku: row.sku,
        countryCode: row.countryCode,
        decisionAction: draft.decisionAction,
        customQty:
          parsedCustom !== null && Number.isFinite(parsedCustom)
            ? parsedCustom
            : null,
        remark: draft.remark,
      });
    }
    return items;
  }, [rows, drafts]);

  const imageResolver = useMemo(
    () => createWorkflowImageResolver(rows, catalogItems),
    [rows, catalogItems],
  );

  const dirtyCount = dirtyUpdates.length;
  useStageDraftGuard(
    activeWriteLock,
    dirtyCount > 0
      ? t(
          '补货下单阶段②有未保存的编辑，请先点击「保存页面修改」或「撤销未保存」，再刷新页面。',
          'Stage 2 has unsaved edits. Save or discard changes before refreshing.',
        )
      : undefined,
    writingRows
      ? t(
          '补货下单阶段②正在保存，请等待保存完成后再刷新。',
          'Stage 2 is saving edits. Please wait before refreshing.',
        )
      : undefined,
  );

  const issueSkuCountrySet = useMemo(() => {
    const blockingSet = new Set<string>();
    const warningSet = new Set<string>();
    const blockingSkuOnly = new Set<string>();
    const warningSkuOnly = new Set<string>();

    for (const issue of validation.blockingIssues) {
      if (issue.rowId) blockingSet.add(issue.rowId);
      if (issue.countryCode) {
        blockingSet.add(`${issue.sku}__${issue.countryCode}`);
      } else {
        blockingSkuOnly.add(issue.sku);
      }
    }
    for (const issue of validation.warningIssues) {
      if (issue.rowId) warningSet.add(issue.rowId);
      if (issue.countryCode) {
        warningSet.add(`${issue.sku}__${issue.countryCode}`);
      } else {
        warningSkuOnly.add(issue.sku);
      }
    }
    return { blockingSet, warningSet, blockingSkuOnly, warningSkuOnly };
  }, [validation]);

  const remarkDiagnosticRows = useMemo(() => {
    return rows.filter((row) => {
      const parsed = row.parsedRemark ?? parseDecisionRemark(row.remark);
      return (
        parsed.supplementInstructions.length > 0 ||
        parsed.moldingHints.length > 0 ||
        parsed.statusNotes.length > 0
      );
    });
  }, [rows]);

  const unappliedRemarkCount = useMemo(() => {
    return rows.filter((row) => {
      const parsed = row.parsedRemark ?? parseDecisionRemark(row.remark);
      return (
        parsed.supplementInstructions.length > 0 &&
        !row.remarkInstructionsApplied
      );
    }).length;
  }, [rows]);

  const decisionBreakdown = useMemo(() => {
    const counts = {
      order: 0,
      skip: 0,
      half: 0,
      custom: 0,
      empty: 0,
      totalFinalQty: 0,
    };
    for (const row of rows) {
      const draft = drafts[rowKey(row)];
      const action = draft ? draft.decisionAction : row.decisionAction;
      const customVal = draft
        ? draft.customQty.trim()
          ? Number(draft.customQty)
          : null
        : row.customQty;
      const finalQty = draft
        ? computeDecisionFinalQty(
            action,
            row.suggestedQty,
            customVal,
            quantitySourceMode,
          )
        : row.finalQty;
      counts.totalFinalQty += finalQty;
      if (action === '✔下单') counts.order += 1;
      else if (action === '×不下单') counts.skip += 1;
      else if (action === '⚪按50%下单') counts.half += 1;
      else if (action === '⭐自填') counts.custom += 1;
      else counts.empty += 1;
    }
    return counts;
  }, [rows, drafts, quantitySourceMode]);

  const filteredRows = useMemo(() => {
    const q = keyword.trim().toUpperCase();
    return rows.filter((row) => {
      const idKey = row.id;
      const pairKey = `${row.sku.toUpperCase()}__${row.countryCode}`;
      const isBlocking =
        (idKey && issueSkuCountrySet.blockingSet.has(idKey)) ||
        issueSkuCountrySet.blockingSet.has(pairKey) ||
        issueSkuCountrySet.blockingSkuOnly.has(row.sku.toUpperCase());
      const isWarning =
        (idKey && issueSkuCountrySet.warningSet.has(idKey)) ||
        issueSkuCountrySet.warningSet.has(pairKey) ||
        issueSkuCountrySet.warningSkuOnly.has(row.sku.toUpperCase());

      if (quickFilter === 'blocking' && !isBlocking) return false;
      if (quickFilter === 'warning' && !isWarning) return false;
      if (quickFilter === 'remark') {
        const parsed = row.parsedRemark ?? parseDecisionRemark(row.remark);
        if (parsed.supplementInstructions.length === 0) return false;
      }

      if (q) {
        const hay = `${row.sku} ${row.spu} ${formatDisplayStyleCode(row.spu)} ${row.color} ${row.size} ${row.remark ?? ''}`.toUpperCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, quickFilter, keyword, issueSkuCountrySet]);

  const rowVirtualizer = useVirtualizer({
    count: filteredRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => VIRTUAL_ROW_HEIGHT,
    overscan: VIRTUAL_OVERSCAN,
    getItemKey: (index) =>
      filteredRows[index]?.id ??
      `${filteredRows[index]?.sku}_${filteredRows[index]?.countryCode}_${index}`,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const paddingTop = virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    virtualItems.length > 0
      ? Math.max(0, totalSize - virtualItems[virtualItems.length - 1].end)
      : 0;

  const updateRowDraft = useCallback(
    (row: ReplenishmentDecisionRowDto, patch: Partial<RowDraftEdit>) => {
      if (editLocked) return;
      editRevision.current += 1;
      const key = rowKey(row);
      setFields((prev) => ({
        ...prev,
        [key]: {
          ...prev[key],
          ...(patch.decisionAction !== undefined && { decisionAction: { value: patch.decisionAction } }),
          ...(patch.customQty !== undefined && { customQty: { value: patch.customQty } }),
          ...(patch.remark !== undefined && { remark: { value: patch.remark } }),
        },
      }));
    },
    [editLocked],
  );

  const handleRowContextMenu = useCallback(
    (
      event: MouseEvent<HTMLTableRowElement>,
      row: ReplenishmentDecisionRowDto,
      displaySpu: string,
      sizeLabel: string,
      imgUrl: string,
      previewTitle: string,
    ) => {
      if (shouldIgnoreContextMenuEvent(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      clearImageHover();
      setContextMenuTarget({
        type: 'sku',
        sku: row.sku,
        spu: row.spu || displaySpu,
        color: row.color,
        size: sizeLabel,
        x: event.clientX,
        y: event.clientY,
        customActions: [
          ...(!isLocked && !isReadOnly
            ? [
                {
                  key: 'set-order',
                  label: t('快速设为「✔下单」', 'Set to "✔ Order"'),
                  icon: Check,
                  iconColor: 'text-emerald-500',
                  onSelect: () =>
                    updateRowDraft(row, { decisionAction: '✔下单' }),
                },
                {
                  key: 'set-half',
                  label: t('快速设为「⚪按50%下单」', 'Set to "⚪ Order 50%"'),
                  icon: Percent,
                  iconColor: 'text-amber-500',
                  onSelect: () =>
                    updateRowDraft(row, { decisionAction: '⚪按50%下单' }),
                },
                {
                  key: 'set-skip',
                  label: t('快速设为「×不下单」', 'Set to "× Skip"'),
                  icon: Ban,
                  iconColor: 'text-rose-500',
                  onSelect: () =>
                    updateRowDraft(row, { decisionAction: '×不下单' }),
                },
              ]
            : []),
          {
            key: 'filter-spu',
            label: tf('筛选同款明细 ({spu})', 'Filter Style Rows ({spu})', {
              spu: displaySpu,
            }),
            icon: Search,
            iconColor: 'text-primary',
            onSelect: () => setKeyword(displaySpu),
          },
          {
            key: 'open-rules',
            label: tf(
              '在配码规则库中查看 ({sku})',
              'View in Molding Rules ({sku})',
              { sku: row.sku },
            ),
            icon: Settings2,
            iconColor: 'text-indigo-500',
            onSelect: () => onOpenRulesDrawer(row.sku),
          },
          ...(imgUrl
            ? [
                {
                  key: 'preview-image',
                  label: t('预览商品大图', 'Preview Product Image'),
                  icon: Eye,
                  iconColor: 'text-blue-500',
                  onSelect: () =>
                    openImagePreview(imgUrl, previewTitle || row.sku),
                },
              ]
            : []),
        ],
      });
    },
    [
      clearImageHover,
      isLocked,
      isReadOnly,
      onOpenRulesDrawer,
      openImagePreview,
      t,
      tf,
      updateRowDraft,
    ],
  );

  const handleSaveDirtyRows = async (): Promise<boolean> => {
    if (isReadOnly) {
      onNotifyReadOnly();
      return false;
    }
    if (isLocked || writingRows) return false;
    if (dirtyUpdates.length === 0) return true;
    if (!activeWriteLock.acquire()) return false;
    setSavingRows(true);
    try {
      acceptRows(await patchBatchRows(batch.id, dirtyUpdates, false));
      toast.success(
        tfStatic('已保存 {count} 行页面编辑', 'Saved {count} edited rows', {
          count: dirtyUpdates.length,
        }),
      );
      await onDataUpdated();
      return true;
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('保存页面编辑失败', 'Failed to save edited rows'),
        ),
      );
      return false;
    } finally {
      setSavingRows(false);
      activeWriteLock.release();
    }
  };

  const handleApplyRemarks = async (mode: 'apply_all' | 'ignore_all') => {
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    if (isLocked || writingRows) return;
    if (!activeWriteLock.acquire()) return;
    setApplyingRemark(true);
    try {
      if (dirtyUpdates.length > 0) {
        acceptRows(await patchBatchRows(batch.id, dirtyUpdates, false));
      }
      acceptRows(await applyRemarkInstructions(batch.id, mode));
      toast.success(
        mode === 'apply_all'
          ? isV10Batch
            ? tStatic(
                '已一键应用全部备注补码指令（V10 按四国合计与日均占比拆 20 倍数分摊）',
                'Applied all remark size directives (V10 4-country totals split in 20s by daily sales)',
              )
            : tStatic(
                '已一键应用全部备注补码指令（含缺尺码自动补行）',
                'Applied all remark size directives (auto-added missing size rows)',
              )
          : tStatic(
              '已标记忽略未应用备注指令',
              'Marked pending remark directives as ignored',
            ),
      );
      await onDataUpdated();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('处理备注指令失败', 'Failed to process remark directives'),
        ),
      );
    } finally {
      setApplyingRemark(false);
      activeWriteLock.release();
    }
  };

  const handleRoundAllTo20 = async () => {
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    if (isLocked || writingRows) return;
    if (!activeWriteLock.acquire()) return;
    setRoundingAll(true);
    try {
      acceptRows(await patchBatchRows(batch.id, dirtyUpdates, true));
      toast.success(
        tStatic(
          '已将全部非 20 倍数下单量按 20 向上取整',
          'Rounded all non-20-multiple order quantities up to multiples of 20',
        ),
      );
      await onDataUpdated();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('一键向上取整失败', 'Failed to round up quantities'),
        ),
      );
    } finally {
      setRoundingAll(false);
      activeWriteLock.release();
    }
  };

  const handlePullFromBitable = async () => {
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    if (isLocked) {
      toast.info(
        tStatic(
          '当前批次已留底锁只读，不可再覆盖拉取',
          'Batch is archived/read-only and cannot pull updates.',
        ),
      );
      return;
    }
    if (writingRows) return;
    if (!activeWriteLock.acquire()) return;
    setPullingBitable(true);
    try {
      const result = await pullDecisionBitable(batch.id);
      acceptImport(result);
      toast.success(
        tfStatic(
          '已从在线多维表同步：匹配 {matched} 行，变更 {diffs} 项{added}',
          'Synced from Bitable: {matched} matched, {diffs} diffs{added}',
          {
            matched: result.matchedRows,
            diffs: result.diffs.length,
            added:
              result.addedRemarkRowCount > 0
                ? tfStatic(
                    '，表末手增 {count} 行',
                    ', +{count} manually added rows',
                    { count: result.addedRemarkRowCount },
                  )
                : '',
          },
        ),
      );
      await onDataUpdated();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('从在线多维表拉取决策失败', 'Failed to pull decisions from Bitable'),
        ),
      );
    } finally {
      setPullingBitable(false);
      activeWriteLock.release();
    }
  };

  const handlePublishDecisionBitableQuick = async () => {
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    if (isLocked || writingRows || !activeWriteLock.acquire()) return;
    setPublishingBitable(true);
    try {
      const res = await publishDecisionBitable(batch.id);
      toast.success(
        tfStatic(
          '已发布至在线多维表「{name}」',
          'Published to online Bitable "{name}"',
          { name: res.table.tableName },
        ),
      );
      await onDataUpdated();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('发布至在线多维表失败', 'Failed to publish to online Bitable'),
        ),
      );
    } finally {
      setPublishingBitable(false);
      activeWriteLock.release();
    }
  };

  const handleAdvance = async () => {
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    if (isLocked || writingRows) return;
    if (validation.blockingCount > 0) {
      toast.warning(
        tfStatic(
          '尚有 {count} 条阻断检查未解决，请先处理后再进入注塑配码',
          '{count} blocking issue(s) remain. Resolve them before advancing to molding.',
          { count: validation.blockingCount },
        ),
      );
      return;
    }
    if (!activeWriteLock.acquire()) return;
    const revision = editRevision.current;
    setAdvancing(true);
    try {
      if (dirtyUpdates.length > 0) {
        acceptRows(await patchBatchRows(batch.id, dirtyUpdates, false));
      }
      if (editRevision.current !== revision) {
        toast.info(
          tStatic(
            '保存期间有新的编辑，请核对后再进入注塑配码。',
            'New edits occurred while saving. Review before advancing to molding.',
          ),
        );
        return;
      }
      await advanceToMolding(batch.id);
      toast.success(
        tStatic(
          '决策检查通过，已进入阶段③ 注塑配码',
          'Checks passed. Advanced to Stage 3: Molding Allocation.',
        ),
      );
      await onAdvancedToMolding();
      clearSubmittedDrafts();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('校验未通过，无法进入注塑配码', 'Validation failed; cannot advance to molding'),
        ),
      );
    } finally {
      setAdvancing(false);
      activeWriteLock.release();
    }
  };

  const canProceed =
    !isLocked && validation.blockingCount === 0 && !writingRows;

  return (
    <div className="rw-stage-stack">
      {/* 在线多维表直连拉取区 + 进入阶段③主操作 + 折叠 Excel 兜底 */}
      <OperationalPanel className="rw-panel rw-upload-panel">
        <div className="rw-stage2-top-grid">
          <div className="rw-bitable-sync-card">
            <div className="rw-bitable-sync-head">
              <div className="rw-title-with-hint">
                <Table2 size={16} className="rw-bitable-icon" aria-hidden="true" />
                <strong>
                  {t(
                    '多维表决策直连同步（推荐）',
                    'Online Bitable Direct Sync (Recommended)',
                  )}
                </strong>
                <WorkflowFieldHint
                  title={t(
                    '在线填写 AK / AL / AM 列说明',
                    'Guide for Online Columns AK / AL / AM',
                  )}
                  side="bottom"
                  align="start"
                >
                  <ul className="rw-hint-list">
                    <li>
                      <strong>{t('确认 (AK 列)', 'Confirm (Col AK)')}</strong>
                      {t('：在在线多维表直接下拉选 ', ': Select ')}
                      <code>✔下单</code>
                      {isEn ? ` (${td('✔下单')})` : ''}
                      {t('、', ', ')}
                      <code>×不下单</code>
                      {isEn ? ` (${td('×不下单')})` : ''}
                      {t('、', ', ')}
                      <code>⚪按50%下单</code>
                      {isEn ? ` (${td('⚪按50%下单')})` : ''}
                      {t('、', ', ')}
                      <code>⭐自填</code>
                      {isEn ? ` (${td('⭐自填')})` : ''}
                      {t('。', '.')}
                    </li>
                    <li>
                      <strong>{t('自填数量 (AL 列)', 'Custom Qty (Col AL)')}</strong>
                      {t('：仅当确认列为 ', ': Filled only when Confirm is ')}
                      <code>⭐自填</code>
                      {t(' 时填写，', ', ')}
                      {isV10Batch ? (
                        <>
                          {t(
                            '需 ≥0 的整数（V10 将在下游按同 SKU 四国合并后统一取整 20）。',
                            'integer >= 0 (V10 merges across 4 sites and rounds up by 20 downstream).',
                          )}
                        </>
                      ) : (
                        <>
                          {t('需 ≥0 的 ', 'must be >= 0 and a ')}
                          <strong>{t('20 的倍数', 'multiple of 20')}</strong>
                          {t('。', '.')}
                        </>
                      )}
                    </li>
                    <li>
                      <strong>{t('备注 (AM 列)', 'Remark (Col AM)')}</strong>
                      {t(
                        '：支持自然语言（',
                        ': Supports directives (',
                      )}
                      <code>37码补下80双</code>
                      {t('、', ', ')}
                      <code>37-40码各120双</code>
                      {t('）、括号斜杠（', '), slash syntax (')}
                      <code>36-500/37-700</code>
                      {t('）、多行尺码表（每行 ', '), multi-line size list (')}
                      <code>36-500</code>
                      {t('）、增减量（', '), deltas (')}
                      <code>39码+100</code>
                      {t('、', ', ')}
                      <code>36码减40双</code>
                      {t('）与配码提示。', '), and molding hints.')}
                    </li>
                    <li>
                      <strong>{t('备注写法注意', 'Formatting Rules')}</strong>
                      {t(
                        '：多组「尺码-数量」必须用',
                        ': Separate multiple size-qty pairs with ',
                      )}
                      <strong>
                        {t(
                          '换行、/、空格或逗号',
                          'newlines, /, spaces, or commas',
                        )}
                      </strong>
                      {t(
                        '隔开（勿无分隔粘连）；且必须写在',
                        '; enter remarks on the ',
                      )}
                      <strong>
                        {t('目标颜色所在行', 'target style + color row')}
                      </strong>
                      {t(
                        '（按当前行款号 + 颜色匹配，不跨色新建）。',
                        ' (matched by current style & color; no cross-color creation). ',
                      )}
                      {isV10Batch
                        ? t(
                            'V10 下补码数为四国合计，按日均占比拆 20 倍数且同款同色自动去重；阶段④只读「03_SKU汇总」会自动透传此处备注留痕。',
                            'V10 splits 4-country remark totals by daily sales in 20s and deduplicates by style-color; Stage 4 03_SKU_Summary preserves these notes.',
                          )
                        : t(
                            '阶段④只读「03_SKU汇总」会自动透传此处备注留痕。',
                            'Stage 4 03_SKU_Summary preserves these remark traces read-only.',
                          )}
                    </li>
                  </ul>
                </WorkflowFieldHint>
              </div>
              {batch.bitableMeta?.lastPulledAt && (
                <span className="rw-bitable-last-pull font-mono">
                  {t('最近拉取：', 'Last Pulled: ')}
                  {formatDateTimeShort(batch.bitableMeta.lastPulledAt)}
                </span>
              )}
            </div>

            {decisionTable && !isBitablePruned ? (
              <>
                <WorkflowBitableLinkChip
                  table={decisionTable}
                  subtitle={t(
                    '无需导出与上传 Excel；计划专员在线确认后，点击右侧按钮直接拉取计算 Diff 与 6 类校验',
                    'No Excel export/upload needed; click below after online review to pull and run Diff & 6 validation checks',
                  )}
                />
                <div className="rw-bitable-sync-actions">
                  <Button
                    type="button"
                    className="rw-primary-btn"
                    disabled={isLocked || writingRows || isReadOnly}
                    onClick={handlePullFromBitable}
                  >
                    {pullingBitable ? (
                      <LoaderCircle size={14} className="animate-spin" />
                    ) : (
                      <CloudDownload size={14} />
                    )}
                    <span>
                      {t('从多维表拉取最新决策', 'Pull Latest Decisions from Bitable')}
                    </span>
                  </Button>
                </div>
              </>
            ) : (
              <div className="rw-bitable-empty-box">
                <span>
                  {isBitablePruned
                    ? t(
                        '本批次已超一季度并释放多维表空间，历史数据锁定仅可查看。',
                        'This batch is over 1 quarter old; online Bitable tables were pruned and archived data is read-only.',
                      )
                    : t(
                        '尚未发布本批次的「01_决策表」到在线多维表，请先发布后再在线协作拉取。',
                        '"01_Decision_Sheet" is not published to online Bitable yet. Publish first to collaborate online.',
                      )}
                </span>
                {!isBitablePruned && (
                  <Button
                    type="button"
                    className="rw-primary-btn"
                    disabled={isLocked || writingRows || isReadOnly}
                    onClick={handlePublishDecisionBitableQuick}
                  >
                    {publishingBitable ? (
                      <LoaderCircle size={14} className="animate-spin" />
                    ) : (
                      <Table2 size={14} />
                    )}
                    <span>
                      {t(
                        '立即发布 01_决策表 至在线多维表',
                        'Publish 01_Decision_Sheet to Bitable',
                      )}
                    </span>
                  </Button>
                )}
              </div>
            )}

            <div className="rw-fallback-collapse">
              <button
                type="button"
                className="rw-fallback-toggle"
                aria-expanded={fallbackOpen}
                onClick={() => setFallbackOpen((prev) => !prev)}
              >
                {fallbackOpen ? (
                  <ChevronDown size={13} />
                ) : (
                  <ChevronRight size={13} />
                )}
                <span>
                  {t(
                    '兜底方式：上传本地回填 Excel (.xlsx / .xls)',
                    'Fallback: Upload Local Filled Excel (.xlsx / .xls)',
                  )}
                </span>
              </button>
              {fallbackOpen && (
                <div
                  {...getRootProps()}
                  className={`rw-dropzone rw-dropzone--compact${
                    isDragActive ? ' is-drag-active' : ''
                  }${isLocked ? ' is-disabled' : ''}`}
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
                        ? t(
                            '正在解析 41 列回填决策表…',
                            'Parsing 41-col filled decision sheet…',
                          )
                        : t(
                            '拖拽或点击上传本地回填决策表 (.xlsx)',
                            'Drop or click to upload filled decision workbook (.xlsx)',
                          )}
                    </strong>
                    <span>
                      {t(
                        '兜底通道：支持导入线下修改的 41 列 Excel 并计算变更 Diff 与 6 类异常',
                        'Fallback channel: import offline-edited 41-col Excel to compute diffs & 6 rule checks',
                      )}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="rw-stage2-cta-box">
            <div className="rw-stage2-summary-mini font-mono">
              <span>
                {t('确认下单', 'Order')} <strong>{decisionBreakdown.order}</strong> ·{' '}
                {t('按50%', '50%')} <strong>{decisionBreakdown.half}</strong> ·{' '}
                {t('自填', 'Custom')} <strong>{decisionBreakdown.custom}</strong> ·{' '}
                {t('不下单', 'Skip')} <strong>{decisionBreakdown.skip}</strong> ·{' '}
                {t('待填', 'Pending')} <strong>{decisionBreakdown.empty}</strong>
              </span>
              <span>
                {t('当前预计下单总量：', 'Current Estimated Order Total: ')}
                <strong>
                  {formatWorkflowInt(decisionBreakdown.totalFinalQty, locale)}{' '}
                  {td('双')}
                </strong>
              </span>
            </div>

            <Button
              type="button"
              className="rw-primary-btn rw-advance-btn"
              disabled={!canProceed}
              onClick={handleAdvance}
              title={
                validation.blockingCount > 0
                  ? tf(
                      '存在 {count} 条阻断错误，需先修正或应用备注',
                      '{count} blocking error(s) remain; fix or apply remarks first',
                      { count: validation.blockingCount },
                    )
                  : t(
                      '检查通过，进入阶段③注塑配码',
                      'Checks passed; advance to Stage 3 Molding',
                    )
              }
            >
              {advancing ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <CheckCircle2 size={14} />
              )}
              <span>
                {t(
                  '检查通过，进入下一流程（注塑配码）',
                  'Checks Passed — Advance to Molding',
                )}
              </span>
              <ArrowRight size={14} />
            </Button>
          </div>
        </div>
      </OperationalPanel>

      {/* 3 块诊断面板：Diff 汇总 / 阻断与警示 / 备注指令 */}
      <section
        className="rw-diagnostics-grid"
        aria-label={t('上传解析与校验诊断', 'Upload Diff & Validation Diagnostics')}
      >
        {/* 1. 变更 Diff 汇总 */}
        <OperationalPanel className="rw-panel rw-diag-card">
          <div className="rw-diag-header">
            <div className="rw-diag-title">
              <GitCompare size={15} aria-hidden="true" />
              <span>{t('① 变更 Diff 汇总', '1. Change Diff Summary')}</span>
            </div>
            {uploadResult ? (
              <span className="rw-diag-pill font-mono">
                {tf('更新 {updated} / 新增 {added}', 'Upd {updated} / +{added}', {
                  updated: uploadResult.updatedRowCount,
                  added: uploadResult.addedRemarkRowCount,
                })}
              </span>
            ) : (
              <span className="rw-diag-pill font-mono">
                {t('实时汇总', 'Live Summary')}
              </span>
            )}
          </div>

          {uploadResult ? (
            <div className="rw-diag-body">
              <div className="rw-diff-stats font-mono">
                <span>
                  {tf('解析 {count} 行', 'Parsed {count}', {
                    count: uploadResult.totalParsedRows,
                  })}
                </span>
                <span>
                  {tf('匹配 {count} 行', 'Matched {count}', {
                    count: uploadResult.matchedRows,
                  })}
                </span>
                <span>
                  {tf('变更 {count} 项', 'Diffs {count}', {
                    count: uploadResult.diffs.length,
                  })}
                </span>
                {uploadResult.unmatchedRows.length > 0 && (
                  <span className="is-warn">
                    {tf('未匹配 {count} 行', 'Unmatched {count}', {
                      count: uploadResult.unmatchedRows.length,
                    })}
                  </span>
                )}
              </div>
              {uploadResult.diffs.length > 0 ? (
                <div className="rw-diag-scroll">
                  {uploadResult.diffs.slice(0, 40).map((diff, idx) => (
                    <button
                      key={`${diff.sku}_${diff.countryCode}_${idx}`}
                      type="button"
                      className="rw-diag-item"
                      onClick={() => setKeyword(diff.sku)}
                    >
                      <span className="font-mono rw-diag-sku">
                        {diff.sku} ({diff.countryCode})
                      </span>
                      <span className="rw-diag-desc">
                        {diff.prevAction ? td(diff.prevAction) : t('空', 'Empty')} →{' '}
                        <strong>
                          {diff.nextAction ? td(diff.nextAction) : t('空', 'Empty')}
                        </strong>{' '}
                        · {formatWorkflowInt(diff.prevFinalQty, locale)} →{' '}
                        <strong>{formatWorkflowInt(diff.nextFinalQty, locale)}</strong>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="rw-diag-empty">
                  {t(
                    '上传文件与当前工作台内容一致，无新增字段变化',
                    'Uploaded sheet matches current workbench data with no changes.',
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="rw-diag-body">
              <div className="rw-diag-empty">
                {t(
                  '上传回填 `.xlsx` 后将在此展示逐行字段 Diff 与未匹配行明细；当前已载入 ',
                  'Row-level diffs and unmatched rows appear here after pulling Bitable or uploading `.xlsx`; currently loaded ',
                )}
                <strong className="font-mono">{rows.length}</strong>
                {t(' 行决策记录。', ' decision rows.')}
              </div>
            </div>
          )}
        </OperationalPanel>

        {/* 2. 阻断与警示检查卡片 */}
        <OperationalPanel className="rw-panel rw-diag-card">
          <div className="rw-diag-header">
            <div className="rw-diag-title">
              <AlertOctagon
                size={15}
                className={
                  validation.blockingCount > 0
                    ? 'rw-text-destructive'
                    : 'rw-text-success'
                }
                aria-hidden="true"
              />
              <span>{t('② 阻断 & 警示检查', '2. Blocking & Warnings')}</span>
            </div>
            <div className="rw-diag-badges font-mono">
              <span
                className={`rw-severity-pill ${
                  validation.blockingCount > 0 ? 'is-blocking' : 'is-clear'
                }`}
              >
                {tf('阻断 {count}', 'Block {count}', {
                  count: validation.blockingCount,
                })}
              </span>
              <span
                className={`rw-severity-pill ${
                  validation.warningCount > 0 ? 'is-warning' : 'is-clear'
                }`}
              >
                {tf('警示 {count}', 'Warn {count}', {
                  count: validation.warningCount,
                })}
              </span>
            </div>
          </div>

          <div className="rw-diag-body">
            <div className="rw-check-summary-grid font-mono">
              <button
                type="button"
                className={`rw-check-chip${
                  validation.countsByCode.MISSING_DECISION > 0
                    ? ' is-blocking'
                    : ''
                }`}
                onClick={() => setQuickFilter('blocking')}
              >
                {tf('漏填确认 {count}', 'Missing Confirm {count}', {
                  count: validation.countsByCode.MISSING_DECISION,
                })}
              </button>
              <button
                type="button"
                className={`rw-check-chip${
                  validation.countsByCode.INVALID_CUSTOM_QTY > 0
                    ? ' is-blocking'
                    : ''
                }`}
                onClick={() => setQuickFilter('blocking')}
              >
                {tf('⭐自填无效 {count}', 'Invalid Custom {count}', {
                  count: validation.countsByCode.INVALID_CUSTOM_QTY,
                })}
              </button>
              <button
                type="button"
                className={`rw-check-chip${
                  validation.countsByCode.UNAPPLIED_REMARK_INSTRUCTION > 0
                    ? ' is-blocking'
                    : ''
                }`}
                onClick={() => setQuickFilter('blocking')}
              >
                {tf('未应用备注 {count}', 'Unapplied Remark {count}', {
                  count: validation.countsByCode.UNAPPLIED_REMARK_INSTRUCTION,
                })}
              </button>
              {isV10Batch ? (
                <button
                  type="button"
                  className="rw-check-chip"
                  title={t(
                    'V10 口径：单国保留精确整数，阶段③配码前与阶段⑤汇总时按 SKU 四国合并后向上取整 20（防虚增）',
                    'V10 Rule: keeps exact per-country integers, rounding up by 20 after 4-country SKU merge in Stages 3 & 5',
                  )}
                  onClick={() => setQuickFilter('all')}
                >
                  {t('V10合并取整', 'V10 Merge Round-20')}
                </button>
              ) : (
                <button
                  type="button"
                  className={`rw-check-chip${
                    validation.countsByCode.NOT_MULTIPLE_OF_20 > 0
                      ? ' is-warning'
                      : ''
                  }`}
                  onClick={() => setQuickFilter('warning')}
                >
                  {tf('非20倍数 {count}', 'Not Mult-20 {count}', {
                    count: validation.countsByCode.NOT_MULTIPLE_OF_20,
                  })}
                </button>
              )}
              <button
                type="button"
                className={`rw-check-chip${
                  validation.countsByCode.UNEXPECTED_CUSTOM_QTY > 0
                    ? ' is-warning'
                    : ''
                }`}
                onClick={() => setQuickFilter('warning')}
              >
                {tf('非⭐填数量 {count}', 'Unused Custom Qty {count}', {
                  count: validation.countsByCode.UNEXPECTED_CUSTOM_QTY,
                })}
              </button>
              <button
                type="button"
                className={`rw-check-chip${
                  validation.countsByCode.MIXED_COUNTRY_DECISION > 0
                    ? ' is-warning'
                    : ''
                }`}
                onClick={() => setQuickFilter('warning')}
              >
                {tf('跨国混合 {count}', 'Mixed Country {count}', {
                  count: validation.countsByCode.MIXED_COUNTRY_DECISION,
                })}
              </button>
            </div>

            {validation.blockingIssues.length === 0 &&
            validation.warningIssues.length === 0 ? (
              <div className="rw-diag-empty rw-text-success">
                {t(
                  '全部 6 类规则检查通过，无阻断错误或警示项',
                  'All 6 rule checks passed with zero blocking errors or warnings.',
                )}
              </div>
            ) : (
              <div className="rw-diag-scroll">
                {validation.blockingIssues.slice(0, 30).map((issue, idx) => (
                  <button
                    key={`blk_${issue.code}_${issue.sku}_${idx}`}
                    type="button"
                    className="rw-diag-item is-blocking"
                    onClick={() => setKeyword(issue.sku)}
                  >
                    <span className="rw-diag-tag is-blocking">
                      {t('阻断', 'Block')}
                    </span>
                    <span className="rw-diag-desc">
                      {translateWorkflowDynamicText(issue.message, locale)}
                    </span>
                  </button>
                ))}
                {validation.warningIssues.slice(0, 30).map((issue, idx) => (
                  <button
                    key={`warn_${issue.code}_${issue.sku}_${idx}`}
                    type="button"
                    className="rw-diag-item is-warning"
                    onClick={() => setKeyword(issue.sku)}
                  >
                    <span className="rw-diag-tag is-warning">
                      {t('警示', 'Warn')}
                    </span>
                    <span className="rw-diag-desc">
                      {translateWorkflowDynamicText(issue.message, locale)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </OperationalPanel>

        {/* 3. 备注补码指令识别与快捷修复 */}
        <OperationalPanel className="rw-panel rw-diag-card">
          <div className="rw-diag-header">
            <div className="rw-diag-title">
              <MessageSquareText size={15} aria-hidden="true" />
              <span>
                {t('③ 备注补码指令 & 批处理', '3. Remark Directives & Batch Ops')}
              </span>
              <WorkflowFieldHint
                title={t(
                  '备注补码可识别写法与注意事项',
                  'Recognized Remark Directives & Rules',
                )}
                side="bottom"
                align="start"
              >
                <ul className="rw-hint-list">
                  <li>
                    <strong>{t('可识别写法', 'Supported Syntax')}</strong>
                    {t('：', ': ')}
                    <code>37码补下80双</code>
                    {t('、', ', ')}
                    <code>37-40码各120双</code>
                    {t('、', ', ')}
                    <code>36-500/37-700</code>
                    {t('、多行清单（每行 ', ', multi-line list (')}
                    <code>36-500</code>
                    {t('）及增减量（', ') & deltas (')}
                    <code>39码+100</code>
                    {t('、', ', ')}
                    <code>36码减40双</code>
                    {t('）。', ').')}
                  </li>
                  <li>
                    <strong>{t('分隔符要求', 'Delimiters')}</strong>
                    {t('：多组「尺码-数量」请用', ': Separate pairs with ')}
                    <strong>
                      {t('换行、/、空格或逗号', 'newlines, /, spaces, or commas')}
                    </strong>
                    {t(
                      '隔开，避免无分隔粘连导致无法解析。',
                      ' so they parse accurately.',
                    )}
                  </li>
                  <li>
                    <strong>{t('填在对应颜色行', 'Same Color Row')}</strong>
                    {t(
                      '：系统按备注所在行的「款号 + 颜色」匹配/补行，不跨色新建。',
                      ': Matches or adds missing sizes under the row’s Style + Color without crossing colors.',
                    )}
                  </li>
                  <li>
                    <strong>{t('口径与去重', 'Basis & Dedup')}</strong>
                    {t('：', ': ')}
                    {isV10Batch
                      ? t(
                          'V10 批次按四国合计依日均占比拆 20 倍数分摊，同款同色同指令自动去重；阶段④「03_SKU汇总」为只读展示，仅透传此阶段备注留痕。',
                          'V10 allocates 4-country totals by daily sales in 20s and deduplicates; Stage 4 03_SKU_Summary renders remarks read-only.',
                        )
                      : t(
                          '仅更新备注所在国家，阶段④「03_SKU汇总」仅作只读备注留痕展示。',
                          'Updates only the remark row’s country; Stage 4 renders notes read-only.',
                        )}
                  </li>
                </ul>
              </WorkflowFieldHint>
            </div>
            <span className="rw-diag-pill font-mono">
              {tf('待应用 {count}', 'Pending {count}', {
                count: unappliedRemarkCount,
              })}
            </span>
          </div>

          <div className="rw-diag-body">
            <div className="rw-diag-action-row">
              <Button
                type="button"
                size="sm"
                className="rw-primary-btn"
                disabled={isLocked || writingRows || unappliedRemarkCount === 0}
                onClick={() => handleApplyRemarks('apply_all')}
              >
                {applyingRemark ? (
                  <LoaderCircle size={13} className="animate-spin" />
                ) : (
                  <Sparkles size={13} />
                )}
                <span>
                  {t('一键应用全部备注补码', 'Apply All Remark Directives')}
                </span>
              </Button>
              {!isV10Batch && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rw-secondary-btn"
                  disabled={
                    isLocked ||
                    writingRows ||
                    validation.countsByCode.NOT_MULTIPLE_OF_20 === 0
                  }
                  onClick={handleRoundAllTo20}
                >
                  {roundingAll ? (
                    <LoaderCircle size={13} className="animate-spin" />
                  ) : (
                    <FileSpreadsheet size={13} />
                  )}
                  <span>{t('一键全部向上取整 20', 'Round All Up to 20s')}</span>
                </Button>
              )}
              {unappliedRemarkCount > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="rw-ghost-btn"
                  disabled={isLocked || writingRows}
                  onClick={() => handleApplyRemarks('ignore_all')}
                >
                  <span>{t('忽略备注', 'Ignore Remarks')}</span>
                </Button>
              )}
            </div>

            {remarkDiagnosticRows.length === 0 ? (
              <div className="rw-diag-empty">
                {t(
                  '当前未识别到含补码数量或配码要求指令的备注行',
                  'No remark rows containing quantity directives or molding hints detected.',
                )}
              </div>
            ) : (
              <div className="rw-diag-scroll">
                {remarkDiagnosticRows.slice(0, 40).map((row) => {
                  const parsed =
                    row.parsedRemark ?? parseDecisionRemark(row.remark);
                  return (
                    <button
                      key={rowKey(row)}
                      type="button"
                      className="rw-diag-item"
                      onClick={() => setKeyword(row.sku)}
                    >
                      <span className="font-mono rw-diag-sku">
                        {row.sku} ({row.countryCode})
                      </span>
                      <span className="rw-diag-desc">
                        {parsed.supplementInstructions.length > 0 && (
                          <span
                            className={`rw-remark-state ${
                              row.remarkInstructionsApplied
                                ? 'is-applied'
                                : 'is-pending'
                            }`}
                          >
                            {row.remarkInstructionsApplied
                              ? t('已应用', 'Applied')
                              : t('待应用', 'Pending')}
                            :{' '}
                            {parsed.supplementInstructions
                              .map(
                                (ins) =>
                                  `${td(formatWorkflowSizeLabel(ins.size))}${ins.mode === 'delta' ? (ins.qty > 0 ? `+${ins.qty}` : ins.qty) : `=${ins.qty}`}`,
                              )
                              .join(' / ')}
                          </span>
                        )}
                        {parsed.moldingHints.length > 0 && (
                          <span className="rw-muted-text">
                            {' '}
                            [{t('配码提示', 'Molding Hint')}:{' '}
                            {parsed.moldingHints
                              .map((h) => translateWorkflowDynamicText(h, locale))
                              .join(isEn ? '; ' : '；')}
                            ]
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </OperationalPanel>
      </section>

      {/* 可编辑虚拟明细表 */}
      <OperationalPanel className="rw-panel">
        <div className="rw-toolbar">
          <div className="rw-toolbar-left">
            <div className="rw-search-box">
              <Search size={13} className="rw-search-icon" aria-hidden="true" />
              <input
                type="text"
                className="rw-search-input"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder={t(
                  '筛选 SKU / 款号 / 颜色 / 备注...',
                  'Filter SKU / Style / Color / Remark...',
                )}
                aria-label={t('筛选阶段二明细表', 'Filter Stage 2 table')}
              />
              {keyword && (
                <button
                  type="button"
                  className="rw-search-clear"
                  onClick={() => setKeyword('')}
                  aria-label={t('清空筛选', 'Clear filter')}
                >
                  <X size={11} />
                </button>
              )}
            </div>

            <div
              className="rw-filter-pills"
              role="group"
              aria-label={t('问题快速过滤', 'Quick Issue Filter')}
            >
              {(
                [
                  ['all', tf('全部 ({count})', 'All ({count})', { count: rows.length })],
                  [
                    'blocking',
                    tf('阻断 ({count})', 'Blocking ({count})', {
                      count: validation.blockingCount,
                    }),
                  ],
                  [
                    'warning',
                    tf('警示 ({count})', 'Warnings ({count})', {
                      count: validation.warningCount,
                    }),
                  ],
                  [
                    'remark',
                    tf('含补码备注 ({count})', 'With Remarks ({count})', {
                      count: remarkDiagnosticRows.length,
                    }),
                  ],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`rw-filter-pill${
                    quickFilter === key ? ' is-active' : ''
                  }`}
                  onClick={() => setQuickFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="rw-toolbar-right">
            {dirtyCount > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rw-secondary-btn"
                disabled={writingRows}
                onClick={() => setFields({})}
              >
                <RotateCcw size={13} />
                <span>
                  {tf('撤销未保存 ({count})', 'Discard Edits ({count})', {
                    count: dirtyCount,
                  })}
                </span>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              className="rw-primary-btn"
              disabled={isLocked || writingRows || dirtyCount === 0}
              onClick={handleSaveDirtyRows}
            >
              {savingRows ? (
                <LoaderCircle size={13} className="animate-spin" />
              ) : (
                <Save size={13} />
              )}
              <span>
                {dirtyCount > 0
                  ? tf('保存页面修改 ({count})', 'Save Edits ({count})', {
                      count: dirtyCount,
                    })
                  : t('保存页面修改', 'Save Edits')}
              </span>
            </Button>
          </div>
        </div>

        <div
          ref={scrollRef}
          className="rw-virtual-scroll rw-virtual-scroll--tall"
          onScroll={clearImageHover}
        >
          <table className="rw-table rw-table--stage2">
            <colgroup>
              <col className="rw-col-thumb" />
              <col className="rw-col-identity" />
              <col className="rw-col-country" />
              <col className="rw-col-qty" />
              <col className="rw-col-action-select" />
              <col className="rw-col-custom-qty" />
              <col className="rw-col-qty" />
              <col className="rw-col-qty" />
              <col className="rw-col-remark-input" />
              <col className="rw-col-validation" />
            </colgroup>
            <thead>
              <tr>
                <th className="text-center">{t('图片', 'Image')}</th>
                <th>{t('SKU / 款号 / 颜色·尺码', 'SKU / Style / Color · Size')}</th>
                <th className="text-center">{t('国家', 'Site')}</th>
                <th className="text-right">{t('建议量', 'Suggested')}</th>
                <th>
                  <span className="rw-th-with-hint">
                    <span>{t('确认 (AK)', 'Confirm (AK)')}</span>
                    <WorkflowFieldHint
                      title={t('确认 (AK) 填写规范', 'Confirm (AK) Rules')}
                      side="top"
                      align="start"
                    >
                      <ul className="rw-hint-list">
                        <li>
                          <code>✔下单</code>
                          {isEn ? ` (${td('✔下单')})` : ''}
                          {t('：按建议下单量下单', ': Order full suggested qty')}
                        </li>
                        <li>
                          <code>×不下单</code>
                          {isEn ? ` (${td('×不下单')})` : ''}
                          {t('：下单量为 0', ': Order qty = 0')}
                        </li>
                        <li>
                          <code>⚪按50%下单</code>
                          {isEn ? ` (${td('⚪按50%下单')})` : ''}：
                          {isV10Batch
                            ? t(
                                '建议量 ÷ 2 四舍五入（下游同 SKU 四国合并后取整 20）',
                                'Suggested / 2 rounded (Stage 3 merges 4 sites by SKU and rounds up by 20)',
                              )
                            : t(
                                '建议量 ÷ 2 后按 20 向上取整',
                                'Suggested / 2 rounded up to multiple of 20',
                              )}
                        </li>
                        <li>
                          <code>⭐自填</code>
                          {isEn ? ` (${td('⭐自填')})` : ''}
                          {t(
                            '：采用「自填数量 (AL)」的值',
                            ': Uses Custom Qty (AL) value',
                          )}
                        </li>
                      </ul>
                      <p>
                        {t(
                          '留空将触发阻断检查，无法进入阶段③注塑配码。',
                          'Blank values trigger a blocking error before Stage 3 Molding.',
                        )}
                      </p>
                    </WorkflowFieldHint>
                  </span>
                </th>
                <th className="text-right">
                  <span className="rw-th-with-hint rw-th-with-hint--right">
                    <span>{t('自填数量 (AL)', 'Custom Qty (AL)')}</span>
                    <WorkflowFieldHint
                      title={t('自填数量 (AL) 填写规范', 'Custom Qty (AL) Rules')}
                      side="top"
                      align="center"
                    >
                      <ul className="rw-hint-list">
                        <li>
                          {t(
                            '仅当「确认 (AK)」选 ',
                            'Only effective when Confirm (AK) is ',
                          )}
                          <code>⭐自填</code>
                          {isEn ? ` (${td('⭐自填')})` : ''}
                          {t(
                            ' 时生效（选其他项填了也不会采用）。',
                            ' (ignored for other selections).',
                          )}
                        </li>
                        {isV10Batch ? (
                          <li>
                            {t(
                              'V10 模式下单国可填 ≥ 0 精确整数（填 ',
                              'V10 allows exact integers >= 0 per site (',
                            )}
                            <code>0</code>
                            {t(
                              ' 等同于不下），下游按同 SKU 四国合并后统一取整 20。',
                              ' = no order); Stage 3 merges across 4 sites and rounds up by 20.',
                            )}
                          </li>
                        ) : (
                          <>
                            <li>
                              {t('必须为 ≥ 0 的 ', 'Must be >= 0 and a ')}
                              <strong>{t('20 的倍数', 'multiple of 20')}</strong>
                              {t('（如 ', ' (e.g. ')}
                              <code>80</code>
                              {t('、', ', ')}
                              <code>120</code>
                              {t('；填 ', '; ')}
                              <code>0</code>
                              {t(' 等同于不下）。', ' = skip).')}
                            </li>
                            <li>
                              {t(
                                '非 20 倍数会触发黄字警示，可点上方「一键全部向上取整 20」修正。',
                                'Non-multiples trigger a warning; click "Round All Up to 20s" above to fix.',
                              )}
                            </li>
                          </>
                        )}
                      </ul>
                    </WorkflowFieldHint>
                  </span>
                </th>
                <th className="text-right">{t('最终下单量', 'Final Qty')}</th>
                <th className="text-right">{t('配码后 (AO)', 'Molded (AO)')}</th>
                <th>
                  <span className="rw-th-with-hint">
                    <span>{t('备注 (AM)', 'Remark (AM)')}</span>
                    <WorkflowFieldHint
                      title={t(
                        '备注 (AM) 支持 3 类智能识别格式',
                        'Remark (AM) Supported Syntax',
                      )}
                      side="top"
                      align="end"
                    >
                      <ul className="rw-hint-list">
                        <li>
                          <strong>{t('补码 / 设量', 'Add / Set Qty')}</strong>
                          {t('：', ': ')}
                          <code>37码补下80双</code>
                          {t('、', ', ')}
                          <code>37-40码各120双</code>
                          {t('、', ', ')}
                          <code>36-500/37-700</code>
                          {t(' 或多行清单（每行 ', ' or multi-line list (')}
                          <code>36-500</code>
                          {t('，缺行会自动新建）。', '; missing sizes auto-added).')}
                        </li>
                        <li>
                          <strong>{t('增减量', 'Delta')}</strong>
                          {t('：', ': ')}
                          <code>39码+100</code>
                          {t('、', ', ')}
                          <code>38和39各加100双</code>
                          {t('、', ', ')}
                          <code>41码减200</code>
                          {t('。', '.')}
                        </li>
                        <li>
                          <strong>{t('配码 / 状态', 'Molding / Status')}</strong>
                          {t('：', ': ')}
                          <code>拉其他码配码凑10模</code>
                          {t('、', ', ')}
                          <code>月底再下</code>
                          {t(
                            '（仅留文字或传给配码，不改数量）。',
                            ' (kept as text/hint only; no qty change).',
                          )}
                        </li>
                        <li>
                          <strong>{t('分隔与范围', 'Scope & Delimiters')}</strong>
                          {t(
                            '：多组尺码-数量需用换行 / ',
                            ': Separate pairs via newline / ',
                          )}
                          <code>/</code>
                          {t(
                            ' / 空格 / 逗号隔开；备注需写在目标颜色所在行上。',
                            ' / space / comma on the target style+color row. ',
                          )}
                          {isV10Batch
                            ? t(
                                'V10 按四国合计及日均占比拆 20 倍数并自动去重。',
                                'V10 splits 4-country totals in 20s by daily sales and deduplicates.',
                              )
                            : ''}
                        </li>
                      </ul>
                      <p>
                        {t('系统会自动跳过 ', 'Auto-skips ')}
                        <code>L行号：</code>
                        {t(
                          ' 溯源前缀，避免二次汇总重复。',
                          ' trace prefixes to prevent duplicate rollup.',
                        )}
                      </p>
                    </WorkflowFieldHint>
                  </span>
                </th>
                <th>{t('校验状态', 'Validation')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="rw-table-empty">
                    {t(
                      '没有符合当前过滤条件的明细行',
                      'No rows match the current filter criteria',
                    )}
                  </td>
                </tr>
              ) : (
                <>
                  {paddingTop > 0 && (
                    <tr aria-hidden="true" className="rw-virtual-spacer">
                      <td
                        colSpan={10}
                        style={{ height: `${paddingTop}px` }}
                      />
                    </tr>
                  )}
                  {virtualItems.map((virtualRow) => {
                    const row = filteredRows[virtualRow.index];
                    if (!row) return null;
                    const key = rowKey(row);
                    const draft = drafts[key];
                    const actionValue = draft
                      ? draft.decisionAction
                      : (row.decisionAction ?? '');
                    const customQtyStr = draft
                      ? draft.customQty
                      : row.customQty !== null && row.customQty !== undefined
                        ? String(row.customQty)
                        : '';
                    const remarkVal = draft ? draft.remark : (row.remark ?? '');
                    const parsedCustomNum =
                      customQtyStr.trim() === ''
                        ? null
                        : Number(customQtyStr.trim());
                    const finalQty = draft
                      ? computeDecisionFinalQty(
                          actionValue,
                          row.suggestedQty,
                          Number.isFinite(parsedCustomNum ?? NaN)
                            ? parsedCustomNum
                            : null,
                          quantitySourceMode,
                        )
                      : row.finalQty;
                    const notMultiple20 =
                      !isV10Batch && finalQty > 0 && finalQty % 20 !== 0;

                    const idKey = row.id;
                    const pairKey = `${row.sku.toUpperCase()}__${row.countryCode}`;
                    const hasBlocking =
                      (idKey && issueSkuCountrySet.blockingSet.has(idKey)) ||
                      issueSkuCountrySet.blockingSet.has(pairKey);
                    const hasWarning =
                      (idKey && issueSkuCountrySet.warningSet.has(idKey)) ||
                      issueSkuCountrySet.warningSet.has(pairKey) ||
                      issueSkuCountrySet.warningSkuOnly.has(
                        row.sku.toUpperCase(),
                      );

                    const displaySpu = formatDisplayStyleCode(row.spu);
                    const sizeLabel = td(formatWorkflowSizeLabel(row.size));
                    const displayColor = td(row.color);
                    const imgUrl =
                      row.imageUrl ||
                      row.skuImage ||
                      imageResolver.resolveImageUrl(
                        row.sku,
                        row.spu,
                        row.color,
                      );
                    const previewTitle = [
                      row.sku || displaySpu,
                      displayColor,
                      sizeLabel,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <tr
                        key={key}
                        className={`rw-virtual-row${
                          draft ? ' is-dirty' : ''
                        }${hasBlocking ? ' is-row-blocking' : ''}`}
                        onContextMenu={(event) =>
                          handleRowContextMenu(
                            event,
                            row,
                            displaySpu,
                            sizeLabel,
                            imgUrl,
                            previewTitle,
                          )
                        }
                      >
                        <td className="text-center">
                          <WorkflowSkuThumb
                            src={imgUrl}
                            title={previewTitle || t('商品图片', 'Product Image')}
                            onHoverEnter={handleImageMouseEnter}
                            onHoverMove={handleImageMouseMove}
                            onHoverLeave={handleImageMouseLeave}
                            onPreview={openImagePreview}
                          />
                        </td>
                        <td>
                          <div className="rw-identity-cell">
                            <div className="rw-identity-top">
                              <CopyableCode
                                code={row.sku}
                                label="SKU"
                                inline
                                iconSize={10}
                              />
                              {row.isRemarkAddedRow && (
                                <span className="rw-tag-added">
                                  {t('备注补行', 'Added by Remark')}
                                </span>
                              )}
                            </div>
                            <div className="rw-identity-sub font-mono">
                              <span>{displaySpu}</span>
                              <span>·</span>
                              <span>
                                {displayColor} · {sizeLabel}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="text-center">
                          <WorkflowCountryBadge countryCode={row.countryCode} />
                        </td>
                        <td className="text-right font-mono">
                          {formatWorkflowInt(row.suggestedQty, locale)}
                        </td>
                        <td>
                          <WorkflowFrostedSelect
                            value={actionValue}
                            options={decisionSelectOptions}
                            disabled={editLocked}
                            placeholder={t('待确认', 'Pending')}
                            ariaLabel={tf(
                              '{sku} {country} 确认决策',
                              '{sku} {country} Decision',
                              { sku: row.sku, country: row.countryCode },
                            )}
                            onChange={(nextAction) => {
                              updateRowDraft(row, {
                                decisionAction: nextAction as DecisionAction,
                              });
                            }}
                          />
                        </td>
                        <td className="text-right">
                          <input
                            type="number"
                            min={0}
                            step={isV10Batch ? 1 : 20}
                            className="rw-inline-number font-mono"
                            value={customQtyStr}
                            disabled={editLocked}
                            placeholder={
                              actionValue === '⭐自填'
                                ? t('必填 >0', 'Req >0')
                                : '—'
                            }
                            aria-label={tf(
                              '{sku} {country} 自填数量',
                              '{sku} {country} Custom Qty',
                              { sku: row.sku, country: row.countryCode },
                            )}
                            onChange={(event) =>
                              updateRowDraft(row, {
                                customQty: event.target.value,
                              })
                            }
                          />
                        </td>
                        <td className="text-right font-mono">
                          <span
                            className={
                              notMultiple20
                                ? 'rw-qty-warn'
                                : 'rw-qty-highlight'
                            }
                            title={
                              notMultiple20
                                ? tf(
                                    '非 20 倍数（建议取整为 {qty}）',
                                    'Not a multiple of 20 (suggest {qty})',
                                    { qty: ceilTo20(finalQty) },
                                  )
                                : undefined
                            }
                          >
                            {formatWorkflowInt(finalQty, locale)}
                          </span>
                        </td>
                        <td className="text-right font-mono">
                          {row.moldedTotalQty && row.moldedTotalQty > 0 ? (
                            <span
                              className="rw-qty-highlight"
                              title={tf(
                                '配码后下单量 (AO)：{qty} 双',
                                'Molded Order Qty (AO): {qty} prs',
                                { qty: formatWorkflowInt(row.moldedTotalQty, locale) },
                              )}
                            >
                              {formatWorkflowInt(row.moldedTotalQty, locale)}
                            </span>
                          ) : (
                            <span className="rw-muted-text">—</span>
                          )}
                        </td>
                        <td>
                          <input
                            type="text"
                            className="rw-inline-text"
                            value={remarkVal}
                            disabled={editLocked}
                            placeholder={t(
                              '填写备注或补码指令...',
                              'Enter remark or size directive...',
                            )}
                            aria-label={tf(
                              '{sku} {country} 备注',
                              '{sku} {country} Remark',
                              { sku: row.sku, country: row.countryCode },
                            )}
                            onChange={(event) =>
                              updateRowDraft(row, {
                                remark: event.target.value,
                              })
                            }
                          />
                        </td>
                        <td>
                          {hasBlocking ? (
                            <span className="rw-status-chip is-blocking">
                              <AlertOctagon size={12} /> {t('阻断', 'Block')}
                            </span>
                          ) : hasWarning ? (
                            <span className="rw-status-chip is-warning">
                              <AlertTriangle size={12} /> {t('警示', 'Warn')}
                            </span>
                          ) : (
                            <span className="rw-status-chip is-ok">
                              <CheckCircle2 size={12} /> {t('正常', 'OK')}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {paddingBottom > 0 && (
                    <tr aria-hidden="true" className="rw-virtual-spacer">
                      <td
                        colSpan={10}
                        style={{ height: `${paddingBottom}px` }}
                      />
                    </tr>
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>
      </OperationalPanel>

      <ImageHoverPreviewCard image={hoveredImage} />
      <ImagePreviewModal image={activeImage} onClose={closeImagePreview} />
      {isActive && contextMenuTarget && (
        <MaintenanceContextMenu
          target={contextMenuTarget}
          onClose={() => setContextMenuTarget(null)}
          currentPage="replenishmentWorkflow"
        />
      )}
    </div>
  );
});

export default Stage2UploadCheckPanel;
