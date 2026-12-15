let cachedXlsx: typeof import('xlsx') | null = null;

/** 按需动态加载 XLSX 解析与导出库，避免进入首屏主包。 */
export async function loadXlsx(): Promise<typeof import('xlsx')> {
  if (!cachedXlsx) {
    const mod = await import('xlsx');
    const resolved = (mod as unknown as { default?: typeof import('xlsx') }).default;
    cachedXlsx = mod.utils && mod.writeFile ? mod : resolved ?? mod;
  }
  return cachedXlsx;
}
