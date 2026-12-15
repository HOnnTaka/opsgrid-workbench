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
import {
  advanceToMolding,
  applyRemarkInstructions,
  extractWorkflowErrorMessage,
  formatDateTimeShort,
  formatWorkflowInt,
  patchBatchRows,
  publishDecisionBitable,
  pullDecisionBitable,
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

const DECISION_SELECT_OPTIONS: readonly WorkflowFrostedSelectOption[] = [
  { value: '', label: '待确认' },
  ...DECISION_ACTION_OPTIONS.map((opt) => ({ value: opt, label: opt })),
];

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
  const scrollRef = useRef<HTMLDivElement>(null);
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
  const localWriteLock = useStageWriteLock('补货下单阶段②正在保存，请等待保存完成后再刷新。');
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
        toast.info('当前批次已封存归档，不可覆盖上传');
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
          `解析完成：匹配 ${result.matchedRows} 行，更新 ${result.updatedRowCount} 行` +
            (result.addedRemarkRowCount > 0
              ? `，备注补码新增 ${result.addedRemarkRowCount} 行`
              : ''),
        );
        await onDataUpdated();
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(error, '上传并解析决策表失败'),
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
      ? '补货下单阶段②有未保存的编辑，请先点击「保存页面修改」或「撤销未保存」，再刷新页面。'
      : undefined,
    writingRows ? '补货下单阶段②正在保存，请等待保存完成后再刷新。' : undefined,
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
                  label: '快速设为「✔下单」',
                  icon: Check,
                  iconColor: 'text-emerald-500',
                  onSelect: () =>
                    updateRowDraft(row, { decisionAction: '✔下单' }),
                },
                {
                  key: 'set-half',
                  label: '快速设为「⚪按50%下单」',
                  icon: Percent,
                  iconColor: 'text-amber-500',
                  onSelect: () =>
                    updateRowDraft(row, { decisionAction: '⚪按50%下单' }),
                },
                {
                  key: 'set-skip',
                  label: '快速设为「×不下单」',
                  icon: Ban,
                  iconColor: 'text-rose-500',
                  onSelect: () =>
                    updateRowDraft(row, { decisionAction: '×不下单' }),
                },
              ]
            : []),
          {
            key: 'filter-spu',
            label: `筛选同款明细 (${displaySpu})`,
            icon: Search,
            iconColor: 'text-primary',
            onSelect: () => setKeyword(displaySpu),
          },
          {
            key: 'open-rules',
            label: `在配码规则库中查看 (${row.sku})`,
            icon: Settings2,
            iconColor: 'text-indigo-500',
            onSelect: () => onOpenRulesDrawer(row.sku),
          },
          ...(imgUrl
            ? [
                {
                  key: 'preview-image',
                  label: '预览商品大图',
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
      toast.success(`已保存 ${dirtyUpdates.length} 行页面编辑`);
      await onDataUpdated();
      return true;
    } catch (error) {
      toast.error(extractWorkflowErrorMessage(error, '保存页面编辑失败'));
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
            ? '已一键应用全部备注补码指令（V10 按四国合计与日均占比拆 20 倍数分摊）'
            : '已一键应用全部备注补码指令（含缺尺码自动补行）'
          : '已标记忽略未应用备注指令',
      );
      await onDataUpdated();
    } catch (error) {
      toast.error(extractWorkflowErrorMessage(error, '处理备注指令失败'));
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
      toast.success('已将全部非 20 倍数下单量按 20 向上取整');
      await onDataUpdated();
    } catch (error) {
      toast.error(extractWorkflowErrorMessage(error, '一键向上取整失败'));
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
      toast.info('当前批次已留底锁只读，不可再覆盖拉取');
      return;
    }
    if (writingRows) return;
    if (!activeWriteLock.acquire()) return;
    setPullingBitable(true);
    try {
      const result = await pullDecisionBitable(batch.id);
      acceptImport(result);
      toast.success(
        `已从在线多维表同步：匹配 ${result.matchedRows} 行，变更 ${result.diffs.length} 项` +
          (result.addedRemarkRowCount > 0
            ? `，表末手增 ${result.addedRemarkRowCount} 行`
            : ''),
      );
      await onDataUpdated();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(error, '从在线多维表拉取决策失败'),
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
      toast.success(`已发布至在线多维表「${res.table.tableName}」`);
      await onDataUpdated();
    } catch (error) {
      toast.error(extractWorkflowErrorMessage(error, '发布至在线多维表失败'));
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
        `尚有 ${validation.blockingCount} 条阻断检查未解决，请先处理后再进入注塑配码`,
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
        toast.info('保存期间有新的编辑，请核对后再进入注塑配码。');
        return;
      }
      await advanceToMolding(batch.id);
      toast.success('决策检查通过，已进入阶段③ 注塑配码');
      await onAdvancedToMolding();
      clearSubmittedDrafts();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(error, '校验未通过，无法进入注塑配码'),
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
                <strong>多维表决策直连同步（推荐）</strong>
                <WorkflowFieldHint
                  title="在线填写 AK / AL / AM 列说明"
                  side="bottom"
                  align="start"
                >
                  <ul className="rw-hint-list">
                    <li>
                      <strong>确认 (AK 列)</strong>：在在线多维表直接下拉选 <code>✔下单</code>、<code>×不下单</code>、<code>⚪按50%下单</code>、<code>⭐自填</code>。
                    </li>
                    <li>
                      <strong>自填数量 (AL 列)</strong>：仅当确认列为 <code>⭐自填</code> 时填写，
                      {isV10Batch ? (
                        <>需 ≥0 的整数（V10 将在下游按同 SKU 四国合并后统一取整 20）。</>
                      ) : (
                        <>
                          需 ≥0 的 <strong>20 的倍数</strong>。
                        </>
                      )}
                    </li>
                    <li>
                      <strong>备注 (AM 列)</strong>：支持自然语言（<code>37码补下80双</code>、<code>37-40码各120双</code>）、括号斜杠（<code>36-500/37-700</code>）、多行尺码表（每行 <code>36-500</code>）、增减量（<code>39码+100</code>、<code>36码减40双</code>）与配码提示。
                    </li>
                    <li>
                      <strong>备注写法注意</strong>：多组「尺码-数量」必须用<strong>换行、<code>/</code>、空格或逗号</strong>隔开（勿无分隔粘连）；且必须写在<strong>目标颜色所在行</strong>（按当前行款号 + 颜色匹配，不跨色新建）。
                      {isV10Batch
                        ? 'V10 下补码数为四国合计，按日均占比拆 20 倍数且同款同色自动去重；阶段④只读「03_SKU汇总」会自动透传此处备注留痕。'
                        : '阶段④只读「03_SKU汇总」会自动透传此处备注留痕。'}
                    </li>
                  </ul>
                </WorkflowFieldHint>
              </div>
              {batch.bitableMeta?.lastPulledAt && (
                <span className="rw-bitable-last-pull font-mono">
                  最近拉取：{formatDateTimeShort(batch.bitableMeta.lastPulledAt)}
                </span>
              )}
            </div>

            {decisionTable && !isBitablePruned ? (
              <>
                <WorkflowBitableLinkChip
                  table={decisionTable}
                  subtitle="无需导出与上传 Excel；计划专员在线确认后，点击右侧按钮直接拉取计算 Diff 与 6 类校验"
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
                    <span>从多维表拉取最新决策</span>
                  </Button>
                </div>
              </>
            ) : (
              <div className="rw-bitable-empty-box">
                <span>
                  {isBitablePruned
                    ? '本批次已超一季度并释放多维表空间，历史数据锁定仅可查看。'
                    : '尚未发布本批次的「01_决策表」到在线多维表，请先发布后再在线协作拉取。'}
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
                    <span>立即发布 01_决策表 至在线多维表</span>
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
                <span>兜底方式：上传本地回填 Excel (.xlsx / .xls)</span>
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
                        ? '正在解析 41 列回填决策表…'
                        : '拖拽或点击上传本地回填决策表 (.xlsx)'}
                    </strong>
                    <span>
                      兜底通道：支持导入线下修改的 41 列 Excel 并计算变更 Diff 与 6 类异常
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="rw-stage2-cta-box">
            <div className="rw-stage2-summary-mini font-mono">
              <span>
                确认下单 <strong>{decisionBreakdown.order}</strong> · 按50%{' '}
                <strong>{decisionBreakdown.half}</strong> · 自填{' '}
                <strong>{decisionBreakdown.custom}</strong> · 不下单{' '}
                <strong>{decisionBreakdown.skip}</strong> · 待填{' '}
                <strong>{decisionBreakdown.empty}</strong>
              </span>
              <span>
                当前预计下单总量：
                <strong>
                  {formatWorkflowInt(decisionBreakdown.totalFinalQty)} 双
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
                  ? `存在 ${validation.blockingCount} 条阻断错误，需先修正或应用备注`
                  : '检查通过，进入阶段③注塑配码'
              }
            >
              {advancing ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <CheckCircle2 size={14} />
              )}
              <span>检查通过，进入下一流程（注塑配码）</span>
              <ArrowRight size={14} />
            </Button>
          </div>
        </div>
      </OperationalPanel>

      {/* 3 块诊断面板：Diff 汇总 / 阻断与警示 / 备注指令 */}
      <section className="rw-diagnostics-grid" aria-label="上传解析与校验诊断">
        {/* 1. 变更 Diff 汇总 */}
        <OperationalPanel className="rw-panel rw-diag-card">
          <div className="rw-diag-header">
            <div className="rw-diag-title">
              <GitCompare size={15} aria-hidden="true" />
              <span>① 变更 Diff 汇总</span>
            </div>
            {uploadResult ? (
              <span className="rw-diag-pill font-mono">
                更新 {uploadResult.updatedRowCount} / 新增{' '}
                {uploadResult.addedRemarkRowCount}
              </span>
            ) : (
              <span className="rw-diag-pill font-mono">实时汇总</span>
            )}
          </div>

          {uploadResult ? (
            <div className="rw-diag-body">
              <div className="rw-diff-stats font-mono">
                <span>解析 {uploadResult.totalParsedRows} 行</span>
                <span>匹配 {uploadResult.matchedRows} 行</span>
                <span>变更 {uploadResult.diffs.length} 项</span>
                {uploadResult.unmatchedRows.length > 0 && (
                  <span className="is-warn">
                    未匹配 {uploadResult.unmatchedRows.length} 行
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
                        {diff.prevAction || '空'} →{' '}
                        <strong>{diff.nextAction || '空'}</strong> ·{' '}
                        {formatWorkflowInt(diff.prevFinalQty)} →{' '}
                        <strong>{formatWorkflowInt(diff.nextFinalQty)}</strong>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="rw-diag-empty">
                  上传文件与当前工作台内容一致，无新增字段变化
                </div>
              )}
            </div>
          ) : (
            <div className="rw-diag-body">
              <div className="rw-diag-empty">
                上传回填 `.xlsx` 后将在此展示逐行字段 Diff 与未匹配行明细；当前已载入{' '}
                <strong className="font-mono">{rows.length}</strong> 行决策记录。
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
              <span>② 阻断 &amp; 警示检查</span>
            </div>
            <div className="rw-diag-badges font-mono">
              <span
                className={`rw-severity-pill ${
                  validation.blockingCount > 0 ? 'is-blocking' : 'is-clear'
                }`}
              >
                阻断 {validation.blockingCount}
              </span>
              <span
                className={`rw-severity-pill ${
                  validation.warningCount > 0 ? 'is-warning' : 'is-clear'
                }`}
              >
                警示 {validation.warningCount}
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
                漏填确认 {validation.countsByCode.MISSING_DECISION}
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
                ⭐自填无效 {validation.countsByCode.INVALID_CUSTOM_QTY}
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
                未应用备注 {validation.countsByCode.UNAPPLIED_REMARK_INSTRUCTION}
              </button>
              {isV10Batch ? (
                <button
                  type="button"
                  className="rw-check-chip"
                  title="V10 口径：单国保留精确整数，阶段③配码前与阶段⑤汇总时按 SKU 四国合并后向上取整 20（防虚增）"
                  onClick={() => setQuickFilter('all')}
                >
                  V10合并取整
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
                  非20倍数 {validation.countsByCode.NOT_MULTIPLE_OF_20}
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
                非⭐填数量 {validation.countsByCode.UNEXPECTED_CUSTOM_QTY}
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
                跨国混合 {validation.countsByCode.MIXED_COUNTRY_DECISION}
              </button>
            </div>

            {validation.blockingIssues.length === 0 &&
            validation.warningIssues.length === 0 ? (
              <div className="rw-diag-empty rw-text-success">
                全部 6 类规则检查通过，无阻断错误或警示项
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
                    <span className="rw-diag-tag is-blocking">阻断</span>
                    <span className="rw-diag-desc">{issue.message}</span>
                  </button>
                ))}
                {validation.warningIssues.slice(0, 30).map((issue, idx) => (
                  <button
                    key={`warn_${issue.code}_${issue.sku}_${idx}`}
                    type="button"
                    className="rw-diag-item is-warning"
                    onClick={() => setKeyword(issue.sku)}
                  >
                    <span className="rw-diag-tag is-warning">警示</span>
                    <span className="rw-diag-desc">{issue.message}</span>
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
              <span>③ 备注补码指令 &amp; 批处理</span>
              <WorkflowFieldHint
                title="备注补码可识别写法与注意事项"
                side="bottom"
                align="start"
              >
                <ul className="rw-hint-list">
                  <li>
                    <strong>可识别写法</strong>：<code>37码补下80双</code>、<code>37-40码各120双</code>、<code>36-500/37-700</code>、多行清单（每行 <code>36-500</code>）及增减量（<code>39码+100</code>、<code>36码减40双</code>）。
                  </li>
                  <li>
                    <strong>分隔符要求</strong>：多组「尺码-数量」请用<strong>换行、<code>/</code>、空格或逗号</strong>隔开，避免无分隔粘连导致无法解析。
                  </li>
                  <li>
                    <strong>填在对应颜色行</strong>：系统按备注所在行的「款号 + 颜色」匹配/补行，不跨色新建。
                  </li>
                  <li>
                    <strong>口径与去重</strong>：
                    {isV10Batch
                      ? 'V10 批次按四国合计依日均占比拆 20 倍数分摊，同款同色同指令自动去重；阶段④「03_SKU汇总」为只读展示，仅透传此阶段备注留痕。'
                      : '仅更新备注所在国家，阶段④「03_SKU汇总」仅作只读备注留痕展示。'}
                  </li>
                </ul>
              </WorkflowFieldHint>
            </div>
            <span className="rw-diag-pill font-mono">
              待应用 {unappliedRemarkCount}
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
                <span>一键应用全部备注补码</span>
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
                  <span>一键全部向上取整 20</span>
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
                  <span>忽略备注</span>
                </Button>
              )}
            </div>

            {remarkDiagnosticRows.length === 0 ? (
              <div className="rw-diag-empty">
                当前未识别到含补码数量或配码要求指令的备注行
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
                            {row.remarkInstructionsApplied ? '已应用' : '待应用'}
                            :{' '}
                            {parsed.supplementInstructions
                              .map(
                                (ins) =>
                                  `${formatWorkflowSizeLabel(ins.size)}${ins.mode === 'delta' ? (ins.qty > 0 ? `+${ins.qty}` : ins.qty) : `=${ins.qty}`}`,
                              )
                              .join(' / ')}
                          </span>
                        )}
                        {parsed.moldingHints.length > 0 && (
                          <span className="rw-muted-text">
                            {' '}
                            [配码提示: {parsed.moldingHints.join('；')}]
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
                placeholder="筛选 SKU / 款号 / 颜色 / 备注..."
                aria-label="筛选阶段二明细表"
              />
              {keyword && (
                <button
                  type="button"
                  className="rw-search-clear"
                  onClick={() => setKeyword('')}
                  aria-label="清空筛选"
                >
                  <X size={11} />
                </button>
              )}
            </div>

            <div className="rw-filter-pills" role="group" aria-label="问题快速过滤">
              {(
                [
                  ['all', `全部 (${rows.length})`],
                  ['blocking', `阻断 (${validation.blockingCount})`],
                  ['warning', `警示 (${validation.warningCount})`],
                  ['remark', `含补码备注 (${remarkDiagnosticRows.length})`],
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
                <span>撤销未保存 ({dirtyCount})</span>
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
                保存页面修改{dirtyCount > 0 ? ` (${dirtyCount})` : ''}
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
                <th className="text-center">图片</th>
                <th>SKU / 款号 / 颜色·尺码</th>
                <th className="text-center">国家</th>
                <th className="text-right">建议量</th>
                <th>
                  <span className="rw-th-with-hint">
                    <span>确认 (AK)</span>
                    <WorkflowFieldHint
                      title="确认 (AK) 填写规范"
                      side="top"
                      align="start"
                    >
                      <ul className="rw-hint-list">
                        <li><code>✔下单</code>：按建议下单量下单</li>
                        <li><code>×不下单</code>：下单量为 0</li>
                        <li>
                          <code>⚪按50%下单</code>：
                          {isV10Batch
                            ? '建议量 ÷ 2 四舍五入（下游同 SKU 四国合并后取整 20）'
                            : '建议量 ÷ 2 后按 20 向上取整'}
                        </li>
                        <li><code>⭐自填</code>：采用「自填数量 (AL)」的值</li>
                      </ul>
                      <p>留空将触发阻断检查，无法进入阶段③注塑配码。</p>
                    </WorkflowFieldHint>
                  </span>
                </th>
                <th className="text-right">
                  <span className="rw-th-with-hint rw-th-with-hint--right">
                    <span>自填数量 (AL)</span>
                    <WorkflowFieldHint
                      title="自填数量 (AL) 填写规范"
                      side="top"
                      align="center"
                    >
                      <ul className="rw-hint-list">
                        <li>仅当「确认 (AK)」选 <code>⭐自填</code> 时生效（选其他项填了也不会采用）。</li>
                        {isV10Batch ? (
                          <li>V10 模式下单国可填 ≥ 0 精确整数（填 <code>0</code> 等同于不下），下游按同 SKU 四国合并后统一取整 20。</li>
                        ) : (
                          <>
                            <li>必须为 ≥ 0 的 <strong>20 的倍数</strong>（如 <code>80</code>、<code>120</code>；填 <code>0</code> 等同于不下）。</li>
                            <li>非 20 倍数会触发黄字警示，可点上方「一键全部向上取整 20」修正。</li>
                          </>
                        )}
                      </ul>
                    </WorkflowFieldHint>
                  </span>
                </th>
                <th className="text-right">最终下单量</th>
                <th className="text-right">配码后 (AO)</th>
                <th>
                  <span className="rw-th-with-hint">
                    <span>备注 (AM)</span>
                    <WorkflowFieldHint
                      title="备注 (AM) 支持 3 类智能识别格式"
                      side="top"
                      align="end"
                    >
                      <ul className="rw-hint-list">
                        <li>
                          <strong>补码 / 设量</strong>：<code>37码补下80双</code>、<code>37-40码各120双</code>、<code>36-500/37-700</code> 或多行清单（每行 <code>36-500</code>，缺行会自动新建）。
                        </li>
                        <li>
                          <strong>增减量</strong>：<code>39码+100</code>、<code>38和39各加100双</code>、<code>41码减200</code>。
                        </li>
                        <li>
                          <strong>配码 / 状态</strong>：<code>拉其他码配码凑10模</code>、<code>月底再下</code>（仅留文字或传给配码，不改数量）。
                        </li>
                        <li>
                          <strong>分隔与范围</strong>：多组尺码-数量需用换行 / <code>/</code> / 空格 / 逗号隔开；备注需写在目标颜色所在行上。
                          {isV10Batch
                            ? 'V10 按四国合计及日均占比拆 20 倍数并自动去重。'
                            : ''}
                        </li>
                      </ul>
                      <p>系统会自动跳过 <code>L行号：</code> 溯源前缀，避免二次汇总重复。</p>
                    </WorkflowFieldHint>
                  </span>
                </th>
                <th>校验状态</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="rw-table-empty">
                    没有符合当前过滤条件的明细行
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
                    const sizeLabel = formatWorkflowSizeLabel(row.size);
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
                      row.color,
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
                            title={previewTitle || '商品图片'}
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
                                <span className="rw-tag-added">备注补行</span>
                              )}
                            </div>
                            <div className="rw-identity-sub font-mono">
                              <span>{displaySpu}</span>
                              <span>·</span>
                              <span>
                                {row.color} · {sizeLabel}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="text-center">
                          <WorkflowCountryBadge countryCode={row.countryCode} />
                        </td>
                        <td className="text-right font-mono">
                          {formatWorkflowInt(row.suggestedQty)}
                        </td>
                        <td>
                          <WorkflowFrostedSelect
                            value={actionValue}
                            options={DECISION_SELECT_OPTIONS}
                            disabled={editLocked}
                            placeholder="待确认"
                            ariaLabel={`${row.sku} ${row.countryCode} 确认决策`}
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
                              actionValue === '⭐自填' ? '必填 >0' : '—'
                            }
                            aria-label={`${row.sku} ${row.countryCode} 自填数量`}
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
                                ? `非 20 倍数（建议取整为 ${ceilTo20(finalQty)}）`
                                : undefined
                            }
                          >
                            {formatWorkflowInt(finalQty)}
                          </span>
                        </td>
                        <td className="text-right font-mono">
                          {row.moldedTotalQty && row.moldedTotalQty > 0 ? (
                            <span
                              className="rw-qty-highlight"
                              title={`配码后下单量 (AO)：${formatWorkflowInt(row.moldedTotalQty)} 双`}
                            >
                              {formatWorkflowInt(row.moldedTotalQty)}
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
                            placeholder="填写备注或补码指令..."
                            aria-label={`${row.sku} ${row.countryCode} 备注`}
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
                              <AlertOctagon size={12} /> 阻断
                            </span>
                          ) : hasWarning ? (
                            <span className="rw-status-chip is-warning">
                              <AlertTriangle size={12} /> 警示
                            </span>
                          ) : (
                            <span className="rw-status-chip is-ok">
                              <CheckCircle2 size={12} /> 正常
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
