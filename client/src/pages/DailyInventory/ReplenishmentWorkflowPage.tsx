import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import * as Dialog from '@radix-ui/react-dialog';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  ClipboardCheck,
  LoaderCircle,
  Lock,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  resolveDefaultP0CutoffDate,
  type OrderRoundMode,
  type WorkflowExcelImageMode,
} from '@shared/replenishment-workflow';
import { INVENTORY_ROUTES } from '@/routes/inventory-routes';
import {
  OperationalEmptyState,
  OperationalPage,
  OperationalPageHeader,
  OperationalPanel,
} from '@/components/business-ui/OperationalPage';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useAppBuildReloadGuard } from '@/hooks/use-app-build-update';
import {
  notifyWriteDenial,
  useInventoryAccess,
} from '@/hooks/use-inventory-access';
import { useLocale, tStatic, tfStatic, tdStatic } from '@/i18n';
import { BatchContextMenu, type BatchContextMenuTarget } from './replenishment-workflow/BatchContextMenu';
import { BatchListPanel } from './replenishment-workflow/BatchListPanel';
import { MoldingRulesDrawer } from './replenishment-workflow/MoldingRulesDrawer';
import { Stage1DecisionExportPanel } from './replenishment-workflow/Stage1DecisionExportPanel';
import { Stage2UploadCheckPanel } from './replenishment-workflow/Stage2UploadCheckPanel';
import { Stage34MoldingPanel } from './replenishment-workflow/Stage34MoldingPanel';
import { Stage5LeaderReviewPanel } from './replenishment-workflow/Stage5LeaderReviewPanel';
import { Stage6ArchivePanel } from './replenishment-workflow/Stage6ArchivePanel';
import {
  WorkflowFrostedSelect,
  type WorkflowFrostedSelectOption,
} from './replenishment-workflow/WorkflowFrostedPickers';
import { useBatchDetailReads, useLeaderWriteLock, useStageWriteLock } from './replenishment-workflow/use-workflow-reload-guard';
import { WorkflowStepper } from './replenishment-workflow/WorkflowStepper';
import {
  computeMaxReachedStage,
  createBatch,
  deleteBatch,
  extractWorkflowErrorMessage,
  getBatchDetail,
  getOrderRoundModeOptions,
  listBatches,
  listMoldingRules,
  resolveStageFromBatchStatus,
  translateWorkflowDynamicText,
  type BatchDetailResponse,
  type ReplenishmentBatchViewDto,
  type WorkflowStageNumber,
} from './replenishment-workflow/workflow-api';
import type { WorkflowCatalogImageSource } from './replenishment-workflow/workflow-image-lookup';
import './replenishment-workflow/replenishment-workflow.css';

type SwitchTarget =
  | { kind: 'stage'; stage: WorkflowStageNumber }
  | { kind: 'batch'; id: string }
  | { kind: 'create' }
  | { kind: 'delete'; id: string };

export interface ReplenishmentWorkflowPageProps {
  isActive?: boolean;
  snapshotDate?: string;
  snapshotVersion?: string;
  allSheetItems?: readonly WorkflowCatalogImageSource[];
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function ReplenishmentWorkflowPage({
  isActive = true,
  snapshotDate,
  snapshotVersion,
  allSheetItems = [],
}: ReplenishmentWorkflowPageProps) {
  const { locale, t, tf } = useLocale();
  const access = useInventoryAccess();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryBatchId = searchParams.get('batchId');

  const [batches, setBatches] = useState<ReplenishmentBatchViewDto[]>([]);
  const [batchesLoading, setBatchesLoading] = useState(true);
  const batchListRevision = useRef(0);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(
    queryBatchId,
  );
  const [detail, setDetail] = useState<BatchDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const beginDetail = useBatchDetailReads(selectedBatchId);
  const stage2Write = useStageWriteLock(
    t(
      '补货下单阶段②正在更新决策表，请等待回读完成后再刷新。',
      'Stage 2 is updating the decision sheet. Please wait until reload finishes.',
    ),
  );
  const stage4Write = useStageWriteLock(
    t(
      '正在更新注塑配码或二轮调整，请等待回读完成后再刷新。',
      'Updating molding allocation or round-2 adjustments. Please wait until reload finishes.',
    ),
  );
  const leaderWrite = useLeaderWriteLock();
  const stageStatuses = useMemo(
    () => [stage2Write.status, stage4Write.status, leaderWrite.status],
    [stage2Write.status, stage4Write.status, leaderWrite.status],
  );
  const acceptDetail = useCallback((batchId: string, changes: Partial<BatchDetailResponse>) => {
    if (!beginDetail(batchId)) return;
    setDetail(current => current?.batch.id === batchId ? { ...current, ...changes } : current);
    setDetailLoading(false);
  }, [beginDetail]);

  const [activeStage, setActiveStage] = useState<WorkflowStageNumber>(1);
  const [moldingUnlockedMap, setMoldingUnlockedMap] = useState<
    Record<string, boolean>
  >({});
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [rulesDrawerOpen, setRulesDrawerOpen] = useState(false);
  const [rulesDrawerInitialSearch, setRulesDrawerInitialSearch] = useState('');
  const [rulesDrawerSearchToken, setRulesDrawerSearchToken] = useState(0);
  const [moldingRulesTotal, setMoldingRulesTotal] = useState(0);
  const [excelImageMode, setExcelImageMode] =
    useState<WorkflowExcelImageMode>('embed');
  const [batchContextMenuTarget, setBatchContextMenuTarget] =
    useState<BatchContextMenuTarget | null>(null);

  // 新建批次弹窗状态
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [creatingBatch, setCreatingBatch] = useState(false);
  const [newOrderDate, setNewOrderDate] = useState(getTodayDateString);
  const [newTitle, setNewTitle] = useState('');
  const [newOrderRoundMode, setNewOrderRoundMode] =
    useState<OrderRoundMode>('first_active_round');
  const [newPrevBatchId, setNewPrevBatchId] = useState<string>('');
  const [newP0CutoffDate, setNewP0CutoffDate] = useState(() =>
    resolveDefaultP0CutoffDate(getTodayDateString()),
  );
  const [p0CutoffTouched, setP0CutoffTouched] = useState(false);

  // 删除批次确认弹窗状态
  const [deleteTargetBatch, setDeleteTargetBatch] =
    useState<ReplenishmentBatchViewDto | null>(null);
  const [deleteArchivedConfirmed, setDeleteArchivedConfirmed] = useState(false);
  const [deletingBatch, setDeletingBatch] = useState(false);
  useAppBuildReloadGuard(
    creatingBatch || deletingBatch
      ? t(
          '正在更新补货批次，请等待完成后再刷新。',
          'Updating replenishment batch. Please wait until finished before refreshing.',
        )
      : undefined,
  );

  const [pendingSwitch, setPendingSwitch] = useState<SwitchTarget | null>(null);
  const canSwitch = useCallback((target: SwitchTarget, discard = false) => {
    const statuses = stageStatuses.map(read => read());
    if (creatingBatch || deletingBatch || statuses.includes('writing')) {
      toast.info(
        t(
          '正在更新补货数据，请等待完成后再切换。',
          'Updating replenishment data. Please wait before switching.',
        ),
        { id: 'workflow-switch-blocked' },
      );
      return false;
    }
    // ③和④共用同一编辑面板，切换时保留勾选和二轮调整。
    const keepsDraft = target.kind === 'stage' && (activeStage === 3 || activeStage === 4) &&
      (target.stage === 3 || target.stage === 4);
    if (discard || keepsDraft || !statuses.includes('dirty')) return true;
    setPendingSwitch(target);
    return false;
  }, [creatingBatch, deletingBatch, stageStatuses, activeStage, t]);

  const handleSelectStage = useCallback((stage: WorkflowStageNumber) => {
    if (stage === activeStage) return;
    if (canSwitch({ kind: 'stage', stage })) setActiveStage(stage);
  }, [activeStage, canSwitch]);

  const orderRoundModeOptions = useMemo<WorkflowFrostedSelectOption[]>(
    () => getOrderRoundModeOptions(locale),
    [locale],
  );

  const prevBatchOptions = useMemo<WorkflowFrostedSelectOption[]>(
    () => [
      { value: '', label: t('不关联上一版', 'Do not link previous batch') },
      ...batches.map((b) => ({
        value: b.id,
        label: `${b.batchCode} (${b.orderDate})`,
        hint: b.title
          ? translateWorkflowDynamicText(b.title, locale)
          : undefined,
      })),
    ],
    [batches, locale, t],
  );

  const notifyReadOnly = useCallback(() => {
    notifyWriteDenial(access);
  }, [access]);

  const loadBatches = useCallback(
    async (mode: 'select' | 'reload' | 'background' = 'select') => {
      const revision = ++batchListRevision.current;
      if (mode !== 'background') setBatchesLoading(true);
      try {
        const list = await listBatches(80);
        if (revision !== batchListRevision.current) return;
        setBatches(list);
        // 后台回读可以刷新列表，但不能把当前编辑区切走。
        if (mode !== 'select' || stageStatuses.some(read => read() !== 'idle')) return;
        const target =
          (queryBatchId && list.find((b) => b.id === queryBatchId)?.id) ||
          list.find((b) => b.status !== 'archived')?.id ||
          list[0]?.id ||
          null;
        setSelectedBatchId((prev) => target || prev || null);
      } catch (error) {
        if (mode === 'background' || revision !== batchListRevision.current) return;
        toast.error(
          extractWorkflowErrorMessage(
            error,
            tStatic('加载补货下单批次列表失败', 'Failed to load replenishment batches'),
          ),
        );
      } finally {
        if (revision === batchListRevision.current) setBatchesLoading(false);
      }
    },
    [queryBatchId, stageStatuses],
  );

  const loadDetail = useCallback(
    async (batchId: string, syncStage = false, signal?: AbortSignal) => {
      const current = beginDetail(batchId);
      if (!current) return;
      setDetailLoading(true);
      try {
        const data = await getBatchDetail(batchId, signal);
        if (!current() || signal?.aborted) return;
        setDetail(data);
        if (syncStage) setActiveStage(resolveStageFromBatchStatus(data.batch.status));
      } catch (error) {
        if (current() && !signal?.aborted) {
          toast.error(
            extractWorkflowErrorMessage(
              error,
              tStatic('加载批次详情失败', 'Failed to load batch details'),
            ),
          );
        }
      } finally {
        if (current()) setDetailLoading(false);
      }
    },
    [beginDetail],
  );

  useEffect(() => {
    if (!isActive) {
      setBatchContextMenuTarget(null);
      return;
    }
    void loadBatches();
    void listMoldingRules()
      .then((res) => setMoldingRulesTotal(res.total))
      .catch(() => undefined);
  }, [isActive, loadBatches]);

  useEffect(() => {
    setDetail(null);
    if (!selectedBatchId) {
      setDetailLoading(false);
      return;
    }
    const controller = new AbortController();
    void loadDetail(selectedBatchId, true, controller.signal);
    return () => controller.abort();
  }, [selectedBatchId, loadDetail]);

  const selectBatch = useCallback(
    (batchId: string) => {
      batchListRevision.current += 1;
      setBatchesLoading(false);
      setSelectedBatchId(batchId);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set('batchId', batchId);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const handleSelectBatch = useCallback((batchId: string) => {
    if (batchId !== selectedBatchId && canSwitch({ kind: 'batch', id: batchId })) selectBatch(batchId);
  }, [canSwitch, selectBatch, selectedBatchId]);

  const refreshCurrentBatch = useCallback(async () => {
    if (!selectedBatchId) return;
    await Promise.all([
      loadDetail(selectedBatchId, false),
      loadBatches('background'),
    ]);
  }, [selectedBatchId, loadBatches, loadDetail]);

  const handleOpenCreateModal = useCallback(() => {
    if (access.isReadOnly) {
      notifyReadOnly();
      return;
    }
    const today = getTodayDateString();
    setNewOrderDate(today);
    setNewTitle(
      tfStatic('{date} 四国补货下单', '{date} 4-Country Replenishment', {
        date: today,
      }),
    );
    setNewOrderRoundMode('first_active_round');
    setNewPrevBatchId(batches[0]?.id ?? '');
    setNewP0CutoffDate(resolveDefaultP0CutoffDate(today));
    setP0CutoffTouched(false);
    setCreateModalOpen(true);
  }, [access.isReadOnly, batches, notifyReadOnly]);

  const handleOpenCreateFromBatch = useCallback(
    (baseBatch: ReplenishmentBatchViewDto) => {
      if (access.isReadOnly) {
        notifyReadOnly();
        return;
      }
      const today = getTodayDateString();
      setNewOrderDate(today);
      setNewTitle(
        tfStatic('{date} 四国补货下单', '{date} 4-Country Replenishment', {
          date: today,
        }),
      );
      setNewOrderRoundMode(baseBatch.orderRoundMode || 'first_active_round');
      setNewPrevBatchId(baseBatch.id);
      setNewP0CutoffDate(resolveDefaultP0CutoffDate(today));
      setP0CutoffTouched(false);
      setCreateModalOpen(true);
    },
    [access.isReadOnly, notifyReadOnly],
  );

  const handleOpenRulesDrawer = useCallback((initialSearch?: string) => {
    if (typeof initialSearch === 'string') {
      setRulesDrawerInitialSearch(initialSearch.trim());
      setRulesDrawerSearchToken((prev) => prev + 1);
    }
    setRulesDrawerOpen(true);
  }, []);

  const handleBatchContextMenu = useCallback(
    (
      event: React.MouseEvent<HTMLDivElement>,
      batch: ReplenishmentBatchViewDto,
    ) => {
      event.preventDefault();
      event.stopPropagation();
      setBatchContextMenuTarget({
        batch,
        x: event.clientX,
        y: event.clientY,
      });
    },
    [],
  );

  const handleCreateBatchSubmit = async (discard = false) => {
    if (access.isReadOnly) {
      notifyReadOnly();
      return;
    }
    if (!canSwitch({ kind: 'create' }, discard)) return;
    setCreatingBatch(true);
    try {
      const res = await createBatch({
        orderDate: newOrderDate || undefined,
        title: newTitle.trim() || undefined,
        orderRoundMode: newOrderRoundMode,
        prevBatchId: newPrevBatchId || null,
        p0CutoffDate: newP0CutoffDate || undefined,
      });
      setCreateModalOpen(false);
      toast.success(
        tfStatic(
          '已创建补货批次 {code}',
          'Created replenishment batch {code}',
          { code: res.batch.batchCode },
        ),
      );
      selectBatch(res.batch.id);
      setActiveStage(1);
      await loadBatches('reload');
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('创建补货批次失败', 'Failed to create batch'),
        ),
      );
    } finally {
      setCreatingBatch(false);
    }
  };

  const handleRequestDeleteBatch = useCallback(
    (batch: ReplenishmentBatchViewDto) => {
      if (access.isReadOnly) {
        notifyReadOnly();
        return;
      }
      setDeleteArchivedConfirmed(false);
      setDeleteTargetBatch(batch);
    },
    [access.isReadOnly, notifyReadOnly],
  );

  const handleConfirmDeleteBatch = async (discard = false) => {
    if (!deleteTargetBatch || access.isReadOnly) return;
    if (deleteTargetBatch.status === 'archived' && !deleteArchivedConfirmed) {
      return;
    }
    const target = deleteTargetBatch;
    if (target.id === selectedBatchId && !canSwitch({ kind: 'delete', id: target.id }, discard)) return;
    setDeletingBatch(true);
    try {
      const res = await deleteBatch(
        target.id,
        target.status === 'archived' && deleteArchivedConfirmed,
      );
      setDeleteTargetBatch(null);
      if (res.warning) {
        toast.warning(
          tfStatic(
            '批次 {code} 已删除（{warning}）',
            'Batch {code} deleted ({warning})',
            { code: target.batchCode, warning: tdStatic(res.warning) },
          ),
        );
      } else {
        toast.success(
          tfStatic(
            '已彻底删除批次 {code} 及关联数据/多维表',
            'Permanently deleted batch {code} and linked artifacts/Bitables',
            { code: target.batchCode },
          ),
        );
      }

      const remaining = batches.filter((b) => b.id !== target.id);
      const nextPreferredId =
        selectedBatchId === target.id
          ? remaining[0]?.id ?? null
          : selectedBatchId;
      setBatches(remaining);
      if (selectedBatchId === target.id) {
        setSelectedBatchId(nextPreferredId);
        setDetail(null);
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            if (nextPreferredId) next.set('batchId', nextPreferredId);
            else next.delete('batchId');
            return next;
          },
          { replace: true },
        );
      }
      await loadBatches('reload');
    } catch (error) {
      toast.error(
        extractWorkflowErrorMessage(
          error,
          tStatic('删除补货批次失败', 'Failed to delete batch'),
        ),
      );
    } finally {
      setDeletingBatch(false);
    }
  };

  const confirmSwitch = () => {
    const target = pendingSwitch;
    setPendingSwitch(null);
    if (!target) return;
    if (target.kind === 'create') {
      if (createModalOpen) void handleCreateBatchSubmit(true);
    } else if (target.kind === 'delete') {
      if (target.id === deleteTargetBatch?.id) void handleConfirmDeleteBatch(true);
    } else if (canSwitch(target, true)) {
      if (target.kind === 'stage') setActiveStage(target.stage);
      else selectBatch(target.id);
    }
  };

  const maxReachedStage = useMemo(() => {
    if (!detail) return 1;
    const unlocked = Boolean(moldingUnlockedMap[detail.batch.id]);
    return computeMaxReachedStage(detail, unlocked);
  }, [detail, moldingUnlockedMap]);

  const isBatchArchived = detail?.batch.status === 'archived';
  const isStageLocked = access.isReadOnly || Boolean(isBatchArchived);

  return (
    <OperationalPage className="rw-page">
      <OperationalPageHeader
        eyebrow="REPLENISHMENT WORKFLOW · 6 STAGES · V10"
        title={t('补货下单全流程工作台', 'Replenishment & Ordering Workbench')}
        description={tf(
          '快照 {snapshot}{version} · {engine} · 从 41 列决策表、回填校验、注塑配码、二轮调整到领导审核与定稿归档',
          'Snapshot {snapshot}{version} · {engine} · End-to-end 41-col decisions, pull validation, molding allocation, round-2 adjustments, approval & archive',
          {
            snapshot: detail?.batch.snapshotDate || snapshotDate || '—',
            version: snapshotVersion ? ` (${snapshotVersion})` : '',
            engine: detail?.batch
              ? detail.batch.quantitySourceMode === 'v9_order_plan'
                ? t('历史 V9 兼容批次', 'Legacy V9 Batch')
                : t('V10 引擎批次', 'V10 Engine Batch')
              : t('默认启用 V10 引擎', 'V10 Engine Default'),
          },
        )}
        aside={
          <div className="rw-header-actions">
            {access.isReadOnly && (
              <span
                className="rw-readonly-pill"
                title={t(
                  '当前角色仅支持查看与下载',
                  'Current role supports view & download only',
                )}
              >
                <Lock size={12} aria-hidden="true" />
                <span>{t('只读视图', 'Read-only')}</span>
              </span>
            )}
            <Link
              to={INVENTORY_ROUTES.fourCountryReplenishment}
              className="inline-flex items-center gap-1 h-[30px] px-2.5 text-xs font-medium rounded-md border border-border bg-card text-foreground hover:bg-muted transition-colors whitespace-nowrap"
              title={t(
                '前往四国补货看板查看双轨模拟与风险分布',
                'Open 4-Country Replenishment Board for simulation & risk distribution',
              )}
            >
              <span>{t('四国补货看板', '4-Country Replenishment')}</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
            <Button
              type="button"
              variant="outline"
              className="rw-secondary-btn"
              onClick={() => handleOpenRulesDrawer()}
            >
              <Settings2 size={14} aria-hidden="true" />
              <span>{t('配码规则库', 'Molding Rules')}</span>
              {moldingRulesTotal > 0 && (
                <span className="rw-btn-count font-mono">
                  {moldingRulesTotal}
                </span>
              )}
            </Button>
            <Button
              type="button"
              className="rw-primary-btn"
              disabled={access.isReadOnly}
              onClick={handleOpenCreateModal}
            >
              <Plus size={14} aria-hidden="true" />
              <span>{t('新建补货批次', 'New Batch')}</span>
            </Button>
          </div>
        }
      />

      <div className="rw-workspace">
        <BatchListPanel
          batches={batches}
          selectedBatchId={selectedBatchId}
          loading={batchesLoading}
          collapsed={sidebarCollapsed}
          isReadOnly={access.isReadOnly}
          onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
          onSelectBatch={handleSelectBatch}
          onOpenCreateBatch={handleOpenCreateModal}
          onRequestDeleteBatch={handleRequestDeleteBatch}
          onBatchContextMenu={handleBatchContextMenu}
        />

        <main className="rw-main-workspace">
          {!selectedBatchId || (!detail && !detailLoading) ? (
            <OperationalPanel className="rw-panel rw-empty-stage-panel">
              <OperationalEmptyState>
                <div className="rw-empty-stage-box">
                  <ClipboardCheck size={28} aria-hidden="true" />
                  <strong>
                    {batches.length === 0
                      ? t('尚未创建补货下单批次', 'No Replenishment Batches Yet')
                      : t('请选择左侧补货批次查看流程', 'Select a Batch from the Sidebar')}
                  </strong>
                  <p>
                    {t(
                      '点击右上角「新建补货批次」，系统将基于最新四国补货快照自动生成 41 列决策明细并关联上一版决策记录。',
                      'Click "New Batch" in the top right to generate the 41-column decision sheet from the latest 4-country snapshot and link prior batch decisions.',
                    )}
                  </p>
                  {batches.length === 0 && (
                    <Button
                      type="button"
                      className="rw-primary-btn"
                      disabled={access.isReadOnly}
                      onClick={handleOpenCreateModal}
                    >
                      <Plus size={14} />
                      <span>{t('立即新建补货批次', 'Create First Batch')}</span>
                    </Button>
                  )}
                </div>
              </OperationalEmptyState>
            </OperationalPanel>
          ) : detailLoading && !detail ? (
            <OperationalPanel className="rw-panel rw-empty-stage-panel">
              <div className="rw-loading-box">
                <LoaderCircle size={22} className="animate-spin" />
                <span>{t('正在加载批次工作台数据…', 'Loading batch workspace data…')}</span>
              </div>
            </OperationalPanel>
          ) : detail ? (
            <>
              <div className="rw-stepper-row">
                <WorkflowStepper
                  batch={detail.batch}
                  activeStage={activeStage}
                  maxReachedStage={maxReachedStage}
                  onSelectStage={handleSelectStage}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="rw-refresh-btn"
                  disabled={detailLoading}
                  title={t('刷新当前批次数据', 'Refresh current batch')}
                  aria-label={t('刷新当前批次数据', 'Refresh current batch')}
                  onClick={refreshCurrentBatch}
                >
                  <RefreshCw
                    size={14}
                    className={detailLoading ? 'animate-spin' : undefined}
                  />
                </Button>
              </div>

              {activeStage === 1 && (
                <Stage1DecisionExportPanel
                  batch={detail.batch}
                  rows={detail.rows}
                  catalogItems={allSheetItems}
                  imageMode={excelImageMode}
                  onImageModeChange={setExcelImageMode}
                  isActive={isActive}
                  isReadOnly={access.isReadOnly}
                  onNotifyReadOnly={notifyReadOnly}
                  onOpenRulesDrawer={handleOpenRulesDrawer}
                  onExported={refreshCurrentBatch}
                  onGoToStage2={() => handleSelectStage(2)}
                />
              )}

              {activeStage === 2 && (
                <Stage2UploadCheckPanel
                  batch={detail.batch}
                  rows={detail.rows}
                  catalogItems={allSheetItems}
                  validation={detail.validation}
                  writeLock={stage2Write}
                  onRowsSaved={({ rows, validation }) => acceptDetail(detail.batch.id, { rows, validation })}
                  isActive={isActive}
                  isLocked={isStageLocked}
                  isReadOnly={access.isReadOnly}
                  onNotifyReadOnly={notifyReadOnly}
                  onOpenRulesDrawer={handleOpenRulesDrawer}
                  onDataUpdated={refreshCurrentBatch}
                  onAdvancedToMolding={async () => {
                    setMoldingUnlockedMap((prev) => ({
                      ...prev,
                      [detail.batch.id]: true,
                    }));
                    await refreshCurrentBatch();
                    setActiveStage(3);
                  }}
                />
              )}

              {(activeStage === 3 || activeStage === 4) && (
                <Stage34MoldingPanel
                  batch={detail.batch}
                  rows={detail.rows}
                  catalogItems={allSheetItems}
                  moldingRun={detail.moldingRun}
                  writeLock={stage4Write}
                  onMoldingSaved={({ rows, moldingRun, batch }) => acceptDetail(detail.batch.id, { rows, moldingRun, batch })}
                  moldingRulesTotal={moldingRulesTotal}
                  subStep={activeStage}
                  imageMode={excelImageMode}
                  onImageModeChange={setExcelImageMode}
                  isActive={isActive}
                  isLocked={isStageLocked}
                  isReadOnly={access.isReadOnly}
                  onNotifyReadOnly={notifyReadOnly}
                  onOpenRulesDrawer={handleOpenRulesDrawer}
                  onDataUpdated={refreshCurrentBatch}
                  onGoToStage4={() => handleSelectStage(4)}
                  onGoToStage5={() => handleSelectStage(5)}
                />
              )}

              {activeStage === 5 && (
                <Stage5LeaderReviewPanel
                  batch={detail.batch}
                  rows={detail.rows}
                  leaderConfig={detail.leaderConfig}
                  writeLock={leaderWrite}
                  onConfigSaved={({ batch, leaderConfig, budgetPreview }) =>
                    acceptDetail(detail.batch.id, { batch, leaderConfig, budgetPreview })}
                  budgetPreview={detail.budgetPreview ?? null}
                  artifacts={detail.artifacts}
                  imageMode={excelImageMode}
                  onImageModeChange={setExcelImageMode}
                  isActive={isActive}
                  isLocked={isStageLocked}
                  isReadOnly={access.isReadOnly}
                  onNotifyReadOnly={notifyReadOnly}
                  onDataUpdated={refreshCurrentBatch}
                  onGoToStage6={() => handleSelectStage(6)}
                />
              )}

              {activeStage === 6 && (
                <Stage6ArchivePanel
                  batch={detail.batch}
                  artifacts={detail.artifacts}
                  imageMode={excelImageMode}
                  isReadOnly={access.isReadOnly}
                  onNotifyReadOnly={notifyReadOnly}
                  onArchived={refreshCurrentBatch}
                />
              )}
            </>
          ) : null}
        </main>
      </div>

      <MoldingRulesDrawer
        open={rulesDrawerOpen}
        rows={detail?.rows}
        catalogItems={allSheetItems}
        initialSearch={rulesDrawerInitialSearch}
        initialSearchToken={rulesDrawerSearchToken}
        isReadOnly={access.isReadOnly}
        onNotifyReadOnly={notifyReadOnly}
        onClose={() => setRulesDrawerOpen(false)}
        onRulesChanged={setMoldingRulesTotal}
      />

      {isActive && batchContextMenuTarget && (
        <BatchContextMenu
          target={batchContextMenuTarget}
          selectedBatchId={selectedBatchId}
          isReadOnly={access.isReadOnly}
          imageMode={excelImageMode}
          onClose={() => setBatchContextMenuTarget(null)}
          onSelectBatch={handleSelectBatch}
          onRefreshBatch={refreshCurrentBatch}
          onCreateFromBatch={handleOpenCreateFromBatch}
          onRequestDeleteBatch={handleRequestDeleteBatch}
        />
      )}

      {/* 新建补货批次弹窗 */}
      {createModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="rw-modal-backdrop"
            role="presentation"
            onClick={() => !creatingBatch && setCreateModalOpen(false)}
          >
            <div
              className="rw-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="rw-create-batch-title"
              onClick={(event) => event.stopPropagation()}
            >
              <header className="rw-modal-header">
                <div>
                  <h2 id="rw-create-batch-title">
                    {t('新建补货下单批次', 'Create Replenishment Batch')}
                  </h2>
                  <p>
                    {t(
                      '基于最新四国补货快照生成 41 列待确认决策表',
                      'Generate a 41-column pending decision sheet from the latest 4-country snapshot',
                    )}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="rw-icon-btn-sm"
                  disabled={creatingBatch}
                  onClick={() => setCreateModalOpen(false)}
                  aria-label={t('关闭弹窗', 'Close modal')}
                >
                  <X size={16} />
                </Button>
              </header>

              <form onSubmit={event => { event.preventDefault(); void handleCreateBatchSubmit(); }} className="rw-modal-body">
                <label className="rw-form-field">
                  <span>{t('下单日期', 'Order Date')}</span>
                  <input
                    type="date"
                    className="rw-input font-mono"
                    value={newOrderDate}
                    required
                    onChange={(event) => {
                      const nextDate = event.target.value;
                      setNewOrderDate(nextDate);
                      if (!p0CutoffTouched && nextDate) {
                        setNewP0CutoffDate(resolveDefaultP0CutoffDate(nextDate));
                      }
                    }}
                  />
                </label>

                <label className="rw-form-field">
                  <span>{t('批次名称', 'Batch Title')}</span>
                  <input
                    type="text"
                    className="rw-input"
                    value={newTitle}
                    placeholder={t(
                      '例如：2026-11-23 四国补货下单',
                      'e.g. 2026-11-23 4-Country Replenishment',
                    )}
                    onChange={(event) => setNewTitle(event.target.value)}
                  />
                </label>

                <div className="rw-form-field">
                  <span>{t('V10 建议下单取数口径', 'V10 Suggestion Basis')}</span>
                  <WorkflowFrostedSelect
                    value={newOrderRoundMode}
                    options={orderRoundModeOptions}
                    size="field"
                    ariaLabel={t('V10 建议下单取数口径', 'V10 Suggestion Basis')}
                    onChange={(val) =>
                      setNewOrderRoundMode(val as OrderRoundMode)
                    }
                  />
                  <small className="text-[11px] text-muted-foreground leading-snug">
                    {t(
                      '新建批次默认启用 V10 引擎：单国保留精确整数建议量，阶段③进注塑配码前按 SKU 四国合并执行两级 20 整倍数配码，采用表 5B 预计出货日与 22 款 asT 小写显示。',
                      'V10 is enabled by default: keeps exact per-country integer suggestions, applies 2-level 20-pair SKU rounding across 4 sites in Stage 3, and uses Table 5B ETDs with lowercase asT codes.',
                    )}
                  </small>
                </div>

                <div className="rw-form-field">
                  <span>
                    {t(
                      '关联上一版决策批次（用于填充 AN 列）',
                      'Link Previous Decision Batch (fills col AN)',
                    )}
                  </span>
                  <WorkflowFrostedSelect
                    value={newPrevBatchId}
                    options={prevBatchOptions}
                    size="field"
                    className="font-mono"
                    searchable={batches.length > 5}
                    searchPlaceholder={t(
                      '搜索批号 / 日期 / 标题…',
                      'Search code / date / title…',
                    )}
                    ariaLabel={t('关联上一版决策批次', 'Link previous batch')}
                    onChange={(val) => setNewPrevBatchId(val)}
                  />
                </div>

                <label className="rw-form-field">
                  <span>
                    {t(
                      '默认 P0 断货保底截止日（默认下单日 +60 天）',
                      'Default P0 Stockout Guarantee Cutoff (Order Date + 60d)',
                    )}
                  </span>
                  <input
                    type="date"
                    className="rw-input font-mono"
                    value={newP0CutoffDate}
                    onChange={(event) => {
                      const nextVal = event.target.value;
                      setP0CutoffTouched(Boolean(nextVal));
                      setNewP0CutoffDate(nextVal);
                    }}
                  />
                </label>

                <footer className="rw-modal-footer">
                  <Button
                    type="button"
                    variant="outline"
                    className="rw-secondary-btn"
                    disabled={creatingBatch}
                    onClick={() => setCreateModalOpen(false)}
                  >
                    {t('取消', 'Cancel')}
                  </Button>
                  <Button
                    type="submit"
                    className="rw-primary-btn"
                    disabled={creatingBatch}
                  >
                    {creatingBatch ? (
                      <LoaderCircle size={14} className="animate-spin" />
                    ) : (
                      <Plus size={14} />
                    )}
                    <span>
                      {t('确认建批并生成决策表', 'Create Batch & Generate Sheet')}
                    </span>
                  </Button>
                </footer>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* 删除补货批次确认弹窗 */}
      {deleteTargetBatch &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="rw-modal-backdrop"
            role="presentation"
            onClick={() => !deletingBatch && setDeleteTargetBatch(null)}
          >
            <div
              className="rw-modal rw-delete-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="rw-delete-batch-title"
              onClick={(event) => event.stopPropagation()}
            >
              <header className="rw-modal-header">
                <div>
                  <h2 id="rw-delete-batch-title" className="rw-delete-modal-title">
                    <AlertTriangle size={16} aria-hidden="true" />
                    <span>{t('删除补货下单批次', 'Delete Replenishment Batch')}</span>
                  </h2>
                  <p>
                    {t(
                      '此操作不可恢复，将联动清理工作台明细与归档多维表',
                      'This action is irreversible and removes workbench rows and linked archive Bitables.',
                    )}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="rw-icon-btn-sm"
                  disabled={deletingBatch}
                  onClick={() => setDeleteTargetBatch(null)}
                  aria-label={t('关闭弹窗', 'Close modal')}
                >
                  <X size={16} />
                </Button>
              </header>

              <div className="rw-modal-body">
                <div className="rw-delete-summary-card">
                  <div className="rw-delete-summary-row">
                    <span>{t('批次号', 'Batch Code')}</span>
                    <strong className="font-mono">
                      {deleteTargetBatch.batchCode}
                    </strong>
                  </div>
                  <div className="rw-delete-summary-row">
                    <span>{t('批次名称', 'Batch Title')}</span>
                    <strong>
                      {deleteTargetBatch.title
                        ? translateWorkflowDynamicText(
                            deleteTargetBatch.title,
                            locale,
                          )
                        : '—'}
                    </strong>
                  </div>
                  <div className="rw-delete-summary-row">
                    <span>{t('下单日期', 'Order Date')}</span>
                    <strong className="font-mono">
                      {deleteTargetBatch.orderDate}
                    </strong>
                  </div>
                </div>

                <ul className="rw-delete-scope-list">
                  <li>
                    {t(
                      '删除该批次的 41 列决策明细、注塑配码计算记录及关联产物',
                      'Delete 41-col decision rows, molding calculation runs, and batch artifacts',
                    )}
                  </li>
                  <li>
                    {t(
                      '清理对象存储中已保存的阶段 Excel 导出与上传文件',
                      'Clean up exported and uploaded Excel files in object storage',
                    )}
                  </li>
                  <li>
                    {deleteTargetBatch.bitableMeta && !deleteTargetBatch.bitablePrunedAt
                      ? t(
                          '联动删除「补货下单归档库」中的对应数据表、空日期文件夹及总台账行',
                          'Remove linked Bitable sheets, empty date folder, and master ledger rows in Archive Library',
                        )
                      : t(
                          '清理总台账中关联该批次的索引记录（如有）',
                          'Clean up master ledger index entries for this batch (if any)',
                        )}
                  </li>
                  <li>
                    {t(
                      '解除后续批次对该批次的「上一版决策」关联（不删除其他批次）',
                      'Unlink later batches pointing to this batch as previous decision (without deleting other batches)',
                    )}
                  </li>
                </ul>

                {deleteTargetBatch.status === 'archived' && (
                  <div className="rw-delete-archived-warning">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <div>
                      <strong>
                        {t(
                          '警告：该批次属于已定稿归档批次！',
                          'Warning: This is a finalized & archived batch!',
                        )}
                      </strong>
                      <p>
                        {t(
                          '删除后该批次在在线多维表和对象存储的全部留底都将被永久清除且无法找回。',
                          'Deleting it will permanently purge all online Bitable tables and stored Excel artifacts with no recovery.',
                        )}
                      </p>
                      <label className="rw-checkbox-label mt-2">
                        <Checkbox
                          checked={deleteArchivedConfirmed}
                          disabled={deletingBatch}
                          onCheckedChange={(checked) =>
                            setDeleteArchivedConfirmed(checked === true)
                          }
                        />
                        <span>
                          {t(
                            '我确认彻底删除该已归档批次及对应多维表留底',
                            'I confirm permanently deleting this archived batch and its Bitable archive',
                          )}
                        </span>
                      </label>
                    </div>
                  </div>
                )}

                <footer className="rw-modal-footer">
                  <Button
                    type="button"
                    variant="outline"
                    className="rw-secondary-btn"
                    disabled={deletingBatch}
                    onClick={() => setDeleteTargetBatch(null)}
                  >
                    {t('取消', 'Cancel')}
                  </Button>
                  <Button
                    type="button"
                    className="rw-danger-btn"
                    disabled={
                      deletingBatch ||
                      (deleteTargetBatch.status === 'archived' &&
                        !deleteArchivedConfirmed)
                    }
                    onClick={() => void handleConfirmDeleteBatch()}
                  >
                    {deletingBatch ? (
                      <LoaderCircle size={14} className="animate-spin" />
                    ) : (
                      <Trash2 size={14} />
                    )}
                    <span>{t('确认彻底删除', 'Confirm Permanent Delete')}</span>
                  </Button>
                </footer>
              </div>
            </div>
          </div>,
          document.body,
        )}
      {isActive && pendingSwitch && (
        <Dialog.Root open onOpenChange={open => { if (!open) setPendingSwitch(null); }}>
          <Dialog.Portal>
            <Dialog.Overlay className="rw-modal-backdrop">
              <Dialog.Content className="rw-modal">
                <header className="rw-modal-header">
                  <Dialog.Title>
                    {t('放弃当前步骤的修改？', 'Discard changes in current stage?')}
                  </Dialog.Title>
                </header>
                <div className="rw-modal-body">
                  <Dialog.Description>
                    {t(
                      '切换后，当前步骤未保存的修改将丢失。',
                      'Unsaved edits in the current stage will be lost after switching.',
                    )}
                  </Dialog.Description>
                  <footer className="rw-modal-footer">
                    <Button type="button" variant="outline" onClick={() => setPendingSwitch(null)}>
                      {t('继续编辑', 'Continue Editing')}
                    </Button>
                    <Button type="button" className="rw-danger-btn" onClick={confirmSwitch}>
                      {pendingSwitch.kind === 'delete'
                        ? t('放弃修改并删除批次', 'Discard & Delete Batch')
                        : t('放弃修改并切换', 'Discard & Switch')}
                    </Button>
                  </footer>
                </div>
              </Dialog.Content>
            </Dialog.Overlay>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </OperationalPage>
  );
}
