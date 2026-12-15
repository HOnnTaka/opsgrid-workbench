/** 性能优化 #5：单例 Intl.NumberFormat 缓存，杜绝渲染期间高频创建实例。 */
const INTEGER_FORMATTER = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });
const DECIMAL_1_FORMATTER = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
const DECIMAL_2_FORMATTER = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });

export function formatBoardNumber(
  value: number | null | undefined,
  maximumFractionDigits: 0 | 1 | 2 = 1,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  if (maximumFractionDigits === 0) return INTEGER_FORMATTER.format(value);
  if (maximumFractionDigits === 2) return DECIMAL_2_FORMATTER.format(value);
  return DECIMAL_1_FORMATTER.format(value);
}
