/**
 * Pure TypeScript, Browser + Node Isomorphic XLSX Builder & Reader.
 * Uses `xlsx` (SheetJS) array output -> Uint8Array (valid PK ZIP XLSX binary) without Node Buffer.
 */

import * as XLSXModule from 'xlsx';

type XlsxApi = typeof import('xlsx');

function getXlsx(): XlsxApi {
  const mod = XLSXModule as XlsxApi & { default?: XlsxApi };
  if (mod.utils && typeof mod.write === 'function') {
    return mod;
  }
  if (mod.default && mod.default.utils) {
    return mod.default;
  }
  return mod;
}

export interface WorksheetSheetSpec {
  name: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
}

export function buildXlsxWorkbookUint8(sheets: readonly WorksheetSheetSpec[]): Uint8Array {
  const XLSX = getXlsx();
  const wb = XLSX.utils.book_new();
  const seenNames = new Set<string>();

  for (const sheet of sheets) {
    const baseName = (sheet.name || 'Sheet').replace(/[\\/?*[\]:]/g, '_').slice(0, 28) || 'Sheet';
    let safeName = baseName;
    let suffix = 2;
    while (seenNames.has(safeName)) {
      safeName = `${baseName.slice(0, 25)}_${suffix}`;
      suffix += 1;
    }
    seenNames.add(safeName);

    const aoa: Array<Array<string | number | boolean>> = [
      sheet.headers.map((h) => String(h).slice(0, 32000)),
      ...sheet.rows.map((row) =>
        row.map((cell) => {
          if (cell === null || cell === undefined) return '';
          if (typeof cell === 'string' && cell.length > 32000) {
            return cell.slice(0, 32000);
          }
          return cell;
        }),
      ),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }

  const raw = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer | number[];
  return new Uint8Array(raw);
}

const BASE64_REV = (() => {
  const table = new Int16Array(256).fill(-1);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < chars.length; i += 1) {
    table[chars.charCodeAt(i)] = i;
  }
  return table;
})();

export function base64ToUint8(base64: string): Uint8Array {
  const clean = String(base64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean) return new Uint8Array(0);
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const outLen = Math.max(0, (clean.length * 3) / 4 - pad);
  const out = new Uint8Array(outLen);
  let pos = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_REV[clean.charCodeAt(i)] ?? 0;
    const c1 = BASE64_REV[clean.charCodeAt(i + 1)] ?? 0;
    const c2 = clean[i + 2] === '=' ? 0 : (BASE64_REV[clean.charCodeAt(i + 2)] ?? 0);
    const c3 = clean[i + 3] === '=' ? 0 : (BASE64_REV[clean.charCodeAt(i + 3)] ?? 0);
    const bits = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (pos < outLen) out[pos++] = (bits >>> 16) & 0xff;
    if (pos < outLen) out[pos++] = (bits >>> 8) & 0xff;
    if (pos < outLen) out[pos++] = bits & 0xff;
  }
  return out;
}

export function parseXlsxFirstSheetRecords(
  fileBase64: string,
): Array<Record<string, string | number>> {
  const bytes = base64ToUint8(fileBase64);
  if (bytes.length === 0) return [];
  const XLSX = getXlsx();
  const wb = XLSX.read(bytes, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  const rows = XLSX.utils.sheet_to_json<Record<string, string | number>>(ws, {
    defval: '',
  });
  return Array.isArray(rows) ? rows : [];
}
