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
import { num, type Item } from '../types';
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

export function formatRankingsSizeLabel(size: string): string {
  const trimmed = String(size || '').trim();
  if (!trimmed) return '';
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
  const normalizedSize = formatRankingsSizeLabel(entry.size);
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
      ? `建议 +${num(riskEntry.order)}`
      : undefined
    : tiedEntry
      ? `¥${num(Math.round(tiedEntry.tiedValue))}`
      : undefined;

  const customActions: MaintenanceContextMenuAction[] = [
    {
      key: 'open-detail',
      label: '查看全链决策详情',
      desc: '打开右侧决策抽屉查看跨国对比、在途与公式推演',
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
        ? `取消仅看此款 (${entry.spuCode})`
        : `筛选同款 (${entry.spuCode})`,
      desc: isFilteringSameSpu
        ? '清空款号搜索词，恢复查看全部款式'
        : '在当前排行中仅查看该款号下全部颜色尺码',
      icon: isFilteringSameSpu ? RotateCcw : Search,
      iconColor: 'text-indigo-500',
      onSelect: () =>
        isFilteringSameSpu
          ? handlers.onClearSearch()
          : handlers.onFilterBySpu(entry.spuCode),
    });
  }

  if (hasLeafCategory) {
    customActions.push({
      key: 'toggle-filter-category',
      label: isFilteringSameCategory
        ? `取消品类筛选 (${entry.leafCategory})`
        : `仅看品类 (${entry.leafCategory})`,
      desc: isFilteringSameCategory
        ? '恢复查看全部品类'
        : `仅筛选「${entry.leafCategory}」品类 SKU 进行横向对比`,
      icon: isFilteringSameCategory ? RotateCcw : Tag,
      iconColor: 'text-emerald-500',
      onSelect: () =>
        isFilteringSameCategory
          ? handlers.onClearCategories()
          : handlers.onFilterByCategory(entry.leafCategory),
    });
  }

  if (hasValidPosition) {
    customActions.push({
      key: 'toggle-filter-position',
      label: isFilteringSamePosition
        ? `取消定位筛选 (${positionTier})`
        : `仅看 ${positionTier} 定位`,
      desc: isFilteringSamePosition
        ? '恢复查看全部定位'
        : `仅筛选「${positionTier}」定位 SKU`,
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
      label: '预览商品大图',
      icon: Eye,
      iconColor: 'text-blue-500',
      onSelect: () => openImagePreview(entry.imageUrl, previewTitle || entry.skuCode || entry.spuCode),
    });
  }

  if (riskEntry && riskEntry.order > 0) {
    customActions.push({
      key: 'goto-replenishment-workflow',
      label: '前往补货下单流程',
      desc: '进入补货下单工作流核对并确认本轮下单计划',
      badge: `+${num(riskEntry.order)}`,
      icon: ClipboardCheck,
      iconColor: 'text-primary',
      onSelect: () => handlers.onNavigateWorkflow(),
    });
  }

  const variantLabel = [entry.color || '默认色', normalizedSize]
    .filter(Boolean)
    .join('·');
  const extraCopyItems: MaintenanceContextMenuCopyItem[] = [];
  if (riskEntry) {
    const riskSummary = [
      entry.skuCode || entry.spuCode,
      variantLabel,
      `可用 ${num(riskEntry.available)}`,
      `30d销 ${num(riskEntry.sales30d)}`,
      `建议下单 ${num(riskEntry.order)}`,
      riskEntry.stockoutDate ? `首断 ${riskEntry.stockoutDate}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    extraCopyItems.push({
      key: 'copy-risk-summary',
      label: '复制补单预警摘要',
      value: riskSummary,
    });
  } else if (tiedEntry) {
    const tiedSummary = [
      entry.skuCode || entry.spuCode,
      variantLabel,
      `存货 ${num(tiedEntry.available)}`,
      `30d销 ${num(tiedEntry.sales)}`,
      `积压资金 ¥${num(Math.round(tiedEntry.tiedValue))}`,
    ]
      .filter(Boolean)
      .join(' | ');
    extraCopyItems.push({
      key: 'copy-tied-summary',
      label: '复制滞销积压摘要',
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
