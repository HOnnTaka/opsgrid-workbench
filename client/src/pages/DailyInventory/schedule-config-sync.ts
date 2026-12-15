import type { SyncScheduleConfig } from '@shared/api.interface';

/**
 * 数据更新调度配置的前后端同步契约：管理页写入、看板 hook 消费，
 * 端点、事件名与缓存 key 只在此处定义，禁止各页面重复硬编码。
 */
export const SYNC_SCHEDULE_CONFIG_ENDPOINT = '/api/daily-inventory/schedule-config';

/** 管理页保存成功后广播的事件名（同一标签页内实时生效） */
export const SYNC_SCHEDULE_CONFIG_UPDATED_EVENT = 'inventory-schedule-config-updated';

/** 跨标签页同步用的 localStorage key（storage 事件只会在其它标签页触发） */
export const SYNC_SCHEDULE_CONFIG_STORAGE_KEY = 'inventory-latest-schedule-config';

/** 广播最新调度配置：事件供同标签页消费，缓存供其它标签页消费 */
export function publishSyncScheduleConfig(config: SyncScheduleConfig): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SYNC_SCHEDULE_CONFIG_UPDATED_EVENT, { detail: config }));
  try {
    window.localStorage.setItem(SYNC_SCHEDULE_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // 存储不可用（隐私模式/配额）时忽略：同标签页已通过事件拿到最新配置
  }
}
