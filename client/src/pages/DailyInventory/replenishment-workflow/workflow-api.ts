import { getDataloom } from '@/platform-kit/dataloom';
import { getActiveLocale, nfStatic, tdStatic, tfStatic, tStatic, type AppLocale } from '@/i18n';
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

const WORKFLOW_STAGES_EN: readonly WorkflowStageDef[] = [
  {
    stage: 1,
    shortTitle: 'Decision Sheet',
    title: '1. Decision Sheet',
    subtitle: 'V10 order suggestions & cloud sheet publish',
  },
  {
    stage: 2,
    shortTitle: 'Pull & Validate',
    title: '2. Pull & Validate',
    subtitle: 'Direct cloud sync, 6-rule check & remark parsing',
  },
  {
    stage: 3,
    shortTitle: 'Molding Solver',
    title: '3. Molding Solver',
    subtitle: 'Mold rule matching, grouping & make-up rerun',
  },
  {
    stage: 4,
    shortTitle: 'Round-2 & Summary',
    title: '4. Round-2 & SKU Summary',
    subtitle: 'Manual adjustments, AO backfill & sheet sync',
  },
  {
    stage: 5,
    shortTitle: 'Executive Review',
    title: '5. Executive Review',
    subtitle: 'New styles, budget scenarios & sign-off',
  },
  {
    stage: 6,
    shortTitle: 'Final Archive',
    title: '6. Final Archive',
    subtitle: 'Lock cloud sheets, archive Excels & cold storage',
  },
] as const;

export function getWorkflowStages(
  locale: AppLocale = getActiveLocale(),
): readonly WorkflowStageDef[] {
  return locale === 'en' ? WORKFLOW_STAGES_EN : WORKFLOW_STAGES;
}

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

const BATCH_STATUS_LABELS_EN: Readonly<
  Record<ReplenishmentBatchStatus, string>
> = {
  draft: 'Draft (Pending Export)',
  round1_exported: 'R1 Exported',
  round1_uploaded: 'R1 Synced',
  molding_done: 'Molding Done',
  round2_confirmed: 'R2 Confirmed',
  leader_ready: 'Review Ready',
  archived: 'Archived',
};

export function getBatchStatusLabel(
  status: ReplenishmentBatchStatus,
  locale: AppLocale = getActiveLocale(),
): string {
  const map = locale === 'en' ? BATCH_STATUS_LABELS_EN : BATCH_STATUS_LABELS;
  return map[status] || status;
}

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

const ARTIFACT_STAGE_LABELS_EN: Readonly<
  Record<WorkflowArtifactStage, string>
> = {
  decision_v1: '1. R1 Decision Sheet (Initial)',
  decision_upload_r1: '2. R1 Uploaded File',
  molding_v1: '3. Molding Workbook (7 Sheets)',
  decision_ao: '4. AO Decision Sheet (41 Cols)',
  decision_upload_r2: '4. R2 Uploaded File',
  molding_adjustments_upload: '4. R2 Adjustment File',
  sku_summary: '4. SKU Summary (25 Cols)',
  new_products_upload: '5. New Products File',
  leader_review: '5. Executive Review (6 Sheets)',
  archive_bundle: '6. Archive Index',
};

export function getArtifactStageLabel(
  stage: WorkflowArtifactStage,
  locale: AppLocale = getActiveLocale(),
): string {
  const map = locale === 'en' ? ARTIFACT_STAGE_LABELS_EN : ARTIFACT_STAGE_LABELS;
  return map[stage] || stage;
}

export const ORDER_ROUND_MODE_LABELS: Readonly<Record<OrderRoundMode, string>> =
  {
    first_active_round: '首轮有效单（默认）',
    current_round_only: '仅当前轮次',
    all_rounds_sum: '全轮次累计',
  };

const ORDER_ROUND_MODE_LABELS_EN: Readonly<Record<OrderRoundMode, string>> = {
  first_active_round: 'First Active Round (Default)',
  current_round_only: 'Current Round Only',
  all_rounds_sum: 'All Rounds Cumulative',
};

export function getOrderRoundModeLabel(
  mode: OrderRoundMode,
  locale: AppLocale = getActiveLocale(),
): string {
  const map =
    locale === 'en' ? ORDER_ROUND_MODE_LABELS_EN : ORDER_ROUND_MODE_LABELS;
  return map[mode] || mode;
}

export function getOrderRoundModeOptions(
  locale: AppLocale = getActiveLocale(),
): Array<{ value: OrderRoundMode; label: string }> {
  const map =
    locale === 'en' ? ORDER_ROUND_MODE_LABELS_EN : ORDER_ROUND_MODE_LABELS;
  return (Object.entries(map) as Array<[OrderRoundMode, string]>).map(
    ([value, label]) => ({ value, label }),
  );
}

const WORKFLOW_EXACT_EN: Record<string, string> = {
  配码范围: 'Molding Scope',
  模具基数与成组门槛: 'Mold Base & Group Threshold',
  并组红线: 'Merge Group Guardrail',
  拉码汇总: 'Size-Pull Summary',
  超产调剂: 'Overproduction Rebalance',
  配码汇总规模: 'Molding Scale Summary',
  历史拍板特例: 'Historical Overrides',
  原冷粘需求按20向上取整: 'Cemented demand rounded up to 20s',
  '原冷粘需求按 20 向上取整': 'Cemented demand rounded up to 20s',
  Excel手工二轮上传: 'Round-2 Excel Manual Upload',
  表格导入新品: 'Imported New Product Sheet',
  回填AO决策表: 'AO Decision Sheet',
  注塑配码清单: 'Injection Molding Workbook',
  'SKU汇总': 'SKU Summary',
  精简调整表: 'Compact Adjustment Sheet',
  二轮人工微调: 'Round-2 manual adjustment',
  '方案 A：仅 P0 断货保底': 'Plan A: P0 Stockout Protection Only',
  '方案 B：P0 + 新加色': 'Plan B: P0 + New Colors',
  '方案 C：P0 + 全部新品': 'Plan C: P0 + All New Styles',
  等待服务端预算核算结果: 'Waiting for server budget calculation',
  目标期: 'Target Period',
  '仅工艺为「注塑」的 SKU 参与配码；冷粘与待补 SKU 直接按决策量向上取整 20 下单。':
    'Only Injection Molding SKUs enter the solver; Cemented and Pending Craft SKUs are rounded up directly to multiples of 20.',
  '1 个模位 × 1 轮 = 110 双；每组 10~12 个模位且至少 4 个尺码，按偏差 1.5×Σ欠产 + 1.0×Σ超产 确定性择优（同分优先模位多）。':
    '1 mold slot x 1 round = 110 prs; each group uses 10-12 slots across >= 4 sizes, minimizing 1.5*under + 1.0*over (tie-breaker: more slots).',
  '严格先并组后拉码，仅配比规则明确声明「可通用配比」或跨款拉通的颜色可并组，组名全写所有参与颜色。':
    'Group first, then pull sizes. Only colors explicitly marked as shared ratio or cross-style mergeable may form a group.',
  '本次所有注塑组均已满足 ≥4 码且 ≥10 模门槛，无需额外拉码。':
    'All molding groups already meet >= 4 sizes and >= 10 molds; no extra size-pull required.',
  '本次无单码超产 >200 双需调剂记录。':
    'No single size exceeded > 200 prs overproduction requiring rebalance.',
  'AST-115 强制按注塑配码；AST-116 按规则表规格(40-45码)与工艺正常判定；AST-117-06 补登 2 个模位；AST-118 灰蓝锁定 10 模多轮。':
    'AST-115 forced to Injection Molding; AST-116 follows rule spec (40-45) & craft; AST-117-06 +2 slots; AST-118 Slate Blue locked to 10 molds/round.',
  '已同步云端工作表与制品': 'Synced cloud sheets & artifacts',
  '拉取多维表数据': 'Pull cloud sheet data',
  '计算二轮调整与AO列': 'Recalculate R2 adjustments & AO column',
  '同步生成并上传Excel制品': 'Generate & upload Excel artifacts',
};

export function translateWorkflowDynamicText(
  text: string | null | undefined,
  locale: AppLocale = getActiveLocale(),
): string {
  if (!text) return '';
  const raw = String(text);
  if (locale === 'zh-CN') return raw;
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  if (WORKFLOW_EXACT_EN[trimmed]) return WORKFLOW_EXACT_EN[trimmed];
  let out = tdStatic(trimmed, locale);
  if (!/[\u4e00-\u9fff]/.test(out)) return out;
  if (WORKFLOW_EXACT_EN[out]) return WORKFLOW_EXACT_EN[out];

  // Dynamic patterns from workflow-engine / injection-molding / validators
  const fourSiteTitle = out.match(/^(\d{4}-\d{2}-\d{2})\s*四国补货下单$/);
  if (fourSiteTitle) {
    return `${fourSiteTitle[1]} 4-Site Replenishment`;
  }

  const coldPull = out.match(
    /^冷粘同色仅\s*(\d+)\s*码\s*\(<(\d+)码\)，按尺码曲线从同 SKC 补齐 20 双步进\s*(\d+)\s*双$/,
  );
  if (coldPull) {
    return `Cemented color has only ${coldPull[1]} size(s) (<${coldPull[2]}); added ${coldPull[3]} prs (step 20) from sibling sizes via size curve.`;
  }

  const pullSummary = out.match(
    /^共拉起\s*(\d+)\s*个未下单码，合计\s*\+(\d+)\s*双（每码基数 110 双，达 ≥4 码且 ≥10 模立即停止）。$/,
  );
  if (pullSummary) {
    return `Pulled ${pullSummary[1]} un-ordered size(s), +${pullSummary[2]} prs total (110 prs/slot; stops once >=4 sizes & >=10 molds reached).`;
  }

  const rebalanceSummary = out.match(
    /^共触发\s*(\d+)\s*次组内超产 >200 双调剂/,
  );
  if (rebalanceSummary) {
    return `Triggered ${rebalanceSummary[1]} intra-group rebalance(s) for >200 prs overproduction (prioritizing adjacent un-ordered -> existing sizes -> reducing mold slots).`;
  }

  const scaleSummary = out.match(
    /^原始注塑需求\s*(\d+)\s*双（拉码后\s*(\d+)\s*双），共排\s*(\d+)\s*组，配码产量\s*(\d+)\s*双，取整 20 后最终下单\s*(\d+)\s*双；未配码\s*(\d+)\s*个 SKU。$/,
  );
  if (scaleSummary) {
    return `Orig molding demand ${scaleSummary[1]} prs (${scaleSummary[2]} prs post-pull), ${scaleSummary[3]} group(s), output ${scaleSummary[4]} prs, final rounded-20 order ${scaleSummary[5]} prs; ${scaleSummary[6]} unmatched SKU(s).`;
  }

  const pullLog = out.match(
    /^原组仅\s*(\d+)\s*码\s*\/\s*(\d+)\s*模位（(.+?)厂需 ≥(\d+)\s*码且 ≥(\d+)\s*模），拉起邻近码（.+?厂配比\s*(\d+)）→\s*现\s*(\d+)\s*码\s*\/\s*(\d+)\s*模$/,
  );
  if (pullLog) {
    return `Orig group had ${pullLog[1]} sizes / ${pullLog[2]} slots (${pullLog[3]} requires >=${pullLog[4]} sizes & >=${pullLog[5]} molds); pulled adjacent size (cap ${pullLog[6]}) -> now ${pullLog[7]} sizes / ${pullLog[8]} molds.`;
  }

  const unmatchedGroup = out.match(
    /^该组当前有需求\s*(\d+)\s*码，经拉码与多厂求解仍无法满足 ≥(\d+)\s*码且\s*(\d+)~(\d+)\s*模整组约束$/,
  );
  if (unmatchedGroup) {
    return `Group has ${unmatchedGroup[1]} active size(s); still cannot meet >=${unmatchedGroup[2]} sizes & ${unmatchedGroup[3]}-${unmatchedGroup[4]} molds across factories after pull.`;
  }

  const reb1 = out.match(
    /^([A-Z0-9-]+)\s*超产\s*(\d+)\s*双\s*\(>200\)，转 1 模给同组原未下单相邻码\s*([A-Z0-9-]+)/,
  );
  if (reb1) {
    return `${reb1[1]} overproduced by ${reb1[2]} prs (>200); shifted 1 slot to adjacent un-ordered ${reb1[3]} (group output unchanged).`;
  }

  const reb2 = out.match(
    /^([A-Z0-9-]+)\s*超产\s*(\d+)\s*双\s*\(>200\)，转 1 模给同组已有码\s*([A-Z0-9-]+)/,
  );
  if (reb2) {
    return `${reb2[1]} overproduced by ${reb2[2]} prs (>200); shifted 1 slot to existing ${reb2[3]} (post-transfer <=200 over, lower variance).`;
  }

  const reb3 = out.match(
    /^([A-Z0-9-]+)\s*超产\s*(\d+)\s*双\s*\(>200\)\s*且无合适接收方，组总模\s*(\d+)\s*>\s*10，减 1 模位降低偏差$/,
  );
  if (reb3) {
    return `${reb3[1]} overproduced by ${reb3[2]} prs (>200) with no receiver; reduced 1 slot (group molds ${reb3[3]} > 10).`;
  }

  // Validation messages
  const valMissing = out.match(
    /^(\S+)（([^）]+)）建议下单\s*(\d+)\s*双但尚未填写「确认」列$/,
  );
  if (valMissing) {
    return `${valMissing[1]} (${valMissing[2]}): suggested ${valMissing[3]} prs, missing Confirm (AK) action`;
  }
  const valInvalidAction = out.match(
    /^(\S+)（([^）]+)）「确认」列值「([^」]+)」无效，请选用标准下拉选项$/,
  );
  if (valInvalidAction) {
    return `${valInvalidAction[1]} (${valInvalidAction[2]}): invalid Confirm value "${valInvalidAction[3]}"`;
  }
  const valInvalidQty = out.match(
    /^(\S+)（([^）]+)）选择「⭐自填」但自填数量无效或 ≤ 0$/,
  );
  if (valInvalidQty) {
    return `${valInvalidQty[1]} (${valInvalidQty[2]}): Custom Qty selected but qty is invalid or <= 0`;
  }
  const valUnexpQty = out.match(
    /^(\S+)（([^）]+)）确认为「([^」]+)」却填写了自填数量\s*(.+)$/,
  );
  if (valUnexpQty) {
    const act = valUnexpQty[3] === '空' ? 'Empty' : tdStatic(valUnexpQty[3], locale);
    return `${valUnexpQty[1]} (${valUnexpQty[2]}): Confirm is "${act}" but Custom Qty ${valUnexpQty[4]} is filled`;
  }
  const valRemark = out.match(
    /^(\S+)（([^）]+)）备注包含\s*(\d+)\s*条补码指令尚未应用$/,
  );
  if (valRemark) {
    return `${valRemark[1]} (${valRemark[2]}): ${valRemark[3]} unapplied size-supplement instruction(s) in Remark`;
  }
  const valMult20 = out.match(
    /^(\S+)（([^）]+)）最终下单量\s*(\d+)\s*不是 20 的倍数$/,
  );
  if (valMult20) {
    return `${valMult20[1]} (${valMult20[2]}): final qty ${valMult20[3]} is not a multiple of 20`;
  }
  const valMixed = out.match(
    /^(\S+)\s*跨国家存在不同确认决策（([^）]+)）$/,
  );
  if (valMixed) {
    const mappedCountries = valMixed[2]
      .split(/[、,]/)
      .map((pair) => {
        const [cc, act] = pair.split(':');
        return `${cc}:${tdStatic(act, locale)}`;
      })
      .join(', ');
    return `${valMixed[1]} has mixed decisions across sites (${mappedCountries})`;
  }

  // Country list / phrase fallback
  out = out
    .replace(/泰国/g, 'Thailand')
    .replace(/菲律宾/g, 'Philippines')
    .replace(/印度尼西亚/g, 'Indonesia')
    .replace(/印尼/g, 'Indonesia')
    .replace(/马来西亚/g, 'Malaysia')
    .replace(/马来/g, 'Malaysia')
    .replace(/(\d{2,3}(?:\.\d+)?W?)码\*/g, '$1*')
    .replace(/、/g, ', ');

  return out;
}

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

export function formatWorkflowInt(
  value: number | null | undefined,
  locale: AppLocale = getActiveLocale(),
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '0';
  }
  return nfStatic(Math.round(value), { maximumFractionDigits: 0 }, locale);
}

export function formatWorkflowYuan(
  value: number | null | undefined,
  locale: AppLocale = getActiveLocale(),
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—';
  }
  return `¥${nfStatic(
    value,
    {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    },
    locale,
  )}`;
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
      const joined = respMsg.filter(Boolean).map((m) => tdStatic(String(m))).join('；');
      if (joined) return joined;
    } else if (typeof respMsg === 'string' && respMsg.trim()) {
      return tdStatic(respMsg.trim());
    }
    if (
      typeof errObj.response?.data?.error === 'string' &&
      errObj.response.data.error.trim()
    ) {
      return tdStatic(errObj.response.data.error.trim());
    }
    if (typeof errObj.message === 'string' && errObj.message.trim()) {
      return tdStatic(errObj.message.trim());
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
      reject(
        new Error(
          tfStatic('读取文件 {name} 失败，请重试。', 'Failed to read file {name}; please retry.', {
            name: file.name,
          }),
        ),
      );
    };
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = raw.indexOf(',');
      const base64 = commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw;
      if (!base64) {
        reject(
          new Error(
            tfStatic('文件 {name} 内容为空。', 'File {name} is empty.', {
              name: file.name,
            }),
          ),
        );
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
    throw new Error(
      tStatic('所选 Excel 文件为空，请重新选择有效文件。', 'Selected Excel file is empty. Please choose a valid file.'),
    );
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
      tfStatic(
        '对象存储上传失败且当前文件过大（{mb} MB），请重试上传，或在阶段①切换为「链接图」导出后再上传。',
        'Object storage upload failed and file is too large ({mb} MB). Please retry or export with "Image Formula" mode in Stage 1.',
        { mb: (file.size / 1024 / 1024).toFixed(1) },
      ),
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
