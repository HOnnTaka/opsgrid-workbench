import type { DecisionCountryName } from '@shared/daily-inventory-v2';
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

export function resolveColorStatusBadgeStyle(status?: string | null): {
  label: string;
  toneClass: string;
  normalized: ColorStatus;
} {
  const trimmed = String(status || '').trim();
  if (trimmed === '淘汰') {
    return { label: '淘汰', toneClass: 'aw-status-elim', normalized: '淘汰' };
  }
  if (trimmed === '保留') {
    return { label: '保留', toneClass: 'aw-status-keep', normalized: '保留' };
  }
  if (trimmed === '无') {
    return { label: '无', toneClass: 'aw-status-none', normalized: '无' };
  }
  return {
    label: trimmed && trimmed !== '-' && trimmed !== '未标注' && trimmed !== '未找到' ? trimmed : '-',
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
    return readOnly ? '-' : '未确认';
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
      if (row.length !== sourceColumns.length) throw new Error('剪贴板列信息无效，请重新复制选区');
      return row.map((cell, index) => {
        if (sourceColumns[index] !== '1' || !cell.trim()) return null;
        const ratio = parseColorRatioInput(cell);
        if (ratio === null) throw new Error('比例必须在 0% 到 100% 之间');
        return ratio;
      });
    });
  }
  const trimmed = clipboardText.trim();
  if (!trimmed) {
    throw new Error('剪贴板没有比例数据');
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
        throw new Error('请复制纯比例数值（0% - 100%），不要包含表头或非数字列');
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
      throw new Error('目标选区不包含可编辑的颜色比例单元格');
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
    throw new Error('目标选区不包含可编辑的颜色比例单元格');
  }
  return planned;
}
