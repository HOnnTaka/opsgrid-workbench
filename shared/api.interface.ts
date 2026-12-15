import type { CountrySizeCurvePreset, SizeCategoryType } from './size-curve-constants';
import type { CalculationConfigSyncStatus } from './calculation-config';
import type {
  Table4InTransitItem,
  Table5APurchaseSummaryItem,
  Table5BPurchaseDetailItem,
} from './daily-inventory-v3-assembler';
import {
  DAILY_INVENTORY_DECISION_CONTRACT_VERSION,
  type DecisionSourceKeyV2,
  type DecisionDataQualityAuditV2,
  type DecisionRowV2,
} from './daily-inventory-v2';

/* 前后端共享的类型写在这里 */

export interface UpdateDailyInventoryConfigInput {
  expectedVersion?: string;
  value?: number | null;
  textValue?: string | null;
  enabled?: boolean | null;
  remark?: string | null;
}

export interface UpdateDailyInventoryConfigsInput {
  requestId?: string;
  updates: Array<{
    id: string;
    expectedVersion?: string;
    input: UpdateDailyInventoryConfigInput;
  }>;
}

export interface SkuAllocationUpdateItem {
  id?: string;
  baseRecordId?: string | null;
  skuCode: string;
  spu?: string | null;
  country: string;
  ratio: number | null;
  remark?: string | null;
  oldRatio?: number | null;
}

export interface UpdateDailyInventoryAllocationsInput {
  updates: SkuAllocationUpdateItem[];
  actorId?: string;
  batchId?: string;
  remark?: string;
}

export interface SkuAllocationDto {
  id: string;
  baseRecordId: string | null;
  appAllocationKey: string | null;
  skuCode: string | null;
  spu: string | null;
  country: string | null;
  skuReorderAllocationRatio: number | null;
  source: string | null;
  updatedAt: string | null;
}

export interface InventoryAuditLogRecord {
  id: string;
  action: string;
  actorId: string | null;
  targetType: string | null;
  targetId: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface QueryInventoryAuditLogsInput {
  targetType?: string;
  targetId?: string;
  action?: string;
  page?: number;
  limit?: number;
}

export interface QueryInventoryAuditLogsOutput {
  total: number;
  items: InventoryAuditLogRecord[];
  page: number;
  limit: number;
}

export type InventoryApprovalRoleId = 'inventory_operator' | 'inventory_admin';
export type InventoryApprovalFieldType = 'text' | 'number' | 'date' | 'textarea';
export interface InventoryApprovalStep { id: string; name: string; roleId: InventoryApprovalRoleId; mode: 'any'; }
export interface InventoryApprovalField { key: string; label: string; type: InventoryApprovalFieldType; required: boolean; }
export interface InventoryApprovalDestination { type: 'user' | 'group' | 'approver'; id: string; }
export interface InventoryApprovalWorkflow {
  id: string;
  workflowKey: string;
  name: string;
  description: string;
  enabled: boolean;
  version: number;
  steps: InventoryApprovalStep[];
  formSchema: InventoryApprovalField[];
  notificationDestinations: InventoryApprovalDestination[];
  notifyApprovers?: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface UpdateInventoryApprovalWorkflowInput {
  name: string;
  description: string;
  enabled: boolean;
  steps: InventoryApprovalStep[];
  formSchema: InventoryApprovalField[];
  notificationDestinations: InventoryApprovalDestination[];
  notifyApprovers?: boolean;
}
export type InventoryApprovalStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';
export interface InventoryApprovalAction {
  id: string;
  stepIndex: number;
  action: 'submit' | 'approve' | 'reject' | 'withdraw';
  comment: string;
  actor: string;
  actorName: string | null;
  actedAt: string;
}
export interface InventoryApprovalRequest {
  id: string;
  workflowId: string;
  workflowVersion: number;
  title: string;
  requester: string;
  requesterName: string | null;
  formData: Record<string, string | number | null>;
  status: InventoryApprovalStatus;
  currentStep: number;
  submittedAt: string;
  completedAt: string | null;
  notificationError: string | null;
  workflowSteps: InventoryApprovalStep[];
  notificationDestinations: InventoryApprovalDestination[];
  actions?: InventoryApprovalAction[];
}
export interface CreateInventoryApprovalRequestInput {
  workflowId: string;
  title: string;
  formData: Record<string, string | number | null>;
}
export interface ActOnInventoryApprovalRequestInput {
  action: 'approve' | 'reject';
  comment?: string;
}

/**
 * 分片追加配置变更内容：运营提交大批量配置时按分片上传，最终收敛为同一张审批单。
 */
export interface AppendInventoryConfigChangeInput {
  updates: InventoryConfigChangeNode[];
}

/**
 * 配置维护页变更申请（目标维护 / 定位维护 / 比例维护）
 * 阅读者只读；运营提交后进入审批，审批通过后由服务端落库生效；管理员直接生效。
 */
export type InventoryConfigChangeDomain =
  | 'target'
  | 'style-location'
  | 'allocation'
  | 'size-curve';

/** 配置变更审批流程标识（与补货申请审批流程相互独立）。 */
export const CONFIG_CHANGE_WORKFLOW_KEY = 'config-change';

export const INVENTORY_CONFIG_CHANGE_DOMAIN_LABELS: Record<
  InventoryConfigChangeDomain,
  string
> = {
  target: '目标维护',
  'style-location': '定位维护',
  allocation: '比例维护',
  'size-curve': '尺码曲线维护',
};

export const INVENTORY_CONFIG_CHANGE_FIELD_LABELS: Record<string, string> = {
  domain: '业务域',
  changeCount: '变更条目数',
  contentHash: '内容哈希',
  requester: '申请人',
};

/** 三个维护页共用的配置变更审批流程默认定义：运营提交后由管理员复核，通过即自动落库。 */
export const DEFAULT_CONFIG_CHANGE_WORKFLOW: UpdateInventoryApprovalWorkflowInput = {
  name: '配置变更审批',
  description:
    '目标维护、定位维护、比例维护的配置变更申请；审批通过后由服务端自动应用。',
  enabled: true,
  steps: [
    {
      id: 'admin-review',
      name: '管理员复核',
      roleId: 'inventory_admin',
      mode: 'any',
    },
  ],
  formSchema: [
    { key: 'domain', label: '变更业务域', type: 'text', required: true },
    { key: 'changeCount', label: '变更条目数', type: 'number', required: true },
    { key: 'contentHash', label: '内容哈希', type: 'text', required: false },
    { key: 'requester', label: '申请人', type: 'text', required: true },
  ],
  notificationDestinations: [],
};

export type InventoryConfigChangeStatus =
  | 'collecting'
  | 'pending'
  | 'applied'
  | 'rejected'
  | 'withdrawn'
  | 'failed';

export interface SubmitInventoryTargetChangeInput {
  domain: 'target';
  updates: TargetMonthlyUpdateItem[];
  remark?: string;
}

export interface SubmitInventoryStyleLocationChangeInput {
  domain: 'style-location';
  updates: StyleColorLocationUpdateItem[];
  remark?: string;
}

export interface SubmitInventoryAllocationChangeInput {
  domain: 'allocation';
  updates: ColorRatioUpdateItem[];
  remark?: string;
}

export interface ColorRatioUpdateItem {
  country: string;
  spu: string;
  color: string;
  confirmedRatio: number;
  oldConfirmedRatio: number | null;
  expectedVersion: string;
  remark?: string;
}

export type SizeCurveActionType =
  | 'create'
  | 'update'
  | 'delete'
  | 'reset'
  | 'restore'
  | 'set_default';

export type SizeCurveHistorySource = 'web' | 'approval' | 'bitable_sync' | 'baseline';

export type SizeCurveHistoryActionType =
  | 'create'
  | 'update'
  | 'enable'
  | 'disable'
  | 'reset'
  | 'restore'
  | 'delete'
  | 'baseline';

export interface SizeCurveRatioDiffItem {
  size: string;
  oldRatio: number | null;
  newRatio: number | null;
  deltaPp: number;
}

export interface SizeCurveHistoryEntry {
  id: string;
  templateId: string;
  templateName: string;
  country: string;
  category: string;
  sizeSegment: string;
  action: string;
  actionType: SizeCurveHistoryActionType;
  actionLabel: string;
  source: SizeCurveHistorySource;
  sourceLabel: string;
  actorId: string | null;
  remark: string | null;
  createdAt: string;
  version: number | null;
  previousVersion: number | null;
  isActive: boolean | null;
  previousIsActive: boolean | null;
  statusChange: { from: boolean; to: boolean } | null;
  ratios: Record<string, number> | null;
  previousRatios: Record<string, number> | null;
  ratioDiffs: SizeCurveRatioDiffItem[];
  changedFields: string[];
  canRestore: boolean;
  restoreVersion: number | null;
  restoreAuditId: string | null;
}

export interface GetSizeCurveHistoryOutput {
  templateId: string;
  currentVersion: number | null;
  items: SizeCurveHistoryEntry[];
  /** 向后兼容旧字段别名 */
  rows: SizeCurveHistoryEntry[];
}

export interface GetAllSizeCurveHistoryOutput {
  items: SizeCurveHistoryEntry[];
  total: number;
}

export interface SizeCurveUpdateItem {
  id: string;
  action: SizeCurveActionType;
  name?: string;
  country: import('./daily-inventory-v2').DecisionCountryName;
  category: SizeCategoryType;
  ratios?: Record<string, number>;
  isDefault?: boolean;
  baseVersion?: number;
  expectedFingerprint?: string;
  sizeSegment?: string;
  onPlateSegments?: string[];
  isActive?: boolean;
  restoreVersion?: number;
  restoreAuditId?: string;
}

export interface SubmitInventorySizeCurveChangeInput {
  domain: 'size-curve';
  updates: SizeCurveUpdateItem[];
  remark?: string;
}


export type SubmitInventoryConfigChangeInput = (
  | SubmitInventoryTargetChangeInput
  | SubmitInventoryStyleLocationChangeInput
  | SubmitInventoryAllocationChangeInput
  | SubmitInventorySizeCurveChangeInput
) & {
  /** 分片上传：先建收集态变更单，分片传完再由 /:id/submit 生成审批单 */
  staged?: boolean;
};

export type SubmitInventoryConfigChangeMode = 'applied' | 'pending' | 'collecting';

export type InventoryConfigChangeNode =
  | TargetMonthlyUpdateItem
  | StyleColorLocationUpdateItem
  | ColorRatioUpdateItem
  | SkuAllocationUpdateItem
  | SizeCurveUpdateItem;

export interface InventoryConfigChangeSummary {
  id: string;
  domain: InventoryConfigChangeDomain;
  status: InventoryConfigChangeStatus;
  title: string;
  requester: string;
  requesterName: string | null;
  remark: string | null;
  changeCount: number;
  contentHash?: string | null;
  approvalRequestId: string | null;
  approvalStatus: InventoryApprovalStatus | null;
  appliedAt: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryConfigChange extends InventoryConfigChangeSummary {
  updates: InventoryConfigChangeNode[];
}

export interface SubmitInventoryConfigChangeResult {
  mode: SubmitInventoryConfigChangeMode;
  change: InventoryConfigChange;
}

export interface TargetMonthlyDto {
  id: string;
  baseRecordId: string | null;
  appTargetKey: string | null;
  appStyleNo: string | null;
  country: string | null;
  targetMonth: string | null;
  targetMonthKey: string | null;
  targetSales: number | null;
  customerPrice: number | null;
  remark: string | null;
  sourceWorksheet: string | null;
  syncBatch: string | null;
  syncTime: string | null;
  updatedAt: string | null;
}

export interface TargetMonthlyUpdateItem {
  id?: string;
  baseRecordId?: string | null;
  spu: string;
  country: string;
  month: string;
  targetSales: number | null;
  customerPrice?: number | null;
  remark?: string | null;
  oldTargetSales?: number | null;
}

export interface UpdateDailyInventoryTargetsInput {
  updates: TargetMonthlyUpdateItem[];
  actorId?: string;
  batchId?: string;
  remark?: string;
}

export interface TargetMonthlyMatrixRow {
  spu: string;
  country: string;
  customerPrice: number | null;
  remark: string | null;
  craft?: string | null;
  monthlyTargets: Record<string, number | null>;
  recordsByKey: Record<string, TargetMonthlyDto>;
}

export const TARGET_CLOUD_SYNC_CODES = [
  'OK',
  'FEISHU_CREDENTIALS_MISSING',
  'FEISHU_SHEET_NO_PERMISSION',
  'FEISHU_SHEET_REQUEST_FAILED',
  'INVALID_CLOUD_SHEET_DATA',
] as const;

export type TargetCloudSyncCode = (typeof TARGET_CLOUD_SYNC_CODES)[number];

export interface TargetCloudSyncDiffItem {
  key: string;
  spu: string;
  country: string;
  month: string;
  action: 'create' | 'update';
  oldTargetSales: number | null;
  newTargetSales: number;
  diffSales: number;
  customerPrice: number | null;
  oldCustomerPrice: number | null;
  remark: string | null;
}

export interface TargetCloudSyncSummary {
  spreadsheetToken: string;
  sheetId: string;
  sheetTitle: string | null;
  sourceUrl: string;
  dataRowCount: number;
  monthCount: number;
  months: string[];
  validEntryCount: number;
  skippedRows: number;
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  changeCount: number;
  batchCount: number;
}

export interface TargetCloudSyncLastRun {
  batchId: string;
  executedAt: string;
  operator: string;
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  appliedCount: number;
}

export interface TargetCloudSyncResult {
  ok: boolean;
  dryRun: boolean;
  applied: boolean;
  code: TargetCloudSyncCode;
  message: string;
  appName?: string | null;
  sourceUrl: string;
  summary: TargetCloudSyncSummary | null;
  diffs: TargetCloudSyncDiffItem[];
  appliedCount: number;
  requestIds: string[];
  lastRun: TargetCloudSyncLastRun | null;
}

export interface TargetCloudAutoSyncConfig {
  enabled: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  sourceUrl?: string;
}

export interface UpdateTargetCloudAutoSyncConfigInput {
  enabled: boolean;
}

export type ProductStatus = '在售' | '停售';
export const PRODUCT_STATUSES: readonly ProductStatus[] = [
  '停售',
] as const;

/** 服务端开始读取款式定位时的 ISO 时间。 */
export const STYLE_LOCATION_READ_STARTED_AT_HEADER = 'x-style-location-read-started-at';

export interface StyleColorLocationDto {
  id: string;
  baseRecordId: string | null;
  sku?: string | null;
  spu?: string | null;
  newProductModel: string | null;
  color: string | null;
  size?: string | null;
  category?: string | null;
  productStatus?: string | null;
  thailand: string | null;
  philippines: string | null;
  indonesia: string | null;
  malaysia: string | null;
  vietnam?: string | null;
  thailandSpu?: string | null;
  philippinesSpu?: string | null;
  indonesiaSpu?: string | null;
  malaysiaSpu?: string | null;
  vietnamSpu?: string | null;
  thailandSku?: string | null;
  philippinesSku?: string | null;
  indonesiaSku?: string | null;
  malaysiaSku?: string | null;
  vietnamSku?: string | null;
  image: string | null;
  updatedAt: string | null;
}

export interface SpuPositionDto {
  spu: string;
  thailand: string | null;
  philippines: string | null;
  indonesia: string | null;
  malaysia: string | null;
  vietnam?: string | null;
}

export interface SkuPositionDto {
  sku: string;
  spu: string;
  color: string;
  size: string;
  category?: string;
  thailand: string | null;
  philippines: string | null;
  indonesia: string | null;
  malaysia: string | null;
  vietnam?: string | null;
  thailandSpu?: string | null;
  philippinesSpu?: string | null;
  indonesiaSpu?: string | null;
  malaysiaSpu?: string | null;
  vietnamSpu?: string | null;
  thailandSku?: string | null;
  philippinesSku?: string | null;
  indonesiaSku?: string | null;
  malaysiaSku?: string | null;
  vietnamSku?: string | null;
}

export interface StyleColorLocationUpdateItem {
  id?: string;
  type?: 'spu' | 'color' | 'sku';
  baseRecordId?: string | null;
  sku?: string | null;
  spu: string;
  color?: string | null;
  size?: string | null;
  category?: string | null;
  productStatus?: string | null;
  oldProductStatus?: string | null;
  thailand?: string | null;
  philippines?: string | null;
  indonesia?: string | null;
  malaysia?: string | null;
  vietnam?: string | null;
  thailandSpu?: string | null;
  philippinesSpu?: string | null;
  indonesiaSpu?: string | null;
  malaysiaSpu?: string | null;
  vietnamSpu?: string | null;
  thailandSku?: string | null;
  philippinesSku?: string | null;
  indonesiaSku?: string | null;
  malaysiaSku?: string | null;
  vietnamSku?: string | null;
  oldPositions?: {
    thailand?: string | null;
    philippines?: string | null;
    indonesia?: string | null;
    malaysia?: string | null;
    vietnam?: string | null;
    thailandSpu?: string | null;
    philippinesSpu?: string | null;
    indonesiaSpu?: string | null;
    malaysiaSpu?: string | null;
    vietnamSpu?: string | null;
    thailandSku?: string | null;
    philippinesSku?: string | null;
    indonesiaSku?: string | null;
    malaysiaSku?: string | null;
    vietnamSku?: string | null;
  };
  remark?: string | null;
}

export interface UpdateStyleColorLocationsInput {
  updates: StyleColorLocationUpdateItem[];
  actorId?: string;
  batchId?: string;
  remark?: string;
}

export interface PipelineDetailsDto {
  version?: string;
  snapshotDate: string | null;
  inTransit: Table4InTransitItem[];
  purchaseSummary: Table5APurchaseSummaryItem[];
  purchaseDetails: Table5BPurchaseDetailItem[];
}

export type PipelineDetailsSection = 'purchase';

/**
 * 权威校验：快照请求版本与响应版本是否兼容一致。
 * 兼容逻辑：
 * 1. 若未指定 requestedVersion，则视为匹配任何有效版本；
 * 2. 若指定了 requestedVersion，则 responseVersion 必须存在且非空；
 * 3. 两个版本直接相等，或者提取基础版本前缀（去除存储时间戳 @ 之后）后完全一致。
 */
export function isSnapshotVersionCompatible(
  requestedVersion?: string | null,
  responseVersion?: string | null,
): boolean {
  if (!requestedVersion) return true;
  if (!responseVersion) return false;
  if (requestedVersion === responseVersion) return true;
  const reqBase = requestedVersion.split('@')[0].trim();
  const resBase = responseVersion.split('@')[0].trim();
  return Boolean(reqBase && resBase && reqBase === resBase);
}

export type Column = {
  key: string;
  label: string;
  group: string;
  type: string;
};

export type Item = { id: string; cells: Record<string, string | number> };

export type Sheet = {
  source: string;
  loadedAt: string;
  version: string;
  total: number;
  columns: Column[];
  items: Item[];
};

export type Draft = { itemId: string; columnKey: string; value: string };

export type Summary = {
  snapshotDate: string;
  skuCount: number;
  totalAvailable: number;
  overseasStock: number;
  allocatedInTransit: number;
  productionInTransit: number;
  totalInventory: number;
  totalOrderStock: number;
  siteSummaryOrder: number;
  availableStockSalesRatio: number;
  salesYesterday?: number;
  sales7d: number;
  sales30d: number;
  riskSkuCount: number;
  reorderSkuCount: number;
  totalCost: number;
  avgCost: number;
  maxCost: number;
  minCost: number;
  availableInventoryValue: number;
  costCoverageSkuCount: number;
  costCoverageAvailable: number;
  slowMovingSkuCount: number;
  thai: { available: number; inTransit: number; overseas: number };
};

export type DailyInventoryConfig = {
  id: string;
  baseRecordId: string | null;
  domain: string;
  country: string;
  code: string;
  name: string;
  value: string | number | null;
  textValue: string;
  unit: string;
  source: string;
  enabled: boolean;
  remark: string;
  updatedAt?: string;
  version?: string;
  syncStatus?: CalculationConfigSyncStatus;
  syncRequestId?: string;
};

export type Config = DailyInventoryConfig;

export type ConfigUpdate = {
  id: string;
  expectedVersion?: string;
  input: {
    value?: number | null;
    textValue?: string | null;
    enabled?: boolean;
    remark?: string | null;
  };
};

export type RiskSku = {
  id: string;
  skuCode: string | null;
  appSpu: string | null;
  color: string | null;
  size: string | null;
  category: string | null;
  inventoryStatus: string | null;
  totalAvailableStock: string | null;
  totalOrderStock: string | null;
  sales7d: string | null;
  sales30d: string | null;
  thaiAvailableStock: string | null;
  thaiAvailableStockRatio: string | null;
  philippinesAvailableStock: string | null;
  philippinesStockSalesRatio: string | null;
  idAvailableStock: string | null;
  idnAvailableStockRatio: string | null;
  malaysiaAvailableStock: string | null;
  malaysiaAvailableStockRatio: string | null;
  vietnamAvailableStock?: string | null;
  vietnamAvailableStockRatio?: string | null;
  riskLevel: 'urgent' | 'stockout' | 'warning';
};

export type CountryStats = {
  thailandAvailable: number;
  thailandInTransit: number;
  thailandProduction: number;
  thailandSalesYesterday?: number;
  thailandSales30d: number;
  thailandSales7d: number;
  philippinesAvailable: number;
  philippinesInTransit: number;
  philippinesProduction: number;
  philippinesSalesYesterday?: number;
  philippinesSales30d: number;
  philippinesSales7d: number;
  indonesiaAvailable: number;
  indonesiaInTransit: number;
  indonesiaProduction: number;
  indonesiaSalesYesterday?: number;
  indonesiaSales30d: number;
  indonesiaSales7d: number;
  malaysiaAvailable: number;
  malaysiaInTransit: number;
  malaysiaProduction: number;
  malaysiaSalesYesterday?: number;
  malaysiaSales30d: number;
  malaysiaSales7d: number;
  vietnamAvailable?: number;
  vietnamInTransit?: number;
  vietnamProduction?: number;
  vietnamSalesYesterday?: number;
  vietnamSales30d?: number;
  vietnamSales7d?: number;
};

export type CalculationAudit = {
  storedAvailable: number;
  computedAvailable: number;
  storedInTransit: number;
  computedInTransit: number;
  storedProduction: number;
  computedProduction: number;
  differences: { available: number; inTransit: number; production: number };
  matches: boolean;
};

export type DataFreshness = {
  snapshotDate: string;
  sourceSnapshotAt?: string | null;
  generatedAt: string;
  latestSourceSyncAt: string | null;
  degradedSources?: DegradedSource[];
  sources: Array<{
    name: string;
    recordCount: number;
    dataDate: string;
    sourceSnapshotAt?: string | null;
    syncedAt: string | null;
    version?: string;
  }>;
};

export type DailyInventoryDecisionSnapshotV2 = {
  contractVersion: typeof DAILY_INVENTORY_DECISION_CONTRACT_VERSION;
  version: string;
  snapshotDate: string;
  total: number;
  quality: DecisionDataQualityAuditV2;
  rows: DecisionRowV2[];
};

/** 安全降级时沿用了历史批次的数据源（表名 + 实际使用的批次日期） */
export type DegradedSource = {
  name: string;
  dataDate: string;
};

export type SnapshotManifest = {
  maintenanceFingerprint?: string;
  /** 生成时五张来源表的记录身份、批次及镜像更新时间指纹。 */
  sourceMirrorFingerprint?: string;
  /** 管理员强制生成时使用了不同批次的完整来源表。 */
  forcedMixedBatches?: boolean;
  schemaVersion: string;
  decisionRuleVersion?: string | null;
  /** 四国补货独立于主快照的就绪状态。历史清单可能缺少此字段。 */
  fourCountryReplenishmentStatus?: import('./replenishment-v9').FourCountryReplenishmentSnapshot['status'];
  fourCountryReplenishmentCalculationVersion?: string;
  fourCountryReplenishmentFailure?: {
    stage: 'calculation';
    code: 'FCR_CALCULATION_FAILED';
    /** 包含来源、维护和规则版本的计算输入指纹。 */
    inputVersion: string;
  };
  version: string;
  snapshotDate: string;
  sourceSnapshotAt?: string | null;
  generatedAt: string;
  ready: boolean;
  readyAt: string | null;
  activeVersion?: string | null;
  activeVersionUpdatedAt?: string | null;
  latestVersion?: string;
  latestManifest?: SnapshotManifest;
  readinessReason?: string | null;
  styleLocationVersion?: string | null;
  isRefreshing?: boolean;
  nextSyncAt?: string | null;
  scheduleConfig?: SyncScheduleConfig;
  degradedSources?: DegradedSource[];
  sources?: Array<{
    key?: DecisionSourceKeyV2;
    name: string;
    version: string;
    recordCount?: number;
    updatedAt?: string | null;
    dataDate?: string | null;
    sourceSnapshotAt?: string | null;
    syncedAt?: string | null;
  }>;
};

export const FOUR_COUNTRY_REPLENISHMENT_FAILED_VERSION_SUFFIX = ':fcr-failed';

export function getSnapshotFourCountryReplenishmentStatus(
  manifest?: Partial<Pick<
    SnapshotManifest,
    'version' | 'fourCountryReplenishmentStatus' | 'fourCountryReplenishmentCalculationVersion'
  >> | null,
): SnapshotManifest['fourCountryReplenishmentStatus'] {
  if (manifest?.fourCountryReplenishmentStatus) return manifest.fourCountryReplenishmentStatus;
  const version = manifest?.version?.split('@')[0].replace(/:forced-mixed-v1$/, '');
  if (version?.endsWith(FOUR_COUNTRY_REPLENISHMENT_FAILED_VERSION_SUFFIX)) return 'failed';
  return manifest?.fourCountryReplenishmentCalculationVersion ? 'ready' : undefined;
}

export type UpdateDetectionMode = 'targeted';

export type SyncScheduleConfig = {
  mode: UpdateDetectionMode;
  scheduleHours: number[];
  cronMinutes: number[];
  probeDelaySeconds: number;
  updatedAt?: string;
  updatedBy?: string | null;
};

export const DEFAULT_SYNC_SCHEDULE_CONFIG: SyncScheduleConfig = {
  mode: 'targeted',
  scheduleHours: [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
    12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23,
  ],
  cronMinutes: [5, 6, 8, 10],
  probeDelaySeconds: 330, // 5分30秒
};

export type UpdateSyncScheduleConfigInput = Partial<
  Pick<
    SyncScheduleConfig,
    'mode' | 'scheduleHours' | 'cronMinutes' | 'probeDelaySeconds'
  >
>;

/**
 * 统一计算下一个靶向同步探测就绪时间（前后端共享单真相源）
 *
 * 防御性按升序排列计划整点，杜绝乱序导致的跨天计算错乱；
 * 时分口径统一按东八区（Asia/Shanghai，无夏令时）解释，与后端
 * `@Cron(..., { timeZone: 'Asia/Shanghai' })` 的命中判定保持一致，
 * 避免容器运行在 UTC 时 nextSyncAt 整体偏移 8 小时。
 */
const SHANGHAI_UTC_OFFSET_MS = 8 * 60 * 60 * 1000;

function readShanghaiCalendar(
  date: Date,
): { year: number; month: number; day: number; hour: number; minute: number } | null {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(date);
    const read = (type: string): number =>
      Number(parts.find((part) => part.type === type)?.value ?? '');
    const calendar = {
      year: read('year'),
      month: read('month'),
      day: read('day'),
      hour: read('hour') % 24,
      minute: read('minute'),
    };
    const values = [
      calendar.year,
      calendar.month,
      calendar.day,
      calendar.hour,
      calendar.minute,
    ];
    return values.every((value) => Number.isFinite(value)) ? calendar : null;
  } catch {
    return null;
  }
}

function resolveValidScheduleHours(config?: SyncScheduleConfig): number[] {
  const rawHours = config?.scheduleHours?.length
    ? config.scheduleHours
    : DEFAULT_SYNC_SCHEDULE_CONFIG.scheduleHours;
  const scheduleHours = Array.from(
    new Set(
      rawHours
        .map(Number)
        .filter((h) => !Number.isNaN(h) && h >= 0 && h <= 23),
    ),
  ).sort((a, b) => a - b);
  return scheduleHours.length > 0 ? scheduleHours : DEFAULT_SYNC_SCHEDULE_CONFIG.scheduleHours;
}

/**
 * 判定给定的快照是否已经是当前计划批次（例如 12:00 批次）生成的最新就绪快照
 *
 * 逻辑：
 * 1. 若快照不存在、尚未 ready 或缺失生成时间 generatedAt，判定为未就绪；
 * 2. 依据 scheduleHours 计算当前时间在东八区所处的最新已过计划整点（lastScheduledHour，如 12:00）；
 * 3. 若快照的 generatedAt >= 该计划整点时刻，说明当前计划整点的快照已经成功生成并就绪，
 *    当前整点后续的补偿阶梯可安全吸收；
 * 4. 当日首个计划点之前，使用前一天最后一个计划点；早于该计划点的快照说明本批次尚未就绪，
 *    返回 false，绝不跳过当前整点的阶梯。
 */
export function isSnapshotCurrentBatchReady(
  manifest?: { ready?: boolean; generatedAt?: string | null; snapshotDate?: string | null } | null,
  config?: SyncScheduleConfig,
  now = new Date(),
): boolean {
  if (!manifest || !manifest.ready || !manifest.generatedAt) {
    return false;
  }
  const shanghai = readShanghaiCalendar(now);
  if (!shanghai) {
    return false;
  }
  const validHours = resolveValidScheduleHours(config);
  const currentHour = shanghai.hour;
  const eligibleHours = validHours.filter((h) => h <= currentHour);
  const previousDay = eligibleHours.length === 0;
  const lastScheduledHour = previousDay
    ? validHours[validHours.length - 1]
    : eligibleHours[eligibleHours.length - 1];
  const dayStartUtcMs =
    Date.UTC(shanghai.year, shanghai.month - 1, shanghai.day) -
    SHANGHAI_UTC_OFFSET_MS;
  const targetBatchStartTs = dayStartUtcMs + lastScheduledHour * 3600 * 1000 -
    (previousDay ? 24 * 3600 * 1000 : 0);
  const generatedTs = new Date(manifest.generatedAt).getTime();
  if (Number.isNaN(generatedTs)) {
    return false;
  }
  return generatedTs >= targetBatchStartTs;
}

export function calculateNextSyncProbeTime(
  config?: SyncScheduleConfig,
  baseDate = new Date(),
  options?: { skipCurrentHourLadders?: boolean },
): string {
  const validHours = resolveValidScheduleHours(config);

  const rawMinutes = config?.cronMinutes?.length
    ? config.cronMinutes
    : DEFAULT_SYNC_SCHEDULE_CONFIG.cronMinutes;
  const cronMinutes = Array.from(
    new Set(
      rawMinutes
        .map(Number)
        .filter((m) => !Number.isNaN(m) && m >= 0 && m <= 59),
    ),
  ).sort((a, b) => a - b);
  const validMinutes =
    cronMinutes.length > 0 ? cronMinutes : DEFAULT_SYNC_SCHEDULE_CONFIG.cronMinutes;

  const delaySeconds =
    typeof config?.probeDelaySeconds === 'number'
      ? config.probeDelaySeconds
      : DEFAULT_SYNC_SCHEDULE_CONFIG.probeDelaySeconds;
  const targetSecond = delaySeconds % 60;
  const skipCurrentHour = Boolean(options?.skipCurrentHourLadders);

  const shanghai = readShanghaiCalendar(baseDate);
  if (shanghai) {
    const dayStartUtcMs =
      Date.UTC(shanghai.year, shanghai.month - 1, shanghai.day) -
      SHANGHAI_UTC_OFFSET_MS;
    const currentTs = baseDate.getTime();
    const currentHour = shanghai.hour;
    const candidates: number[] = [];
    for (const hour of validHours) {
      if (skipCurrentHour && hour === currentHour) {
        continue;
      }
      for (const minute of validMinutes) {
        candidates.push(dayStartUtcMs + (hour * 3600 + minute * 60 + targetSecond) * 1000);
      }
    }
    candidates.sort((a, b) => a - b);

    const nextTs =
      candidates.find((ts) => ts > currentTs) ??
      candidates[0] + 24 * 60 * 60 * 1000;
    return new Date(nextTs).toISOString();
  }

  // Intl 不可用时的兜底：维持按运行环境本地时区计算
  const targetDate = new Date(baseDate);
  const currentHour = targetDate.getHours();
  const currentMinute = targetDate.getMinutes();
  const currentSecond = targetDate.getSeconds();

  let targetHour: number | undefined;
  let targetMinute: number | undefined;

  for (const h of validHours) {
    if (skipCurrentHour && h === currentHour) continue;
    if (h < currentHour) continue;
    for (const m of validMinutes) {
      if (h === currentHour) {
        if (m > currentMinute || (m === currentMinute && currentSecond < targetSecond)) {
          targetHour = h;
          targetMinute = m;
          break;
        }
      } else {
        targetHour = h;
        targetMinute = m;
        break;
      }
    }
    if (targetHour !== undefined) break;
  }

  if (targetHour === undefined) {
    // 跨天情况：严格取升序后第一个计划整点与最小分钟，日期加 1 天
    targetHour = validHours[0];
    targetMinute = validMinutes[0];
    targetDate.setDate(targetDate.getDate() + 1);
  }

  targetDate.setHours(targetHour, targetMinute ?? validMinutes[0], targetSecond, 0);
  return targetDate.toISOString();
}


export type DailyInventorySnapshot = {
  /** 服务端固化的同批只读投影；完整快照下载不传输此字段。 */
  readModels?: {
    pipeline: PipelineDetailsDto;
    allocations: SkuAllocationDto[];
    decisionsV2?: DailyInventoryDecisionSnapshotV2;
    deliveryTracking?: import('./delivery-tracking-source').DeliveryTrackingSnapshotProjection;
  };
  fourCountryReplenishment?: import('./replenishment-v9').FourCountryReplenishmentSnapshot;
  salesBatch?: import('./inventory-sales-batch').RecordSuccessfulSalesBatchInput;
  manifest: SnapshotManifest;
  sheet: Sheet;
  summary: Summary;
  countryStats: CountryStats;
  riskSkus: RiskSku[];
  configs: DailyInventoryConfig[];
  calculationAudit: CalculationAudit;
  dataFreshness: DataFreshness;
  decisionsV2?: DailyInventoryDecisionSnapshotV2;
};


export type WishCategory = "feature" | "experience" | "data" | "bug" | "other";
export type WishPriority = "normal" | "high" | "urgent";
export type WishStatus = "pending" | "in_progress" | "implemented" | "closed";

export interface InventoryWish {
  id: string;
  title: string;
  content: string;
  category: WishCategory;
  priority: WishPriority;
  status: WishStatus;
  submitterName: string;
  submitterId?: string | null;
  implementedAt?: string | null;
  implementedNote?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateInventoryWishInput {
  title: string;
  content: string;
  category?: WishCategory;
  priority?: WishPriority;
  submitterName?: string;
  submitterId?: string;
}

export interface UpdateInventoryWishStatusInput {
  status: WishStatus;
  implementedNote?: string;
}

export interface ListInventoryWishesQuery {
  status?: string;
  category?: string;
  keyword?: string;
  page?: number;
  limit?: number;
}

export interface ListInventoryWishesResult {
  items: InventoryWish[];
  total: number;
  page: number;
  limit: number;
}

export interface GetDailyInventorySizeCurvesQuery {
  country?: import('./daily-inventory-v2').DecisionCountryName;
  category?: SizeCategoryType;
}

export interface GetDailyInventorySizeCurvesOutput {
  items: CountrySizeCurvePreset[];
}

export type OpenApiSourceKey = 'table1' | 'table2' | 'table4' | 'table5a' | 'table5b';

export interface OpenApiIngestBatchSummary {
  batchId: string;
  sourceKey: OpenApiSourceKey;
  rowCount: number;
  contentHash: string;
  status: string;
  ingestedAt: string;
  snapshotAt: string | null;
  syncBatchId: string | null;
}

export interface OpenApiIngestStateOutput {
  batches: OpenApiIngestBatchSummary[];
  readMode: 'mirror' | 'pg_direct';
  activeSnapshot: {
    ready: boolean;
    sourceSnapshotAt: string | null;
    generatedAt: string | null;
    sourceMirrorFingerprint: string | null;
    fourCountryReplenishmentStatus: string | null;
  } | null;
  serverTime: string;
}

export interface OpenApiIngestChunkInput {
  sessionId: string;
  sourceKey: OpenApiSourceKey;
  chunkIndex: number;
  totalChunks: number;
  rows: Array<Record<string, unknown>>;
}

export interface OpenApiIngestChunkOutput {
  ok: true;
  sessionId: string;
  sourceKey: OpenApiSourceKey;
  chunkIndex: number;
  rowCount: number;
}

export interface OpenApiIngestCommitTableInput {
  sourceKey: OpenApiSourceKey;
  rowCount: number;
  contentHash: string;
  skippedUnchanged: boolean;
}

export interface OpenApiIngestCommitInput {
  sessionId: string;
  snapshotAt: string;
  tables: OpenApiIngestCommitTableInput[];
}

export interface OpenApiIngestCommitTableResult {
  sourceKey: OpenApiSourceKey;
  pgTable: string;
  rowCount: number;
  contentHash: string;
  skippedUnchanged: boolean;
  durationMs: number;
  status: string;
}

export interface OpenApiIngestCommitOutput {
  ok: true;
  syncBatchId: string;
  snapshotAt: string;
  alreadyAligned: boolean;
  results: OpenApiIngestCommitTableResult[];
}

export interface OpenApiIngestTableRowsOutput {
  sourceKey: OpenApiSourceKey;
  rowCount: number;
  rows: Array<Record<string, unknown>>;
}

