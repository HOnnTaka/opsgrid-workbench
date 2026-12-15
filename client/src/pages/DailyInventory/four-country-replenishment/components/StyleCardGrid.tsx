import {
  memo,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type MouseEventHandler,
  type RefObject,
} from 'react';
import { ArrowUpRight, Package } from 'lucide-react';
import { Link } from 'react-router-dom';
import { calculateFourCountryReplenishmentMonthlySales } from '@shared/daily-inventory-semantics';
import { decisionCountryByCode } from '@shared/daily-inventory-v2';
import { isFourCountryReplenishmentActionJudgmentPaused } from '@shared/four-country-replenishment-board-presentation';
import type { FourCountryReplenishmentSnapshot, ReplenishmentV9CountryCode } from '@shared/replenishment-v9';
import { formatDisplayStyleCode } from '@shared/style-code-format';
import { InventoryBandStrip } from '@/components/business-ui/DualTrackInventoryChart';
import { OperationalPanel } from '@/components/business-ui/OperationalPage';
import { Button } from '@/components/ui/button';
import { HudStatusBadge } from '@/components/ui/HudStatusBadge';
import { INVENTORY_ROUTES } from '@/routes/inventory-routes';
import { PositionBadge } from './TierPositionBadge';
import { ImageHoverPreviewCard, useImageHoverPreview } from '../../ImagePreviewModal';
import { useOptionalSkuFocus } from '../../SkuFocusContext';
import { SpuCardImage } from '../../SpuCardImage';
import type { FourCountryReplenishmentStyleView } from '../types';
import { formatBoardNumber, selectFourCountryReplenishmentChartData } from '../utils/board-selectors';

const COUNTRY_SHORT_NAME: Record<ReplenishmentV9CountryCode, string> = {
  TH: '泰国',
  PH: '菲律宾',
  ID: '印尼',
  MY: '马来',
};

/**
 * 性能优化 #6：全局单实例共享 IntersectionObserver 注册表，替代每卡单独实例化。
 */
type VisibilityCallback = (isIntersecting: boolean) => void;
const observerListeners = new WeakMap<Element, VisibilityCallback>();
let sharedCardObserver: IntersectionObserver | null = null;

function getSharedCardObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver !== 'function') return null;
  if (!sharedCardObserver) {
    sharedCardObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const cb = observerListeners.get(entry.target);
          cb?.(entry.isIntersecting);
        }
      },
      { rootMargin: '120px 0px' },
    );
  }
  return sharedCardObserver;
}

function observeSharedCardVisibility(element: Element, callback: VisibilityCallback): () => void {
  const observer = getSharedCardObserver();
  if (!observer) {
    callback(true);
    return () => {};
  }
  observerListeners.set(element, callback);
  observer.observe(element);
  return () => {
    observerListeners.delete(element);
    observer.unobserve(element);
  };
}

export function StyleProductThumb({
  src,
  styleCode,
  eager = false,
  fetchPriority,
  onHoverEnter,
  onHoverMove,
  onHoverLeave,
}: {
  src: string;
  styleCode: string;
  eager?: boolean;
  fetchPriority?: 'high' | 'low' | 'auto';
  onHoverEnter?: (event: ReactMouseEvent<HTMLElement>, src: string, title: string) => void;
  onHoverMove?: (event: ReactMouseEvent<HTMLElement>) => void;
  onHoverLeave?: () => void;
}) {
  const displayStyle = formatDisplayStyleCode(styleCode);
  const hoverHandlers = onHoverEnter
    ? {
        onMouseEnter: (event: ReactMouseEvent<HTMLElement>) =>
          onHoverEnter(event, src, `${displayStyle} 商品图片`),
        onMouseMove: onHoverMove,
        onMouseLeave: onHoverLeave,
      }
    : undefined;
  return src ? (
    <span className="four-country-replenishment-product-image" {...hoverHandlers}>
      <SpuCardImage
        className="four-country-replenishment-product-image-img"
        src={src}
        alt={`${displayStyle} 商品图片`}
        size="thumb"
        eager={eager}
        fetchPriority={fetchPriority}
      />
    </span>
  ) : (
    <span
      className="four-country-replenishment-product-image four-country-replenishment-image-placeholder"
      aria-label="暂无商品图片"
    >
      <Package aria-hidden="true" />
    </span>
  );
}

export function StyleHomeLink({ styleCode }: { styleCode: string }) {
  const skuFocus = useOptionalSkuFocus();
  const displayStyle = formatDisplayStyleCode(styleCode);
  return (
    <Link
      className="four-country-replenishment-home-link fcr-btn-tier4-icon"
      to={`${INVENTORY_ROUTES.operations}?spu=${encodeURIComponent(displayStyle)}`}
      onClick={(event) => {
        if (!skuFocus) return;
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          event.shiftKey
        ) {
          return;
        }
        event.preventDefault();
        skuFocus.openSpuOperations({
          id: `spu-${styleCode}`,
          cells: { appSpu: displayStyle, spuCode: displayStyle },
        });
      }}
      title={`在首页查看 ${displayStyle}`}
      aria-label={`在首页查看款号 ${displayStyle}`}
    >
      <ArrowUpRight aria-hidden="true" />
    </Link>
  );
}

export const StyleSummaryCard = memo(function StyleSummaryCard({
  style,
  snapshot,
  active,
  onOpen,
  onOpenStyle,
  eagerImage = false,
  highPriorityImage = false,
  deferredRender = false,
  onImageHoverEnter,
  onImageHoverMove,
  onImageHoverLeave,
}: {
  style: FourCountryReplenishmentStyleView;
  snapshot: FourCountryReplenishmentSnapshot;
  active: boolean;
  onOpen?: MouseEventHandler<HTMLButtonElement>;
  onOpenStyle?: (styleCode: string, trigger: HTMLButtonElement | null) => void;
  eagerImage?: boolean;
  highPriorityImage?: boolean;
  deferredRender?: boolean;
  onImageHoverEnter?: (event: ReactMouseEvent<HTMLElement>, src: string, title: string) => void;
  onImageHoverMove?: (event: ReactMouseEvent<HTMLElement>) => void;
  onImageHoverLeave?: () => void;
}) {
  const displayStyle = formatDisplayStyleCode(style.styleCode);
  const handleOpen: MouseEventHandler<HTMLButtonElement> = (event) => {
    if (onOpenStyle) {
      onOpenStyle(style.styleCode, event.currentTarget);
      return;
    }
    onOpen?.(event);
  };

  const { baseDate, cutDate } = snapshot;
  const rootRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!active || !rootRef.current) return undefined;
    return observeSharedCardVisibility(rootRef.current, setVisible);
  }, [active]);

  const metrics = style.countries.map((value) => value.metrics);
  const sum = (
    field:
      | 'localStock'
      | 'transitQuantity'
      | 'sales30d'
      | 'allocated'
      | 'lostSales'
      | 'cannotReachCutCount'
      | 'retainedSkuCount',
  ) => metrics.reduce((total, value) => total + value[field], 0);

  const cannotReachCount = sum('cannotReachCutCount');
  const retainedCount = sum('retainedSkuCount');
  const maxStockoutDays = Math.max(0, ...metrics.map((value) => value.maxStockoutDays));
  const lostSales = metrics.reduce((total, value) => total + value.cutLostSales, 0);
  const targetTooLowCount = metrics.reduce((total, value) => total + (value.targetTooLowCount ?? 0), 0);
  const ratioPendingCount = metrics.reduce((total, value) => total + (value.ratioPendingCount ?? 0), 0);
  const hasStockoutNow = metrics.some((value) => value.currentStockoutCount > 0);
  const totalDaily = metrics.reduce((total, value) => total + value.realDaily, 0);

  return (
    <div
      ref={rootRef}
      className="four-country-replenishment-card-cell"
      data-deferred-render={deferredRender ? 'true' : undefined}
    >
      <OperationalPanel className="four-country-replenishment-style-card">
        <div className="four-country-replenishment-card-header">
          <StyleProductThumb
            src={style.image}
            styleCode={style.styleCode}
            eager={eagerImage}
            fetchPriority={highPriorityImage ? 'high' : undefined}
            onHoverEnter={onImageHoverEnter}
            onHoverMove={onImageHoverMove}
            onHoverLeave={onImageHoverLeave}
          />
          <div className="four-country-replenishment-card-header-info">
            <div className="four-country-replenishment-card-header-title-row">
              <button
                type="button"
                className="four-country-replenishment-style-title"
                onClick={handleOpen}
                aria-label={`查看款号 ${displayStyle} 四国详情`}
              >
                <strong>{displayStyle}</strong>
              </button>
              <button
                type="button"
                className="four-country-replenishment-expand-btn fcr-btn-tier4"
                onClick={handleOpen}
                title={`展开款号 ${displayStyle} 四国详情`}
                aria-label={`展开款号 ${displayStyle} 四国详情`}
              >
                展开
              </button>
              <StyleHomeLink styleCode={style.styleCode} />
            </div>
            {/* 风险徽标独立成行：不参与标题行换行竞争，左对齐并预留固定槽位，保证同排卡片头部等高 */}
            <div className="fcr-card-header-badges">
              {targetTooLowCount > 0 && (
                <HudStatusBadge variant="below" status="目标过低" title="存在目标过低回落计划轨的SKU" />
              )}
              {ratioPendingCount > 0 && (
                <HudStatusBadge variant="warning" status="比例待确认" title="缺少确认颜色比例，按在售色动销占比兜底测算" />
              )}
              {hasStockoutNow && <HudStatusBadge variant="alarm" status="有尺码已缺货" />}
            </div>
            <small>
              {style.category || '未分类'} ·{' '}
              {style.countries.reduce((total, value) => total + value.rows.length, 0)} SKU · 分到生产{' '}
              {formatBoardNumber(sum('allocated'), 1)}
            </small>
          </div>
        </div>

        <button
          type="button"
          className="four-country-replenishment-card-open"
          onClick={handleOpen}
          aria-label={`展开款号 ${displayStyle} 四国库存`}
        >
          <div className="four-country-replenishment-card-countries">
            {style.countries.map((value) => {
              const metric = value.metrics;
              const chart =
                active && visible
                  ? selectFourCountryReplenishmentChartData(
                      snapshot,
                      value.rows,
                      value.country,
                      value.projection,
                    )
                  : undefined;
              const eliminatedColors = value.colors.filter(
                (color) => color.metrics.skuCount > 0 && color.metrics.retainedSkuCount === 0,
              );
              const tierDisplay = metric.tiers.join('/');
              return (
                <div
                  className="four-country-replenishment-card-country"
                  data-has-eliminated-colors={eliminatedColors.length > 0}
                  key={value.country}
                >
                  <span>{COUNTRY_SHORT_NAME[value.country] ?? decisionCountryByCode(value.country).name}</span>
                  <span className="fcr-card-tier-slot">
                    <PositionBadge tier={tierDisplay} mini title={`定位：${tierDisplay}`} />
                  </span>
                  {eliminatedColors.length > 0 && (
                    <span
                      className="four-country-replenishment-eliminated-colors"
                      title={`${decisionCountryByCode(value.country).name}：淘汰色 ${eliminatedColors
                        .map((color) => color.color)
                        .join('、')}；按当前筛选范围统计`}
                    >
                      {`${eliminatedColors.length}/${value.colors.length} 色淘汰`}
                    </span>
                  )}
                  <InventoryBandStrip bands={chart?.bands ?? []} baseDate={baseDate} compact />
                  <small>
                    {metric.retainedSkuCount === 0
                      ? '不参与测算'
                      : isFourCountryReplenishmentActionJudgmentPaused(value.rows, value.country)
                        ? '特殊情况 · 暂停动作'
                        : metric.realDaily <= 0
                          ? '无销量不可判'
                          : metric.cannotReachCutCount > 0
                            ? `${snapshot.judgmentDates ? '到仓日前断货' : `撑不到 ${cutDate.slice(5)}`} · ${metric.cannotReachCutCount} 码`
                            : snapshot.judgmentDates
                              ? '能卖过到仓日'
                              : `能卖过 ${cutDate.slice(5)}`}
                  </small>
                </div>
              );
            })}
          </div>

          <div className="four-country-replenishment-card-foot">
            <div className="four-country-replenishment-card-foot-item">
              <span>本地</span> <b>{formatBoardNumber(sum('localStock'), 1)}</b>
            </div>
            <div className="four-country-replenishment-card-foot-item">
              <span>在途</span> <b>{formatBoardNumber(sum('transitQuantity'), 1)}</b>
            </div>
            <div className="four-country-replenishment-card-foot-item is-right">
              <span title="基准真实日均 × 30 天">月销</span>{' '}
              <b>{formatBoardNumber(calculateFourCountryReplenishmentMonthlySales(totalDaily), 1)}</b>
            </div>
            <div
              className={`four-country-replenishment-card-foot-item ${
                cannotReachCount > 0 ? 'is-danger' : ''
              }`}
            >
              <span>{snapshot.judgmentDates ? '到仓日前断货' : `撑不到 ${cutDate.slice(5)}`}</span>{' '}
              <b>
                {cannotReachCount}/{retainedCount} 码
              </b>
            </div>
            <div className="four-country-replenishment-card-foot-item">
              <span>最多缺</span> <b>{maxStockoutDays} 天</b>
            </div>
            <div className="four-country-replenishment-card-foot-item is-right">
              <span>缺货丢单</span> <b>{formatBoardNumber(lostSales, 1)}</b>
            </div>
          </div>
        </button>
      </OperationalPanel>
    </div>
  );
});

export interface StyleCardGridProps {
  styles: readonly FourCountryReplenishmentStyleView[];
  totalCount: number;
  visibleCount: number;
  snapshot: FourCountryReplenishmentSnapshot;
  active: boolean;
  firstFoldDeferThreshold?: number;
  batchSize?: number;
  sentinelRef: RefObject<HTMLDivElement | null>;
  onOpenStyle: (styleCode: string, trigger: HTMLButtonElement | null) => void;
  onLoadMore: () => void;
  onLoadAll: () => void;
}

export function StyleCardGrid({
  styles,
  totalCount,
  visibleCount,
  snapshot,
  active,
  firstFoldDeferThreshold = 8,
  batchSize = 48,
  sentinelRef,
  onOpenStyle,
  onLoadMore,
  onLoadAll,
}: StyleCardGridProps) {
  const { hoveredImage, handleImageMouseEnter, handleImageMouseMove, handleImageMouseLeave } =
    useImageHoverPreview();

  useEffect(() => {
    if (active) return;
    handleImageMouseLeave();
  }, [active, handleImageMouseLeave]);

  return (
    <>
      <div className="four-country-replenishment-card-grid">
        {styles.map((style, index) => (
          <StyleSummaryCard
            key={style.styleCode}
            style={style}
            snapshot={snapshot}
            active={active}
            eagerImage={index < 2}
            highPriorityImage={index < 2}
            deferredRender={index >= firstFoldDeferThreshold}
            onOpenStyle={onOpenStyle}
            onImageHoverEnter={handleImageMouseEnter}
            onImageHoverMove={handleImageMouseMove}
            onImageHoverLeave={handleImageMouseLeave}
          />
        ))}
      </div>
      <ImageHoverPreviewCard image={active ? hoveredImage : undefined} />

      {visibleCount < totalCount && (
        <div ref={sentinelRef} className="four-country-replenishment-load-more">
          <span>
            已渲染 {styles.length} / {totalCount} 款
          </span>
          <Button
            type="button"
            variant="outline"
            className="fcr-btn-tier2"
            onClick={onLoadMore}
          >
            继续加载更多（剩余 {Math.min(batchSize, totalCount - visibleCount)} / {totalCount - visibleCount} 款）
          </Button>
          <Button type="button" variant="ghost" className="fcr-btn-tier2" onClick={onLoadAll}>
            展开全部
          </Button>
        </div>
      )}
    </>
  );
}
