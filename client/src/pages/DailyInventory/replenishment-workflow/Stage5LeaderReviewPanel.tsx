import { memo, useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { useDropzone } from 'react-dropzone';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  LoaderCircle,
  Plus,
  Save,
  Send,
  Table2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { leaderBudgetChanged, useLeaderReviewReloadGuard, type useLeaderWriteLock } from './use-workflow-reload-guard';
import {
  DEFAULT_STOCK_TAIL_DAYS,
  buildConservativeStockColumnNames,
  formatDisplayStyleCode,
  formatWorkflowSizeLabel,
  normalizeStyleLookupKey,
  resolveDefaultP0CutoffDate,
  resolveDefaultStockCutoffDate,
  type LeaderReviewConfigDto,
  type NewProductItemDto,
  type ReplenishmentDecisionRowDto,
  type WorkflowArtifactDto,
  type WorkflowExcelImageMode,
} from '@shared/replenishment-workflow';
import { CopyableCode } from '@/components/business-ui/CopyableCode';
import {
  MaintenanceContextMenu,
  shouldIgnoreContextMenuEvent,
  type MaintenanceContextMenuTarget,
} from '@/components/business-ui/MaintenanceContextMenu';
import { OperationalPanel } from '@/components/business-ui/OperationalPage';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  WorkflowBitableLinkChip,
  WorkflowFieldHint,
  WorkflowImageModeToggle,
  copyBitableText,
} from './WorkflowSharedCells';
import {
  WorkflowSyncProgressBanner,
  useWorkflowSyncProgress,
} from './WorkflowSyncProgressBanner';
import { useLocale, tStatic, tfStatic, type AppLocale } from '@/i18n';
import {
  downloadArtifact,
  exportLeaderReviewExcel,
  extractWorkflowErrorMessage,
  formatWorkflowInt,
  formatWorkflowYuan,
  generateLeaderReview,
  patchLeaderConfig,
  publishLeaderReviewBitable,
  retryBatchArchiveExcels,
  translateWorkflowDynamicText,
  uploadNewProductsExcel,
  type LeaderBudgetPreviewDto,
  type ReplenishmentBatchViewDto,
} from './workflow-api';

export interface Stage5LeaderReviewPanelProps {
  batch: ReplenishmentBatchViewDto;
  rows: ReplenishmentDecisionRowDto[];
  leaderConfig: LeaderReviewConfigDto;
  budgetPreview?: LeaderBudgetPreviewDto | null;
  artifacts: WorkflowArtifactDto[];
  imageMode: WorkflowExcelImageMode;
  onImageModeChange: (next: WorkflowExcelImageMode) => void;
  isActive: boolean;
  isLocked: boolean;
  isReadOnly: boolean;
  onNotifyReadOnly: () => void;
  writeLock: ReturnType<typeof useLeaderWriteLock>;
  onConfigSaved: (result: Awaited<ReturnType<typeof patchLeaderConfig>>) => void;
  onDataUpdated: () => Promise<void>;
  onGoToStage6: () => void;
}

function createEmptyBudgetPreviewShell(
  budgetYuan: number | null,
  p0CutoffDate: string,
  locale: AppLocale,
): LeaderBudgetPreviewDto {
  return {
    budgetYuan,
    p0CutoffDate,
    totalPairs: 0,
    totalAmountYuan: 0,
    avgCostYuan: 0,
    oldFull: { pairs: 0, amountYuan: 0, skuCount: 0 },
    oldMarchMid: { pairs: 0, amountYuan: 0, ratio: 0 },
    newProducts: {
      totalPairs: 0,
      totalAmountYuan: 0,
      firstOrderPairs: 0,
      firstOrderAmountYuan: 0,
      newColorPairs: 0,
      newColorAmountYuan: 0,
    },
    combinedFull: { pairs: 0, amountYuan: 0, gapYuan: null },
    combinedMarchMid: { pairs: 0, amountYuan: 0, gapYuan: null },
    p0Summary: { skuCount: 0, pairs: 0, amountYuan: 0 },
    executablePlans: [
      {
        key: 'p0_only',
        label: tStatic('方案 A：仅 P0 断货保底', 'Plan A: P0 Stockout Only', locale),
        pairs: 0,
        amountYuan: 0,
        diffFromBudgetYuan: null,
        withinBudget: null,
        note: tStatic('等待服务端预算核算结果', 'Awaiting server budget calculation', locale),
      },
      {
        key: 'p0_plus_new_color',
        label: tStatic('方案 B：P0 + 新加色', 'Plan B: P0 + New Colors', locale),
        pairs: 0,
        amountYuan: 0,
        diffFromBudgetYuan: null,
        withinBudget: null,
        note: tStatic('等待服务端预算核算结果', 'Awaiting server budget calculation', locale),
      },
      {
        key: 'p0_plus_all_new',
        label: tStatic('方案 C：P0 + 全部新品', 'Plan C: P0 + All New Products', locale),
        pairs: 0,
        amountYuan: 0,
        diffFromBudgetYuan: null,
        withinBudget: null,
        note: tStatic('等待服务端预算核算结果', 'Awaiting server budget calculation', locale),
      },
    ],
    missingCostSkus: [],
  };
}

/** 仅根据输入框可用预算做展示差值偏移，核心双数/金额/分摊严格消费服务端核算结果。 */
function applyDisplayBudgetGap(
  preview: LeaderBudgetPreviewDto,
  nextBudgetYuan: number | null,
): LeaderBudgetPreviewDto {
  if (preview.budgetYuan === nextBudgetYuan) return preview;
  return {
    ...preview,
    budgetYuan: nextBudgetYuan,
    combinedFull: {
      ...preview.combinedFull,
      gapYuan:
        nextBudgetYuan !== null
          ? preview.combinedFull.amountYuan - nextBudgetYuan
          : null,
    },
    combinedMarchMid: {
      ...preview.combinedMarchMid,
      gapYuan:
        nextBudgetYuan !== null
          ? preview.combinedMarchMid.amountYuan - nextBudgetYuan
          : null,
    },
    executablePlans: preview.executablePlans.map((plan) => ({
      ...plan,
      diffFromBudgetYuan:
        nextBudgetYuan !== null ? plan.amountYuan - nextBudgetYuan : null,
      withinBudget:
        nextBudgetYuan !== null ? plan.amountYuan <= nextBudgetYuan : null,
    })),
  };
}

function stockTailDaysChanged(rawInput: string, savedDays: number): boolean {
  const cleaned = rawInput.trim();
  if (!cleaned) return false;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return true;
  return Math.min(60, Math.max(1, Math.round(num))) !== savedDays;
}

type LeaderDraft = {
  batchId: string;
  budgetInput?: string;
  p0CutoffDate?: string;
  stockCutoffDate?: string;
  stockTailDaysInput?: string;
  newColorStyles?: string[];
  newColorInput?: string;
};

export const Stage5LeaderReviewPanel = memo(
  function Stage5LeaderReviewPanel({
    batch,
    rows: _rows,
    leaderConfig,
    budgetPreview,
    artifacts,
    imageMode,
    onImageModeChange,
    isActive,
    isLocked: batchLocked,
    isReadOnly,
    onNotifyReadOnly,
    onDataUpdated,
    writeLock,
    onConfigSaved,
    onGoToStage6,
  }: Stage5LeaderReviewPanelProps) {
    const { locale, t, tf, td } = useLocale();
    const configBudget = leaderConfig?.budgetYuan === undefined
      ? batch.budgetYuan ?? null : leaderConfig.budgetYuan;
    const configCutoff =
      leaderConfig?.p0CutoffDate ||
      batch.p0CutoffDate ||
      resolveDefaultP0CutoffDate(batch.orderDate);
    const configStockCutoff =
      leaderConfig?.marchMidCutoffDate ||
      resolveDefaultStockCutoffDate(batch.orderDate);
    const configStockTailDays =
      typeof leaderConfig?.marchTailDays === 'number' &&
      Number.isFinite(leaderConfig.marchTailDays)
        ? Math.max(0, leaderConfig.marchTailDays)
        : DEFAULT_STOCK_TAIL_DAYS;
    const savedStockTailDaysInput = String(configStockTailDays);
    const configNewColorKey = Array.isArray(leaderConfig?.newColorStyles)
      ? leaderConfig.newColorStyles.join(',') : '';
    const savedColors = useMemo(() => configNewColorKey.split(',').filter(Boolean), [configNewColorKey]);
    const savedBudgetInput = configBudget === null ? '' : String(configBudget);
    // 同批次回读只替换未编辑字段。空预算、清空日期和空款号列表都是有效编辑。
    const [local, setLocal] = useState<LeaderDraft | null>(null);
    const draft = local?.batchId === batch.id ? local : null;
    const budgetInput = draft?.budgetInput ?? savedBudgetInput;
    const p0CutoffDate = draft?.p0CutoffDate ?? configCutoff;
    const stockCutoffDate = draft?.stockCutoffDate ?? configStockCutoff;
    const stockTailDaysInput = draft?.stockTailDaysInput ?? savedStockTailDaysInput;
    const newColorStyles = draft?.newColorStyles ?? savedColors;
    const newColorInput = draft?.newColorInput ?? '';
    const edit = (patch: Partial<Omit<LeaderDraft, 'batchId'>>) => {
      setLocal(prev => ({ ...(prev?.batchId === batch.id ? prev : null), batchId: batch.id, ...patch }));
    };
    const [submitApproval, setSubmitApproval] = useState(false);
    const [autoArchive, setAutoArchive] = useState(true);

    const [savingConfig, setSavingConfig] = useState(false);
    const [uploadingNew, setUploadingNew] = useState(false);
    const [generating, setGenerating] = useState(false);
    const [publishingBitable, setPublishingBitable] = useState(false);
    const [retryingArchive, setRetryingArchive] = useState(false);
    const configBusy = writeLock.busy || savingConfig || generating || publishingBitable || uploadingNew || retryingArchive;
    const isLocked = batchLocked || configBusy;
    const [downloadingOnly, setDownloadingOnly] = useState(false);
    const [contextMenuTarget, setContextMenuTarget] =
      useState<MaintenanceContextMenuTarget | null>(null);

    const leaderDetailTable = batch.bitableMeta?.tables?.leader_detail ?? null;
    const leaderBudgetTable = batch.bitableMeta?.tables?.leader_budget ?? null;
    const isBitablePruned =
      Boolean(batch.bitablePrunedAt) ||
      batch.bitableMeta?.status === 'pruned_to_excel';
    const archiveExcelStatus = batch.bitableMeta?.archiveExcelStatus;
    const archiveExcelProgress = batch.bitableMeta?.archiveExcelProgress;

    const leaderSyncProgress = useWorkflowSyncProgress({
      batchId: batch.id,
      active: publishingBitable || retryingArchive,
      backgroundArchiveRunning: archiveExcelStatus === 'running',
      allowedKinds: ['publish_leader_review', 'archive_excel'],
      onBackgroundArchiveFinished: async (finalState) => {
        if (finalState === 'done') {
          toast.success(
            tStatic(
              '4 份定稿 Excel 已在后台并行生成并永久归档',
              'All 4 final Excel workbooks archived in background',
            ),
          );
        } else {
          toast.error(
            tStatic(
              '定稿 Excel 后台归档失败，可点击重试或在阶段⑥补生成',
              'Background Excel archive failed. Retry here or regenerate in Stage 6.',
            ),
          );
        }
        await onDataUpdated();
      },
    });

    const [serverPreview, setServerPreview] =
      useState<LeaderBudgetPreviewDto | null>(null);
    const [serverMissingCostSkus, setServerMissingCostSkus] = useState<
      string[] | null
    >(null);

    useEffect(() => {
      setServerPreview(null);
      setServerMissingCostSkus(null);
      setContextMenuTarget(null);
    }, [batch.id]);

    useEffect(() => {
      // 父级批次详情回读到达新 budgetPreview 时清除本地临时预览，始终以父级最新预算结果为准。
      setServerPreview(null);
      setServerMissingCostSkus(null);
    }, [budgetPreview]);

    useEffect(() => {
      if (!isActive) {
        setContextMenuTarget(null);
      }
    }, [isActive]);

    // 改回原值或回读已与草稿一致时解除该字段的覆盖，后续继续跟随服务端。
    useEffect(() => {
      if (!local) return;
      if (!draft) {
        setLocal(null);
        return;
      }
      const budget = draft.budgetInput !== undefined && !leaderBudgetChanged(draft.budgetInput, configBudget);
      const cutoff = draft.p0CutoffDate === configCutoff;
      const stockCutoff = draft.stockCutoffDate === configStockCutoff;
      const stockTail =
        draft.stockTailDaysInput !== undefined &&
        draft.stockTailDaysInput.trim() !== '' &&
        !stockTailDaysChanged(draft.stockTailDaysInput, configStockTailDays);
      const colors = draft.newColorStyles?.join(',') === savedColors.join(',');
      if (!budget && !cutoff && !stockCutoff && !stockTail && !colors) return;
      setLocal(prev => prev !== draft ? prev : {
        ...draft,
        budgetInput: budget ? undefined : draft.budgetInput,
        p0CutoffDate: cutoff ? undefined : draft.p0CutoffDate,
        stockCutoffDate: stockCutoff ? undefined : draft.stockCutoffDate,
        stockTailDaysInput: stockTail ? undefined : draft.stockTailDaysInput,
        newColorStyles: colors ? undefined : draft.newColorStyles,
      });
    }, [
      local,
      draft,
      configBudget,
      configCutoff,
      configStockCutoff,
      configStockTailDays,
      savedColors,
    ]);

    const parsedBudget = useMemo(() => {
      const cleaned = budgetInput.trim();
      if (!cleaned) return null;
      const num = Number(cleaned);
      return Number.isFinite(num) && num >= 0 ? num : null;
    }, [budgetInput]);

    const parsedStockTailDays = useMemo(() => {
      const cleaned = stockTailDaysInput.trim();
      if (!cleaned) return configStockTailDays;
      const num = Number(cleaned);
      if (!Number.isFinite(num)) return configStockTailDays;
      return Math.min(60, Math.max(1, Math.round(num)));
    }, [stockTailDaysInput, configStockTailDays]);

    const newProducts = useMemo(
      () => leaderConfig?.newProducts ?? [],
      [leaderConfig?.newProducts],
    );

    const basePreview = serverPreview ?? budgetPreview ?? null;
    const activePreview = useMemo(
      () =>
        basePreview
          ? applyDisplayBudgetGap(basePreview, parsedBudget)
          : createEmptyBudgetPreviewShell(parsedBudget, p0CutoffDate, locale),
      [basePreview, parsedBudget, p0CutoffDate, locale],
    );
    const cutoffLabel = translateWorkflowDynamicText(
      activePreview.stockCutoffLabel ||
        buildConservativeStockColumnNames(stockCutoffDate).bucketLabel,
      locale,
    );
    const hasUnsavedParamDrift =
      p0CutoffDate !== configCutoff ||
      stockCutoffDate !== configStockCutoff ||
      stockTailDaysChanged(stockTailDaysInput, configStockTailDays) ||
      newColorStyles.join(',') !== savedColors.join(',');
    useLeaderReviewReloadGuard(
      configBusy,
      hasUnsavedParamDrift,
      budgetInput,
      configBudget,
      newColorInput,
      writeLock,
    );
    const missingCostSkus =
      serverMissingCostSkus ?? activePreview.missingCostSkus ?? [];
    const latestLeaderArtifact = useMemo(() => {
      const candidates = artifacts.filter((a) => a.stage === 'leader_review');
      if (candidates.length === 0) return null;
      return (
        candidates.find((a) => a.isLatest) ??
        [...candidates].sort((a, b) =>
          String(b.createdAt).localeCompare(String(a.createdAt)),
        )[0]
      );
    }, [artifacts]);
    const hasLeaderArtifact = Boolean(latestLeaderArtifact);

    const handleAddNewColorStyles = () => {
      const tokens = newColorInput
        .split(/[\s,，;；]+/)
        .map(normalizeStyleLookupKey)
        .filter(Boolean);
      if (tokens.length === 0) return;
      const merged = new Set(newColorStyles.map(normalizeStyleLookupKey));
      for (const t of tokens) merged.add(t);
      edit({ newColorStyles: [...merged], newColorInput: '' });
    };

    const saveParameters = async () => {
      const payload: Partial<LeaderReviewConfigDto> = {
        budgetYuan: parsedBudget,
        p0CutoffDate,
        newColorStyles,
      };
      if (
        draft?.stockCutoffDate !== undefined ||
        leaderConfig?.marchMidCutoffDate !== undefined
      ) {
        payload.marchMidCutoffDate = stockCutoffDate;
      }
      if (
        draft?.stockTailDaysInput !== undefined ||
        leaderConfig?.marchTailDays !== undefined
      ) {
        payload.marchTailDays = parsedStockTailDays;
      }
      const saved = await patchLeaderConfig(batch.id, payload);
      onConfigSaved(saved);
      // 以本次回执为准，保留尚未点「添加款号」的输入以及请求发出后的新草稿。
      setLocal(prev => prev === draft ? { batchId: batch.id, newColorInput } : prev);
      return saved;
    };

    const handleSaveConfig = async () => {
      if (isLocked) return;
      if (isReadOnly) {
        onNotifyReadOnly();
        return;
      }
      if (!writeLock.acquire()) return;
      setSavingConfig(true);
      try {
        const res = await saveParameters();
        if (res.budgetPreview) {
          setServerPreview(res.budgetPreview);
        }
        if (res.missingCostSkus) {
          setServerMissingCostSkus(res.missingCostSkus);
        }
        toast.success(
          tStatic('领导审核参数配置已保存', 'Leader review parameters saved'),
        );
        await onDataUpdated();
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(
            error,
            tStatic('保存审核配置失败', 'Failed to save review parameters'),
          ),
        );
      } finally {
        setSavingConfig(false);
        writeLock.release();
      }
    };

    const onDropNewProducts = useCallback(
      async (acceptedFiles: File[]) => {
        if (isReadOnly) {
          onNotifyReadOnly();
          return;
        }
        if (isLocked) return;
        const file = acceptedFiles[0];
        if (!file) return;
        if (!writeLock.acquire()) return;
        setUploadingNew(true);
        try {
          const res = await uploadNewProductsExcel(batch.id, file);
          if (res.budgetPreview) {
            setServerPreview(res.budgetPreview);
          }
          if (res.missingCostSkus) {
            setServerMissingCostSkus(res.missingCostSkus);
          }
          toast.success(
            tfStatic(
              '已解析新品需求 {count} 条并更新审核配置',
              'Parsed {count} new-product item(s) and updated review config',
              { count: res.newProducts?.length ?? 0 },
            ),
          );
          await onDataUpdated();
        } catch (error) {
          toast.error(
            extractWorkflowErrorMessage(
              error,
              tStatic('解析新品需求表失败', 'Failed to parse new-product sheet'),
            ),
          );
        } finally {
          setUploadingNew(false);
          writeLock.release();
        }
      },
      [batch.id, isLocked, isReadOnly, onDataUpdated, onNotifyReadOnly, writeLock],
    );

    const { getRootProps, getInputProps, isDragActive } = useDropzone({
      onDrop: onDropNewProducts,
      accept: {
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': [
          '.xlsx',
        ],
        'application/vnd.ms-excel': ['.xls'],
      },
      maxFiles: 1,
      disabled: isLocked || uploadingNew,
    });

    const handlePublishLeaderBitable = async () => {
      if (isLocked) return;
      if (isReadOnly) {
        onNotifyReadOnly();
        return;
      }
      if (!writeLock.acquire()) return;
      setPublishingBitable(true);
      try {
        await saveParameters();
        const res = await publishLeaderReviewBitable(batch.id, {
          autoArchive,
          submitApproval,
          imageMode,
        });
        setServerPreview(res.budgetPreview);
        setServerMissingCostSkus(res.missingCostSkus);
        toast.success(
          res.autoArchived
            ? res.archiveExcelQueued
              ? tStatic(
                  '领导审核多维表已发布并锁定只读，4 份定稿 Excel 正在后台并行归档…',
                  'Leader review Bitable published & locked read-only; archiving 4 Excel files in background…',
                )
              : tStatic(
                  '已生成领导审核多维表，并自动定稿留底（5 张多维表已锁定只读 + 4 份 Excel 永久归档）',
                  'Generated Leader Review Bitable and finalized archive (5 Bitables locked + 4 Excel files stored)',
                )
            : tStatic(
                '已生成领导审核多维表（草稿预览）',
                'Generated Leader Review Bitable (draft preview)',
              ),
        );
        await onDataUpdated();
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(
            error,
            tStatic('发布领导审核多维表失败', 'Failed to publish leader Bitable'),
          ),
        );
      } finally {
        setPublishingBitable(false);
        writeLock.release();
      }
    };

    const handleRetryArchiveExcels = async () => {
      if (isReadOnly) {
        onNotifyReadOnly();
        return;
      }
      // 已定稿的批次也需要补生成归档文件，只拦截无写权限及并发写入。
      if (configBusy || !writeLock.acquire()) return;
      setRetryingArchive(true);
      try {
        const res = await retryBatchArchiveExcels(batch.id, imageMode);
        toast.info(
          res.started
            ? tStatic(
                '已重新启动后台并行生成 4 份定稿 Excel',
                'Restarted background export of all 4 final Excel workbooks',
              )
            : tStatic(
                '后台正在生成定稿 Excel，请稍候…',
                'Archive Excel export is already running in background…',
              ),
        );
        await onDataUpdated();
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(
            error,
            tStatic('重试生成定稿 Excel 失败', 'Failed to retry archive Excel export'),
          ),
        );
      } finally {
        setRetryingArchive(false);
        writeLock.release();
      }
    };

    const handleCopyLeaderSummaryMessage = async () => {
      const lines = [
        tfStatic('【{code} 补货下单审核】', '[{code} Replenishment Review]', {
          code: batch.batchCode,
        }),
        tfStatic(
          '下单日期：{date}｜合计 {pairs} 双 / 预估 {amount}',
          'Order Date: {date} | Total {pairs} prs / Est. {amount}',
          {
            date: batch.orderDate,
            pairs: formatWorkflowInt(activePreview.totalPairs, locale),
            amount: formatWorkflowYuan(activePreview.totalAmountYuan, locale),
          },
        ),
        tfStatic(
          '其中 P0 急单：{pairs} 双（{skuCount} 个 SKU）',
          'P0 Urgent Share: {pairs} prs ({skuCount} SKUs)',
          {
            pairs: formatWorkflowInt(activePreview.p0Summary.pairs, locale),
            skuCount: formatWorkflowInt(
              activePreview.p0Summary.skuCount,
              locale,
            ),
          },
        ),
        leaderDetailTable?.url
          ? `${tStatic('04_领导审核明细（含5个预设视图）：', '04_Leader_Review_Detail (5 preset views): ')}${leaderDetailTable.url}`
          : '',
        leaderBudgetTable?.url
          ? `${tStatic('05_预算与口径说明：', '05_Budget_And_Rules: ')}${leaderBudgetTable.url}`
          : '',
      ].filter(Boolean);
      await copyBitableText(
        lines.join('\n'),
        tStatic(
          '已复制发给领导的审核汇总与链接',
          'Copied leader review summary & links',
        ),
      );
    };

    const handleGenerateAndDownload = async () => {
      if (isLocked) return;
      if (isReadOnly) {
        onNotifyReadOnly();
        return;
      }
      if (!writeLock.acquire()) return;
      setGenerating(true);
      try {
        await saveParameters();
        const res = await generateLeaderReview(
          batch.id,
          submitApproval,
          imageMode,
        );
        setServerPreview(res.budgetPreview);
        setServerMissingCostSkus(res.missingCostSkus);
        const filename = await downloadArtifact(
          res.artifact.id,
          res.artifact.fileName,
        );
        toast.success(
          submitApproval && res.batch.approvalRequestId
            ? tfStatic(
                '已生成领导审核版（{name}）并提交审批单',
                'Generated leader review ({name}) & submitted approval request',
                { name: filename },
              )
            : tfStatic(
                '已生成并下载 6 页签领导审核版：{name}',
                'Generated & downloaded 6-sheet leader review: {name}',
                { name: filename },
              ),
        );
        await onDataUpdated();
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(
            error,
            tStatic('生成领导审核版失败', 'Failed to generate leader review'),
          ),
        );
      } finally {
        setGenerating(false);
        writeLock.release();
      }
    };

    const handleDownloadExisting = async () => {
      setDownloadingOnly(true);
      try {
        const filename = latestLeaderArtifact
          ? await downloadArtifact(
              latestLeaderArtifact.id,
              latestLeaderArtifact.fileName,
            )
          : await exportLeaderReviewExcel(
              batch.id,
              batch.orderDate,
              imageMode,
            );
        toast.success(
          tfStatic('已下载：{name}', 'Downloaded: {name}', { name: filename }),
        );
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(
            error,
            tStatic('下载领导审核版失败', 'Failed to download leader review'),
          ),
        );
      } finally {
        setDownloadingOnly(false);
      }
    };

    return (
      <div className="rw-stage-stack">
        {/* 配置表单 + 新品上传 */}
        <section className="rw-leader-config-grid">
          <OperationalPanel className="rw-panel rw-leader-form-card">
            <div className="rw-panel-subheader">
              <div>
                <h3>{t('领导审核核心参数', 'Leader Review Parameters')}</h3>
                <p>
                  {t(
                    '设定可用预算、P0 断货保底截止日及新加色款号范围',
                    'Configure budget cap, P0 stockout guarantee cutoff date, and new-color styles',
                  )}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="rw-secondary-btn"
                disabled={isLocked || savingConfig}
                onClick={handleSaveConfig}
              >
                {savingConfig ? (
                  <LoaderCircle size={13} className="animate-spin" />
                ) : (
                  <Save size={13} />
                )}
                <span>{t('保存配置', 'Save Config')}</span>
              </Button>
            </div>

            <div className="rw-form-grid">
              <label className="rw-form-field">
                <span>{t('可用采购预算（元）', 'Available Budget (CNY)')}</span>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  className="rw-input font-mono"
                  value={budgetInput}
                  disabled={isLocked || savingConfig}
                  placeholder={t(
                    '例如：1500000（留空则不设预算上限）',
                    'e.g. 1500000 (blank = unlimited)',
                  )}
                  onChange={(event) => {
                    edit({ budgetInput: event.target.value });
                  }}
                />
              </label>

              <label className="rw-form-field">
                <span>{t('P0 断货截止日期', 'P0 Stockout Cutoff Date')}</span>
                <input
                  type="date"
                  className="rw-input font-mono"
                  value={p0CutoffDate}
                  disabled={isLocked || savingConfig}
                  onChange={(event) => {
                    edit({ p0CutoffDate: event.target.value });
                  }}
                />
              </label>

              <label className="rw-form-field">
                <span>
                  {t(
                    '保守备货截断日（超此日纳入缩量）',
                    'Conservative Stock Cutoff (Throttle Beyond)',
                  )}
                </span>
                <input
                  type="date"
                  className="rw-input font-mono"
                  value={stockCutoffDate}
                  disabled={isLocked || savingConfig}
                  onChange={(event) => {
                    edit({ stockCutoffDate: event.target.value });
                  }}
                />
              </label>

              <label className="rw-form-field">
                <span>
                  {t(
                    '保守备货扣减末期天数（天）',
                    'Conservative Tail Deduction (Days)',
                  )}
                </span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  step={1}
                  className="rw-input font-mono"
                  value={stockTailDaysInput}
                  disabled={isLocked || savingConfig}
                  placeholder={t('默认 10 天（1~60 天）', 'Default 10 days (1–60)')}
                  onChange={(event) => {
                    edit({ stockTailDaysInput: event.target.value });
                  }}
                />
              </label>
            </div>

            <div className="rw-form-field rw-form-field--full">
              <span>
                {t(
                  '新加色款号列表（自动按展示规则渲染 `asT...`）',
                  'New-Color Style Codes (auto-rendered as lowercase `asT...`)',
                )}
              </span>
              <div className="rw-tag-input-row">
                <input
                  type="text"
                  className="rw-input font-mono"
                  value={newColorInput}
                  disabled={isLocked || savingConfig}
                  placeholder={t(
                    '输入款号后点击添加，支持逗号/空格批量粘贴...',
                    'Enter style codes and click Add (supports comma/space paste)...',
                  )}
                  onChange={(event) => edit({ newColorInput: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      handleAddNewColorStyles();
                    }
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rw-secondary-btn"
                  disabled={isLocked || savingConfig || !newColorInput.trim()}
                  onClick={handleAddNewColorStyles}
                >
                  <Plus size={13} />
                  <span>{t('添加款号', 'Add Style')}</span>
                </Button>
              </div>
              {newColorStyles.length > 0 && (
                <div className="rw-style-chips">
                  {newColorStyles.map((code) => (
                    <span
                      key={code}
                      className="rw-style-chip font-mono"
                      onContextMenu={(event: MouseEvent<HTMLSpanElement>) => {
                        if (shouldIgnoreContextMenuEvent(event.target)) return;
                        event.preventDefault();
                        event.stopPropagation();
                        setContextMenuTarget({
                          type: 'spu',
                          spu: code,
                          x: event.clientX,
                          y: event.clientY,
                        });
                      }}
                    >
                      {formatDisplayStyleCode(code)}
                      {!isLocked && (
                        <button
                          type="button"
                          onClick={() => {
                            edit({ newColorStyles: newColorStyles.filter(c => c !== code) });
                          }}
                          disabled={isLocked}
                          aria-label={tf('移除 {code}', 'Remove {code}', { code })}
                        >
                          <X size={11} />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </OperationalPanel>

          <OperationalPanel className="rw-panel rw-leader-newprod-card">
            <div className="rw-panel-subheader">
              <div>
                <div className="rw-title-with-hint">
                  <h3>{t('新品下单需求导入（可选）', 'Import New-Product Demand (Optional)')}</h3>
                  <WorkflowFieldHint
                    title={t('新品需求表导入格式与口径', 'New-Product Sheet Import Formats & Rules')}
                    side="bottom"
                    align="start"
                  >
                    <p>
                      {t('优先读取 ', 'Reads the ')}
                      <code>待下单明细</code>
                      {t(
                        ' 页签（没有则读第 1 个页签），支持 2 种格式：',
                        ' tab first (or Sheet 1), supporting 2 formats:',
                      )}
                    </p>
                    <ul className="rw-hint-list">
                      <li>
                        <strong>{t('标准表头（推荐）', 'Standard Header (Recommended)')}</strong>
                        {t('：第 1~4 行含 ', ': Rows 1–4 containing ')}
                        <code>SKU</code>
                        {t('（或 ', ' (or ')}
                        <code>SKU编号</code>
                        {t('）及 ', ') and any of ')}
                        <code>款号/SPU/颜色/菲律宾</code>
                        {t(' 任一列自动识别；必填 ', '; requires ')}
                        <code>SKU</code>
                        {t(' + 至少 1 个国家列（', ' + >= 1 site column (')}
                        <code>菲律宾/PH</code>
                        {t('、', ', ')}
                        <code>印度尼西亚/印尼/ID</code>
                        {t('、', ', ')}
                        <code>泰国/TH</code>
                        {t('、', ', ')}
                        <code>马来西亚/马来/MY</code>
                        {t('）；可选 ', '); optional ')}
                        <code>款号</code>
                        {t('、', ', ')}
                        <code>颜色</code>
                        {t('、', ', ')}
                        <code>尺码</code>
                        {t('、', ', ')}
                        <code>工艺</code>
                        {t('（空默认冷粘）、', ' (defaults to Cold-Glue), ')}
                        <code>成本/单价</code>
                        {t('、', ', ')}
                        <code>来源</code>
                        {t('（', ' (')}
                        <code>新品首单</code>/<code>新加色</code>
                        {t('）、', '), ')}
                        <code>合计/总数量</code>
                        {t('（用于 0.5 双尾差对齐到最大国）、', ' (rounding tail-diff alignment), ')}
                        <code>备注</code>
                        {t('。', '.')}
                      </li>
                      <li>
                        <strong>{t('交接包原表固定列位', 'Legacy Fixed-Column Sheet')}</strong>
                        {t('：页签名为 ', ': When tab is ')}
                        <code>待下单明细</code>
                        {t(
                          ' 且多行合并表头时，从第 4 行起读取：',
                          ' with merged multi-row headers, reads from Row 4: ',
                        )}
                        <code>{t('B=工艺', 'B=Craft')}</code>
                        {t('、', ', ')}
                        <code>C=SKU</code>
                        {t('、', ', ')}
                        <code>{t('E=颜色', 'E=Color')}</code>
                        {t('、', ', ')}
                        <code>{t('F=成本', 'F=Cost')}</code>
                        {t('、', ', ')}
                        <code>J/R/Y/AG=PH/TH/ID/MY</code>
                        {t('、', ', ')}
                        <code>{t('AL=总数量汇总', 'AL=Total Qty')}</code>
                        {t('。', '.')}
                      </li>
                    </ul>
                    <p>
                      {tf(
                        '不含越南及「返单-」列；命中左侧「新加色款号列表」或 来源=新加色 自动归为「新加色」；新品不参与 {cutoff} 折算。',
                        'Excludes VN & reorder columns; matching left-side New-Color styles or Source=New Color classifies as New Color; excluded from {cutoff} throttling.',
                        { cutoff: cutoffLabel },
                      )}
                    </p>
                  </WorkflowFieldHint>
                </div>
                <p>
                  {t('已导入 ', 'Imported ')}
                  <strong className="font-mono">{newProducts.length}</strong>
                  {t(' 条新品/新加色需求', ' new-product / new-color items')}
                </p>
              </div>
            </div>

            <div
              {...getRootProps()}
              className={`rw-dropzone rw-dropzone--compact${
                isDragActive ? ' is-drag-active' : ''
              }${isLocked ? ' is-disabled' : ''}`}
            >
              <input {...getInputProps()} />
              <div className="rw-dropzone-icon">
                {uploadingNew ? (
                  <LoaderCircle size={18} className="animate-spin" />
                ) : (
                  <Upload size={18} />
                )}
              </div>
              <div className="rw-dropzone-copy">
                <strong>
                  {uploadingNew
                    ? t('正在解析新品需求表…', 'Parsing new-product sheet…')
                    : t(
                        '拖拽或点击上传新品下单需求表 (.xlsx)',
                        'Drop or click to upload new-product demand (.xlsx)',
                      )}
                </strong>
                <span>
                  {t(
                    '支持「新品首单」与「新加色」，自动并入领导审核版与预算试算',
                    'Supports First Orders & New Colors; automatically merged into leader review & budget simulation',
                  )}
                </span>
              </div>
            </div>

            {newProducts.length > 0 && (
              <div className="rw-mini-table-scroll">
                <table className="rw-table rw-table--compact">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>{t('款号 / 色码', 'Style / Color · Size')}</th>
                      <th>{t('来源类型', 'Source')}</th>
                      <th className="text-right">{t('成本', 'Cost')}</th>
                      <th className="text-right">{t('合计双数', 'Total Qty')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {newProducts.slice(0, 30).map((np, idx) => (
                      <tr
                        key={`${np.sku}_${idx}`}
                        onContextMenu={(event) => {
                          if (shouldIgnoreContextMenuEvent(event.target)) return;
                          event.preventDefault();
                          event.stopPropagation();
                          setContextMenuTarget({
                            type: 'sku',
                            sku: np.sku,
                            spu: np.spu || formatDisplayStyleCode(np.spu),
                            color: np.color,
                            size: td(formatWorkflowSizeLabel(np.size)),
                            x: event.clientX,
                            y: event.clientY,
                          });
                        }}
                      >
                        <td className="font-mono">{np.sku}</td>
                        <td>
                          {formatDisplayStyleCode(np.spu)} · {td(np.color)} ·{' '}
                          {td(formatWorkflowSizeLabel(np.size))}
                        </td>
                        <td>{td(np.sourceType)}</td>
                        <td className="text-right font-mono">
                          {np.costYuan ? `¥${np.costYuan}` : t('缺成本', 'No Cost')}
                        </td>
                        <td className="text-right font-mono">
                          {formatWorkflowInt(np.totalQty, locale)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </OperationalPanel>
        </section>

        {/* 缺成本 SKU 告警 */}
        {missingCostSkus.length > 0 && (
          <Alert className="rw-warning-banner">
            <div className="rw-alert-row">
              <AlertTriangle
                size={16}
                className="rw-alert-icon-warn"
                aria-hidden="true"
              />
              <div>
                <AlertTitle className="rw-alert-title">
                  {tf(
                    '检测到 {count} 个下单 SKU 缺少采购单价成本，预算金额可能低估',
                    'Detected {count} order SKU(s) missing unit cost; budget amount may be understated',
                    { count: missingCostSkus.length },
                  )}
                </AlertTitle>
                <AlertDescription>
                  <div className="rw-missing-cost-list">
                    {missingCostSkus.slice(0, 24).map((sku) => (
                      <CopyableCode
                        key={sku}
                        code={sku}
                        label={t('缺成本SKU', 'No-Cost SKU')}
                        inline
                        iconSize={10}
                      />
                    ))}
                    {missingCostSkus.length > 24 && (
                      <span className="font-mono">
                        {tf('…等共 {count} 个', '…{count} total', {
                          count: missingCostSkus.length,
                        })}
                      </span>
                    )}
                  </div>
                </AlertDescription>
              </div>
            </div>
          </Alert>
        )}

        {/* 汇总与预算 3 区块实时对比 */}
        <OperationalPanel className="rw-panel rw-budget-panel">
          <div className="rw-panel-subheader">
            <div>
              <h3>
                {t('「汇总与预算」3 区块对比预览', 'Summary & Budget 3-Block Preview')}
              </h3>
              <p>
                {hasUnsavedParamDrift
                  ? t(
                      '参数已修改，请点击「保存配置」由服务端重新精确核算',
                      'Parameters changed — click "Save Config" to recalculate accurately on server',
                    )
                  : basePreview
                    ? t(
                        '当前数据已由后端精确核算（修改可用预算即时联动盈余/缺口对比）',
                        'Calculated on server (editing budget updates surplus/gap comparisons immediately)',
                      )
                    : t(
                        '正在等待服务端预算核算结果…',
                        'Waiting for server budget calculation…',
                      )}
              </p>
            </div>
            <span className="rw-diag-pill font-mono">
              {tf('均价 {price}/双', 'Avg {price}/pr', {
                price: formatWorkflowYuan(activePreview.avgCostYuan, locale),
              })}
            </span>
          </div>

          <div className="rw-budget-3blocks">
            <div className="rw-budget-block">
              <div className="rw-budget-block-title">
                {t('区块 1 · 老品常规补货', 'Block 1 · Core Reorder')}
              </div>
              <div className="rw-budget-kv">
                <span>{t('全周期确认下单', 'Full-Cycle Confirmed')}</span>
                <strong className="font-mono">
                  {formatWorkflowInt(activePreview.oldFull.pairs, locale)} {td('双')} ·{' '}
                  {formatWorkflowYuan(activePreview.oldFull.amountYuan, locale)}
                </strong>
              </div>
              <div className="rw-budget-kv">
                <span>
                  {tf('{cutoff} 阶段口径 ({pct}%)', '{cutoff} Cutoff Basis ({pct}%)', {
                    cutoff: cutoffLabel,
                    pct: Math.round(activePreview.oldMarchMid.ratio * 100),
                  })}
                </span>
                <strong className="font-mono">
                  {formatWorkflowInt(activePreview.oldMarchMid.pairs, locale)}{' '}
                  {td('双')} ·{' '}
                  {formatWorkflowYuan(activePreview.oldMarchMid.amountYuan, locale)}
                </strong>
              </div>
              <div className="rw-budget-kv">
                <span>
                  {tf('P0 急单保底 ({date}前)', 'P0 Urgent Floor (by {date})', {
                    date: p0CutoffDate,
                  })}
                </span>
                <strong className="font-mono">
                  {formatWorkflowInt(activePreview.p0Summary.pairs, locale)}{' '}
                  {td('双')} ·{' '}
                  {formatWorkflowYuan(activePreview.p0Summary.amountYuan, locale)}
                </strong>
              </div>
            </div>

            <div className="rw-budget-block">
              <div className="rw-budget-block-title">
                {t('区块 2 · 新品需求汇总', 'Block 2 · New Products')}
              </div>
              <div className="rw-budget-kv">
                <span>{td('新品首单')}</span>
                <strong className="font-mono">
                  {formatWorkflowInt(
                    activePreview.newProducts.firstOrderPairs,
                    locale,
                  )}{' '}
                  {td('双')} ·{' '}
                  {formatWorkflowYuan(
                    activePreview.newProducts.firstOrderAmountYuan,
                    locale,
                  )}
                </strong>
              </div>
              <div className="rw-budget-kv">
                <span>{t('新加色款', 'New Colors')}</span>
                <strong className="font-mono">
                  {formatWorkflowInt(
                    activePreview.newProducts.newColorPairs,
                    locale,
                  )}{' '}
                  {td('双')} ·{' '}
                  {formatWorkflowYuan(
                    activePreview.newProducts.newColorAmountYuan,
                    locale,
                  )}
                </strong>
              </div>
              <div className="rw-budget-kv">
                <span>{t('新品合计', 'New Product Total')}</span>
                <strong className="font-mono">
                  {formatWorkflowInt(
                    activePreview.newProducts.totalPairs,
                    locale,
                  )}{' '}
                  {td('双')} ·{' '}
                  {formatWorkflowYuan(
                    activePreview.newProducts.totalAmountYuan,
                    locale,
                  )}
                </strong>
              </div>
            </div>

            <div className="rw-budget-block">
              <div className="rw-budget-block-title">
                {t('区块 3 · 合并总盘 vs 预算', 'Block 3 · Combined vs Budget')}
              </div>
              <div className="rw-budget-kv">
                <span>{t('合并全周期总盘', 'Combined Full-Cycle Total')}</span>
                <strong className="font-mono">
                  {formatWorkflowInt(activePreview.combinedFull.pairs, locale)}{' '}
                  {td('双')} ·{' '}
                  {formatWorkflowYuan(
                    activePreview.combinedFull.amountYuan,
                    locale,
                  )}
                </strong>
              </div>
              <div className="rw-budget-kv">
                <span>{t('全周期预算盈余/缺口', 'Full-Cycle Budget Gap')}</span>
                <strong
                  className={`font-mono ${
                    activePreview.combinedFull.gapYuan === null
                      ? ''
                      : activePreview.combinedFull.gapYuan <= 0
                        ? 'rw-text-success'
                        : 'rw-text-destructive'
                  }`}
                >
                  {activePreview.combinedFull.gapYuan === null
                    ? t('未设预算', 'No Budget')
                    : activePreview.combinedFull.gapYuan <= 0
                      ? tf('盈余 {amount}', 'Surplus {amount}', {
                          amount: formatWorkflowYuan(
                            Math.abs(activePreview.combinedFull.gapYuan),
                            locale,
                          ),
                        })
                      : tf('超支 {amount}', 'Over {amount}', {
                          amount: formatWorkflowYuan(
                            activePreview.combinedFull.gapYuan,
                            locale,
                          ),
                        })}
                </strong>
              </div>
              <div className="rw-budget-kv">
                <span>
                  {tf('{cutoff} 合并盈余/缺口', '{cutoff} Combined Gap', {
                    cutoff: cutoffLabel,
                  })}
                </span>
                <strong
                  className={`font-mono ${
                    activePreview.combinedMarchMid.gapYuan === null
                      ? ''
                      : activePreview.combinedMarchMid.gapYuan <= 0
                        ? 'rw-text-success'
                        : 'rw-text-destructive'
                  }`}
                >
                  {activePreview.combinedMarchMid.gapYuan === null
                    ? t('未设预算', 'No Budget')
                    : activePreview.combinedMarchMid.gapYuan <= 0
                      ? tf('盈余 {amount}', 'Surplus {amount}', {
                          amount: formatWorkflowYuan(
                            Math.abs(activePreview.combinedMarchMid.gapYuan),
                            locale,
                          ),
                        })
                      : tf('超支 {amount}', 'Over {amount}', {
                          amount: formatWorkflowYuan(
                            activePreview.combinedMarchMid.gapYuan,
                            locale,
                          ),
                        })}
                </strong>
              </div>
            </div>
          </div>

          <div className="rw-plans-grid">
            {activePreview.executablePlans.map((plan) => (
              <div
                key={plan.key}
                className={`rw-plan-card${
                  plan.withinBudget === true
                    ? ' is-within'
                    : plan.withinBudget === false
                      ? ' is-over'
                      : ''
                }`}
              >
                <div className="rw-plan-head">
                  <strong>{translateWorkflowDynamicText(plan.label, locale)}</strong>
                  {plan.withinBudget !== null && (
                    <span
                      className={`rw-severity-pill ${
                        plan.withinBudget ? 'is-clear' : 'is-blocking'
                      }`}
                    >
                      {plan.withinBudget
                        ? t('预算内', 'Within Budget')
                        : t('超预算', 'Over Budget')}
                    </span>
                  )}
                </div>
                <div className="rw-plan-nums font-mono">
                  <span>
                    {formatWorkflowInt(plan.pairs, locale)} {td('双')}
                  </span>
                  <span>{formatWorkflowYuan(plan.amountYuan, locale)}</span>
                </div>
                {plan.diffFromBudgetYuan !== null && (
                  <p
                    className={`rw-plan-note font-mono ${
                      plan.diffFromBudgetYuan <= 0
                        ? 'rw-text-success'
                        : 'rw-text-destructive'
                    }`}
                  >
                    {plan.diffFromBudgetYuan <= 0
                      ? tf('盈余 {amount}', 'Surplus {amount}', {
                          amount: formatWorkflowYuan(
                            Math.abs(plan.diffFromBudgetYuan),
                            locale,
                          ),
                        })
                      : tf('超支 {amount}', 'Over {amount}', {
                          amount: formatWorkflowYuan(
                            plan.diffFromBudgetYuan,
                            locale,
                          ),
                        })}
                  </p>
                )}
                <p className="rw-plan-note">
                  {translateWorkflowDynamicText(plan.note, locale)}
                </p>
              </div>
            ))}
          </div>
        </OperationalPanel>

        {/* 生成并提交区 */}
        <OperationalPanel className="rw-panel">
          <div className="rw-toolbar">
            <div className="rw-toolbar-left">
              <label className="rw-checkbox-label">
                <Checkbox
                  checked={autoArchive}
                  disabled={isLocked}
                  onCheckedChange={(checked) =>
                    setAutoArchive(checked === true)
                  }
                />
                <span>
                  {t(
                    '生成后自动定稿留底并锁旧表只读',
                    'Auto-finalize & lock Bitables read-only after publishing',
                  )}
                </span>
              </label>

              <label className="rw-checkbox-label">
                <Checkbox
                  checked={submitApproval}
                  disabled={isLocked}
                  onCheckedChange={(checked) =>
                    setSubmitApproval(checked === true)
                  }
                />
                <span>{t('同步发起审批中心申请', 'Submit Approval Request')}</span>
              </label>

              {batch.approvalRequestId && (
                <span className="rw-diag-pill font-mono">
                  <Send size={11} />{' '}
                  {tf('已提交审批单：{id}', 'Submitted Approval: {id}', {
                    id: batch.approvalRequestId,
                  })}
                </span>
              )}
            </div>

            <div className="rw-toolbar-right">
              <WorkflowImageModeToggle
                value={imageMode}
                onChange={onImageModeChange}
                disabled={
                  downloadingOnly || generating || publishingBitable || retryingArchive
                }
              />
              {hasLeaderArtifact && (
                <Button
                  type="button"
                  variant="outline"
                  className="rw-secondary-btn"
                  disabled={downloadingOnly}
                  onClick={handleDownloadExisting}
                >
                  {downloadingOnly ? (
                    <LoaderCircle size={13} className="animate-spin" />
                  ) : (
                    <Download size={13} />
                  )}
                  <span>{t('下载已有 Excel (.xlsx)', 'Download Existing (.xlsx)')}</span>
                </Button>
              )}

              <Button
                type="button"
                variant="outline"
                className="rw-secondary-btn"
                disabled={isLocked || generating || publishingBitable}
                onClick={handleGenerateAndDownload}
              >
                {generating ? (
                  <LoaderCircle size={14} className="animate-spin" />
                ) : (
                  <FileSpreadsheet size={14} />
                )}
                <span>
                  {t('兜底导出 6 页签 Excel (.xlsx)', 'Export 6-Sheet Excel (.xlsx)')}
                </span>
              </Button>

              <Button
                type="button"
                className="rw-primary-btn"
                disabled={
                  isLocked ||
                  isBitablePruned ||
                  publishingBitable ||
                  generating
                }
                onClick={handlePublishLeaderBitable}
              >
                {publishingBitable ? (
                  <LoaderCircle size={14} className="animate-spin" />
                ) : (
                  <Table2 size={14} />
                )}
                <span>
                  {autoArchive
                    ? t('生成领导审核多维表并自动留底', 'Publish Leader Bitable & Finalize')
                    : t('生成领导审核多维表（草稿预览）', 'Publish Leader Bitable (Draft)')}
                </span>
              </Button>

              {(hasLeaderArtifact ||
                Boolean(leaderDetailTable) ||
                batch.status === 'leader_ready' ||
                batch.status === 'archived') && (
                <Button
                  type="button"
                  variant="outline"
                  className="rw-secondary-btn"
                  disabled={configBusy}
                  onClick={onGoToStage6}
                >
                  <span>{t('前往阶段⑥：留底详情', 'Stage 6: Archive Details')}</span>
                  <ArrowRight size={14} />
                </Button>
              )}
            </div>
          </div>

          {(leaderSyncProgress.visible ||
            archiveExcelStatus === 'running' ||
            archiveExcelStatus === 'error') && (
            <WorkflowSyncProgressBanner
              active={publishingBitable || retryingArchive}
              progress={leaderSyncProgress.progress}
              elapsedSeconds={leaderSyncProgress.elapsedSeconds}
              fallbackTitle={t(
                '正在发布「04_领导审核明细」与「05_预算与口径」多维表…',
                'Publishing 04_Leader_Review & 05_Budget_Rules Bitables…',
              )}
              archiveStatus={archiveExcelStatus}
              archiveProgress={archiveExcelProgress}
              onRetryArchive={handleRetryArchiveExcels}
              retryingArchive={retryingArchive}
              retryDisabled={isReadOnly || configBusy}
            />
          )}

          {(leaderDetailTable || leaderBudgetTable) && !isBitablePruned && (
            <div className="rw-bitable-stage-banner">
              <div className="rw-bitable-leader-head">
                <div>
                  <strong>{t('领导审核多维表直达链接', 'Leader Review Bitable Links')}</strong>
                  <span>
                    {t(
                      '替代原 6 页签 Excel：04 表已按「下单确认汇总 / 按款汇总 / 款色汇总 / 数量调整记录 / 仅P0急单」预置 5 个视图，05 表展示 3 区块预算对比与 13 条口径说明',
                      'Replaces 6-sheet Excel: Table 04 includes 5 preset views (Confirmations / By Style / By Color / Adjustments / P0 Urgent); Table 05 covers 3-block budget & 13 rule notes',
                    )}
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rw-secondary-btn"
                  onClick={handleCopyLeaderSummaryMessage}
                >
                  <Copy size={13} />
                  <span>
                    {t('一键复制发给领导的汇总话术', 'Copy Leader Summary & Links')}
                  </span>
                </Button>
              </div>
              <div className="rw-bitable-multi-grid">
                {leaderDetailTable && (
                  <WorkflowBitableLinkChip
                    table={leaderDetailTable}
                    subtitle={t(
                      '含 5 个预设视图：下单确认汇总 / 按款汇总 / 款色汇总 / 数量调整记录 / 仅P0急单',
                      '5 preset views: Confirmations / By Style / By Color / Adjustments / P0 Only',
                    )}
                  />
                )}
                {leaderBudgetTable && (
                  <WorkflowBitableLinkChip
                    table={leaderBudgetTable}
                    subtitle={t(
                      '含 3 区块预算对比与 13 条口径说明（按区块分组）',
                      '3-block budget comparison & 13 rule explanations',
                    )}
                  />
                )}
              </div>
            </div>
          )}
        </OperationalPanel>
        {isActive && contextMenuTarget && (
          <MaintenanceContextMenu
            target={contextMenuTarget}
            onClose={() => setContextMenuTarget(null)}
            currentPage="replenishmentWorkflow"
          />
        )}
      </div>
    );
  },
);

export default Stage5LeaderReviewPanel;
