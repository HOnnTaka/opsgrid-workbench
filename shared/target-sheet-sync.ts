import type {
  TargetCloudSyncDiffItem,
  TargetMonthlyDto,
  TargetMonthlyUpdateItem,
} from './api.interface';

export const DEFAULT_TARGET_SPREADSHEET_TOKEN = 'demo-target-spreadsheet-token';
export const DEFAULT_TARGET_SHEET_ID = 'demo-sheet-01';
export const MAX_TARGET_SYNC_BATCH_SIZE = 500;

export const TARGET_SHEET_COUNTRY_ALIASES = new Map<string, string>([
  ['泰国', '泰国'],
  ['菲律宾', '菲律宾'],
  ['印尼', '印度尼西亚'],
  ['印度尼西亚', '印度尼西亚'],
  ['马来', '马来西亚'],
  ['马来西亚', '马来西亚'],
  ['越南', '越南'],
]);

export interface TargetSheetRawRow {
  rowNumber: number;
  cells: string[];
}

export interface TargetSheetEntry {
  spu: string;
  country: string;
  month: string;
  targetSales: number;
  customerPrice: number | null;
  remark: string;
}

export interface ParsedTargetSheet {
  months: string[];
  entries: Map<string, TargetSheetEntry>;
  dataRowCount: number;
  skippedRows: number;
}

export interface TargetPullPlan {
  updates: TargetMonthlyUpdateItem[];
  changes: TargetCloudSyncDiffItem[];
  created: number;
  updated: number;
  unchanged: number;
}

export function buildTargetSpreadsheetUrl(
  spreadsheetToken: string = DEFAULT_TARGET_SPREADSHEET_TOKEN,
  sheetId: string = DEFAULT_TARGET_SHEET_ID,
): string {
  const token = encodeURIComponent(spreadsheetToken.trim() || DEFAULT_TARGET_SPREADSHEET_TOKEN);
  const sheet = encodeURIComponent(sheetId.trim() || DEFAULT_TARGET_SHEET_ID);
  return `https://example.invalid/sheets/${token}?sheet=${sheet}`;
}

export function formatSheetCellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    return value.map((item: unknown) => formatSheetCellText(item)).join('');
  }
  if (typeof value === 'object' && 'text' in value) {
    return formatSheetCellText((value as { text?: unknown }).text);
  }
  return String(value);
}

export function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ',' && !quoted) {
      cells.push(field);
      field = '';
    } else {
      field += char;
    }
  }
  cells.push(field);
  return cells;
}

export function parseAnnotatedCsvRows(csv: string): TargetSheetRawRow[] {
  const rows: TargetSheetRawRow[] = [];
  let rowNumber: number | null = null;
  let record = '';
  let quoted = false;
  for (const line of csv.replace(/\r\n/g, '\n').split('\n')) {
    const header = quoted ? null : line.match(/^\[row=(\d+)\] ?(.*)$/);
    if (header) {
      if (rowNumber !== null) rows.push({ rowNumber, cells: parseCsvLine(record) });
      rowNumber = Number(header[1]);
      record = header[2];
    } else if (quoted) {
      record += '\n' + line;
    } else if (line.trim()) {
      throw new Error('云表格返回了无法识别的 CSV 行。');
    }
    if ((line.match(/"/g)?.length ?? 0) % 2) quoted = !quoted;
  }
  if (quoted) throw new Error('云表格 CSV 单元格内容被截断。');
  if (rowNumber !== null) rows.push({ rowNumber, cells: parseCsvLine(record) });
  return rows;
}

export function parseNumericCell(value: unknown): number | null | undefined {
  const text = formatSheetCellText(value).trim();
  if (!text || text === '-' || text === '—') return null;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text)) return undefined;
  const number = Number(text.replace(/,/g, ''));
  return Number.isFinite(number) && number <= Number.MAX_SAFE_INTEGER ? number : undefined;
}

export function parseMonthHeader(value: unknown): string | null {
  const match = formatSheetCellText(value).trim().match(/^(\d{4})[.\-/年](\d{1,2})月?$/);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) return null;
  return `${match[1]}-${match[2].padStart(2, '0')}`;
}

export function colIndexToA1(index: number): string {
  let name = '';
  for (let position = index + 1; position > 0; position = Math.floor((position - 1) / 26)) {
    name = String.fromCharCode(65 + ((position - 1) % 26)) + name;
  }
  return name;
}

export function convertSheetGridToRawRows(
  values: readonly (readonly unknown[])[],
  startRow = 1,
): TargetSheetRawRow[] {
  return values.map((row: readonly unknown[], index: number) => ({
    rowNumber: startRow + index,
    cells: Array.isArray(row) ? row.map((cell: unknown) => formatSheetCellText(cell)) : [],
  }));
}

export function parseAnnotatedCsvSheet({
  annotatedCsv = '',
  rows,
}: {
  annotatedCsv?: string;
  rows?: TargetSheetRawRow[];
}): ParsedTargetSheet {
  const resolvedRows = rows ?? parseAnnotatedCsvRows(annotatedCsv);
  const header = resolvedRows.find((row: TargetSheetRawRow) => row.rowNumber === 2)?.cells ?? [];
  const subHeader = resolvedRows.find((row: TargetSheetRawRow) => row.rowNumber === 3)?.cells ?? [];
  const field = (key: string) => header.findIndex((cell: string) => cell.trim() === key);
  const spuColumn = field('款号');
  const countryColumn = field('站点');
  const priceColumn = field('客价');
  const remarkColumn = field('备注');
  if (spuColumn < 0 || countryColumn < 0) throw new Error('云表格第 2 行须有款号和站点列。');

  const monthColumns = new Map<string, number>();
  for (const [index, cell] of header.entries()) {
    const month = parseMonthHeader(cell);
    if (!month) continue;
    let column = index;
    const label = (subHeader[index] ?? '').trim();
    if (label !== '目标') {
      if (label !== '销量' || header[index + 1]?.trim() || subHeader[index + 1]?.trim() !== '目标') continue;
      column += 1;
    }
    if (monthColumns.has(month)) throw new Error('云表格月份目标列重复。');
    monthColumns.set(month, column);
  }
  if (monthColumns.size === 0) throw new Error('云表格缺少明确标为「目标」的月份目标列。');

  const entries = new Map<string, TargetSheetEntry>();
  const groups = new Set<string>();
  let skippedRows = 0;
  for (const { rowNumber, cells } of resolvedRows) {
    if (rowNumber < 4) continue;
    const first = cells.find((cell: string) => cell.trim())?.trim();
    if (!first) continue;
    const spu = (cells[spuColumn] ?? '').trim();
    const country = TARGET_SHEET_COUNTRY_ALIASES.get((cells[countryColumn] ?? '').trim());
    const summary = /^(?:合计|汇总|总计)/.test(first);
    const repeatedMonthHeader = cells.filter((cell: string) => parseMonthHeader(cell)).length >= 2;
    if (groups.size && repeatedMonthHeader) break;
    if (summary && !country) continue;
    if (!spu || !country) {
      skippedRows += 1;
      continue;
    }
    const group = JSON.stringify([spu.toUpperCase(), country]);
    if (groups.has(group)) throw new Error(`云表格款号和站点重复，请检查第 ${rowNumber} 行。`);
    groups.add(group);
    const customerPrice = priceColumn >= 0 ? (parseNumericCell(cells[priceColumn]) ?? null) : null;
    const remark = remarkColumn >= 0 ? (cells[remarkColumn] ?? '').trim() : '';
    for (const [month, column] of monthColumns) {
      const targetSales = parseNumericCell(cells[column]);
      if (targetSales === undefined) {
        throw new Error(`云表格目标销量无效，请检查 ${colIndexToA1(column)}${rowNumber}。`);
      }
      if (targetSales === null) continue;
      entries.set(JSON.stringify([spu.toUpperCase(), country, month]), {
        spu,
        country,
        month,
        targetSales,
        customerPrice,
        remark,
      });
    }
  }
  if (entries.size === 0) throw new Error('云表格没有有效的月度目标。');
  return {
    months: Array.from(monthColumns.keys()),
    entries,
    dataRowCount: groups.size,
    skippedRows,
  };
}

export function parseTargetSheetGrid(
  values: readonly (readonly unknown[])[],
  startRow = 1,
): ParsedTargetSheet {
  return parseAnnotatedCsvSheet({
    rows: convertSheetGridToRawRows(values, startRow),
  });
}

export function planOneWayPull(
  sheet: ParsedTargetSheet,
  currentTargets: readonly Partial<TargetMonthlyDto>[],
): TargetPullPlan {
  if (!Array.isArray(currentTargets)) throw new Error('看板目标接口返回了意外格式。');
  const existing = new Map<string, Partial<TargetMonthlyDto>>();
  for (const row of currentTargets) {
    const { appStyleNo, country, targetMonthKey } = row;
    if (!appStyleNo || !country || !targetMonthKey) continue;
    const normalizedCountry = TARGET_SHEET_COUNTRY_ALIASES.get(country) ?? country;
    const key = JSON.stringify([appStyleNo.trim().toUpperCase(), normalizedCountry, targetMonthKey]);
    if (!sheet.entries.has(key)) continue;
    if (existing.has(key)) throw new Error('看板中存在重复的款号、站点及目标月份，已停止同步。');
    existing.set(key, row);
  }
  const updates: TargetMonthlyUpdateItem[] = [];
  const changes: TargetCloudSyncDiffItem[] = [];
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  for (const [key, source] of sheet.entries) {
    const { spu, country, month, targetSales, customerPrice, remark } = source;
    const saved = existing.get(key);
    const oldTargetSales = saved?.targetSales ?? null;
    if (
      saved &&
      oldTargetSales === targetSales &&
      (customerPrice === null || saved.customerPrice === customerPrice) &&
      (!remark || saved.remark === remark)
    ) {
      unchanged += 1;
      continue;
    }
    const resolvedSpu = saved?.appStyleNo ?? spu;
    const resolvedCountry = saved?.country ?? country;
    const update: TargetMonthlyUpdateItem = {
      spu: resolvedSpu,
      country: resolvedCountry,
      month,
      targetSales,
      oldTargetSales,
    };
    if (saved?.id) update.id = saved.id;
    if (customerPrice !== null) update.customerPrice = customerPrice;
    if (remark) update.remark = remark;
    updates.push(update);
    changes.push({
      key: `${resolvedSpu}|${resolvedCountry}|${month}`,
      spu: resolvedSpu,
      country: resolvedCountry,
      month,
      action: saved ? 'update' : 'create',
      oldTargetSales,
      newTargetSales: targetSales,
      diffSales: targetSales - (oldTargetSales ?? 0),
      customerPrice: customerPrice ?? saved?.customerPrice ?? null,
      oldCustomerPrice: saved?.customerPrice ?? null,
      remark: remark || saved?.remark || null,
    });
    if (saved) updated += 1;
    else created += 1;
  }
  return { updates, changes, created, updated, unchanged };
}
