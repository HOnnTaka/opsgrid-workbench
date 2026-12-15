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
import { Button } from '@/components/ui/button';
import {
  BATCH_STATUS_LABELS,
  formatWorkflowInt,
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
      <aside className="rw-batch-panel is-collapsed" aria-label="补货批次列表">
        <button
          type="button"
          className="rw-batch-collapse-btn"
          onClick={onToggleCollapse}
          title="展开批次列表"
          aria-label="展开批次列表"
        >
          <PanelLeftOpen size={15} />
        </button>
        <div className="rw-batch-collapsed-label font-mono">
          批次 ({batches.length})
        </div>
      </aside>
    );
  }

  const renderBatchItem = (batch: ReplenishmentBatchViewDto) => {
    const isSelected = batch.id === selectedBatchId;
    const statusLabel = BATCH_STATUS_LABELS[batch.status] || batch.status;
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
                title={`删除批次 ${batch.batchCode}`}
                aria-label={`删除批次 ${batch.batchCode}`}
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
        {batch.title && (
          <div className="rw-batch-title" title={batch.title}>
            {batch.title}
          </div>
        )}
        <div className="rw-batch-meta font-mono">
          <span>
            下单 {batch.orderDate}
            {hasBitable ? ' · 多维表' : isPruned ? ' · 仅Excel' : ''}
          </span>
          <span>
            {formatWorkflowInt(batch.summary?.totalRows ?? 0)} 行 ·{' '}
            {formatWorkflowInt(qty)} 双
          </span>
        </div>
      </div>
    );
  };

  return (
    <aside className="rw-batch-panel" aria-label="补货批次列表">
      <div className="rw-batch-panel-header">
        <div className="rw-batch-panel-title">
          <Layers size={14} aria-hidden="true" />
          <span>补货批次</span>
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
            title={isReadOnly ? '只读权限不可新建批次' : '新建补货批次'}
            aria-label="新建补货批次"
          >
            <Plus size={14} />
          </Button>
          <button
            type="button"
            className="rw-batch-collapse-btn"
            onClick={onToggleCollapse}
            title="折叠批次列表"
            aria-label="折叠批次列表"
          >
            <PanelLeftClose size={14} />
          </button>
        </div>
      </div>

      <div className="rw-batch-scroll">
        {loading && batches.length === 0 ? (
          <div className="rw-batch-empty">正在加载历史批次…</div>
        ) : batches.length === 0 ? (
          <div className="rw-batch-empty">
            <p>暂无补货批次</p>
            <Button
              type="button"
              size="sm"
              className="rw-primary-btn"
              onClick={onOpenCreateBatch}
              disabled={isReadOnly}
            >
              <Plus size={13} />
              <span>新建首个批次</span>
            </Button>
          </div>
        ) : (
          <>
            <section className="rw-batch-group">
              <div className="rw-batch-group-label">
                <span>活跃批次</span>
                <span className="font-mono">{grouped.active.length}</span>
              </div>
              {grouped.active.length === 0 ? (
                <div className="rw-batch-group-empty">暂无进行中批次</div>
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
                    <Archive size={11} aria-hidden="true" /> 近一季度归档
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
                    <span>超一季度冷归档 (Excel 永久下载)</span>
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
