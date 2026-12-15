import { normalizeDecisionCountry } from './daily-inventory-v2';

/** 维护入口与离线对账共用：只识别目标列，空白不覆盖，明确0有效。 */
export function parseMonthlyTargetRows(rows: readonly (readonly unknown[])[], minMonth?: string): Record<string, number> {
  if (rows.length < 2) throw new Error('Excel 文件内容为空或缺少表头行。');
  const headers = rows[0].map((value) => String(value ?? '').trim());
  const styleColumn = headers.findIndex((value) => /款号|spu/i.test(value));
  const countryColumn = headers.findIndex((value) => /国家|站点/.test(value));
  if (styleColumn < 0 || countryColumn < 0) throw new Error('Excel 必须包含【款号】和【销售国家/站点】列。');
  const columns: Array<{ index: number; month: string }> = [];
  const months = new Set<string>();
  headers.forEach((header, index) => {
    if (/销量|销售额|完成|达成/.test(header)) return;
    const match = header.match(/(\d{4})[.\-/](\d{1,2})/);
    if (!match || (!/目标/.test(header) && !/^\d{4}[.\-/]\d{1,2}$/.test(header))) return;
    const monthNumber = Number(match[2]);
    if (monthNumber < 1 || monthNumber > 12) throw new Error(`目标月份无效：${header}`);
    const month = `${match[1]}-${match[2].padStart(2, '0')}`;
    if (months.has(month)) throw new Error(`目标月份列重复：${month}`);
    months.add(month); columns.push({ index, month });
  });
  if (!columns.length) throw new Error('未识别到有效目标列（如2026-10目标或2026-10）。');
  const drafts: Record<string, number> = {};
  const identities = new Set<string>();
  rows.slice(1).forEach((row, offset) => {
    if (!row.some((value) => value != null && String(value).trim() !== '')) return;
    const style = String(row[styleColumn] ?? '').trim();
    const country = normalizeDecisionCountry(row[countryColumn]);
    if (!style || !country) throw new Error(`第${offset + 2}行缺款号或国家无效。`);
    const identity = `${style}|${country.name}`;
    if (identities.has(identity.toUpperCase())) throw new Error(`款国行重复：${identity}`);
    identities.add(identity.toUpperCase());
    for (const column of columns) {
      const raw = row[column.index];
      if (raw == null || String(raw).trim() === '') continue;
      const cleaned = typeof raw === 'number' ? String(raw) : String(raw).trim().replace(/[,，]/g, '');
      if (!/^\d+(?:\.\d+)?$/.test(cleaned)) throw new Error(`第${offset + 2}行${column.month}目标数值无效。`);
      const value = Number(cleaned);
      if (!Number.isFinite(value)) throw new Error(`第${offset + 2}行${column.month}目标超出范围。`);
      if (!minMonth || column.month >= minMonth) drafts[`${identity}|${column.month}`] = value;
    }
  });
  return drafts;
}
