import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import type { Config } from './types';
import { calculationConfigVersion } from '@shared/calculation-config';
import { retryMaintenanceBatch, saveMaintenanceBatch } from './maintenance-batch-service';

export type ConfigWriteInput = Pick<Config, 'value' | 'textValue' | 'enabled' | 'remark'>;
export type ConfigUpdate = { id: string; expectedVersion?: string; input: ConfigWriteInput };
// 相同草稿失败后继续使用同一批次；刷新后通过服务端持久化批次恢复。

export async function persistInventoryConfigs(configs: Config[], updates: ConfigUpdate[], retryRequestId?: string): Promise<Config[]> {
  const normalized = updates.map((update) => {
    const config = configs.find((item) => item.id === update.id);
    if (!config?.baseRecordId) throw new Error(`${config?.name || update.id}缺少多维表格关联，未保存。`);
    const val = update.input.value === undefined ? undefined : update.input.value === null ? null : Number(update.input.value);
    return {
      id: update.id,
      expectedVersion: update.expectedVersion || config.version || calculationConfigVersion(config),
      input: {
        value: val,
        textValue: update.input.textValue,
        enabled: update.input.enabled,
      },
    };
  });
  try {
    if (retryRequestId) await retryMaintenanceBatch(retryRequestId);
    else await saveMaintenanceBatch({ domain: 'calculation-config', updates: normalized });
    const response = await axiosForBackend.get<Config[]>('/api/daily-inventory/config');
    if (!Array.isArray(response.data) || normalized.some((update) => !response.data.some((item) => item.id === update.id))) throw new Error('数据库回读记录不完整。');
    return response.data;
  } catch (error) {
    const response = (error as { response?: { data?: { message?: unknown } } })?.response?.data;
    const detail = typeof response?.message === 'string' ? response.message : error instanceof Error ? error.message : '配置保存失败。';
    throw new Error(detail);
  }
}
