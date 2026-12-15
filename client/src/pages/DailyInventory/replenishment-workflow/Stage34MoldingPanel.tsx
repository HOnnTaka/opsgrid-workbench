import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { useDropzone } from 'react-dropzone';
import * as Tabs from '@radix-ui/react-tabs';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  CloudDownload,
  ChevronDown,
  ChevronRight,
  Download,
  Eye,
  LoaderCircle,
  Play,
  Plus,
  Save,
  Search,
  Settings2,
  Square,
  Table2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  useMoldingDrafts,
  useStageWriteLock,
  type StageWriteLock,
} from './use-workflow-reload-guard';
import {
  ceilTo20,
  formatDisplayStyleCode,
  formatWorkflowSizeLabel,
  type MoldingAdjustmentUploadSummary,
  type ReplenishmentDecisionRowDto,
  type WorkflowExcelImageMode,
} from '@shared/replenishment-workflow';
import { CopyableCode } from '@/components/business-ui/CopyableCode';
import {
  MaintenanceContextMenu,
  shouldIgnoreContextMenuEvent,
  type MaintenanceContextMenuAction,
  type MaintenanceContextMenuCopyItem,
  type MaintenanceContextMenuTarget,
} from '@/components/business-ui/MaintenanceContextMenu';
import { OperationalPanel } from '@/components/business-ui/OperationalPage';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { HudStatCard } from '@/components/ui/HudStatCard';
import ImagePreviewModal, {
  ImageHoverPreviewCard,
  useImageHoverPreview,
  useImagePreview,
} from '../ImagePreviewModal';
import {
  WorkflowBitableLinkChip,
  WorkflowFieldHint,
  WorkflowImageModeToggle,
  WorkflowSkuThumb,
} from './WorkflowSharedCells';
import {
  WorkflowSyncProgressBanner,
  useWorkflowSyncProgress,
} from './WorkflowSyncProgressBanner';
import { WorkflowSkuFrostedPicker } from './WorkflowFrostedPickers';
import {
  createWorkflowImageResolver,
  type SkuPickerCandidate,
  type WorkflowCatalogImageSource,
} from './workflow-image-lookup';
import { useLocale, tStatic, tfStatic, tdStatic } from '@/i18n';
import {
  exportDecisionExcel,
  exportMoldingExcel,
  exportSkuSummaryExcel,
  extractWorkflowErrorMessage,
  formatWorkflowInt,
  patchMoldingAdjustments,
  pullMoldingAdjustmentsBitable,
  publishMoldingSummaryBitable,
  runMolding,
  translateWorkflowDynamicText,
  uploadMoldingAdjustmentsExcel,
  type MoldingManualAdjustmentItem,
  type MoldingRunDto,
  type ReplenishmentBatchViewDto,
} from './workflow-api';

export interface Stage34MoldingPanelProps {
  batch: ReplenishmentBatchViewDto;
  rows: ReplenishmentDecisionRowDto[];
  catalogItems?: readonly WorkflowCatalogImageSource[];
  moldingRun: MoldingRunDto | null;
  moldingRulesTotal: number;
  subStep: 3 | 4;
  imageMode: WorkflowExcelImageMode;
  onImageModeChange: (next: WorkflowExcelImageMode) => void;
  isActive: boolean;
  isLocked: boolean;
  isReadOnly: boolean;
  onNotifyReadOnly: () => void;
  onOpenRulesDrawer: (initialSearch?: string) => void;
  onMoldingSaved: (result: Awaited<ReturnType<typeof patchMoldingAdjustments>>) => void;
  onDataUpdated: () => Promise<void>;
  onGoToStage4: () => void;
  onGoToStage5: () => void;
  writeLock?: StageWriteLock;
}

type MoldingTabKey =
  | 'summary'
  | 'details'
  | 'unmatched'
  | 'ruleNotes'
  | 'pullLogs'
  | 'rebalanceLogs'
  | 'manualAdjustments';

const DETAIL_ROW_HEIGHT = 54;

export const Stage34MoldingPanel = memo(function Stage34MoldingPanel({
  batch,
  rows,
  catalogItems = [],
  moldingRun,
  moldingRulesTotal,
  subStep,
  imageMode,
  onImageModeChange,
  isActive,
  isLocked: batchLocked,
  isReadOnly,
  onNotifyReadOnly,
  onOpenRulesDrawer,
  onMoldingSaved,
  onDataUpdated,
  onGoToStage4,
  onGoToStage5,
  writeLock,
}: Stage34MoldingPanelProps) {
  const { locale, isEn, t, tf, td } = useLocale();
  const detailsScrollRef = useRef<HTMLDivElement>(null);
  const [detailsScrollElement, setDetailsScrollElement] =
    useState<HTMLDivElement | null>(null);
  const [activeTab, setActiveTab] = useState<MoldingTabKey>(
    subStep === 4 ? 'manualAdjustments' : 'summary',
  );
  const [topupDraft, setTopupDraft] = useState<string[] | null>(null);
  const savedTopupSkus = useMemo(() => moldingRun?.selectedTopupSkus ?? [], [moldingRun?.selectedTopupSkus]);
  const selectedTopupSkus = topupDraft ?? savedTopupSkus;
  const topupChanged = useMemo(() => {
    if (!topupDraft) return false;
    const saved = new Set(savedTopupSkus);
    return saved.size !== topupDraft.length || topupDraft.some(sku => !saved.has(sku));
  }, [savedTopupSkus, topupDraft]);
  const [running, setRunning] = useState(false);
  const [savingAdjustments, setSavingAdjustments] = useState(false);
  const [uploadingAdj, setUploadingAdj] = useState(false);
  const [fallbackExcelOpen, setFallbackExcelOpen] = useState(false);
  const [pullingMoldingBitable, setPullingMoldingBitable] = useState(false);
  const [uploadAdjResult, setUploadAdjResult] =
    useState<MoldingAdjustmentUploadSummary | null>(null);
  const [exportingType, setExportingType] = useState<
    'molding' | 'sku' | 'decision' | null
  >(null);
  const [syncingBitable, setSyncingBitable] = useState(false);
  const localWriteLock = useStageWriteLock(
    t(
      '阶段④正在保存二轮调整，请等待保存完成后再刷新。',
      'Stage 4 is saving round-2 adjustments. Please wait before refreshing.',
    ),
  );
  const activeWriteLock = writeLock ?? localWriteLock;
  const bitableTaskActive = pullingMoldingBitable || syncingBitable;
  const adjustmentBusy = activeWriteLock.busy || running || savingAdjustments || uploadingAdj || bitableTaskActive;
  const syncProgress = useWorkflowSyncProgress({
    batchId: batch.id,
    active: bitableTaskActive,
    allowedKinds: ['pull_molding', 'publish_molding'],
  });

  const moldingBitableTable = batch.bitableMeta?.tables?.molding ?? null;
  const skuBitableTable = batch.bitableMeta?.tables?.sku_summary ?? null;
  const isBitablePruned =
    Boolean(batch.bitablePrunedAt) ||
    batch.bitableMeta?.status === 'pruned_to_excel';

  const savedAdjustments = useMemo(
    () => (moldingRun?.manualAdjustments ?? []).map(({ sku, finalOrderQty20, reason }) => ({
      sku, finalOrderQty20, reason: reason ?? '',
    })),
    [moldingRun?.manualAdjustments],
  );
  const {
    drafts: adjDrafts, edit: setAdjDrafts, accept: acceptAdjustments, deletedEdits, adoptDeletions,
  } = useMoldingDrafts(batch.id, savedAdjustments, adjustmentBusy, activeWriteLock, topupChanged);
  const isLocked = batchLocked || adjustmentBusy || (subStep === 4 && deletedEdits.length > 0);
  const [contextMenuTarget, setContextMenuTarget] =
    useState<MaintenanceContextMenuTarget | null>(null);

  useEffect(() => {
    setUploadAdjResult(null);
    setTopupDraft(null);
    setContextMenuTarget(null);
  }, [batch.id]);

  useEffect(() => {
    if (!isActive) {
      setContextMenuTarget(null);
    }
  }, [isActive]);

  useEffect(() => {
    setActiveTab(subStep === 4 ? 'manualAdjustments' : 'summary');
  }, [subStep]);

  useEffect(() => {
    if (!topupChanged) setTopupDraft(null);
  }, [topupChanged]);

  const {
    hoveredImage,
    handleImageMouseEnter,
    handleImageMouseMove,
    handleImageMouseLeave,
    clearImageHover,
  } = useImageHoverPreview();
  const { activeImage, openImagePreview, closeImagePreview } =
    useImagePreview();

  const imageResolver = useMemo(
    () => createWorkflowImageResolver(rows, catalogItems),
    [rows, catalogItems],
  );
  const skuMetaLookup = imageResolver.bySku;

  const detailBySku = useMemo(() => {
    const map = new Map<
      string,
      {
        spu: string;
        color: string;
        size: string;
        demand: number;
        orderQty20: number;
      }
    >();
    for (const item of moldingRun?.details ?? []) {
      map.set(item.sku.toUpperCase(), {
        spu: item.spu,
        color: item.color,
        size: item.size,
        demand: item.demand,
        orderQty20: item.orderQty20,
      });
    }
    return map;
  }, [moldingRun]);

  const selectedAdjustmentSkuSet = useMemo(
    () => new Set(adjDrafts.map((a) => a.sku.toUpperCase())),
    [adjDrafts],
  );

  const pickerCandidates = useMemo(() => {
    const seen = new Set<string>();
    const list: SkuPickerCandidate[] = [];
    for (const d of moldingRun?.details ?? []) {
      const upper = d.sku.toUpperCase();
      if (!upper || seen.has(upper)) continue;
      seen.add(upper);
      const meta = skuMetaLookup.get(upper);
      list.push({
        sku: upper,
        spu: meta?.spu ?? d.spu,
        displaySpu: d.spu || meta?.displaySpu || formatDisplayStyleCode(d.spu),
        color: d.color || meta?.color || '',
        size: d.size || meta?.size || '',
        orderQty20: d.orderQty20,
        craftType: meta?.craftType ?? '注塑',
        imageUrl: imageResolver.resolveImageUrl(upper, d.spu, d.color),
        fromMolding: true,
      });
    }
    for (const r of rows) {
      const upper = String(r.sku || '').trim().toUpperCase();
      if (!upper || seen.has(upper)) continue;
      seen.add(upper);
      const meta = skuMetaLookup.get(upper);
      const displaySpu = formatDisplayStyleCode(r.spu);
      list.push({
        sku: upper,
        spu: r.spu,
        displaySpu,
        color: r.color,
        size: r.size,
        orderQty20: ceilTo20(meta?.demand ?? r.finalQty),
        craftType: meta?.craftType ?? r.craftType,
        imageUrl: imageResolver.resolveImageUrl(upper, r.spu, r.color),
        fromMolding: false,
      });
    }
    return list;
  }, [moldingRun, rows, skuMetaLookup, imageResolver]);

  const detailsList = moldingRun?.details ?? [];
  const setDetailsScrollNode = useCallback((node: HTMLDivElement | null) => {
    detailsScrollRef.current = node;
    setDetailsScrollElement((current) => (current === node ? current : node));
  }, []);
  const detailsVirtualizer = useVirtualizer({
    count: detailsList.length,
    getScrollElement: () => detailsScrollElement,
    estimateSize: () => DETAIL_ROW_HEIGHT,
    overscan: 10,
    getItemKey: (index) => detailsList[index]?.sku ?? index,
  });

  const detailVirtualItems = detailsVirtualizer.getVirtualItems();
  const detailTotalSize = detailsVirtualizer.getTotalSize();
  const detailPadTop =
    detailVirtualItems.length > 0 ? detailVirtualItems[0].start : 0;
  const detailPadBottom =
    detailVirtualItems.length > 0
      ? Math.max(
          0,
          detailTotalSize -
            detailVirtualItems[detailVirtualItems.length - 1].end,
        )
      : 0;

  useEffect(() => {
    if (activeTab === 'details' && detailsScrollElement) {
      detailsVirtualizer.measure();
    }
  }, [
    activeTab,
    detailsList.length,
    detailsScrollElement,
    detailsVirtualizer,
  ]);

  const handleRunMolding = async (topupOverride?: string[]) => {
    if (isLocked) return;
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    if (!activeWriteLock.acquire()) return;
    setRunning(true);
    try {
      const targets = topupOverride ?? selectedTopupSkus;
      await runMolding(batch.id, targets);
      toast.success(
        targets.length > 0
          ? tfStatic(
              '注塑配码完成（已纳入 {count} 个补欠产批 SKU）',
              'Molding calculation done (included {count} shortfall top-up SKU(s))',
              { count: targets.length },
            )
          : tStatic(
              '注塑配码引擎计算完成，已回填第 41 列 AO',
              'Molding calculation complete; populated Column 41 (AO).',
            ),
      );
      await onDataUpdated();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('运行注塑配码失败', 'Failed to run injection molding engine'),
        ),
      );
    } finally {
      setRunning(false);
      activeWriteLock.release();
    }
  };

  const toggleTopupSku = useCallback((sku: string) => {
    const upper = sku.toUpperCase();
    setTopupDraft((draft) => {
      const prev = draft ?? savedTopupSkus;
      return prev.includes(upper)
        ? prev.filter((item) => item !== upper)
        : [...prev, upper];
    });
  }, [savedTopupSkus]);

  const handleAddAdjustmentSku = useCallback(
    (sku: string) => {
      if (isLocked || deletedEdits.length > 0) return;
      const upper = sku.trim().toUpperCase();
      if (!upper) return;
      if (adjDrafts.some((a) => a.sku.toUpperCase() === upper)) {
        toast.info(
          tfStatic(
            '{sku} 已在二轮调整列表中',
            '{sku} is already in round-2 adjustments',
            { sku: upper },
          ),
        );
        return;
      }
      const detail = detailBySku.get(upper);
      const meta = skuMetaLookup.get(upper);
      const baseQty = detail
        ? detail.orderQty20
        : ceilTo20(meta?.demand ?? 0);

      setAdjDrafts((prev) => [
        ...prev,
        {
          sku: upper,
          finalOrderQty20: baseQty,
          reason: tStatic('二轮人工微调', 'Round-2 manual adjustment'),
        },
      ]);
      if (subStep === 3) {
        setActiveTab('manualAdjustments');
      }
    },
    [adjDrafts, deletedEdits.length, detailBySku, isLocked, setAdjDrafts, skuMetaLookup, subStep],
  );

  const handleToggleAdjustmentSku = useCallback(
    (sku: string) => {
      if (isLocked || deletedEdits.length > 0) return;
      const upper = sku.trim().toUpperCase();
      if (!upper) return;
      if (selectedAdjustmentSkuSet.has(upper)) {
        setAdjDrafts((prev) =>
          prev.filter((item) => item.sku.toUpperCase() !== upper),
        );
        return;
      }
      handleAddAdjustmentSku(upper);
    },
    [deletedEdits.length, handleAddAdjustmentSku, isLocked, selectedAdjustmentSkuSet, setAdjDrafts],
  );

  const handleUpdateAdjustment = (
    sku: string,
    patch: Partial<MoldingManualAdjustmentItem>,
  ) => {
    if (isLocked || deletedEdits.length > 0) return;
    setAdjDrafts((prev) =>
      prev.map((item) =>
        item.sku.toUpperCase() === sku.toUpperCase()
          ? { ...item, ...patch }
          : item,
      ),
    );
  };

  const handleRemoveAdjustment = (sku: string) => {
    if (isLocked || deletedEdits.length > 0) return;
    setAdjDrafts((prev) =>
      prev.filter((item) => item.sku.toUpperCase() !== sku.toUpperCase()),
    );
  };

  const invalid20Count = useMemo(() => {
    return adjDrafts.filter(
      (item) =>
        item.finalOrderQty20 < 0 ||
        (item.finalOrderQty20 > 0 && item.finalOrderQty20 % 20 !== 0),
    ).length;
  }, [adjDrafts]);

  const handleSaveAdjustments = async () => {
    if (isLocked || deletedEdits.length) return;
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    if (invalid20Count > 0) {
      toast.warning(
        tfStatic(
          '有 {count} 项二轮调整数量不是 20 的倍数，请先点击「按20取整」修正',
          '{count} round-2 adjustment item(s) are not multiples of 20. Click "Snap to 20" first.',
          { count: invalid20Count },
        ),
      );
      return;
    }
    if (!activeWriteLock.acquire()) return;
    setSavingAdjustments(true);
    try {
      const res = await patchMoldingAdjustments(batch.id, adjDrafts);
      onMoldingSaved(res);
      acceptAdjustments();
      if (res.bitableSync.status === 'failed') {
        toast.warning(
          res.bitableSync.message
            ? tdStatic(res.bitableSync.message)
            : tStatic(
                '二轮调整已保存，但自动同步在线多维表失败。',
                'Adjustments saved, but auto-sync to online Bitable failed.',
              ),
        );
      } else if (res.bitableSync.status === 'synced') {
        toast.success(
          tStatic(
            '二轮手工调整已保存，并已同步更新第 41 列 AO 及活跃在线多维表',
            'Round-2 adjustments saved; synced Column AO and online Bitable.',
          ),
        );
      } else {
        toast.success(
          tStatic(
            '二轮手工调整已保存，并已更新第 41 列 AO',
            'Round-2 adjustments saved and Column AO updated.',
          ),
        );
      }
      await onDataUpdated();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('保存二轮手工调整失败', 'Failed to save manual adjustments'),
        ),
      );
    } finally {
      setSavingAdjustments(false);
      activeWriteLock.release();
    }
  };

  const onDropAdjustments = useCallback(
    async (acceptedFiles: File[]) => {
      if (isReadOnly) {
        onNotifyReadOnly();
        return;
      }
      if (isLocked) {
        toast.info(
          tStatic(
            '当前批次已封存归档，不可覆盖上传',
            'This batch is archived and locked against upload.',
          ),
        );
        return;
      }
      if (!moldingRun) {
        toast.info(
          tStatic(
            '请先运行注塑配码后再上传二轮调整表',
            'Run molding calculation before uploading adjustments.',
          ),
        );
        return;
      }
      const file = acceptedFiles[0];
      if (!file) return;
      if (!activeWriteLock.acquire()) return;
      setUploadingAdj(true);
      try {
        const res = await uploadMoldingAdjustmentsExcel(batch.id, file);
        setUploadAdjResult(res.uploadSummary);
        const message = tfStatic(
          '已按「{format}」导入：变更 {changed} 项，当前共 {applied} 条二轮调整并已回填 AO 列{synced}',
          'Imported via "{format}": {changed} changed, {applied} active adjustments applied to Column AO{synced}',
          {
            format: translateWorkflowDynamicText(
              res.uploadSummary.sourceFormatLabel,
            ),
            changed: res.uploadSummary.changedCount,
            applied: res.uploadSummary.appliedAdjustmentCount,
            synced:
              res.bitableSync.status === 'synced'
                ? tStatic('，并已同步活跃在线多维表', ', and synced to online Bitable')
                : '',
          },
        );
        if (res.bitableSync.status === 'failed') {
          toast.warning(
            tfStatic(
              '{message}，但自动同步在线多维表失败。',
              '{message}, but auto-sync to Bitable failed.',
              { message },
            ),
          );
        } else {
          toast.success(message);
        }
        await onDataUpdated();
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(
            error,
            tStatic('解析二轮调整表失败', 'Failed to parse adjustment sheet'),
          ),
        );
      } finally {
        setUploadingAdj(false);
        activeWriteLock.release();
      }
    },
    [activeWriteLock, batch.id, isLocked, isReadOnly, moldingRun, onDataUpdated, onNotifyReadOnly],
  );

  const {
    getRootProps: getAdjRootProps,
    getInputProps: getAdjInputProps,
    isDragActive: isAdjDragActive,
  } = useDropzone({
    onDrop: onDropAdjustments,
    accept: {
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [
        '.xlsx',
      ],
      'application/vnd.ms-excel': ['.xls'],
    },
    maxFiles: 1,
    disabled: isLocked || uploadingAdj || !moldingRun,
  });

  const handleExport = async (type: 'molding' | 'sku' | 'decision') => {
    setExportingType(type);
    try {
      const filename =
        type === 'molding'
          ? await exportMoldingExcel(batch.id, batch.orderDate, imageMode)
          : type === 'sku'
            ? await exportSkuSummaryExcel(batch.id, batch.orderDate, imageMode)
            : await exportDecisionExcel(
                batch.id,
                'latest',
                batch.orderDate,
                imageMode,
              );
      toast.success(
        tfStatic('已导出：{name}', 'Exported: {name}', { name: filename }),
      );
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('导出文件失败', 'Failed to export file'),
        ),
      );
    } finally {
      setExportingType(null);
    }
  };

  const handleSyncMoldingBitable = async () => {
    if (isLocked) return;
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    if (!moldingRun) {
      toast.info(
        tStatic(
          '请先运行注塑配码后再同步至多维表',
          'Run molding calculation before syncing to Bitable.',
        ),
      );
      return;
    }
    if (!activeWriteLock.acquire()) return;
    setSyncingBitable(true);
    try {
      await publishMoldingSummaryBitable(batch.id);
      toast.success(
        tStatic(
          '已将 AO 列回写到 01_决策表，并刷新「02_注塑配码」与「03_SKU汇总」',
          'Wrote Column AO back to 01_Decision_Sheet and refreshed 02_Molding & 03_SKU_Summary',
        ),
      );
      await onDataUpdated();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('同步多维表失败', 'Failed to sync Bitable'),
        ),
      );
    } finally {
      setSyncingBitable(false);
      activeWriteLock.release();
    }
  };

  const handlePullMoldingBitable = async () => {
    if (isLocked) return;
    if (isReadOnly) {
      onNotifyReadOnly();
      return;
    }
    if (!moldingRun) {
      toast.info(
        tStatic(
          '请先运行注塑配码后再拉取二轮调整',
          'Run molding calculation before pulling adjustments.',
        ),
      );
      return;
    }
    if (!moldingBitableTable) {
      toast.info(
        tStatic(
          '请先同步生成「02_注塑配码」多维表',
          'Sync to generate "02_Molding" Bitable first.',
        ),
      );
      return;
    }
    if (!activeWriteLock.acquire()) return;
    setPullingMoldingBitable(true);
    try {
      const result = await pullMoldingAdjustmentsBitable(batch.id);
      toast.success(
        result.changedCount > 0
          ? tfStatic(
              '已从「02_注塑配码」拉回 {count} 项二轮调整，并回写 AO 列',
              'Pulled {count} round-2 adjustment(s) from 02_Molding and updated Column AO',
              { count: result.changedCount },
            )
          : tStatic(
              '「02_注塑配码」没有新的二轮调整',
              'No new round-2 adjustments found in 02_Molding',
            ),
      );
      await onDataUpdated();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('从注塑配码多维表拉取失败', 'Failed to pull from molding Bitable'),
        ),
      );
    } finally {
      setPullingMoldingBitable(false);
      activeWriteLock.release();
    }
  };

  const candidates = moldingRun?.topupCandidates ?? [];

  const openSkuContextMenu = useCallback(
    (
      event: React.MouseEvent,
      params: {
        sku: string;
        spu: string;
        color?: string;
        size?: string;
        imgUrl?: string;
        previewTitle?: string;
        extraActions?: MaintenanceContextMenuAction[];
        extraCopyItems?: MaintenanceContextMenuCopyItem[];
      },
    ) => {
      if (shouldIgnoreContextMenuEvent(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      clearImageHover();
      const skuUpper = params.sku.trim().toUpperCase();
      const displaySpu = formatDisplayStyleCode(params.spu);
      const sizeLabel = params.size ? formatWorkflowSizeLabel(params.size) : '';
      const isInAdj = selectedAdjustmentSkuSet.has(skuUpper);
      const topupMatched = candidates.some(
        (c) => c.sku.toUpperCase() === skuUpper,
      );
      const isTopupChecked = selectedTopupSkus.includes(skuUpper);

      const customActions: MaintenanceContextMenuAction[] = [
        ...(params.extraActions ?? []),
        {
          key: 'open-rules-sku',
          label: tf(
            '在配码规则库中查看 ({sku})',
            'View in Molding Rules ({sku})',
            { sku: skuUpper },
          ),
          desc: t(
            '核查或修改三厂模位、并组键与固定模位',
            'Inspect or edit 3-plant mold caps, merge keys & fixed molds',
          ),
          icon: Settings2,
          iconColor: 'text-primary',
          onSelect: () => onOpenRulesDrawer(skuUpper),
        },
        ...(displaySpu
          ? [
              {
                key: 'open-rules-spu',
                label: tf(
                  '在配码规则库中查看同款 ({spu})',
                  'View Style in Molding Rules ({spu})',
                  { spu: displaySpu },
                ),
                icon: Search,
                iconColor: 'text-indigo-500',
                onSelect: () => onOpenRulesDrawer(displaySpu),
              },
            ]
          : []),
        {
          key: 'toggle-adjustment',
          label: isInAdj
            ? t('从二轮手工调整移出', 'Remove from Round-2 Adjustments')
            : t('加入二轮手工调整', 'Add to Round-2 Adjustments'),
          desc: isInAdj
            ? t(
                '移出二轮微调清单并恢复原配码量',
                'Remove from round-2 list and restore calculated molding qty',
              )
            : t(
                '进入阶段④微调最终下单量（20倍数）',
                'Go to Stage 4 to fine-tune final qty (multiples of 20)',
              ),
          icon: isInAdj ? Trash2 : Plus,
          iconColor: isInAdj ? 'text-rose-500' : 'text-emerald-500',
          disabled: isLocked,
          onSelect: () => {
            handleToggleAdjustmentSku(skuUpper);
            if (!isInAdj && subStep === 3) {
              onGoToStage4();
            }
          },
        },
        ...(topupMatched
          ? [
              {
                key: 'toggle-topup',
                label: isTopupChecked
                  ? t('取消勾选补欠产批', 'Uncheck Shortfall Top-up')
                  : t('勾选纳入补欠产批', 'Include in Shortfall Top-up'),
                desc: t(
                  '重跑注塑配码时纳入 1~3 模补欠产',
                  'Include 1–3 mold top-up run when recalculating molding',
                ),
                icon: isTopupChecked ? Square : CheckSquare,
                iconColor: 'text-amber-500',
                disabled: isLocked,
                onSelect: () => toggleTopupSku(skuUpper),
              },
            ]
          : []),
        ...(params.imgUrl
          ? [
              {
                key: 'preview-image',
                label: t('预览商品大图', 'Preview Product Image'),
                icon: Eye,
                iconColor: 'text-blue-500',
                onSelect: () =>
                  openImagePreview(
                    params.imgUrl!,
                    params.previewTitle || skuUpper,
                  ),
              },
            ]
          : []),
      ];

      setContextMenuTarget({
        type: 'sku',
        sku: skuUpper,
        spu: params.spu || displaySpu,
        color: params.color,
        size: sizeLabel,
        x: event.clientX,
        y: event.clientY,
        customActions,
        extraCopyItems: params.extraCopyItems,
      });
    },
    [
      candidates,
      clearImageHover,
      handleToggleAdjustmentSku,
      isLocked,
      onGoToStage4,
      onOpenRulesDrawer,
      openImagePreview,
      selectedAdjustmentSkuSet,
      selectedTopupSkus,
      subStep,
      t,
      tf,
      toggleTopupSku,
    ],
  );

  const openSpuContextMenu = useCallback(
    (
      event: React.MouseEvent,
      params: {
        spu: string;
        color?: string;
        sku?: string;
        imgUrl?: string;
        previewTitle?: string;
        extraCopyItems?: MaintenanceContextMenuCopyItem[];
      },
    ) => {
      if (shouldIgnoreContextMenuEvent(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      clearImageHover();
      const displaySpu = formatDisplayStyleCode(params.spu);
      setContextMenuTarget({
        type: 'spu',
        spu: params.spu || displaySpu,
        sku: params.sku,
        color: params.color,
        x: event.clientX,
        y: event.clientY,
        customActions: [
          ...(displaySpu
            ? [
                {
                  key: 'open-rules-spu',
                  label: tf(
                    '在配码规则库中查看 ({spu})',
                    'View in Molding Rules ({spu})',
                    { spu: displaySpu },
                  ),
                  desc: t(
                    '查看该款各色码模具上限与并组配置',
                    'View mold caps & merge group config for all colors/sizes',
                  ),
                  icon: Settings2,
                  iconColor: 'text-primary',
                  onSelect: () => onOpenRulesDrawer(displaySpu),
                },
              ]
            : []),
          ...(params.imgUrl
            ? [
                {
                  key: 'preview-image',
                  label: t('预览商品大图', 'Preview Product Image'),
                  icon: Eye,
                  iconColor: 'text-blue-500',
                  onSelect: () =>
                    openImagePreview(
                      params.imgUrl!,
                      params.previewTitle || displaySpu,
                    ),
                },
              ]
            : []),
        ],
        extraCopyItems: params.extraCopyItems,
      });
    },
    [clearImageHover, onOpenRulesDrawer, openImagePreview, t, tf],
  );

  return (
    <div className="rw-stage-stack">
      {moldingRulesTotal === 0 && (
        <Alert className="rw-warning-banner">
          <div className="rw-alert-row rw-alert-row--between">
            <div className="rw-alert-row">
              <AlertTriangle
                size={16}
                className="rw-alert-icon-warn"
                aria-hidden="true"
              />
              <div>
                <AlertTitle className="rw-alert-title">
                  {t(
                    '注塑配码规则库为空，无法匹配鞋底模具上限',
                    'Molding rules library is empty; unable to match sole mold caps',
                  )}
                </AlertTitle>
                <AlertDescription>
                  {t(
                    '请先打开配码规则库抽屉，尝试从云端同步或上传 ',
                    'Open the Molding Rules drawer to sync from cloud or upload ',
                  )}
                  <code>补货规则-注塑配码.xlsx</code>
                  {t(' 后再运行配码。', ' before running molding allocation.')}
                </AlertDescription>
              </div>
            </div>
            <Button
              type="button"
              size="sm"
              className="rw-primary-btn"
              onClick={() => onOpenRulesDrawer()}
            >
              <Settings2 size={13} />
              <span>{t('打开配码规则库', 'Open Molding Rules')}</span>
            </Button>
          </div>
        </Alert>
      )}

      {/* 阶段③/④主操作条 */}
      <OperationalPanel className="rw-panel">
        <div className="rw-toolbar">
          <div className="rw-toolbar-left">
            <Button
              type="button"
              className="rw-primary-btn"
              disabled={isLocked || running || savingAdjustments || bitableTaskActive}
              onClick={() => handleRunMolding()}
            >
              {running ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <Play size={14} />
              )}
              <span>
                {moldingRun
                  ? t('重跑注塑配码', 'Re-run Molding')
                  : t('运行注塑配码', 'Run Molding')}
              </span>
            </Button>

            <WorkflowImageModeToggle
              value={imageMode}
              onChange={onImageModeChange}
              disabled={exportingType !== null}
            />

            <Button
              type="button"
              className="rw-primary-btn"
              disabled={
                !moldingRun ||
                isLocked ||
                isBitablePruned ||
                bitableTaskActive ||
                running ||
                savingAdjustments
              }
              onClick={handleSyncMoldingBitable}
            >
              {syncingBitable ? (
                <LoaderCircle size={13} className="animate-spin" />
              ) : (
                <Table2 size={13} />
              )}
              <span>
                {t(
                  '同步至多维表（AO + 配码/SKU汇总）',
                  'Sync Bitable (AO + Molding / SKU Summary)',
                )}
              </span>
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="rw-secondary-btn"
                  disabled={!moldingRun || exportingType !== null}
                >
                  {exportingType !== null ? (
                    <LoaderCircle size={13} className="animate-spin" />
                  ) : (
                    <Download size={13} />
                  )}
                  <span>
                    {exportingType === 'molding'
                      ? t('导出配码清单中…', 'Exporting Molding List…')
                      : exportingType === 'sku'
                        ? t('导出 SKU 汇总中…', 'Exporting SKU Summary…')
                        : exportingType === 'decision'
                          ? t('导出决策表中…', 'Exporting Decision Sheet…')
                          : t('导出 Excel', 'Export Excel')}
                  </span>
                  <ChevronDown size={13} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="frosted-popover w-56 text-xs"
              >
                <DropdownMenuItem
                  disabled={!moldingRun || exportingType !== null}
                  onClick={() => handleExport('molding')}
                  className="gap-2 cursor-pointer"
                >
                  <Download size={13} />
                  <span>{t('导出注塑配码清单 (.xlsx)', 'Export Molding Plan (.xlsx)')}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!moldingRun || exportingType !== null}
                  onClick={() => handleExport('sku')}
                  className="gap-2 cursor-pointer"
                >
                  <Download size={13} />
                  <span>{t('导出 SKU 汇总 (.xlsx)', 'Export SKU Summary (.xlsx)')}</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!moldingRun || exportingType !== null}
                  onClick={() => handleExport('decision')}
                  className="gap-2 cursor-pointer"
                >
                  <Download size={13} />
                  <span>{t('导出回填 AO 决策表 (.xlsx)', 'Export AO Decision Sheet (.xlsx)')}</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="rw-toolbar-right">
            {subStep === 3 ? (
              <Button
                type="button"
                className="rw-primary-btn"
                disabled={!moldingRun || adjustmentBusy}
                onClick={onGoToStage4}
              >
                <span>
                  {t(
                    '进入阶段④：二轮调整与 SKU 汇总',
                    'Stage 4: Round-2 Adjustments & Summary',
                  )}
                </span>
                <ArrowRight size={14} />
              </Button>
            ) : (
              <Button
                type="button"
                className="rw-primary-btn"
                disabled={!moldingRun || adjustmentBusy}
                onClick={onGoToStage5}
              >
                <span>
                  {t(
                    '前往阶段⑤：生成领导审核版',
                    'Stage 5: Leader Review Sheet',
                  )}
                </span>
                <ArrowRight size={14} />
              </Button>
            )}
          </div>
        </div>

        {syncProgress.visible && (
          <WorkflowSyncProgressBanner
            active={bitableTaskActive}
            progress={syncProgress.progress}
            elapsedSeconds={syncProgress.elapsedSeconds}
            fallbackTitle={
              pullingMoldingBitable
                ? t(
                    '正在从「02_注塑配码」拉取二轮调整并增量回写多维表…',
                    'Pulling round-2 adjustments from 02_Molding and syncing Bitable…',
                  )
                : t(
                    '正在增量回写 AO 列并刷新「02_注塑配码 / 03_SKU汇总」…',
                    'Writing Column AO back and refreshing 02_Molding & 03_SKU_Summary…',
                  )
            }
          />
        )}

        {(moldingBitableTable || skuBitableTable) && !isBitablePruned && (
          <div className="rw-bitable-stage-banner rw-bitable-multi-grid">
            {moldingBitableTable && (
              <WorkflowBitableLinkChip
                table={moldingBitableTable}
                subtitle={t(
                  '含「配码明细 / 按工厂分组 / 手工调整项」3 个视图；阶段④直接改「下单量(取整20)」列（或在「手工调整」列写「原因 -> 目标量」）后回拉',
                  '3 views (Details / By Plant / Manual Adjustments); edit "Order Qty (20)" or write "reason -> qty" in Stage 4, then pull back',
                )}
              />
            )}
            {skuBitableTable && (
              <WorkflowBitableLinkChip
                table={skuBitableTable}
                subtitle={t(
                  '含「SKU汇总 / 按工艺分组 / 跨国混合确认」25 列视图（已锁只读，自动透传阶段②备注留痕）',
                  '25-col read-only views (SKU Summary / By Craft / Mixed-Site Actions) preserving Stage 2 remark traces',
                )}
              />
            )}
          </div>
        )}
      </OperationalPanel>

      {!moldingRun ? (
        <OperationalPanel className="rw-panel rw-empty-stage-panel">
          <div className="rw-empty-stage-box">
            <strong>
              {t('尚未运行本批次注塑配码求解', 'Molding Allocation Not Run Yet')}
            </strong>
            <p>
              {t(
                '点击上方「运行注塑配码」后，系统将按 SKU.upper() 关联模具规则、执行并组拉码与 10~12 模最优组合，并生成 7 页签结果及回填第 41 列 AO。',
                'Click "Run Molding" above to match SKU mold rules, optimize 10–12 mold groups with size-pulling, generate all 7 tabs, and fill Column AO.',
              )}
            </p>
          </div>
        </OperationalPanel>
      ) : (
        <>
          <section
            className="rw-kpi-grid"
            aria-label={t('注塑配码统计', 'Injection Molding KPIs')}
          >
            <HudStatCard
              label={t('已配码 / 未配码 SKU', 'Matched / Unmatched SKUs')}
              value={moldingRun.totals.matchedSkuCount}
              unit={t('已配', 'matched')}
              cardType="asset"
              metaText={tf(
                '未配码 {unmatched} 个 · 需求SKU {demanded} 个',
                'Unmatched {unmatched} · Demanded {demanded}',
                {
                  unmatched: moldingRun.totals.unmatchedSkuCount,
                  demanded: moldingRun.totals.demandedSkuCount,
                },
              )}
              className="rw-kpi-card"
            />
            <HudStatCard
              label={t('成组排产总组数', 'Total Production Groups')}
              value={moldingRun.totals.groupCount}
              unit={t('组', 'groups')}
              cardType="ratio"
              metaText={tf(
                '每组 10~12 模 · 第 v{ver} 轮求解',
                '10–12 molds/group · Run v{ver}',
                { ver: moldingRun.version },
              )}
              className="rw-kpi-card"
            />
            <HudStatCard
              label={t('拉码后总需求', 'Demand After Pull')}
              value={moldingRun.totals.totalDemandAfterPull}
              unit={td('双')}
              cardType="transit"
              metaText={tf('拉码补充 {qty} 双', 'Size Pull +{qty} prs', {
                qty: formatWorkflowInt(moldingRun.totals.totalPullQty, locale),
              })}
              className="rw-kpi-card"
            />
            <HudStatCard
              label={t('20取整下单总量', 'Rounded Order Total (20s)')}
              value={moldingRun.totals.totalOrderQty20}
              unit={td('双')}
              cardType="action"
              metaText={tf('总产出 {qty} 双', 'Total Output {qty} prs', {
                qty: formatWorkflowInt(moldingRun.totals.totalOutput, locale),
              })}
              className="rw-kpi-card"
            />
          </section>

          {/* 欠产 ≥ 110 双补欠产批勾选 */}
          {candidates.length > 0 && (
            <OperationalPanel className="rw-panel rw-topup-panel">
              <div className="rw-panel-subheader">
                <div>
                  <h3>
                    {tf(
                      '欠产 ≥ 110 双候选补欠产批（{count} 个 SKU）',
                      'Shortfall ≥ 110 prs Top-Up Candidates ({count} SKUs)',
                      { count: candidates.length },
                    )}
                  </h3>
                  <p>
                    {t(
                      '勾选需补开的欠产 SKU 后点击「纳入补欠产批重跑」，系统将按 1~3 模 × 1~3 轮重算配码与第 41 列 AO。',
                      'Select shortfall SKUs below and click "Re-run with Top-Up" to allocate 1–3 molds × 1–3 rounds and update Column AO.',
                    )}
                  </p>
                </div>
                <div className="rw-toolbar-right">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rw-secondary-btn"
                    disabled={isLocked}
                    onClick={() =>
                      setTopupDraft(
                        selectedTopupSkus.length === candidates.length
                          ? []
                          : candidates.map((c) => c.sku.toUpperCase()),
                      )
                    }
                  >
                    <span>
                      {selectedTopupSkus.length === candidates.length
                        ? t('取消全选', 'Deselect All')
                        : t('全选候选', 'Select All')}
                    </span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="rw-primary-btn"
                    disabled={isLocked || running}
                    onClick={() => handleRunMolding(selectedTopupSkus)}
                  >
                    {running ? (
                      <LoaderCircle size={13} className="animate-spin" />
                    ) : (
                      <Play size={13} />
                    )}
                    <span>
                      {tf(
                        '纳入补欠产批重跑 ({count})',
                        'Re-run with Top-Up ({count})',
                        { count: selectedTopupSkus.length },
                      )}
                    </span>
                  </Button>
                </div>
              </div>

              <div className="rw-topup-grid">
                {candidates.map((item) => {
                  const skuUpper = item.sku.toUpperCase();
                  const checked = selectedTopupSkus.includes(skuUpper);
                  const sizeLabel = td(formatWorkflowSizeLabel(item.size));
                  const displayColor = td(item.color);
                  const displaySpu = formatDisplayStyleCode(item.spu);
                  const imgUrl = imageResolver.resolveImageUrl(
                    skuUpper,
                    item.spu,
                    item.color,
                  );
                  const previewTitle = `${skuUpper} · ${displaySpu} · ${displayColor} · ${sizeLabel}`;
                  const handleCardKeyDown = (
                    event: KeyboardEvent<HTMLDivElement>,
                  ) => {
                    if (isLocked || event.target !== event.currentTarget) return;
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      toggleTopupSku(skuUpper);
                    }
                  };
                  return (
                    <div
                      key={skuUpper}
                      role="button"
                      tabIndex={isLocked ? -1 : 0}
                      aria-disabled={isLocked}
                      aria-pressed={checked}
                      className={`rw-topup-card${checked ? ' is-checked' : ''}${
                        isLocked ? ' is-disabled' : ''
                      }`}
                      onClick={() => !isLocked && toggleTopupSku(skuUpper)}
                      onKeyDown={handleCardKeyDown}
                      onContextMenu={(event) =>
                        openSkuContextMenu(event, {
                          sku: skuUpper,
                          spu: item.spu,
                          color: item.color,
                          size: item.size,
                          imgUrl,
                          previewTitle,
                        })
                      }
                    >
                      <span className="rw-topup-check">
                        {checked ? (
                          <CheckSquare size={15} />
                        ) : (
                          <Square size={15} />
                        )}
                      </span>
                      <div className="rw-topup-thumb">
                        <WorkflowSkuThumb
                          src={imgUrl}
                          title={previewTitle}
                          onHoverEnter={handleImageMouseEnter}
                          onHoverMove={handleImageMouseMove}
                          onHoverLeave={handleImageMouseLeave}
                          onPreview={openImagePreview}
                        />
                      </div>
                      <div className="rw-topup-info">
                        <div className="rw-topup-head font-mono">
                          <strong>{item.sku}</strong>
                          <span className="rw-topup-gap">
                            {tf('欠 {gap} 双', 'Gap {gap} prs', {
                              gap: formatWorkflowInt(item.gap, locale),
                            })}
                          </span>
                        </div>
                        <div className="rw-topup-sub">
                          {displaySpu} · {displayColor} · {sizeLabel} ·{' '}
                          {tf(
                            '推荐 {factory} {molds}模×{rounds}轮={qty}双',
                            'Rec {factory} {molds}m×{rounds}r={qty} prs',
                            {
                              factory: td(item.recommendedFactory),
                              molds: item.recommendedMolds,
                              rounds: item.recommendedRounds,
                              qty: formatWorkflowInt(item.recommendedQty, locale),
                            },
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </OperationalPanel>
          )}

          {/* 阶段④突出展示：二轮手工加减量编辑器 */}
          {subStep === 4 && (
            <OperationalPanel className="rw-panel rw-adj-panel">
              <div className="rw-panel-subheader">
                <div>
                  <div className="rw-title-with-hint">
                    <h3>
                      {t(
                        '二轮手工加减量调整（自动校验 20 倍数并回写 AO 列）',
                        'Round-2 Manual Adjustments (Auto-Validate Multiples of 20 & Sync Column AO)',
                      )}
                    </h3>
                    <WorkflowFieldHint
                      title={t(
                        '二轮调整表上传与填写格式',
                        'Round-2 Adjustment Formats & Online Pull',
                      )}
                      side="bottom"
                      align="start"
                    >
                      <p>
                        {t(
                          '支持直接在线微调，或下载后改完 Excel 拖入下方上传（自动识别 4 种格式）：',
                          'Edit online below, pull from 02_Molding Bitable, or upload an Excel file (auto-detects 4 formats):',
                        )}
                      </p>
                      <ul className="rw-hint-list">
                        <li>
                          <strong>
                            {t(
                              '在线多维表「02_注塑配码」（在线拉回）',
                              'Online Bitable "02_Molding" (Pull)',
                            )}
                          </strong>
                          {t(
                            '：推荐直接修改 ',
                            ': Edit ',
                          )}
                          <code>{t('下单量(取整20)', 'Order Qty (20)')}</code>
                          {t(' 列，', ' directly, and write business reason in ')}
                          <code>{t('手工调整', 'Manual Adjustment')}</code>
                          {t(' 列填写业务依据（可留空）；若要在 ', ' (optional); to set target qty inline in ')}
                          <code>{t('手工调整', 'Manual Adjustment')}</code>
                          {t(' 列同时指定目标量，请写 ', ', write ')}
                          <code>{'-> 140'}</code>
                          {t('、', ', ')}
                          <code>{t('原因 -> 140', 'reason -> 140')}</code>
                          {t(' 或 ', ' or ')}
                          <code>{t('最终下单量:140', 'Final Qty:140')}</code>
                          {t(
                            '（纯数字不会识别为改量），完成后点击「从注塑配码多维表拉回」。',
                            ' (plain numbers are ignored), then click "Pull from 02_Molding Bitable".',
                          )}
                        </li>
                        <li>
                          <strong>{t('注塑配码清单 (.xlsx)', 'Molding Plan (.xlsx)')}</strong>
                          {t('：改 ', ': Edit ')}
                          <code>{t('下单量(取整20)', 'Order Qty (20)')}</code>
                          {t('（或新增 ', ' in Details (or add ')}
                          <code>{t('最终下单量', 'Final Qty')}</code> /{' '}
                          <code>{t('调整原因', 'Reason')}</code>
                          {t(' 列），或直接填 ', '), or use the ')}
                          <code>{t('手工调整', 'Manual Adjustments')}</code>
                          {t(' 页签（优先级更高）。', ' tab (higher priority).')}
                        </li>
                        <li>
                          <strong>{t('SKU 汇总 (.xlsx)', 'SKU Summary (.xlsx)')}</strong>
                          {t('：改 ', ': Edit ')}
                          <code>{t('下单量(取整20)', 'Order Qty (20)')}</code>
                          {t(
                            '，仅提取与基准量有差异的 SKU，不误伤冷粘行。',
                            ' in SKU Summary; extracts only changed SKUs without touching cold-glue rows.',
                          )}
                        </li>
                        <li>
                          <strong>{t('回填 AO 决策表 (.xlsx)', 'AO Decision Sheet (.xlsx)')}</strong>
                          {t('：改第 41 列 ', ': Edit Col 41 ')}
                          <code>{t('配码后下单量(四国合计)', 'Molded Qty (4-Site Total)')}</code>
                          {t(
                            '（按 SKU 首个非空值读取，无需跨国重复填）。',
                            ' (reads first non-empty value per SKU).',
                          )}
                        </li>
                        <li>
                          <strong>{t('精简调整表 (.xlsx)', 'Compact Sheet (.xlsx)')}</strong>
                          {t('：只需含 ', ': Only needs ')}
                          <code>SKU</code> + <code>{t('最终下单量', 'Final Qty')}</code>
                          {t('（或 ', ' (or ')}
                          <code>{t('二轮确认量', 'Round-2 Qty')}</code> /{' '}
                          <code>{t('调整量', 'Adjusted Qty')}</code>
                          {t('）+ 可选 ', ') + optional ')}
                          <code>{t('调整原因', 'Reason')}</code>
                          {t(' 列。', ' column.')}
                        </li>
                      </ul>
                      <p>
                        {t(
                          '非 20 倍数将自动向上取整 20；改回原配码量会自动移出调整；上传即同步更新 AO 列。',
                          'Non-multiples of 20 auto-round up; restoring original qty removes the override; uploads sync Column AO.',
                        )}
                      </p>
                    </WorkflowFieldHint>
                  </div>
                  <p>
                    {t(
                      '在「02_注塑配码」多维表直接修改「下单量(取整20)」列（或在「手工调整」列写 ',
                      'Edit "Order Qty (20)" directly in 02_Molding Bitable (or write ',
                    )}
                    <code>{t('原因 -> 140', 'reason -> 140')}</code> /{' '}
                    <code>{t('最终下单量:140', 'Final Qty:140')}</code>
                    {t(
                      '），点击右侧「从注塑配码多维表拉回」；也可上传调整后的 Excel。导出 SKU 汇总与领导审核版将采用此处确认量。',
                      ') then click "Pull from 02_Molding Bitable", or upload edited Excel. Downstream SKU summaries and Leader Review use these confirmed quantities.',
                    )}
                  </p>
                </div>
                <div className="rw-toolbar-right">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rw-secondary-btn"
                    disabled={
                      isLocked ||
                      isReadOnly ||
                      bitableTaskActive ||
                      running ||
                      savingAdjustments ||
                      !moldingRun ||
                      !moldingBitableTable
                    }
                    onClick={handlePullMoldingBitable}
                  >
                    {pullingMoldingBitable ? (
                      <LoaderCircle size={13} className="animate-spin" />
                    ) : (
                      <CloudDownload size={13} />
                    )}
                    <span>
                      {t('从注塑配码多维表拉回', 'Pull from 02_Molding Bitable')}
                    </span>
                  </Button>
                  <WorkflowSkuFrostedPicker
                    candidates={pickerCandidates}
                    selectedSkus={selectedAdjustmentSkuSet}
                    onToggleSku={handleToggleAdjustmentSku}
                    disabled={isLocked || bitableTaskActive}
                    onHoverEnter={handleImageMouseEnter}
                    onHoverMove={handleImageMouseMove}
                    onHoverLeave={handleImageMouseLeave}
                    onPreview={openImagePreview}
                  />
                  <Button
                    type="button"
                    size="sm"
                    className="rw-primary-btn"
                    disabled={isLocked || savingAdjustments || bitableTaskActive || running}
                    onClick={handleSaveAdjustments}
                  >
                    {savingAdjustments ? (
                      <LoaderCircle size={13} className="animate-spin" />
                    ) : (
                      <Save size={13} />
                    )}
                    <span>
                      {tf('保存二轮调整 ({count})', 'Save Adjustments ({count})', {
                        count: adjDrafts.length,
                      })}
                    </span>
                  </Button>
                </div>
              </div>

              {deletedEdits.length > 0 && (
                <Alert className="rw-warning-banner">
                  <div className="rw-alert-row rw-alert-row--between">
                    <div className="rw-alert-row">
                      <AlertTriangle
                        size={16}
                        className="rw-alert-icon-warn"
                        aria-hidden="true"
                      />
                      <div>
                        <AlertTitle className="rw-alert-title">
                          {t(
                            '以下调整已在服务端删除，请先核对本地草稿',
                            'The following adjustments were deleted on the server; review your local draft',
                          )}
                        </AlertTitle>
                        <AlertDescription>
                          <p>
                            {t(
                              '确认后将丢弃以下冲突草稿，并保留其他 SKU 的本地修改。',
                              'Confirming discards these conflicting drafts while keeping local edits for other SKUs.',
                            )}
                          </p>
                          <ul className="rw-hint-list">
                            {deletedEdits.map((item) => (
                              <li key={item.sku}>
                                <code>{item.sku}</code> · {item.finalOrderQty20}{' '}
                                {td('双')} ·{' '}
                                {item.reason
                                  ? translateWorkflowDynamicText(item.reason, locale)
                                  : t('未填原因', 'No reason')}
                              </li>
                            ))}
                          </ul>
                        </AlertDescription>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="rw-secondary-btn"
                      disabled={adjustmentBusy}
                      onClick={adoptDeletions}
                    >
                      <span>
                        {t('接受删除并丢弃以上草稿', 'Accept & Discard Conflicts')}
                      </span>
                    </Button>
                  </div>
                </Alert>
              )}
              <div className="rw-adj-upload-bar">
                <div className="rw-fallback-collapse">
                  <button
                    type="button"
                    className="rw-fallback-toggle"
                    onClick={() => setFallbackExcelOpen((v) => !v)}
                  >
                    {fallbackExcelOpen ? (
                      <ChevronDown size={13} />
                    ) : (
                      <ChevronRight size={13} />
                    )}
                    <span>
                      {t(
                        '离线 Excel 二轮调整表导入（兜底，兼容 4 种格式）',
                        'Offline Excel Adjustment Import (Fallback, 4 Formats)',
                      )}
                    </span>
                  </button>
                  {fallbackExcelOpen && (
                    <div
                      {...getAdjRootProps()}
                      className={`rw-dropzone rw-dropzone--compact${
                        isAdjDragActive ? ' is-drag-active' : ''
                      }${isLocked || !moldingRun ? ' is-disabled' : ''}`}
                    >
                      <input {...getAdjInputProps()} />
                      <div className="rw-dropzone-icon">
                        {uploadingAdj ? (
                          <LoaderCircle size={18} className="animate-spin" />
                        ) : (
                          <Upload size={18} />
                        )}
                      </div>
                      <div className="rw-dropzone-copy">
                        <strong>
                          {uploadingAdj
                            ? t(
                                '正在解析二轮调整表并回填 AO 列…',
                                'Parsing adjustment sheet & updating Column AO…',
                              )
                            : t(
                                '拖拽或点击上传二轮调整表 (.xlsx)',
                                'Drop or click to upload adjustment workbook (.xlsx)',
                              )}
                        </strong>
                        <span>
                          {t(
                            '支持导出的注塑配码清单 / SKU汇总 / 回填AO决策表，或含「SKU」「最终下单量」列的精简表',
                            'Supports exported Molding Plan, SKU Summary, AO Decision Sheet, or compact SKU + Final Qty sheets',
                          )}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {uploadAdjResult && (
                  <div className="rw-adj-upload-result">
                    <div className="rw-adj-upload-result-head">
                      <div className="rw-adj-upload-result-meta">
                        <CheckCircle2
                          size={14}
                          className="rw-text-success"
                          aria-hidden="true"
                        />
                        <span className="rw-diag-pill">
                          {translateWorkflowDynamicText(
                            uploadAdjResult.sourceFormatLabel,
                            locale,
                          )}
                        </span>
                        <span className="font-mono">
                          {tf('匹配 {count} 个 SKU', 'Matched {count} SKUs', {
                            count: uploadAdjResult.matchedSkuCount,
                          })}{' '}
                          · {t('变更', 'Changed')}{' '}
                          <strong>{uploadAdjResult.changedCount}</strong>{' '}
                          {t('项', 'items')} · {t('当前生效', 'Active')}{' '}
                          <strong>{uploadAdjResult.appliedAdjustmentCount}</strong>{' '}
                          {t('条', 'rows')}
                        </span>
                        {uploadAdjResult.removedCount > 0 && (
                          <span className="rw-diag-pill font-mono">
                            {tf('恢复原量移出 {count} 项', 'Restored {count} items', {
                              count: uploadAdjResult.removedCount,
                            })}
                          </span>
                        )}
                        {uploadAdjResult.roundedTo20Count > 0 && (
                          <span className="rw-severity-pill is-warning font-mono">
                            {tf('已自动取整20：{count} 项', 'Auto-rounded to 20: {count}', {
                              count: uploadAdjResult.roundedTo20Count,
                            })}
                          </span>
                        )}
                        {uploadAdjResult.unmatchedRows.length > 0 && (
                          <span className="rw-severity-pill is-blocking font-mono">
                            {tf('未匹配/异常 {count} 行', 'Unmatched/Error: {count}', {
                              count: uploadAdjResult.unmatchedRows.length,
                            })}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="rw-adj-upload-close"
                        aria-label={t('关闭导入结果提示', 'Close import summary')}
                        onClick={() => setUploadAdjResult(null)}
                      >
                        <X size={13} />
                      </button>
                    </div>
                    {uploadAdjResult.unmatchedRows.length > 0 && (
                      <div className="rw-adj-upload-unmatched font-mono">
                        {uploadAdjResult.unmatchedRows
                          .slice(0, 5)
                          .map((item, idx) => (
                            <span
                              key={`${item.sheetName}_${item.rowNumber}_${idx}`}
                            >
                              {tf(
                                '[{sheet} 第 {row} 行]',
                                '[{sheet} Row {row}]',
                                { sheet: item.sheetName, row: item.rowNumber },
                              )}{' '}
                              {item.sku}：{translateWorkflowDynamicText(item.reason, locale)}
                            </span>
                          ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {adjDrafts.length === 0 ? (
                <div className="rw-adj-empty">
                  {t(
                    '暂无手工调整项；可通过选择器加入、在下方「配码明细」点击「调整」或展开离线 Excel 导入。',
                    'No manual adjustments yet. Use the picker above, click "Adjust" in Details below, or import an Excel file.',
                  )}
                </div>
              ) : (
                <div className="rw-subtable-wrap">
                  <table className="rw-table rw-table--compact">
                    <thead>
                      <tr>
                        <th className="text-center">{t('图片', 'Image')}</th>
                        <th>SKU</th>
                        <th>{t('款号 / 色码', 'Style / Color · Size')}</th>
                        <th className="text-right">{t('原20取整量', 'Original Qty (20s)')}</th>
                        <th className="text-right">{t('二轮确认量 (20倍数)', 'Round-2 Qty (20s)')}</th>
                        <th className="text-right">{t('变化', 'Delta')}</th>
                        <th>{t('调整原因', 'Reason')}</th>
                        <th className="text-center">{t('操作', 'Action')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {adjDrafts.map((adj) => {
                        const skuUpper = adj.sku.toUpperCase();
                        const detail = detailBySku.get(skuUpper);
                        const meta = skuMetaLookup.get(skuUpper);
                        const origQty =
                          detail?.orderQty20 ?? ceilTo20(meta?.demand ?? 0);
                        const delta = adj.finalOrderQty20 - origQty;
                        const notMult20 =
                          adj.finalOrderQty20 > 0 &&
                          adj.finalOrderQty20 % 20 !== 0;
                        const displaySpu = detail
                          ? detail.spu
                          : meta
                            ? formatDisplayStyleCode(meta.spu)
                            : '';
                        const colorVal = detail?.color ?? meta?.color ?? '';
                        const displayColor = td(colorVal);
                        const sizeVal = detail?.size ?? meta?.size ?? '';
                        const sizeLabel = td(formatWorkflowSizeLabel(sizeVal));
                        const imgUrl = imageResolver.resolveImageUrl(
                          skuUpper,
                          detail?.spu ?? meta?.spu,
                          colorVal,
                        );
                        const previewTitle = [
                          skuUpper,
                          displaySpu,
                          displayColor,
                          sizeLabel,
                        ]
                          .filter(Boolean)
                          .join(' · ');

                        return (
                          <tr
                            key={skuUpper}
                            onContextMenu={(event) =>
                              openSkuContextMenu(event, {
                                sku: skuUpper,
                                spu: detail?.spu ?? meta?.spu ?? displaySpu,
                                color: colorVal,
                                size: sizeVal,
                                imgUrl,
                                previewTitle: previewTitle || skuUpper,
                              })
                            }
                          >
                            <td className="text-center">
                              <WorkflowSkuThumb
                                src={imgUrl}
                                title={previewTitle || skuUpper}
                                onHoverEnter={handleImageMouseEnter}
                                onHoverMove={handleImageMouseMove}
                                onHoverLeave={handleImageMouseLeave}
                                onPreview={openImagePreview}
                              />
                            </td>
                            <td className="font-mono">
                              <CopyableCode
                                code={skuUpper}
                                label="SKU"
                                inline
                                iconSize={10}
                              />
                            </td>
                            <td>
                              {detail || meta
                                ? `${displaySpu} · ${displayColor} · ${sizeLabel}`
                                : '—'}
                            </td>
                            <td className="text-right font-mono">
                              {formatWorkflowInt(origQty, locale)}
                            </td>
                            <td className="text-right">
                              <div className="rw-qty-stepper-wrap">
                                <button
                                  type="button"
                                  className="rw-step-btn font-mono"
                                  disabled={isLocked || savingAdjustments}
                                  onClick={() =>
                                    handleUpdateAdjustment(skuUpper, {
                                      finalOrderQty20: Math.max(
                                        0,
                                        adj.finalOrderQty20 - 20,
                                      ),
                                    })
                                  }
                                >
                                  -20
                                </button>
                                <input
                                  type="number"
                                  min={0}
                                  step={20}
                                  className={`rw-inline-number font-mono${
                                    notMult20 ? ' is-invalid' : ''
                                  }`}
                                  value={adj.finalOrderQty20}
                                  disabled={isLocked || savingAdjustments}
                                  onChange={(event) =>
                                    handleUpdateAdjustment(skuUpper, {
                                      finalOrderQty20: Math.max(
                                        0,
                                        Number.parseInt(
                                          event.target.value || '0',
                                          10,
                                        ) || 0,
                                      ),
                                    })
                                  }
                                />
                                <button
                                  type="button"
                                  className="rw-step-btn font-mono"
                                  disabled={isLocked || savingAdjustments}
                                  onClick={() =>
                                    handleUpdateAdjustment(skuUpper, {
                                      finalOrderQty20:
                                        adj.finalOrderQty20 + 20,
                                    })
                                  }
                                >
                                  +20
                                </button>
                                {notMult20 && (
                                  <button
                                    type="button"
                                    className="rw-snap20-btn"
                                    disabled={isLocked || savingAdjustments}
                                    onClick={() =>
                                      handleUpdateAdjustment(skuUpper, {
                                        finalOrderQty20: ceilTo20(
                                          adj.finalOrderQty20,
                                        ),
                                      })
                                    }
                                  >
                                    {t('按20取整', 'Snap 20')}
                                  </button>
                                )}
                              </div>
                            </td>
                            <td
                              className={`text-right font-mono ${
                                delta > 0
                                  ? 'rw-text-success'
                                  : delta < 0
                                    ? 'rw-text-destructive'
                                    : ''
                              }`}
                            >
                              {delta > 0 ? `+${delta}` : delta}
                            </td>
                            <td>
                              <input
                                type="text"
                                className="rw-inline-text"
                                value={adj.reason}
                                disabled={isLocked || savingAdjustments}
                                placeholder={t('填写调整原因...', 'Enter reason...')}
                                onChange={(event) =>
                                  handleUpdateAdjustment(skuUpper, {
                                    reason: event.target.value,
                                  })
                                }
                              />
                            </td>
                            <td className="text-center">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="rw-icon-btn-sm"
                                disabled={isLocked || savingAdjustments}
                                aria-label={tf('移除 {sku} 调整', 'Remove {sku} adjustment', {
                                  sku: skuUpper,
                                })}
                                onClick={() => handleRemoveAdjustment(skuUpper)}
                              >
                                <Trash2 size={13} />
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </OperationalPanel>
          )}

          {/* 7 页签全量预览 */}
          <Tabs.Root
            value={activeTab}
            onValueChange={(val) => setActiveTab(val as MoldingTabKey)}
            className="rw-tabs-root"
          >
            <Tabs.List
              className="rw-tabs-list"
              aria-label={t('注塑配码 7 页签预览', 'Molding 7-Tab Preview')}
            >
              <Tabs.Trigger value="summary" className="rw-tab-trigger">
                {t('配码汇总', 'Group Summary')}
                <span className="rw-tab-count font-mono">
                  {moldingRun.summary.length}
                </span>
              </Tabs.Trigger>
              <Tabs.Trigger value="details" className="rw-tab-trigger">
                {t('配码明细', 'SKU Details')}
                <span className="rw-tab-count font-mono">
                  {moldingRun.details.length}
                </span>
              </Tabs.Trigger>
              <Tabs.Trigger value="unmatched" className="rw-tab-trigger">
                {t('未配码', 'Unmatched')}
                <span className="rw-tab-count font-mono">
                  {moldingRun.unmatched.length}
                </span>
              </Tabs.Trigger>
              <Tabs.Trigger value="ruleNotes" className="rw-tab-trigger">
                {t('口径说明', 'Rule Notes')}
                <span className="rw-tab-count font-mono">
                  {moldingRun.ruleNotes.length}
                </span>
              </Tabs.Trigger>
              <Tabs.Trigger value="pullLogs" className="rw-tab-trigger">
                {t('拉码记录', 'Size Pulls')}
                <span className="rw-tab-count font-mono">
                  {moldingRun.pullLogs.length}
                </span>
              </Tabs.Trigger>
              <Tabs.Trigger value="rebalanceLogs" className="rw-tab-trigger">
                {t('超产调剂', 'Rebalance Logs')}
                <span className="rw-tab-count font-mono">
                  {moldingRun.rebalanceLogs.length}
                </span>
              </Tabs.Trigger>
              <Tabs.Trigger
                value="manualAdjustments"
                className="rw-tab-trigger"
              >
                {t('手工调整', 'Manual Adjustments')}
                <span className="rw-tab-count font-mono">
                  {moldingRun.manualAdjustments.length}
                </span>
              </Tabs.Trigger>
            </Tabs.List>

            {/* 1. 配码汇总 */}
            <Tabs.Content value="summary" className="rw-tab-content">
              <OperationalPanel className="rw-panel">
                <div className="rw-subtable-scroll">
                  <table className="rw-table rw-table--compact">
                    <thead>
                      <tr>
                        <th className="text-center">{t('序号', '#')}</th>
                        <th className="text-center">{t('图片', 'Image')}</th>
                        <th>{t('款号', 'Style')}</th>
                        <th>{t('并组 / 颜色', 'Group / Color')}</th>
                        <th>{t('工厂', 'Plant')}</th>
                        <th>{t('模位组合', 'Mold Combo')}</th>
                        <th className="text-right">{t('模数', 'Molds')}</th>
                        <th className="text-right">{t('轮次', 'Rounds')}</th>
                        <th className="text-right">{t('需求', 'Demand')}</th>
                        <th className="text-right">{t('产出', 'Output')}</th>
                        <th className="text-right">{t('差额', 'Diff')}</th>
                        <th>{t('涉及国家', 'Sites')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moldingRun.summary.length === 0 ? (
                        <tr>
                          <td colSpan={12} className="rw-table-empty">
                            {t('暂无配码成组结果', 'No grouped molding results')}
                          </td>
                        </tr>
                      ) : (
                        moldingRun.summary.map((row) => {
                          const imgUrl = imageResolver.resolveImageUrl(
                            undefined,
                            row.spu,
                            row.color,
                          );
                          const displayColor = td(row.color);
                          const previewTitle = `${row.spu} · ${displayColor}`;
                          const moldComboText = translateWorkflowDynamicText(
                            row.moldCombo,
                            locale,
                          );
                          return (
                            <tr
                              key={`${row.seq}_${row.groupKey}_${row.groupNo}`}
                              onContextMenu={(event) =>
                                openSpuContextMenu(event, {
                                  spu: row.spu,
                                  color: row.color,
                                  imgUrl,
                                  previewTitle,
                                  extraCopyItems: row.moldCombo
                                    ? [
                                        {
                                          key: 'copy-mold-combo',
                                          label: tf(
                                            '复制模位组合 ({combo})',
                                            'Copy Mold Combo ({combo})',
                                            { combo: moldComboText },
                                          ),
                                          value: row.moldCombo,
                                        },
                                      ]
                                    : undefined,
                                })
                              }
                            >
                              <td className="text-center font-mono">{row.seq}</td>
                              <td className="text-center">
                                <WorkflowSkuThumb
                                  src={imgUrl}
                                  title={previewTitle}
                                  onHoverEnter={handleImageMouseEnter}
                                  onHoverMove={handleImageMouseMove}
                                  onHoverLeave={handleImageMouseLeave}
                                  onPreview={openImagePreview}
                                />
                              </td>
                              <td className="font-mono">
                                {row.spu}
                                {row.isTopup && (
                                  <span className="rw-tag-topup">
                                    {t('补欠产', 'Top-Up')}
                                  </span>
                                )}
                              </td>
                              <td>{displayColor}</td>
                              <td>{td(row.factory)}</td>
                              <td className="font-mono">{moldComboText}</td>
                              <td className="text-right font-mono">
                                {row.moldCount}
                              </td>
                              <td className="text-right font-mono">
                                {row.rounds}
                              </td>
                              <td className="text-right font-mono">
                                {formatWorkflowInt(row.demand, locale)}
                              </td>
                              <td className="text-right font-mono">
                                {formatWorkflowInt(row.output, locale)}
                              </td>
                              <td
                                className={`text-right font-mono ${
                                  row.diff < 0
                                    ? 'rw-text-destructive'
                                    : row.diff > 0
                                      ? 'rw-text-success'
                                      : ''
                                }`}
                              >
                                {row.diff > 0 ? `+${row.diff}` : row.diff}
                              </td>
                              <td>
                                {row.countryNames
                                  ? translateWorkflowDynamicText(
                                      row.countryNames,
                                      locale,
                                    )
                                  : '—'}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </OperationalPanel>
            </Tabs.Content>

            {/* 2. 配码明细（含图 + 虚拟滚动） */}
            <Tabs.Content value="details" className="rw-tab-content">
              <OperationalPanel className="rw-panel">
                <div
                  ref={setDetailsScrollNode}
                  className="rw-virtual-scroll"
                  onScroll={clearImageHover}
                >
                  <table className="rw-table rw-table--molding-details">
                    <colgroup>
                      <col className="rw-col-thumb" />
                      <col className="rw-col-sku" />
                      <col className="rw-col-spu" />
                      <col className="rw-col-color" />
                      <col className="rw-col-size" />
                      <col className="rw-col-factory" />
                      <col className="rw-col-num" />
                      <col className="rw-col-num" />
                      <col className="rw-col-num" />
                      <col className="rw-col-num" />
                      <col className="rw-col-num" />
                      <col className="rw-col-qty" />
                      <col className="rw-col-inline-btn" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th className="text-center">{t('图片', 'Image')}</th>
                        <th>SKU</th>
                        <th>{t('款号', 'Style')}</th>
                        <th>{t('颜色', 'Color')}</th>
                        <th>{t('尺码', 'Size')}</th>
                        <th>{t('工厂', 'Plant')}</th>
                        <th className="text-right">{t('需求', 'Demand')}</th>
                        <th className="text-right">{t('总模', 'Molds')}</th>
                        <th className="text-center">{t('轮次', 'Rounds')}</th>
                        <th className="text-right">{t('总产出', 'Output')}</th>
                        <th className="text-right">{t('差额', 'Diff')}</th>
                        <th className="text-right">{t('20取整量', 'Qty (20s)')}</th>
                        <th className="text-center">{t('操作', 'Action')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailsList.length === 0 ? (
                        <tr>
                          <td colSpan={13} className="rw-table-empty">
                            {t('暂无配码明细', 'No molding details')}
                          </td>
                        </tr>
                      ) : (
                        <>
                          {detailPadTop > 0 && (
                            <tr aria-hidden="true" className="rw-virtual-spacer">
                              <td
                                colSpan={13}
                                style={{ height: `${detailPadTop}px` }}
                              />
                            </tr>
                          )}
                          {detailVirtualItems.map((virtualRow) => {
                            const item = detailsList[virtualRow.index];
                            if (!item) return null;
                            const imgUrl = imageResolver.resolveImageUrl(
                              item.sku,
                              item.spu,
                              item.color,
                            );
                            const displayColor = td(item.color);
                            const sizeLabel = td(formatWorkflowSizeLabel(item.size));
                            const previewTitle = `${item.sku} · ${displayColor} · ${sizeLabel}`;
                            return (
                              <tr
                                key={item.sku}
                                className="rw-virtual-row"
                                onContextMenu={(event) =>
                                  openSkuContextMenu(event, {
                                    sku: item.sku,
                                    spu: item.spu,
                                    color: item.color,
                                    size: item.size,
                                    imgUrl,
                                    previewTitle,
                                  })
                                }
                              >
                                <td className="text-center">
                                  <WorkflowSkuThumb
                                    src={imgUrl}
                                    title={previewTitle}
                                    onHoverEnter={handleImageMouseEnter}
                                    onHoverMove={handleImageMouseMove}
                                    onHoverLeave={handleImageMouseLeave}
                                    onPreview={openImagePreview}
                                  />
                                </td>
                                <td className="font-mono">
                                  <CopyableCode
                                    code={item.sku}
                                    label="SKU"
                                    inline
                                    iconSize={10}
                                  />
                                </td>
                                <td className="font-mono">{item.spu}</td>
                                <td className="rw-cell-ellipsis">
                                  {displayColor}
                                </td>
                                <td className="font-mono">{sizeLabel}</td>
                                <td>
                                  {translateWorkflowDynamicText(
                                    item.factories,
                                    locale,
                                  )}
                                </td>
                                <td className="text-right font-mono">
                                  {formatWorkflowInt(item.demand, locale)}
                                </td>
                                <td className="text-right font-mono">
                                  {item.totalMolds}
                                </td>
                                <td className="text-center font-mono">
                                  {item.roundsDisplay}
                                </td>
                                <td className="text-right font-mono">
                                  {formatWorkflowInt(item.totalOutput, locale)}
                                </td>
                                <td
                                  className={`text-right font-mono ${
                                    item.diff < 0
                                      ? 'rw-text-destructive'
                                      : item.diff > 0
                                        ? 'rw-text-success'
                                        : ''
                                  }`}
                                >
                                  {item.diff > 0 ? `+${item.diff}` : item.diff}
                                </td>
                                <td className="text-right font-mono rw-qty-highlight">
                                  {formatWorkflowInt(item.orderQty20, locale)}
                                </td>
                                <td className="text-center">
                                  <button
                                    type="button"
                                    className="rw-inline-action-btn"
                                    disabled={isLocked || savingAdjustments}
                                    onClick={() => {
                                      handleAddAdjustmentSku(item.sku);
                                      onGoToStage4();
                                    }}
                                  >
                                    <Plus size={11} /> {t('调整', 'Adjust')}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                          {detailPadBottom > 0 && (
                            <tr aria-hidden="true" className="rw-virtual-spacer">
                              <td
                                colSpan={13}
                                style={{ height: `${detailPadBottom}px` }}
                              />
                            </tr>
                          )}
                        </>
                      )}
                    </tbody>
                  </table>
                </div>
              </OperationalPanel>
            </Tabs.Content>

            {/* 3. 未配码 */}
            <Tabs.Content value="unmatched" className="rw-tab-content">
              <OperationalPanel className="rw-panel">
                <div className="rw-subtable-scroll">
                  <table className="rw-table rw-table--compact">
                    <thead>
                      <tr>
                        <th className="text-center">{t('图片', 'Image')}</th>
                        <th>SKU</th>
                        <th>{t('款号', 'Style')}</th>
                        <th>{t('颜色', 'Color')}</th>
                        <th>{t('尺码', 'Size')}</th>
                        <th className="text-right">{t('需求', 'Demand')}</th>
                        <th>{t('未配码原因', 'Unmatched Reason')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moldingRun.unmatched.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="rw-table-empty">
                            {t(
                              '全部注塑 SKU 均已配码成功',
                              'All molded SKUs matched successfully',
                            )}
                          </td>
                        </tr>
                      ) : (
                        moldingRun.unmatched.map((u) => {
                          const displayColor = td(u.color);
                          const sizeLabel = td(formatWorkflowSizeLabel(u.size));
                          const imgUrl = imageResolver.resolveImageUrl(
                            u.sku,
                            u.spu,
                            u.color,
                          );
                          const previewTitle = `${u.sku} · ${displayColor} · ${sizeLabel}`;
                          return (
                            <tr
                              key={u.sku}
                              onContextMenu={(event) =>
                                openSkuContextMenu(event, {
                                  sku: u.sku,
                                  spu: u.spu,
                                  color: u.color,
                                  size: u.size,
                                  imgUrl,
                                  previewTitle,
                                  extraCopyItems: u.reason
                                    ? [
                                        {
                                          key: 'copy-unmatched-reason',
                                          label: t(
                                            '复制未配码原因',
                                            'Copy Unmatched Reason',
                                          ),
                                          value: u.reason,
                                        },
                                      ]
                                    : undefined,
                                })
                              }
                            >
                              <td className="text-center">
                                <WorkflowSkuThumb
                                  src={imgUrl}
                                  title={previewTitle}
                                  onHoverEnter={handleImageMouseEnter}
                                  onHoverMove={handleImageMouseMove}
                                  onHoverLeave={handleImageMouseLeave}
                                  onPreview={openImagePreview}
                                />
                              </td>
                              <td className="font-mono">{u.sku}</td>
                              <td className="font-mono">{u.spu}</td>
                              <td>{displayColor}</td>
                              <td className="font-mono">{sizeLabel}</td>
                              <td className="text-right font-mono">
                                {formatWorkflowInt(u.demand, locale)}
                              </td>
                              <td className="rw-note-text">
                                {translateWorkflowDynamicText(u.reason, locale)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </OperationalPanel>
            </Tabs.Content>

            {/* 4. 口径说明 */}
            <Tabs.Content value="ruleNotes" className="rw-tab-content">
              <OperationalPanel className="rw-panel">
                <div className="rw-subtable-scroll">
                  <table className="rw-table rw-table--compact">
                    <thead>
                      <tr>
                        <th>{t('规则键', 'Rule Key')}</th>
                        <th>{t('配码规则说明', 'Rule Description')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moldingRun.ruleNotes.length === 0 ? (
                        <tr>
                          <td colSpan={2} className="rw-table-empty">
                            {t('暂无规则口径说明', 'No rule notes')}
                          </td>
                        </tr>
                      ) : (
                        moldingRun.ruleNotes.map((note, idx) => (
                          <tr key={`${note.key}_${idx}`}>
                            <td className="font-mono">
                              {translateWorkflowDynamicText(note.key, locale)}
                            </td>
                            <td>
                              {translateWorkflowDynamicText(
                                note.description,
                                locale,
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </OperationalPanel>
            </Tabs.Content>

            {/* 5. 拉码记录 */}
            <Tabs.Content value="pullLogs" className="rw-tab-content">
              <OperationalPanel className="rw-panel">
                <div className="rw-subtable-scroll">
                  <table className="rw-table rw-table--compact">
                    <thead>
                      <tr>
                        <th className="text-center">{t('图片', 'Image')}</th>
                        <th>{t('款号', 'Style')}</th>
                        <th>{t('颜色', 'Color')}</th>
                        <th>SKU</th>
                        <th>{t('尺码', 'Size')}</th>
                        <th>{t('工厂', 'Plant')}</th>
                        <th className="text-right">{t('拉码补充', 'Pulled Qty')}</th>
                        <th>{t('原因', 'Reason')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moldingRun.pullLogs.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="rw-table-empty">
                            {t(
                              '本次配码未触发自动拉码',
                              'No auto size-pull triggered in this run',
                            )}
                          </td>
                        </tr>
                      ) : (
                        moldingRun.pullLogs.map((log, idx) => {
                          const displayColor = td(log.color);
                          const sizeLabel = td(formatWorkflowSizeLabel(log.size));
                          const imgUrl = imageResolver.resolveImageUrl(
                            log.sku,
                            log.spu,
                            log.color,
                          );
                          const previewTitle = `${log.sku} · ${displayColor} · ${sizeLabel}`;
                          return (
                            <tr
                              key={`${log.sku}_${idx}`}
                              onContextMenu={(event) =>
                                openSkuContextMenu(event, {
                                  sku: log.sku,
                                  spu: log.spu,
                                  color: log.color,
                                  size: log.size,
                                  imgUrl,
                                  previewTitle,
                                })
                              }
                            >
                              <td className="text-center">
                                <WorkflowSkuThumb
                                  src={imgUrl}
                                  title={previewTitle}
                                  onHoverEnter={handleImageMouseEnter}
                                  onHoverMove={handleImageMouseMove}
                                  onHoverLeave={handleImageMouseLeave}
                                  onPreview={openImagePreview}
                                />
                              </td>
                              <td className="font-mono">{log.spu}</td>
                              <td>{displayColor}</td>
                              <td className="font-mono">{log.sku}</td>
                              <td className="font-mono">{sizeLabel}</td>
                              <td>{td(log.factory)}</td>
                              <td className="text-right font-mono">
                                +{formatWorkflowInt(log.qty, locale)}
                              </td>
                              <td>
                                {translateWorkflowDynamicText(log.reason, locale)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </OperationalPanel>
            </Tabs.Content>

            {/* 6. 超产调剂 */}
            <Tabs.Content value="rebalanceLogs" className="rw-tab-content">
              <OperationalPanel className="rw-panel">
                <div className="rw-subtable-scroll">
                  <table className="rw-table rw-table--compact">
                    <thead>
                      <tr>
                        <th className="text-center">{t('图片', 'Image')}</th>
                        <th>{t('款号', 'Style')}</th>
                        <th>{t('颜色', 'Color')}</th>
                        <th>{t('工厂 / 组', 'Plant / Group')}</th>
                        <th>{t('让渡尺码', 'Donor Size')}</th>
                        <th>{t('补入尺码', 'Recipient Size')}</th>
                        <th className="text-right">{t('调剂双数', 'Transfer Qty')}</th>
                        <th>{t('说明', 'Note')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moldingRun.rebalanceLogs.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="rw-table-empty">
                            {t(
                              '本次配码未发生超产调剂',
                              'No overproduction rebalancing occurred in this run',
                            )}
                          </td>
                        </tr>
                      ) : (
                        moldingRun.rebalanceLogs.map((log, idx) => {
                          const displayColor = td(log.color);
                          const imgUrl = imageResolver.resolveImageUrl(
                            log.fromSku || log.toSku,
                            log.spu,
                            log.color,
                          );
                          const previewTitle = `${log.spu} · ${displayColor}`;
                          return (
                            <tr
                              key={`${log.fromSku}_${log.toSize}_${idx}`}
                              onContextMenu={(event) =>
                                openSpuContextMenu(event, {
                                  spu: log.spu,
                                  color: log.color,
                                  sku: log.toSku || log.fromSku || undefined,
                                  imgUrl,
                                  previewTitle,
                                  extraCopyItems: [
                                    ...(log.fromSku
                                      ? [
                                          {
                                            key: 'copy-from-sku',
                                            label: tf(
                                              '复制让渡 SKU ({sku})',
                                              'Copy Donor SKU ({sku})',
                                              { sku: log.fromSku },
                                            ),
                                            value: log.fromSku,
                                          },
                                        ]
                                      : []),
                                    ...(log.toSku
                                      ? [
                                          {
                                            key: 'copy-to-sku',
                                            label: tf(
                                              '复制补入 SKU ({sku})',
                                              'Copy Recipient SKU ({sku})',
                                              { sku: log.toSku },
                                            ),
                                            value: log.toSku,
                                          },
                                        ]
                                      : []),
                                  ],
                                })
                              }
                            >
                              <td className="text-center">
                                <WorkflowSkuThumb
                                  src={imgUrl}
                                  title={previewTitle}
                                  onHoverEnter={handleImageMouseEnter}
                                  onHoverMove={handleImageMouseMove}
                                  onHoverLeave={handleImageMouseLeave}
                                  onPreview={openImagePreview}
                                />
                              </td>
                              <td className="font-mono">{log.spu}</td>
                              <td>{displayColor}</td>
                              <td>
                                {td(log.factory)} ·{' '}
                                {tf('组{no}', 'Group {no}', { no: log.groupNo })}
                              </td>
                              <td className="font-mono">
                                {td(formatWorkflowSizeLabel(log.fromSize))} (
                                {log.fromSku})
                              </td>
                              <td className="font-mono">
                                {td(formatWorkflowSizeLabel(log.toSize))}{' '}
                                {log.toSku ? `(${log.toSku})` : ''}
                              </td>
                              <td className="text-right font-mono">
                                {formatWorkflowInt(log.transferQty, locale)}
                              </td>
                              <td>
                                {translateWorkflowDynamicText(log.reason, locale)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </OperationalPanel>
            </Tabs.Content>

            {/* 7. 手工调整记录 */}
            <Tabs.Content value="manualAdjustments" className="rw-tab-content">
              <OperationalPanel className="rw-panel">
                <div className="rw-subtable-scroll">
                  <table className="rw-table rw-table--compact">
                    <thead>
                      <tr>
                        <th className="text-center">{t('图片', 'Image')}</th>
                        <th>SKU</th>
                        <th>{t('款号', 'Style')}</th>
                        <th>{t('颜色', 'Color')}</th>
                        <th>{t('尺码', 'Size')}</th>
                        <th className="text-right">{t('原需求', 'Orig Demand')}</th>
                        <th className="text-right">{t('原20取整量', 'Orig Qty (20s)')}</th>
                        <th className="text-right">{t('二轮确认量', 'Round-2 Qty')}</th>
                        <th className="text-right">{t('差额', 'Diff')}</th>
                        <th>{t('原因', 'Reason')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moldingRun.manualAdjustments.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="rw-table-empty">
                            {t(
                              '暂无已保存的二轮手工调整记录',
                              'No saved round-2 manual adjustments',
                            )}
                          </td>
                        </tr>
                      ) : (
                        moldingRun.manualAdjustments.map((adj) => {
                          const displayColor = td(adj.color);
                          const sizeLabel = td(formatWorkflowSizeLabel(adj.size));
                          const imgUrl = imageResolver.resolveImageUrl(
                            adj.sku,
                            adj.spu,
                            adj.color,
                          );
                          const previewTitle = `${adj.sku} · ${displayColor} · ${sizeLabel}`;
                          return (
                            <tr
                              key={adj.sku}
                              onContextMenu={(event) =>
                                openSkuContextMenu(event, {
                                  sku: adj.sku,
                                  spu: adj.spu,
                                  color: adj.color,
                                  size: adj.size,
                                  imgUrl,
                                  previewTitle,
                                })
                              }
                            >
                              <td className="text-center">
                                <WorkflowSkuThumb
                                  src={imgUrl}
                                  title={previewTitle}
                                  onHoverEnter={handleImageMouseEnter}
                                  onHoverMove={handleImageMouseMove}
                                  onHoverLeave={handleImageMouseLeave}
                                  onPreview={openImagePreview}
                                />
                              </td>
                              <td className="font-mono">{adj.sku}</td>
                              <td className="font-mono">{adj.spu}</td>
                              <td>{displayColor}</td>
                              <td className="font-mono">{sizeLabel}</td>
                              <td className="text-right font-mono">
                                {formatWorkflowInt(adj.demand, locale)}
                              </td>
                              <td className="text-right font-mono">
                                {formatWorkflowInt(adj.originalOrderQty20, locale)}
                              </td>
                              <td className="text-right font-mono rw-qty-highlight">
                                {formatWorkflowInt(adj.finalOrderQty20, locale)}
                              </td>
                              <td
                                className={`text-right font-mono ${
                                  adj.delta > 0
                                    ? 'rw-text-success'
                                    : adj.delta < 0
                                      ? 'rw-text-destructive'
                                      : ''
                                }`}
                              >
                                {adj.delta > 0 ? `+${adj.delta}` : adj.delta}
                              </td>
                              <td>
                                {adj.reason
                                  ? translateWorkflowDynamicText(
                                      adj.reason,
                                      locale,
                                    )
                                  : '—'}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </OperationalPanel>
            </Tabs.Content>
          </Tabs.Root>
        </>
      )}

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

export default Stage34MoldingPanel;
