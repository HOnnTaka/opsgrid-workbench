import { memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  AlertTriangle,
  ArrowRight,
  Download,
  ExternalLink,
  Eye,
  Info,
  LoaderCircle,
  Search,
  Settings2,
  Table2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  WORKFLOW_COUNTRY_ORDER,
  formatDisplayStyleCode,
  formatWorkflowSizeLabel,
  type ReplenishmentDecisionRowDto,
  type WorkflowBitableTableLinkDto,
  type WorkflowCountryCode,
  type WorkflowCraftType,
  type WorkflowExcelImageMode,
} from '@shared/replenishment-workflow';
import { formatDisplaySkuCode } from '@shared/style-code-format';
import { CopyableCode } from '@/components/business-ui/CopyableCode';
import {
  MaintenanceContextMenu,
  shouldIgnoreContextMenuEvent,
  type MaintenanceContextMenuTarget,
} from '@/components/business-ui/MaintenanceContextMenu';
import { OperationalPanel } from '@/components/business-ui/OperationalPage';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { HudStatCard } from '@/components/ui/HudStatCard';
import ImagePreviewModal, {
  ImageHoverPreviewCard,
  useImageHoverPreview,
  useImagePreview,
} from '../ImagePreviewModal';
import {
  WorkflowBitableLinkChip,
  WorkflowCountryBadge,
  WorkflowCraftBadge,
  WorkflowFieldHint,
  WorkflowImageModeToggle,
  WorkflowSkuThumb,
  WorkflowUrgencyBadge,
} from './WorkflowSharedCells';
import {
  WorkflowSyncProgressBanner,
  useWorkflowSyncProgress,
} from './WorkflowSyncProgressBanner';
import {
  createWorkflowImageResolver,
  type WorkflowCatalogImageSource,
} from './workflow-image-lookup';
import {
  exportDecisionExcel,
  extractWorkflowErrorMessage,
  formatDateTimeShort,
  formatWorkflowInt,
  publishDecisionBitable,
  type ReplenishmentBatchViewDto,
} from './workflow-api';
import { UniversalLink } from '@/platform-kit/components/UniversalLink';

export interface Stage1DecisionExportPanelProps {
  batch: ReplenishmentBatchViewDto;
  rows: ReplenishmentDecisionRowDto[];
  catalogItems?: readonly WorkflowCatalogImageSource[];
  imageMode: WorkflowExcelImageMode;
  onImageModeChange: (next: WorkflowExcelImageMode) => void;
  isActive: boolean;
  isReadOnly: boolean;
  onNotifyReadOnly: () => void;
  onOpenRulesDrawer: (initialSearch?: string) => void;
  onExported: () => Promise<void>;
  onGoToStage2: () => void;
}

const VIRTUAL_ROW_HEIGHT = 56;
const VIRTUAL_OVERSCAN = 10;

export type DecisionBitablePublishAction =
  | 'blocked'
  | 'publish_direct'
  | 'confirm_overwrite';

/** 判断阶段一多维表按钮点击后的动作：首次发布直连发送，已发布更新必须经二次确认。 */
export function resolveDecisionBitablePublishAction(params: {
  hasDecisionTable: boolean;
  isReadOnly: boolean;
  isArchivedOrPruned: boolean;
  publishingBitable: boolean;
}): DecisionBitablePublishAction {
  if (
    params.isReadOnly ||
    params.isArchivedOrPruned ||
    params.publishingBitable
  ) {
    return 'blocked';
  }
  return params.hasDecisionTable ? 'confirm_overwrite' : 'publish_direct';
}

export interface DecisionBitableOverwriteConfirmDialogProps {
  open: boolean;
  batch: ReplenishmentBatchViewDto;
  decisionTable: WorkflowBitableTableLinkDto | null;
  publishing: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  onGoToStage2?: () => void;
}

/** 覆盖更新在线决策多维表的二次确认弹窗内容（支持在节点环境直接渲染验证）。 */
export function DecisionBitableOverwriteConfirmDialogContent({
  batch,
  decisionTable,
  publishing,
  onCancel,
  onConfirm,
  onGoToStage2,
}: Omit<DecisionBitableOverwriteConfirmDialogProps, 'open'>) {
  if (!decisionTable) return null;

  return (
    <div
      className="rw-modal-backdrop"
      role="presentation"
      onClick={() => !publishing && onCancel()}
    >
      <div
        className="rw-modal rw-overwrite-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rw-overwrite-bitable-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="rw-modal-header">
          <div>
            <h2
              id="rw-overwrite-bitable-title"
              className="rw-overwrite-modal-title"
            >
              <AlertTriangle size={16} aria-hidden="true" />
              <span>确认覆盖更新在线决策多维表？</span>
            </h2>
            <p>该批次已发布至在线多维表，继续更新将以当前工作台数据覆写在线表</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="rw-icon-btn-sm"
            disabled={publishing}
            onClick={onCancel}
            aria-label="关闭弹窗"
          >
            <X size={16} />
          </Button>
        </header>

        <div className="rw-modal-body">
          <div className="rw-delete-summary-card">
            <div className="rw-delete-summary-row">
              <span>批次号</span>
              <strong className="font-mono">{batch.batchCode}</strong>
            </div>
            <div className="rw-delete-summary-row">
              <span>目标多维表</span>
              <span className="rw-overwrite-table-meta">
                <strong className="font-mono">
                  {decisionTable.tableName}（{formatWorkflowInt(decisionTable.rowCount)} 行）
                </strong>
                {decisionTable.url && (
                  <UniversalLink
                    to={decisionTable.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rw-overwrite-table-link"
                  >
                    <ExternalLink size={11} aria-hidden="true" />
                    <span>打开查看</span>
                  </UniversalLink>
                )}
              </span>
            </div>
            <div className="rw-delete-summary-row">
              <span>最近推送时间</span>
              <strong className="font-mono">
                {formatDateTimeShort(batch.bitableMeta?.lastPushedAt)}
              </strong>
            </div>
            <div className="rw-delete-summary-row">
              <span>最近拉取时间</span>
              <strong className="font-mono">
                {batch.bitableMeta?.lastPulledAt
                  ? formatDateTimeShort(batch.bitableMeta.lastPulledAt)
                  : '尚未从多维表拉取'}
              </strong>
            </div>
          </div>

          <div className="rw-overwrite-warning-box">
            <AlertTriangle size={15} aria-hidden="true" />
            <div>
              <strong>注意：直接更新会覆盖多维表中尚未拉回的修改</strong>
              <ul className="rw-overwrite-warning-list">
                <li>
                  系统将以当前工作台数据整表覆写多维表中的{' '}
                  <code>确认 (AK)</code>、<code>自填数量 (AL)</code>、
                  <code>备注 (AM)</code> 及基础决策字段。
                </li>
                <li>
                  若计划专员已在在线多维表在线填写且<strong>尚未在阶段②拉取</strong>
                  ，本次更新会直接覆盖这些修改。
                </li>
                <li>
                  如需保留在线多维表中的编辑内容，请先取消并进入阶段②执行「从多维表拉取最新决策」。
                </li>
              </ul>
            </div>
          </div>

          <footer className="rw-modal-footer rw-overwrite-modal-footer">
            {batch.status !== 'draft' && onGoToStage2 && (
              <Button
                type="button"
                variant="ghost"
                className="rw-ghost-btn rw-overwrite-stage2-btn"
                disabled={publishing}
                onClick={() => {
                  onCancel();
                  onGoToStage2();
                }}
              >
                <span>先去阶段②拉取</span>
                <ArrowRight size={13} />
              </Button>
            )}
            <div className="rw-overwrite-modal-actions">
              <Button
                type="button"
                variant="outline"
                className="rw-secondary-btn"
                disabled={publishing}
                onClick={onCancel}
              >
                取消
              </Button>
              <Button
                type="button"
                className="rw-warning-btn"
                disabled={publishing}
                onClick={onConfirm}
              >
                {publishing ? (
                  <LoaderCircle size={14} className="animate-spin" />
                ) : (
                  <AlertTriangle size={14} />
                )}
                <span>{publishing ? '正在覆盖更新…' : '确认覆盖更新'}</span>
              </Button>
            </div>
          </footer>
        </div>
      </div>
    </div>
  );
}

export function DecisionBitableOverwriteConfirmDialog({
  open,
  batch,
  decisionTable,
  publishing,
  onCancel,
  onConfirm,
  onGoToStage2,
}: DecisionBitableOverwriteConfirmDialogProps) {
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape' && !publishing) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, publishing, onCancel]);

  if (!open || !decisionTable || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <DecisionBitableOverwriteConfirmDialogContent
      batch={batch}
      decisionTable={decisionTable}
      publishing={publishing}
      onCancel={onCancel}
      onConfirm={onConfirm}
      onGoToStage2={onGoToStage2}
    />,
    document.body,
  );
}

export const Stage1DecisionExportPanel = memo(
  function Stage1DecisionExportPanel({
    batch,
    rows,
    catalogItems = [],
    imageMode,
    onImageModeChange,
    isActive,
    isReadOnly,
    onNotifyReadOnly,
    onOpenRulesDrawer,
    onExported,
    onGoToStage2,
  }: Stage1DecisionExportPanelProps) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const [keyword, setKeyword] = useState('');
    const [countryFilter, setCountryFilter] = useState<
      'ALL' | WorkflowCountryCode
    >('ALL');
    const [craftFilter, setCraftFilter] = useState<'ALL' | WorkflowCraftType>(
      'ALL',
    );
    const [exporting, setExporting] = useState(false);
    const [publishingBitable, setPublishingBitable] = useState(false);
    const [updateConfirmOpen, setUpdateConfirmOpen] = useState(false);
    const [contextMenuTarget, setContextMenuTarget] =
      useState<MaintenanceContextMenuTarget | null>(null);

    const decisionTable = batch.bitableMeta?.tables?.decision ?? null;
    const syncProgress = useWorkflowSyncProgress({
      batchId: batch.id,
      active: publishingBitable,
      allowedKinds: ['publish_decision'],
    });
    const isLegacyV9Batch = batch.quantitySourceMode === 'v9_order_plan';
    const isArchivedOrPruned =
      batch.status === 'archived' ||
      Boolean(batch.bitablePrunedAt) ||
      batch.bitableMeta?.status === 'pruned_to_excel';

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
      if (!isActive) {
        setContextMenuTarget(null);
        setUpdateConfirmOpen(false);
      }
    }, [isActive]);

    useEffect(() => {
      setContextMenuTarget(null);
      setUpdateConfirmOpen(false);
    }, [batch.id]);

    useEffect(() => {
      if (!decisionTable || isArchivedOrPruned || isReadOnly) {
        setUpdateConfirmOpen(false);
      }
    }, [decisionTable, isArchivedOrPruned, isReadOnly]);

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
            {
              key: 'filter-spu',
              label: `筛选此款号 (${displaySpu})`,
              desc: '在当前决策明细表中仅查看该款全部色码',
              icon: Search,
              iconColor: 'text-primary',
              onSelect: () => setKeyword(displaySpu),
            },
            {
              key: 'filter-sku',
              label: `筛选此 SKU (${row.sku})`,
              icon: Search,
              iconColor: 'text-indigo-500',
              onSelect: () => setKeyword(row.sku),
            },
            {
              key: 'open-rules',
              label: `在配码规则库中查看 (${row.sku})`,
              desc: '核查三厂模位上限与并组配置',
              icon: Settings2,
              iconColor: 'text-emerald-500',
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
      [clearImageHover, onOpenRulesDrawer, openImagePreview],
    );

    const stats = useMemo(() => {
      const uniqueSkus = new Set<string>();
      const moldedSkus = new Set<string>();
      const coldSkus = new Set<string>();
      const pendingSkus = new Set<string>();
      let totalSuggestedQty = 0;

      for (const row of rows) {
        const skuUpper = String(row.sku || '').toUpperCase();
        if (skuUpper) {
          uniqueSkus.add(skuUpper);
          if (row.craftType === '注塑') moldedSkus.add(skuUpper);
          else if (row.craftType === '冷粘') coldSkus.add(skuUpper);
          else pendingSkus.add(skuUpper);
        }
        totalSuggestedQty += Number(row.suggestedQty) || 0;
      }

      return {
        totalRows: rows.length,
        uniqueSkuCount: uniqueSkus.size,
        moldedSkuCount: moldedSkus.size,
        coldCementSkuCount: coldSkus.size,
        pendingCraftCount: pendingSkus.size,
        totalSuggestedQty,
      };
    }, [rows]);

    const imageResolver = useMemo(
      () => createWorkflowImageResolver(rows, catalogItems),
      [rows, catalogItems],
    );

    const filteredRows = useMemo(() => {
      const q = keyword.trim().toUpperCase();
      return rows.filter((row) => {
        if (countryFilter !== 'ALL' && row.countryCode !== countryFilter) {
          return false;
        }
        if (craftFilter !== 'ALL' && row.craftType !== craftFilter) {
          return false;
        }
        if (q) {
          const hay = `${row.sku} ${row.spu} ${formatDisplayStyleCode(row.spu)} ${row.color} ${row.size} ${row.exceptionNote ?? ''} ${row.otherNote ?? ''}`.toUpperCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }, [rows, keyword, countryFilter, craftFilter]);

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

    const executePublishBitable = async () => {
      if (isReadOnly) {
        onNotifyReadOnly();
        return;
      }
      if (isArchivedOrPruned || publishingBitable) {
        return;
      }
      const isUpdatingExisting = Boolean(decisionTable);
      setPublishingBitable(true);
      try {
        const res = await publishDecisionBitable(batch.id);
        setUpdateConfirmOpen(false);
        toast.success(
          isUpdatingExisting
            ? `已覆盖更新在线多维表「${res.table.tableName}」`
            : `已发布至在线多维表「${res.table.tableName}」，计划专员可在线填写 AK/AL/AM 列`,
        );
        await onExported();
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(error, '发布至在线多维表失败'),
        );
      } finally {
        setPublishingBitable(false);
      }
    };

    const handlePublishBitableClick = () => {
      if (isReadOnly) {
        onNotifyReadOnly();
        return;
      }
      const action = resolveDecisionBitablePublishAction({
        hasDecisionTable: Boolean(decisionTable),
        isReadOnly,
        isArchivedOrPruned,
        publishingBitable,
      });
      if (action === 'blocked') return;
      if (action === 'confirm_overwrite') {
        setUpdateConfirmOpen(true);
        return;
      }
      void executePublishBitable();
    };

    const handleExportDecision = async () => {
      if (isReadOnly && batch.status === 'draft') {
        onNotifyReadOnly();
        return;
      }
      setExporting(true);
      try {
        const filename = await exportDecisionExcel(
          batch.id,
          'initial',
          batch.orderDate,
          imageMode,
        );
        toast.success(`已生成并下载决策表：${filename}`);
        await onExported();
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(error, '导出 41 列决策表失败'),
        );
      } finally {
        setExporting(false);
      }
    };

    return (
      <div className="rw-stage-stack">
        <section className="rw-kpi-grid" aria-label="阶段一决策表核心统计">
          <HudStatCard
            label="决策总行数"
            value={stats.totalRows}
            unit="行"
            cardType="asset"
            metaText="按款级紧急度 · 同款同色 · 四国序排列"
            className="rw-kpi-card"
          />
          <HudStatCard
            label="唯一 SKU 数"
            value={stats.uniqueSkuCount}
            unit="个"
            cardType="ratio"
            metaText={`快照日期 ${batch.snapshotDate}`}
            className="rw-kpi-card"
          />
          <HudStatCard
            label="注塑 vs 冷粘 SKU"
            value={stats.moldedSkuCount}
            unit="注塑"
            cardType="transit"
            metaText={`冷粘 ${formatWorkflowInt(stats.coldCementSkuCount)} 个 · 待补 ${formatWorkflowInt(stats.pendingCraftCount)} 个`}
            className="rw-kpi-card"
          />
          <HudStatCard
            label="建议下单总量"
            value={stats.totalSuggestedQty}
            unit="双"
            cardType="action"
            metaText={
              isLegacyV9Batch
                ? '历史 V9 兼容批次（单国按 20 向上取整）'
                : 'V10 单国精确整数 · 阶段③按 SKU 四国合并两级 20 取整'
            }
            className="rw-kpi-card"
          />
        </section>

        <Alert className="rw-info-banner">
          <div className="rw-alert-row">
            <Info size={16} className="rw-alert-icon-info" aria-hidden="true" />
            <div>
              <AlertTitle className="rw-alert-title">
                {isLegacyV9Batch
                  ? '历史批次兼容口径（V9 建议下单留底）'
                  : '已接入四国补货 V10 引擎'}
              </AlertTitle>
              <AlertDescription>
                {isLegacyV9Batch
                  ? '当前批次为历史「v9_order_plan」兼容只读留底（单国建议量按 20 向上取整）；新建批次默认使用 V10 引擎。'
                  : '阶段①单国保留精确整数建议量，进注塑配码（阶段③）前按同 SKU 四国合并执行两级 20 整倍数配码；已同步表 5B 预计出货日、22 款 asT 小写显示、尺码升序与「目标过低」标识。'}
              </AlertDescription>
            </div>
          </div>
        </Alert>

        <OperationalPanel className="rw-panel">
          <div className="rw-toolbar">
            <div className="rw-toolbar-left">
              <div className="rw-search-box">
                <Search
                  size={13}
                  className="rw-search-icon"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  className="rw-search-input"
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  placeholder="搜索款号 / SKU / 颜色 / 异常..."
                  aria-label="筛选阶段一决策明细"
                />
                {keyword && (
                  <button
                    type="button"
                    className="rw-search-clear"
                    onClick={() => setKeyword('')}
                    aria-label="清空搜索"
                  >
                    <X size={11} />
                  </button>
                )}
              </div>

              <div className="rw-filter-pills" role="group" aria-label="国家筛选">
                <button
                  type="button"
                  className={`rw-filter-pill${
                    countryFilter === 'ALL' ? ' is-active' : ''
                  }`}
                  onClick={() => setCountryFilter('ALL')}
                >
                  全部国家
                </button>
                {WORKFLOW_COUNTRY_ORDER.map((cc) => (
                  <button
                    key={cc}
                    type="button"
                    className={`rw-filter-pill${
                      countryFilter === cc ? ' is-active' : ''
                    }`}
                    onClick={() => setCountryFilter(cc)}
                  >
                    {cc}
                  </button>
                ))}
              </div>

              <div className="rw-filter-pills" role="group" aria-label="工艺筛选">
                {(['ALL', '注塑', '冷粘', '待补'] as const).map((craft) => (
                  <button
                    key={craft}
                    type="button"
                    className={`rw-filter-pill${
                      craftFilter === craft ? ' is-active' : ''
                    }`}
                    onClick={() => setCraftFilter(craft)}
                  >
                    {craft === 'ALL' ? '全部工艺' : craft}
                  </button>
                ))}
              </div>

              <span className="rw-count-hint font-mono">
                显示 {formatWorkflowInt(filteredRows.length)} /{' '}
                {formatWorkflowInt(rows.length)} 行
              </span>
            </div>

            <div className="rw-toolbar-right">
              <WorkflowImageModeToggle
                value={imageMode}
                onChange={onImageModeChange}
                disabled={exporting}
              />
              <WorkflowFieldHint
                title="导出后 3 个关键填写列说明 (AK / AL / AM)"
                side="bottom"
                align="end"
              >
                <ul className="rw-hint-list">
                  <li>
                    <strong>确认 (AK)</strong>：下拉选 <code>✔下单</code> / <code>×不下单</code> / <code>⚪按50%下单</code> / <code>⭐自填</code>。
                  </li>
                  <li>
                    <strong>自填数量 (AL)</strong>：仅选 <code>⭐自填</code> 时填写。
                    {isLegacyV9Batch ? (
                      <>数量需为 <strong>20 的倍数</strong>。</>
                    ) : (
                      <>单国填 <strong>正整数</strong>，后续按 SKU 汇总四国数量，再按 20 双取整。</>
                    )}
                  </li>
                  <li>
                    <strong>备注 (AM)</strong>：支持 <code>37码补下80双</code>、<code>39码+100</code>、<code>36-500</code> 或配码要求，阶段②会自动识别。
                  </li>
                </ul>
              </WorkflowFieldHint>
              <Button
                type="button"
                className="rw-primary-btn"
                disabled={
                  publishingBitable || isArchivedOrPruned || isReadOnly
                }
                onClick={handlePublishBitableClick}
              >
                {publishingBitable ? (
                  <LoaderCircle size={14} className="animate-spin" />
                ) : (
                  <Table2 size={14} />
                )}
                <span>
                  {decisionTable
                    ? '更新在线决策多维表'
                    : '一键发布至在线多维表'}
                </span>
              </Button>
              <Button
                type="button"
                variant="outline"
                className="rw-secondary-btn"
                disabled={exporting || (isReadOnly && batch.status === 'draft')}
                onClick={handleExportDecision}
              >
                {exporting ? (
                  <LoaderCircle size={14} className="animate-spin" />
                ) : (
                  <Download size={14} />
                )}
                <span>兜底导出 Excel (.xlsx)</span>
              </Button>
              {batch.status !== 'draft' && (
                <Button
                  type="button"
                  variant="outline"
                  className="rw-secondary-btn"
                  onClick={onGoToStage2}
                >
                  <span>进入阶段②：从多维表拉取决策</span>
                  <ArrowRight size={14} />
                </Button>
              )}
            </div>
          </div>

          {syncProgress.visible && (
            <WorkflowSyncProgressBanner
              active={publishingBitable}
              progress={syncProgress.progress}
              elapsedSeconds={syncProgress.elapsedSeconds}
              fallbackTitle="正在同步「01_决策表」至在线多维表…"
            />
          )}

          {decisionTable && !batch.bitablePrunedAt && (
            <div className="rw-bitable-stage-banner">
              <div className="rw-bitable-banner-meta font-mono">
                <span>
                  归档目录：<strong>{batch.bitableMeta?.folderName || batch.orderDate}</strong>
                </span>
                <span>
                  SKU图同步：
                  {batch.bitableMeta?.imageSyncStatus === 'done'
                    ? '已完成'
                    : batch.bitableMeta?.imageSyncStatus === 'syncing'
                      ? '后台同步中…'
                      : batch.bitableMeta?.imageSyncStatus === 'partial'
                        ? '部分图片已跳过'
                        : '待同步'}
                </span>
                <span>
                  最近推送：{formatDateTimeShort(batch.bitableMeta?.lastPushedAt)}
                </span>
                {batch.bitableMeta?.baseUrl && (
                  <UniversalLink
                    to={batch.bitableMeta.baseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rw-bitable-base-link"
                  >
                    <ExternalLink size={11} /> 查看「补货下单归档库」根目录
                  </UniversalLink>
                )}
              </div>
              <WorkflowBitableLinkChip
                table={decisionTable}
                subtitle="含「全部明细 / 待确认项 / 异常高亮关注 / 按款号分组」4 个视图；计划专员在线填「确认 / 自填数量 / 备注」后回阶段②直接拉取，无需传 Excel"
              />
            </div>
          )}

          <div
            ref={scrollRef}
            className="rw-virtual-scroll"
            onScroll={clearImageHover}
          >
            <table className="rw-table rw-table--stage1">
              <colgroup>
                <col className="rw-col-urgency" />
                <col className="rw-col-thumb" />
                <col className="rw-col-spu" />
                <col className="rw-col-color" />
                <col className="rw-col-size" />
                <col className="rw-col-sku" />
                <col className="rw-col-country" />
                <col className="rw-col-craft" />
                <col className="rw-col-track" />
                <col className="rw-col-num" />
                <col className="rw-col-num" />
                <col className="rw-col-date" />
                <col className="rw-col-qty" />
                <col className="rw-col-note" />
                <col className="rw-col-note" />
                <col className="rw-col-prev" />
              </colgroup>
              <thead>
                <tr>
                  <th>紧急度</th>
                  <th className="text-center">图片</th>
                  <th>款号</th>
                  <th>颜色</th>
                  <th>尺码</th>
                  <th>SKU</th>
                  <th className="text-center">国家</th>
                  <th>工艺</th>
                  <th>取数轨</th>
                  <th className="text-right">真实日均</th>
                  <th className="text-right">全链路</th>
                  <th className="text-center">断货日</th>
                  <th className="text-right">建议下单量</th>
                  <th>异常标注</th>
                  <th>其他标注</th>
                  <th>上版决策</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={16} className="rw-table-empty">
                      暂无符合条件的决策明细行
                    </td>
                  </tr>
                ) : (
                  <>
                    {paddingTop > 0 && (
                      <tr aria-hidden="true" className="rw-virtual-spacer">
                        <td
                          colSpan={16}
                          style={{ height: `${paddingTop}px` }}
                        />
                      </tr>
                    )}
                    {virtualItems.map((virtualRow) => {
                      const row = filteredRows[virtualRow.index];
                      if (!row) return null;
                      const displaySpu = formatDisplayStyleCode(row.spu);
                      const displaySku = formatDisplaySkuCode(row.sku);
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
                        displaySku || displaySpu,
                        row.color,
                        sizeLabel,
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      return (
                        <tr
                          key={
                            row.id ||
                            `${row.sku}_${row.countryCode}_${virtualRow.index}`
                          }
                          className="rw-virtual-row"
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
                          <td>
                            <WorkflowUrgencyBadge urgency={row.urgency} />
                          </td>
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
                          <td className="font-mono">
                            <CopyableCode
                              code={displaySpu}
                              label="款号"
                              inline
                              iconSize={10}
                            />
                          </td>
                          <td className="rw-cell-ellipsis" title={row.color}>
                            {row.color || '—'}
                          </td>
                          <td className="font-mono">{sizeLabel || '—'}</td>
                          <td className="font-mono">
                            <CopyableCode
                              code={displaySku}
                              label="SKU"
                              inline
                              iconSize={10}
                            />
                          </td>
                          <td className="text-center">
                            <WorkflowCountryBadge
                              countryCode={row.countryCode}
                            />
                          </td>
                          <td>
                            <WorkflowCraftBadge craftType={row.craftType} />
                          </td>
                          <td
                            className="rw-cell-ellipsis"
                            title={row.demandTrack}
                          >
                            {row.demandTrack || '—'}
                          </td>
                          <td className="text-right font-mono">
                            {Number.isFinite(row.realDailySales)
                              ? row.realDailySales.toFixed(1)
                              : '0.0'}
                          </td>
                          <td className="text-right font-mono">
                            {formatWorkflowInt(row.totalSupply)}
                          </td>
                          <td className="text-center font-mono">
                            {row.stockoutDate || '—'}
                          </td>
                          <td className="text-right font-mono rw-qty-highlight">
                            {formatWorkflowInt(row.suggestedQty)}
                          </td>
                          <td
                            className={`rw-cell-ellipsis rw-note-text${
                              row.exceptionNote?.includes('目标过低')
                                ? ' font-semibold text-amber-600 dark:text-amber-400'
                                : ''
                            }`}
                            title={row.exceptionNote || ''}
                          >
                            {row.exceptionNote || '—'}
                          </td>
                          <td
                            className="rw-cell-ellipsis rw-note-text"
                            title={row.otherNote || ''}
                          >
                            {row.otherNote || '—'}
                          </td>
                          <td
                            className="rw-cell-ellipsis rw-muted-text"
                            title={row.prevDecisionText || ''}
                          >
                            {row.prevDecisionText || '—'}
                          </td>
                        </tr>
                      );
                    })}
                    {paddingBottom > 0 && (
                      <tr aria-hidden="true" className="rw-virtual-spacer">
                        <td
                          colSpan={16}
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
        <DecisionBitableOverwriteConfirmDialog
          open={isActive && updateConfirmOpen}
          batch={batch}
          decisionTable={decisionTable}
          publishing={publishingBitable}
          onCancel={() => setUpdateConfirmOpen(false)}
          onConfirm={() => {
            void executePublishBitable();
          }}
          onGoToStage2={onGoToStage2}
        />
      </div>
    );
  },
);

export default Stage1DecisionExportPanel;
