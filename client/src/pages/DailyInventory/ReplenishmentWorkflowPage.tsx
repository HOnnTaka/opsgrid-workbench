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
  ORDER_ROUND_MODE_LABELS,
  computeMaxReachedStage,
  createBatch,
  deleteBatch,
  extractWorkflowErrorMessage,
  getBatchDetail,
  listBatches,
  listMoldingRules,
  resolveStageFromBatchStatus,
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
  const stage2Write = useStageWriteLock('补货下单阶段②正在更新决策表，请等待回读完成后再刷新。');
  const stage4Write = useStageWriteLock('正在更新注塑配码或二轮调整，请等待回读完成后再刷新。');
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
  useAppBuildReloadGuard(creatingBatch || deletingBatch ? '正在更新补货批次，请等待完成后再刷新。' : undefined);

  const [pendingSwitch, setPendingSwitch] = useState<SwitchTarget | null>(null);
  const canSwitch = useCallback((target: SwitchTarget, discard = false) => {
    const statuses = stageStatuses.map(read => read());
    if (creatingBatch || deletingBatch || statuses.includes('writing')) {
      toast.info('正在更新补货数据，请等待完成后再切换。', { id: 'workflow-switch-blocked' });
      return false;
    }
    // ③和④共用同一编辑面板，切换时保留勾选和二轮调整。
    const keepsDraft = target.kind === 'stage' && (activeStage === 3 || activeStage === 4) &&
      (target.stage === 3 || target.stage === 4);
    if (discard || keepsDraft || !statuses.includes('dirty')) return true;
    setPendingSwitch(target);
    return false;
  }, [creatingBatch, deletingBatch, stageStatuses, activeStage]);

  const handleSelectStage = useCallback((stage: WorkflowStageNumber) => {
    if (stage === activeStage) return;
    if (canSwitch({ kind: 'stage', stage })) setActiveStage(stage);
  }, [activeStage, canSwitch]);

  const orderRoundModeOptions = useMemo<WorkflowFrostedSelectOption[]>(
    () =>
      (
        Object.entries(ORDER_ROUND_MODE_LABELS) as Array<
          [OrderRoundMode, string]
        >
      ).map(([mode, label]) => ({
        value: mode,
        label,
      })),
    [],
  );

  const prevBatchOptions = useMemo<WorkflowFrostedSelectOption[]>(
    () => [
      { value: '', label: '不关联上一版' },
      ...batches.map((b) => ({
        value: b.id,
        label: `${b.batchCode} (${b.orderDate})`,
        hint: b.title || undefined,
      })),
    ],
    [batches],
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
          extractWorkflowErrorMessage(error, '加载补货下单批次列表失败'),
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
        if (current() && !signal?.aborted) toast.error(extractWorkflowErrorMessage(error, '加载批次详情失败'));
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
    setNewTitle(`${today} 四国补货下单`);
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
      setNewTitle(`${today} 四国补货下单`);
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
      toast.success(`已创建补货批次 ${res.batch.batchCode}`);
      selectBatch(res.batch.id);
      setActiveStage(1);
      await loadBatches('reload');
    } catch (error) {
      toast.error(extractWorkflowErrorMessage(error, '创建补货批次失败'));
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
        toast.warning(`批次 ${target.batchCode} 已删除（${res.warning}）`);
      } else {
        toast.success(`已彻底删除批次 ${target.batchCode} 及关联数据/多维表`);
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
      toast.error(extractWorkflowErrorMessage(error, '删除补货批次失败'));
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
        title="补货下单全流程工作台"
        description={`快照 ${detail?.batch.snapshotDate || snapshotDate || '—'}${snapshotVersion ? ` (${snapshotVersion})` : ''} · ${detail?.batch ? (detail.batch.quantitySourceMode === 'v9_order_plan' ? '历史 V9 兼容批次' : 'V10 引擎批次') : '默认启用 V10 引擎'} · 从 41 列决策表、回填校验、注塑配码、二轮调整到领导审核与定稿归档`}
        aside={
          <div className="rw-header-actions">
            {access.isReadOnly && (
              <span className="rw-readonly-pill" title="当前角色仅支持查看与下载">
                <Lock size={12} aria-hidden="true" />
                <span>只读视图</span>
              </span>
            )}
            <Link
              to={INVENTORY_ROUTES.fourCountryReplenishment}
              className="inline-flex items-center gap-1 h-[30px] px-2.5 text-xs font-medium rounded-md border border-border bg-card text-foreground hover:bg-muted transition-colors whitespace-nowrap"
              title="前往四国补货看板查看双轨模拟与风险分布"
            >
              <span>四国补货看板</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
            <Button
              type="button"
              variant="outline"
              className="rw-secondary-btn"
              onClick={() => handleOpenRulesDrawer()}
            >
              <Settings2 size={14} aria-hidden="true" />
              <span>配码规则库</span>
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
              <span>新建补货批次</span>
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
                      ? '尚未创建补货下单批次'
                      : '请选择左侧补货批次查看流程'}
                  </strong>
                  <p>
                    点击右上角「新建补货批次」，系统将基于最新四国补货快照自动生成
                    41 列决策明细并关联上一版决策记录。
                  </p>
                  {batches.length === 0 && (
                    <Button
                      type="button"
                      className="rw-primary-btn"
                      disabled={access.isReadOnly}
                      onClick={handleOpenCreateModal}
                    >
                      <Plus size={14} />
                      <span>立即新建补货批次</span>
                    </Button>
                  )}
                </div>
              </OperationalEmptyState>
            </OperationalPanel>
          ) : detailLoading && !detail ? (
            <OperationalPanel className="rw-panel rw-empty-stage-panel">
              <div className="rw-loading-box">
                <LoaderCircle size={22} className="animate-spin" />
                <span>正在加载批次工作台数据…</span>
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
                  title="刷新当前批次数据"
                  aria-label="刷新当前批次数据"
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
                  <h2 id="rw-create-batch-title">新建补货下单批次</h2>
                  <p>基于最新四国补货快照生成 41 列待确认决策表</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="rw-icon-btn-sm"
                  disabled={creatingBatch}
                  onClick={() => setCreateModalOpen(false)}
                  aria-label="关闭弹窗"
                >
                  <X size={16} />
                </Button>
              </header>

              <form onSubmit={event => { event.preventDefault(); void handleCreateBatchSubmit(); }} className="rw-modal-body">
                <label className="rw-form-field">
                  <span>下单日期</span>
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
                  <span>批次名称</span>
                  <input
                    type="text"
                    className="rw-input"
                    value={newTitle}
                    placeholder="例如：2026-11-23 四国补货下单"
                    onChange={(event) => setNewTitle(event.target.value)}
                  />
                </label>

                <div className="rw-form-field">
                  <span>V10 建议下单取数口径</span>
                  <WorkflowFrostedSelect
                    value={newOrderRoundMode}
                    options={orderRoundModeOptions}
                    size="field"
                    ariaLabel="V10 建议下单取数口径"
                    onChange={(val) =>
                      setNewOrderRoundMode(val as OrderRoundMode)
                    }
                  />
                  <small className="text-[11px] text-muted-foreground leading-snug">
                    新建批次默认启用 V10 引擎：单国保留精确整数建议量，阶段③进注塑配码前按 SKU 四国合并执行两级 20 整倍数配码，采用表 5B 预计出货日与 22 款 asT 小写显示。
                  </small>
                </div>

                <div className="rw-form-field">
                  <span>关联上一版决策批次（用于填充 AN 列）</span>
                  <WorkflowFrostedSelect
                    value={newPrevBatchId}
                    options={prevBatchOptions}
                    size="field"
                    className="font-mono"
                    searchable={batches.length > 5}
                    searchPlaceholder="搜索批号 / 日期 / 标题…"
                    ariaLabel="关联上一版决策批次"
                    onChange={(val) => setNewPrevBatchId(val)}
                  />
                </div>

                <label className="rw-form-field">
                  <span>默认 P0 断货保底截止日（默认下单日 +60 天）</span>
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
                    取消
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
                    <span>确认建批并生成决策表</span>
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
                    <span>删除补货下单批次</span>
                  </h2>
                  <p>此操作不可恢复，将联动清理工作台明细与归档多维表</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="rw-icon-btn-sm"
                  disabled={deletingBatch}
                  onClick={() => setDeleteTargetBatch(null)}
                  aria-label="关闭弹窗"
                >
                  <X size={16} />
                </Button>
              </header>

              <div className="rw-modal-body">
                <div className="rw-delete-summary-card">
                  <div className="rw-delete-summary-row">
                    <span>批次号</span>
                    <strong className="font-mono">
                      {deleteTargetBatch.batchCode}
                    </strong>
                  </div>
                  <div className="rw-delete-summary-row">
                    <span>批次名称</span>
                    <strong>{deleteTargetBatch.title || '—'}</strong>
                  </div>
                  <div className="rw-delete-summary-row">
                    <span>下单日期</span>
                    <strong className="font-mono">
                      {deleteTargetBatch.orderDate}
                    </strong>
                  </div>
                </div>

                <ul className="rw-delete-scope-list">
                  <li>删除该批次的 41 列决策明细、注塑配码计算记录及关联产物</li>
                  <li>清理对象存储中已保存的阶段 Excel 导出与上传文件</li>
                  <li>
                    {deleteTargetBatch.bitableMeta && !deleteTargetBatch.bitablePrunedAt
                      ? '联动删除「补货下单归档库」中的对应数据表、空日期文件夹及总台账行'
                      : '清理总台账中关联该批次的索引记录（如有）'}
                  </li>
                  <li>解除后续批次对该批次的「上一版决策」关联（不删除其他批次）</li>
                </ul>

                {deleteTargetBatch.status === 'archived' && (
                  <div className="rw-delete-archived-warning">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <div>
                      <strong>警告：该批次属于已定稿归档批次！</strong>
                      <p>
                        删除后该批次在在线多维表和对象存储的全部留底都将被永久清除且无法找回。
                      </p>
                      <label className="rw-checkbox-label mt-2">
                        <Checkbox
                          checked={deleteArchivedConfirmed}
                          disabled={deletingBatch}
                          onCheckedChange={(checked) =>
                            setDeleteArchivedConfirmed(checked === true)
                          }
                        />
                        <span>我确认彻底删除该已归档批次及对应多维表留底</span>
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
                    取消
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
                    <span>确认彻底删除</span>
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
                  <Dialog.Title>放弃当前步骤的修改？</Dialog.Title>
                </header>
                <div className="rw-modal-body">
                  <Dialog.Description>切换后，当前步骤未保存的修改将丢失。</Dialog.Description>
                  <footer className="rw-modal-footer">
                    <Button type="button" variant="outline" onClick={() => setPendingSwitch(null)}>继续编辑</Button>
                    <Button type="button" className="rw-danger-btn" onClick={confirmSwitch}>
                      {pendingSwitch.kind === 'delete' ? '放弃修改并删除批次' : '放弃修改并切换'}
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
