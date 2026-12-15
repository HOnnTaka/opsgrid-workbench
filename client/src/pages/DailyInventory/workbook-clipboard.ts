import { tStatic } from '@/i18n';
import { workbookClipboard, workbookRange, type WorkbookSelection } from './target-workbook-selection';

type WorkbookKind = 'target' | 'allocation';
type WorkbookColumn = { getColId: () => string };

export type WorkbookClipboard = { text: string; sourceColumns?: string };
type WorkbookClipboardFormats = { 'text/plain': string; 'text/html': string };

const valueColumnPrefix: Record<WorkbookKind, string> = { target: 'target:', allocation: 'ratio:' };
const marker = 'data-inventory-workbook';

export function workbookClipboardFormats<T, C extends WorkbookColumn>(
  kind: WorkbookKind,
  columns: readonly C[],
  selection: WorkbookSelection,
  rowAt: (index: number) => T | undefined,
  valueAt: (row: T, column: C) => string | number | null | undefined,
): WorkbookClipboardFormats | null {
  const range = workbookRange(columns, selection);
  if (!range) return null;
  const text = workbookClipboard(columns, selection, rowAt, valueAt);
  if (text === null) return null;
  const sourceColumns = columns.slice(range.left, range.right + 1)
    .map((column) => column.getColId().startsWith(valueColumnPrefix[kind]) ? '1' : '0').join('');
  const body = workbookClipboardRows(text).map((row) => {
    const cells = row.map((cell) => {
      const escaped = cell.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
      return `<td>${escaped}</td>`;
    }).join('');
    return `<tr>${cells}</tr>`;
  }).join('');
  return {
    'text/plain': text,
    'text/html': `<table ${marker}="${kind}:${sourceColumns}">${body}</table>`,
  };
}

function decodeWorkbookClipboard(kind: WorkbookKind, text: string, html: string): WorkbookClipboard | null {
  const source = /<table\b[^>]*\sdata-inventory-workbook=(["'])([^"']*)\1/i.exec(html)?.[2];
  if (source === undefined) return { text };
  const columns = source.startsWith(`${kind}:`) ? source.slice(kind.length + 1) : '';
  return /^[01]+$/.test(columns) ? { text, sourceColumns: columns } : null;
}

export function setWorkbookClipboard(data: Pick<DataTransfer, 'setData'>, formats: WorkbookClipboardFormats) {
  data.setData('text/plain', formats['text/plain']);
  data.setData('text/html', formats['text/html']);
}

export function getWorkbookClipboard(data: Pick<DataTransfer, 'types' | 'getData'>, kind: WorkbookKind) {
  if (!data.types.includes('text/plain')) return null;
  return decodeWorkbookClipboard(kind, data.getData('text/plain'), data.getData('text/html'));
}

export async function writeWorkbookClipboard(formats: WorkbookClipboardFormats) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob([formats['text/plain']], { type: 'text/plain' }),
      'text/html': new Blob([formats['text/html']], { type: 'text/html' }),
    })]);
    return true;
  } catch {
    return false;
  }
}

export async function readWorkbookClipboard(clipboard: Pick<Clipboard, 'read'>, kind: WorkbookKind) {
  const items = await clipboard.read();
  const item = items.find(({ types }) => types.includes('text/plain'));
  if (!item) return null;
  const text = await (await item.getType('text/plain')).text();
  const html = item.types.includes('text/html') ? await (await item.getType('text/html')).text() : '';
  // A menu read with only plain text cannot confirm the layout of a multi-column copy.
  if (!html && workbookClipboardRows(text).some((row) => row.length > 1)) {
    throw new Error(tStatic('无法确认剪贴板列信息', 'Unable to verify clipboard column layout'));
  }
  return decodeWorkbookClipboard(kind, text, html);
}

export function workbookClipboardRows(text: string): string[][] {
  const rows: string[][] = [[]];
  let field = '';
  let quoted = false;
  const input = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char === '"' && (quoted || !field)) {
      if (quoted && input[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && (char === '\t' || char === '\n')) {
      rows.at(-1)!.push(field);
      field = '';
      if (char === '\n') rows.push([]);
    } else field += char;
  }
  // Excel often adds a trailing line ending without adding another row.
  if (input.endsWith('\n') && !quoted && !rows.at(-1)!.length && !field) rows.pop();
  else rows.at(-1)!.push(field);
  return rows;
}
