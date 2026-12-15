import {
  PRODUCT_STATUSES,
  type ColorPositionRow,
  type ColorStatus,
  type PositionTier,
  type SpuPositionGroup,
} from './style-position-service';

export interface PositionWorkbookRow {
  id: string;
  group: SpuPositionGroup;
  colorRow?: ColorPositionRow;
  firstOfStyle: boolean;
  styleKey: string;
  styleImage: string | null;
}

export function flattenPositionGroupsToRows(
  groups: ReadonlyArray<SpuPositionGroup>,
): PositionWorkbookRow[] {
  const result: PositionWorkbookRow[] = [];
  for (const group of groups) {
    const styleKey = group.spu.toUpperCase();
    if (group.colors.length === 0) {
      result.push({
        id: `spu:${group.spu}`,
        group,
        firstOfStyle: true,
        styleKey,
        styleImage: group.image,
      });
      continue;
    }
    group.colors.forEach((colorRow, index) => {
      result.push({
        id: colorRow.key,
        group,
        colorRow,
        firstOfStyle: index === 0,
        styleKey,
        styleImage: colorRow.colorImage || group.image,
      });
    });
  }
  return result;
}

export function parseColorStatusToken(raw: string): ColorStatus | null {
  const normalized = raw.trim();
  if (!normalized) return null;
  const lower = normalized.toLowerCase();
  if (normalized === '保留' || normalized === '保' || lower === 'retain' || lower === 'keep') return '保留';
  if (normalized === '淘汰' || normalized === '淘' || lower === 'obsolete' || lower === 'obs' || lower === 'obs.') return '淘汰';
  if (normalized === '无' || normalized === '-' || lower === 'none' || lower === 'n/a') return '无';
  return null;
}

export function parsePositionTierToken(raw: string): PositionTier | null {
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();
  if (!upper) return null;
  if (upper === 'T0' || upper === 'T1' || upper === 'T2') return upper;
  if (trimmed === '新品' || upper === 'NEW' || upper === 'NEW ARRIVAL') return '新品';
  if (trimmed === '礼品' || upper === 'GIFT') return '礼品';
  if (trimmed === '淘汰' || upper === 'OBSOLETE' || upper === 'OBS' || upper === 'OBS.') return '淘汰';
  return null;
}

export function parseProductStatusToken(raw: string): string | null | undefined {
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (trimmed === '' || trimmed === '在售' || lower === 'on sale') return trimmed === '' ? null : '在售';
  if (lower === 'discontinued') return '停售';
  if (lower === 'pending launch') return '待上架';
  if (lower === 'clearance') return '清货中';
  if (lower === 'obsolete') return '淘汰';
  if (PRODUCT_STATUSES.includes(trimmed as (typeof PRODUCT_STATUSES)[number])) return trimmed;
  return undefined;
}

export function parseClipboardMatrix(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines.map((line) => line.split('\t'));
}
