import type { ColorRatioUpdateItem, SizeCurveUpdateItem, StyleColorLocationUpdateItem, TargetMonthlyUpdateItem, UpdateDailyInventoryConfigsInput } from './api.interface';

export type MaintenanceDomain = 'allocation' | 'style-location' | 'target' | 'size-curve' | 'calculation-config';
export type MaintenanceStage = 'queued' | 'validating' | 'writing' | 'verifying' | 'committing' | 'outbox_pending' | 'outbox_failed' | 'synced' | 'validation_failed' | 'base_failed' | 'database_failed' | 'conflict' | 'discarded';
export type MaintenanceRequest = {
  requestId: string;
  remark?: string;
  operator?: string;
} & (
  | { domain: 'allocation'; updates: ColorRatioUpdateItem[] }
  | { domain: 'style-location'; updates: StyleColorLocationUpdateItem[] }
  | { domain: 'target'; updates: TargetMonthlyUpdateItem[] }
  | { domain: 'size-curve'; updates: SizeCurveUpdateItem[] }
  | { domain: 'calculation-config'; updates: UpdateDailyInventoryConfigsInput['updates'] }
);

export interface MaintenanceReceipt {
  requestId: string;
  domain: MaintenanceDomain;
  stage: MaintenanceStage;
  total: number;
  written: number;
  verified: number;
  /** PG 已提交。PG-First 批次还须等到 synced 才完成飞书核验。 */
  databaseCommitted: boolean;
  blocksSnapshot: boolean;
  error: string | null;
  /** 开始写多维表的时刻；非空即表示可能已产生外部写入，不能按未写入放弃。 */
  writeStartedAt?: string | null;
  failedItems: string[];
  updatedAt: string;
  timings?: { writeMs: number; readMs: number; databaseMs: number };
}

/** 保存请求等待外部核验与数据库提交完成，再返回终态回执。 */
export const MAINTENANCE_SYNCHRONOUS_DOMAINS: readonly MaintenanceDomain[] = ['allocation', 'style-location', 'target', 'size-curve'];
export const MAINTENANCE_SAVED_MESSAGE = '已保存，待下一次快照更新后用于计算';
export const ALLOCATION_SAVED_MESSAGE = '数据库和多维表已保存，待下一次快照更新后用于计算';
/** 正在执行的阶段：不能放弃，也不能被新的执行者越过。 */
export const MAINTENANCE_ACTIVE_STAGES: readonly MaintenanceStage[] = ['queued', 'validating', 'writing', 'verifying', 'committing', 'outbox_pending'];
/** 终态但数据库未提交、可安全重放的阶段，重试会重新执行而不是沿用旧结果。 */
export const MAINTENANCE_REPLAYABLE_STAGES: readonly MaintenanceStage[] = ['validation_failed', 'base_failed', 'database_failed', 'conflict'];
/** 确定未触碰多维表的终态批次可放弃：不再阻塞快照，也不再要求重试。 */
export const MAINTENANCE_DISCARDABLE_STAGES: readonly MaintenanceStage[] = ['validation_failed', 'conflict'];
export const MAINTENANCE_DISCARDED_MESSAGE = '该批次已放弃，未写入任何数据，不再阻塞快照';
export const MAINTENANCE_TERMINAL_STAGES: readonly MaintenanceStage[] = ['synced', 'validation_failed', 'base_failed', 'database_failed', 'conflict', 'discarded', 'outbox_failed'];

export function maintenanceOutboxOwnsBatch(stage: string): boolean {
  return stage === 'outbox_pending' || stage === 'outbox_failed';
}
