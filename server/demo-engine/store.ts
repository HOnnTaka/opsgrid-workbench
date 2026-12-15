/**
 * Pure TypeScript, Browser + Node Isomorphic Stateful Engine Store.
 * Manages active/historical snapshots, Outbox maintenance batches with
 * Keyed Advisory Locks & 60s Echo Fingerprint Dedupe, access roles,
 * approval requests, config changes, push configs, and webhook bots.
 */

import type {
  CreateInventoryApprovalRequestInput,
  DailyInventoryConfig,
  DailyInventorySnapshot,
  InventoryApprovalRequest,
  InventoryApprovalWorkflow,
  InventoryAuditLogRecord,
  InventoryConfigChange,
  InventoryConfigChangeDomain,
  PipelineDetailsDto,
  QueryInventoryAuditLogsOutput,
  SkuAllocationDto,
  SnapshotManifest,
  StyleColorLocationDto,
  SubmitInventoryConfigChangeInput,
  SubmitInventoryConfigChangeResult,
  SyncScheduleConfig,
  TargetCloudAutoSyncConfig,
  TargetCloudSyncResult,
  TargetMonthlyDto,
  UpdateInventoryApprovalWorkflowInput,
} from '@shared/api.interface';
import {
  DEFAULT_SYNC_SCHEDULE_CONFIG,
  CONFIG_CHANGE_WORKFLOW_KEY,
  calculateNextSyncProbeTime,
} from '@shared/api.interface';
import type {
  BackfillBaseInventoryHistoryResult,
  BaseInventoryScope,
  HistoryBaseDatesResponse,
  HistoryBaseSalesResponse,
  HistoryBaseSalesRowDto,
  HistoryBaseSnapshotOption,
} from '@shared/base-inventory-sales-history';
import {
  BASE_INVENTORY_SCOPE_LABELS,
  extractBaseInventorySalesRows,
  normalizeBaseHistorySortField,
  normalizeBaseInventoryScope,
} from '@shared/base-inventory-sales-history';
import { calculationConfigVersion } from '@shared/calculation-config';
import {
  buildColorReviewTemplateContext,
  filterColorReviewImageDataByCountry,
  isColorReviewAnomaly,
  resolveColorReviewRule,
  type ColorReviewImageData,
  type ColorReviewImagePreview,
  type ColorReviewNotificationConfig,
} from '@shared/color-review-notification';
import {
  DAILY_INVENTORY_COUNTRIES,
  normalizeDecisionCountry,
  type DecisionCountryCode,
  type DecisionCountryName,
} from '@shared/daily-inventory-v2';
import {
  DELIVERY_TRACKING_GROUP_PAGE_SIZE,
  sortDeliveryTrackingGroups,
  selectDeliveryTrackingScope,
  summarizeDeliveryTrackingGroup,
  summarizeDeliveryTrackingPopulation,
  summarizeDeliveryTrackingScope,
  type DeliveryTrackingPageDto,
  type DeliveryTrackingQuery,
  type DeliveryTrackingRowsDto,
} from '@shared/delivery-tracking-query';
import { groupDeliveryTrackingRows } from '@shared/delivery-tracking-semantics';
import type {
  AddRoleMembersInput,
  InventoryRole,
  InventoryRoleMemberGroup,
  RemoveRoleMemberInput,
  SearchEntityResult,
} from '@shared/inventory-access';
import {
  maskWebhookUrl,
  stableCanonicalJson,
  type BusinessNotificationResult,
  type FeishuRobotSummary,
  type SaveFeishuRobotInput,
} from '@shared/inventory-notifications';
import type {
  MaintenanceDomain,
  MaintenanceReceipt,
  MaintenanceStage,
} from '@shared/maintenance-batch';
import { planNewProductAutoPositioning } from '@shared/new-product-auto-positioning';
import type { CountrySizeCurvePreset } from '@shared/size-curve-constants';
import {
  buildTargetSpreadsheetUrl,
  parseAnnotatedCsvSheet,
  planOneWayPull,
} from '@shared/target-sheet-sync';
import {
  buildDemoBaseDataset,
  type DemoBaseDataset,
  type DemoMaintainedColorRatioRecord,
  type DemoMoldingRuleSeed,
  type DemoSnapshotTrendPoint,
} from './dataset';
import {
  pngToDataUrl,
  renderColorReviewCountrySummaryPng,
  renderPushSummaryPreviewPng,
} from './png-shoe-generator';

export type InjectFaultMode = 'none' | 'write_timeout' | 'readback_mismatch' | 'echo_conflict';

export interface MaintenanceBatchRecord {
  receipt: MaintenanceReceipt;
  payload: unknown;
  updates: Array<Record<string, unknown>>;
  injectFault: InjectFaultMode;
  createdAt: string;
  applyMode: 'async_outbox' | 'sync';
  outboxTickCount: number;
}

export interface SnapshotHistoryRow {
  version: string;
  manifestVersion: string;
  snapshotDate: string;
  status: string;
  checksum: string;
  generatedAt: string;
  createdAt: string;
  active: boolean;
}

export interface PushConfigRecord {
  id: string;
  name: string;
  kind: 'daily' | 'country';
  country: string | null;
  chatId: string;
  destinations: Array<{ type: 'user' | 'group'; id: string; name?: string }>;
  triggerType: 'scheduled' | 'first_daily_update';
  scheduleTime: string;
  timezone: string;
  enabled: boolean;
  templateType: 'text' | 'card' | 'image';
  template: string;
  retryLimit: number;
}

export interface InternalWebhookBotRecord extends FeishuRobotSummary {
  webhookUrlMaskedInternal: string;
}

/**
 * Pure async keyed FIFO lock manager (browser + Node safe, zero shared mutex contention).
 */
class KeyedAdvisoryLockManager {
  private readonly tails = new Map<string, Promise<void>>();

  async runLocked<T>(key: string, fn: () => Promise<T> | T): Promise<T> {
    const prev = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const nextTail = prev.then(() => gate);
    this.tails.set(key, nextTail);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.tails.get(key) === nextTail) {
        this.tails.delete(key);
      }
    }
  }
}

function fnv1aHex(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export class DemoEngineStore {
  private readonly base: DemoBaseDataset;
  readonly lockManager = new KeyedAdvisoryLockManager();

  snapshot: DailyInventorySnapshot;
  pipeline: PipelineDetailsDto;
  readonly snapshotVersions = new Map<string, DailyInventorySnapshot>();
  historyRows: SnapshotHistoryRow[] = [];
  historyTrends: DemoSnapshotTrendPoint[] = [];
  scheduleConfig: SyncScheduleConfig;
  snapshotSeq = 1;

  configs: DailyInventoryConfig[];
  allocations: SkuAllocationDto[];
  styleLocations: StyleColorLocationDto[];
  targets: TargetMonthlyDto[];
  sizeCurves: CountrySizeCurvePreset[];
  sizeCurveHistory: Array<Record<string, unknown>> = [];
  colorRatios: DemoMaintainedColorRatioRecord[];
  moldingRules: DemoMoldingRuleSeed[];

  targetAutoSyncConfig: TargetCloudAutoSyncConfig = {
    enabled: true,
    updatedAt: '2026-12-14T08:30:00.000Z',
    updatedBy: 'Alex Chen',
    sourceUrl: 'https://example.invalid/sheets/demo-target-sheet',
  };
  targetLastCloudSync: TargetCloudSyncResult['lastRun'] = null;
  autoPositionLastRun: {
    batchId: string;
    executedAt: string;
    operator: string;
    stylePositionCount: number;
    colorRetentionCount: number;
    allocationRatioCount: number;
    styleRowsApplied: number;
    allocationRowsApplied: number;
  } | null = null;

  auditLogs: InventoryAuditLogRecord[] = [];
  maintenanceBatches = new Map<string, MaintenanceBatchRecord>();
  echoFingerprints = new Map<string, { fingerprint: string; recordedAtMs: number; hits: number }>();

  // Access control & governance
  roleGroups: InventoryRoleMemberGroup[] = [
    {
      roleId: 'inventory_admin',
      roleName: '系统管理员',
      description: '拥有全局快照发布、参数配置、权限授权与审批终审权限',
      members: [
        { userId: 'ou_demo_admin_01', name: 'Alex Chen', avatar: null, email: 'alex.chen@example.invalid', department: '供应链运营中心' },
      ],
      departments: [{ id: 'dept_ops', name: '供应链运营中心' }],
      groupChats: [{ chatId: 'oc_demo_ops', name: '每日库销核心运营群', avatar: null }],
      hasAppDeveloper: true,
      grantedToAll: false,
    },
    {
      roleId: 'inventory_operator',
      roleName: '业务运营',
      description: '可发起目标/比例/定位修改审批及补货工作流批次',
      members: [
        { userId: 'ou_demo_op_02', name: 'Maya Lin', avatar: null, email: 'maya.lin@example.invalid', department: '东南亚商品企划组' },
      ],
      departments: [],
      groupChats: [],
      hasAppDeveloper: false,
      grantedToAll: false,
    },
    {
      roleId: 'inventory_maintainer',
      roleName: '主数据维护',
      description: '可直接维护目标、分配比例与款色定位',
      members: [
        { userId: 'ou_demo_mnt_03', name: 'Liam Wu', avatar: null, email: 'liam.wu@example.invalid', department: '商品主数据团队' },
      ],
      departments: [],
      groupChats: [],
      hasAppDeveloper: false,
      grantedToAll: false,
    },
    {
      roleId: 'inventory_reader',
      roleName: '只读访客',
      description: '仅限查看实时决策看板、货期追踪与历史报表',
      members: [
        { userId: 'ou_demo_reader_04', name: 'Demo Guest', avatar: null, email: 'guest@example.invalid', department: '财务审计部' },
      ],
      departments: [],
      groupChats: [],
      hasAppDeveloper: false,
      grantedToAll: false,
    },
  ];

  workflows: InventoryApprovalWorkflow[] = [
    {
      id: 'wf_config_change',
      workflowKey: CONFIG_CHANGE_WORKFLOW_KEY,
      name: '配置变更审批',
      description: '目标维护、定位维护、比例维护与尺码曲线变更审批；通过后自动写入并同步',
      enabled: true,
      version: 1,
      steps: [{ id: 'admin-review', name: '管理员复核', roleId: 'inventory_admin', mode: 'any' }],
      formSchema: [
        { key: 'domain', label: '变更业务域', type: 'text', required: true },
        { key: 'changeCount', label: '变更条目数', type: 'number', required: true },
        { key: 'contentHash', label: '内容哈希', type: 'text', required: false },
        { key: 'requester', label: '申请人', type: 'text', required: true },
      ],
      notificationDestinations: [{ type: 'group', id: 'bot:default' }],
      notifyApprovers: true,
      createdAt: '2026-12-01T08:00:00.000Z',
      updatedAt: '2026-12-14T08:00:00.000Z',
    },
    {
      id: 'wf_leader_budget',
      workflowKey: 'replenishment-leader-review',
      name: '补货采购预算审批',
      description: '五轮补货工作流领导审核版超预算与首单采买会签单',
      enabled: true,
      version: 1,
      steps: [{ id: 'director-signoff', name: '供应链负责人审批', roleId: 'inventory_admin', mode: 'any' }],
      formSchema: [
        { key: 'batchCode', label: '补货批次号', type: 'text', required: true },
        { key: 'amountYuan', label: '采买总金额(元)', type: 'number', required: true },
      ],
      notificationDestinations: [{ type: 'group', id: 'bot:default' }],
      notifyApprovers: true,
      createdAt: '2026-12-01T08:00:00.000Z',
      updatedAt: '2026-12-14T08:00:00.000Z',
    },
  ];

  approvalRequests: InventoryApprovalRequest[] = [
    {
      id: 'apr_demo_001',
      workflowId: 'wf_config_change',
      workflowVersion: 1,
      title: '泰国站 AST102 12月月度销售目标微调',
      requester: 'ou_demo_op_02',
      requesterName: 'Maya Lin',
      formData: { domain: 'target', changeCount: 1, requester: 'Maya Lin' },
      status: 'pending',
      currentStep: 0,
      submittedAt: '2026-12-14T07:45:00.000Z',
      completedAt: null,
      notificationError: null,
      workflowSteps: [{ id: 'admin-review', name: '管理员复核', roleId: 'inventory_admin', mode: 'any' }],
      notificationDestinations: [{ type: 'group', id: 'bot:default' }],
      actions: [
        {
          id: 'act_001',
          stepIndex: 0,
          action: 'submit',
          comment: '泰国旺季备货上调 12% 目标',
          actor: 'ou_demo_op_02',
          actorName: 'Maya Lin',
          actedAt: '2026-12-14T07:45:00.000Z',
        },
      ],
    },
  ];

  configChanges: InventoryConfigChange[] = [
    {
      id: 'chg_demo_001',
      domain: 'target',
      status: 'pending',
      title: '泰国站 AST102 12月月度销售目标微调',
      requester: 'ou_demo_op_02',
      requesterName: 'Maya Lin',
      remark: '泰国旺季备货上调 12% 目标',
      changeCount: 1,
      contentHash: '9f84c201',
      approvalRequestId: 'apr_demo_001',
      approvalStatus: 'pending',
      appliedAt: null,
      error: null,
      createdAt: '2026-12-14T07:45:00.000Z',
      updatedAt: '2026-12-14T07:45:00.000Z',
      updates: [
        {
          id: 'tgt_AST102_TH_2026-12',
          spu: 'AST102',
          country: '泰国',
          month: '2026-12',
          targetSales: 680,
          oldTargetSales: 608,
          remark: '泰国旺季备货上调 12% 目标',
        },
      ],
    },
  ];

  webhookBots: InternalWebhookBotRecord[] = [
    {
      id: 'bot:default',
      rawId: 'default',
      name: '每日库销群机器人',
      isEnv: false,
      hasSecret: true,
      enabled: true,
      isDefault: true,
      urlMasked: 'https://hooks.example.invalid/bot/v2/hook/demo****0001',
      webhookUrlMaskedInternal: 'https://hooks.example.invalid/bot/v2/hook/demo_bot_0001',
      description: 'OpsGrid 每日库存决策摘要与异常告警主群推送',
      updatedAt: '2026-12-14T08:00:00.000Z',
    },
    {
      id: 'bot:th-ops',
      rawId: 'th-ops',
      name: '泰国运营推送机器人',
      isEnv: false,
      hasSecret: true,
      enabled: true,
      isDefault: false,
      urlMasked: 'https://hooks.example.invalid/bot/v2/hook/thop****0002',
      webhookUrlMaskedInternal: 'https://hooks.example.invalid/bot/v2/hook/thops_bot_0002',
      description: '泰国站缺货预警与颜色比例复核提醒专属群',
      updatedAt: '2026-12-14T08:00:00.000Z',
    },
  ];

  pushConfigs: PushConfigRecord[] = [
    {
      id: 'push_daily_hud',
      name: '每日全站库销 HUD 摘要推送',
      kind: 'daily',
      country: null,
      chatId: 'bot:default',
      destinations: [{ type: 'group', id: 'bot:default', name: '每日库销群机器人' }],
      triggerType: 'scheduled',
      scheduleTime: '09:30',
      timezone: 'Asia/Shanghai',
      enabled: true,
      templateType: 'image',
      template: '今日五站点总库存 {{totalInventory}} 双，待补单 {{reorderSkuCount}} 款风险 SKU，点击查看完整工作台。',
      retryLimit: 3,
    },
    {
      id: 'push_th_alert',
      name: '泰国站断货日告警推送',
      kind: 'country',
      country: '泰国',
      chatId: 'bot:th-ops',
      destinations: [{ type: 'group', id: 'bot:th-ops', name: '泰国运营推送机器人' }],
      triggerType: 'first_daily_update',
      scheduleTime: '10:00',
      timezone: 'Asia/Shanghai',
      enabled: true,
      templateType: 'text',
      template: '泰国站当前本地可用 {{thailandAvailable}} 双，近30天销量 {{thailandSales30d}} 双，请核对紧急发货清单。',
      retryLimit: 3,
    },
  ];

  colorReviewConfig: ColorReviewNotificationConfig;
  lastStyleLocationReadStartedAt = '2026-12-14T08:30:00.000Z';

  constructor() {
    this.base = buildDemoBaseDataset();
    this.snapshot = this.base.snapshot;
    this.pipeline = this.base.pipeline;
    this.configs = [...this.base.configs];
    this.allocations = [...this.base.allocations];
    this.styleLocations = [...this.base.styleLocations];
    this.targets = [...this.base.targets];
    this.sizeCurves = [...this.base.sizeCurves];
    this.colorRatios = [...this.base.colorRatios];
    this.moldingRules = [...this.base.moldingRules];
    this.historyTrends = [...this.base.historyTrends];
    this.scheduleConfig = { ...DEFAULT_SYNC_SCHEDULE_CONFIG, updatedAt: '2026-12-14T08:30:00.000Z', updatedBy: 'Alex Chen' };
    this.colorReviewConfig = { ...this.base.colorReviewConfig };

    this.snapshotVersions.set(this.snapshot.manifest.version, this.snapshot);

    // Seed history rows from trend days
    this.historyRows = [...this.historyTrends]
      .reverse()
      .map((pt, idx) => ({
        version: pt.version,
        manifestVersion: pt.version,
        snapshotDate: pt.snapshotDate,
        status: 'ready',
        checksum: `sha256-${fnv1aHex(pt.version)}`,
        generatedAt: pt.generatedAt,
        createdAt: pt.generatedAt,
        active: idx === 0,
      }));

    // Seed initial size-curve history & audit logs
    this.sizeCurveHistory = this.sizeCurves.slice(0, 6).map((c, i) => ({
      id: `sc_hist_${i + 1}`,
      templateId: c.id,
      templateName: c.name,
      country: c.country,
      category: c.category,
      sizeSegment: c.sizeSegment ?? '36-41',
      action: 'baseline',
      actionType: 'baseline',
      actionLabel: '初始权威基线导入',
      source: 'baseline',
      sourceLabel: '权威基线',
      actorId: 'Alex Chen',
      remark: 'AetherStep 初始化官方31条模板基线',
      createdAt: '2026-12-10T08:00:00.000Z',
      version: 1,
      previousVersion: null,
      isActive: true,
      previousIsActive: null,
      statusChange: null,
      ratios: c.ratios,
      previousRatios: null,
      ratioDiffs: [],
      changedFields: ['ratios'],
      canRestore: true,
      restoreVersion: 1,
      restoreAuditId: `sc_hist_${i + 1}`,
    }));

    this.auditLogs.push(
      {
        id: 'aud_seed_01',
        action: 'update_style_location',
        actorId: 'Alex Chen',
        targetType: 'style_color_location',
        targetId: 'AST101',
        details: {
          spu: 'AST101',
          country: '泰国',
          oldPositions: { thailandSpu: 'T1' },
          newPositions: { thailandSpu: 'T0' },
          remark: '核心爆款晋升为 T0',
        },
        createdAt: '2026-12-13T11:20:00.000Z',
      },
      {
        id: 'aud_seed_02',
        action: 'update_target_monthly',
        actorId: 'Maya Lin',
        targetType: 'target_monthly',
        targetId: 'tgt_AST101_TH_2026-12',
        details: {
          spu: 'AST101',
          country: '泰国',
          month: '2026-12',
          oldTargetSales: 820,
          targetSales: 874,
          remark: '大促前预测上调',
        },
        createdAt: '2026-12-14T06:15:00.000Z',
      },
    );
  }

  getBaseDataset(): DemoBaseDataset {
    return this.base;
  }

  appendAudit(entry: Omit<InventoryAuditLogRecord, 'id' | 'createdAt'>): InventoryAuditLogRecord {
    const rec: InventoryAuditLogRecord = {
      ...entry,
      id: `aud_${Date.now()}_${this.auditLogs.length + 1}`,
      createdAt: new Date().toISOString(),
    };
    this.auditLogs.unshift(rec);
    if (this.auditLogs.length > 500) this.auditLogs.length = 500;
    return rec;
  }

  queryAuditLogs(query: {
    targetType?: string;
    targetId?: string;
    action?: string;
    page?: number;
    limit?: number;
  }): QueryInventoryAuditLogsOutput {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 50));
    const filtered = this.auditLogs.filter((item) => {
      if (query.targetType && item.targetType !== query.targetType) return false;
      if (query.targetId && item.targetId !== query.targetId) return false;
      if (query.action && item.action !== query.action) return false;
      return true;
    });
    const start = (page - 1) * limit;
    return {
      total: filtered.length,
      items: filtered.slice(start, start + limit),
      page,
      limit,
    };
  }

  // ---------------------------------------------------------------------------
  // Echo Fingerprint 60s Dedupe & Advisory Lock Outbox Engine
  // ---------------------------------------------------------------------------

  checkAndRecordEcho(domain: MaintenanceDomain, key: string, payload: unknown): {
    deduped: boolean;
    fingerprint: string;
    dedupeHits: number;
  } {
    const nowMs = Date.now();
    const fp = fnv1aHex(stableCanonicalJson(payload));
    const composite = `${domain}:${key}`;
    const existing = this.echoFingerprints.get(composite);
    if (existing && existing.fingerprint === fp && nowMs - existing.recordedAtMs < 60_000) {
      existing.hits += 1;
      return { deduped: true, fingerprint: fp, dedupeHits: existing.hits };
    }
    this.echoFingerprints.set(composite, { fingerprint: fp, recordedAtMs: nowMs, hits: 0 });
    return { deduped: false, fingerprint: fp, dedupeHits: 0 };
  }

  hasBlockingOutbox(): boolean {
    for (const rec of this.maintenanceBatches.values()) {
      if (rec.receipt.blocksSnapshot) return true;
    }
    return false;
  }

  collectPendingBlockingBatches(): MaintenanceReceipt[] {
    const list: MaintenanceReceipt[] = [];
    for (const rec of this.maintenanceBatches.values()) {
      if (rec.receipt.blocksSnapshot) list.push({ ...rec.receipt });
    }
    return list;
  }

  listMaintenanceBatches(): {
    blocksSnapshot: boolean;
    blockingCount: number;
    items: MaintenanceReceipt[];
  } {
    const items = [...this.maintenanceBatches.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => ({ ...r.receipt }));
    const blockingCount = items.filter((r) => r.blocksSnapshot).length;
    return {
      blocksSnapshot: blockingCount > 0,
      blockingCount,
      items,
    };
  }

  private applyDomainUpdates(
    domain: MaintenanceDomain,
    updates: Array<Record<string, unknown>>,
    operator: string,
    remark?: string,
  ): { written: number; failedItems: string[]; error?: string } {
    if (!Array.isArray(updates) || updates.length === 0) {
      return { written: 0, failedItems: [], error: '变更明细不能为空' };
    }
    const nowIso = new Date().toISOString();

    if (domain === 'calculation-config') {
      let written = 0;
      for (const u of updates) {
        const id = String(u.id ?? '');
        const input = (u.input ?? u) as {
          value?: number | null;
          textValue?: string | null;
          enabled?: boolean | null;
          remark?: string | null;
        };
        const target = this.configs.find((c) => c.id === id);
        if (!target) continue;
        if (input.value !== undefined) target.value = input.value;
        if (input.textValue !== undefined && input.textValue !== null) target.textValue = input.textValue;
        if (input.enabled !== undefined && input.enabled !== null) target.enabled = input.enabled;
        if (input.remark !== undefined && input.remark !== null) target.remark = input.remark;
        target.updatedAt = nowIso;
        target.syncStatus = 'synced';
        target.version = calculationConfigVersion(target);
        written += 1;
        this.appendAudit({
          action: 'update_calculation_config',
          actorId: operator,
          targetType: 'calculation_config',
          targetId: target.id,
          details: { code: target.code, country: target.country, value: target.value, remark },
        });
      }
      this.snapshot = { ...this.snapshot, configs: [...this.configs] };
      return { written, failedItems: [] };
    }

    if (domain === 'allocation') {
      let written = 0;
      for (const u of updates) {
        const spu = String(u.spu ?? '').trim().toUpperCase();
        const country = String(u.country ?? '').trim();
        const color = String(u.color ?? '').trim();
        const ratio = u.confirmedRatio === null || u.confirmedRatio === undefined ? null : Number(u.confirmedRatio);
        const existing = this.colorRatios.find(
          (r) => r.spu.toUpperCase() === spu && r.country === country && r.color === color,
        );
        if (existing) {
          existing.confirmedRatio = ratio;
          existing.updatedAt = nowIso;
          existing.syncStatus = 'synced';
          existing.version = `cr-${fnv1aHex(`${existing.id}:${ratio}:${nowIso}`)}`;
        } else if (spu && country && color) {
          this.colorRatios.push({
            id: `cr_${spu}_${color}_${country}_${this.colorRatios.length + 1}`,
            baseRecordId: `cr_base_${spu}_${color}_${country}`,
            country,
            spu,
            color,
            confirmedRatio: ratio,
            suggestedRatio: ratio ?? 0.25,
            suggestedRatio30d: ratio ?? 0.25,
            suggestedRatio90d: ratio ?? 0.25,
            version: 'cr-v1',
            updatedAt: nowIso,
            syncStatus: 'synced',
          });
        }
        written += 1;
        this.appendAudit({
          action: 'color_ratio.updated',
          actorId: operator,
          targetType: 'color_ratio',
          targetId: `${country}|${spu}|${color}`,
          details: { country, spu, color, confirmedRatio: ratio, remark },
        });
      }
      return { written, failedItems: [] };
    }

    if (domain === 'style-location') {
      let written = 0;
      for (const u of updates) {
        const spu = String(u.spu ?? '').trim().toUpperCase();
        const sku = u.sku ? String(u.sku).trim().toUpperCase() : null;
        const color = u.color ? String(u.color).trim() : null;
        const matched = this.styleLocations.filter((row) => {
          if (sku) return String(row.sku ?? '').toUpperCase() === sku;
          if (color) return String(row.spu ?? '').toUpperCase() === spu && row.color === color;
          return String(row.spu ?? '').toUpperCase() === spu;
        });
        const fields = [
          'productStatus', 'thailand', 'philippines', 'indonesia', 'malaysia', 'vietnam',
          'thailandSpu', 'philippinesSpu', 'indonesiaSpu', 'malaysiaSpu', 'vietnamSpu',
          'thailandSku', 'philippinesSku', 'indonesiaSku', 'malaysiaSku', 'vietnamSku',
        ] as const;
        for (const row of matched) {
          const patchRow: Partial<StyleColorLocationDto> = {};
          for (const f of fields) {
            if (u[f] !== undefined) {
              patchRow[f] = u[f] === null ? null : String(u[f]);
            }
          }
          patchRow.updatedAt = nowIso;
          Object.assign(row, patchRow);
        }
        written += 1;
        this.appendAudit({
          action: 'update_style_location',
          actorId: operator,
          targetType: 'style_color_location',
          targetId: sku || spu,
          details: { spu, sku, color, updates: u, remark },
        });
      }
      return { written, failedItems: [] };
    }

    if (domain === 'target') {
      let written = 0;
      for (const u of updates) {
        const spu = String(u.spu ?? '').trim().toUpperCase();
        const country = String(u.country ?? '').trim();
        const month = String(u.month ?? '').trim();
        const targetSales = u.targetSales === null || u.targetSales === undefined ? null : Number(u.targetSales);
        const customerPrice = u.customerPrice === null || u.customerPrice === undefined ? null : Number(u.customerPrice);
        const existing = this.targets.find(
          (t) =>
            String(t.appStyleNo ?? '').toUpperCase() === spu &&
            t.country === country &&
            t.targetMonthKey === month,
        );
        if (existing) {
          existing.targetSales = targetSales;
          if (customerPrice !== null) existing.customerPrice = customerPrice;
          if (u.remark !== undefined) existing.remark = u.remark ? String(u.remark) : null;
          existing.updatedAt = nowIso;
        } else if (spu && country && month) {
          this.targets.push({
            id: `tgt_${spu}_${country}_${month}_${this.targets.length + 1}`,
            baseRecordId: `tgt_base_${spu}_${country}_${month}`,
            appTargetKey: `${spu}|${country}|${month}`,
            appStyleNo: spu,
            country,
            targetMonth: `${month}-01`,
            targetMonthKey: month,
            targetSales,
            customerPrice,
            remark: u.remark ? String(u.remark) : null,
            sourceWorksheet: '手工维护',
            syncBatch: this.snapshot.manifest.version,
            syncTime: nowIso,
            updatedAt: nowIso,
          });
        }
        written += 1;
        this.appendAudit({
          action: 'update_target_monthly',
          actorId: operator,
          targetType: 'target_monthly',
          targetId: `${spu}|${country}|${month}`,
          details: { spu, country, month, targetSales, remark },
        });
      }
      return { written, failedItems: [] };
    }

    if (domain === 'size-curve') {
      let written = 0;
      for (const u of updates) {
        const action = String(u.action ?? 'update');
        const id = String(u.id ?? `curve_${Date.now()}`);
        const idx = this.sizeCurves.findIndex((c) => c.id === id);
        if (action === 'delete' && idx >= 0) {
          const removed = this.sizeCurves.splice(idx, 1)[0];
          this.sizeCurveHistory.unshift({
            id: `sc_hist_${Date.now()}_${written}`,
            templateId: removed.id,
            templateName: removed.name,
            country: removed.country,
            category: removed.category,
            sizeSegment: removed.sizeSegment ?? '',
            action: 'delete',
            actionType: 'delete',
            actionLabel: '删除模板',
            source: 'web',
            sourceLabel: '网页端维护',
            actorId: operator,
            remark: remark ?? null,
            createdAt: nowIso,
            version: (removed.version ?? 1) + 1,
            previousVersion: removed.version ?? 1,
            isActive: false,
            previousIsActive: removed.isActive ?? true,
            statusChange: null,
            ratios: removed.ratios,
            previousRatios: removed.ratios,
            ratioDiffs: [],
            changedFields: ['deleted'],
            canRestore: false,
            restoreVersion: null,
            restoreAuditId: null,
          });
        } else if (action === 'create' || idx < 0) {
          const created: CountrySizeCurvePreset = {
            id,
            name: String(u.name ?? `${u.country}${u.category}自定义曲线`),
            country: (u.country as DecisionCountryName) ?? '泰国',
            category: (u.category as CountrySizeCurvePreset['category']) ?? '女鞋',
            isOfficial: false,
            isModified: true,
            isDefault: Boolean(u.isDefault),
            ratios: (u.ratios as Record<string, number>) ?? { '36': 0.25, '37': 0.25, '38': 0.25, '39': 0.25 },
            version: 1,
            baseRecordId: `curve_${id}`,
            recordId: `curve_${id}`,
            sizeSegment: u.sizeSegment ? String(u.sizeSegment) : '36-41',
            onPlateSegments: Array.isArray(u.onPlateSegments) ? (u.onPlateSegments as string[]) : ['36-41'],
            isActive: u.isActive !== false,
            updatedBy: operator,
            updatedAt: nowIso,
          };
          this.sizeCurves.push(created);
        } else {
          const target = this.sizeCurves[idx];
          const prevRatios = { ...target.ratios };
          if (u.name) target.name = String(u.name);
          if (u.ratios) target.ratios = u.ratios as Record<string, number>;
          if (u.isDefault !== undefined) target.isDefault = Boolean(u.isDefault);
          if (u.isActive !== undefined) target.isActive = Boolean(u.isActive);
          target.isModified = true;
          target.version = (target.version ?? 1) + 1;
          target.updatedAt = nowIso;
          target.updatedBy = operator;
          this.sizeCurveHistory.unshift({
            id: `sc_hist_${Date.now()}_${written}`,
            templateId: target.id,
            templateName: target.name,
            country: target.country,
            category: target.category,
            sizeSegment: target.sizeSegment ?? '',
            action,
            actionType: 'update',
            actionLabel: '更新尺码配比',
            source: 'web',
            sourceLabel: '网页端维护',
            actorId: operator,
            remark: remark ?? null,
            createdAt: nowIso,
            version: target.version,
            previousVersion: target.version - 1,
            isActive: target.isActive ?? true,
            previousIsActive: true,
            statusChange: null,
            ratios: target.ratios,
            previousRatios: prevRatios,
            ratioDiffs: [],
            changedFields: ['ratios'],
            canRestore: true,
            restoreVersion: target.version,
            restoreAuditId: `sc_hist_${Date.now()}_${written}`,
          });
        }
        written += 1;
      }
      return { written, failedItems: [] };
    }

    return { written: 0, failedItems: [], error: `不支持的维护域: ${domain}` };
  }

  async submitMaintenanceBatch(body: {
    requestId?: string;
    domain: MaintenanceDomain;
    updates?: Array<Record<string, unknown>>;
    remark?: string;
    operator?: string;
    injectFault?: InjectFaultMode;
    async?: boolean;
  }): Promise<{ httpStatus: number; receipt: MaintenanceReceipt }> {
    const domain = body.domain;
    const requestId = String(body.requestId || `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    const operator = body.operator || 'Alex Chen';
    const updates = Array.isArray(body.updates) ? body.updates : [];
    const injectFault: InjectFaultMode = body.injectFault ?? 'none';

    return this.lockManager.runLocked(`maintenance:${domain}`, async () => {
      const existing = this.maintenanceBatches.get(requestId);
      if (existing) {
        return {
          httpStatus: existing.receipt.stage === 'outbox_pending' ? 202 : 200,
          receipt: { ...existing.receipt },
        };
      }

      const echoKey = updates.map((u) => String(u.id ?? u.spu ?? u.sku ?? '')).join('|') || domain;
      const echoCheck = this.checkAndRecordEcho(domain, echoKey, updates);
      const isOutboxAsync =
        body.async === true ||
        domain === 'calculation-config' ||
        injectFault !== 'none';

      const nowIso = new Date().toISOString();

      if (injectFault === 'echo_conflict' || (echoCheck.deduped && injectFault !== 'none')) {
        const receipt: MaintenanceReceipt = {
          requestId,
          domain,
          stage: 'outbox_failed',
          total: updates.length,
          written: updates.length,
          verified: 0,
          databaseCommitted: true,
          blocksSnapshot: true,
          error: `60秒回显指纹冲突（fingerprint=${echoCheck.fingerprint}）：外部回调检测到重复/乱序回写，已锁定快照发布等待核对。`,
          writeStartedAt: nowIso,
          failedItems: updates.slice(0, 3).map((u) => String(u.id ?? u.spu ?? u.sku ?? 'item')),
          updatedAt: nowIso,
          timings: { writeMs: 18, readMs: 9, databaseMs: 5 },
        };
        this.maintenanceBatches.set(requestId, {
          receipt,
          payload: body,
          updates,
          injectFault,
          createdAt: nowIso,
          applyMode: 'async_outbox',
          outboxTickCount: 1,
        });
        return { httpStatus: 202, receipt: { ...receipt } };
      }

      if (isOutboxAsync) {
        // PG-First commit happens immediately; Outbox handles external write + readback verification
        const result =
          injectFault === 'write_timeout'
            ? { written: 0, failedItems: [] }
            : this.applyDomainUpdates(domain, updates, operator, body.remark);
        const pendingReceipt: MaintenanceReceipt = {
          requestId,
          domain,
          stage: 'outbox_pending',
          total: updates.length,
          written: result.written,
          verified: 0,
          databaseCommitted: true,
          blocksSnapshot: true,
          error: null,
          writeStartedAt: nowIso,
          failedItems: [],
          updatedAt: nowIso,
          timings: { writeMs: 0, readMs: 0, databaseMs: 6 },
        };
        const record: MaintenanceBatchRecord = {
          receipt: pendingReceipt,
          payload: body,
          updates,
          injectFault,
          createdAt: nowIso,
          applyMode: 'async_outbox',
          outboxTickCount: 0,
        };
        this.maintenanceBatches.set(requestId, record);

        // Schedule immediate non-blocking background settlement
        setTimeout(() => {
          this.settleOutboxBatch(requestId);
        }, 40);

        return { httpStatus: 202, receipt: { ...pendingReceipt } };
      }

      // Synchronous immediate execution (returns synced terminal receipt)
      const applied = this.applyDomainUpdates(domain, updates, operator, body.remark);
      const syncedReceipt: MaintenanceReceipt = {
        requestId,
        domain,
        stage: applied.error ? 'validation_failed' : 'synced',
        total: updates.length,
        written: applied.written,
        verified: applied.written,
        databaseCommitted: !applied.error,
        blocksSnapshot: false,
        error: applied.error ?? null,
        writeStartedAt: nowIso,
        failedItems: applied.failedItems,
        updatedAt: nowIso,
        timings: { writeMs: 24, readMs: 12, databaseMs: 6 },
      };
      this.maintenanceBatches.set(requestId, {
        receipt: syncedReceipt,
        payload: body,
        updates,
        injectFault,
        createdAt: nowIso,
        applyMode: 'sync',
        outboxTickCount: 1,
      });
      return { httpStatus: applied.error ? 400 : 200, receipt: { ...syncedReceipt } };
    });
  }

  private settleOutboxBatch(requestId: string): MaintenanceReceipt | null {
    const record = this.maintenanceBatches.get(requestId);
    if (!record) return null;
    if (record.receipt.stage !== 'outbox_pending') {
      return { ...record.receipt };
    }
    const nowIso = new Date().toISOString();
    if (record.injectFault === 'write_timeout') {
      record.receipt = {
        ...record.receipt,
        stage: 'outbox_failed',
        written: 0,
        verified: 0,
        databaseCommitted: true,
        blocksSnapshot: true,
        error: '模拟故障(write_timeout)：外部多维表镜像写入超时，PG 已保留待补偿批次，快照发布已门禁拦截。',
        failedItems: record.updates.map((u) => String(u.id ?? u.spu ?? u.sku ?? 'row')),
        updatedAt: nowIso,
        timings: { writeMs: 3000, readMs: 0, databaseMs: 6 },
      };
    } else if (record.injectFault === 'readback_mismatch') {
      record.receipt = {
        ...record.receipt,
        stage: 'outbox_failed',
        written: record.updates.length,
        verified: Math.max(0, record.updates.length - 1),
        databaseCommitted: true,
        blocksSnapshot: true,
        error: '模拟故障(readback_mismatch)：外部回读校验数与本地提交数不一致，已阻断快照发布待核对/重放。',
        failedItems: record.updates.slice(0, 1).map((u) => String(u.id ?? u.spu ?? u.sku ?? 'row')),
        updatedAt: nowIso,
        timings: { writeMs: 35, readMs: 22, databaseMs: 6 },
      };
    } else if (record.injectFault === 'echo_conflict') {
      record.receipt = {
        ...record.receipt,
        stage: 'outbox_failed',
        verified: 0,
        blocksSnapshot: true,
        error: '模拟故障(echo_conflict)：60 秒回显指纹窗口检测到并发覆写冲突。',
        updatedAt: nowIso,
      };
    } else {
      record.receipt = {
        ...record.receipt,
        stage: 'synced',
        written: record.updates.length,
        verified: record.updates.length,
        databaseCommitted: true,
        blocksSnapshot: false,
        error: null,
        failedItems: [],
        updatedAt: nowIso,
        timings: { writeMs: 28, readMs: 14, databaseMs: 6 },
      };
    }
    return { ...record.receipt };
  }

  getMaintenanceBatch(requestId: string): MaintenanceReceipt | null {
    const record = this.maintenanceBatches.get(requestId);
    if (!record) return null;
    if (record.receipt.stage === 'outbox_pending') {
      record.outboxTickCount += 1;
      if (record.outboxTickCount >= 1) {
        return this.settleOutboxBatch(requestId);
      }
    }
    return { ...record.receipt };
  }

  retryOrReconcileBatch(requestId: string, reconcile: boolean): MaintenanceReceipt | null {
    const record = this.maintenanceBatches.get(requestId);
    if (!record) return null;
    const nowIso = new Date().toISOString();
    if (record.injectFault === 'write_timeout') {
      this.applyDomainUpdates(record.receipt.domain, record.updates, 'Alex Chen', reconcile ? '人工核对平账' : 'Outbox重试补偿');
    }
    record.injectFault = 'none';
    record.receipt = {
      ...record.receipt,
      stage: 'synced',
      written: record.updates.length,
      verified: record.updates.length,
      databaseCommitted: true,
      blocksSnapshot: false,
      error: null,
      failedItems: [],
      updatedAt: nowIso,
      timings: { writeMs: 22, readMs: 11, databaseMs: 5 },
    };
    this.appendAudit({
      action: reconcile ? 'reconcile_maintenance_batch' : 'retry_maintenance_batch',
      actorId: 'Alex Chen',
      targetType: 'maintenance_batch',
      targetId: requestId,
      details: { domain: record.receipt.domain, resolved: true },
    });
    return { ...record.receipt };
  }

  discardBatch(requestId: string): MaintenanceReceipt | null {
    const record = this.maintenanceBatches.get(requestId);
    if (!record) return null;
    const nowIso = new Date().toISOString();
    record.receipt = {
      ...record.receipt,
      stage: 'discarded',
      blocksSnapshot: false,
      error: '该批次已放弃，不再阻塞快照发布',
      updatedAt: nowIso,
    };
    return { ...record.receipt };
  }

  // ---------------------------------------------------------------------------
  // Snapshot Generation (with Outbox blocksSnapshot 409 Gate)
  // ---------------------------------------------------------------------------

  generateSnapshot():
    | { ok: true; manifest: SnapshotManifest; row: SnapshotHistoryRow }
    | { ok: false; status: 409; body: Record<string, unknown> } {
    if (this.hasBlockingOutbox()) {
      const blockingBatches = this.collectPendingBlockingBatches();
      return {
        ok: false,
        status: 409,
        body: {
          code: 'SNAPSHOT_BLOCKED',
          message: `存在 ${blockingBatches.length} 个未解决的 Outbox 维护批次（blocksSnapshot=true），已安全阻断快照发布并保留上一可用版本 ${this.snapshot.manifest.version}。`,
          activeVersion: this.snapshot.manifest.version,
          blockingBatches,
        },
      };
    }

    this.snapshotSeq += 1;
    const nowIso = new Date().toISOString();
    const nextVersion = `opsgrid-${this.snapshot.manifest.snapshotDate}-v${this.snapshotSeq}@live`;
    const nextManifest: SnapshotManifest = {
      ...this.snapshot.manifest,
      version: nextVersion,
      activeVersion: nextVersion,
      latestVersion: nextVersion,
      generatedAt: nowIso,
      readyAt: nowIso,
      activeVersionUpdatedAt: nowIso,
      maintenanceFingerprint: `mnt-fp-${String(this.snapshotSeq).padStart(4, '0')}`,
    };

    const nextSnapshot: DailyInventorySnapshot = {
      ...this.snapshot,
      manifest: nextManifest,
      sheet: { ...this.snapshot.sheet, version: nextVersion, loadedAt: nowIso },
      configs: [...this.configs],
      decisionsV2: this.snapshot.decisionsV2
        ? { ...this.snapshot.decisionsV2, version: nextVersion }
        : undefined,
      fourCountryReplenishment: this.snapshot.fourCountryReplenishment
        ? { ...this.snapshot.fourCountryReplenishment, version: nextVersion }
        : undefined,
    };
    this.snapshot = nextSnapshot;
    this.pipeline = { ...this.pipeline, version: nextVersion };
    this.snapshotVersions.set(nextVersion, nextSnapshot);

    for (const r of this.historyRows) r.active = false;
    const newRow: SnapshotHistoryRow = {
      version: nextVersion,
      manifestVersion: nextVersion,
      snapshotDate: nextManifest.snapshotDate,
      status: 'ready',
      checksum: `sha256-${fnv1aHex(nextVersion)}`,
      generatedAt: nowIso,
      createdAt: nowIso,
      active: true,
    };
    this.historyRows.unshift(newRow);
    this.appendAudit({
      action: 'publish_snapshot',
      actorId: 'Alex Chen',
      targetType: 'snapshot',
      targetId: nextVersion,
      details: { version: nextVersion, skuCount: nextSnapshot.summary.skuCount },
    });
    return { ok: true, manifest: nextManifest, row: newRow };
  }

  // ---------------------------------------------------------------------------
  // History Base Dates & Base Sales Inventory Query
  // ---------------------------------------------------------------------------

  getHistoryBaseDates(limit = 90): HistoryBaseDatesResponse {
    const slice = this.historyRows.slice(0, limit);
    return {
      dates: slice.map((r) => ({
        storageVersion: r.version,
        manifestVersion: r.manifestVersion,
        snapshotDate: r.snapshotDate,
        archiveDate: r.snapshotDate,
        generatedAt: r.generatedAt,
        skuCount: this.snapshot.summary.skuCount,
        rowCount: this.snapshot.sheet.items.length,
        hasBaseRows: true,
        isActive: r.active,
      })),
      activeVersion: this.snapshot.manifest.version,
    };
  }

  queryHistoryBaseSales(params: Record<string, unknown>): HistoryBaseSalesResponse {
    const scope: BaseInventoryScope = normalizeBaseInventoryScope(String(params.scope ?? 'summary')) ?? 'summary';
    const baseOptions = this.getHistoryBaseDates(90).dates;
    const primaryOption = baseOptions.find(
      (d) =>
        (params.version && (d.storageVersion === params.version || d.manifestVersion === params.version)) ||
        (params.date && d.snapshotDate === params.date),
    ) ?? baseOptions[0];

    const compareOption =
      params.compareVersion || params.compareDate
        ? baseOptions.find(
            (d) =>
              (params.compareVersion && (d.storageVersion === params.compareVersion || d.manifestVersion === params.compareVersion)) ||
              (params.compareDate && d.snapshotDate === params.compareDate),
          ) ?? null
        : null;

    const extracted = extractBaseInventorySalesRows(this.snapshot.sheet.items);
    const primaryRows = extracted.rows.filter((r) => r.scope === scope);
    const compareRows = compareOption ? primaryRows : [];
    const compareMap = new Map(compareRows.map((r) => [r.sku, r]));
    const trendIdx = Math.max(0, baseOptions.findIndex((h) => h.storageVersion === compareOption?.storageVersion));
    const compareScale = compareOption ? Math.max(0.75, 1 - trendIdx * 0.015) : 1;

    const keyword = String(params.keyword ?? '').trim().toLowerCase();
    const spuFilter = String(params.spu ?? '').trim().toLowerCase();
    const skuFilter = String(params.sku ?? '').trim().toLowerCase();

    let combined: HistoryBaseSalesRowDto[] = primaryRows
      .filter((r) => {
        if (spuFilter && !r.spu.toLowerCase().includes(spuFilter)) return false;
        if (skuFilter && !r.sku.toLowerCase().includes(skuFilter)) return false;
        if (keyword && !`${r.sku} ${r.spu} ${r.color} ${r.category}`.toLowerCase().includes(keyword)) return false;
        return true;
      })
      .map((r) => {
        const cmp = compareMap.get(r.sku);
        const cAvail = cmp?.availableStock != null ? Math.round(cmp.availableStock * compareScale) : null;
        const cTotal = cmp?.totalInventory != null ? Math.round(cmp.totalInventory * compareScale) : null;
        const cYest = cmp?.salesYesterday != null ? Math.round(cmp.salesYesterday * compareScale) : null;
        const c7d = cmp?.sales7d != null ? Math.round(cmp.sales7d * compareScale) : null;
        const c30d = cmp?.sales30d != null ? Math.round(cmp.sales30d * compareScale) : null;
        const c90d = cmp?.sales90d != null ? Math.round(cmp.sales90d * compareScale) : null;
        const cPrice = cmp?.price30d ?? null;
        return {
          ...r,
          compareAvailableStock: cAvail,
          compareOverseasInTransit: cmp?.overseasInTransit ?? null,
          compareProductionInTransit: cmp?.productionInTransit ?? null,
          compareTotalInventory: cTotal,
          compareSalesYesterday: cYest,
          compareSales7d: c7d,
          compareSales30d: c30d,
          compareSales90d: c90d,
          comparePrice30d: cPrice,
          deltaAvailableStock: cAvail !== null && r.availableStock !== null ? r.availableStock - cAvail : null,
          deltaTotalInventory: cTotal !== null && r.totalInventory !== null ? r.totalInventory - cTotal : null,
          deltaSalesYesterday: cYest !== null && r.salesYesterday !== null ? r.salesYesterday - cYest : null,
          deltaSales7d: c7d !== null && r.sales7d !== null ? r.sales7d - c7d : null,
          deltaSales30d: c30d !== null && r.sales30d !== null ? r.sales30d - c30d : null,
          deltaSales90d: c90d !== null && r.sales90d !== null ? r.sales90d - c90d : null,
          deltaPrice30d: cPrice !== null && r.price30d !== null ? Number((r.price30d - cPrice).toFixed(2)) : null,
          presenceStatus: compareOption ? (cmp ? 'both' : 'primary_only') : 'primary_only',
        };
      });

    const sortBy = normalizeBaseHistorySortField(params.sortBy ? String(params.sortBy) : undefined);
    const sortDir = params.sortDir === 'asc' ? 1 : -1;
    if (sortBy) {
      combined = combined.sort((a, b) => {
        if (sortBy === 'sku' || sortBy === 'spu') {
          return a[sortBy].localeCompare(b[sortBy]) * sortDir;
        }
        return (Number(a[sortBy] ?? 0) - Number(b[sortBy] ?? 0)) * sortDir;
      });
    }

    const offset = Math.max(0, Number(params.offset ?? 0));
    const limit = params.export === 'true' || params.export === true
      ? combined.length
      : Math.min(200, Math.max(1, Number(params.limit ?? 50)));
    const paged = combined.slice(offset, offset + limit);

    const sumNum = (selector: (r: HistoryBaseSalesRowDto) => number | null) =>
      combined.reduce((acc, r) => acc + (selector(r) ?? 0), 0);

    return {
      snapshot: primaryOption,
      compareSnapshot: compareOption,
      source: 'base_table',
      scope,
      scopeLabel: BASE_INVENTORY_SCOPE_LABELS[scope],
      summary: {
        matchedSkus: combined.length,
        primaryMatchedSkus: combined.length,
        compareMatchedSkus: compareOption ? combined.length : 0,
        availableStock: sumNum((r) => r.availableStock),
        overseasInTransit: sumNum((r) => r.overseasInTransit),
        productionInTransit: sumNum((r) => r.productionInTransit),
        totalInventory: sumNum((r) => r.totalInventory),
        salesYesterday: sumNum((r) => r.salesYesterday),
        sales7d: sumNum((r) => r.sales7d),
        sales30d: sumNum((r) => r.sales30d),
        sales90d: sumNum((r) => r.sales90d),
        compareAvailableStock: compareOption ? sumNum((r) => r.compareAvailableStock) : null,
        compareTotalInventory: compareOption ? sumNum((r) => r.compareTotalInventory) : null,
        compareSalesYesterday: compareOption ? sumNum((r) => r.compareSalesYesterday) : null,
        compareSales7d: compareOption ? sumNum((r) => r.compareSales7d) : null,
        compareSales30d: compareOption ? sumNum((r) => r.compareSales30d) : null,
        deltaAvailableStock: compareOption ? sumNum((r) => r.deltaAvailableStock) : null,
        deltaTotalInventory: compareOption ? sumNum((r) => r.deltaTotalInventory) : null,
        deltaSalesYesterday: compareOption ? sumNum((r) => r.deltaSalesYesterday) : null,
        deltaSales7d: compareOption ? sumNum((r) => r.deltaSales7d) : null,
        deltaSales30d: compareOption ? sumNum((r) => r.deltaSales30d) : null,
      },
      totalMatched: combined.length,
      offset,
      limit,
      hasMore: offset + paged.length < combined.length,
      items: paged,
    };
  }

  backfillHistoryBaseSales(limit = 50): BackfillBaseInventoryHistoryResult {
    const count = Math.min(limit, this.historyRows.length);
    return {
      scannedSnapshots: count,
      backfilledSnapshots: 0,
      skippedSnapshots: count,
      failedSnapshots: 0,
      remainingSnapshots: 0,
      processed: [],
    };
  }

  // ---------------------------------------------------------------------------
  // Delivery Tracking Query Engine
  // ---------------------------------------------------------------------------

  queryDeliveryTrackingPage(params: {
    version?: string;
    query: DeliveryTrackingQuery;
    offset?: number;
  }): DeliveryTrackingPageDto {
    const dt = this.base.deliveryTracking;
    const allRows = dt.rows;
    const scopedRows = selectDeliveryTrackingScope(allRows, params.query, false);
    const baseRows = selectDeliveryTrackingScope(allRows, params.query, true);
    const grouped = sortDeliveryTrackingGroups(
      groupDeliveryTrackingRows(scopedRows, params.query.view),
      params.query.sort,
    );
    const baseGroupedMap = new Map(
      groupDeliveryTrackingRows(baseRows, params.query.view).map((g) => [g.key, g]),
    );
    const offset = Math.max(0, Number(params.offset ?? 0));
    const slice = grouped.slice(offset, offset + DELIVERY_TRACKING_GROUP_PAGE_SIZE);

    return {
      version: params.version || this.snapshot.manifest.version,
      totalGroups: grouped.length,
      groups: slice.map((g) => {
        const baseG = baseGroupedMap.get(g.key);
        return {
          header: summarizeDeliveryTrackingGroup(g, params.query.view),
          ...(baseG ? { baseHeader: summarizeDeliveryTrackingGroup(baseG, params.query.view) } : {}),
        };
      }),
      population: summarizeDeliveryTrackingPopulation(allRows),
      scope: summarizeDeliveryTrackingScope(scopedRows, baseRows),
    };
  }

  queryDeliveryTrackingRows(params: {
    version?: string;
    query: DeliveryTrackingQuery;
    kind: string;
    key?: string;
    base?: boolean;
    includeSummary?: boolean;
  }): DeliveryTrackingRowsDto {
    const dt = this.base.deliveryTracking;
    const scopedRows = selectDeliveryTrackingScope(dt.rows, params.query, Boolean(params.base));
    let rows = scopedRows;
    if (params.kind === 'group' && params.key) {
      const match = groupDeliveryTrackingRows(scopedRows, params.query.view).find((g) => g.key === params.key);
      rows = match?.rows ?? [];
    } else if (params.kind === 'sku' && params.key) {
      const upperKey = params.key.trim().toUpperCase();
      rows = dt.rows.filter((r) => r.sku.toUpperCase() === upperKey);
    }
    return {
      version: params.version || this.snapshot.manifest.version,
      rows,
      ...(params.includeSummary ? { purchaseSummary: dt.purchaseSummary } : {}),
    };
  }

  // ---------------------------------------------------------------------------
  // Cloud Target Sync, New Product Auto Positioning, Color Review & Push Preview
  // ---------------------------------------------------------------------------

  runTargetCloudSync(dryRun: boolean): TargetCloudSyncResult {
    const annotatedCsv = [
      '月度销售目标在线协同表',
      '款号,站点,2027-01,2027-02,客价,备注',
      ',,目标,目标,,',
      'AST101,泰国,1080,1150,149,春季跑鞋增量上修',
      'AST102,菲律宾,760,810,138,热卖补齐目标',
      'AST105,马来西亚,520,560,159,新款推广增量',
    ].join('\n');
    const parsed = parseAnnotatedCsvSheet({ annotatedCsv });
    const plan = planOneWayPull(parsed, this.targets);
    if (!dryRun && plan.changes.length > 0) {
      const updates = plan.changes.map((d) => ({
        spu: d.spu,
        country: d.country,
        month: d.month,
        targetSales: d.newTargetSales,
        customerPrice: d.customerPrice,
        remark: d.remark,
      }));
      this.applyDomainUpdates('target', updates, 'Alex Chen', '云端目标表同步覆盖');
      this.targetLastCloudSync = {
        batchId: `tsync_${Date.now()}`,
        executedAt: new Date().toISOString(),
        operator: 'Alex Chen',
        createdCount: plan.created,
        updatedCount: plan.updated,
        unchangedCount: plan.unchanged,
        appliedCount: updates.length,
      };
    }
    const sourceUrl = buildTargetSpreadsheetUrl('demo-target-spreadsheet-token', 'demo-sheet-01');
    return {
      ok: true,
      dryRun,
      applied: !dryRun,
      code: 'OK',
      message: dryRun
        ? `干跑预览完成：发现 ${plan.changes.length} 条可拉取目标变更`
        : `云端目标同步成功：已应用 ${plan.changes.length} 条月度目标`,
      appName: 'OpsGrid Showcase',
      sourceUrl,
      summary: {
        spreadsheetToken: 'demo-target-spreadsheet-token',
        sheetId: 'demo-sheet-01',
        sheetTitle: '月度销售目标表',
        sourceUrl,
        dataRowCount: parsed.dataRowCount,
        monthCount: parsed.months.length,
        months: parsed.months,
        validEntryCount: parsed.entries.size,
        skippedRows: parsed.skippedRows,
        createdCount: plan.created,
        updatedCount: plan.updated,
        unchangedCount: plan.unchanged,
        changeCount: plan.changes.length,
        batchCount: 1,
      },
      diffs: plan.changes,
      appliedCount: dryRun ? 0 : plan.changes.length,
      requestIds: dryRun ? [] : [`req_tsync_${Date.now()}`],
      lastRun: this.targetLastCloudSync,
    };
  }

  runNewProductAutoPositioning(dryRun: boolean) {
    const existingStylePositions = this.styleLocations.map((row) => ({
      id: row.id,
      baseRecordId: row.baseRecordId,
      styleCode: row.spu ?? '',
      color: row.color,
      appSku: row.sku,
      size: row.size,
      category: row.category,
      productStatus: row.productStatus,
      thaiStylePos: row.thailandSpu,
      thaiProductPos: row.thailandSku,
      philippineStylePos: row.philippinesSpu,
      philippineProductPos: row.philippinesSku,
      indonesiaStylePos: row.indonesiaSpu,
      indonesiaProductPositioning: row.indonesiaSku,
      malayStylePositioning: row.malaysiaSpu,
      malayProductPositioning: row.malaysiaSku,
    }));
    const existingAllocations = this.colorRatios.map((r) => ({
      id: r.id,
      baseRecordId: r.baseRecordId,
      appAllocationKey: `${r.spu}|${r.color}`,
      spu: r.spu,
      color: r.color,
      thaiConfirmedRatio: r.country === '泰国' ? r.confirmedRatio : undefined,
      philippineConfirmedRatio: r.country === '菲律宾' ? r.confirmedRatio : undefined,
      indonesiaConfirmedRatio: r.country === '印度尼西亚' ? r.confirmedRatio : undefined,
      malayConfirmedRatio: r.country === '马来西亚' ? r.confirmedRatio : undefined,
    }));
    const plan = planNewProductAutoPositioning({
      orders: this.base.newProductOrders,
      existingStylePositions,
      existingAllocations,
    });
    const nowIso = new Date().toISOString();
    const applied = {
      styleUpdated: dryRun ? 0 : plan.stylePositionActions.length,
      styleCreated: 0,
      allocationUpdated: dryRun ? 0 : plan.allocationRatioActions.length,
      allocationCreated: 0,
      bitableGuardedSkips: 0,
    };
    if (!dryRun) {
      this.autoPositionLastRun = {
        batchId: `ap_${Date.now()}`,
        executedAt: nowIso,
        operator: 'Alex Chen',
        stylePositionCount: plan.summary.stylePositionCount,
        colorRetentionCount: plan.summary.colorRetentionCount,
        allocationRatioCount: plan.summary.allocationRatioCount,
        styleRowsApplied: applied.styleUpdated,
        allocationRowsApplied: applied.allocationUpdated,
      };
    }
    return {
      dryRun,
      batchId: this.autoPositionLastRun?.batchId ?? `ap_preview_${Date.now()}`,
      executedAt: nowIso,
      operator: 'Alex Chen',
      plan,
      applied,
      lastRun: this.autoPositionLastRun,
    };
  }

  buildColorReviewBundle(params: { country?: string; baselineCycle?: string } = {}) {
    const cycle = '2026-12-05';
    const batchId = 'sales_batch_20261205';
    const countryFilter = params.country ? normalizeDecisionCountry(params.country)?.name : null;
    const rule = resolveColorReviewRule({
      thresholdFewColors: this.colorReviewConfig.thresholdFewColors ?? 10,
      thresholdManyColors: this.colorReviewConfig.thresholdManyColors ?? 5,
      scheduleDays: this.colorReviewConfig.scheduleDays ?? [5, 20],
    });

    const colorCountBySpu = new Map<string, number>();
    for (const r of this.colorRatios) {
      if (r.country === '泰国') {
        colorCountBySpu.set(r.spu, (colorCountBySpu.get(r.spu) ?? 0) + 1);
      }
    }

    const items = this.colorRatios
      .filter((r) => !countryFilter || r.country === countryFilter)
      .map((r) => {
        const cDef = normalizeDecisionCountry(r.country);
        const colorCount = colorCountBySpu.get(r.spu) ?? 2;
        const divergence30d =
          r.confirmedRatio !== null && r.suggestedRatio !== null
            ? Number((r.confirmedRatio - r.suggestedRatio).toFixed(4))
            : null;
        const isAnomaly = isColorReviewAnomaly(
          {
            country: r.country,
            countryCode: cDef?.code,
            spu: r.spu,
            color: r.color,
            colorCount,
            confirmedRatio: r.confirmedRatio,
            suggestedRatio: r.suggestedRatio,
            divergence30d,
          },
          rule,
        );
        return {
          id: r.id,
          country: r.country,
          countryCode: cDef?.code,
          spu: r.spu,
          color: r.color,
          colorCount,
          confirmedRatio: r.confirmedRatio,
          suggestedRatio: r.suggestedRatio,
          suggestedRatio30d: r.suggestedRatio30d,
          suggestedRatio90d: r.suggestedRatio90d,
          divergence30d,
          needsReview: isAnomaly,
          isAnomaly,
          status: isAnomaly ? 'anomaly_up' : 'normal',
          reviewRequired: isAnomaly,
          reviewStatus: isAnomaly ? 'anomaly_up' : 'normal',
          reason: isAnomaly ? '30日比例偏差超阈值' : null,
        };
      });

    return {
      suggestions: items,
      flags: items.filter((i) => i.reviewRequired),
      sourceBatch: { batchId, businessDate: '2026-12-05', generatedAt: '2026-12-05T09:00:00.000Z' },
      generatedAt: '2026-12-05T09:00:00.000Z',
      cycle,
      baselineCycle: params.baselineCycle || '2026-11-20',
      availableCycles: ['2026-12-05', '2026-11-20', '2026-11-05'],
      batchId,
      businessDate: '2026-12-05',
      cycleState: {
        currentCycle: cycle,
        latestBatchId: batchId,
        cycleStatus: 'ready',
      },
    };
  }

  buildColorReviewImagePreview(params: {
    threshold?: number;
    thresholdFewColors?: number;
    thresholdManyColors?: number;
  }): ColorReviewImagePreview {
    const rule = resolveColorReviewRule({
      thresholdFewColors: params.thresholdFewColors ?? params.threshold ?? this.colorReviewConfig.thresholdFewColors ?? 10,
      thresholdManyColors: params.thresholdManyColors ?? this.colorReviewConfig.thresholdManyColors ?? 5,
      scheduleDays: this.colorReviewConfig.scheduleDays ?? [5, 20],
    });
    const bundle = this.buildColorReviewBundle();
    const cycle = bundle.cycle || '2026-12-05';
    const batchId = bundle.batchId || 'sales_batch_20261205';

    const countryBuckets = new Map<DecisionCountryCode, {
      country: string;
      spus: Set<string>;
      items: Array<{ spu: string; divergencePct: number }>;
    }>();
    for (const item of bundle.suggestions) {
      if (!item.isAnomaly || !item.countryCode) continue;
      const bucket = countryBuckets.get(item.countryCode) ?? {
        country: item.country,
        spus: new Set<string>(),
        items: [],
      };
      bucket.spus.add(item.spu);
      bucket.items.push({
        spu: item.spu,
        divergencePct: (item.divergence30d ?? 0) * 100,
      });
      countryBuckets.set(item.countryCode, bucket);
    }

    const countries: ColorReviewImagePreview['countries'] = [];
    const allImages: string[] = [];

    for (const cDef of DAILY_INVENTORY_COUNTRIES) {
      const bucket = countryBuckets.get(cDef.code);
      if (!bucket || bucket.items.length === 0) continue;
      const png = renderColorReviewCountrySummaryPng({
        countryCode: cDef.code,
        cycle,
        anomalyCount: bucket.items.length,
        spuCount: bucket.spus.size,
        topStyles: bucket.items,
      });
      const dataUrl = pngToDataUrl(png);
      allImages.push(dataUrl);
      const scopedCtx = buildColorReviewTemplateContext(
        cycle,
        batchId,
        bundle.suggestions.filter((s) => s.countryCode === cDef.code),
        rule,
      );
      countries.push({
        country: cDef.name,
        countryCode: cDef.code,
        spuCount: bucket.spus.size,
        itemCount: bucket.items.length,
        images: [dataUrl],
        context: scopedCtx,
      });
    }

    const filterData: ColorReviewImageData = {
      cycle,
      batchId,
      divergenceThreshold: rule.divergenceThreshold,
      divergenceThresholdMany: rule.thresholdManyColors,
      totalItems: bundle.suggestions.length,
      anomalyCount: bundle.flags.length,
      anomalySpuCount: new Set(bundle.flags.map((f) => f.spu)).size,
      countryStats: countries.map((c) => ({
        country: c.country,
        countryCode: c.countryCode,
        spuCount: c.spuCount,
        itemCount: c.itemCount,
      })),
      items: bundle.flags.map((f) => ({
        country: f.country,
        countryCode: f.countryCode,
        spu: f.spu,
        color: f.color,
        currentSales30d: 180,
        baselineSales30d: 120,
        deltaRatio: 0.5,
        suggestedRatio: f.suggestedRatio,
        suggestedRatio90d: f.suggestedRatio90d,
        confirmedRatio: f.confirmedRatio,
        divergence30d: f.divergence30d,
        colorCount: f.colorCount,
        isAnomaly: true,
        needsReview: true,
      })),
    };
    filterColorReviewImageDataByCountry(filterData, 'TH');

    return {
      images: allImages,
      context: buildColorReviewTemplateContext(cycle, batchId, bundle.suggestions, rule),
      cycle,
      batchId,
      anomalyCount: bundle.flags.length,
      countries,
    };
  }

  buildPushSummaryPngBytes(): Uint8Array {
    const s = this.snapshot.summary;
    const cs = this.snapshot.countryStats;
    return renderPushSummaryPreviewPng({
      snapshotDate: s.snapshotDate,
      version: this.snapshot.manifest.version,
      totalInventory: s.totalInventory,
      totalAvailable: s.totalAvailable,
      allocatedInTransit: s.allocatedInTransit,
      productionInTransit: s.productionInTransit,
      sales30d: s.sales30d,
      riskSkuCount: s.riskSkuCount,
      countries: [
        { code: 'TH', inventory: cs.thailandAvailable + cs.thailandInTransit, sales30d: cs.thailandSales30d },
        { code: 'PH', inventory: cs.philippinesAvailable + cs.philippinesInTransit, sales30d: cs.philippinesSales30d },
        { code: 'ID', inventory: cs.indonesiaAvailable + cs.indonesiaInTransit, sales30d: cs.indonesiaSales30d },
        { code: 'MY', inventory: cs.malaysiaAvailable + cs.malaysiaInTransit, sales30d: cs.malaysiaSales30d },
        { code: 'VN', inventory: (cs.vietnamAvailable ?? 0) + (cs.vietnamInTransit ?? 0), sales30d: cs.vietnamSales30d ?? 0 },
      ],
    });
  }

  buildPushPreview(body: { templateType?: string; template?: string }) {
    const s = this.snapshot.summary;
    const cs = this.snapshot.countryStats;
    const previewPng = pngToDataUrl(this.buildPushSummaryPngBytes());
    return {
      templateType: body.templateType === 'text' ? 'text' : body.templateType === 'card' ? 'card' : 'image',
      content: (body.template || '今日五站点总库存 {{totalInventory}} 双，近30天销量 {{sales30d}} 双，待关注风险 SKU {{riskSkuCount}} 个。')
        .replace(/\{\{totalInventory\}\}/g, String(s.totalInventory))
        .replace(/\{\{sales30d\}\}/g, String(s.sales30d))
        .replace(/\{\{riskSkuCount\}\}/g, String(s.riskSkuCount))
        .replace(/\{\{reorderSkuCount\}\}/g, String(s.reorderSkuCount))
        .replace(/\{\{thailandAvailable\}\}/g, String(cs.thailandAvailable))
        .replace(/\{\{thailandSales30d\}\}/g, String(cs.thailandSales30d)),
      imageData: {
        date: s.snapshotDate,
        snapshotDate: s.snapshotDate,
        version: this.snapshot.manifest.version,
        generatedAt: this.snapshot.manifest.generatedAt,
        totalInventory: s.totalInventory,
        totalAvailable: s.totalAvailable,
        allocatedInTransit: s.allocatedInTransit,
        productionInTransit: s.productionInTransit,
        sales30d: s.sales30d,
        sales7d: s.sales7d,
        availableStockSalesRatio: s.availableStockSalesRatio,
        riskSkuCount: s.riskSkuCount,
        reorderSkuCount: s.reorderSkuCount,
        slowMovingSkuCount: s.slowMovingSkuCount,
        totalCost: s.totalCost,
        availableInventoryValue: s.availableInventoryValue,
        totalInventoryValue: Math.round(s.totalInventory * s.avgCost),
        totalReorderQuantity: s.totalOrderStock,
        reorderBudget: Math.round(s.totalOrderStock * s.avgCost),
        previewImage: previewPng,
        countries: [
          { name: '泰国', inventory: cs.thailandAvailable, inTransit: cs.thailandInTransit, production: cs.thailandProduction, sales30d: cs.thailandSales30d, sales7d: cs.thailandSales7d, ratio: Number((cs.thailandAvailable / Math.max(1, cs.thailandSales30d)).toFixed(2)) },
          { name: '菲律宾', inventory: cs.philippinesAvailable, inTransit: cs.philippinesInTransit, production: cs.philippinesProduction, sales30d: cs.philippinesSales30d, sales7d: cs.philippinesSales7d, ratio: Number((cs.philippinesAvailable / Math.max(1, cs.philippinesSales30d)).toFixed(2)) },
          { name: '印度尼西亚', inventory: cs.indonesiaAvailable, inTransit: cs.indonesiaInTransit, production: cs.indonesiaProduction, sales30d: cs.indonesiaSales30d, sales7d: cs.indonesiaSales7d, ratio: Number((cs.indonesiaAvailable / Math.max(1, cs.indonesiaSales30d)).toFixed(2)) },
          { name: '马来西亚', inventory: cs.malaysiaAvailable, inTransit: cs.malaysiaInTransit, production: cs.malaysiaProduction, sales30d: cs.malaysiaSales30d, sales7d: cs.malaysiaSales7d, ratio: Number((cs.malaysiaAvailable / Math.max(1, cs.malaysiaSales30d)).toFixed(2)) },
        ],
        risks: this.snapshot.riskSkus.slice(0, 6).map((r) => ({
          sku: r.skuCode || '',
          label: `${r.appSpu || ''} · ${r.color || ''}`,
          inventory: Number(r.totalAvailableStock || 0),
          sales30d: Number(r.sales30d || 0),
          riskLevel: r.riskLevel,
        })),
        snapshotLink: 'https://example.invalid/app/demo/home',
      },
    };
  }

  simulatePushDelivery(destinations: Array<{ type: 'user' | 'group'; id: string; name?: string }>): BusinessNotificationResult {
    const validTargets =
      destinations.length > 0
        ? destinations
        : [{ type: 'group' as const, id: 'bot:default', name: '每日库销群机器人' }];
    return {
      idempotencyKey: `push_sim_${Date.now()}`,
      status: 'sent',
      successCount: validTargets.length,
      failureCount: 0,
      deliveries: validTargets.map((dest, idx) => ({
        destination: dest,
        success: true,
        channel: dest.id.startsWith('bot:') ? 'webhook_bot' : dest.type === 'user' ? 'plugin_user' : 'plugin_group',
        state: 'sent',
        attemptStartedAt: new Date().toISOString(),
        messageId: `msg_demo_${Date.now()}_${idx + 1}`,
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // Approval Workflows, Requests & Config Changes
  // ---------------------------------------------------------------------------

  createConfigChange(input: SubmitInventoryConfigChangeInput): SubmitInventoryConfigChangeResult {
    const nowIso = new Date().toISOString();
    const id = `chg_${Date.now()}_${this.configChanges.length + 1}`;
    const isStaged = Boolean(input.staged);
    const updates = Array.isArray(input.updates) ? input.updates : [];
    const change: InventoryConfigChange = {
      id,
      domain: input.domain as InventoryConfigChangeDomain,
      status: isStaged ? 'collecting' : 'pending',
      title: `${input.domain} 配置变更（${updates.length} 项）`,
      requester: 'ou_demo_admin_01',
      requesterName: 'Alex Chen',
      remark: input.remark ?? null,
      changeCount: updates.length,
      contentHash: fnv1aHex(stableCanonicalJson(updates)),
      approvalRequestId: null,
      approvalStatus: isStaged ? null : 'pending',
      appliedAt: null,
      error: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      updates: [...updates],
    };
    if (!isStaged) {
      const apr = this.createApprovalRequest({
        workflowId: 'wf_config_change',
        title: change.title,
        formData: {
          domain: change.domain,
          changeCount: updates.length,
          contentHash: change.contentHash ?? '',
          requester: 'Alex Chen',
        },
      });
      change.approvalRequestId = apr.id;
    }
    this.configChanges.unshift(change);
    return { mode: isStaged ? 'collecting' : 'pending', change };
  }

  createApprovalRequest(input: CreateInventoryApprovalRequestInput): InventoryApprovalRequest {
    const nowIso = new Date().toISOString();
    const wf = this.workflows.find((w) => w.id === input.workflowId) ?? this.workflows[0];
    const req: InventoryApprovalRequest = {
      id: `apr_${Date.now()}_${this.approvalRequests.length + 1}`,
      workflowId: wf.id,
      workflowVersion: wf.version,
      title: input.title,
      requester: 'ou_demo_admin_01',
      requesterName: 'Alex Chen',
      formData: input.formData,
      status: 'pending',
      currentStep: 0,
      submittedAt: nowIso,
      completedAt: null,
      notificationError: null,
      workflowSteps: wf.steps,
      notificationDestinations: wf.notificationDestinations,
      actions: [
        {
          id: `act_${Date.now()}`,
          stepIndex: 0,
          action: 'submit',
          comment: '提交配置变更审批单',
          actor: 'ou_demo_admin_01',
          actorName: 'Alex Chen',
          actedAt: nowIso,
        },
      ],
    };
    this.approvalRequests.unshift(req);
    return req;
  }

  actOnApprovalRequest(id: string, action: 'approve' | 'reject', comment?: string): InventoryApprovalRequest | null {
    const req = this.approvalRequests.find((r) => r.id === id);
    if (!req) return null;
    const nowIso = new Date().toISOString();
    req.status = action === 'approve' ? 'approved' : 'rejected';
    req.completedAt = nowIso;
    req.actions = [
      ...(req.actions ?? []),
      {
        id: `act_${Date.now()}`,
        stepIndex: req.currentStep,
        action,
        comment: comment ?? (action === 'approve' ? '审批通过并自动落库' : '已驳回'),
        actor: 'ou_demo_admin_01',
        actorName: 'Alex Chen',
        actedAt: nowIso,
      },
    ];
    const linkedChange = this.configChanges.find((c) => c.approvalRequestId === id);
    if (linkedChange) {
      if (action === 'approve') {
        this.applyDomainUpdates(
          linkedChange.domain as MaintenanceDomain,
          linkedChange.updates as unknown as Array<Record<string, unknown>>,
          'Alex Chen',
          linkedChange.remark ?? '审批通过自动落库',
        );
        linkedChange.status = 'applied';
        linkedChange.approvalStatus = 'approved';
        linkedChange.appliedAt = nowIso;
      } else {
        linkedChange.status = 'rejected';
        linkedChange.approvalStatus = 'rejected';
      }
      linkedChange.updatedAt = nowIso;
    }
    return req;
  }

  // ---------------------------------------------------------------------------
  // Webhook Bot & Access Directory Helpers
  // ---------------------------------------------------------------------------

  searchAccessDirectory(q: string): SearchEntityResult {
    const clean = q.trim().toLowerCase();
    const pool = [
      { id: 'ou_demo_admin_01', name: 'Alex Chen', avatar: null, email: 'alex.chen@example.invalid', department: '供应链运营中心' },
      { id: 'ou_demo_op_02', name: 'Maya Lin', avatar: null, email: 'maya.lin@example.invalid', department: '东南亚商品企划组' },
      { id: 'ou_demo_mnt_03', name: 'Liam Wu', avatar: null, email: 'liam.wu@example.invalid', department: '商品主数据团队' },
      { id: 'ou_demo_reader_04', name: 'Demo Guest', avatar: null, email: 'guest@example.invalid', department: '财务审计部' },
      { id: 'ou_demo_planner_05', name: 'Chloe Zhou', avatar: null, email: 'chloe.zhou@example.invalid', department: '工厂排程组' },
    ];
    const depts = [
      { id: 'dept_ops', name: '供应链运营中心' },
      { id: 'dept_plan', name: '东南亚商品企划组' },
    ];
    const chats = [
      { id: 'oc_demo_ops', name: '每日库销核心运营群', avatar: null, userCount: 28 },
      { id: 'oc_demo_th', name: '泰国站履约群', avatar: null, userCount: 16 },
    ];
    return {
      users: pool.filter((u) => !clean || `${u.name} ${u.email} ${u.department}`.toLowerCase().includes(clean)),
      departments: depts.filter((d) => !clean || d.name.toLowerCase().includes(clean)),
      chats: chats.filter((c) => !clean || c.name.toLowerCase().includes(clean)),
    };
  }

  addRoleMembers(roleId: string, input: AddRoleMembersInput): InventoryRoleMemberGroup | null {
    const grp = this.roleGroups.find((g) => g.roleId === roleId);
    if (!grp) return null;
    const directory = this.searchAccessDirectory('');
    for (const uid of input.userIds ?? []) {
      if (!grp.members.some((m) => m.userId === uid)) {
        const found = directory.users.find((u) => u.id === uid);
        grp.members.push({
          userId: uid,
          name: found?.name ?? uid,
          avatar: null,
          email: found?.email ?? null,
          department: found?.department ?? null,
        });
      }
    }
    for (const did of input.departmentIds ?? []) {
      if (!grp.departments.some((d) => d.id === did)) {
        const found = directory.departments.find((d) => d.id === did);
        grp.departments.push({ id: did, name: found?.name ?? did });
      }
    }
    for (const cid of input.chatIds ?? []) {
      if (!grp.groupChats.some((c) => c.chatId === cid)) {
        const found = directory.chats.find((c) => c.id === cid);
        grp.groupChats.push({ chatId: cid, name: found?.name ?? cid, avatar: null });
      }
    }
    if (input.isContainsAdmin !== undefined) grp.hasAppDeveloper = input.isContainsAdmin;
    return grp;
  }

  removeRoleMember(roleId: string, input: RemoveRoleMemberInput): InventoryRoleMemberGroup | null {
    const grp = this.roleGroups.find((g) => g.roleId === roleId);
    if (!grp) return null;
    const targetId = input.id || input.userId;
    if (input.type === 'department') {
      grp.departments = grp.departments.filter((d) => d.id !== targetId);
    } else if (input.type === 'chat') {
      grp.groupChats = grp.groupChats.filter((c) => c.chatId !== targetId);
    } else if (input.type === 'developer') {
      grp.hasAppDeveloper = false;
    } else {
      grp.members = grp.members.filter((m) => m.userId !== targetId);
    }
    return grp;
  }

  upsertWebhookBot(input: SaveFeishuRobotInput): FeishuRobotSummary {
    const rawId = (input.id || `bot_${Date.now().toString(36)}`).replace(/^bot:/, '').trim();
    const id = `bot:${rawId}`;
    const nowIso = new Date().toISOString();
    const existing = this.webhookBots.find((b) => b.id === id || b.rawId === rawId);
    if (existing) {
      existing.name = input.name || existing.name;
      if (input.webhookUrl) {
        existing.urlMasked = maskWebhookUrl(input.webhookUrl);
        existing.webhookUrlMaskedInternal = existing.urlMasked;
      }
      if (input.secret) existing.hasSecret = true;
      if (input.enabled !== undefined) existing.enabled = input.enabled;
      if (input.description !== undefined) existing.description = input.description;
      if (input.isDefault) {
        for (const b of this.webhookBots) b.isDefault = b.id === id;
      }
      existing.updatedAt = nowIso;
      return existing;
    }
    const isDefault = Boolean(input.isDefault) || this.webhookBots.length === 0;
    if (isDefault) {
      for (const b of this.webhookBots) b.isDefault = false;
    }
    const created: InternalWebhookBotRecord = {
      id,
      rawId,
      name: input.name,
      isEnv: false,
      hasSecret: Boolean(input.secret),
      enabled: input.enabled !== false,
      isDefault,
      urlMasked: maskWebhookUrl(input.webhookUrl || 'https://hooks.example.invalid/bot/v2/hook/custom_demo'),
      webhookUrlMaskedInternal: maskWebhookUrl(input.webhookUrl || 'https://hooks.example.invalid/bot/v2/hook/custom_demo'),
      description: input.description || '',
      updatedAt: nowIso,
    };
    this.webhookBots.push(created);
    return created;
  }

  updateScheduleConfig(input: Partial<SyncScheduleConfig>): SyncScheduleConfig {
    this.scheduleConfig = {
      ...this.scheduleConfig,
      ...input,
      updatedAt: new Date().toISOString(),
      updatedBy: 'Alex Chen',
    };
    this.snapshot = {
      ...this.snapshot,
      manifest: {
        ...this.snapshot.manifest,
        scheduleConfig: this.scheduleConfig,
        nextSyncAt: calculateNextSyncProbeTime(this.scheduleConfig),
      },
    };
    return this.scheduleConfig;
  }

  updateWorkflow(id: string, input: UpdateInventoryApprovalWorkflowInput): InventoryApprovalWorkflow | null {
    const wf = this.workflows.find((w) => w.id === id);
    if (!wf) return null;
    wf.name = input.name;
    wf.description = input.description;
    wf.enabled = input.enabled;
    wf.steps = input.steps;
    wf.formSchema = input.formSchema;
    wf.notificationDestinations = input.notificationDestinations;
    wf.notifyApprovers = input.notifyApprovers;
    wf.version += 1;
    wf.updatedAt = new Date().toISOString();
    return wf;
  }

  getDefaultAccessSnapshot() {
    const roles: InventoryRole[] = ['inventory_admin', 'inventory_operator', 'inventory_maintainer'];
    return {
      authenticated: true,
      userId: 'ou_demo_admin_01',
      userName: 'Alex Chen (Demo Admin)',
      role: 'inventory_admin' as InventoryRole,
      canRead: true,
      canManage: true,
      roles,
      tenantId: 'tenant_opsgrid_demo',
      appId: 'opsgrid_workbench',
      roleManageUrl: null,
    };
  }
}
