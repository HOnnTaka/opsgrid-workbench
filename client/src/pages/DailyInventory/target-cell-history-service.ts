import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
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

const numbers = new Intl.NumberFormat('zh-CN');
export function targetHistoryValue(value: unknown) {
  if (value === null) return '空白';
  if (typeof value === 'number' && Number.isFinite(value)) return numbers.format(value);
  return '未记录';
}

export function targetHistoryAction(details: Record<string, unknown> | null) {
  if (details?.newSales === null) return '清空目标';
  if (details?.oldSales === null && typeof details?.newSales === 'number') return '设置目标';
  return '修改目标';
}
