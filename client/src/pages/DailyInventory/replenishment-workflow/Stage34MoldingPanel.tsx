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
  const localWriteLock = useStageWriteLock('阶段④正在保存二轮调整，请等待保存完成后再刷新。');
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
          ? `注塑配码完成（已纳入 ${targets.length} 个补欠产批 SKU）`
          : '注塑配码引擎计算完成，已回填第 41 列 AO',
      );
      await onDataUpdated();
    } catch (error) {
      toast.error(extractWorkflowErrorMessage(error, '运行注塑配码失败'));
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
        toast.info(`${upper} 已在二轮调整列表中`);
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
          reason: '二轮人工微调',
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
        `有 ${invalid20Count} 项二轮调整数量不是 20 的倍数，请先点击「按20取整」修正`,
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
        toast.warning(res.bitableSync.message ?? '二轮调整已保存，但自动同步在线多维表失败。');
      } else if (res.bitableSync.status === 'synced') {
        toast.success('二轮手工调整已保存，并已同步更新第 41 列 AO 及活跃在线多维表');
      } else {
        toast.success('二轮手工调整已保存，并已更新第 41 列 AO');
      }
      await onDataUpdated();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(error, '保存二轮手工调整失败'),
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
        toast.info('当前批次已封存归档，不可覆盖上传');
        return;
      }
      if (!moldingRun) {
        toast.info('请先运行注塑配码后再上传二轮调整表');
        return;
      }
      const file = acceptedFiles[0];
      if (!file) return;
      if (!activeWriteLock.acquire()) return;
      setUploadingAdj(true);
      try {
        const res = await uploadMoldingAdjustmentsExcel(batch.id, file);
        setUploadAdjResult(res.uploadSummary);
        const message =
          `已按「${res.uploadSummary.sourceFormatLabel}」导入：变更 ${res.uploadSummary.changedCount} 项，当前共 ${res.uploadSummary.appliedAdjustmentCount} 条二轮调整并已回填 AO 列` +
          (res.bitableSync.status === 'synced'
            ? '，并已同步活跃在线多维表'
            : '');
        if (res.bitableSync.status === 'failed') {
          toast.warning(`${message}，但自动同步在线多维表失败。`);
        } else {
          toast.success(message);
        }
        await onDataUpdated();
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(error, '解析二轮调整表失败'),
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
      toast.success(`已导出：${filename}`);
    } catch (error) {
      toast.error(extractWorkflowErrorMessage(error, '导出文件失败'));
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
      toast.info('请先运行注塑配码后再同步至多维表');
      return;
    }
    if (!activeWriteLock.acquire()) return;
    setSyncingBitable(true);
    try {
      await publishMoldingSummaryBitable(batch.id);
      toast.success(
        '已将 AO 列回写到 01_决策表，并刷新「02_注塑配码」与「03_SKU汇总」',
      );
      await onDataUpdated();
    } catch (error) {
      toast.error(extractWorkflowErrorMessage(error, '同步多维表失败'));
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
      toast.info('请先运行注塑配码后再拉取二轮调整');
      return;
    }
    if (!moldingBitableTable) {
      toast.info('请先同步生成「02_注塑配码」多维表');
      return;
    }
    if (!activeWriteLock.acquire()) return;
    setPullingMoldingBitable(true);
    try {
      const result = await pullMoldingAdjustmentsBitable(batch.id);
      toast.success(
        result.changedCount > 0
          ? `已从「02_注塑配码」拉回 ${result.changedCount} 项二轮调整，并回写 AO 列`
          : '「02_注塑配码」没有新的二轮调整',
      );
      await onDataUpdated();
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(error, '从注塑配码多维表拉取失败'),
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
          label: `在配码规则库中查看 (${skuUpper})`,
          desc: '核查或修改三厂模位、并组键与固定模位',
          icon: Settings2,
          iconColor: 'text-primary',
          onSelect: () => onOpenRulesDrawer(skuUpper),
        },
        ...(displaySpu
          ? [
              {
                key: 'open-rules-spu',
                label: `在配码规则库中查看同款 (${displaySpu})`,
                icon: Search,
                iconColor: 'text-indigo-500',
                onSelect: () => onOpenRulesDrawer(displaySpu),
              },
            ]
          : []),
        {
          key: 'toggle-adjustment',
          label: isInAdj ? '从二轮手工调整移出' : '加入二轮手工调整',
          desc: isInAdj
            ? '移出二轮微调清单并恢复原配码量'
            : '进入阶段④微调最终下单量（20倍数）',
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
                label: isTopupChecked ? '取消勾选补欠产批' : '勾选纳入补欠产批',
                desc: '重跑注塑配码时纳入 1~3 模补欠产',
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
                label: '预览商品大图',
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
                  label: `在配码规则库中查看 (${displaySpu})`,
                  desc: '查看该款各色码模具上限与并组配置',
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
                  label: '预览商品大图',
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
    [clearImageHover, onOpenRulesDrawer, openImagePreview],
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
                  注塑配码规则库为空，无法匹配鞋底模具上限
                </AlertTitle>
                <AlertDescription>
                  请先打开配码规则库抽屉，尝试从云端同步或上传{' '}
                  <code>补货规则-注塑配码.xlsx</code> 后再运行配码。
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
              <span>打开配码规则库</span>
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
                {moldingRun ? '重跑注塑配码' : '运行注塑配码'}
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
              <span>同步至多维表（AO + 配码/SKU汇总）</span>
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
                      ? '导出配码清单中…'
                      : exportingType === 'sku'
                        ? '导出 SKU 汇总中…'
                        : exportingType === 'decision'
                          ? '导出决策表中…'
                          : '导出 Excel'}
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
                  <span>导出注塑配码清单 (.xlsx)</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!moldingRun || exportingType !== null}
                  onClick={() => handleExport('sku')}
                  className="gap-2 cursor-pointer"
                >
                  <Download size={13} />
                  <span>导出 SKU 汇总 (.xlsx)</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!moldingRun || exportingType !== null}
                  onClick={() => handleExport('decision')}
                  className="gap-2 cursor-pointer"
                >
                  <Download size={13} />
                  <span>导出回填 AO 决策表 (.xlsx)</span>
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
                <span>进入阶段④：二轮调整与 SKU 汇总</span>
                <ArrowRight size={14} />
              </Button>
            ) : (
              <Button
                type="button"
                className="rw-primary-btn"
                disabled={!moldingRun || adjustmentBusy}
                onClick={onGoToStage5}
              >
                <span>前往阶段⑤：生成领导审核版</span>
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
                ? '正在从「02_注塑配码」拉取二轮调整并增量回写多维表…'
                : '正在增量回写 AO 列并刷新「02_注塑配码 / 03_SKU汇总」…'
            }
          />
        )}

        {(moldingBitableTable || skuBitableTable) && !isBitablePruned && (
          <div className="rw-bitable-stage-banner rw-bitable-multi-grid">
            {moldingBitableTable && (
              <WorkflowBitableLinkChip
                table={moldingBitableTable}
                subtitle="含「配码明细 / 按工厂分组 / 手工调整项」3 个视图；阶段④直接改「下单量(取整20)」列（或在「手工调整」列写「原因 -> 目标量」）后回拉"
              />
            )}
            {skuBitableTable && (
              <WorkflowBitableLinkChip
                table={skuBitableTable}
                subtitle="含「SKU汇总 / 按工艺分组 / 跨国混合确认」25 列视图（已锁只读，自动透传阶段②备注留痕）"
              />
            )}
          </div>
        )}
      </OperationalPanel>

      {!moldingRun ? (
        <OperationalPanel className="rw-panel rw-empty-stage-panel">
          <div className="rw-empty-stage-box">
            <strong>尚未运行本批次注塑配码求解</strong>
            <p>
              点击上方「运行注塑配码」后，系统将按 SKU.upper()
              关联模具规则、执行并组拉码与 10~12 模最优组合，并生成 7
              页签结果及回填第 41 列 AO。
            </p>
          </div>
        </OperationalPanel>
      ) : (
        <>
          <section className="rw-kpi-grid" aria-label="注塑配码统计">
            <HudStatCard
              label="已配码 / 未配码 SKU"
              value={moldingRun.totals.matchedSkuCount}
              unit="已配"
              cardType="asset"
              metaText={`未配码 ${moldingRun.totals.unmatchedSkuCount} 个 · 需求SKU ${moldingRun.totals.demandedSkuCount} 个`}
              className="rw-kpi-card"
            />
            <HudStatCard
              label="成组排产总组数"
              value={moldingRun.totals.groupCount}
              unit="组"
              cardType="ratio"
              metaText={`每组 10~12 模 · 第 v${moldingRun.version} 轮求解`}
              className="rw-kpi-card"
            />
            <HudStatCard
              label="拉码后总需求"
              value={moldingRun.totals.totalDemandAfterPull}
              unit="双"
              cardType="transit"
              metaText={`拉码补充 ${formatWorkflowInt(moldingRun.totals.totalPullQty)} 双`}
              className="rw-kpi-card"
            />
            <HudStatCard
              label="20取整下单总量"
              value={moldingRun.totals.totalOrderQty20}
              unit="双"
              cardType="action"
              metaText={`总产出 ${formatWorkflowInt(moldingRun.totals.totalOutput)} 双`}
              className="rw-kpi-card"
            />
          </section>

          {/* 欠产 ≥ 110 双补欠产批勾选 */}
          {candidates.length > 0 && (
            <OperationalPanel className="rw-panel rw-topup-panel">
              <div className="rw-panel-subheader">
                <div>
                  <h3>
                    欠产 ≥ 110 双候选补欠产批（{candidates.length} 个 SKU）
                  </h3>
                  <p>
                    勾选需补开的欠产 SKU 后点击「纳入补欠产批重跑」，系统将按
                    1~3 模 × 1~3 轮重算配码与第 41 列 AO。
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
                        ? '取消全选'
                        : '全选候选'}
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
                      纳入补欠产批重跑 ({selectedTopupSkus.length})
                    </span>
                  </Button>
                </div>
              </div>

              <div className="rw-topup-grid">
                {candidates.map((item) => {
                  const skuUpper = item.sku.toUpperCase();
                  const checked = selectedTopupSkus.includes(skuUpper);
                  const sizeLabel = formatWorkflowSizeLabel(item.size);
                  const displaySpu = formatDisplayStyleCode(item.spu);
                  const imgUrl = imageResolver.resolveImageUrl(
                    skuUpper,
                    item.spu,
                    item.color,
                  );
                  const previewTitle = `${skuUpper} · ${displaySpu} · ${item.color} · ${sizeLabel}`;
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
                            欠 {formatWorkflowInt(item.gap)} 双
                          </span>
                        </div>
                        <div className="rw-topup-sub">
                          {displaySpu} · {item.color} · {sizeLabel} · 推荐{' '}
                          {item.recommendedFactory}{' '}
                          {item.recommendedMolds}模×{item.recommendedRounds}轮=
                          {formatWorkflowInt(item.recommendedQty)}双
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
                    <h3>二轮手工加减量调整（自动校验 20 倍数并回写 AO 列）</h3>
                    <WorkflowFieldHint
                      title="二轮调整表上传与填写格式"
                      side="bottom"
                      align="start"
                    >
                      <p>
                        支持直接在线微调，或下载后改完 Excel 拖入下方上传（自动识别 4 种格式）：
                      </p>
                      <ul className="rw-hint-list">
                        <li>
                          <strong>在线多维表「02_注塑配码」（在线拉回）</strong>：推荐直接修改 <code>下单量(取整20)</code> 列，<code>手工调整</code> 列填写业务依据（可留空）；若要在 <code>手工调整</code> 列同时指定目标量，请写 <code>{'-> 140'}</code>、<code>{'原因 -> 140'}</code> 或 <code>最终下单量:140</code>（纯数字不会识别为改量），完成后点击「从注塑配码多维表拉回」。
                        </li>
                        <li>
                          <strong>注塑配码清单 (.xlsx)</strong>：改 <code>配码明细</code> 的 <code>下单量(取整20)</code>（或新增 <code>最终下单量</code> / <code>调整原因</code> 列），或直接填 <code>手工调整</code> 页签（优先级更高）。
                        </li>
                        <li>
                          <strong>SKU 汇总 (.xlsx)</strong>：改 <code>SKU汇总</code> 的 <code>下单量(取整20)</code>，仅提取与基准量有差异的 SKU，不误伤冷粘行。
                        </li>
                        <li>
                          <strong>回填 AO 决策表 (.xlsx)</strong>：改第 41 列 <code>配码后下单量(四国合计)</code>（按 SKU 首个非空值读取，无需跨国重复填）。
                        </li>
                        <li>
                          <strong>精简调整表 (.xlsx)</strong>：只需含 <code>SKU</code> + <code>最终下单量</code>（或 <code>二轮确认量</code> / <code>调整量</code>）+ 可选 <code>调整原因</code> 列。
                        </li>
                      </ul>
                      <p>
                        非 20 倍数将自动向上取整 20；改回原配码量会自动移出调整；上传即同步更新 AO 列。
                      </p>
                    </WorkflowFieldHint>
                  </div>
                  <p>
                    在「02_注塑配码」多维表直接修改「下单量(取整20)」列（或在「手工调整」列写 <code>{'原因 -> 140'}</code> / <code>最终下单量:140</code>），点击右侧「从注塑配码多维表拉回」；也可上传调整后的 Excel。导出 SKU 汇总与领导审核版将采用此处确认量。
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
                    <span>从注塑配码多维表拉回</span>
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
                    <span>保存二轮调整 ({adjDrafts.length})</span>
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
                          以下调整已在服务端删除，请先核对本地草稿
                        </AlertTitle>
                        <AlertDescription>
                          <p>确认后将丢弃以下冲突草稿，并保留其他 SKU 的本地修改。</p>
                          <ul className="rw-hint-list">
                            {deletedEdits.map((item) => (
                              <li key={item.sku}>
                                <code>{item.sku}</code> · {item.finalOrderQty20} 双 ·{' '}
                                {item.reason || '未填原因'}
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
                      <span>接受删除并丢弃以上草稿</span>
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
                    <span>离线 Excel 二轮调整表导入（兜底，兼容 4 种格式）</span>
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
                            ? '正在解析二轮调整表并回填 AO 列…'
                            : '拖拽或点击上传二轮调整表 (.xlsx)'}
                        </strong>
                        <span>
                          支持导出的注塑配码清单 / SKU汇总 / 回填AO决策表，或含「SKU」「最终下单量」列的精简表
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
                          {uploadAdjResult.sourceFormatLabel}
                        </span>
                        <span className="font-mono">
                          匹配 {uploadAdjResult.matchedSkuCount} 个 SKU · 变更{' '}
                          <strong>{uploadAdjResult.changedCount}</strong> 项 ·
                          当前生效{' '}
                          <strong>{uploadAdjResult.appliedAdjustmentCount}</strong>{' '}
                          条
                        </span>
                        {uploadAdjResult.removedCount > 0 && (
                          <span className="rw-diag-pill font-mono">
                            恢复原量移出 {uploadAdjResult.removedCount} 项
                          </span>
                        )}
                        {uploadAdjResult.roundedTo20Count > 0 && (
                          <span className="rw-severity-pill is-warning font-mono">
                            已自动取整20：{uploadAdjResult.roundedTo20Count} 项
                          </span>
                        )}
                        {uploadAdjResult.unmatchedRows.length > 0 && (
                          <span className="rw-severity-pill is-blocking font-mono">
                            未匹配/异常 {uploadAdjResult.unmatchedRows.length} 行
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="rw-adj-upload-close"
                        aria-label="关闭导入结果提示"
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
                              [{item.sheetName} 第 {item.rowNumber} 行]{' '}
                              {item.sku}：{item.reason}
                            </span>
                          ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {adjDrafts.length === 0 ? (
                <div className="rw-adj-empty">
                  暂无手工调整项；可通过选择器加入、在下方「配码明细」点击「调整」或展开离线 Excel 导入。
                </div>
              ) : (
                <div className="rw-subtable-wrap">
                  <table className="rw-table rw-table--compact">
                    <thead>
                      <tr>
                        <th className="text-center">图片</th>
                        <th>SKU</th>
                        <th>款号 / 色码</th>
                        <th className="text-right">原20取整量</th>
                        <th className="text-right">二轮确认量 (20倍数)</th>
                        <th className="text-right">变化</th>
                        <th>调整原因</th>
                        <th className="text-center">操作</th>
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
                        const sizeVal = detail?.size ?? meta?.size ?? '';
                        const sizeLabel = formatWorkflowSizeLabel(sizeVal);
                        const imgUrl = imageResolver.resolveImageUrl(
                          skuUpper,
                          detail?.spu ?? meta?.spu,
                          colorVal,
                        );
                        const previewTitle = [
                          skuUpper,
                          displaySpu,
                          colorVal,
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
                                ? `${displaySpu} · ${colorVal} · ${sizeLabel}`
                                : '—'}
                            </td>
                            <td className="text-right font-mono">
                              {formatWorkflowInt(origQty)}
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
                                    按20取整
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
                                placeholder="填写调整原因..."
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
                                aria-label={`移除 ${skuUpper} 调整`}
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
            <Tabs.List className="rw-tabs-list" aria-label="注塑配码 7 页签预览">
              <Tabs.Trigger value="summary" className="rw-tab-trigger">
                配码汇总
                <span className="rw-tab-count font-mono">
                  {moldingRun.summary.length}
                </span>
              </Tabs.Trigger>
              <Tabs.Trigger value="details" className="rw-tab-trigger">
                配码明细
                <span className="rw-tab-count font-mono">
                  {moldingRun.details.length}
                </span>
              </Tabs.Trigger>
              <Tabs.Trigger value="unmatched" className="rw-tab-trigger">
                未配码
                <span className="rw-tab-count font-mono">
                  {moldingRun.unmatched.length}
                </span>
              </Tabs.Trigger>
              <Tabs.Trigger value="ruleNotes" className="rw-tab-trigger">
                口径说明
                <span className="rw-tab-count font-mono">
                  {moldingRun.ruleNotes.length}
                </span>
              </Tabs.Trigger>
              <Tabs.Trigger value="pullLogs" className="rw-tab-trigger">
                拉码记录
                <span className="rw-tab-count font-mono">
                  {moldingRun.pullLogs.length}
                </span>
              </Tabs.Trigger>
              <Tabs.Trigger value="rebalanceLogs" className="rw-tab-trigger">
                超产调剂
                <span className="rw-tab-count font-mono">
                  {moldingRun.rebalanceLogs.length}
                </span>
              </Tabs.Trigger>
              <Tabs.Trigger
                value="manualAdjustments"
                className="rw-tab-trigger"
              >
                手工调整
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
                        <th className="text-center">序号</th>
                        <th className="text-center">图片</th>
                        <th>款号</th>
                        <th>并组 / 颜色</th>
                        <th>工厂</th>
                        <th>模位组合</th>
                        <th className="text-right">模数</th>
                        <th className="text-right">轮次</th>
                        <th className="text-right">需求</th>
                        <th className="text-right">产出</th>
                        <th className="text-right">差额</th>
                        <th>涉及国家</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moldingRun.summary.length === 0 ? (
                        <tr>
                          <td colSpan={12} className="rw-table-empty">
                            暂无配码成组结果
                          </td>
                        </tr>
                      ) : (
                        moldingRun.summary.map((row) => {
                          const imgUrl = imageResolver.resolveImageUrl(
                            undefined,
                            row.spu,
                            row.color,
                          );
                          const previewTitle = `${row.spu} · ${row.color}`;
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
                                          label: `复制模位组合 (${row.moldCombo})`,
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
                                  <span className="rw-tag-topup">补欠产</span>
                                )}
                              </td>
                              <td>{row.color}</td>
                              <td>{row.factory}</td>
                              <td className="font-mono">{row.moldCombo}</td>
                              <td className="text-right font-mono">
                                {row.moldCount}
                              </td>
                              <td className="text-right font-mono">
                                {row.rounds}
                              </td>
                              <td className="text-right font-mono">
                                {formatWorkflowInt(row.demand)}
                              </td>
                              <td className="text-right font-mono">
                                {formatWorkflowInt(row.output)}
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
                              <td>{row.countryNames || '—'}</td>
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
                        <th className="text-center">图片</th>
                        <th>SKU</th>
                        <th>款号</th>
                        <th>颜色</th>
                        <th>尺码</th>
                        <th>工厂</th>
                        <th className="text-right">需求</th>
                        <th className="text-right">总模</th>
                        <th className="text-center">轮次</th>
                        <th className="text-right">总产出</th>
                        <th className="text-right">差额</th>
                        <th className="text-right">20取整量</th>
                        <th className="text-center">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailsList.length === 0 ? (
                        <tr>
                          <td colSpan={13} className="rw-table-empty">
                            暂无配码明细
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
                            const sizeLabel = formatWorkflowSizeLabel(item.size);
                            const previewTitle = `${item.sku} · ${item.color} · ${sizeLabel}`;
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
                                  {item.color}
                                </td>
                                <td className="font-mono">{sizeLabel}</td>
                                <td>{item.factories}</td>
                                <td className="text-right font-mono">
                                  {formatWorkflowInt(item.demand)}
                                </td>
                                <td className="text-right font-mono">
                                  {item.totalMolds}
                                </td>
                                <td className="text-center font-mono">
                                  {item.roundsDisplay}
                                </td>
                                <td className="text-right font-mono">
                                  {formatWorkflowInt(item.totalOutput)}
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
                                  {formatWorkflowInt(item.orderQty20)}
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
                                    <Plus size={11} /> 调整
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
                        <th className="text-center">图片</th>
                        <th>SKU</th>
                        <th>款号</th>
                        <th>颜色</th>
                        <th>尺码</th>
                        <th className="text-right">需求</th>
                        <th>未配码原因</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moldingRun.unmatched.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="rw-table-empty">
                            全部注塑 SKU 均已配码成功
                          </td>
                        </tr>
                      ) : (
                        moldingRun.unmatched.map((u) => {
                          const sizeLabel = formatWorkflowSizeLabel(u.size);
                          const imgUrl = imageResolver.resolveImageUrl(
                            u.sku,
                            u.spu,
                            u.color,
                          );
                          const previewTitle = `${u.sku} · ${u.color} · ${sizeLabel}`;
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
                                          label: '复制未配码原因',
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
                              <td>{u.color}</td>
                              <td className="font-mono">{sizeLabel}</td>
                              <td className="text-right font-mono">
                                {formatWorkflowInt(u.demand)}
                              </td>
                              <td className="rw-note-text">{u.reason}</td>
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
                        <th>规则键</th>
                        <th>配码规则说明</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moldingRun.ruleNotes.length === 0 ? (
                        <tr>
                          <td colSpan={2} className="rw-table-empty">
                            暂无规则口径说明
                          </td>
                        </tr>
                      ) : (
                        moldingRun.ruleNotes.map((note, idx) => (
                          <tr key={`${note.key}_${idx}`}>
                            <td className="font-mono">{note.key}</td>
                            <td>{note.description}</td>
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
                        <th className="text-center">图片</th>
                        <th>款号</th>
                        <th>颜色</th>
                        <th>SKU</th>
                        <th>尺码</th>
                        <th>工厂</th>
                        <th className="text-right">拉码补充</th>
                        <th>原因</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moldingRun.pullLogs.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="rw-table-empty">
                            本次配码未触发自动拉码
                          </td>
                        </tr>
                      ) : (
                        moldingRun.pullLogs.map((log, idx) => {
                          const sizeLabel = formatWorkflowSizeLabel(log.size);
                          const imgUrl = imageResolver.resolveImageUrl(
                            log.sku,
                            log.spu,
                            log.color,
                          );
                          const previewTitle = `${log.sku} · ${log.color} · ${sizeLabel}`;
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
                              <td>{log.color}</td>
                              <td className="font-mono">{log.sku}</td>
                              <td className="font-mono">{sizeLabel}</td>
                              <td>{log.factory}</td>
                              <td className="text-right font-mono">
                                +{formatWorkflowInt(log.qty)}
                              </td>
                              <td>{log.reason}</td>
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
                        <th className="text-center">图片</th>
                        <th>款号</th>
                        <th>颜色</th>
                        <th>工厂 / 组</th>
                        <th>让渡尺码</th>
                        <th>补入尺码</th>
                        <th className="text-right">调剂双数</th>
                        <th>说明</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moldingRun.rebalanceLogs.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="rw-table-empty">
                            本次配码未发生超产调剂
                          </td>
                        </tr>
                      ) : (
                        moldingRun.rebalanceLogs.map((log, idx) => {
                          const imgUrl = imageResolver.resolveImageUrl(
                            log.fromSku || log.toSku,
                            log.spu,
                            log.color,
                          );
                          const previewTitle = `${log.spu} · ${log.color}`;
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
                                            label: `复制让渡 SKU (${log.fromSku})`,
                                            value: log.fromSku,
                                          },
                                        ]
                                      : []),
                                    ...(log.toSku
                                      ? [
                                          {
                                            key: 'copy-to-sku',
                                            label: `复制补入 SKU (${log.toSku})`,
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
                              <td>{log.color}</td>
                              <td>
                                {log.factory} · 组{log.groupNo}
                              </td>
                              <td className="font-mono">
                                {formatWorkflowSizeLabel(log.fromSize)} (
                                {log.fromSku})
                              </td>
                              <td className="font-mono">
                                {formatWorkflowSizeLabel(log.toSize)}{' '}
                                {log.toSku ? `(${log.toSku})` : ''}
                              </td>
                              <td className="text-right font-mono">
                                {formatWorkflowInt(log.transferQty)}
                              </td>
                              <td>{log.reason}</td>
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
                        <th className="text-center">图片</th>
                        <th>SKU</th>
                        <th>款号</th>
                        <th>颜色</th>
                        <th>尺码</th>
                        <th className="text-right">原需求</th>
                        <th className="text-right">原20取整量</th>
                        <th className="text-right">二轮确认量</th>
                        <th className="text-right">差额</th>
                        <th>原因</th>
                      </tr>
                    </thead>
                    <tbody>
                      {moldingRun.manualAdjustments.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="rw-table-empty">
                            暂无已保存的二轮手工调整记录
                          </td>
                        </tr>
                      ) : (
                        moldingRun.manualAdjustments.map((adj) => {
                          const sizeLabel = formatWorkflowSizeLabel(adj.size);
                          const imgUrl = imageResolver.resolveImageUrl(
                            adj.sku,
                            adj.spu,
                            adj.color,
                          );
                          const previewTitle = `${adj.sku} · ${adj.color} · ${sizeLabel}`;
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
                              <td>{adj.color}</td>
                              <td className="font-mono">{sizeLabel}</td>
                              <td className="text-right font-mono">
                                {formatWorkflowInt(adj.demand)}
                              </td>
                              <td className="text-right font-mono">
                                {formatWorkflowInt(adj.originalOrderQty20)}
                              </td>
                              <td className="text-right font-mono rw-qty-highlight">
                                {formatWorkflowInt(adj.finalOrderQty20)}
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
                              <td>{adj.reason || '—'}</td>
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
