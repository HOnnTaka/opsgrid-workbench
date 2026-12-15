type PositionRow = Record<string, unknown>;
const text = (value: unknown) => String(value ?? '').trim();
const code = (value: unknown) => text(value).toUpperCase();
const key = (style: string, color: string) => JSON.stringify([style, color]);

/** 精确SKU例外逐字段继承款色、款定位，空国家不能截断其它国家的定位。 */
export function buildStylePositionResolver(rows: readonly PositionRow[]) {
  const exact = new Map<string, PositionRow>(), colors = new Map<string, PositionRow>(), styles = new Map<string, PositionRow>();
  for (const row of rows) {
    const sku = code(row.appSku), style = code(row.styleCode), color = text(row.color);
    const index = sku ? exact : color ? colors : styles;
    const identity = sku || (color ? key(style, color) : style);
    if (index.has(identity)) throw new Error('定位存在重复身份，暂停颜色分配。');
    index.set(identity, row);
  }
  return (sku: unknown, style: unknown, color: unknown): PositionRow | undefined => {
    const candidates = [exact.get(code(sku)), colors.get(key(code(style), text(color))), styles.get(code(style))];
    const available = candidates.filter((row): row is PositionRow => Boolean(row));
    if (!available.length) return undefined;
    const fields = new Set(available.flatMap((row) => Object.keys(row)));
    return Object.fromEntries([...fields].map((field) => [field,
      field === 'productStatus'
        ? available.find((row) => row.productStatus !== undefined)?.productStatus ?? null
        : available.map((row) => row[field]).find((value) => text(value) !== '') ?? null]));
  };
}
