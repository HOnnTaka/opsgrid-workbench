import { tdStatic, tfStatic, tStatic } from '@/i18n';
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
    if (!config?.baseRecordId) {
      throw new Error(
        tfStatic(
          '{name}缺少多维表格关联，未保存。',
          '{name} is missing a Bitable record link and was not saved.',
          { name: tdStatic(config?.name || update.id) },
        ),
      );
    }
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
    if (!Array.isArray(response.data) || normalized.some((update) => !response.data.some((item) => item.id === update.id))) {
      throw new Error(tStatic('数据库回读记录不完整。', 'Incomplete database readback records.'));
    }
    return response.data;
  } catch (error) {
    const response = (error as { response?: { data?: { message?: unknown } } })?.response?.data;
    const rawDetail = typeof response?.message === 'string' ? response.message : error instanceof Error ? error.message : '';
    const detail = rawDetail ? tdStatic(rawDetail) : tStatic('配置保存失败。', 'Failed to save configuration.');
    throw new Error(detail);
  }
}
