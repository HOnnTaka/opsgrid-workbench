import { isLegacyHiddenInventoryField } from '@shared/daily-inventory-fields';
import { getActiveLocale, tStatic, type AppLocale } from '@/i18n';
import type { Column, Item } from '../types';
import {
  classifyRawColumn,
  formatRawCellValue,
  getRawColumnStandaloneLabel,
  isEmptyCellValue,
  isNumericColumnKind,
  parseFiniteNumber,
  type FieldScope,
} from './raw-data-schema';

let cachedExcelJs: typeof import('exceljs') | null = null;
async function getExcelJs() {
  if (!cachedExcelJs) {
    const mod = await import('exceljs');
    cachedExcelJs =
      ((mod as unknown as { default?: typeof import('exceljs') }).default ??
        mod) as typeof import('exceljs');
  }
  return cachedExcelJs;
}

function triggerBrowserDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function excelNumFmtForColumn(column: Column): string | undefined {
  const kind = classifyRawColumn(column);
  switch (kind) {
    case 'trend':
      return '+0.0%;-0.0%;0.0%';
    case 'share':
      return '0.00%';
    case 'ratio':
    case 'daily':
    case 'currency':
      return '#,##0.00';
    case 'coverage':
      return '#,##0.0';
    case 'order':
    case 'quantity':
      return '#,##0';
    default:
      return undefined;
  }
}

export interface ExportRawExcelOptions {
  rows: readonly Item[];
  columns: readonly Column[];
  columnWidths: Readonly<Record<string, number>>;
  pinnedLeftKeys: readonly string[];
  scope: FieldScope;
  scopeLabel: string;
  fileName: string;
  locale?: AppLocale;
}

export async function exportRawViewToExcel({
  rows,
  columns,
  columnWidths,
  pinnedLeftKeys,
  scope,
  scopeLabel,
  fileName,
  locale = getActiveLocale(),
}: ExportRawExcelOptions): Promise<void> {
  const exportColumns = columns.filter(
    (col) => !isLegacyHiddenInventoryField(col.key) && col.key !== 'image',
  );
  if (exportColumns.length === 0) return;

  const ExcelJS = await getExcelJs();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = tStatic('每日库销看板', 'OpsGrid Daily Inventory', locale);
  workbook.created = new Date();

  const sheetName = `${scopeLabel}`.slice(0, 31) || tStatic('原始数据', 'Raw Data', locale);
  const worksheet = workbook.addWorksheet(sheetName, {
    views: [
      {
        state: 'frozen',
        ySplit: 1,
        xSplit: Math.min(
          exportColumns.length,
          exportColumns.filter((col) => pinnedLeftKeys.includes(col.key)).length,
        ),
      },
    ],
  });

  worksheet.columns = exportColumns.map((col) => {
    const px = columnWidths[col.key] ?? 108;
    const widthChars = Math.max(9, Math.min(46, Math.round(px / 7.2)));
    return {
      header: getRawColumnStandaloneLabel(col, scope, locale),
      key: col.key,
      width: widthChars,
    };
  });

  const headerRow = worksheet.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: 'FF1E293B' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF1F5F9' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FF94A3B8' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };
  });

  for (const item of rows) {
    const rowValues: Record<string, string | number | null> = {};
    for (const col of exportColumns) {
      const raw = item.cells?.[col.key];
      if (isEmptyCellValue(raw)) {
        rowValues[col.key] = null;
        continue;
      }
      const kind = classifyRawColumn(col);
      if (isNumericColumnKind(kind)) {
        const numeric = parseFiniteNumber(raw);
        rowValues[col.key] = numeric !== null ? numeric : String(raw);
      } else {
        rowValues[col.key] = formatRawCellValue(col, raw, locale);
      }
    }

    const addedRow = worksheet.addRow(rowValues);
    addedRow.height = 20;
    exportColumns.forEach((col, index) => {
      const cell = addedRow.getCell(index + 1);
      const kind = classifyRawColumn(col);
      const numFmt = excelNumFmtForColumn(col);
      if (numFmt && typeof cell.value === 'number') {
        cell.numFmt = numFmt;
      }
      cell.font = { size: 10, color: { argb: 'FF0F172A' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: isNumericColumnKind(kind) ? 'right' : 'left',
      };
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFF1F5F9' } },
        right: { style: 'thin', color: { argb: 'FFF1F5F9' } },
      };

      const rawText = String(item.cells?.[col.key] ?? '');
      if (
        (kind === 'warning' || kind === 'status') &&
        (rawText.includes('紧急') || rawText.includes('断货'))
      ) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: {
            argb: rawText.includes('预警') && !rawText.includes('紧急')
              ? 'FFFEF3C7'
              : 'FFFEE2E2',
          },
        };
      } else if (kind === 'order' && typeof cell.value === 'number' && cell.value > 0) {
        cell.font = { bold: true, size: 10, color: { argb: 'FF4338CA' } };
      }
    });
  }

  worksheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: exportColumns.length },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBrowserDownload(blob, fileName);
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildRawViewCsvContent(
  rows: readonly Item[],
  columns: readonly Column[],
  scope: FieldScope,
  locale: AppLocale = getActiveLocale(),
): string {
  const exportColumns = columns.filter(
    (col) => !isLegacyHiddenInventoryField(col.key) && col.key !== 'image',
  );
  const headerLine = exportColumns
    .map((col) => escapeCsvCell(getRawColumnStandaloneLabel(col, scope, locale)))
    .join(',');

  const bodyLines = rows.map((row) =>
    exportColumns
      .map((col) => {
        const formatted = formatRawCellValue(col, row.cells?.[col.key], locale);
        return escapeCsvCell(formatted === '—' ? '' : formatted);
      })
      .join(','),
  );

  return `\uFEFF${[headerLine, ...bodyLines].join('\r\n')}`;
}

export function exportRawViewToCsv({
  rows,
  columns,
  scope,
  fileName,
  locale = getActiveLocale(),
}: {
  rows: readonly Item[];
  columns: readonly Column[];
  scope: FieldScope;
  fileName: string;
  locale?: AppLocale;
}): void {
  const csvContent = buildRawViewCsvContent(rows, columns, scope, locale);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerBrowserDownload(blob, fileName);
}
