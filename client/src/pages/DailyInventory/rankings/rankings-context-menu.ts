import {
  ClipboardCheck,
  Eye,
  Layers,
  PanelRightOpen,
  RotateCcw,
  Search,
  Tag,
} from 'lucide-react';
import { normalizeProductPositionTier } from '@shared/daily-inventory-v2';
import type {
  MaintenanceContextMenuAction,
  MaintenanceContextMenuCopyItem,
  MaintenanceContextMenuTarget,
} from '@/components/business-ui/MaintenanceContextMenu';
import { getActiveLocale, nfStatic, tdStatic, tfStatic, tStatic } from '@/i18n';
import type { Item } from '../types';
import type {
  RankingsRiskEntry,
  RankingsRowContextMenuPayload,
  RankingsTiedEntry,
} from './RankingsVirtualTable';

export interface RankingsContextMenuFilters {
  keyword: string;
  batchTokensCount: number;
  selectedCategories: readonly string[];
  selectedPositions: readonly string[];
}

export interface RankingsContextMenuHandlers {
  onOpenDetail: (row: Item) => void;
  onFilterBySpu: (spu: string) => void;
  onClearSearch: () => void;
  onFilterByCategory: (category: string) => void;
  onClearCategories: () => void;
  onFilterByPosition: (position: string) => void;
  onClearPositions: () => void;
  onNavigateWorkflow: () => void;
}

function isRiskEntry(
  entry: RankingsRiskEntry | RankingsTiedEntry,
  mode: RankingsRowContextMenuPayload['mode'],
): entry is RankingsRiskEntry {
  return mode === 'risk';
}

export function formatRankingsSizeLabel(size: string, locale = getActiveLocale()): string {
  const trimmed = String(size || '').trim();
  if (!trimmed) return '';
  if (locale === 'en') {
    if (trimmed === '均码') return 'One Size';
    if (trimmed.endsWith('码') || /^\d/.test(trimmed)) {
      return `Size ${trimmed.replace(/码$/, '')}`;
    }
    return tdStatic(trimmed);
  }
  return `${trimmed.replace(/码$/, '')}码`;
}

/**
 * 为排行页表格行构造统一的右键菜单 / 更多操作菜单目标
 */
export function buildRankingsContextMenuTarget(
  payload: RankingsRowContextMenuPayload,
  filters: RankingsContextMenuFilters,
  handlers: RankingsContextMenuHandlers,
): MaintenanceContextMenuTarget {
  const { entry, mode, x, y, previewTitle, openImagePreview } = payload;
  const locale = getActiveLocale();
  const normalizedSize = formatRankingsSizeLabel(entry.size, locale);
  const spuUpper = entry.spuCode.trim().toUpperCase();
  const isFilteringSameSpu =
    Boolean(spuUpper) &&
    filters.batchTokensCount === 0 &&
    filters.keyword.trim().toUpperCase() === spuUpper;

  const hasLeafCategory =
    Boolean(entry.leafCategory) && entry.leafCategory !== '未分类';
  const isFilteringSameCategory =
    hasLeafCategory &&
    filters.selectedCategories.length === 1 &&
    filters.selectedCategories[0] === entry.leafCategory;

  const positionTier =
    entry.position && entry.position !== '-'
      ? normalizeProductPositionTier(entry.position)
      : '';
  const hasValidPosition = Boolean(positionTier && positionTier !== '未找到');
  const isFilteringSamePosition =
    hasValidPosition &&
    filters.selectedPositions.length === 1 &&
    filters.selectedPositions[0] === positionTier;

  const riskEntry = isRiskEntry(entry, mode) ? entry : null;
  const tiedEntry = !isRiskEntry(entry, mode) ? entry : null;

  const detailBadge = riskEntry
    ? riskEntry.order > 0
      ? tfStatic('建议 +{qty}', 'Order +{qty}', { qty: nfStatic(riskEntry.order) })
      : undefined
    : tiedEntry
      ? `¥${nfStatic(Math.round(tiedEntry.tiedValue))}`
      : undefined;

  const customActions: MaintenanceContextMenuAction[] = [
    {
      key: 'open-detail',
      label: tStatic('查看全链决策详情', 'View Full-Chain Decision'),
      desc: tStatic(
        '打开右侧决策抽屉查看跨国对比、在途与公式推演',
        'Open side drawer for cross-site comparison, in-transit & formulas',
      ),
      badge: detailBadge,
      icon: PanelRightOpen,
      iconColor: 'text-primary',
      onSelect: () => handlers.onOpenDetail(entry.row),
    },
  ];

  if (entry.spuCode) {
    customActions.push({
      key: 'toggle-filter-spu',
      label: isFilteringSameSpu
        ? tfStatic('取消仅看此款 ({spu})', 'Clear Style Filter ({spu})', { spu: entry.spuCode })
        : tfStatic('筛选同款 ({spu})', 'Filter Style ({spu})', { spu: entry.spuCode }),
      desc: isFilteringSameSpu
        ? tStatic('清空款号搜索词，恢复查看全部款式', 'Clear style keyword to view all styles')
        : tStatic('在当前排行中仅查看该款号下全部颜色尺码', 'Show only colors & sizes of this style'),
      icon: isFilteringSameSpu ? RotateCcw : Search,
      iconColor: 'text-indigo-500',
      onSelect: () =>
        isFilteringSameSpu
          ? handlers.onClearSearch()
          : handlers.onFilterBySpu(entry.spuCode),
    });
  }

  if (hasLeafCategory) {
    const displayCategory = tdStatic(entry.leafCategory);
    customActions.push({
      key: 'toggle-filter-category',
      label: isFilteringSameCategory
        ? tfStatic('取消品类筛选 ({cat})', 'Clear Category Filter ({cat})', { cat: displayCategory })
        : tfStatic('仅看品类 ({cat})', 'Filter Category ({cat})', { cat: displayCategory }),
      desc: isFilteringSameCategory
        ? tStatic('恢复查看全部品类', 'Restore all categories')
        : tfStatic('仅筛选「{cat}」品类 SKU 进行横向对比', 'Compare only SKUs in "{cat}" category', {
            cat: displayCategory,
          }),
      icon: isFilteringSameCategory ? RotateCcw : Tag,
      iconColor: 'text-emerald-500',
      onSelect: () =>
        isFilteringSameCategory
          ? handlers.onClearCategories()
          : handlers.onFilterByCategory(entry.leafCategory),
    });
  }

  if (hasValidPosition) {
    const displayTier = tdStatic(positionTier);
    customActions.push({
      key: 'toggle-filter-position',
      label: isFilteringSamePosition
        ? tfStatic('取消定位筛选 ({tier})', 'Clear Tier Filter ({tier})', { tier: displayTier })
        : tfStatic('仅看 {tier} 定位', 'Filter {tier} Tier', { tier: displayTier }),
      desc: isFilteringSamePosition
        ? tStatic('恢复查看全部定位', 'Restore all positioning tiers')
        : tfStatic('仅筛选「{tier}」定位 SKU', 'Filter only "{tier}" tier SKUs', { tier: displayTier }),
      icon: isFilteringSamePosition ? RotateCcw : Layers,
      iconColor: 'text-amber-500',
      onSelect: () =>
        isFilteringSamePosition
          ? handlers.onClearPositions()
          : handlers.onFilterByPosition(positionTier),
    });
  }

  if (entry.imageUrl) {
    customActions.push({
      key: 'preview-image',
      label: tStatic('预览商品大图', 'Preview Product Image'),
      icon: Eye,
      iconColor: 'text-blue-500',
      onSelect: () => openImagePreview(entry.imageUrl, previewTitle || entry.skuCode || entry.spuCode),
    });
  }

  if (riskEntry && riskEntry.order > 0) {
    customActions.push({
      key: 'goto-replenishment-workflow',
      label: tStatic('前往补货下单流程', 'Go to Replenishment Workflow'),
      desc: tStatic('进入补货下单工作流核对并确认本轮下单计划', 'Review & confirm this order plan in workflow'),
      badge: `+${nfStatic(riskEntry.order)}`,
      icon: ClipboardCheck,
      iconColor: 'text-primary',
      onSelect: () => handlers.onNavigateWorkflow(),
    });
  }

  const colorLabel = entry.color ? tdStatic(entry.color) : tStatic('默认色', 'Default Color');
  const variantLabel = [colorLabel, normalizedSize]
    .filter(Boolean)
    .join('·');
  const extraCopyItems: MaintenanceContextMenuCopyItem[] = [];
  if (riskEntry) {
    const riskSummary = [
      entry.skuCode || entry.spuCode,
      variantLabel,
      tfStatic('可用 {qty}', 'Avail {qty}', { qty: nfStatic(riskEntry.available) }),
      tfStatic('30d销 {qty}', '30D {qty}', { qty: nfStatic(riskEntry.sales30d) }),
      tfStatic('建议下单 {qty}', 'Order {qty}', { qty: nfStatic(riskEntry.order) }),
      riskEntry.stockoutDate
        ? tfStatic('首断 {date}', '1st Out {date}', { date: riskEntry.stockoutDate })
        : '',
    ]
      .filter(Boolean)
      .join(' | ');
    extraCopyItems.push({
      key: 'copy-risk-summary',
      label: tStatic('复制补单预警摘要', 'Copy Reorder Risk Summary'),
      value: riskSummary,
    });
  } else if (tiedEntry) {
    const tiedSummary = [
      entry.skuCode || entry.spuCode,
      variantLabel,
      tfStatic('存货 {qty}', 'Stock {qty}', { qty: nfStatic(tiedEntry.available) }),
      tfStatic('30d销 {qty}', '30D {qty}', { qty: nfStatic(tiedEntry.sales) }),
      tfStatic('积压资金 ¥{val}', 'Tied ¥{val}', { val: nfStatic(Math.round(tiedEntry.tiedValue)) }),
    ]
      .filter(Boolean)
      .join(' | ');
    extraCopyItems.push({
      key: 'copy-tied-summary',
      label: tStatic('复制滞销积压摘要', 'Copy Slow-Mover Summary'),
      value: tiedSummary,
    });
  }

  return {
    type: 'sku',
    sku: entry.skuCode || undefined,
    spu: entry.spuCode || undefined,
    color: entry.color || undefined,
    size: normalizedSize || undefined,
    x,
    y,
    customActions,
    extraCopyItems,
  };
}
