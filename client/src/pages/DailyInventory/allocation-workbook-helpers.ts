import type { DecisionCountryName } from '@shared/daily-inventory-v2';
import { tStatic, tdStatic, type AppLocale } from '@/i18n';
import {
  POSITION_TIERS,
  type ColorStatus,
  type PositionTier,
} from './style-position-service';
import {
  parseColorRatioInput,
  parseRatioClipboard,
  resolveColorRatioCellInitialText,
} from './allocation-maintenance';
import { workbookClipboardRows } from './workbook-clipboard';

export const EDITABLE_POSITION_TIERS: readonly PositionTier[] = POSITION_TIERS.filter(
  (t) => t !== '未找到',
);

export function getPositionTierDesc(tier: PositionTier, locale?: AppLocale): string {
  switch (tier) {
    case 'T0':
      return tStatic('月销百万级核心爆款，保不断货，安全库存建议45–60天', 'Top-tier hero style; prevent stockouts, 45-60d safety stock recommended.', locale);
    case 'T1':
      return tStatic('业绩关键款与潜力增长款，安全库存建议30–45天', 'Key revenue & growth style; 30-45d safety stock recommended.', locale);
    case 'T2':
      return tStatic('腰部日常平销款，只需日常关注，安全库存15–30天', 'Core steady style; routine monitoring, 15-30d safety stock.', locale);
    case '新品':
      return tStatic('14天观察、28天确认测款期，跑通后升级T1/T0', '14d watch / 28d confirm test window; promote to T1/T0 once proven.', locale);
    case '礼品':
      return tStatic('赠品配件独立维持安全库存 (保持不低于500~800份)', 'Gift/accessory maintains independent safety stock (>=500-800 pcs).', locale);
    case '淘汰':
      return tStatic('低动销/清仓款，不可继续发货，强制触发返单清零并在配比中置0', 'Low-velocity/clearance style; stop shipping and force reorder & ratio to 0.', locale);
    case '未找到':
    default:
      return tStatic('该站点暂未配置款式定位 (可直接在右侧下拉选择并保存)', 'No style tier set for this site (select from menu to save).', locale);
  }
}

export function getColorStatusDesc(status: ColorStatus, locale?: AppLocale): string {
  switch (status) {
    case '保留':
      return tStatic('保留参与返单补货与配平', 'Retain for replenishment & balancing', locale);
    case '淘汰':
      return tStatic('淘汰清仓，返单建议强制清0', 'Obsolete clearance; force reorder qty to 0', locale);
    case '无':
    default:
      return tStatic('该站点未引入此颜色或SKU', 'Color/SKU not introduced on this site', locale);
  }
}

export function resolveColorStatusBadgeStyle(status?: string | null): {
  label: string;
  toneClass: string;
  normalized: ColorStatus;
} {
  const trimmed = String(status || '').trim();
  if (trimmed === '淘汰') {
    return { label: tdStatic('淘汰'), toneClass: 'aw-status-elim', normalized: '淘汰' };
  }
  if (trimmed === '保留') {
    return { label: tdStatic('保留'), toneClass: 'aw-status-keep', normalized: '保留' };
  }
  if (trimmed === '无') {
    return { label: tdStatic('无'), toneClass: 'aw-status-none', normalized: '无' };
  }
  return {
    label: trimmed && trimmed !== '-' && trimmed !== '未标注' && trimmed !== '未找到' ? tdStatic(trimmed) : '-',
    toneClass: 'aw-status-none',
    normalized: '无',
  };
}

export function resolveBaseColorStatusFromSkus(
  savedStatus: string | undefined,
  skus: ReadonlyArray<{ skuPosition?: string | null; productPosition?: string | null }>,
): string {
  if (savedStatus) return savedStatus;
  const fromSkuPos = skus.find(
    (s) => s.skuPosition && s.skuPosition !== '-' && s.skuPosition !== '未标注',
  )?.skuPosition;
  if (fromSkuPos) return fromSkuPos;
  const fromProductPos = skus.find(
    (s) =>
      s.productPosition &&
      s.productPosition !== '-' &&
      s.productPosition !== '未标注' &&
      !['T0', 'T1', 'T2', '新品', '礼品'].includes(s.productPosition),
  )?.productPosition;
  if (fromProductPos) return fromProductPos;
  return skus[0]?.productPosition || skus[0]?.skuPosition || '-';
}

export interface AllocationPasteTarget {
  spu: string;
  color: string;
  country: DecisionCountryName;
  editable: boolean;
  rowOffset?: number;
  colOffset?: number;
}

export interface PlannedAllocationPasteItem {
  spu: string;
  color: string;
  country: DecisionCountryName;
  ratio: number;
}

export function formatAllocationRatioDisplay(
  ratio: number,
  isUnconfirmed: boolean,
  hasDraft: boolean,
  readOnly: boolean,
): string {
  if (isUnconfirmed && !hasDraft) {
    return readOnly ? '-' : tStatic('未确认', 'Unconfirmed');
  }
  return `${(ratio * 100).toFixed(2)}%`;
}

export function formatAllocationRatioEditValue(
  ratio: number,
  isUnconfirmed: boolean,
  hasDraft: boolean,
): string {
  return resolveColorRatioCellInitialText(ratio, isUnconfirmed, hasDraft);
}

export function formatCompactRefDev(
  ratio30d: number,
  hasRef30d: boolean,
  div30d: number,
): { refText: string; devText: string } {
  if (!hasRef30d) {
    return { refText: '-', devText: '-' };
  }
  const refText = `${(ratio30d * 100).toFixed(1)}%`;
  const devPct = div30d * 100;
  const devText = `${devPct > 0 ? '+' : ''}${devPct.toFixed(1)}pp`;
  return { refText, devText };
}

function parseRatioMatrix(clipboardText: string, sourceColumns?: string): (number | null)[][] {
  if (sourceColumns) {
    return workbookClipboardRows(clipboardText).map((row) => {
      if (row.length !== sourceColumns.length) {
        throw new Error(tStatic('剪贴板列信息无效，请重新复制选区', 'Invalid clipboard column layout. Please copy the selection again.'));
      }
      return row.map((cell, index) => {
        if (sourceColumns[index] !== '1' || !cell.trim()) return null;
        const ratio = parseColorRatioInput(cell);
        if (ratio === null) throw new Error(tStatic('比例必须在 0% 到 100% 之间', 'Ratios must be between 0% and 100%'));
        return ratio;
      });
    });
  }
  const trimmed = clipboardText.trim();
  if (!trimmed) {
    throw new Error(tStatic('剪贴板没有比例数据', 'Clipboard contains no ratio data'));
  }
  const lines = clipboardText.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length > 1 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  if (!lines.some((line) => line.includes('\t'))) {
    const singleCol = parseRatioClipboard(trimmed);
    return singleCol.map((ratio) => [ratio]);
  }
  return lines.map((line) =>
    line.split('\t').map((cell) => {
      const parsed = parseColorRatioInput(cell);
      if (parsed === null) {
        throw new Error(tStatic('请复制纯比例数值（0% - 100%），不要包含表头或非数字列', 'Copy numeric ratio values (0% - 100%) only, without headers or non-numeric columns'));
      }
      return parsed;
    }),
  );
}

export function planAllocationGridPaste(
  clipboardText: string,
  targets: ReadonlyArray<AllocationPasteTarget>,
  sourceColumns?: string,
): PlannedAllocationPasteItem[] {
  const matrix = parseRatioMatrix(clipboardText, sourceColumns);
  const srcRows = matrix.length;
  const srcCols = Math.max(1, ...matrix.map((row) => row.length));
  const planned: PlannedAllocationPasteItem[] = [];

  if (srcRows === 1 && srcCols === 1) {
    const ratio = matrix[0][0];
    if (ratio === null) return [];
    targets.forEach((target) => {
      if (!target.editable) return;
      planned.push({
        spu: target.spu,
        color: target.color,
        country: target.country,
        ratio,
      });
    });
    if (planned.length === 0) {
      throw new Error(tStatic('目标选区不包含可编辑的颜色比例单元格', 'Target selection contains no editable color ratio cells'));
    }
    return planned;
  }

  const hasGridCoords = targets.every(
    (target) => typeof target.rowOffset === 'number' && typeof target.colOffset === 'number',
  );

  if (hasGridCoords) {
    targets.forEach((target) => {
      if (!target.editable) return;
      const rOff = target.rowOffset!;
      const cOff = target.colOffset!;
      if (srcRows > 1 && rOff >= srcRows) return;
      if (srcCols > 1 && cOff >= srcCols) return;
      const rowValues = matrix[srcRows === 1 ? 0 : rOff];
      const ratio = rowValues?.[srcCols === 1 ? 0 : cOff];
      if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return;
      planned.push({
        spu: target.spu,
        color: target.color,
        country: target.country,
        ratio,
      });
    });
  } else {
    const flatValues = matrix.flat();
    const maxLen = Math.min(flatValues.length, targets.length);
    for (let index = 0; index < maxLen; index++) {
      const target = targets[index];
      const ratio = flatValues[index];
      if (!target.editable || ratio === null) continue;
      planned.push({
        spu: target.spu,
        color: target.color,
        country: target.country,
        ratio,
      });
    }
  }

  if (planned.length === 0) {
    throw new Error(tStatic('目标选区不包含可编辑的颜色比例单元格', 'Target selection contains no editable color ratio cells'));
  }
  return planned;
}
