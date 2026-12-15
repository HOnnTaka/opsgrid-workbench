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
import { useLocale, tStatic, tfStatic } from '@/i18n';
import {
  exportDecisionExcel,
  extractWorkflowErrorMessage,
  formatDateTimeShort,
  formatWorkflowInt,
  publishDecisionBitable,
  translateWorkflowDynamicText,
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
  const { locale, t, tf } = useLocale();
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
              <span>
                {t(
                  '确认覆盖更新在线决策多维表？',
                  'Overwrite Online Decision Bitable?',
                )}
              </span>
            </h2>
            <p>
              {t(
                '该批次已发布至在线多维表，继续更新将以当前工作台数据覆写在线表',
                'This batch is already published. Continuing will overwrite the online Bitable with current workbench data.',
              )}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="rw-icon-btn-sm"
            disabled={publishing}
            onClick={onCancel}
            aria-label={t('关闭弹窗', 'Close modal')}
          >
            <X size={16} />
          </Button>
        </header>

        <div className="rw-modal-body">
          <div className="rw-delete-summary-card">
            <div className="rw-delete-summary-row">
              <span>{t('批次号', 'Batch Code')}</span>
              <strong className="font-mono">{batch.batchCode}</strong>
            </div>
            <div className="rw-delete-summary-row">
              <span>{t('目标多维表', 'Target Bitable')}</span>
              <span className="rw-overwrite-table-meta">
                <strong className="font-mono">
                  {tf(
                    '{name}（{count} 行）',
                    '{name} ({count} rows)',
                    {
                      name: decisionTable.tableName,
                      count: formatWorkflowInt(decisionTable.rowCount, locale),
                    },
                  )}
                </strong>
                {decisionTable.url && (
                  <UniversalLink
                    to={decisionTable.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rw-overwrite-table-link"
                  >
                    <ExternalLink size={11} aria-hidden="true" />
                    <span>{t('打开查看', 'Open')}</span>
                  </UniversalLink>
                )}
              </span>
            </div>
            <div className="rw-delete-summary-row">
              <span>{t('最近推送时间', 'Last Pushed')}</span>
              <strong className="font-mono">
                {formatDateTimeShort(batch.bitableMeta?.lastPushedAt)}
              </strong>
            </div>
            <div className="rw-delete-summary-row">
              <span>{t('最近拉取时间', 'Last Pulled')}</span>
              <strong className="font-mono">
                {batch.bitableMeta?.lastPulledAt
                  ? formatDateTimeShort(batch.bitableMeta.lastPulledAt)
                  : t('尚未从多维表拉取', 'Not pulled yet')}
              </strong>
            </div>
          </div>

          <div className="rw-overwrite-warning-box">
            <AlertTriangle size={15} aria-hidden="true" />
            <div>
              <strong>
                {t(
                  '注意：直接更新会覆盖多维表中尚未拉回的修改',
                  'Warning: Overwriting will discard un-pulled edits in the online Bitable',
                )}
              </strong>
              <ul className="rw-overwrite-warning-list">
                <li>
                  {t(
                    '系统将以当前工作台数据整表覆写多维表中的 ',
                    'Current workbench data will overwrite the online columns ',
                  )}
                  <code>{t('确认 (AK)', 'Confirm (AK)')}</code>
                  {t('、', ', ')}
                  <code>{t('自填数量 (AL)', 'Custom Qty (AL)')}</code>
                  {t('、', ', ')}
                  <code>{t('备注 (AM)', 'Remark (AM)')}</code>
                  {t(' 及基础决策字段。', ' and base decision fields.')}
                </li>
                <li>
                  {t(
                    '若计划专员已在在线多维表在线填写且',
                    'If planners edited the online sheet and have ',
                  )}
                  <strong>
                    {t('尚未在阶段②拉取', 'not pulled in Stage 2 yet')}
                  </strong>
                  {t('，本次更新会直接覆盖这些修改。', ', this update will overwrite those edits.')}
                </li>
                <li>
                  {t(
                    '如需保留在线多维表中的编辑内容，请先取消并进入阶段②执行「从多维表拉取最新决策」。',
                    'To keep online edits, cancel first and pull the latest decisions in Stage 2.',
                  )}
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
                <span>{t('先去阶段②拉取', 'Go to Stage 2 Pull First')}</span>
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
                {t('取消', 'Cancel')}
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
                <span>
                  {publishing
                    ? t('正在覆盖更新…', 'Overwriting…')
                    : t('确认覆盖更新', 'Confirm Overwrite')}
                </span>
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
    const { locale, isEn, t, tf, td } = useLocale();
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
              label: tf('筛选此款号 ({spu})', 'Filter Style ({spu})', {
                spu: displaySpu,
              }),
              desc: t(
                '在当前决策明细表中仅查看该款全部色码',
                'Show only all colors and sizes of this style in the current table',
              ),
              icon: Search,
              iconColor: 'text-primary',
              onSelect: () => setKeyword(displaySpu),
            },
            {
              key: 'filter-sku',
              label: tf('筛选此 SKU ({sku})', 'Filter SKU ({sku})', {
                sku: row.sku,
              }),
              icon: Search,
              iconColor: 'text-indigo-500',
              onSelect: () => setKeyword(row.sku),
            },
            {
              key: 'open-rules',
              label: tf(
                '在配码规则库中查看 ({sku})',
                'View in Molding Rules ({sku})',
                { sku: row.sku },
              ),
              desc: t(
                '核查三厂模位上限与并组配置',
                'Check 3-plant mold caps & merge group config',
              ),
              icon: Settings2,
              iconColor: 'text-emerald-500',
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
      [clearImageHover, onOpenRulesDrawer, openImagePreview, t, tf],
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
            ? tfStatic(
                '已覆盖更新在线多维表「{name}」',
                'Overwrote online Bitable "{name}"',
                { name: res.table.tableName },
              )
            : tfStatic(
                '已发布至在线多维表「{name}」，计划专员可在线填写 AK/AL/AM 列',
                'Published to online Bitable "{name}". Planners can fill AK/AL/AM columns online.',
                { name: res.table.tableName },
              ),
        );
        await onExported();
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(
            error,
            tStatic('发布至在线多维表失败', 'Failed to publish to online Bitable'),
          ),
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
        toast.success(
          tfStatic(
            '已生成并下载决策表：{name}',
            'Generated & downloaded decision workbook: {name}',
            { name: filename },
          ),
        );
        await onExported();
      } catch (error) {
        toast.error(
          extractWorkflowErrorMessage(
            error,
            tStatic('导出 41 列决策表失败', 'Failed to export 41-col decision workbook'),
          ),
        );
      } finally {
        setExporting(false);
      }
    };

    return (
      <div className="rw-stage-stack">
        <section
          className="rw-kpi-grid"
          aria-label={t('阶段一决策表核心统计', 'Stage 1 Decision KPIs')}
        >
          <HudStatCard
            label={t('决策总行数', 'Decision Rows')}
            value={stats.totalRows}
            unit={t('行', 'rows')}
            cardType="asset"
            metaText={t(
              '按款级紧急度 · 同款同色 · 四国序排列',
              'Sorted by style urgency · style/color · 4-country order',
            )}
            className="rw-kpi-card"
          />
          <HudStatCard
            label={t('唯一 SKU 数', 'Unique SKUs')}
            value={stats.uniqueSkuCount}
            unit={t('个', 'SKUs')}
            cardType="ratio"
            metaText={tf('快照日期 {date}', 'Snapshot {date}', {
              date: batch.snapshotDate,
            })}
            className="rw-kpi-card"
          />
          <HudStatCard
            label={t('注塑 vs 冷粘 SKU', 'Molded vs Cold-Glue')}
            value={stats.moldedSkuCount}
            unit={td('注塑')}
            cardType="transit"
            metaText={tf(
              '冷粘 {cold} 个 · 待补 {pending} 个',
              'Cold-Glue {cold} · Pending {pending}',
              {
                cold: formatWorkflowInt(stats.coldCementSkuCount, locale),
                pending: formatWorkflowInt(stats.pendingCraftCount, locale),
              },
            )}
            className="rw-kpi-card"
          />
          <HudStatCard
            label={t('建议下单总量', 'Total Suggested Qty')}
            value={stats.totalSuggestedQty}
            unit={td('双')}
            cardType="action"
            metaText={
              isLegacyV9Batch
                ? t(
                    '历史 V9 兼容批次（单国按 20 向上取整）',
                    'Legacy V9 batch (rounded up to 20 per country)',
                  )
                : t(
                    'V10 单国精确整数 · 阶段③按 SKU 四国合并两级 20 取整',
                    'V10 exact per-country qty · 2-level 20-pair rounding in Stage 3',
                  )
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
                  ? t(
                      '历史批次兼容口径（V9 建议下单留底）',
                      'Legacy Batch Mode (V9 Archive Compatibility)',
                    )
                  : t('已接入四国补货 V10 引擎', 'Powered by 4-Country Replenishment V10 Engine')}
              </AlertTitle>
              <AlertDescription>
                {isLegacyV9Batch
                  ? t(
                      '当前批次为历史「v9_order_plan」兼容只读留底（单国建议量按 20 向上取整）；新建批次默认使用 V10 引擎。',
                      'This batch uses legacy v9_order_plan read-only compatibility (per-country qty rounded up by 20). New batches default to V10.',
                    )
                  : t(
                      '阶段①单国保留精确整数建议量，进注塑配码（阶段③）前按同 SKU 四国合并执行两级 20 整倍数配码；已同步表 5B 预计出货日、22 款 asT 小写显示、尺码升序与「目标过低」标识。',
                      'Stage 1 keeps exact per-country integers before 2-level 20-pair SKU rounding in Stage 3; synced Table 5B ETDs, lowercase asT codes, ascending sizes, and Low-Target flags.',
                    )}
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
                  placeholder={t(
                    '搜索款号 / SKU / 颜色 / 异常...',
                    'Search Style / SKU / Color / Flag...',
                  )}
                  aria-label={t('筛选阶段一决策明细', 'Filter Stage 1 decision rows')}
                />
                {keyword && (
                  <button
                    type="button"
                    className="rw-search-clear"
                    onClick={() => setKeyword('')}
                    aria-label={t('清空搜索', 'Clear search')}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>

              <div
                className="rw-filter-pills"
                role="group"
                aria-label={t('国家筛选', 'Country Filter')}
              >
                <button
                  type="button"
                  className={`rw-filter-pill${
                    countryFilter === 'ALL' ? ' is-active' : ''
                  }`}
                  onClick={() => setCountryFilter('ALL')}
                >
                  {t('全部国家', 'All Sites')}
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

              <div
                className="rw-filter-pills"
                role="group"
                aria-label={t('工艺筛选', 'Craft Filter')}
              >
                {(['ALL', '注塑', '冷粘', '待补'] as const).map((craft) => (
                  <button
                    key={craft}
                    type="button"
                    className={`rw-filter-pill${
                      craftFilter === craft ? ' is-active' : ''
                    }`}
                    onClick={() => setCraftFilter(craft)}
                  >
                    {craft === 'ALL' ? t('全部工艺', 'All Crafts') : td(craft)}
                  </button>
                ))}
              </div>

              <span className="rw-count-hint font-mono">
                {tf('显示 {shown} / {total} 行', 'Showing {shown} / {total} rows', {
                  shown: formatWorkflowInt(filteredRows.length, locale),
                  total: formatWorkflowInt(rows.length, locale),
                })}
              </span>
            </div>

            <div className="rw-toolbar-right">
              <WorkflowImageModeToggle
                value={imageMode}
                onChange={onImageModeChange}
                disabled={exporting}
              />
              <WorkflowFieldHint
                title={t(
                  '导出后 3 个关键填写列说明 (AK / AL / AM)',
                  'Editable Columns Guide (AK / AL / AM)',
                )}
                side="bottom"
                align="end"
              >
                <ul className="rw-hint-list">
                  <li>
                    <strong>{t('确认 (AK)', 'Confirm (AK)')}</strong>
                    {t('：下拉选 ', ': Select ')}
                    <code>✔下单</code>
                    {isEn ? ` (${td('✔下单')})` : ''} /{' '}
                    <code>×不下单</code>
                    {isEn ? ` (${td('×不下单')})` : ''} /{' '}
                    <code>⚪按50%下单</code>
                    {isEn ? ` (${td('⚪按50%下单')})` : ''} /{' '}
                    <code>⭐自填</code>
                    {isEn ? ` (${td('⭐自填')})` : ''}
                    {t('。', '.')}
                  </li>
                  <li>
                    <strong>{t('自填数量 (AL)', 'Custom Qty (AL)')}</strong>
                    {t('：仅选 ', ': Fill only when choosing ')}
                    <code>⭐自填</code>
                    {t(' 时填写。', '. ')}
                    {isLegacyV9Batch ? (
                      <>
                        {t('数量需为 ', 'Quantity must be a ')}
                        <strong>{t('20 的倍数', 'multiple of 20')}</strong>
                        {t('。', '.')}
                      </>
                    ) : (
                      <>
                        {t('单国填 ', 'Enter a ')}
                        <strong>{t('正整数', 'positive integer')}</strong>
                        {t(
                          '，后续按 SKU 汇总四国数量，再按 20 双取整。',
                          ' per site; Stage 3 merges across 4 sites and rounds by 20.',
                        )}
                      </>
                    )}
                  </li>
                  <li>
                    <strong>{t('备注 (AM)', 'Remark (AM)')}</strong>
                    {t('：支持 ', ': Supports ')}
                    <code>37码补下80双</code>
                    {t('、', ', ')}
                    <code>39码+100</code>
                    {t('、', ', ')}
                    <code>36-500</code>
                    {t(
                      ' 或配码要求，阶段②会自动识别。',
                      ' or molding directives; Stage 2 parses them automatically.',
                    )}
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
                    ? t('更新在线决策多维表', 'Update Online Bitable')
                    : t('一键发布至在线多维表', 'Publish to Online Bitable')}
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
                <span>{t('兜底导出 Excel (.xlsx)', 'Export Fallback Excel (.xlsx)')}</span>
              </Button>
              {batch.status !== 'draft' && (
                <Button
                  type="button"
                  variant="outline"
                  className="rw-secondary-btn"
                  onClick={onGoToStage2}
                >
                  <span>
                    {t(
                      '进入阶段②：从多维表拉取决策',
                      'Stage 2: Pull Bitable Decisions',
                    )}
                  </span>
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
              fallbackTitle={t(
                '正在同步「01_决策表」至在线多维表…',
                'Syncing "01_Decision_Sheet" to online Bitable…',
              )}
            />
          )}

          {decisionTable && !batch.bitablePrunedAt && (
            <div className="rw-bitable-stage-banner">
              <div className="rw-bitable-banner-meta font-mono">
                <span>
                  {t('归档目录：', 'Archive Folder: ')}
                  <strong>{batch.bitableMeta?.folderName || batch.orderDate}</strong>
                </span>
                <span>
                  {t('SKU图同步：', 'SKU Images: ')}
                  {batch.bitableMeta?.imageSyncStatus === 'done'
                    ? t('已完成', 'Done')
                    : batch.bitableMeta?.imageSyncStatus === 'syncing'
                      ? t('后台同步中…', 'Syncing…')
                      : batch.bitableMeta?.imageSyncStatus === 'partial'
                        ? t('部分图片已跳过', 'Partial Skipped')
                        : t('待同步', 'Pending')}
                </span>
                <span>
                  {t('最近推送：', 'Last Pushed: ')}
                  {formatDateTimeShort(batch.bitableMeta?.lastPushedAt)}
                </span>
                {batch.bitableMeta?.baseUrl && (
                  <UniversalLink
                    to={batch.bitableMeta.baseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rw-bitable-base-link"
                  >
                    <ExternalLink size={11} />{' '}
                    {t(
                      '查看「补货下单归档库」根目录',
                      'Open Archive Root Folder',
                    )}
                  </UniversalLink>
                )}
              </div>
              <WorkflowBitableLinkChip
                table={decisionTable}
                subtitle={t(
                  '含「全部明细 / 待确认项 / 异常高亮关注 / 按款号分组」4 个视图；计划专员在线填「确认 / 自填数量 / 备注」后回阶段②直接拉取，无需传 Excel',
                  'Includes 4 views (All Rows / Pending / Flagged / By Style); pull back directly in Stage 2 after online confirmation without Excel transfer',
                )}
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
                  <th>{t('紧急度', 'Urgency')}</th>
                  <th className="text-center">{t('图片', 'Image')}</th>
                  <th>{t('款号', 'Style')}</th>
                  <th>{t('颜色', 'Color')}</th>
                  <th>{t('尺码', 'Size')}</th>
                  <th>SKU</th>
                  <th className="text-center">{t('国家', 'Site')}</th>
                  <th>{t('工艺', 'Craft')}</th>
                  <th>{t('取数轨', 'Demand Track')}</th>
                  <th className="text-right">{t('真实日均', 'Daily Sales')}</th>
                  <th className="text-right">{t('全链路', 'Total Supply')}</th>
                  <th className="text-center">{t('断货日', 'Stockout Date')}</th>
                  <th className="text-right">{t('建议下单量', 'Suggested Qty')}</th>
                  <th>{t('异常标注', 'Exception Flag')}</th>
                  <th>{t('其他标注', 'Other Note')}</th>
                  <th>{t('上版决策', 'Prev Decision')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={16} className="rw-table-empty">
                      {t(
                        '暂无符合条件的决策明细行',
                        'No matching decision rows found',
                      )}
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
                      const sizeLabel = td(formatWorkflowSizeLabel(row.size));
                      const displayColor = td(row.color);
                      const demandTrackText = translateWorkflowDynamicText(
                        row.demandTrack,
                        locale,
                      );
                      const exceptionNoteText = translateWorkflowDynamicText(
                        row.exceptionNote,
                        locale,
                      );
                      const otherNoteText = translateWorkflowDynamicText(
                        row.otherNote,
                        locale,
                      );
                      const prevDecisionText = translateWorkflowDynamicText(
                        row.prevDecisionText,
                        locale,
                      );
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
                        displayColor,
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
                              title={previewTitle || t('商品图片', 'Product Image')}
                              onHoverEnter={handleImageMouseEnter}
                              onHoverMove={handleImageMouseMove}
                              onHoverLeave={handleImageMouseLeave}
                              onPreview={openImagePreview}
                            />
                          </td>
                          <td className="font-mono">
                            <CopyableCode
                              code={displaySpu}
                              label={t('款号', 'Style')}
                              inline
                              iconSize={10}
                            />
                          </td>
                          <td className="rw-cell-ellipsis" title={displayColor}>
                            {displayColor || '—'}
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
                            title={demandTrackText}
                          >
                            {demandTrackText || '—'}
                          </td>
                          <td className="text-right font-mono">
                            {Number.isFinite(row.realDailySales)
                              ? row.realDailySales.toFixed(1)
                              : '0.0'}
                          </td>
                          <td className="text-right font-mono">
                            {formatWorkflowInt(row.totalSupply, locale)}
                          </td>
                          <td className="text-center font-mono">
                            {row.stockoutDate || '—'}
                          </td>
                          <td className="text-right font-mono rw-qty-highlight">
                            {formatWorkflowInt(row.suggestedQty, locale)}
                          </td>
                          <td
                            className={`rw-cell-ellipsis rw-note-text${
                              row.exceptionNote?.includes('目标过低')
                                ? ' font-semibold text-amber-600 dark:text-amber-400'
                                : ''
                            }`}
                            title={exceptionNoteText}
                          >
                            {exceptionNoteText || '—'}
                          </td>
                          <td
                            className="rw-cell-ellipsis rw-note-text"
                            title={otherNoteText}
                          >
                            {otherNoteText || '—'}
                          </td>
                          <td
                            className="rw-cell-ellipsis rw-muted-text"
                            title={prevDecisionText}
                          >
                            {prevDecisionText || '—'}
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
