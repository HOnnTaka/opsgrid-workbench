import { memo, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronRight,
  FolderClock,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Trash2,
} from 'lucide-react';
import { useLocale } from '@/i18n';
import { Button } from '@/components/ui/button';
import {
  formatWorkflowInt,
  getBatchStatusLabel,
  translateWorkflowDynamicText,
  type ReplenishmentBatchViewDto,
} from './workflow-api';

export interface BatchListPanelProps {
  batches: ReplenishmentBatchViewDto[];
  selectedBatchId: string | null;
  loading: boolean;
  collapsed: boolean;
  isReadOnly: boolean;
  onToggleCollapse: () => void;
  onSelectBatch: (batchId: string) => void;
  onOpenCreateBatch: () => void;
  onRequestDeleteBatch?: (batch: ReplenishmentBatchViewDto) => void;
  onBatchContextMenu?: (
    event: MouseEvent<HTMLDivElement>,
    batch: ReplenishmentBatchViewDto,
  ) => void;
}

export const BatchListPanel = memo(function BatchListPanel({
  batches,
  selectedBatchId,
  loading,
  collapsed,
  isReadOnly,
  onToggleCollapse,
  onSelectBatch,
  onOpenCreateBatch,
  onRequestDeleteBatch,
  onBatchContextMenu,
}: BatchListPanelProps) {
  const { locale, t, tf } = useLocale();
  const [coldOpen, setColdOpen] = useState(false);

  const grouped = useMemo(() => {
    const active: ReplenishmentBatchViewDto[] = [];
    const recentArchived: ReplenishmentBatchViewDto[] = [];
    const coldArchived: ReplenishmentBatchViewDto[] = [];

    for (const batch of batches) {
      if (batch.archiveBucket === 'over_2_months') {
        coldArchived.push(batch);
      } else if (batch.status === 'archived') {
        recentArchived.push(batch);
      } else {
        active.push(batch);
      }
    }
    return { active, recentArchived, coldArchived };
  }, [batches]);

  if (collapsed) {
    return (
      <aside
        className="rw-batch-panel is-collapsed"
        aria-label={t('补货批次列表', 'Replenishment batch list')}
      >
        <button
          type="button"
          className="rw-batch-collapse-btn"
          onClick={onToggleCollapse}
          title={t('展开批次列表', 'Expand batch list')}
          aria-label={t('展开批次列表', 'Expand batch list')}
        >
          <PanelLeftOpen size={15} />
        </button>
        <div className="rw-batch-collapsed-label font-mono">
          {tf('批次 ({count})', 'Batches ({count})', { count: batches.length })}
        </div>
      </aside>
    );
  }

  const renderBatchItem = (batch: ReplenishmentBatchViewDto) => {
    const isSelected = batch.id === selectedBatchId;
    const statusLabel = getBatchStatusLabel(batch.status, locale);
    const displayTitle = batch.title ? translateWorkflowDynamicText(batch.title, locale) : '';
    const isArchived = batch.status === 'archived';
    const isPruned = Boolean(
      batch.bitablePrunedAt || batch.bitableMeta?.status === 'pruned_to_excel',
    );
    const hasBitable = Boolean(
      batch.bitableMeta &&
        !isPruned &&
        Object.keys(batch.bitableMeta.tables ?? {}).length > 0,
    );
    const qty =
      batch.summary?.totalFinalQty && batch.summary.totalFinalQty > 0
        ? batch.summary.totalFinalQty
        : (batch.summary?.totalSuggestedQty ?? 0);

    const handleCardKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelectBatch(batch.id);
      }
    };

    return (
      <div
        key={batch.id}
        role="button"
        tabIndex={0}
        className={`rw-batch-item${isSelected ? ' is-selected' : ''}${
          isArchived ? ' is-archived' : ''
        }`}
        onClick={() => onSelectBatch(batch.id)}
        onKeyDown={handleCardKeyDown}
        onContextMenu={(event) => onBatchContextMenu?.(event, batch)}
      >
        <div className="rw-batch-item-top">
          <span className="rw-batch-code font-mono">{batch.batchCode}</span>
          <div className="rw-batch-item-badges">
            <span className={`rw-batch-status-pill is-${batch.status}`}>
              {statusLabel}
            </span>
            {!isReadOnly && onRequestDeleteBatch && (
              <button
                type="button"
                className="rw-batch-delete-btn"
                title={tf('删除批次 {code}', 'Delete batch {code}', { code: batch.batchCode })}
                aria-label={tf('删除批次 {code}', 'Delete batch {code}', { code: batch.batchCode })}
                onClick={(event) => {
                  event.stopPropagation();
                  onRequestDeleteBatch(batch);
                }}
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>
        </div>
        {displayTitle && (
          <div className="rw-batch-title" title={displayTitle}>
            {displayTitle}
          </div>
        )}
        <div className="rw-batch-meta font-mono">
          <span>
            {tf('下单 {date}', 'Order {date}', { date: batch.orderDate })}
            {hasBitable
              ? t(' · 多维表', ' · Cloud Sheet')
              : isPruned
                ? t(' · 仅Excel', ' · Excel Only')
                : ''}
          </span>
          <span>
            {tf('{rows} 行 · {qty} 双', '{rows} rows · {qty} prs', {
              rows: formatWorkflowInt(batch.summary?.totalRows ?? 0, locale),
              qty: formatWorkflowInt(qty, locale),
            })}
          </span>
        </div>
      </div>
    );
  };

  return (
    <aside
      className="rw-batch-panel"
      aria-label={t('补货批次列表', 'Replenishment batch list')}
    >
      <div className="rw-batch-panel-header">
        <div className="rw-batch-panel-title">
          <Layers size={14} aria-hidden="true" />
          <span>{t('补货批次', 'Batches')}</span>
          <span className="rw-batch-total-pill font-mono">{batches.length}</span>
        </div>
        <div className="rw-batch-panel-actions">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="rw-icon-btn-sm"
            onClick={onOpenCreateBatch}
            disabled={isReadOnly}
            title={
              isReadOnly
                ? t('只读权限不可新建批次', 'Read-only role cannot create batches')
                : t('新建补货批次', 'New replenishment batch')
            }
            aria-label={t('新建补货批次', 'New replenishment batch')}
          >
            <Plus size={14} />
          </Button>
          <button
            type="button"
            className="rw-batch-collapse-btn"
            onClick={onToggleCollapse}
            title={t('折叠批次列表', 'Collapse batch list')}
            aria-label={t('折叠批次列表', 'Collapse batch list')}
          >
            <PanelLeftClose size={14} />
          </button>
        </div>
      </div>

      <div className="rw-batch-scroll">
        {loading && batches.length === 0 ? (
          <div className="rw-batch-empty">{t('正在加载历史批次…', 'Loading batch history...')}</div>
        ) : batches.length === 0 ? (
          <div className="rw-batch-empty">
            <p>{t('暂无补货批次', 'No replenishment batches')}</p>
            <Button
              type="button"
              size="sm"
              className="rw-primary-btn"
              onClick={onOpenCreateBatch}
              disabled={isReadOnly}
            >
              <Plus size={13} />
              <span>{t('新建首个批次', 'Create First Batch')}</span>
            </Button>
          </div>
        ) : (
          <>
            <section className="rw-batch-group">
              <div className="rw-batch-group-label">
                <span>{t('活跃批次', 'Active Batches')}</span>
                <span className="font-mono">{grouped.active.length}</span>
              </div>
              {grouped.active.length === 0 ? (
                <div className="rw-batch-group-empty">{t('暂无进行中批次', 'No active batches')}</div>
              ) : (
                <div className="rw-batch-list">
                  {grouped.active.map(renderBatchItem)}
                </div>
              )}
            </section>

            {grouped.recentArchived.length > 0 && (
              <section className="rw-batch-group">
                <div className="rw-batch-group-label">
                  <span>
                    <Archive size={11} aria-hidden="true" />{' '}
                    {t('近一季度归档', 'Archived (<90d)')}
                  </span>
                  <span className="font-mono">
                    {grouped.recentArchived.length}
                  </span>
                </div>
                <div className="rw-batch-list">
                  {grouped.recentArchived.map(renderBatchItem)}
                </div>
              </section>
            )}

            {grouped.coldArchived.length > 0 && (
              <section className="rw-batch-group">
                <button
                  type="button"
                  className="rw-batch-cold-toggle"
                  onClick={() => setColdOpen((prev) => !prev)}
                  aria-expanded={coldOpen}
                >
                  <span className="rw-batch-cold-left">
                    {coldOpen ? (
                      <ChevronDown size={12} />
                    ) : (
                      <ChevronRight size={12} />
                    )}
                    <FolderClock size={11} aria-hidden="true" />
                    <span>{t('超一季度冷归档 (Excel 永久下载)', 'Cold Archive (>90d · Excel Only)')}</span>
                  </span>
                  <span className="font-mono">
                    {grouped.coldArchived.length}
                  </span>
                </button>
                {coldOpen && (
                  <div className="rw-batch-list">
                    {grouped.coldArchived.map(renderBatchItem)}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </aside>
  );
});

export default BatchListPanel;
