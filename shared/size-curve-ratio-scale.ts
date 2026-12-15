/**
 * 尺码曲线比例的标度换算。
 * 存储层（数据库、官方模板）是 0~1，编辑器草稿层统一用 0~100 百分比。
 * 标度必须按整组之和判断：单个值 0.03 既可能是 0.03% 也可能是 3%，
 * 若按单值 >1 猜测，会把 0.03% 放大成 3%，也会把 0.0003 显示成 0。
 */

/** 存储值（0~1）转编辑器百分比（0~100），保留两位小数 */
export function toPercentRatios(ratios: Record<string, number>): Record<string, number> {
  const sum = Object.values(ratios).reduce((acc, v) => acc + (Number(v) || 0), 0);
  const scale = sum > 1.5 ? 1 : 100;
  return Object.fromEntries(
    Object.entries(ratios).map(([size, v]) => [size, Number(((Number(v) || 0) * scale).toFixed(2))]),
  );
}

/**
 * 编辑器百分比（0~100）转存储值（0~1），保留 4 位小数（即 0.01% 精度）。
 * 四舍五入会给合计带进千分级误差，而服务端要求严格等于 1.0000，
 * 因此由最大码吸收余量。
 */
export function toStoredRatios(percentRatios: Record<string, number>): Record<string, number> {
  const stored = Object.fromEntries(
    Object.entries(percentRatios).map(([size, v]) => [size, Number(((Number(v) || 0) / 100).toFixed(4))]),
  );
  const keys = Object.keys(stored);
  if (keys.length === 0) return stored;

  const sum = Object.values(stored).reduce((acc, v) => acc + v, 0);
  const residual = Number((1 - sum).toFixed(4));
  if (residual !== 0) {
    const absorbKey = keys.reduce((max, key) => (stored[key] > stored[max] ? key : max), keys[0]);
    stored[absorbKey] = Number((stored[absorbKey] + residual).toFixed(4));
  }
  return stored;
}

/** 百分比展示：最多两位小数并去掉多余 0，避免 0.03% 被截断成 0.0% */
export function formatCurvePercent(value: number): string {
  return String(Number((Number(value) || 0).toFixed(2)));
}
