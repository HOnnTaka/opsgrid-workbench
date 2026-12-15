import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { nfStatic, tStatic } from '@/i18n';
import type { QueryInventoryAuditLogsOutput } from '@shared/api.interface';

export const TARGET_HISTORY_PAGE_SIZE = 30;
const pending = new Map<string, Promise<QueryInventoryAuditLogsOutput>>();

export function loadTargetCellHistory(targetId: string, page: number): Promise<QueryInventoryAuditLogsOutput> {
  const key = JSON.stringify([targetId.toUpperCase(), page]);
  const existing = pending.get(key);
  if (existing) return existing;
  // A closed view ignores its result. Keep the shared request alive across remounts.
  const request = Promise.resolve().then(() => axiosForBackend.get<QueryInventoryAuditLogsOutput>(
    '/api/daily-inventory/audit-logs',
    { params: { targetType: 'target_monthly', targetId, page, limit: TARGET_HISTORY_PAGE_SIZE }, timeout: 15_000 },
  )).then(({ data }) => data).finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

export function targetHistoryValue(value: unknown) {
  if (value === null) return tStatic('空白', 'Blank');
  if (typeof value === 'number' && Number.isFinite(value)) return nfStatic(value);
  return tStatic('未记录', 'Not recorded');
}

export function targetHistoryAction(details: Record<string, unknown> | null) {
  if (details?.newSales === null) return tStatic('清空目标', 'Clear Target');
  if (details?.oldSales === null && typeof details?.newSales === 'number') return tStatic('设置目标', 'Set Target');
  return tStatic('修改目标', 'Update Target');
}
