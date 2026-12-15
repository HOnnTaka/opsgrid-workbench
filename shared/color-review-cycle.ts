/**
 * 每日库销决策引擎 - 颜色比例复核周期处理与共享契约
 * 统一管理可配置的月度到期周期、补生成判定与跨日通知状态流转定义。
 */

export type ColorReviewCycleStatus = 'pending_data' | 'notification_pending' | 'notified';

export const COLOR_REVIEW_NOTIFICATION_TIME = '09:00';

/** 仅在上海时区到期日且已到 09:00 返回当天周期，容忍定时任务排队延迟，不跨日补发。 */
export function getColorReviewNotificationCycle(now: Date, scheduleDays: readonly number[]): string | null {
  if (!Number.isFinite(now.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  const date = `${part('year')}-${part('month')}-${part('day')}`;
  return `${part('hour')}:${part('minute')}` >= COLOR_REVIEW_NOTIFICATION_TIME && isColorReviewCycleDate(date, scheduleDays)
    ? date : null;
}

export interface ColorReviewCycleStatePayload {
  cycle: string;
  status: ColorReviewCycleStatus;
  batchId?: string | null;
  businessDate?: string | null;
  updatedAt: string;
  reason?: string | null;
  error?: string | null;
  anomalyCount?: number;
  itemsCount?: number;
}

/**
 * 严格校验日期字符串是否为合法的真实自然日历 YYYY-MM-DD（拒绝月份13、日期32等非法输入）
 */
export function isValidDateString(dateString: string): boolean {
  if (typeof dateString !== 'string') return false;
  const trimmed = dateString.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const [yearStr, monthStr, dayStr] = trimmed.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const day = parseInt(dayStr, 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * 判断给定日期是否为配置中的真实月度复核日，默认每月 5、20 日。
 */
export function isColorReviewCycleDate(dateString: string, scheduleDays: readonly number[] = [5, 20]): boolean {
  if (!isValidDateString(dateString)) return false;
  return scheduleDays.includes(Number(dateString.trim().slice(-2)));
}

/**
 * 根据给定参考日期（默认为当前自然日 YYYY-MM-DD），推导其当日或之前已到期的真实最新复核周期
 * 月底不存在的日期跳过，跨月寻找最近真实到期日；默认每月 5、20 日。
 */
export function getLatestMaturedColorReviewCycle(referenceDate: string, scheduleDays: readonly number[] = [5, 20]): string {
  if (!isValidDateString(referenceDate)) {
    throw new Error('无效的参考日期格式，必须为合法的真实自然日历 YYYY-MM-DD');
  }
  if (!scheduleDays.length || scheduleDays.some((day) => !Number.isInteger(day) || day < 1 || day > 31)) {
    throw new Error('复核日期必须包含至少一个 1 至 31 的整数。');
  }
  const [yearStr, monthStr] = referenceDate.trim().split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const days = [...new Set(scheduleDays)].sort((a, b) => b - a);
  for (let offset = 0; offset < 3; offset += 1) {
    const calendar = new Date(Date.UTC(year, month - 1 - offset, 1));
    const prefix = `${calendar.getUTCFullYear()}-${String(calendar.getUTCMonth() + 1).padStart(2, '0')}`;
    for (const day of days) {
      const candidate = `${prefix}-${String(day).padStart(2, '0')}`;
      if (candidate <= referenceDate.trim() && isValidDateString(candidate)) return candidate;
    }
  }
  throw new Error('未找到合法的到期复核日期。');
}
