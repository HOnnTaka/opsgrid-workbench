import { memo, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { MoreVertical, Package } from 'lucide-react';
import type { DecisionAlertCategoryV2, DecisionAlertV2 } from '@shared/daily-inventory-v2';
import HudStatusBadge, {
  getStatusVariant,
  type StatusVariant,
} from '@/components/ui/HudStatusBadge';
import { CopyableCode } from '@/components/business-ui/CopyableCode';
import { shouldIgnoreContextMenuEvent } from '@/components/business-ui/MaintenanceContextMenu';
import { OperationalEmptyState } from '@/components/business-ui/OperationalPage';
import { SpuCardImage } from '../SpuCardImage';
import ImagePreviewModal, {
  ImageHoverPreviewCard,
  useImageHoverPreview,
  useImagePreview,
} from '../ImagePreviewModal';
import { PositionBadge } from '../SkuCountryComparisonDrawer';
import { DECISION_ALERT_CATEGORY_LABELS } from '../decision-alerts';
import { num, type Item } from '../types';
import type { RankingsTab } from './RankingsToolbar';

const VIRTUAL_ROW_HEIGHT = 64;
const COMPACT_MOBILE_ROW_HEIGHT = 48;
const VIRTUAL_OVERSCAN = 10;

export interface RankingsBaseEntry {
  row: Item;
  skuCode: string;
  spuCode: string;
  color: string;
  size: string;
  category: string;
  leafCategory: string;
  position: string;
  imageUrl: string;
}

export interface RankingsRiskEntry extends RankingsBaseEntry {
  alerts: DecisionAlertV2[];
  order: number;
  rank: number;
  available: number;
  overseasTransit: number;
  productionTransit: number;
  sales30d: number;
  inventoryStatus: string;
  stockoutDate: string;
}

export interface RankingsTiedEntry extends RankingsBaseEntry {
  available: number;
  sales: number;
  cost: number;
  tiedValue: number;
}

export interface RankingsRowContextMenuPayload {
  entry: RankingsRiskEntry | RankingsTiedEntry;
  mode: RankingsTab;
  x: number;
  y: number;
  previewTitle: string;
  openImagePreview: (src: string, title?: string) => void;
}

export interface RankingsVirtualTableProps {
  mode: RankingsTab;
  riskEntries: RankingsRiskEntry[];
  tiedEntries: RankingsTiedEntry[];
  hasActiveFilters: boolean;
  activeContextRowId?: string | null;
  onOpenHierarchy: (item: Item) => void;
  onOpenDetail: (item: Item) => void;
  onOpenRowContextMenu?: (payload: RankingsRowContextMenuPayload) => void;
  onResetFilters: () => void;
}

function alertCategoryVariant(
  category: DecisionAlertCategoryV2,
  alerts: readonly DecisionAlertV2[],
): StatusVariant {
  if (category === 'inventory-risk') {
    const hasHigh = alerts.some(
      (alert) =>
        alert.category === category &&
        (alert.severity === 'critical' || alert.severity === 'high'),
    );
    return hasHigh ? 'alarm' : 'warning';
  }
  if (category === 'data-quality') return 'below';
  return 'order';
}

function formatUnitCost(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  return new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: value % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 2,
  }).format(value);
}

interface RankingsThumbCellProps {
  src: string;
  title: string;
  onHoverEnter: (event: MouseEvent<HTMLElement>, src: string, title: string) => void;
  onHoverMove: (event: MouseEvent<HTMLElement>) => void;
  onHoverLeave: () => void;
  onPreview: (src: string, title: string) => void;
}

const RankingsThumbCell = memo(function RankingsThumbCell({
  src,
  title,
  onHoverEnter,
  onHoverMove,
  onHoverLeave,
  onPreview,
}: RankingsThumbCellProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className="rankings-thumb-placeholder"
        title={title ? `${title}（暂无图片）` : '暂无图片'}
        onClick={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <Package size={18} aria-hidden="true" />
      </div>
    );
  }

  return (
    <button
      type="button"
      className="rankings-thumb-btn"
      aria-label={`查看大图：${title}`}
      title="点击放大查看图片"
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onPreview(src, title);
      }}
      onMouseEnter={(event) => onHoverEnter(event, src, title)}
      onMouseMove={onHoverMove}
      onMouseLeave={onHoverLeave}
    >
      <SpuCardImage
        src={src}
        alt={title}
        size="thumb"
        className="rankings-thumb-img"
        onAllFailed={() => setFailed(true)}
      />
    </button>
  );
});

const RankingsIdentityCell = memo(function RankingsIdentityCell({
  entry,
}: {
  entry: RankingsBaseEntry;
}) {
  const normalizedSize = entry.size
    ? `${String(entry.size).replace(/码$/, '')}码`
    : '';
  const variantText = [entry.color || '默认色', normalizedSize]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="rankings-identity-cell">
      <div className="rankings-identity-primary">
        {entry.skuCode ? (
          <CopyableCode
            code={entry.skuCode}
            label="SKU"
            inline
            className="rankings-sku-copy"
            textClassName="rankings-sku-code font-mono"
          />
        ) : (
          <span className="rankings-sku-code font-mono">—</span>
        )}
        {entry.position !== '-' && <PositionBadge tier={entry.position} mini />}
      </div>
      <div className="rankings-identity-secondary">
        {entry.spuCode && (
          <CopyableCode
            code={entry.spuCode}
            label="款号"
            inline
            iconSize={10}
            className="rankings-spu-copy"
            textClassName="rankings-spu-code font-mono"
          />
        )}
        {variantText && (
          <span className="rankings-sku-variant" title={variantText}>
            {variantText}
          </span>
        )}
      </div>
    </div>
  );
});

/**
 * 排行页虚拟滚动明细表格（固定 64px 行高 + overscan: 10 + 48×48 缩略图与大图预览）
 */
export const RankingsVirtualTable = memo(function RankingsVirtualTable({
  mode,
  riskEntries,
  tiedEntries,
  hasActiveFilters,
  activeContextRowId,
  onOpenHierarchy,
  onOpenDetail,
  onOpenRowContextMenu,
  onResetFilters,
}: RankingsVirtualTableProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [isCompactMobile, setIsCompactMobile] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 768px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(max-width: 768px)');
    const sync = () => setIsCompactMobile(mql.matches);
    sync();
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', sync);
      return () => mql.removeEventListener('change', sync);
    }
    mql.addListener(sync);
    return () => mql.removeListener(sync);
  }, []);

  const {
    hoveredImage,
    handleImageMouseEnter,
    handleImageMouseMove,
    handleImageMouseLeave,
    clearImageHover,
  } = useImageHoverPreview();
  const { activeImage, openImagePreview, closeImagePreview } = useImagePreview();

  const entries = mode === 'risk' ? riskEntries : tiedEntries;

  const rowVirtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => (isCompactMobile ? COMPACT_MOBILE_ROW_HEIGHT : VIRTUAL_ROW_HEIGHT),
    overscan: VIRTUAL_OVERSCAN,
    getItemKey: (index) => entries[index]?.row.id ?? index,
  });

  useEffect(() => {
    if (typeof rowVirtualizer.measure === 'function') {
      rowVirtualizer.measure();
    }
  }, [isCompactMobile, rowVirtualizer]);

  useEffect(() => {
    clearImageHover();
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [mode, clearImageHover]);

  const virtualItems = rowVirtualizer.getVirtualItems();
  const totalSize = rowVirtualizer.getTotalSize();
  const paddingTop = virtualItems.length > 0 ? virtualItems[0].start : 0;
  const paddingBottom =
    virtualItems.length > 0
      ? Math.max(0, totalSize - virtualItems[virtualItems.length - 1].end)
      : 0;

  const handleRowClick = (event: MouseEvent<HTMLTableRowElement>, row: Item) => {
    if (window.getSelection()?.toString().trim()) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, [role="button"]')) return;
    onOpenHierarchy(row);
  };

  const triggerRowContextMenuAt = (
    x: number,
    y: number,
    entry: RankingsRiskEntry | RankingsTiedEntry,
    previewTitle: string,
  ) => {
    if (!onOpenRowContextMenu) return;
    clearImageHover();
    onOpenRowContextMenu({
      entry,
      mode,
      x,
      y,
      previewTitle,
      openImagePreview,
    });
  };

  const handleRowContextMenu = (
    event: MouseEvent<HTMLTableRowElement>,
    entry: RankingsRiskEntry | RankingsTiedEntry,
    previewTitle: string,
  ) => {
    if (!onOpenRowContextMenu || shouldIgnoreContextMenuEvent(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    triggerRowContextMenuAt(event.clientX, event.clientY, entry, previewTitle);
  };

  const handleRowKeyDown = (
    event: KeyboardEvent<HTMLTableRowElement>,
    entry: RankingsRiskEntry | RankingsTiedEntry,
    previewTitle: string,
  ) => {
    if (!onOpenRowContextMenu) return;
    const isContextKey =
      event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10');
    if (!isContextKey) return;
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    triggerRowContextMenuAt(
      rect.left + Math.min(240, rect.width / 2),
      rect.top + rect.height / 2,
      entry,
      previewTitle,
    );
  };

  if (entries.length === 0) {
    return (
      <div className="rankings-empty-wrap">
        <OperationalEmptyState className="rankings-empty-state">
          <div className="rankings-empty-inner">
            <p className="rankings-empty-title">
              {hasActiveFilters
                ? '没有符合当前筛选条件的 SKU'
                : mode === 'risk'
                  ? '当前国家范围暂无断货预警 SKU'
                  : '当前国家范围暂无滞销沉淀资金 SKU（鞋类）'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                className="rankings-empty-reset-btn"
                onClick={onResetFilters}
              >
                清空筛选条件
              </button>
            )}
          </div>
        </OperationalEmptyState>
      </div>
    );
  }

  const colCount = 9;

  return (
    <>
      <div
        ref={scrollRef}
        className="rankings-table-scroll"
        onScroll={clearImageHover}
      >
        <table className="lt-rank-table rankings-table">
          <colgroup>
            <col className="rankings-col-rank" />
            <col className="rankings-col-image" />
            <col className="rankings-col-identity" />
            <col className="rankings-col-category" />
            <col className="rankings-col-stock" />
            <col className="rankings-col-sales" />
            <col className={mode === 'risk' ? 'rankings-col-alert' : 'rankings-col-cost'} />
            <col className={mode === 'risk' ? 'rankings-col-order' : 'rankings-col-tied'} />
            <col className="rankings-col-action" />
          </colgroup>
          <thead>
            {mode === 'risk' ? (
              <tr>
                <th className="text-center">排名</th>
                <th className="text-center">图片</th>
                <th>SKU / 款号 / 颜色·尺码</th>
                <th>品类</th>
                <th className="text-right">可用库存</th>
                <th className="text-right">30d 销量</th>
                <th>预警分类</th>
                <th className="text-right">建议下单</th>
                <th className="text-center">操作</th>
              </tr>
            ) : (
              <tr>
                <th className="text-center">排名</th>
                <th className="text-center">图片</th>
                <th>SKU / 款号 / 颜色·尺码</th>
                <th>品类</th>
                <th className="text-right">存货件数</th>
                <th className="text-right">30d 销量</th>
                <th className="text-right">估算单价</th>
                <th className="text-right">积压采购资金</th>
                <th className="text-center">操作</th>
              </tr>
            )}
          </thead>
          <tbody>
            {paddingTop > 0 && (
              <tr aria-hidden="true" className="rankings-virtual-spacer">
                <td colSpan={colCount} style={{ height: `${paddingTop}px` }} />
              </tr>
            )}

            {virtualItems.map((virtualRow) => {
              const index = virtualRow.index;
              if (mode === 'risk') {
                const entry = riskEntries[index];
                if (!entry) return null;
                const uniqueCategories = [
                  ...new Set(entry.alerts.map((alert) => alert.category)),
                ];
                const alertTitle =
                  entry.alerts.length > 0
                    ? entry.alerts.map((alert) => alert.reason).join('；')
                    : entry.inventoryStatus || '预警';
                const previewTitle = [entry.skuCode || entry.spuCode, entry.color, entry.size]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <tr
                    key={entry.row.id}
                    data-index={index}
                    className={`rankings-virtual-row${activeContextRowId === entry.row.id ? ' is-context-active' : ''}`}
                    onClick={(event) => handleRowClick(event, entry.row)}
                    onContextMenu={(event) => handleRowContextMenu(event, entry, previewTitle)}
                    onKeyDown={(event) => handleRowKeyDown(event, entry, previewTitle)}
                  >
                    <td className="rankings-index text-center font-mono">{index + 1}</td>
                    <td
                      className="rankings-image-cell"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <RankingsThumbCell
                        src={entry.imageUrl}
                        title={previewTitle || '商品图片'}
                        onHoverEnter={handleImageMouseEnter}
                        onHoverMove={handleImageMouseMove}
                        onHoverLeave={handleImageMouseLeave}
                        onPreview={openImagePreview}
                      />
                    </td>
                    <td>
                      <RankingsIdentityCell entry={entry} />
                    </td>
                    <td className="rankings-category-cell" title={entry.category}>
                      <span className="rankings-category-text">{entry.leafCategory}</span>
                    </td>
                    <td className="text-right rankings-stock-cell">
                      <span className="rankings-cell-primary font-mono">
                        {num(entry.available)}
                      </span>
                      <span className="rankings-cell-sub font-mono">
                        在途 {num(entry.overseasTransit)} · 生产 {num(entry.productionTransit)}
                      </span>
                    </td>
                    <td className="text-right font-mono rankings-sales-cell">
                      {num(entry.sales30d)}
                    </td>
                    <td className="rankings-alert-cell" title={alertTitle}>
                      <div className="rankings-alert-stack">
                        <div className="rankings-alert-badges">
                          {uniqueCategories.length > 0 ? (
                            uniqueCategories.map((category) => (
                              <HudStatusBadge
                                key={category}
                                variant={alertCategoryVariant(category, entry.alerts)}
                              >
                                {DECISION_ALERT_CATEGORY_LABELS[category]}
                              </HudStatusBadge>
                            ))
                          ) : (
                            <HudStatusBadge
                              status={entry.inventoryStatus || '预警'}
                              variant={getStatusVariant(entry.inventoryStatus || '预警')}
                            />
                          )}
                        </div>
                        {entry.stockoutDate && (
                          <span className="rankings-cell-sub font-mono">
                            首断 {entry.stockoutDate}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="text-right rankings-order font-mono">
                      {num(entry.order)}
                    </td>
                    <td
                      className="text-center rankings-action-cell"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <div className="rankings-action-group">
                        <button
                          type="button"
                          className="rankings-inline-detail-btn"
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpenDetail(entry.row);
                          }}
                        >
                          详情
                        </button>
                        {onOpenRowContextMenu && (
                          <button
                            type="button"
                            className="rankings-inline-more-btn"
                            aria-haspopup="menu"
                            aria-expanded={activeContextRowId === entry.row.id}
                            aria-label={`更多操作：${entry.skuCode || entry.spuCode || '当前行'}`}
                            title="更多操作（也可在行内右键）"
                            onClick={(event) => {
                              event.stopPropagation();
                              const rect = event.currentTarget.getBoundingClientRect();
                              triggerRowContextMenuAt(rect.right, rect.bottom + 4, entry, previewTitle);
                            }}
                          >
                            <MoreVertical size={13} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              }

              const entry = tiedEntries[index];
              if (!entry) return null;
              const previewTitle = [entry.skuCode || entry.spuCode, entry.color, entry.size]
                .filter(Boolean)
                .join(' · ');

              return (
                <tr
                  key={entry.row.id}
                  data-index={index}
                  className={`rankings-virtual-row${activeContextRowId === entry.row.id ? ' is-context-active' : ''}`}
                  onClick={(event) => handleRowClick(event, entry.row)}
                  onContextMenu={(event) => handleRowContextMenu(event, entry, previewTitle)}
                  onKeyDown={(event) => handleRowKeyDown(event, entry, previewTitle)}
                >
                  <td className="rankings-index text-center font-mono">{index + 1}</td>
                  <td
                    className="rankings-image-cell"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <RankingsThumbCell
                      src={entry.imageUrl}
                      title={previewTitle || '商品图片'}
                      onHoverEnter={handleImageMouseEnter}
                      onHoverMove={handleImageMouseMove}
                      onHoverLeave={handleImageMouseLeave}
                      onPreview={openImagePreview}
                    />
                  </td>
                  <td>
                    <RankingsIdentityCell entry={entry} />
                  </td>
                  <td className="rankings-category-cell" title={entry.category}>
                    <span className="rankings-category-text">{entry.leafCategory}</span>
                  </td>
                  <td className="text-right font-mono rankings-stock-cell">
                    {num(entry.available)}
                  </td>
                  <td className="text-right font-mono rankings-sales-cell">
                    {num(entry.sales)}
                  </td>
                  <td className="text-right font-mono rankings-cost-cell">
                    ¥{formatUnitCost(entry.cost)}
                  </td>
                  <td className="text-right rankings-value font-mono">
                    ¥{num(Math.round(entry.tiedValue))}
                  </td>
                  <td
                    className="text-center rankings-action-cell"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <div className="rankings-action-group">
                      <button
                        type="button"
                        className="rankings-inline-detail-btn"
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenDetail(entry.row);
                        }}
                      >
                        详情
                      </button>
                      {onOpenRowContextMenu && (
                        <button
                          type="button"
                          className="rankings-inline-more-btn"
                          aria-haspopup="menu"
                          aria-expanded={activeContextRowId === entry.row.id}
                          aria-label={`更多操作：${entry.skuCode || entry.spuCode || '当前行'}`}
                          title="更多操作（也可在行内右键）"
                          onClick={(event) => {
                            event.stopPropagation();
                            const rect = event.currentTarget.getBoundingClientRect();
                            triggerRowContextMenuAt(rect.right, rect.bottom + 4, entry, previewTitle);
                          }}
                        >
                          <MoreVertical size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}

            {paddingBottom > 0 && (
              <tr aria-hidden="true" className="rankings-virtual-spacer">
                <td colSpan={colCount} style={{ height: `${paddingBottom}px` }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <ImageHoverPreviewCard image={hoveredImage} />
      <ImagePreviewModal image={activeImage} onClose={closeImagePreview} />
    </>
  );
});

export default RankingsVirtualTable;
