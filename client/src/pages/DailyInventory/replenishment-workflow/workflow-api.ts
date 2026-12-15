import { getDataloom } from '@/platform-kit/dataloom';
import { logger } from '@/platform-kit/logger';
import { getDefaultBucketId } from '@/platform-kit/tools/storage';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import type { AxiosResponse } from 'axios';
import type {
  MoldingFactoryName,
  MoldingFactoryStrategy,
  MoldingRunOutput,
} from '@shared/injection-molding';
import {
  buildWorkflowExportFileName,
  formatWorkflowOrderDateCompact,
  type DecisionAction,
  type DecisionUploadParseResult,
  type DecisionValidationSummary,
  type LeaderReviewConfigDto,
  type MoldingAdjustmentUploadSummary,
  type NewProductItemDto,
  type OrderRoundMode,
  type ReplenishmentBatchDto,
  type ReplenishmentBatchStatus,
  type ReplenishmentBatchSummaryDto,
  type ReplenishmentDecisionRowDto,
  type WorkflowArtifactDto,
  type WorkflowArtifactStage,
  type WorkflowBitableMetaDto,
  type WorkflowBitableSyncResultDto,
  type WorkflowBitableTableLinkDto,
  type WorkflowCountryCode,
  type WorkflowCraftType,
  type WorkflowExcelImageMode,
  type WorkflowSyncProgressDto,
} from '@shared/replenishment-workflow';

export type WorkflowStageNumber = 1 | 2 | 3 | 4 | 5 | 6;

export interface WorkflowStageDef {
  stage: WorkflowStageNumber;
  shortTitle: string;
  title: string;
  subtitle: string;
}

export const WORKFLOW_STAGES: readonly WorkflowStageDef[] = [
  {
    stage: 1,
    shortTitle: '生成决策表',
    title: '① 生成决策表',
    subtitle: 'V10 建议下单预估与多维表发布',
  },
  {
    stage: 2,
    shortTitle: '拉取与检查',
    title: '② 拉取与检查',
    subtitle: '多维表决策直连同步、校验与备注补码',
  },
  {
    stage: 3,
    shortTitle: '注塑配码',
    title: '③ 注塑配码',
    subtitle: '规则关联、成组求解与补欠产重跑',
  },
  {
    stage: 4,
    shortTitle: '二轮调整与汇总',
    title: '④ 二轮调整与SKU汇总',
    subtitle: '手工调剂、AO回写与多维表同步',
  },
  {
    stage: 5,
    shortTitle: '领导审核版',
    title: '⑤ 领导审核版',
    subtitle: '新品导入、预算对比与领导多维表留底',
  },
  {
    stage: 6,
    shortTitle: '定稿归档',
    title: '⑥ 定稿归档',
    subtitle: '多维表只读锁定、Excel定稿与季度冷归档',
  },
] as const;

export const BATCH_STATUS_LABELS: Readonly<
  Record<ReplenishmentBatchStatus, string>
> = {
  draft: '草稿待导出',
  round1_exported: '决策表已导出',
  round1_uploaded: '决策表已回传',
  molding_done: '注塑配码完成',
  round2_confirmed: '二轮调整确认',
  leader_ready: '审核版已生成',
  archived: '已定稿归档',
};

export const ARTIFACT_STAGE_LABELS: Readonly<
  Record<WorkflowArtifactStage, string>
> = {
  decision_v1: '① 一轮决策表 (初始)',
  decision_upload_r1: '② 一轮回填原件',
  molding_v1: '③ 注塑配码清单 (7页签)',
  decision_ao: '④ 回填AO决策表 (41列)',
  decision_upload_r2: '④ 二轮回填原件',
  molding_adjustments_upload: '④ 二轮调整上传原件',
  sku_summary: '④ SKU汇总表 (25列)',
  new_products_upload: '⑤ 新品需求原件',
  leader_review: '⑤ 领导审核版 (6页签)',
  archive_bundle: '⑥ 定稿归档索引',
};

export const ORDER_ROUND_MODE_LABELS: Readonly<Record<OrderRoundMode, string>> =
  {
    first_active_round: '首轮有效单（默认）',
    current_round_only: '仅当前轮次',
    all_rounds_sum: '全轮次累计',
  };

export type ReplenishmentBatchViewDto = ReplenishmentBatchDto & {
  title?: string | null;
};

export interface MoldingRuleEntityDto {
  id: string;
  sku: string;
  spu: string;
  displaySpu?: string;
  color: string;
  size: string;
  supplierName: string;
  factoryCaps: Partial<Record<MoldingFactoryName, number>>;
  ruleText: string;
  mergeGroupKey: string;
  parsedMergeGroupKey?: string;
  parsedCommonColors?: string[];
  parsedSingleColors?: string[];
  parsedCrossStyles?: string[];
  mergeGroupMembers?: string[];
  mergeGroupSkuCount?: number;
  factoryMode: MoldingFactoryStrategy;
  sheetCraftType: string;
  forceCraft: WorkflowCraftType | null;
  fixedMoldRange: [number, number] | null;
  shoeCategory: string;
  sourceChannel: 'feishu' | 'upload' | 'manual';
  sourceRef: string;
  updatedBy: string | null;
  updatedAt: string;
}

export interface MoldingRunDto extends MoldingRunOutput {
  id: string;
  batchId: string;
  version: number;
  selectedTopupSkus: string[];
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface LeaderBudgetExecutablePlanDto {
  key: 'p0_plus_new_color' | 'p0_plus_all_new' | 'p0_only';
  label: string;
  pairs: number;
  amountYuan: number;
  diffFromBudgetYuan: number | null;
  withinBudget: boolean | null;
  note: string;
}

export interface LeaderBudgetPreviewDto {
  budgetYuan: number | null;
  p0CutoffDate: string;
  stockCutoffDate?: string;
  stockCutoffLabel?: string;
  stockTailDays?: number;
  totalPairs: number;
  totalAmountYuan: number;
  avgCostYuan: number;
  oldFull: { pairs: number; amountYuan: number; skuCount: number };
  oldMarchMid: { pairs: number; amountYuan: number; ratio: number };
  newProducts: {
    totalPairs: number;
    totalAmountYuan: number;
    firstOrderPairs: number;
    firstOrderAmountYuan: number;
    newColorPairs: number;
    newColorAmountYuan: number;
  };
  combinedFull: { pairs: number; amountYuan: number; gapYuan: number | null };
  combinedMarchMid: { pairs: number; amountYuan: number; gapYuan: number | null };
  p0Summary: { skuCount: number; pairs: number; amountYuan: number };
  executablePlans: LeaderBudgetExecutablePlanDto[];
  missingCostSkus: string[];
}

export interface BatchDetailResponse {
  batch: ReplenishmentBatchViewDto;
  rows: ReplenishmentDecisionRowDto[];
  validation: DecisionValidationSummary;
  moldingRun: MoldingRunDto | null;
  leaderConfig: LeaderReviewConfigDto;
  artifacts: WorkflowArtifactDto[];
  budgetPreview?: LeaderBudgetPreviewDto | null;
}

export interface CreateBatchInput {
  orderDate?: string;
  title?: string;
  orderRoundMode?: OrderRoundMode;
  prevBatchId?: string | null;
  p0CutoffDate?: string;
}

export interface PatchDecisionRowItem {
  id?: string;
  sku: string;
  countryCode: WorkflowCountryCode;
  decisionAction?: DecisionAction;
  customQty?: number | null;
  remark?: string | null;
  remarkInstructionsApplied?: boolean;
}

export interface MoldingManualAdjustmentItem {
  sku: string;
  finalOrderQty20: number;
  reason: string;
}

export interface PatchMoldingRuleInput {
  mergeGroupKey?: string;
  factoryMode?: MoldingFactoryStrategy;
  forceCraft?: WorkflowCraftType | null;
  fixedMoldRange?: [number, number] | null;
}

export interface FeishuSyncRulesResponse {
  synced: boolean;
  count?: number;
  rules?: MoldingRuleEntityDto[];
  pendingApproval?: boolean;
  code?: string;
  message?: string;
}

export interface GenerateLeaderReviewResponse {
  batch: ReplenishmentBatchViewDto;
  artifact: WorkflowArtifactDto;
  missingCostSkus: string[];
  budgetPreview: LeaderBudgetPreviewDto;
}

const API_BASE = '/api/replenishment-workflow';

export function resolveStageFromBatchStatus(
  status: ReplenishmentBatchStatus,
): WorkflowStageNumber {
  switch (status) {
    case 'draft':
    case 'round1_exported':
      return 1;
    case 'round1_uploaded':
      return 2;
    case 'molding_done':
      return 3;
    case 'round2_confirmed':
      return 4;
    case 'leader_ready':
      return 5;
    case 'archived':
      return 6;
    default:
      return 1;
  }
}

export function computeMaxReachedStage(
  detail: BatchDetailResponse | null,
  moldingUnlocked: boolean,
): WorkflowStageNumber {
  if (!detail) return 1;
  const { status } = detail.batch;
  if (status === 'archived' || status === 'leader_ready') return 6;
  if (status === 'round2_confirmed') return 5;
  if (status === 'molding_done' || detail.moldingRun) return 5;
  if (status === 'round1_uploaded') {
    return moldingUnlocked ? 3 : 2;
  }
  if (status === 'round1_exported') return 2;
  return 1;
}

export function formatOrderDateCompact(dateStr?: string | null): string {
  return formatWorkflowOrderDateCompact(dateStr);
}

export function formatWorkflowInt(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '0';
  }
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 }).format(
    Math.round(value),
  );
}

export function formatWorkflowYuan(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return `¥${new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value)}`;
}

export function formatDateTimeShort(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d} ${hh}:${mm}`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function extractWorkflowErrorMessage(
  error: unknown,
  fallback: string,
): string {
  if (error && typeof error === 'object') {
    const errObj = error as {
      response?: {
        data?: {
          message?: unknown;
          error?: unknown;
        };
      };
      message?: unknown;
    };
    const respMsg = errObj.response?.data?.message;
    if (Array.isArray(respMsg)) {
      const joined = respMsg.filter(Boolean).join('；');
      if (joined) return joined;
    } else if (typeof respMsg === 'string' && respMsg.trim()) {
      return respMsg.trim();
    }
    if (
      typeof errObj.response?.data?.error === 'string' &&
      errObj.response.data.error.trim()
    ) {
      return errObj.response.data.error.trim();
    }
    if (typeof errObj.message === 'string' && errObj.message.trim()) {
      return errObj.message.trim();
    }
  }
  return fallback;
}

function parseFilenameFromContentDisposition(
  headerValue: unknown,
  fallbackName: string,
): string {
  if (typeof headerValue !== 'string' || !headerValue) return fallbackName;
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(headerValue);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^"|"$/g, ''));
    } catch {
      return utf8Match[1].trim();
    }
  }
  const plainMatch = /filename="?([^";]+)"?/i.exec(headerValue);
  if (plainMatch?.[1]) {
    return plainMatch[1].trim();
  }
  return fallbackName;
}

function triggerBrowserBlobDownload(blob: Blob, filename: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return filename;
  }
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  window.setTimeout(() => {
    anchor.remove();
    window.URL.revokeObjectURL(url);
  }, 1500);
  return filename;
}

function downloadBlobResponse(
  response: AxiosResponse<Blob>,
  fallbackFilename: string,
): string {
  const headers = response.headers as Record<string, unknown> | undefined;
  const disposition =
    headers?.['content-disposition'] ?? headers?.['Content-Disposition'];
  const filename = parseFilenameFromContentDisposition(
    disposition,
    fallbackFilename,
  );
  return triggerBrowserBlobDownload(response.data, filename);
}

const EXCEL_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_BASE64_FALLBACK_FILE_BYTES = 14 * 1024 * 1024;

interface ExcelUploadJsonPayload {
  filePath?: string;
  bucketId?: string;
  fileBase64?: string;
  fileName: string;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => {
      reject(new Error(`读取文件 ${file.name} 失败，请重试。`));
    };
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = raw.indexOf(',');
      const base64 = commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw;
      if (!base64) {
        reject(new Error(`文件 ${file.name} 内容为空。`));
        return;
      }
      resolve(base64);
    };
    reader.readAsDataURL(file);
  });
}

async function prepareWorkflowExcelUploadPayload(
  file: File,
  scope: string,
): Promise<ExcelUploadJsonPayload> {
  if (!file || file.size <= 0) {
    throw new Error('所选 Excel 文件为空，请重新选择有效文件。');
  }

  try {
    const dataloom = await getDataloom();
    const bucketId = getDefaultBucketId();
    if (bucketId) {
      const ext = /\.xls$/i.test(file.name) ? 'xls' : 'xlsx';
      const storagePath = `replenishment-workflow/uploads/${scope}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { data, error } = await dataloom.storage
        .from(bucketId)
        .uploadFile(file, {
          filePath: storagePath,
          contentType: file.type || EXCEL_MIME_TYPE,
          upsert: true,
        });
      if (!error && data?.file_path) {
        return {
          filePath: data.file_path,
          bucketId: data.bucket_id || bucketId,
          fileName: file.name,
        };
      }
      logger.warn(
        '[replenishment-workflow] 对象存储上传失败，尝试 JSON 直传兜底',
        error,
      );
    } else {
      logger.warn(
        '[replenishment-workflow] 未获取到默认存储桶 ID，尝试 JSON 直传兜底',
      );
    }
  } catch (err) {
    logger.warn(
      '[replenishment-workflow] 对象存储上传异常，尝试 JSON 直传兜底',
      err,
    );
  }

  if (file.size > MAX_BASE64_FALLBACK_FILE_BYTES) {
    throw new Error(
      `对象存储上传失败且当前文件过大（${(file.size / 1024 / 1024).toFixed(1)} MB），请重试上传，或在阶段①切换为「链接图」导出后再上传。`,
    );
  }

  const fileBase64 = await readFileAsBase64(file);
  return {
    fileBase64,
    fileName: file.name,
  };
}

// ---------------------------------------------------------------------------
// REST API 调用封装
// ---------------------------------------------------------------------------

export async function listBatches(
  limit = 50,
  signal?: AbortSignal,
): Promise<ReplenishmentBatchViewDto[]> {
  const { data } = await axiosForBackend.get<{
    batches: ReplenishmentBatchViewDto[];
  }>(`${API_BASE}/batches`, {
    params: { limit },
    signal,
  });
  return Array.isArray(data?.batches) ? data.batches : [];
}

export async function createBatch(
  body: CreateBatchInput,
): Promise<{
  batch: ReplenishmentBatchViewDto;
  summary: ReplenishmentBatchSummaryDto;
}> {
  const { data } = await axiosForBackend.post<{
    batch: ReplenishmentBatchViewDto;
    summary: ReplenishmentBatchSummaryDto;
  }>(`${API_BASE}/batches`, body);
  return data;
}

export async function getBatchDetail(
  batchId: string,
  signal?: AbortSignal,
): Promise<BatchDetailResponse> {
  const { data } = await axiosForBackend.get<BatchDetailResponse>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}`,
    { signal },
  );
  return data;
}

export async function exportDecisionExcel(
  batchId: string,
  mode: 'initial' | 'latest',
  orderDate?: string | null,
  imageMode: WorkflowExcelImageMode = 'embed',
): Promise<string> {
  const fallbackName = buildWorkflowExportFileName(
    mode === 'latest' ? 'decision_ao' : 'decision',
    orderDate,
  );
  const response = await axiosForBackend.get<Blob>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/export/decision`,
    {
      params: { mode, imageMode },
      responseType: 'blob',
    },
  );
  return downloadBlobResponse(response, fallbackName);
}

export async function uploadDecisionExcel(
  batchId: string,
  file: File,
): Promise<DecisionUploadParseResult> {
  const payload = await prepareWorkflowExcelUploadPayload(
    file,
    `decision/${encodeURIComponent(batchId)}`,
  );
  const { data } = await axiosForBackend.post<DecisionUploadParseResult>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/upload/decision`,
    payload,
  );
  return data;
}

export async function patchBatchRows(
  batchId: string,
  updates: PatchDecisionRowItem[],
  roundAllTo20 = false,
): Promise<{
  rows: ReplenishmentDecisionRowDto[];
  validation: DecisionValidationSummary;
  summary: ReplenishmentBatchSummaryDto;
}> {
  const { data } = await axiosForBackend.patch<{
    rows: ReplenishmentDecisionRowDto[];
    validation: DecisionValidationSummary;
    summary: ReplenishmentBatchSummaryDto;
  }>(`${API_BASE}/batches/${encodeURIComponent(batchId)}/rows`, {
    updates,
    roundAllTo20,
  });
  return data;
}

export async function applyRemarkInstructions(
  batchId: string,
  mode: 'apply_all' | 'ignore_all',
): Promise<{
  rows: ReplenishmentDecisionRowDto[];
  validation: DecisionValidationSummary;
  summary: ReplenishmentBatchSummaryDto;
}> {
  const { data } = await axiosForBackend.post<{
    rows: ReplenishmentDecisionRowDto[];
    validation: DecisionValidationSummary;
    summary: ReplenishmentBatchSummaryDto;
  }>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/apply-remark-instructions`,
    { mode },
  );
  return data;
}

export async function advanceToMolding(
  batchId: string,
): Promise<{ batch?: ReplenishmentBatchViewDto }> {
  const { data } = await axiosForBackend.post<{
    batch?: ReplenishmentBatchViewDto;
  }>(`${API_BASE}/batches/${encodeURIComponent(batchId)}/advance-to-molding`);
  return data;
}

export async function listMoldingRules(
  search?: string,
  signal?: AbortSignal,
): Promise<{
  rules: MoldingRuleEntityDto[];
  total: number;
  lastSyncedAt: string | null;
}> {
  const { data } = await axiosForBackend.get<{
    rules: MoldingRuleEntityDto[];
    total: number;
    lastSyncedAt: string | null;
  }>(`${API_BASE}/molding-rules`, {
    params: search?.trim() ? { search: search.trim() } : undefined,
    signal,
  });
  return {
    rules: Array.isArray(data?.rules) ? data.rules : [],
    total: typeof data?.total === 'number' ? data.total : 0,
    lastSyncedAt: data?.lastSyncedAt ?? null,
  };
}

export async function downloadMoldingRulesTemplate(): Promise<string> {
  const response = await axiosForBackend.get<Blob>(
    `${API_BASE}/molding-rules/template`,
    { responseType: 'blob' },
  );
  return downloadBlobResponse(response, '补货规则-注塑配码模板.xlsx');
}

export async function syncMoldingRulesFromFeishu(): Promise<FeishuSyncRulesResponse> {
  const { data } = await axiosForBackend.post<FeishuSyncRulesResponse>(
    `${API_BASE}/molding-rules/sync-feishu`,
  );
  return data;
}

export async function uploadMoldingRulesExcel(
  file: File,
): Promise<{ synced: true; count: number; rules: MoldingRuleEntityDto[] }> {
  const payload = await prepareWorkflowExcelUploadPayload(file, 'molding-rules');
  const { data } = await axiosForBackend.post<{
    synced: true;
    count: number;
    rules: MoldingRuleEntityDto[];
  }>(`${API_BASE}/molding-rules/upload`, payload);
  return data;
}

export async function updateMoldingRule(
  ruleId: string,
  body: PatchMoldingRuleInput,
): Promise<{ rule: MoldingRuleEntityDto }> {
  const { data } = await axiosForBackend.patch<{ rule: MoldingRuleEntityDto }>(
    `${API_BASE}/molding-rules/${encodeURIComponent(ruleId)}`,
    body,
  );
  return data;
}

export async function runMolding(
  batchId: string,
  selectedTopupSkus?: string[],
): Promise<{
  batch: ReplenishmentBatchViewDto;
  moldingRun: MoldingRunDto;
  rows: ReplenishmentDecisionRowDto[];
}> {
  const { data } = await axiosForBackend.post<{
    batch: ReplenishmentBatchViewDto;
    moldingRun: MoldingRunDto;
    rows: ReplenishmentDecisionRowDto[];
  }>(`${API_BASE}/batches/${encodeURIComponent(batchId)}/molding/run`, {
    selectedTopupSkus,
  });
  return data;
}

export async function exportMoldingExcel(
  batchId: string,
  orderDate?: string | null,
  imageMode: WorkflowExcelImageMode = 'embed',
): Promise<string> {
  const response = await axiosForBackend.get<Blob>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/export/molding`,
    { params: { imageMode }, responseType: 'blob' },
  );
  return downloadBlobResponse(
    response,
    buildWorkflowExportFileName('molding', orderDate),
  );
}

export async function patchMoldingAdjustments(
  batchId: string,
  adjustments: MoldingManualAdjustmentItem[],
): Promise<{
  batch: ReplenishmentBatchViewDto;
  moldingRun: MoldingRunDto;
  rows: ReplenishmentDecisionRowDto[];
  bitableSync: WorkflowBitableSyncResultDto;
}> {
  const { data } = await axiosForBackend.patch<{
    batch: ReplenishmentBatchViewDto;
    moldingRun: MoldingRunDto;
    rows: ReplenishmentDecisionRowDto[];
    bitableSync: WorkflowBitableSyncResultDto;
  }>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/molding/adjustments`,
    { adjustments },
  );
  return data;
}

export async function uploadMoldingAdjustmentsExcel(
  batchId: string,
  file: File,
): Promise<{
  batch: ReplenishmentBatchViewDto;
  moldingRun: MoldingRunDto;
  rows: ReplenishmentDecisionRowDto[];
  uploadSummary: MoldingAdjustmentUploadSummary;
  artifact: WorkflowArtifactDto;
  bitableSync: WorkflowBitableSyncResultDto;
}> {
  const payload = await prepareWorkflowExcelUploadPayload(
    file,
    `molding-adjustments/${encodeURIComponent(batchId)}`,
  );
  const { data } = await axiosForBackend.post<{
    batch: ReplenishmentBatchViewDto;
    moldingRun: MoldingRunDto;
    rows: ReplenishmentDecisionRowDto[];
    uploadSummary: MoldingAdjustmentUploadSummary;
    artifact: WorkflowArtifactDto;
    bitableSync: WorkflowBitableSyncResultDto;
  }>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/upload/molding-adjustments`,
    payload,
  );
  return data;
}

export async function exportSkuSummaryExcel(
  batchId: string,
  orderDate?: string | null,
  imageMode: WorkflowExcelImageMode = 'embed',
): Promise<string> {
  const response = await axiosForBackend.get<Blob>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/export/sku-summary`,
    { params: { imageMode }, responseType: 'blob' },
  );
  return downloadBlobResponse(
    response,
    buildWorkflowExportFileName('sku_summary', orderDate),
  );
}

export async function uploadNewProductsExcel(
  batchId: string,
  file: File,
): Promise<{
  newProducts: NewProductItemDto[];
  leaderConfig: LeaderReviewConfigDto;
  budgetPreview?: LeaderBudgetPreviewDto;
  missingCostSkus?: string[];
}> {
  const payload = await prepareWorkflowExcelUploadPayload(
    file,
    `new-products/${encodeURIComponent(batchId)}`,
  );
  const { data } = await axiosForBackend.post<{
    newProducts: NewProductItemDto[];
    leaderConfig: LeaderReviewConfigDto;
    budgetPreview?: LeaderBudgetPreviewDto;
    missingCostSkus?: string[];
  }>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/upload/new-products`,
    payload,
  );
  return data;
}

export async function patchLeaderConfig(
  batchId: string,
  body: Partial<LeaderReviewConfigDto>,
): Promise<{
  batch: ReplenishmentBatchViewDto;
  leaderConfig: LeaderReviewConfigDto;
  budgetPreview?: LeaderBudgetPreviewDto;
  missingCostSkus?: string[];
}> {
  const { data } = await axiosForBackend.patch<{
    batch: ReplenishmentBatchViewDto;
    leaderConfig: LeaderReviewConfigDto;
    budgetPreview?: LeaderBudgetPreviewDto;
    missingCostSkus?: string[];
  }>(`${API_BASE}/batches/${encodeURIComponent(batchId)}/leader-config`, body);
  return data;
}

export async function generateLeaderReview(
  batchId: string,
  submitApproval = false,
  imageMode: WorkflowExcelImageMode = 'embed',
): Promise<GenerateLeaderReviewResponse> {
  const { data } = await axiosForBackend.post<GenerateLeaderReviewResponse>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/generate/leader-review`,
    { submitApproval, imageMode },
  );
  return data;
}

export async function exportLeaderReviewExcel(
  batchId: string,
  orderDate?: string | null,
  imageMode: WorkflowExcelImageMode = 'embed',
): Promise<string> {
  const response = await axiosForBackend.get<Blob>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/export/leader-review`,
    { params: { imageMode }, responseType: 'blob' },
  );
  return downloadBlobResponse(
    response,
    buildWorkflowExportFileName('leader_review', orderDate),
  );
}

export async function archiveBatch(batchId: string): Promise<{
  batch: ReplenishmentBatchViewDto;
  artifacts: WorkflowArtifactDto[];
}> {
  const { data } = await axiosForBackend.post<{
    batch: ReplenishmentBatchViewDto;
    artifacts: WorkflowArtifactDto[];
  }>(`${API_BASE}/batches/${encodeURIComponent(batchId)}/archive`);
  return data;
}

export async function downloadArtifact(
  artifactId: string,
  fallbackName: string,
): Promise<string> {
  const response = await axiosForBackend.get<Blob>(
    `${API_BASE}/artifacts/${encodeURIComponent(artifactId)}/download`,
    { responseType: 'blob' },
  );
  return downloadBlobResponse(response, fallbackName);
}

export async function publishDecisionBitable(batchId: string): Promise<{
  batch: ReplenishmentBatchViewDto;
  bitableMeta: WorkflowBitableMetaDto;
  table: WorkflowBitableTableLinkDto;
}> {
  const { data } = await axiosForBackend.post<{
    batch: ReplenishmentBatchViewDto;
    bitableMeta: WorkflowBitableMetaDto;
    table: WorkflowBitableTableLinkDto;
  }>(`${API_BASE}/batches/${encodeURIComponent(batchId)}/bitable/publish-decision`);
  return data;
}

export async function pullDecisionBitable(
  batchId: string,
): Promise<
  DecisionUploadParseResult & {
    batch: ReplenishmentBatchViewDto;
    bitableMeta: WorkflowBitableMetaDto;
  }
> {
  const { data } = await axiosForBackend.post<
    DecisionUploadParseResult & {
      batch: ReplenishmentBatchViewDto;
      bitableMeta: WorkflowBitableMetaDto;
    }
  >(`${API_BASE}/batches/${encodeURIComponent(batchId)}/bitable/pull-decision`);
  return data;
}

export async function pullMoldingAdjustmentsBitable(
  batchId: string,
): Promise<{
  batch: ReplenishmentBatchViewDto;
  moldingRun: MoldingRunDto;
  rows: ReplenishmentDecisionRowDto[];
  changedCount: number;
  matchedRecordCount: number;
  bitableSync: WorkflowBitableSyncResultDto;
}> {
  const { data } = await axiosForBackend.post<{
    batch: ReplenishmentBatchViewDto;
    moldingRun: MoldingRunDto;
    rows: ReplenishmentDecisionRowDto[];
    changedCount: number;
    matchedRecordCount: number;
    bitableSync: WorkflowBitableSyncResultDto;
  }>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/bitable/pull-molding-adjustments`,
  );
  return data;
}

export async function publishMoldingSummaryBitable(batchId: string): Promise<{
  batch: ReplenishmentBatchViewDto;
  bitableMeta: WorkflowBitableMetaDto;
}> {
  const { data } = await axiosForBackend.post<{
    batch: ReplenishmentBatchViewDto;
    bitableMeta: WorkflowBitableMetaDto;
  }>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/bitable/publish-molding-summary`,
  );
  return data;
}

export async function publishLeaderReviewBitable(
  batchId: string,
  options?: {
    autoArchive?: boolean;
    submitApproval?: boolean;
    title?: string;
    imageMode?: WorkflowExcelImageMode;
  },
): Promise<{
  batch: ReplenishmentBatchViewDto;
  bitableMeta: WorkflowBitableMetaDto;
  missingCostSkus: string[];
  budgetPreview: LeaderBudgetPreviewDto;
  autoArchived: boolean;
  archiveExcelQueued?: boolean;
}> {
  const { data } = await axiosForBackend.post<{
    batch: ReplenishmentBatchViewDto;
    bitableMeta: WorkflowBitableMetaDto;
    missingCostSkus: string[];
    budgetPreview: LeaderBudgetPreviewDto;
    autoArchived: boolean;
    archiveExcelQueued?: boolean;
  }>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/bitable/publish-leader-review`,
    options ?? {},
  );
  return data;
}

export async function getBatchSyncProgress(
  batchId: string,
  signal?: AbortSignal,
): Promise<WorkflowSyncProgressDto | null> {
  const { data } = await axiosForBackend.get<WorkflowSyncProgressDto | null>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/sync-progress`,
    { signal },
  );
  return data ?? null;
}

export async function retryBatchArchiveExcels(
  batchId: string,
  imageMode?: WorkflowExcelImageMode,
): Promise<{ batch: ReplenishmentBatchViewDto; started: boolean }> {
  const { data } = await axiosForBackend.post<{
    batch: ReplenishmentBatchViewDto;
    started: boolean;
  }>(
    `${API_BASE}/batches/${encodeURIComponent(batchId)}/archive-excels/retry`,
    imageMode ? { imageMode } : {},
  );
  return data;
}

export async function deleteBatch(
  batchId: string,
  confirmArchived = false,
): Promise<{
  deleted: true;
  batchId: string;
  batchCode: string;
  bitableCleaned: boolean;
  warning?: string;
}> {
  const { data } = await axiosForBackend.delete<{
    deleted: true;
    batchId: string;
    batchCode: string;
    bitableCleaned: boolean;
    warning?: string;
  }>(`${API_BASE}/batches/${encodeURIComponent(batchId)}`, {
    params: confirmArchived ? { confirmArchived: 'true' } : undefined,
  });
  return data;
}
