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
import { type Item } from '../types';
import type { RankingsTab } from './RankingsToolbar';
import { useLocale } from '@/i18n';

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

function formatUnitCost(
  value: number,
  nf: (value: number, options?: Intl.NumberFormatOptions) => string,
): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  return nf(value, {
    minimumFractionDigits: value % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 2,
  });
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
  const { t, tf } = useLocale();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className="rankings-thumb-placeholder"
        title={title ? tf('{title}（暂无图片）', '{title} (No image)', { title }) : t('暂无图片', 'No image')}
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
      aria-label={tf('查看大图：{title}', 'View large image: {title}', { title })}
      title={t('点击放大查看图片', 'Click to zoom image')}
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
  const { isEn, t, td } = useLocale();
  const trimmedSize = String(entry.size || '').trim();
  const normalizedSize = trimmedSize
    ? isEn
      ? trimmedSize === '均码'
        ? 'One Size'
        : trimmedSize.endsWith('码') || /^\d/.test(trimmedSize)
          ? `Size ${trimmedSize.replace(/码$/, '')}`
          : td(trimmedSize)
      : `${trimmedSize.replace(/码$/, '')}码`
    : '';
  const colorDisplay = entry.color ? td(entry.color) : t('默认色', 'Default Color');
  const variantText = [colorDisplay, normalizedSize]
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
            label={t('款号', 'Style')}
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
  const { locale, t, tf, td, nf } = useLocale();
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
                ? t('没有符合当前筛选条件的 SKU', 'No SKUs match the current filters')
                : mode === 'risk'
                  ? t('当前国家范围暂无断货预警 SKU', 'No at-risk stockout SKUs in current site scope')
                  : t('当前国家范围暂无滞销沉淀资金 SKU（鞋类）', 'No slow-moving footwear SKUs with tied capital in current site scope')}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                className="rankings-empty-reset-btn"
                onClick={onResetFilters}
              >
                {t('清空筛选条件', 'Clear Filters')}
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
                <th className="text-center">{t('排名', 'Rank')}</th>
                <th className="text-center">{t('图片', 'Image')}</th>
                <th>{t('SKU / 款号 / 颜色·尺码', 'SKU / Style / Color·Size')}</th>
                <th>{t('品类', 'Category')}</th>
                <th className="text-right">{t('可用库存', 'Available')}</th>
                <th className="text-right">{t('30d 销量', '30D Sales')}</th>
                <th>{t('预警分类', 'Alert Type')}</th>
                <th className="text-right">{t('建议下单', 'Suggested Order')}</th>
                <th className="text-center">{t('操作', 'Actions')}</th>
              </tr>
            ) : (
              <tr>
                <th className="text-center">{t('排名', 'Rank')}</th>
                <th className="text-center">{t('图片', 'Image')}</th>
                <th>{t('SKU / 款号 / 颜色·尺码', 'SKU / Style / Color·Size')}</th>
                <th>{t('品类', 'Category')}</th>
                <th className="text-right">{t('存货件数', 'On-Hand Qty')}</th>
                <th className="text-right">{t('30d 销量', '30D Sales')}</th>
                <th className="text-right">{t('估算单价', 'Est. Unit Cost')}</th>
                <th className="text-right">{t('积压采购资金', 'Tied Capital')}</th>
                <th className="text-center">{t('操作', 'Actions')}</th>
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
                    ? entry.alerts.map((alert) => td(alert.reason)).join(locale === 'en' ? '; ' : '；')
                    : entry.inventoryStatus
                      ? td(entry.inventoryStatus)
                      : t('预警', 'Alert');
                const previewTitle = [
                  entry.skuCode || entry.spuCode,
                  entry.color ? td(entry.color) : '',
                  entry.size,
                ]
                  .filter(Boolean)
                  .join(' · ');
                const categoryTitle = entry.category === '未分类' ? t('未分类', 'Uncategorized') : td(entry.category);
                const leafCatDisplay = entry.leafCategory === '未分类' ? t('未分类', 'Uncategorized') : td(entry.leafCategory);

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
                        title={previewTitle || t('商品图片', 'Product Image')}
                        onHoverEnter={handleImageMouseEnter}
                        onHoverMove={handleImageMouseMove}
                        onHoverLeave={handleImageMouseLeave}
                        onPreview={openImagePreview}
                      />
                    </td>
                    <td>
                      <RankingsIdentityCell entry={entry} />
                    </td>
                    <td className="rankings-category-cell" title={categoryTitle}>
                      <span className="rankings-category-text">{leafCatDisplay}</span>
                    </td>
                    <td className="text-right rankings-stock-cell">
                      <span className="rankings-cell-primary font-mono">
                        {nf(entry.available)}
                      </span>
                      <span className="rankings-cell-sub font-mono">
                        {tf('在途 {transit} · 生产 {prod}', 'Transit {transit} · Prod {prod}', {
                          transit: nf(entry.overseasTransit),
                          prod: nf(entry.productionTransit),
                        })}
                      </span>
                    </td>
                    <td className="text-right font-mono rankings-sales-cell">
                      {nf(entry.sales30d)}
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
                                {td(DECISION_ALERT_CATEGORY_LABELS[category])}
                              </HudStatusBadge>
                            ))
                          ) : (
                            <HudStatusBadge
                              status={entry.inventoryStatus || t('预警', 'Alert')}
                              variant={getStatusVariant(entry.inventoryStatus || '库存预警')}
                            />
                          )}
                        </div>
                        {entry.stockoutDate && (
                          <span className="rankings-cell-sub font-mono">
                            {tf('首断 {date}', '1st Out {date}', { date: entry.stockoutDate })}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="text-right rankings-order font-mono">
                      {nf(entry.order)}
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
                          {t('详情', 'Details')}
                        </button>
                        {onOpenRowContextMenu && (
                          <button
                            type="button"
                            className="rankings-inline-more-btn"
                            aria-haspopup="menu"
                            aria-expanded={activeContextRowId === entry.row.id}
                            aria-label={tf('更多操作：{target}', 'More actions: {target}', {
                              target: entry.skuCode || entry.spuCode || t('当前行', 'current row'),
                            })}
                            title={t('更多操作（也可在行内右键）', 'More actions (or right-click row)')}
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
              const previewTitle = [
                entry.skuCode || entry.spuCode,
                entry.color ? td(entry.color) : '',
                entry.size,
              ]
                .filter(Boolean)
                .join(' · ');
              const categoryTitle = entry.category === '未分类' ? t('未分类', 'Uncategorized') : td(entry.category);
              const leafCatDisplay = entry.leafCategory === '未分类' ? t('未分类', 'Uncategorized') : td(entry.leafCategory);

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
                      title={previewTitle || t('商品图片', 'Product Image')}
                      onHoverEnter={handleImageMouseEnter}
                      onHoverMove={handleImageMouseMove}
                      onHoverLeave={handleImageMouseLeave}
                      onPreview={openImagePreview}
                    />
                  </td>
                  <td>
                    <RankingsIdentityCell entry={entry} />
                  </td>
                  <td className="rankings-category-cell" title={categoryTitle}>
                    <span className="rankings-category-text">{leafCatDisplay}</span>
                  </td>
                  <td className="text-right font-mono rankings-stock-cell">
                    {nf(entry.available)}
                  </td>
                  <td className="text-right font-mono rankings-sales-cell">
                    {nf(entry.sales)}
                  </td>
                  <td className="text-right font-mono rankings-cost-cell">
                    ¥{formatUnitCost(entry.cost, nf)}
                  </td>
                  <td className="text-right rankings-value font-mono">
                    ¥{nf(Math.round(entry.tiedValue))}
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
                        {t('详情', 'Details')}
                      </button>
                      {onOpenRowContextMenu && (
                        <button
                          type="button"
                          className="rankings-inline-more-btn"
                          aria-haspopup="menu"
                          aria-expanded={activeContextRowId === entry.row.id}
                          aria-label={tf('更多操作：{target}', 'More actions: {target}', {
                            target: entry.skuCode || entry.spuCode || t('当前行', 'current row'),
                          })}
                          title={t('更多操作（也可在行内右键）', 'More actions (or right-click row)')}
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
