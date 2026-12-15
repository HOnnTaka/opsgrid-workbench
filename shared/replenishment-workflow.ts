/**
 * 补货下单全流程共享契约与确定性业务规则（阶段①~⑥唯一真相源）。
 *
 * 严格约束：
 * - 纯 TypeScript / ECMAScript，供 client 与 server 共同引用；
 * - 严禁引入 Node 内置模块或浏览器 DOM API。
 */

import {
  LOWERCASE_DISPLAY_STYLE_SET,
  formatDisplaySkuCode,
  formatDisplayStyleCode,
  normalizeStyleLookupKey,
} from './style-code-format';

// ---------------------------------------------------------------------------
// 1. 核心状态、枚举与国家规范
// ---------------------------------------------------------------------------

export type ReplenishmentBatchStatus =
  | 'draft'
  | 'round1_exported'
  | 'round1_uploaded'
  | 'molding_done'
  | 'round2_confirmed'
  | 'leader_ready'
  | 'archived';

export type QuantitySourceMode = 'v9_order_plan' | 'v10';

/** 判断补货批次是否处于 V10 取整口径（双端唯一真相源）。 */
export function isV10QuantityMode(
  mode?: QuantitySourceMode | string | null,
): boolean {
  return mode === 'v10';
}

export type OrderRoundMode =
  | 'first_active_round'
  | 'current_round_only'
  | 'all_rounds_sum';

/** 工作流导出 Excel 图片模式：'embed' = 高清原比例单元格随动内嵌，'formula' = =IMAGE() 链接图。 */
export type WorkflowExcelImageMode = 'embed' | 'formula';

export function normalizeWorkflowExcelImageMode(
  mode: unknown,
): WorkflowExcelImageMode {
  return mode === 'formula' ? 'formula' : 'embed';
}

/** 构造 Excel 原生 =IMAGE("...") 公式正文（不含前导 =）；非 http(s) 地址返回 null。 */
export function buildWorkflowExcelImageFormula(
  rawUrl: unknown,
): string | null {
  const cleanUrl = String(rawUrl ?? '').trim();
  if (!/^https?:\/\//i.test(cleanUrl)) return null;
  return `IMAGE("${cleanUrl.replace(/"/g, '""')}")`;
}

export const DECISION_ACTION_OPTIONS = [
  '✔下单',
  '×不下单',
  '⚪按50%下单',
  '⭐自填',
] as const;

export type DecisionAction = (typeof DECISION_ACTION_OPTIONS)[number] | '';

export type WorkflowCountryCode = 'PH' | 'ID' | 'TH' | 'MY';

export const WORKFLOW_COUNTRY_ORDER: readonly WorkflowCountryCode[] = [
  'PH',
  'ID',
  'TH',
  'MY',
] as const;

export const COUNTRY_DISPLAY_NAME: Readonly<Record<WorkflowCountryCode, string>> =
  {
    PH: '菲律宾',
    ID: '印度尼西亚',
    TH: '泰国',
    MY: '马来西亚',
  } as const;

export const COUNTRY_BADGE_STYLES: Readonly<
  Record<WorkflowCountryCode, { readonly bg: string; readonly fg: string }>
> = {
  PH: { bg: 'FFE8F0FE', fg: 'FF1A56B8' },
  TH: { bg: 'FFFDECEA', fg: 'FFB3261E' },
  ID: { bg: 'FFE6F4EA', fg: 'FF137333' },
  MY: { bg: 'FFF3EDFB', fg: 'FF6A3FA0' },
} as const;

const COUNTRY_ALIAS_MAP: ReadonlyMap<string, WorkflowCountryCode> = new Map([
  ['PH', 'PH'],
  ['PHL', 'PH'],
  ['PHILIPPINE', 'PH'],
  ['PHILIPPINES', 'PH'],
  ['菲律宾', 'PH'],
  ['菲律賓', 'PH'],
  ['菲', 'PH'],
  ['ID', 'ID'],
  ['IDN', 'ID'],
  ['INDONESIA', 'ID'],
  ['印度尼西亚', 'ID'],
  ['印度尼西亞', 'ID'],
  ['印尼', 'ID'],
  ['TH', 'TH'],
  ['THA', 'TH'],
  ['THAI', 'TH'],
  ['THAILAND', 'TH'],
  ['泰国', 'TH'],
  ['泰國', 'TH'],
  ['泰', 'TH'],
  ['MY', 'MY'],
  ['MYS', 'MY'],
  ['MALAYSIA', 'MY'],
  ['马来西亚', 'MY'],
  ['馬來西亞', 'MY'],
  ['马来', 'MY'],
  ['馬來', 'MY'],
  ['马', 'MY'],
  ['馬', 'MY'],
]);

/** 解析国家编码或中文/别名，返回标准四站编码；无法识别返回 null。 */
export function parseWorkflowCountryCode(
  input: unknown,
): WorkflowCountryCode | null {
  const normalized = String(input ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, '');
  if (!normalized) return null;
  return COUNTRY_ALIAS_MAP.get(normalized) ?? null;
}

export const DECISION_SHEET_NAME = '补货清单' as const;
export const DECISION_CONFIRM_LIST_FORMULA =
  '"✔下单,×不下单,⚪按50%下单,⭐自填"' as const;
export const DECISION_BITABLE_ROW_KEY_FIELD = '行标识' as const;
export const BITABLE_RETENTION_DAYS = 90 as const;

/** 从批次号 `BH-20261125-01` 提取紧凑后缀 `261125-01`，用于保证 Base 内表名全局唯一且不超长。 */
export function extractCompactBatchSuffix(
  batchCode: string,
  orderDate?: string | null,
): string {
  const cleaned = String(batchCode ?? '').trim();
  const match = /^BH-(\d{8})-(\d+)$/i.exec(cleaned);
  if (match) {
    return `${match[1].slice(2)}-${match[2]}`;
  }
  const compactDate = String(orderDate ?? '')
    .replace(/[^0-9]/g, '')
    .slice(2, 8);
  const safeTail = cleaned.replace(/[^A-Za-z0-9_-]+/g, '').slice(-10);
  if (compactDate && safeTail) return `${compactDate}-${safeTail}`;
  return safeTail || compactDate || '01';
}

/** 构造左侧日期文件夹名：首批用 `YYYY-MM-DD`，同日第 2+ 批自动附带批号后缀避免重名混淆。 */
export function buildBitableFolderName(
  orderDate: string,
  batchCode: string,
  isFirstBatchOfDay: boolean,
): string {
  const dateLabel = String(orderDate ?? '').trim() || '未定日期';
  if (isFirstBatchOfDay) return dateLabel;
  const suffix = String(batchCode ?? '').trim();
  return suffix ? `${dateLabel} · ${suffix}` : dateLabel;
}

const BITABLE_TABLE_PREFIX_MAP: Readonly<
  Record<WorkflowBitableTableKey, string>
> = {
  decision: '01_决策表',
  molding: '02_注塑配码',
  sku_summary: '03_SKU汇总',
  leader_detail: '04_领导审核明细',
  leader_budget: '05_预算与口径',
};

/** 构造在飞书 Base 内全局唯一的表名。 */
export function buildBitableTableName(
  key: WorkflowBitableTableKey,
  batchCode: string,
  orderDate?: string | null,
): string {
  const prefix = BITABLE_TABLE_PREFIX_MAP[key];
  const suffix = extractCompactBatchSuffix(batchCode, orderDate);
  return `${prefix}_${suffix}`;
}

/** 拼接多维表格直达链接（支持指定 table 与 view）。 */
export function buildFeishuBitableUrl(
  originOrBaseUrl: string,
  baseToken: string,
  tableId?: string | null,
  viewId?: string | null,
): string {
  const raw = String(originOrBaseUrl ?? '').trim().replace(/\/+$/, '');
  const basePath = raw.includes(`/base/${baseToken}`)
    ? raw.split('?')[0]
    : `${raw || 'https://example.invalid'}/base/${baseToken}`;
  const params: string[] = [];
  if (tableId) params.push(`table=${encodeURIComponent(tableId)}`);
  if (viewId) params.push(`view=${encodeURIComponent(viewId)}`);
  return params.length > 0 ? `${basePath}?${params.join('&')}` : basePath;
}

// ---------------------------------------------------------------------------
// 2. 41 列决策表契约与 DTO 定义
// ---------------------------------------------------------------------------

export type WorkflowCraftType = '注塑' | '冷粘' | '待补';

export interface RemarkSupplementInstruction {
  size: string;
  sizeNumber: number;
  mode: 'set' | 'delta';
  /** mode='set' 时为目标下单双数；mode='delta' 时为增减双数（可正可负）。 */
  qty: number;
  rawSegment: string;
}

export type RemarkInstructionProgress =
  | { state: 'applied' }
  | { state: 'partial'; reducedQty: number };

export function remarkInstructionKey(instruction: RemarkSupplementInstruction): string {
  return JSON.stringify([normalizeSizeMatchKey(instruction.size), instruction.mode, instruction.qty]);
}

export interface ParsedDecisionRemark {
  raw: string;
  cleanedText: string;
  skippedTraceLines: string[];
  supplementInstructions: RemarkSupplementInstruction[];
  moldingHints: string[];
  statusNotes: string[];
}

export interface ReplenishmentDecisionRowDto {
  id: string;
  batchId: string;
  // 41 列决策表数据字段（顺序对应 A~AO）
  urgency: number;
  spu: string;
  color: string;
  size: string;
  skuImage?: string | null;
  sku: string;
  countryCode: WorkflowCountryCode;
  tier: string;
  stylePosition: string;
  craftType: WorkflowCraftType;
  /** 保留原始精细工艺分类（如 休闲冷粘 / 跑鞋 / 冷粘 / 注塑），供汇总报表展示。 */
  pmcCraft?: string | null;
  demandTrack: string;
  trackDiffPercent: number | null;
  realDailySales: number;
  localStock: number;
  inTransitStock: number;
  allocatedProduction: number;
  totalSupply: number;
  stockoutDate: string | null;
  blankDays: number | null;
  coverageDays: number | null;
  planTrackDemand: number;
  targetTrackDemand: number | null;
  v10OrderQty: number;
  planTrackQty: number;
  stockoutLostSales: number;
  grossDemand: number;
  poolDeduction: number;
  suggestedQty: number;
  currentLastStockoutPlan: string | null;
  currentLastStockoutTarget: string | null;
  postOrderSellUntilReal: string | null;
  postOrderSellUntilTarget: string | null;
  fullCycleEndDate: string | null;
  compareFullCycle: string | null;
  exceptionNote: string | null;
  otherNote: string | null;
  decisionAction: DecisionAction;
  customQty: number | null;
  remark: string | null;
  prevDecisionText: string | null;
  moldedTotalQty: number | null;
  // 流程运行期扩展元数据
  rawSuggestedQty: number;
  finalQty: number;
  costYuan: number | null;
  imageUrl: string | null;
  isRemarkAddedRow: boolean;
  sourceOrderDate: string | null;
  parsedRemark: ParsedDecisionRemark | null;
  remarkInstructionsApplied: boolean;
  /** 按语义而非输入顺序保存补码进度；部分扣减记录累计已扣双数。 */
  remarkInstructionProgress?: Record<string, RemarkInstructionProgress>;
  sortOrder: number;
  moldingBackfillOrig?: {
    decisionAction: DecisionAction;
    customQty: number | null;
    finalQty: number;
    remark: string | null;
  } | null;
}

/** 编辑或重传备注时，只保留仍存在的指令进度；兼容旧批次的整行标记。 */
export function retainRemarkInstructionProgress(
  row: Pick<ReplenishmentDecisionRowDto,
    'remark' | 'parsedRemark' | 'remarkInstructionsApplied' | 'remarkInstructionProgress'>,
  next: ParsedDecisionRemark,
): ReplenishmentDecisionRowDto['remarkInstructionProgress'] {
  const previous = row.parsedRemark ?? parseDecisionRemark(row.remark);
  const previousKeys = new Set(previous.supplementInstructions.map(remarkInstructionKey));
  const retained: Record<string, RemarkInstructionProgress> = {};
  for (const instruction of next.supplementInstructions) {
    const key = remarkInstructionKey(instruction);
    if (!previousKeys.has(key)) continue;
    const progress = row.remarkInstructionProgress?.[key];
    if (row.remarkInstructionsApplied) retained[key] = { state: 'applied' };
    else if (progress) retained[key] = progress;
  }
  return Object.keys(retained).length ? retained : undefined;
}

export type DecisionSheetColumnKey =
  | 'urgency'
  | 'spu'
  | 'color'
  | 'size'
  | 'skuImage'
  | 'sku'
  | 'countryCode'
  | 'tier'
  | 'stylePosition'
  | 'craftType'
  | 'demandTrack'
  | 'trackDiffPercent'
  | 'realDailySales'
  | 'localStock'
  | 'inTransitStock'
  | 'allocatedProduction'
  | 'totalSupply'
  | 'stockoutDate'
  | 'blankDays'
  | 'coverageDays'
  | 'planTrackDemand'
  | 'targetTrackDemand'
  | 'v10OrderQty'
  | 'planTrackQty'
  | 'stockoutLostSales'
  | 'grossDemand'
  | 'poolDeduction'
  | 'suggestedQty'
  | 'currentLastStockoutPlan'
  | 'currentLastStockoutTarget'
  | 'postOrderSellUntilReal'
  | 'postOrderSellUntilTarget'
  | 'fullCycleEndDate'
  | 'compareFullCycle'
  | 'exceptionNote'
  | 'otherNote'
  | 'decisionAction'
  | 'customQty'
  | 'remark'
  | 'prevDecisionText'
  | 'moldedTotalQty';

export interface DecisionSheetColumnMetadata {
  readonly colLetter: string;
  readonly key: DecisionSheetColumnKey;
  readonly label: string;
  readonly width: number;
  readonly headerBgHex: string;
  readonly headerFontSize: number;
  readonly align: 'left' | 'center' | 'right';
}

/** 严格对应示例 01_补货清单_决策表_示例.xlsx 的 41 列契约（A~AO）。 */
export const DECISION_SHEET_COLUMNS: readonly DecisionSheetColumnMetadata[] = [
  { colLetter: 'A', key: 'urgency', label: '紧急度', width: 11.0, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'left' },
  { colLetter: 'B', key: 'spu', label: '款号', width: 13.0, headerBgHex: 'FF16324F', headerFontSize: 10, align: 'left' },
  { colLetter: 'C', key: 'color', label: '颜色', width: 16.0, headerBgHex: 'FF16324F', headerFontSize: 10, align: 'left' },
  { colLetter: 'D', key: 'size', label: '尺码', width: 6.0, headerBgHex: 'FF16324F', headerFontSize: 10, align: 'left' },
  { colLetter: 'E', key: 'skuImage', label: 'SKU图片', width: 13.0, headerBgHex: 'FF16324F', headerFontSize: 10, align: 'left' },
  { colLetter: 'F', key: 'sku', label: 'SKU', width: 20.0, headerBgHex: 'FF1F4E79', headerFontSize: 10, align: 'left' },
  { colLetter: 'G', key: 'countryCode', label: '国家', width: 13.0, headerBgHex: 'FF1F4E79', headerFontSize: 10, align: 'center' },
  { colLetter: 'H', key: 'tier', label: '梯度', width: 7.0, headerBgHex: 'FF1F4E79', headerFontSize: 10, align: 'left' },
  { colLetter: 'I', key: 'stylePosition', label: '款式定位', width: 11.0, headerBgHex: 'FF1F4E79', headerFontSize: 10, align: 'left' },
  { colLetter: 'J', key: 'craftType', label: '类型', width: 11.5, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'left' },
  { colLetter: 'K', key: 'demandTrack', label: '取数轨', width: 12.0, headerBgHex: 'FF1F4E79', headerFontSize: 10, align: 'left' },
  { colLetter: 'L', key: 'trackDiffPercent', label: '双轨差', width: 9.0, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'center' },
  { colLetter: 'M', key: 'realDailySales', label: '真实日均', width: 10.0, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'center' },
  { colLetter: 'N', key: 'localStock', label: '本地', width: 7.0, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'center' },
  { colLetter: 'O', key: 'inTransitStock', label: '在途', width: 7.0, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'center' },
  { colLetter: 'P', key: 'allocatedProduction', label: '分到生产', width: 10.0, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'center' },
  { colLetter: 'Q', key: 'totalSupply', label: '全链路', width: 8.0, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'center' },
  { colLetter: 'R', key: 'stockoutDate', label: '断货日', width: 12.0, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'center' },
  { colLetter: 'S', key: 'blankDays', label: '空白天数', width: 10.0, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'center' },
  { colLetter: 'T', key: 'coverageDays', label: '覆盖天数', width: 10.0, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'center' },
  { colLetter: 'U', key: 'planTrackDemand', label: '计划轨需求', width: 12.0, headerBgHex: 'FF3E7CA6', headerFontSize: 10, align: 'center' },
  { colLetter: 'V', key: 'targetTrackDemand', label: '目标轨需求', width: 12.0, headerBgHex: 'FF3E7CA6', headerFontSize: 10, align: 'center' },
  { colLetter: 'W', key: 'v10OrderQty', label: 'V10下单量', width: 11.0, headerBgHex: 'FF3E7CA6', headerFontSize: 10, align: 'center' },
  { colLetter: 'X', key: 'planTrackQty', label: '计划轨量', width: 11.0, headerBgHex: 'FF3E7CA6', headerFontSize: 10, align: 'center' },
  { colLetter: 'Y', key: 'stockoutLostSales', label: '断货丢单', width: 10.0, headerBgHex: 'FF3E7CA6', headerFontSize: 10, align: 'center' },
  { colLetter: 'Z', key: 'grossDemand', label: '本次毛需求', width: 11.5, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'left' },
  { colLetter: 'AA', key: 'poolDeduction', label: '池抵扣', width: 11.5, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'left' },
  { colLetter: 'AB', key: 'suggestedQty', label: '建议下单量', width: 12.0, headerBgHex: 'FF3E7CA6', headerFontSize: 10, align: 'center' },
  { colLetter: 'AC', key: 'currentLastStockoutPlan', label: '现状最后断货日_计划轨', width: 20.0, headerBgHex: 'FF7EA8C4', headerFontSize: 10, align: 'center' },
  { colLetter: 'AD', key: 'currentLastStockoutTarget', label: '现状最后断货日_运营轨', width: 20.0, headerBgHex: 'FF7EA8C4', headerFontSize: 10, align: 'center' },
  { colLetter: 'AE', key: 'postOrderSellUntilReal', label: '补完后可卖到_真实日销', width: 11.5, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'left' },
  { colLetter: 'AF', key: 'postOrderSellUntilTarget', label: '补完后可卖到_目标日销', width: 11.5, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'left' },
  { colLetter: 'AG', key: 'fullCycleEndDate', label: '全周期终点', width: 11.5, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'left' },
  { colLetter: 'AH', key: 'compareFullCycle', label: '对比全周期', width: 11.5, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'left' },
  { colLetter: 'AI', key: 'exceptionNote', label: '异常标注', width: 15.0, headerBgHex: 'FFA0703C', headerFontSize: 10, align: 'left' },
  { colLetter: 'AJ', key: 'otherNote', label: '其他标注', width: 22.0, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'left' },
  { colLetter: 'AK', key: 'decisionAction', label: '确认', width: 15.0, headerBgHex: 'FF7A5C9E', headerFontSize: 10, align: 'center' },
  { colLetter: 'AL', key: 'customQty', label: '自填数量', width: 11.0, headerBgHex: 'FF7A5C9E', headerFontSize: 10, align: 'center' },
  { colLetter: 'AM', key: 'remark', label: '备注', width: 24.0, headerBgHex: 'FF2E6DA4', headerFontSize: 10, align: 'left' },
  { colLetter: 'AN', key: 'prevDecisionText', label: '上一版决策', width: 22.0, headerBgHex: 'FF7F5F00', headerFontSize: 10, align: 'center' },
  { colLetter: 'AO', key: 'moldedTotalQty', label: '配码后下单量(四国合计)', width: 15.0, headerBgHex: 'FF1F4E3D', headerFontSize: 9, align: 'center' },
] as const;

export type ReplenishmentBatchSummaryDto = {
  totalRows: number;
  uniqueSkuCount: number;
  totalSuggestedQty: number;
  totalFinalQty: number;
  moldedSkuCount: number;
  coldCementSkuCount: number;
  missingDecisionCount: number;
  blockingErrorCount: number;
  warningCount: number;
  totalEstimatedAmountYuan?: number;
};

export type WorkflowBitableTableKey =
  | 'decision'
  | 'molding'
  | 'sku_summary'
  | 'leader_detail'
  | 'leader_budget';

export type WorkflowBitableStatus =
  | 'none'
  | 'active'
  | 'locked'
  | 'pruned_to_excel';

export type WorkflowBitableImageSyncStatus =
  | 'idle'
  | 'syncing'
  | 'done'
  | 'partial';

export interface WorkflowBitableTableLinkDto {
  key: WorkflowBitableTableKey;
  tableId: string;
  tableName: string;
  url: string;
  defaultViewId?: string | null;
  views?: Record<string, string>;
  rowCount: number;
  lastSyncedAt: string;
  locked: boolean;
}

export interface WorkflowBitableSyncFingerprintsDto {
  decision?: string;
  moldingSummary?: string;
}

export type WorkflowSyncTaskKind =
  | 'publish_decision'
  | 'pull_molding'
  | 'publish_molding'
  | 'publish_leader_review'
  | 'archive_excel';

export type WorkflowSyncTaskState = 'idle' | 'running' | 'done' | 'error';

export interface WorkflowSyncProgressStepDto {
  key: string;
  label: string;
  status: 'pending' | 'running' | 'done' | 'skipped' | 'error';
  detail?: string | null;
}

export interface WorkflowArchiveExcelProgressDto {
  state: WorkflowSyncTaskState;
  completedCount: number;
  totalCount: number;
  currentLabel: string;
  errorMessage?: string | null;
  updatedAt: string;
}

export interface WorkflowSyncProgressDto {
  taskId: string;
  kind: WorkflowSyncTaskKind;
  state: WorkflowSyncTaskState;
  percent: number;
  currentStepLabel: string;
  detail?: string | null;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string | null;
  steps: WorkflowSyncProgressStepDto[];
  archiveExcel?: WorkflowArchiveExcelProgressDto | null;
}

export interface WorkflowBitableMetaDto {
  baseToken: string;
  baseUrl: string;
  folderBlockId: string | null;
  folderName: string | null;
  indexRecordId?: string | null;
  status: WorkflowBitableStatus;
  imageSyncStatus: WorkflowBitableImageSyncStatus;
  imageSyncRunId?: string;
  lastPushedAt?: string | null;
  lastPulledAt?: string | null;
  lockedAt?: string | null;
  prunedAt?: string | null;
  syncFingerprints?: WorkflowBitableSyncFingerprintsDto;
  archiveExcelStatus?: WorkflowSyncTaskState;
  archiveExcelProgress?: Omit<WorkflowArchiveExcelProgressDto, 'state'> | null;
  archiveExcelRequest?: {
    imageMode: WorkflowExcelImageMode;
    actor?: { userId: string | null; userName: string | null; roles?: string[] };
    skipBackgroundPrune?: boolean;
  };
  archiveExcelLease?: { ownerId: string; expiresAt: string } | null;
  tables: Partial<Record<WorkflowBitableTableKey, WorkflowBitableTableLinkDto>>;
}

export type WorkflowBitableSyncStatus = 'synced' | 'skipped' | 'failed';

export interface WorkflowBitableSyncResultDto {
  status: WorkflowBitableSyncStatus;
  message?: string | null;
}

export interface ReplenishmentBatchDto {
  id: string;
  batchCode: string;
  orderDate: string;
  snapshotVersion: string;
  snapshotDate: string;
  quantitySourceMode: QuantitySourceMode;
  orderRoundMode: OrderRoundMode;
  status: ReplenishmentBatchStatus;
  prevBatchId: string | null;
  budgetYuan: number | null;
  p0CutoffDate?: string | null;
  approvalRequestId: string | null;
  summary: ReplenishmentBatchSummaryDto | null;
  bitableMeta?: WorkflowBitableMetaDto | null;
  bitablePrunedAt?: string | null;
  archivedAt: string | null;
  archiveBucket: 'active' | 'over_2_months';
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NewProductItemDto {
  id?: string;
  sku: string;
  spu: string;
  color: string;
  size: string;
  craftType: WorkflowCraftType | string;
  sourceType: '新品首单' | '新加色';
  costYuan: number | null;
  imageUrl?: string | null;
  qtyByCountry: Partial<Record<WorkflowCountryCode, number>>;
  totalQty: number;
  note?: string | null;
}

export interface LeaderReviewConfigDto {
  batchId?: string;
  budgetYuan: number | null;
  p0CutoffDate: string;
  marchMidCutoffDate?: string;
  marchTailDays?: number;
  newColorStyles?: string[];
  tail10BySku?: Record<string, number>;
  newProducts?: NewProductItemDto[];
  craftOverrides?: Record<string, WorkflowCraftType>;
}

export type WorkflowArtifactStage =
  | 'decision_v1'
  | 'decision_upload_r1'
  | 'molding_v1'
  | 'decision_ao'
  | 'decision_upload_r2'
  | 'molding_adjustments_upload'
  | 'new_products_upload'
  | 'sku_summary'
  | 'leader_review'
  | 'archive_bundle';

export interface WorkflowArtifactDto {
  id: string;
  batchId: string;
  stage: WorkflowArtifactStage;
  fileName: string;
  bucketId?: string | null;
  filePath: string;
  signedUrl?: string | null;
  sizeBytes: number;
  sha256?: string | null;
  isLatest: boolean;
  createdBy: string | null;
  createdByName?: string | null;
  createdAt: string;
}

export interface DecisionUploadDiffItem {
  sku: string;
  countryCode: WorkflowCountryCode;
  prevAction: DecisionAction;
  nextAction: DecisionAction;
  prevFinalQty: number;
  nextFinalQty: number;
  prevRemark: string | null;
  nextRemark: string | null;
}

export interface DecisionRemarkChangeRecord {
  sourceRowNumber: number;
  sourceSku: string;
  countryCode: WorkflowCountryCode;
  targetSize: string;
  targetSku: string | null;
  action: 'update_existing' | 'create_new_row' | 'unresolved';
  qty: number;
  delta?: number;
  rawText: string;
}

/** 备注补码跨四国分摊所需的真实日均权重索引（V10 §9.4）。 */
export interface RemarkDailyWeightIndex {
  bySku?: Readonly<Record<string, Partial<Record<WorkflowCountryCode, number>>>>;
  bySpuColor?: Readonly<
    Record<string, Partial<Record<WorkflowCountryCode, number>>>
  >;
  bySpu?: Readonly<Record<string, Partial<Record<WorkflowCountryCode, number>>>>;
}

export interface MutableRemarkDailyWeightIndex {
  bySku: Record<string, Partial<Record<WorkflowCountryCode, number>>>;
  bySpuColor: Record<string, Partial<Record<WorkflowCountryCode, number>>>;
  bySpu: Record<string, Partial<Record<WorkflowCountryCode, number>>>;
}

export interface DecisionUploadUnmatchedRow {
  rowNumber: number;
  sku: string;
  countryRaw: string;
  reason: string;
}

export interface DecisionUploadParseResult {
  totalParsedRows: number;
  matchedRows: number;
  updatedRowCount: number;
  addedRemarkRowCount: number;
  unmatchedRows: DecisionUploadUnmatchedRow[];
  remarkChanges: DecisionRemarkChangeRecord[];
  diffs: DecisionUploadDiffItem[];
  validation: DecisionValidationSummary;
  rows: ReplenishmentDecisionRowDto[];
}

export type MoldingAdjustmentUploadSourceFormat =
  | 'molding_workbook'
  | 'sku_summary'
  | 'decision_ao'
  | 'manual_sheet';

export interface MoldingAdjustmentUploadChangeItem {
  sku: string;
  spu: string;
  color: string;
  size: string;
  baselineOrderQty20: number;
  prevOrderQty20: number;
  nextOrderQty20: number;
  rawUploadedQty: number;
  wasRoundedTo20: boolean;
  reason: string;
}

export interface MoldingAdjustmentUploadUnmatchedRow {
  rowNumber: number;
  sheetName: string;
  sku: string;
  reason: string;
}

export interface MoldingAdjustmentUploadSummary {
  sourceFormat: MoldingAdjustmentUploadSourceFormat;
  sourceFormatLabel: string;
  parsedSheetNames: string[];
  totalParsedRows: number;
  matchedSkuCount: number;
  appliedAdjustmentCount: number;
  changedCount: number;
  removedCount: number;
  roundedTo20Count: number;
  changes: MoldingAdjustmentUploadChangeItem[];
  unmatchedRows: MoldingAdjustmentUploadUnmatchedRow[];
}

// ---------------------------------------------------------------------------
// 3. 硬规则纯函数
// ---------------------------------------------------------------------------

export {
  LOWERCASE_DISPLAY_STYLE_SET,
  formatDisplaySkuCode,
  formatDisplayStyleCode,
  normalizeStyleLookupKey,
};

/** 已确认的工艺冲突覆写清单（表1 与工厂实际工艺冲突；V10 中 AST-116 已在配码表恢复注塑 40-45 码）。 */
export const DEFAULT_CRAFT_OVERRIDES: Readonly<Record<string, WorkflowCraftType>> =
  {
    'AST-115': '注塑',
  } as const;

/**
 * 归一化工艺分类：
 * 1. 先查覆写表（含内置默认 `{ 'AST-115': '注塑' }`）；
 * 2. 含「注塑」→ `'注塑'`；
 * 3. 含「冷粘」→ `'冷粘'`；
 * 4. 其余 → `'待补'`。
 */
export function normalizeCraftType(
  raw: unknown,
  spu?: unknown,
  overrides?: Readonly<Record<string, WorkflowCraftType>>,
): WorkflowCraftType {
  const spuUpper = normalizeStyleLookupKey(spu);
  if (spuUpper) {
    if (overrides) {
      for (const [key, value] of Object.entries(overrides)) {
        if (normalizeStyleLookupKey(key) === spuUpper) {
          return value;
        }
      }
    }
    const builtIn = DEFAULT_CRAFT_OVERRIDES[spuUpper];
    if (builtIn) return builtIn;
  }

  const text = String(raw ?? '').trim();
  if (text.includes('注塑')) return '注塑';
  if (text.includes('冷粘')) return '冷粘';
  return '待补';
}

/**
 * 提取保留精细工艺分类（如「休闲冷粘」「跑鞋」「冷粘」「注塑」），供 SKU 汇总与领导版展示；
 * 若命中系统历史工艺覆写或手工覆写，则优先返回覆写工艺。
 */
export function normalizeDisplayCraftCategory(
  raw: unknown,
  spu?: unknown,
  overrides?: Readonly<Record<string, WorkflowCraftType>>,
): string {
  const spuUpper = normalizeStyleLookupKey(spu);
  if (spuUpper) {
    if (overrides) {
      for (const [key, value] of Object.entries(overrides)) {
        if (normalizeStyleLookupKey(key) === spuUpper) {
          return value;
        }
      }
    }
    const builtIn = DEFAULT_CRAFT_OVERRIDES[spuUpper];
    if (builtIn) return builtIn;
  }

  const text = String(raw ?? '')
    .trim()
    .replace(/注塑鞋/g, '注塑')
    .replace(/冷粘鞋/g, '冷粘');
  return text || '冷粘';
}

/** 向上取整到 20 的倍数；`<= 0` 或非有限数返回 0。 */
export function ceilTo20(qty: number): number {
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  // 消除二进制浮点精度误差（如 60.00000000000001），避免把整 20 倍数错误多进 20
  const nearestInt = Math.round(qty);
  const safeQty = Math.abs(qty - nearestInt) < 1e-9 ? nearestInt : qty;
  return Math.ceil(safeQty / 20) * 20;
}

/** 银行家舍入（半偶四舍五入）到 20 的倍数；`<= 0` 或非有限数返回 0（对齐 Python `round(x / 20) * 20` 保守备货折算口径）。 */
export function roundTo20(qty: number): number {
  if (!Number.isFinite(qty) || qty <= 0) return 0;
  const scaled = qty / 20;
  const floorVal = Math.floor(scaled);
  const diff = scaled - floorVal;
  let units: number;
  if (Math.abs(diff - 0.5) < 1e-9) {
    units = floorVal % 2 === 0 ? floorVal : floorVal + 1;
  } else {
    units = Math.round(scaled);
  }
  return Math.max(0, units * 20);
}

/** 默认 P0 断货保底截止日相对下单日的偏移天数（约两个月，贴近原 11/20 -> 01/20 口径与最短到仓周期）。 */
export const DEFAULT_P0_CUTOFF_OFFSET_DAYS = 60 as const;

/** 默认保守备货截断日相对下单日的偏移天数（120 天，覆盖 T2 105~110 天与非印尼 T1 116~119 天；11/20 + 120 天 = 03/20）。 */
export const DEFAULT_STOCK_CUTOFF_OFFSET_DAYS = 120 as const;

/** 保守备货方案默认扣减的备货末期天数。 */
export const DEFAULT_STOCK_TAIL_DAYS = 10 as const;

const WORKFLOW_ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const WORKFLOW_ONE_DAY_MS = 86_400_000;

function parseStrictIsoDateUtcMs(raw?: string | null): number | null {
  const trimmed = String(raw ?? '').trim().slice(0, 10);
  const match = WORKFLOW_ISO_DATE_RE.exec(trimmed);
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const ms = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(ms)) return null;
  const verify = new Date(ms);
  if (
    verify.getUTCFullYear() !== year ||
    verify.getUTCMonth() + 1 !== month ||
    verify.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

/** 校验并归一化严格 `YYYY-MM-DD` 日期串；空白或非法日历日返回 `null`。 */
export function normalizeWorkflowIsoDate(raw?: string | null): string | null {
  const ms = parseStrictIsoDateUtcMs(raw);
  if (ms === null) return null;
  return String(raw).trim().slice(0, 10);
}

/** 钳位保守备货扣减末期天数到 `[0, 60]` 的安全整数；空值或非有限数回退默认值。 */
export function clampStockTailDays(
  raw: unknown,
  fallback: number = DEFAULT_STOCK_TAIL_DAYS,
): number {
  const safeFallback = Math.min(60, Math.max(0, Math.round(fallback)));
  if (raw === null || raw === undefined || (typeof raw === 'string' && !raw.trim())) {
    return safeFallback;
  }
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) {
    return safeFallback;
  }
  return Math.min(60, Math.max(0, Math.round(num)));
}

/** 按 UTC 自然日安全加减 YYYY-MM-DD；非法日期原样返回。 */
export function addWorkflowIsoDays(isoDate: string, days: number): string {
  const ms = parseStrictIsoDateUtcMs(isoDate);
  if (ms === null || !Number.isFinite(days)) {
    return String(isoDate ?? '').trim().slice(0, 10);
  }
  const shifted = new Date(ms + Math.trunc(days) * WORKFLOW_ONE_DAY_MS);
  const y = String(shifted.getUTCFullYear()).padStart(4, '0');
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 按下单日动态推导默认 P0 断货截止日（orderDate + 60 天）；缺失有效下单日时兜底 `2027-01-20`。 */
export function resolveDefaultP0CutoffDate(orderDate?: string | null): string {
  const ms = parseStrictIsoDateUtcMs(orderDate);
  if (ms === null) return '2027-01-20';
  return addWorkflowIsoDays(String(orderDate).trim().slice(0, 10), DEFAULT_P0_CUTOFF_OFFSET_DAYS);
}

/** 按下单日动态推导默认保守备货截断日（orderDate + 120 天）；缺失有效下单日时兜底 `2027-03-20`。 */
export function resolveDefaultStockCutoffDate(orderDate?: string | null): string {
  const ms = parseStrictIsoDateUtcMs(orderDate);
  if (ms === null) return '2027-03-20';
  return addWorkflowIsoDays(String(orderDate).trim().slice(0, 10), DEFAULT_STOCK_CUTOFF_OFFSET_DAYS);
}

/** 按真实日期动态生成备货截止档位：`1~10日 -> M月初`，`11~20日 -> M月中`，`>=21日 -> M月底`。 */
export function formatStockBucketFromDate(isoDate?: string | null): string {
  const ms = parseStrictIsoDateUtcMs(isoDate);
  if (ms === null) return '';
  const dt = new Date(ms);
  const month = dt.getUTCMonth() + 1;
  const day = dt.getUTCDate();
  if (day <= 10) return `${month}月初`;
  if (day <= 20) return `${month}月中`;
  return `${month}月底`;
}

export interface ConservativeStockColumnNames {
  readonly bucketLabel: string;
  readonly qtyHeader: string;
  readonly ratioHeader: string;
  readonly amountHeader: string;
}

/** 按保守备货截断日生成动态展示列名（例如 2027-03-20 -> `若备货到3月中`，2027-04-13 -> `若备货到4月中`）。 */
export function buildConservativeStockColumnNames(
  cutoffDate?: string | null,
): ConservativeStockColumnNames {
  const bucketLabel = formatStockBucketFromDate(cutoffDate) || '目标期';
  return {
    bucketLabel,
    qtyHeader: `若备货到${bucketLabel}`,
    ratioHeader: `${bucketLabel}÷原单量`,
    amountHeader: `若${bucketLabel}金额`,
  };
}

/** 清洗尺码展示（去掉「色」前缀、「码」后缀、空白与分号，保留纯数字及 `40W` 宽楦后缀；非数字如 `均码` 原样保留）。 */
export function formatWorkflowSizeLabel(rawSize: unknown): string {
  const trimmed = String(rawSize ?? '').trim();
  if (!trimmed) return '';
  const cleaned = trimmed.replace(/^色/, '').replace(/[;；\s]+/g, '');
  if (!cleaned) return '';
  const matched = cleaned.match(/(\d+(?:\.\d+)?W?)/i);
  if (matched) {
    return matched[1].toUpperCase();
  }
  return cleaned;
}

/** 提取尺码中的数值部分用于升序排序；无数字置 9999（排最后）。 */
export function parseSizeNumber(size: unknown): number {
  const match = String(size ?? '').match(/(\d+)/);
  if (!match) return 9999;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : 9999;
}

export type WorkflowExportDeliverableKind =
  | 'decision'
  | 'decision_ao'
  | 'molding'
  | 'sku_summary'
  | 'leader_review';

export type WorkflowExportNamingStage = 'pending' | 'final';

export type WorkflowUploadArtifactKind =
  | 'decision_upload_r1'
  | 'decision_upload_r2'
  | 'molding_adjustments_upload'
  | 'new_products_upload';

/** 将下单日或日期字符串格式化为 8 位紧凑日期 `YYYYMMDD`；缺省取本地当天。 */
export function formatWorkflowOrderDateCompact(dateStr?: string | null): string {
  const cleaned = String(dateStr ?? '')
    .trim()
    .replace(/[^0-9]/g, '');
  if (cleaned.length >= 8) return cleaned.slice(0, 8);
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

/** 格式化为东八区（UTC+8）4 位紧凑时分 `HHmm`，非法输入返回 `0000`。 */
export function formatWorkflowTimeCompactCst(
  input?: Date | string | number | null,
): string {
  const date =
    input === undefined || input === null
      ? new Date()
      : input instanceof Date
        ? input
        : new Date(input);
  if (Number.isNaN(date.getTime())) return '0000';
  const cst = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const hh = String(cst.getUTCHours()).padStart(2, '0');
  const mm = String(cst.getUTCMinutes()).padStart(2, '0');
  return `${hh}${mm}`;
}

function normalizeTimeSuffix(
  stage: WorkflowExportNamingStage,
  timeTag?: string | null,
): string {
  if (stage === 'final') return '';
  const cleaned = String(timeTag ?? '').replace(/[^0-9]/g, '');
  return /^\d{4}$/.test(cleaned) ? `_${cleaned}` : '';
}

/** 按交接包编号（01~04）与东八区时分后缀生成标准导出文件名，定稿自动去掉过程时分。 */
export function buildWorkflowExportFileName(
  kind: WorkflowExportDeliverableKind,
  orderDate?: string | null,
  stage: WorkflowExportNamingStage = 'pending',
  options?: { timeTag?: string | null },
): string {
  const compactDate = formatWorkflowOrderDateCompact(orderDate);
  const timeSuffix = normalizeTimeSuffix(stage, options?.timeTag);
  switch (kind) {
    case 'decision':
      return stage === 'final'
        ? `01_补货清单_最终决策_${compactDate}.xlsx`
        : `01_补货清单_一轮待确认_${compactDate}${timeSuffix}.xlsx`;
    case 'decision_ao':
      return stage === 'final'
        ? `01_补货清单_最终决策_${compactDate}.xlsx`
        : `01_补货清单_回填AO_${compactDate}${timeSuffix}.xlsx`;
    case 'molding':
      return stage === 'final'
        ? `02_注塑配码清单_最终决策_${compactDate}.xlsx`
        : `02_注塑配码清单_待确认_${compactDate}${timeSuffix}.xlsx`;
    case 'sku_summary':
      return stage === 'final'
        ? `03_补货清单_SKU汇总_最终决策_${compactDate}.xlsx`
        : `03_补货清单_SKU汇总_${compactDate}${timeSuffix}.xlsx`;
    case 'leader_review':
      // 01_流程说明.md 阶段⑥：前 3 份归档加 _最终决策_，领导版保留 _待领导确认_
      return `04_补货下单确认汇总_待领导确认_${compactDate}${timeSuffix}.xlsx`;
  }
}

/** 统一规范上传留档原件文件名（带 01/02/05 编号、日期与时分，防止与系统导出撞名）。 */
export function buildWorkflowUploadArtifactFileName(
  kind: WorkflowUploadArtifactKind,
  orderDate?: string | null,
  options?: { timeTag?: string | null; originalName?: string | null },
): string {
  const compactDate = formatWorkflowOrderDateCompact(orderDate);
  const cleanedTag = String(options?.timeTag ?? '').replace(/[^0-9]/g, '');
  const timeSuffix = /^\d{4}$/.test(cleanedTag) ? `_${cleanedTag}` : '';
  const rawOriginal = String(options?.originalName ?? '').trim();
  const ext = /\.xls$/i.test(rawOriginal) ? '.xls' : '.xlsx';

  switch (kind) {
    case 'decision_upload_r1':
      return `01_一轮回填原件_${compactDate}${timeSuffix}${ext}`;
    case 'decision_upload_r2':
      return `01_二轮回填原件_${compactDate}${timeSuffix}${ext}`;
    case 'molding_adjustments_upload':
      return `02_二轮调整原件_${compactDate}${timeSuffix}${ext}`;
    case 'new_products_upload': {
      const prefix = `05_新品需求原件_${compactDate}${timeSuffix}`;
      const baseName = (rawOriginal.replace(/\\/g, '/').split('/').pop() ?? '')
        .replace(/[\x00-\x1f]/gu, '')
        .replace(/\.\.+/g, '')
        .replace(/\.(?:xlsx|xls)$/i, '')
        .trim()
        .replace(/^_+|_+$/g, '');
      if (!baseName || baseName.startsWith('05_新品需求原件_')) {
        return `${prefix}${ext}`;
      }
      const maxStemLen = Math.max(0, 180 - prefix.length - 1 - ext.length);
      const clippedStem = baseName.slice(0, maxStemLen).replace(/_+$/g, '');
      if (!clippedStem) {
        return `${prefix}${ext}`;
      }
      return `${prefix}_${clippedStem}${ext}`;
    }
  }
}

/**
 * 计算单行决策后的最终下单量；`⭐自填` 保留原值以便校验器抓出非 20 倍数警示。
 * V10 模式下 `⚪按50%下单` 仅做四舍五入精确整数（不单国 `ceilTo20` 防虚增），到下游按 SKU 四国合并后再取整 20。
 */
export function computeDecisionFinalQty(
  action: DecisionAction | string | null | undefined,
  suggestedQty: number,
  customQty?: number | null,
  quantitySourceMode: QuantitySourceMode = 'v9_order_plan',
): number {
  const safeSuggested =
    Number.isFinite(suggestedQty) && suggestedQty > 0 ? suggestedQty : 0;
  const act = String(action ?? '').trim();

  if (act === '✔下单' || act.startsWith('✔')) {
    return Math.round(safeSuggested);
  }
  if (act === '×不下单' || act.startsWith('×')) {
    return 0;
  }
  if (act === '⚪按50%下单' || act.startsWith('⚪')) {
    return isV10QuantityMode(quantitySourceMode)
      ? Math.round(safeSuggested / 2)
      : ceilTo20(safeSuggested / 2);
  }
  if (act === '⭐自填' || act.startsWith('⭐')) {
    if (customQty !== null && customQty !== undefined && Number.isFinite(customQty) && customQty > 0) {
      return Math.round(customQty);
    }
    return 0;
  }
  return 0;
}

export interface DecisionSortableRow {
  urgency?: number | null;
  spu: string;
  color: string;
  size: string;
  countryCode: WorkflowCountryCode | string;
}

const COUNTRY_ORDER_INDEX: Readonly<Record<WorkflowCountryCode, number>> = {
  PH: 0,
  ID: 1,
  TH: 2,
  MY: 3,
};

/**
 * 决策表强制排序：
 * 款级最小紧急度升序 → spu.toUpperCase() → color 原值首次出现顺序（保同款同色相邻，不归一颜色名）
 * → parseSizeNumber(size) 升序 → WORKFLOW_COUNTRY_ORDER (PH → ID → TH → MY)。
 */
export function sortDecisionRows<T extends DecisionSortableRow>(
  rows: readonly T[],
): T[] {
  const styleMinUrgency = new Map<string, number>();
  const colorFirstIndex = new Map<string, number>();

  for (const row of rows) {
    const spuUpper = normalizeStyleLookupKey(row.spu);
    const rawUrg =
      row.urgency !== null &&
      row.urgency !== undefined &&
      Number.isFinite(row.urgency)
        ? row.urgency
        : 999;
    const prevUrg = styleMinUrgency.get(spuUpper);
    if (prevUrg === undefined || rawUrg < prevUrg) {
      styleMinUrgency.set(spuUpper, rawUrg);
    }

    const rawColor = String(row.color ?? '');
    const colorKey = `${spuUpper}\u0000${rawColor}`;
    if (!colorFirstIndex.has(colorKey)) {
      colorFirstIndex.set(colorKey, colorFirstIndex.size);
    }
  }

  return [...rows].sort((a, b) => {
    const spuA = normalizeStyleLookupKey(a.spu);
    const spuB = normalizeStyleLookupKey(b.spu);

    const urgA = styleMinUrgency.get(spuA) ?? 999;
    const urgB = styleMinUrgency.get(spuB) ?? 999;
    if (urgA !== urgB) return urgA - urgB;

    if (spuA !== spuB) return spuA < spuB ? -1 : 1;

    const colorIdxA =
      colorFirstIndex.get(`${spuA}\u0000${String(a.color ?? '')}`) ?? 999_999;
    const colorIdxB =
      colorFirstIndex.get(`${spuB}\u0000${String(b.color ?? '')}`) ?? 999_999;
    if (colorIdxA !== colorIdxB) return colorIdxA - colorIdxB;

    const sizeA = parseSizeNumber(a.size);
    const sizeB = parseSizeNumber(b.size);
    if (sizeA !== sizeB) return sizeA - sizeB;

    const sizeStrA = String(a.size ?? '').trim();
    const sizeStrB = String(b.size ?? '').trim();
    if (sizeStrA !== sizeStrB) return sizeStrA < sizeStrB ? -1 : 1;

    const ccA = parseWorkflowCountryCode(a.countryCode);
    const ccB = parseWorkflowCountryCode(b.countryCode);
    const rankA = ccA ? COUNTRY_ORDER_INDEX[ccA] : 99;
    const rankB = ccB ? COUNTRY_ORDER_INDEX[ccB] : 99;
    return rankA - rankB;
  });
}

/**
 * 步长 20 最大余数法将总量拆分到四国：
 * 确保各国之和 100% 等于 `ceilTo20(totalQty)` 且每个国家分得数量均为 20 的倍数。
 */
export function splitQtyAcrossCountriesBy20(
  totalQty: number,
  weightsByCountry: Partial<Record<WorkflowCountryCode, number>>,
): Record<WorkflowCountryCode, number> {
  const result: Record<WorkflowCountryCode, number> = {
    PH: 0,
    ID: 0,
    TH: 0,
    MY: 0,
  };
  const targetTotal = ceilTo20(totalQty);
  if (targetTotal <= 0) return result;

  const active = WORKFLOW_COUNTRY_ORDER.filter((cc) => {
    const w = weightsByCountry[cc];
    return typeof w === 'number' && Number.isFinite(w) && w > 0;
  });

  if (active.length === 0) {
    result[WORKFLOW_COUNTRY_ORDER[0]] = targetTotal;
    return result;
  }

  if (active.length === 1) {
    result[active[0]] = targetTotal;
    return result;
  }

  const totalWeight = active.reduce(
    (sum, cc) => sum + (weightsByCountry[cc] ?? 0),
    0,
  );
  const raw = new Map<WorkflowCountryCode, number>();
  const remainders = new Map<WorkflowCountryCode, number>();

  let allocatedSum = 0;
  for (const cc of active) {
    const w = weightsByCountry[cc] ?? 0;
    const exact = (targetTotal * w) / totalWeight;
    const base = Math.floor((exact + 1e-9) / 20) * 20;
    raw.set(cc, exact);
    remainders.set(cc, exact - base);
    result[cc] = base;
    allocatedSum += base;
  }

  let rest = targetTotal - allocatedSum;
  const order = [...active].sort((a, b) => {
    const remDiff = (remainders.get(b) ?? 0) - (remainders.get(a) ?? 0);
    if (Math.abs(remDiff) > 1e-9) return remDiff;
    const wDiff = (weightsByCountry[b] ?? 0) - (weightsByCountry[a] ?? 0);
    if (Math.abs(wDiff) > 1e-9) return wDiff;
    return COUNTRY_ORDER_INDEX[a] - COUNTRY_ORDER_INDEX[b];
  });

  let idx = 0;
  while (rest >= 20 && order.length > 0) {
    const cc = order[idx % order.length];
    result[cc] += 20;
    rest -= 20;
    idx += 1;
  }

  return result;
}

/**
 * 汇总单个老品 SKU 的最终下单总量与四国分摊（阶段④ SKU 汇总 / 阶段⑤ 领导审核唯一真相源）：
 * - 已参与注塑配码（hasMolded）：以 moldedQty 为准（手工调剂为 0 也保持 0），按四国占比步长 20 拆分；
 * - 未进配码（冷粘等）：V10 模式下先四国合并再 ceilTo20 并步长 20 拆国（F2 防逐行虚增）；V9 保持逐国原值相加。
 */
export function resolveSkuCountryOrderSplit(params: {
  hasMolded: boolean;
  moldedQty?: number | null;
  countryFinal: Partial<Record<WorkflowCountryCode, number>>;
  countrySuggested?: Partial<Record<WorkflowCountryCode, number>>;
  quantitySourceMode?: QuantitySourceMode;
}): { totalQty: number; byCountry: Record<WorkflowCountryCode, number> } {
  if (params.hasMolded) {
    const rawMolded =
      typeof params.moldedQty === 'number' && Number.isFinite(params.moldedQty)
        ? Math.max(0, Math.round(params.moldedQty))
        : 0;
    const totalQty = rawMolded === 0 ? 0 : ceilTo20(rawMolded);
    const weights: Partial<Record<WorkflowCountryCode, number>> = {};
    let hasPos = false;
    for (const cc of WORKFLOW_COUNTRY_ORDER) {
      const v = params.countryFinal[cc] ?? 0;
      if (v > 0) {
        weights[cc] = v;
        hasPos = true;
      }
    }
    if (!hasPos && params.countrySuggested) {
      for (const cc of WORKFLOW_COUNTRY_ORDER) {
        const s = params.countrySuggested[cc] ?? 0;
        if (s > 0) weights[cc] = s;
      }
    }
    return {
      totalQty,
      byCountry: splitQtyAcrossCountriesBy20(totalQty, weights),
    };
  }

  const ph = params.countryFinal.PH ?? 0;
  const id = params.countryFinal.ID ?? 0;
  const th = params.countryFinal.TH ?? 0;
  const my = params.countryFinal.MY ?? 0;
  const mode: QuantitySourceMode = params.quantitySourceMode ?? 'v10';

  if (!isV10QuantityMode(mode)) {
    return {
      totalQty: ph + id + th + my,
      byCountry: { PH: ph, ID: id, TH: th, MY: my },
    };
  }

  const roundedTotal = ceilTo20(ph + id + th + my);
  if (roundedTotal <= 0) {
    return { totalQty: 0, byCountry: { PH: 0, ID: 0, TH: 0, MY: 0 } };
  }
  const weights: Partial<Record<WorkflowCountryCode, number>> = {};
  for (const cc of WORKFLOW_COUNTRY_ORDER) {
    const v = params.countryFinal[cc] ?? 0;
    if (v > 0) weights[cc] = v;
  }
  return {
    totalQty: roundedTotal,
    byCountry: splitQtyAcrossCountriesBy20(roundedTotal, weights),
  };
}

/** 领导审核「数量口径」说明唯一文案（供导出 Excel 与飞书多维表共用）。 */
export function getLeaderReviewQtyCaliberNote(
  quantitySourceMode?: QuantitySourceMode,
): string {
  const mode: QuantitySourceMode = quantitySourceMode ?? 'v10';
  return isV10QuantityMode(mode)
    ? '注塑 SKU 取配码最终下单量（整模整轮 → 已按 20 取整）；冷粘等非配码 SKU 按同 SKU 四国确认量合并后向上取整 20（V10 F2 防单国逐行虚增），再统一按各国原决策量占比以步长 20 最大余数法拆回四国。'
    : '注塑 SKU 取配码最终下单量（整模整轮 → 已按 20 取整），并按各国原决策量占比以步长 20 最大余数法拆回四国；冷粘 SKU 按确认列逐国相加。';
}

function collectPositiveWeights(
  weights: Partial<Record<WorkflowCountryCode, number>> | undefined,
): Partial<Record<WorkflowCountryCode, number>> | null {
  if (!weights) return null;
  const out: Partial<Record<WorkflowCountryCode, number>> = {};
  let hasPos = false;
  for (const cc of WORKFLOW_COUNTRY_ORDER) {
    const val = weights[cc];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      out[cc] = val;
      hasPos = true;
    }
  }
  return hasPos ? out : null;
}

/** 颜色查找归一键（去首尾空白、统一小写、长度 >1 时去掉末尾「色」字）。 */
export function normalizeColorLookupKey(color: unknown): string {
  const trimmed = String(color ?? '').trim().toLowerCase();
  return trimmed.length > 1 ? trimmed.replace(/色$/, '') : trimmed;
}

/** 尺码查找归一键（保留宽楦 W 后缀，消除 `40` 与 `40W` 误碰撞）。 */
export function normalizeSizeMatchKey(size: unknown): string {
  return formatWorkflowSizeLabel(size)
    .replace(/码$/, '')
    .trim()
    .toUpperCase();
}

export function createEmptyRemarkDailyWeightIndex(): MutableRemarkDailyWeightIndex {
  return { bySku: {}, bySpuColor: {}, bySpu: {} };
}

/** 将单条 SKU × 国家真实日均累加进三层权重索引（供快照索引与表内索引共用）。 */
export function accumulateRemarkDailyWeight(
  index: MutableRemarkDailyWeightIndex,
  params: {
    sku?: unknown;
    spu?: unknown;
    color?: unknown;
    countryCode: WorkflowCountryCode;
    realDaily: number;
  },
): void {
  if (!Number.isFinite(params.realDaily) || params.realDaily <= 0) return;
  const skuUpper = normalizeStyleLookupKey(params.sku);
  const spuUpper = normalizeStyleLookupKey(params.spu);
  const colorKey = normalizeColorLookupKey(params.color);

  const add = (
    bucket: Record<string, Partial<Record<WorkflowCountryCode, number>>>,
    key: string,
  ) => {
    if (!key) return;
    let map = bucket[key];
    if (!map) {
      map = {};
      bucket[key] = map;
    }
    map[params.countryCode] = (map[params.countryCode] ?? 0) + params.realDaily;
  };

  add(index.bySku, skuUpper);
  add(index.bySpu, spuUpper);
  if (spuUpper && colorKey) {
    add(index.bySpuColor, `${spuUpper}|${colorKey}`);
  }
}

/**
 * 解析 V10 §9.4 备注补码跨四国拆分权重：
 * 优先级：快照目标 SKU 真实日均 → 决策表目标 SKU 真实日均 → 同款同色真实日均 → 同款真实日均 → 备注所在国家。
 */
export function resolveRemarkCountryWeights(params: {
  skuWeights?: Partial<Record<WorkflowCountryCode, number>>;
  rowSkuWeights?: Partial<Record<WorkflowCountryCode, number>>;
  spuColorWeights?: Partial<Record<WorkflowCountryCode, number>>;
  spuWeights?: Partial<Record<WorkflowCountryCode, number>>;
  fallbackCountry: WorkflowCountryCode;
}): Partial<Record<WorkflowCountryCode, number>> {
  return (
    collectPositiveWeights(params.skuWeights) ??
    collectPositiveWeights(params.rowSkuWeights) ??
    collectPositiveWeights(params.spuColorWeights) ??
    collectPositiveWeights(params.spuWeights) ?? { [params.fallbackCountry]: 1 }
  );
}

/** 对负数 delta 扣减按各国可用整 20 容量优先水填充重分；仅在整 20 容量耗尽后按权重清理余量。 */
export function allocateCappedReductionBy20(
  targetReduction20: number,
  availableByCountry: Partial<Record<WorkflowCountryCode, number>>,
  weightsByCountry: Partial<Record<WorkflowCountryCode, number>>,
): Record<WorkflowCountryCode, number> {
  const out: Record<WorkflowCountryCode, number> = {
    PH: 0,
    ID: 0,
    TH: 0,
    MY: 0,
  };
  let remaining = ceilTo20(Math.max(0, targetReduction20));
  if (remaining <= 0) return out;

  const remAvail: Record<WorkflowCountryCode, number> = {
    PH: Math.max(0, Math.round(availableByCountry.PH ?? 0)),
    ID: Math.max(0, Math.round(availableByCountry.ID ?? 0)),
    TH: Math.max(0, Math.round(availableByCountry.TH ?? 0)),
    MY: Math.max(0, Math.round(availableByCountry.MY ?? 0)),
  };

  for (let round = 0; round < 6 && remaining > 0; round += 1) {
    const fullStepActive = WORKFLOW_COUNTRY_ORDER.filter(
      (cc) => remAvail[cc] >= 20,
    );
    if (fullStepActive.length === 0) break;

    const totalFull20 = fullStepActive.reduce(
      (sum, cc) => sum + Math.floor(remAvail[cc] / 20) * 20,
      0,
    );
    const roundTarget = Math.min(remaining, totalFull20);
    if (roundTarget <= 0) break;

    const roundWeights: Partial<Record<WorkflowCountryCode, number>> = {};
    for (const cc of fullStepActive) {
      const w = weightsByCountry[cc];
      roundWeights[cc] =
        typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : remAvail[cc];
    }

    const alloc = splitQtyAcrossCountriesBy20(roundTarget, roundWeights);
    let consumedThisRound = 0;
    for (const cc of fullStepActive) {
      const cap20 = Math.floor(remAvail[cc] / 20) * 20;
      const take = Math.min(
        alloc[cc] ?? 0,
        cap20,
        remaining - consumedThisRound,
      );
      if (take > 0) {
        out[cc] += take;
        remAvail[cc] -= take;
        consumedThisRound += take;
      }
    }
    if (consumedThisRound <= 0) break;
    remaining -= consumedThisRound;
  }

  if (remaining > 0) {
    const residualCountries = WORKFLOW_COUNTRY_ORDER.filter(
      (cc) => remAvail[cc] > 0,
    ).sort((a, b) => {
      const wA = weightsByCountry[a];
      const wB = weightsByCountry[b];
      const scoreA = typeof wA === 'number' && Number.isFinite(wA) && wA > 0 ? wA : remAvail[a];
      const scoreB = typeof wB === 'number' && Number.isFinite(wB) && wB > 0 ? wB : remAvail[b];
      if (scoreB !== scoreA) return scoreB - scoreA;
      return COUNTRY_ORDER_INDEX[a] - COUNTRY_ORDER_INDEX[b];
    });
    for (const cc of residualCountries) {
      if (remaining <= 0) break;
      const take = Math.min(remAvail[cc], remaining);
      if (take > 0) {
        out[cc] += take;
        remAvail[cc] -= take;
        remaining -= take;
      }
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// 4. 备注 3 类指令解析器
// ---------------------------------------------------------------------------

const TRACE_LINE_REGEX = /^L\d+[：:]/i;
const MOLDING_HINT_REGEX =
  /(?:配码|拉码|拉起|拉其他|模具|并组|不跳|优先保证|凑够|跑[一\d]+轮)/;

/** 展开单个尺码表达式（如 "37-40"、"36码和41码"、"40/41/43/44"、"40W"）。 */
function expandSizeTokens(expr: string): string[] {
  const cleaned = expr.replace(/码/g, '').trim();
  const sizes: string[] = [];
  const seen = new Set<string>();
  const pushSize = (s: string) => {
    const norm = s.trim().toUpperCase();
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    sizes.push(norm);
  };

  // 先按中文连接词/斜杠/顿号拆段
  const parts = cleaned
    .split(/(?:和|与|及|、|\/|,|，)+/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    const rangeMatch = part.match(/^(\d{2})\s*[-~至到]\s*(\d{2})$/);
    if (rangeMatch) {
      const start = Number.parseInt(rangeMatch[1], 10);
      const end = Number.parseInt(rangeMatch[2], 10);
      if (start <= end && end - start <= 20) {
        for (let s = start; s <= end; s += 1) {
          pushSize(String(s));
        }
        continue;
      }
    }
    const singleMatch = part.match(/(\d{2}W?)$/i);
    if (singleMatch) {
      pushSize(singleMatch[1]);
    }
  }

  return sizes;
}

/** 提取括号内或纯文本 `36-500` / `36-500/37-700` 形式的尺码-数量对。 */
function extractSizeDashQtyPairs(
  clause: string,
): { instructions: RemarkSupplementInstruction[]; remainingText: string } {
  const instructions: RemarkSupplementInstruction[] = [];
  // 匹配独立 token：36-500 或 40W-120（排除 36-41码 这种区间）
  const pairRegex =
    /(?<![\dA-Za-z-])(\d{2}W?)\s*(?:码)?\s*[-:：=]\s*(\d{2,5})(?!\s*(?:码|-|\d))/gi;

  let remainingText = clause;
  let match: RegExpExecArray | null;
  while ((match = pairRegex.exec(clause)) !== null) {
    const size = match[1].toUpperCase();
    const qty = Number.parseInt(match[2], 10);
    // 若第二个数字 < 50 且原文紧接「码」或上下文是「36-41分别下」，上面 negative lookahead 已过滤「码」；
    // 额外保护：若写法像 "36-41" 且出现在 "分别下" 前面，说明是尺码范围而不是数量 41
    const afterIndex = match.index + match[0].length;
    const trailing = clause.slice(afterIndex, afterIndex + 8);
    if (/^\s*(?:码|分别|之间)/.test(trailing)) {
      continue;
    }
    if (qty > 0) {
      instructions.push({
        size,
        sizeNumber: parseSizeNumber(size),
        mode: 'set',
        qty,
        rawSegment: match[0].trim(),
      });
      remainingText = remainingText.replace(match[0], ' ');
    }
  }

  return { instructions, remainingText };
}

const SIZE_LIST_EXPR =
  '(?:\\d{2}W?\\s*[-~至到]\\s*\\d{2}W?|\\d{2}W?(?:\\s*码)?(?:\\s*(?:和|与|及|、|\\/|,)\\s*\\d{2}W?(?:\\s*码)?)*)';

/** 从普通自然语言子句中抽取补码设量或增减指令。 */
function extractNaturalLanguageSupplement(
  clause: string,
): { instructions: RemarkSupplementInstruction[]; remainingText: string } {
  const instructions: RemarkSupplementInstruction[] = [];
  let remaining = clause;

  // 1) 增减量指令：例如 "39码+100"、"37、38各-120"、"38和39各加100双"、"41码减200"
  // 严格区分尺码范围（如 "37-40码" / "36-41码分别下"）：若使用 "-"，必须要求前面带「码」或「各」，且数字后不得紧跟「码|分别|之间」
  const deltaPattern = new RegExp(
    `(${SIZE_LIST_EXPR})\\s*(?:(?:码\\s*各|码|各)\\s*(?:([+-])\\s*(\\d+)|(?:加|增加)\\s*(\\d+)|(?:减|减少)\\s*(\\d+))|(\\+)\\s*(\\d+))(?!\\s*(?:码|分别|之间))\\s*双?`,
    'gi',
  );
  let deltaMatch: RegExpExecArray | null;
  while ((deltaMatch = deltaPattern.exec(clause)) !== null) {
    const sizeExpr = deltaMatch[1];
    const signMarker = deltaMatch[2];
    const signedVal = deltaMatch[3];
    const addVal = deltaMatch[4];
    const subVal = deltaMatch[5];
    const plusOnly = deltaMatch[6];
    const plusVal = deltaMatch[7];

    let delta = 0;
    if (signedVal) {
      delta = Number.parseInt(signedVal, 10) * (signMarker === '-' ? -1 : 1);
    } else if (addVal) {
      delta = Number.parseInt(addVal, 10);
    } else if (subVal) {
      delta = -Number.parseInt(subVal, 10);
    } else if (plusOnly && plusVal) {
      delta = Number.parseInt(plusVal, 10);
    }

    const sizes = expandSizeTokens(sizeExpr);
    if (sizes.length > 0 && delta !== 0) {
      for (const size of sizes) {
        instructions.push({
          size,
          sizeNumber: parseSizeNumber(size),
          mode: 'delta',
          qty: delta,
          rawSegment: deltaMatch[0].trim(),
        });
      }
      remaining = remaining.replace(deltaMatch[0], ' ');
    }
  }

  // 2) 设量/补码指令：
  // 支持：
  // - "37码补下80双" / "41码140双" / "37-40码各120双"
  // - "补40/41/43/44码各补80双" / "补40补60双" / "41/42/44各补40双"
  // - "增加40补80双" / "补下单36码和40码120双" / "36和37码 各补300双"
  const setPattern = new RegExp(
    `(?:(?:多?补(?:下单|下)?|增加|加补|下)\\s*)?(${SIZE_LIST_EXPR})\\s*(?:码)?\\s*(?:各?补(?:下)?|各下|各)?\\s*(\\d{2,5})\\s*双`,
    'gi',
  );
  // 也兼容无「双」字但明确写了「补」或「各补」的写法（如 "37码补80"、"37-40码各补120"）
  const setNoUnitPattern = new RegExp(
    `(${SIZE_LIST_EXPR})\\s*码\\s*(?:各?补(?:下)?|各)\\s*(\\d{2,5})(?!\\s*(?:双|个|模|轮|月|天))`,
    'gi',
  );

  const runSetRegex = (regex: RegExp) => {
    let m: RegExpExecArray | null;
    while ((m = regex.exec(remaining)) !== null) {
      const full = m[0];
      const sizeExpr = m[1];
      const qty = Number.parseInt(m[2], 10);
      // 保护：如果文本本身只是配码描述且不含补码数字双数（双已被捕获，仅校验极端误匹配）
      if (!Number.isFinite(qty) || qty <= 0) continue;
      // 避免把前面的 "增加40" 但没有码也没有补/各被误解——这里正则要求必须跟 "双" 或 "码+补/各"
      const hasCodeWord =
        full.includes('码') ||
        /(?:补|各|增加|下|\/|和)/.test(full);
      if (!hasCodeWord) continue;

      const sizes = expandSizeTokens(sizeExpr);
      if (sizes.length === 0) continue;

      for (const size of sizes) {
        instructions.push({
          size,
          sizeNumber: parseSizeNumber(size),
          mode: 'set',
          qty,
          rawSegment: full.trim(),
        });
      }
      remaining = remaining.replace(full, ' ');
      regex.lastIndex = 0;
    }
  };

  runSetRegex(setPattern);
  runSetRegex(setNoUnitPattern);

  return { instructions, remainingText: remaining };
}

/**
 * 解析备注列 3 类指令：
 * 1. 自动跳过 `^L\d+[：:]` 溯源段落防止二次汇总重复；
 * 2. 解析补码数量与增减指令 `supplementInstructions`；
 * 3. 提取配码要求 `moldingHints` 与状态说明 `statusNotes`。
 */
export function parseDecisionRemark(remark: unknown): ParsedDecisionRemark {
  const raw = String(remark ?? '').trim();
  if (!raw) {
    return {
      raw: '',
      cleanedText: '',
      skippedTraceLines: [],
      supplementInstructions: [],
      moldingHints: [],
      statusNotes: [],
    };
  }

  // 统一符号：Unicode 减号/全角加号
  const normalized = raw.replace(/[−﹣]/g, '-').replace(/＋/g, '+');
  const skippedTraceLines: string[] = [];
  const keptLines: string[] = [];

  for (const line of normalized.split(/\r?\n/)) {
    const trimmedLine = line.trim();
    if (!trimmedLine) continue;

    // 若整行以 L\d+: 开头，先按分号或竖线再细分段检查（兼容 "L106：补37码80双；月底再下" / "L12: ... | 备注"）
    const subParts = trimmedLine.split(/[;；|]/);
    const keptSubParts: string[] = [];
    for (const part of subParts) {
      const trimmedPart = part.trim();
      if (!trimmedPart) continue;
      if (TRACE_LINE_REGEX.test(trimmedPart)) {
        skippedTraceLines.push(trimmedPart);
      } else {
        keptSubParts.push(trimmedPart);
      }
    }
    if (keptSubParts.length > 0) {
      keptLines.push(keptSubParts.join('；'));
    }
  }

  const cleanedText = keptLines.join('\n').trim();
  if (!cleanedText) {
    return {
      raw,
      cleanedText: '',
      skippedTraceLines,
      supplementInstructions: [],
      moldingHints: [],
      statusNotes: [],
    };
  }

  // 将 ", 各补..." / "，各..." 与前一主语合并，防止逗号拆散 "36和37码，各补300双"
  const coalesced = cleanedText.replace(
    /[,，]\s*(各(?:补|加|减)?\s*[+-]?\d+)/g,
    ' $1',
  );

  // 先用句号/分号/换行拆句
  const rawSentences = coalesced
    .split(/[\n。；;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const supplementInstructions: RemarkSupplementInstruction[] = [];
  const moldingHints: string[] = [];
  const statusNotes: string[] = [];

  for (const sentence of rawSentences) {
    // 1) 若句子是纯配码提示（如 "优先保证41码和40码...跑一轮就好"、"拉上其他码配码，凑够10个模具就好"）
    // 且不包含明显的数量指令词（双 / +100 / -120 / 码-量），直接归入 moldingHints，避免把 "41码和40码" 当补码
    const hasExplicitDashPairs = /(?<![\dA-Za-z-])\d{2}W?\s*[-:=]\s*\d{2,5}(?!\s*码)/i.test(
      sentence,
    );
    const hasExplicitQty =
      /\d+\s*双/.test(sentence) ||
      /\d{2}W?\s*(?:码)?\s*[+-]\s*\d+/.test(sentence);

    if (
      MOLDING_HINT_REGEX.test(sentence) &&
      !hasExplicitDashPairs &&
      !hasExplicitQty
    ) {
      moldingHints.push(sentence);
      continue;
    }

    // 2) 进一步按逗号细拆检查每小句（处理 "这个色37码补下80双，41码140双" 或 "凑够10个模具，37码补80双"）
    const clauses = sentence
      .split(/[,，]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    let sentenceMatchedSupplement = false;
    let sentenceMatchedMolding = false;
    const leftoverStatusParts: string[] = [];

    for (const clause of clauses) {
      // 子句先判配码（无数量词时直接归配码）
      const clauseHasDash = /(?<![\dA-Za-z-])\d{2}W?\s*[-:=]\s*\d{2,5}(?!\s*码)/i.test(
        clause,
      );
      const clauseHasQty =
        /\d+\s*双/.test(clause) ||
        /\d{2}W?\s*(?:码)?\s*[+-]\s*\d+/.test(clause) ||
        /\d{2}W?\s*码\s*(?:各?补|各)\s*\d{2,5}/.test(clause);

      if (MOLDING_HINT_REGEX.test(clause) && !clauseHasDash && !clauseHasQty) {
        moldingHints.push(clause);
        sentenceMatchedMolding = true;
        continue;
      }

      const dashRes = extractSizeDashQtyPairs(clause);
      const natRes = extractNaturalLanguageSupplement(dashRes.remainingText);
      const found = [...dashRes.instructions, ...natRes.instructions];

      if (found.length > 0) {
        supplementInstructions.push(...found);
        sentenceMatchedSupplement = true;
        // 清理残余引导词如 "按备注下单（）"、"这个色"、"我要"
        const leftover = natRes.remainingText
          .replace(/[()（）【】[\]/:：、，,\s]+/g, '')
          .replace(
            /^(?:按备注下单|这个款的酒红色|这个款的这个色|这个色|这个款这个色|这个款|这个白色|我要|手工加单|增加|多补|补下单|补下|分别下|补)+$/g,
            '',
          );
        if (leftover && leftover.length > 2) {
          if (MOLDING_HINT_REGEX.test(leftover)) {
            moldingHints.push(clause);
          } else {
            leftoverStatusParts.push(clause);
          }
        }
      } else {
        // 没有命中补码：可能是说明头（如 "这个款的酒红色36-41码分别下"）或真正的业务状态说明
        const isPureLeadIn = /^(?:这个款的?.*?\d{2}-\d{2}码?分别下|按备注下单)$/i.test(
          clause,
        );
        if (!isPureLeadIn) {
          leftoverStatusParts.push(clause);
        }
      }
    }

    if (leftoverStatusParts.length > 0) {
      if (sentenceMatchedSupplement || sentenceMatchedMolding) {
        for (const p of leftoverStatusParts) {
          if (MOLDING_HINT_REGEX.test(p)) {
            moldingHints.push(p);
          } else {
            statusNotes.push(p);
          }
        }
      } else {
        const joined = leftoverStatusParts.join('，');
        if (MOLDING_HINT_REGEX.test(joined)) {
          moldingHints.push(joined);
        } else {
          statusNotes.push(joined);
        }
      }
    }
  }

  return {
    raw,
    cleanedText,
    skippedTraceLines,
    supplementInstructions,
    moldingHints,
    statusNotes,
  };
}

/** 汇总备注文本用于 SKU 汇总与领导版导出，自动过滤 `^L\d+[：:]` 溯源段落防重复。 */
export function stripRemarkTraceLines(rawRemark: unknown): string {
  const cleaned = parseDecisionRemark(rawRemark).cleanedText;
  if (!cleaned) return '';
  return cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('；');
}

// ---------------------------------------------------------------------------
// 5. 6 类异常校验器
// ---------------------------------------------------------------------------

export type DecisionValidationCode =
  | 'MISSING_DECISION'
  | 'INVALID_CUSTOM_QTY'
  | 'UNAPPLIED_REMARK_INSTRUCTION'
  | 'UNEXPECTED_CUSTOM_QTY'
  | 'NOT_MULTIPLE_OF_20'
  | 'MIXED_COUNTRY_DECISION';

export type DecisionValidationSeverity = 'blocking' | 'warning';

export interface DecisionValidationIssue {
  code: DecisionValidationCode;
  severity: DecisionValidationSeverity;
  rowId?: string;
  sku: string;
  spu: string;
  countryCode?: WorkflowCountryCode;
  message: string;
  details?: Record<string, unknown>;
}

export interface DecisionValidationSummary {
  canProceedToMolding: boolean;
  totalRows: number;
  blockingCount: number;
  warningCount: number;
  countsByCode: Record<DecisionValidationCode, number>;
  blockingIssues: DecisionValidationIssue[];
  warningIssues: DecisionValidationIssue[];
  mixedDecisionSkus: string[];
}

export interface DecisionValidatableRow {
  id?: string;
  sku: string;
  spu: string;
  countryCode: WorkflowCountryCode | string;
  suggestedQty: number;
  decisionAction: DecisionAction | string | null | undefined;
  customQty?: number | null;
  finalQty?: number;
  remark?: string | null;
  parsedRemark?: ParsedDecisionRemark | null;
  remarkInstructionsApplied?: boolean;
}

export interface ValidateDecisionRowsOptions {
  quantitySourceMode?: QuantitySourceMode;
}

/**
 * 校验决策表全部 6 类规则：
 * - Blocking（阻断进入阶段③）：
 *   1. MISSING_DECISION（建议量 > 0 且确认空）
 *   2. INVALID_CUSTOM_QTY（⭐自填 但自填数量为空 / <= 0 / 非数）
 *   3. UNAPPLIED_REMARK_INSTRUCTION（备注含补码指令但未应用）
 * - Warning（警示放行）：
 *   4. UNEXPECTED_CUSTOM_QTY（非⭐自填却填自填数）
 *   5. NOT_MULTIPLE_OF_20（V9 模式单国最终下单量非 20 倍数；V10 阶段①/②单国保留精确整数，跳过此单国告警）
 *   6. MIXED_COUNTRY_DECISION（同 SKU 跨国决策冲突）
 */
export function validateDecisionRows(
  rows: readonly DecisionValidatableRow[],
  options?: ValidateDecisionRowsOptions,
): DecisionValidationSummary {
  const quantitySourceMode: QuantitySourceMode =
    options?.quantitySourceMode ?? 'v9_order_plan';
  const isV10 = isV10QuantityMode(quantitySourceMode);
  const blockingIssues: DecisionValidationIssue[] = [];
  const warningIssues: DecisionValidationIssue[] = [];
  const countsByCode: Record<DecisionValidationCode, number> = {
    MISSING_DECISION: 0,
    INVALID_CUSTOM_QTY: 0,
    UNAPPLIED_REMARK_INSTRUCTION: 0,
    UNEXPECTED_CUSTOM_QTY: 0,
    NOT_MULTIPLE_OF_20: 0,
    MIXED_COUNTRY_DECISION: 0,
  };

  const skuActions = new Map<
    string,
    {
      spu: string;
      actions: Set<string>;
      countries: Array<{ country: string; action: string }>;
    }
  >();

  for (const row of rows) {
    const skuUpper = normalizeStyleLookupKey(row.sku);
    const spuUpper = normalizeStyleLookupKey(row.spu);
    const cc = parseWorkflowCountryCode(row.countryCode) ?? undefined;
    const action = String(row.decisionAction ?? '').trim();
    const suggestedQty = Number.isFinite(row.suggestedQty)
      ? row.suggestedQty
      : 0;
    const hasCustomQty =
      row.customQty !== null &&
      row.customQty !== undefined &&
      String(row.customQty).trim() !== '';
    const customNum =
      typeof row.customQty === 'number'
        ? row.customQty
        : Number(row.customQty);

    // 1. MISSING_DECISION（含未填及无效「确认」枚举）
    const isValidDecisionAction =
      !action ||
      (DECISION_ACTION_OPTIONS as readonly string[]).includes(action);
    if (!isValidDecisionAction) {
      countsByCode.MISSING_DECISION += 1;
      blockingIssues.push({
        code: 'MISSING_DECISION',
        severity: 'blocking',
        rowId: row.id,
        sku: skuUpper,
        spu: spuUpper,
        countryCode: cc,
        message: `${skuUpper}（${cc ?? row.countryCode}）「确认」列值「${action}」无效，请选用标准下拉选项`,
      });
    } else if (suggestedQty > 0 && !action) {
      countsByCode.MISSING_DECISION += 1;
      blockingIssues.push({
        code: 'MISSING_DECISION',
        severity: 'blocking',
        rowId: row.id,
        sku: skuUpper,
        spu: spuUpper,
        countryCode: cc,
        message: `${skuUpper}（${cc ?? row.countryCode}）建议下单 ${suggestedQty} 双但尚未填写「确认」列`,
      });
    }

    // 2. INVALID_CUSTOM_QTY vs 4. UNEXPECTED_CUSTOM_QTY
    if (action === '⭐自填') {
      if (!hasCustomQty || !Number.isFinite(customNum) || customNum <= 0) {
        countsByCode.INVALID_CUSTOM_QTY += 1;
        blockingIssues.push({
          code: 'INVALID_CUSTOM_QTY',
          severity: 'blocking',
          rowId: row.id,
          sku: skuUpper,
          spu: spuUpper,
          countryCode: cc,
          message: `${skuUpper}（${cc ?? row.countryCode}）选择「⭐自填」但自填数量无效或 ≤ 0`,
        });
      }
    } else if (hasCustomQty && Number.isFinite(customNum) && customNum !== 0) {
      countsByCode.UNEXPECTED_CUSTOM_QTY += 1;
      warningIssues.push({
        code: 'UNEXPECTED_CUSTOM_QTY',
        severity: 'warning',
        rowId: row.id,
        sku: skuUpper,
        spu: spuUpper,
        countryCode: cc,
        message: `${skuUpper}（${cc ?? row.countryCode}）确认为「${action || '空'}」却填写了自填数量 ${customNum}`,
      });
    }

    // 3. UNAPPLIED_REMARK_INSTRUCTION
    const parsedRemark = row.parsedRemark ?? parseDecisionRemark(row.remark);
    if (
      parsedRemark.supplementInstructions.length > 0 &&
      !row.remarkInstructionsApplied
    ) {
      countsByCode.UNAPPLIED_REMARK_INSTRUCTION += 1;
      blockingIssues.push({
        code: 'UNAPPLIED_REMARK_INSTRUCTION',
        severity: 'blocking',
        rowId: row.id,
        sku: skuUpper,
        spu: spuUpper,
        countryCode: cc,
        message: `${skuUpper}（${cc ?? row.countryCode}）备注包含 ${parsedRemark.supplementInstructions.length} 条补码指令尚未应用`,
        details: {
          instructions: parsedRemark.supplementInstructions,
        },
      });
    }

    // 5. NOT_MULTIPLE_OF_20（仅 V9 模式在阶段②提示单国非 20 倍数；V10 在下游按 SKU 四国合并后取整）
    const finalQty =
      typeof row.finalQty === 'number' && Number.isFinite(row.finalQty)
        ? row.finalQty
        : computeDecisionFinalQty(
            action as DecisionAction,
            suggestedQty,
            hasCustomQty && Number.isFinite(customNum) ? customNum : null,
            quantitySourceMode,
          );
    if (!isV10 && finalQty > 0 && finalQty % 20 !== 0) {
      countsByCode.NOT_MULTIPLE_OF_20 += 1;
      warningIssues.push({
        code: 'NOT_MULTIPLE_OF_20',
        severity: 'warning',
        rowId: row.id,
        sku: skuUpper,
        spu: spuUpper,
        countryCode: cc,
        message: `${skuUpper}（${cc ?? row.countryCode}）最终下单量 ${finalQty} 不是 20 的倍数`,
        details: { finalQty },
      });
    }

    // 收集同 SKU 跨国决策
    if (action) {
      let bucket = skuActions.get(skuUpper);
      if (!bucket) {
        bucket = { spu: spuUpper, actions: new Set(), countries: [] };
        skuActions.set(skuUpper, bucket);
      }
      bucket.actions.add(action);
      bucket.countries.push({
        country: cc ?? String(row.countryCode),
        action,
      });
    }
  }

  // 6. MIXED_COUNTRY_DECISION
  const mixedDecisionSkus: string[] = [];
  for (const [skuUpper, bucket] of skuActions.entries()) {
    if (bucket.actions.size > 1) {
      countsByCode.MIXED_COUNTRY_DECISION += 1;
      mixedDecisionSkus.push(skuUpper);
      warningIssues.push({
        code: 'MIXED_COUNTRY_DECISION',
        severity: 'warning',
        sku: skuUpper,
        spu: bucket.spu,
        message: `${skuUpper} 跨国家存在不同确认决策（${bucket.countries
          .map((c) => `${c.country}:${c.action}`)
          .join('、')}）`,
        details: { countries: bucket.countries },
      });
    }
  }

  return {
    canProceedToMolding: blockingIssues.length === 0,
    totalRows: rows.length,
    blockingCount: blockingIssues.length,
    warningCount: warningIssues.length,
    countsByCode,
    blockingIssues,
    warningIssues,
    mixedDecisionSkus,
  };
}
