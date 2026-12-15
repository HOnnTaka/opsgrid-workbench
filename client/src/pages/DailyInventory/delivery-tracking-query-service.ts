import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { tStatic } from '@/i18n';
import { isSnapshotVersionCompatible } from '@shared/api.interface';
import type {
  DeliveryTrackingPageDto,
  DeliveryTrackingQuery,
  DeliveryTrackingRowsDto,
  DeliveryTrackingRowsSelection,
} from '@shared/delivery-tracking-query';

const basePath = '/api/daily-inventory/delivery-tracking';

export async function fetchDeliveryTrackingPage(
  version: string,
  query: DeliveryTrackingQuery,
  offset: number,
  signal: AbortSignal,
) {
  const params = new URLSearchParams({ version, query: JSON.stringify(query), offset: String(offset) });
  const { data } = await axiosForBackend.get<DeliveryTrackingPageDto>(`${basePath}?${params}`, { signal });
  if (!isSnapshotVersionCompatible(version, data.version)) {
    throw new Error(tStatic('货期查询版本不匹配，请刷新快照。', 'Delivery query snapshot version mismatch; please refresh the snapshot.'));
  }
  return data;
}

export async function fetchDeliveryTrackingRows(
  version: string,
  query: DeliveryTrackingQuery,
  selection: DeliveryTrackingRowsSelection,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({ version, query: JSON.stringify(query), kind: selection.kind });
  if (selection.kind === 'group') params.set('key', selection.key);
  if (selection.kind === 'sku') params.set('key', selection.sku);
  if (selection.kind === 'scope' && selection.base) params.set('base', 'true');
  if (selection.kind === 'scope' && selection.includeSummary) params.set('includeSummary', 'true');
  const { data } = await axiosForBackend.get<DeliveryTrackingRowsDto>(`${basePath}/rows?${params}`, { signal });
  if (version !== data.version) {
    throw new Error(tStatic('货期明细版本不匹配，请刷新快照。', 'Delivery detail snapshot version mismatch; please refresh the snapshot.'));
  }
  return data;
}
