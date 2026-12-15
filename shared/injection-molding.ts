/**
 * 确定性注塑配码引擎（100% 纯 TypeScript，无随机，双端共享）。
 *
 * 核心流程：
 * 1. 按 SKU.upper() 关联需求与配码规则，应用工艺覆盖 / 模位补登 / 固定模位特例；
 * 2. 先并组（仅对规则明示「可通用配比」或跨款拉通的颜色并组，组名全写所有颜色）→ 再拉码；
 * 3. 按工厂策略（auto_single / split_two / multi_by_size）确定性求解 10~12 模及轮次，必要时拆 2 组；
 * 4. 超产 > 200 双组内组合调剂 → 整色欠产 > 400 双试加 1 轮；
 * 5. 计算剩余欠产 >= 110 双候选 → 执行指定补欠产批（1~3 模 × 1~3 轮）；
 * 6. 合入人工二轮调整、按 SKU 合并明细、按 20 向上取整并产出完整 7 页签数据。
 */

import {
  COUNTRY_DISPLAY_NAME,
  WORKFLOW_COUNTRY_ORDER,
  ceilTo20,
  formatDisplayStyleCode,
  formatWorkflowSizeLabel,
  normalizeStyleLookupKey,
  parseSizeNumber,
  parseWorkflowCountryCode,
  type WorkflowCountryCode,
  type WorkflowCraftType,
} from './replenishment-workflow';
import { formatDisplaySkuCode } from './style-code-format';

// ---------------------------------------------------------------------------
// 1. 常量与内置历史特例
// ---------------------------------------------------------------------------

/** 固定产量基数：1 个模位跑 1 轮 = 110 双。 */
export const PAIRS_PER_MOLD_ROUND = 110;
export const DEFAULT_MOLD_MIN = 10;
export const DEFAULT_MOLD_MAX = 12;
export const MIN_GROUP_SIZE_COUNT = 4;
export const OVERPRODUCTION_REBALANCE_THRESHOLD = 200;
export const COLOR_SHORTFALL_EXTRA_ROUND_THRESHOLD = 400;
export const DEFAULT_TOPUP_MIN_GAP = 110;

export const DEFAULT_MOLDING_FACTORIES = [
  'Apex Mold Works',
  'Meridian Craft',
  'Vanguard Sole Lab',
] as const;
export type MoldingFactoryName =
  | (typeof DEFAULT_MOLDING_FACTORIES)[number]
  | (string & {});

export type MoldingFactoryStrategy =
  | 'auto_single'
  | 'split_two'
  | 'multi_by_size';

/** V10 注塑配码工艺特例：AST-116 已在新配码表恢复注塑 40-45 码，不再强制冷粘。 */
export const DEFAULT_MOLDING_CRAFT_OVERRIDES: Readonly<
  Record<string, WorkflowCraftType>
> = {
  'AST-115': '注塑',
} as const;

/**
 * 历史拍板模位补登清单（配码表漏登记的 SKU）。
 * AST-117-06（米白 41 码）：配码表漏登记，补 2 模以便与同款一起排产。
 */
export const DEFAULT_MOLD_CAP_OVERRIDES: Readonly<
  Record<string, Partial<Record<MoldingFactoryName, number>>>
> = {
  'AST-117-06': { 'Meridian Craft': 2, 'Apex Mold Works': 2 },
} as const;

/**
 * 历史拍板固定模位范围覆写（键格式：`SPU|颜色`）。
 * AST-118|灰蓝：42 码需求高度集中且仅 3 模上限，整色锁定 10 模多轮。
 */
export const DEFAULT_FIXED_MOLD_RANGE_OVERRIDES: Readonly<
  Record<string, readonly [number, number]>
> = {
  'AST-118|灰蓝': [10, 10],
} as const;

// ---------------------------------------------------------------------------
// 2. 类型契约
// ---------------------------------------------------------------------------

export interface MoldingDemandItem {
  sku: string;
  spu?: string;
  color?: string;
  size?: string;
  category?: string;
  craftType?: string;
  qty: number;
  countries?: WorkflowCountryCode[];
  qtyByCountry?: Partial<Record<WorkflowCountryCode, number>>;
  moldingHints?: string[];
}

export interface MoldingRuleItem {
  sku: string;
  spu: string;
  color: string;
  size: string;
  category?: string;
  factoryCaps: Partial<Record<MoldingFactoryName, number>>;
  ruleText: string;
  craftType?: WorkflowCraftType;
  cleanedSpec?: string;
  mergeGroupKey?: string | null;
  forceColdCement?: boolean;
  overrideMoldCap?: number | null;
}

export interface ColdCementSkuInput {
  sku: string;
  spu?: string;
  color: string;
  size: string;
  qty: number;
  craftType?: string;
  curveWeight?: number | null;
  category?: string;
}

export interface ColdCementSizeCandidate {
  sku: string;
  spu: string;
  color: string;
  size: string;
  curveWeight?: number | null;
}

export interface ColdCementColorPullItem {
  sku: string;
  spu: string;
  rawSpu: string;
  color: string;
  size: string;
  qty20: number;
  reason: string;
}

export interface CompleteColdCementResult {
  items: ColdCementColorPullItem[];
  pulled: ColdCementColorPullItem[];
}

export interface MoldingGroupStrategyOverride {
  strategy?: MoldingFactoryStrategy;
  factories?: MoldingFactoryName[];
  fixedMoldRange?: readonly [number, number];
}

export interface MoldingManualAdjustment {
  sku: string;
  finalOrderQty20: number;
  reason?: string;
}

export interface MoldingRunInput {
  demands: readonly MoldingDemandItem[];
  rules: readonly MoldingRuleItem[];
  craftOverrides?: Readonly<Record<string, WorkflowCraftType>>;
  moldCapOverrides?: Readonly<
    Record<string, Partial<Record<MoldingFactoryName, number>>>
  >;
  fixedMoldRangeOverrides?: Readonly<Record<string, readonly [number, number]>>;
  groupStrategies?: Readonly<Record<string, MoldingGroupStrategyOverride>>;
  selectedTopupSkus?: readonly string[];
  manualAdjustments?: readonly MoldingManualAdjustment[];
  topupMinGap?: number;
  /** F3 可选：冷粘同色候选尺码池，传入后按同色 >=4 码规则补足至 4 码（按 20 双步进）。 */
  coldCementCandidates?: readonly ColdCementSizeCandidate[];
}

export interface ParsedMoldingRule {
  mode: 'single' | 'style_common' | 'partial_common' | 'cross_style';
  isUniversal: boolean;
  mergeGroupKey: string;
  crossStyleCodes: string[];
  commonColors: string[];
  singleColors: string[];
  rawRuleText: string;
}

export interface MoldingSummaryGroupRow {
  seq: number;
  groupKey: string;
  groupNo: number;
  spu: string;
  rawSpu: string;
  color: string;
  factory: string;
  moldCombo: string;
  moldCount: number;
  rounds: number;
  demand: number;
  output: number;
  diff: number;
  countries: WorkflowCountryCode[];
  countryNames: string;
  isTopup: boolean;
}

export interface MoldingDetailSkuRow {
  spu: string;
  rawSpu: string;
  color: string;
  size: string;
  sku: string;
  factories: string;
  groupCount: number;
  demand: number;
  totalMolds: number;
  roundsDisplay: string;
  totalOutput: number;
  diff: number;
  countries: WorkflowCountryCode[];
  countryNames: string;
  orderQty20: number;
}

export interface MoldingUnmatchedRow {
  sku: string;
  spu: string;
  rawSpu: string;
  color: string;
  size: string;
  demand: number;
  reason: string;
}

export interface MoldingRuleNoteRow {
  key: string;
  description: string;
}

export interface MoldingPullLogRow {
  spu: string;
  rawSpu: string;
  color: string;
  sku: string;
  size: string;
  qty: number;
  factory: string;
  reason: string;
}

export interface MoldingRebalanceLogRow {
  spu: string;
  rawSpu: string;
  color: string;
  factory: string;
  groupNo: number;
  fromSize: string;
  fromSku: string;
  toSize: string;
  toSku: string | null;
  source: string;
  transferQty: number;
  reason: string;
}

export interface MoldingManualAdjustmentRow {
  sku: string;
  spu: string;
  rawSpu: string;
  color: string;
  size: string;
  demand: number;
  originalOrderQty20: number;
  finalOrderQty20: number;
  delta: number;
  reason: string;
}

export interface MoldingTopupCandidate {
  sku: string;
  spu: string;
  rawSpu: string;
  color: string;
  size: string;
  demand: number;
  currentOutput: number;
  gap: number;
  recommendedFactory: string;
  recommendedMolds: number;
  recommendedRounds: number;
  recommendedQty: number;
}

export interface MoldingRunTotals {
  demandedSkuCount: number;
  matchedSkuCount: number;
  unmatchedSkuCount: number;
  groupCount: number;
  totalDemandBeforePull: number;
  totalPullQty: number;
  totalDemandAfterPull: number;
  totalOutput: number;
  totalOrderQty20: number;
}

export interface MoldingRunOutput {
  summary: MoldingSummaryGroupRow[];
  details: MoldingDetailSkuRow[];
  unmatched: MoldingUnmatchedRow[];
  ruleNotes: MoldingRuleNoteRow[];
  pullLogs: MoldingPullLogRow[];
  rebalanceLogs: MoldingRebalanceLogRow[];
  manualAdjustments: MoldingManualAdjustmentRow[];
  topupCandidates: MoldingTopupCandidate[];
  skuMoldedOrderQty20: Record<string, number>;
  totals: MoldingRunTotals;
  coldCementPulled?: ColdCementColorPullItem[];
}

// ---------------------------------------------------------------------------
// 3. 颜色与规则文案解析器（覆盖线上 16 种规则句式）
// ---------------------------------------------------------------------------

/** 归一化颜色名称用于规则集合与同色配比关联：去空白、长度 > 1 时去尾「色」。 */
export function normalizeColorKey(color: unknown): string {
  const s = String(color ?? '').trim().replace(/\s+/g, '');
  if (!s) return '';
  if (s.length > 1 && s.endsWith('色')) {
    return s.slice(0, -1);
  }
  return s;
}

const NON_COLOR_PHRASES = new Set([
  '大底同色',
  '大底',
  '同料',
  '同色',
  '同底',
  '鞋底',
  '底料',
  '其他颜色',
  '其它颜色',
  '其他',
  '其它',
  '其余颜色',
  '其余',
  '只有一个配色',
  '单配色',
  '各不相同',
  '顺帮面材料',
  '顺帮面材料色',
  '白色底',
  '大底白色',
  '大底米色',
  '大底黑色',
]);

const OTHER_COLOR_MARKER_REGEX = /(?:其他颜色|其它颜色|其余颜色|其他|其它|其余)/;
const COLOR_ROOT_REGEX =
  /[黑白色米灰蓝粉绿紫红黄棕咖橙杏卡金银驼青玫栗酒藏烟豆沙肤奶炭焦墨苹果草薄荷]/;
const ORPHAN_NON_COLOR_DESC_REGEX =
  /(?:模具|配比|模|轮|码|款|底|帮面|材料|新|旧|共|单|全|套|说明|备注|如下|\d)/;

/** 从规则颜色片段提取标准化后的独立颜色列表。 */
function extractColorTokens(rawPart: string): string[] {
  const stripped = rawPart
    .replace(
      /(?:是同色鞋底|同色鞋底|同色底|同底料|同底|底料|鞋底|单色|单SKU分别适用|单SKU|分别适用|可通用|通用|单用|配比)/g,
      ' ',
    )
    .trim();
  if (!stripped) return [];

  const parts = stripped
    .split(/[/／、,，和及与+]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    if (NON_COLOR_PHRASES.has(part) || OTHER_COLOR_MARKER_REGEX.test(part)) {
      continue;
    }
    const norm = normalizeColorKey(part);
    if (!norm || NON_COLOR_PHRASES.has(norm) || seen.has(norm)) continue;
    seen.add(norm);
    tokens.push(norm);
  }
  return tokens;
}

/** 提取跨款关联款号（含全写如 asT102 / AST-203 与短数字如 101 / 203）。 */
function extractCrossStyleCodes(
  spuUpper: string,
  ruleText: string,
): { crossStyles: string[]; remainingRuleText: string } {
  const prefixMatch = spuUpper.match(/^([A-Z]{2,5})\d+/);
  const defaultPrefix = prefixMatch ? prefixMatch[1] : 'AST';

  const found = new Set<string>();
  if (spuUpper) found.add(spuUpper);

  // 1) 显式款号（如 asT102、AST203）
  const fullCodeRegex = /\b([A-Za-z]{2,5}\d{3,8})\b/g;
  let m: RegExpExecArray | null;
  while ((m = fullCodeRegex.exec(ruleText)) !== null) {
    found.add(m[1].toUpperCase());
  }

  // 2) 拉通 / 同模具 / 同底语境中的数字简写（如 "同101底"、"与202/203 同模具"）
  const crossSentenceRegex =
    /(?:可?与|同)\s*[A-Za-z0-9/、，,\s]+?(?:拉通|同一?套?模具|同模具|底)/g;
  let sentenceMatch: RegExpExecArray | null;
  while ((sentenceMatch = crossSentenceRegex.exec(ruleText)) !== null) {
    const seg = sentenceMatch[0];
    const numMatches = seg.match(/\b(\d{3,7})\b/g);
    if (numMatches) {
      for (const digits of numMatches) {
        found.add(`${defaultPrefix}${digits}`);
      }
    }
  }

  // 剥离纯跨款声明前置句（如 "与AST203是同一套模具。"），避免其中的字母/数字干扰后续颜色分词
  let remainingRuleText = ruleText
    .replace(
      /(?:可?与\s*[A-Za-z0-9/、，,\s]+?(?:是?同一?套?模具|同模具|拉通配比|拉通))[。；;，,\s]*/g,
      '',
    )
    .replace(/(?:同\s*[A-Za-z0-9]+\s*底)[。；;，,\s]*/g, '');

  // 若剥离后为空（如 "可与asT102拉通配比" 或 "与202/203 同模具"），说明整句就是跨款通用声明
  if (!remainingRuleText.trim() && found.size > 1) {
    remainingRuleText = '通用配比';
  }

  const crossStyles = [...found].sort();
  return { crossStyles, remainingRuleText };
}

function stripPurePrefix(colorNorm: string): string {
  return colorNorm.startsWith('纯') && colorNorm.length > 1
    ? colorNorm.slice(1)
    : colorNorm;
}

/** 判断规则提取的颜色词与 SKU 归一化颜色是否语义一致（精确 / 纯色前缀 / 长主色后缀）。 */
function doesRuleColorMatch(ruleToken: string, skuColorNorm: string): boolean {
  if (!ruleToken || !skuColorNorm) return false;
  if (ruleToken === skuColorNorm) return true;
  if (stripPurePrefix(ruleToken) === stripPurePrefix(skuColorNorm)) return true;
  if (
    ruleToken.length >= 2 &&
    skuColorNorm.length > ruleToken.length &&
    skuColorNorm.endsWith(ruleToken)
  ) {
    return true;
  }
  return false;
}

/**
 * 解析线上 16 种注塑配比规则自然语言文本，输出结构化 `mergeGroupKey` 及颜色分类。
 *
 * 规则分类：
 * - 单用：`SINGLE:<SPU>:<normColor>`
 * - 全款通用：`STYLE:<SPU>:COMMON`
 * - 部分颜色通用：`PARTIAL:<SPU>:<sortedCommonColors>`
 * - 跨款拉通：`CROSS:<sortedSpus>`（或若同句混有分组说明：`CROSS:<sortedSpus>:<groupColors|SINGLE:...>`）
 */
export function parseMoldingRuleText(
  spu: unknown,
  color: unknown,
  ruleText: unknown,
): ParsedMoldingRule {
  const spuUpper = normalizeStyleLookupKey(spu);
  const normColor = normalizeColorKey(color);
  // 飞书单元格内部常包含折行 \n（如 "黑色，全黑色同色鞋底\n可通用配比"），必须先归一化为空格，不能当作分句断句符
  const raw = String(ruleText ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!raw) {
    return {
      mode: 'single',
      isUniversal: false,
      mergeGroupKey: `SINGLE:${spuUpper}:${normColor}`,
      crossStyleCodes: spuUpper ? [spuUpper] : [],
      commonColors: [],
      singleColors: normColor ? [normColor] : [],
      rawRuleText: String(ruleText ?? '').trim(),
    };
  }

  const { crossStyles, remainingRuleText } = extractCrossStyleCodes(
    spuUpper,
    raw,
  );
  const hasCrossStyle = crossStyles.length > 1;
  const crossKeyPrefix = `CROSS:${crossStyles.join('_')}`;

  // 按定性动作末尾将整句切分成独立规则片段（兼容无标点、多空格、分号、逗号）
  const segmentRegex =
    /[^。；;]+?(?:可?通用配比|单用配比|单色配比|单SKU[^，。；;]*配比|可通用|通用|单用)(?=[，,。；;\s]|$)|[^。；;]+/g;

  const rawSegments = remainingRuleText.match(segmentRegex) ?? [];

  interface RuleClause {
    kind: 'common' | 'single';
    colors: string[];
    isCatchAllOther: boolean;
  }

  const clauses: RuleClause[] = [];
  let pendingOrphanColors: string[] = [];

  for (const seg of rawSegments) {
    const trimmed = seg.replace(/^[，,。；;\s]+|[，,。；;\s]+$/g, '').trim();
    if (!trimmed) continue;

    const isSingle =
      /(?:单用|单色|单SKU|只有一个配色|各不相同|不通用)/.test(trimmed);
    const isCommon = !isSingle && /(?:通用|拉通|同模具)/.test(trimmed);
    if (!isSingle && !isCommon) {
      // 兼容人工用分号误隔开的纯颜色前缀（如 "粉色；大童米色，单用配比；"），
      // 但严格过滤含模具/轮次/鞋底/数量等非颜色说明前缀（如 "新版模具；可通用配比"）。
      if (
        !/[：:]/.test(trimmed) &&
        !OTHER_COLOR_MARKER_REGEX.test(trimmed) &&
        !ORPHAN_NON_COLOR_DESC_REGEX.test(trimmed)
      ) {
        const orphanColors = extractColorTokens(trimmed);
        if (
          orphanColors.length > 0 &&
          orphanColors.every((tok) => COLOR_ROOT_REGEX.test(tok))
        ) {
          pendingOrphanColors.push(...orphanColors);
        }
      }
      continue;
    }

    // 有冒号时：冒号左侧是适用鞋面颜色（除非左侧是 "各不相同"），右侧是大底/工艺描述
    const colonIdx = trimmed.search(/[：:]/);
    const colorSource =
      colonIdx !== -1 ? trimmed.slice(0, colonIdx).trim() : trimmed;

    const colors = [
      ...(colonIdx === -1 ? pendingOrphanColors : []),
      ...extractColorTokens(colorSource),
    ];
    pendingOrphanColors = [];
    const isCatchAllOther = OTHER_COLOR_MARKER_REGEX.test(colorSource);

    clauses.push({
      kind: isCommon ? 'common' : 'single',
      colors: Array.from(new Set(colors)),
      isCatchAllOther,
    });
  }

  const allCommonGroups = clauses
    .filter((c) => c.kind === 'common' && c.colors.length > 0)
    .map((c) => [...c.colors].sort());
  const flatCommonColors = Array.from(new Set(allCommonGroups.flat())).sort();
  const flatSingleColors = Array.from(
    new Set(
      clauses
        .filter((c) => c.kind === 'single')
        .flatMap((c) => c.colors),
    ),
  ).sort();

  const rawOriginal = String(ruleText ?? '').trim();

  // 先判显式单用精确命中（防止后缀匹配误覆盖明确单用颜色），再判通用组匹配
  const matchedExplicitSingleExact = flatSingleColors.some(
    (tok) => tok === normColor || stripPurePrefix(tok) === stripPurePrefix(normColor),
  );
  if (matchedExplicitSingleExact) {
    return {
      mode: hasCrossStyle
        ? 'cross_style'
        : allCommonGroups.length > 0
          ? 'partial_common'
          : 'single',
      isUniversal: false,
      mergeGroupKey: `SINGLE:${spuUpper}:${normColor}`,
      crossStyleCodes: crossStyles,
      commonColors: flatCommonColors,
      singleColors: flatSingleColors,
      rawRuleText: rawOriginal,
    };
  }

  // 1) 若明确写出指定颜色通用组（部分颜色通用 / 跨款且指定部分颜色通用）
  const matchedCommonGroup = allCommonGroups.find((grp) =>
    grp.some((tok) => doesRuleColorMatch(tok, normColor)),
  );
  if (matchedCommonGroup) {
    const groupSuffix = matchedCommonGroup.join('_');
    const mergeGroupKey = hasCrossStyle
      ? `${crossKeyPrefix}:${groupSuffix}`
      : `PARTIAL:${spuUpper}:${groupSuffix}`;
    return {
      mode: hasCrossStyle ? 'cross_style' : 'partial_common',
      isUniversal: true,
      mergeGroupKey,
      crossStyleCodes: crossStyles,
      commonColors: flatCommonColors,
      singleColors: flatSingleColors,
      rawRuleText: rawOriginal,
    };
  }

  // 2) 若命中单用后缀匹配、或「其他颜色单用」、或存在部分通用组但当前颜色未命中通用组
  const matchedExplicitSingle = flatSingleColors.some((tok) =>
    doesRuleColorMatch(tok, normColor),
  );
  const hasPartialRestriction =
    allCommonGroups.length > 0 ||
    clauses.some((c) => c.kind === 'single' && c.isCatchAllOther);

  if (matchedExplicitSingle || hasPartialRestriction) {
    return {
      mode: hasCrossStyle
        ? 'cross_style'
        : allCommonGroups.length > 0
          ? 'partial_common'
          : 'single',
      isUniversal: false,
      mergeGroupKey: `SINGLE:${spuUpper}:${normColor}`,
      crossStyleCodes: crossStyles,
      commonColors: flatCommonColors,
      singleColors: flatSingleColors,
      rawRuleText: rawOriginal,
    };
  }

  // 3) 无颜色限定的整款/跨款动作判定
  const hasWholeSingle = clauses.some(
    (c) => c.kind === 'single' && c.colors.length === 0,
  );
  if (hasWholeSingle) {
    return {
      mode: 'single',
      isUniversal: false,
      mergeGroupKey: `SINGLE:${spuUpper}:${normColor}`,
      crossStyleCodes: crossStyles,
      commonColors: flatCommonColors,
      singleColors: flatSingleColors,
      rawRuleText: rawOriginal,
    };
  }

  if (hasCrossStyle) {
    return {
      mode: 'cross_style',
      isUniversal: true,
      mergeGroupKey: crossKeyPrefix,
      crossStyleCodes: crossStyles,
      commonColors: flatCommonColors,
      singleColors: flatSingleColors,
      rawRuleText: rawOriginal,
    };
  }

  const hasWholeCommon = clauses.some(
    (c) => c.kind === 'common' && c.colors.length === 0,
  );
  if (hasWholeCommon) {
    return {
      mode: 'style_common',
      isUniversal: true,
      mergeGroupKey: `STYLE:${spuUpper}:COMMON`,
      crossStyleCodes: crossStyles,
      commonColors: flatCommonColors,
      singleColors: flatSingleColors,
      rawRuleText: rawOriginal,
    };
  }

  return {
    mode: 'single',
    isUniversal: false,
    mergeGroupKey: `SINGLE:${spuUpper}:${normColor}`,
    crossStyleCodes: crossStyles,
    commonColors: flatCommonColors,
    singleColors: flatSingleColors,
    rawRuleText: rawOriginal,
  };
}

// ---------------------------------------------------------------------------
// 4. 配码规则 Excel/飞书表格行清洗函数
// ---------------------------------------------------------------------------

const SKU_VALUE_PATTERN = /^[A-Za-z]{2,5}\d{5,9}(?:[-_]\w+)?$/;
const DIRTY_STYLE_HEADER_PATTERN = /^[A-Za-z]{2,5}\d{5,9}$/;

function pickFirstField(
  row: Record<string, unknown>,
  candidates: readonly string[],
): unknown {
  for (const key of candidates) {
    if (key in row && row[key] !== undefined && row[key] !== null) {
      const val = String(row[key]).trim();
      if (val !== '') return row[key];
    }
  }
  return undefined;
}

function toNonNegativeInt(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Math.round(val) : 0;
  }
  const str = String(val ?? '').replace(/,/g, '').trim();
  if (!str) return 0;
  const num = Number(str);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
}

/** 清洗尺码展示（复用共享契约，去掉「色」前缀、「码」后缀与分号，保留 `W`）。 */
const cleanMoldingSizeLabel = formatWorkflowSizeLabel;

/**
 * A1 规则 1+2：拆解规格字符串并清除分号及尾部脏色字（`色/紫/杏/蓝/棕`），
 * 如 `"粉色 36码"` / `"黑色;37码;蓝"` / `"米色38码棕;"` / `"白色;40W"`。
 */
export function parseMoldingSpec(specRaw: unknown): {
  color: string;
  size: string;
} {
  const spec = String(specRaw ?? '')
    .trim()
    .replace(/[;；]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!spec) return { color: '', size: '' };

  const match = spec.match(
    /^(.*?)[;；\s]*(\d{2}(?:\.\d+)?W?)\s*码?(?:[;；\s]*[色紫杏蓝棕])*$/i,
  );
  if (match) {
    const color = match[1].replace(/[;；\s]+$/g, '').trim();
    const size = match[2].toUpperCase();
    return { color, size };
  }
  return { color: spec, size: '' };
}

/** A1 规则 1：统一规格字符串为 `颜色 NN码`（去分号与尾部脏色字）。 */
export function cleanMoldingSpecText(
  specRaw: unknown,
  fallbackColor?: unknown,
  fallbackSize?: unknown,
): string {
  const parsed = parseMoldingSpec(specRaw);
  const color =
    parsed.color ||
    String(fallbackColor ?? '')
      .replace(/[;；]+/g, '')
      .trim();
  const size = parsed.size || cleanMoldingSizeLabel(fallbackSize);
  if (color && size) return `${color} ${size}码`;
  if (size) return `${size}码`;
  return color;
}

/**
 * A1 规则 2：尺码优先提取「规格」末尾数字再回落尺码列，统一输出 `NN码`。
 * 解决 AST-116 规格 40-45 与尺码列 36-41 冲突。
 */
export function normalizeMoldingSizeLabel(
  specRaw: unknown,
  rawSize?: unknown,
): string {
  const parsed = parseMoldingSpec(specRaw);
  const core = parsed.size || cleanMoldingSizeLabel(rawSize);
  if (!core) return '';
  return /^\d+(?:\.\d+)?W?$/i.test(core) ? `${core.toUpperCase()}码` : core;
}

function normalizeMoldingCraftLabel(
  raw: unknown,
  spu?: unknown,
  overrides: Readonly<Record<string, WorkflowCraftType>> = DEFAULT_MOLDING_CRAFT_OVERRIDES,
): WorkflowCraftType {
  const spuUpper = normalizeStyleLookupKey(spu);
  if (spuUpper && overrides) {
    for (const [key, value] of Object.entries(overrides)) {
      if (normalizeStyleLookupKey(key) === spuUpper) return value;
    }
  }
  const text = String(raw ?? '').trim();
  if (text.includes('注塑')) return '注塑';
  if (text.includes('冷粘')) return '冷粘';
  return '待补';
}

/**
 * A1 规则 3：空工艺推断——三厂配比任一 > 0 判 `'注塑'`，全空判 `'冷粘'`；
 * 有显式工艺时按配码覆写表与关键词归一（不受旧冷粘硬编码拦截 AST-116）。
 */
export function inferMoldingCraftType(
  craftRaw: unknown,
  factoryCaps: Partial<Record<MoldingFactoryName, number>>,
  spu?: unknown,
): WorkflowCraftType {
  const spuUpper = normalizeStyleLookupKey(spu);
  const override = spuUpper ? DEFAULT_MOLDING_CRAFT_OVERRIDES[spuUpper] : undefined;
  if (override) return override;
  const raw = String(craftRaw ?? '').trim();
  if (raw) {
    const normalized = normalizeMoldingCraftLabel(raw, spuUpper, DEFAULT_MOLDING_CRAFT_OVERRIDES);
    if (normalized === '注塑' || normalized === '冷粘') return normalized;
  }
  const hasAnyCap = Object.values(factoryCaps).some((v) => (v ?? 0) > 0);
  return hasAnyCap ? '注塑' : '冷粘';
}

/** A1 规则 4：配比规则为空时统一写入 `'单色单配比'`，严禁写入「通用配比」防止正则误并组。 */
export function normalizeMoldingRuleLabel(ruleTextRaw: unknown): string {
  const trimmed = String(ruleTextRaw ?? '').trim();
  return trimmed || '单色单配比';
}

export function isMaleMiddleSize(sizeNum: number): boolean {
  return sizeNum >= 40 && sizeNum <= 43;
}

export function isMaleShoeGroup(
  category?: string | null,
  sizeNums?: readonly number[],
): boolean {
  const cat = String(category ?? '').trim();
  if (cat.includes('男')) return true;
  if (cat.includes('女') || cat.includes('童')) return false;
  const maxSize = Math.max(0, ...(sizeNums ?? []).filter((n) => Number.isFinite(n) && n < 100));
  return maxSize >= 44;
}

/**
 * F3 全鞋（含冷粘）同色 >=4 码补齐（纯函数）：
 * 当冷粘同色有需求尺码数 < minSizes(默认4) 时，从同 SKC 候选码按尺码曲线优先级
 * 补足至 4 码，补入量按 20 双向上步进。
 */
export function completeColdCementColorSizes(input: {
  demands: readonly ColdCementSkuInput[];
  candidates: readonly ColdCementSizeCandidate[];
  minSizes?: number;
  stepQty?: number;
  curveWeightsBySku?: Readonly<Record<string, number>>;
}): CompleteColdCementResult {
  const minSizes = input.minSizes ?? MIN_GROUP_SIZE_COUNT;
  const stepQty = input.stepQty ?? 20;
  const roundStep = (val: number) => {
    if (val <= 0) return stepQty;
    return Math.ceil((val - 1e-9) / stepQty) * stepQty;
  };

  interface ColdGroup {
    spuUpper: string;
    color: string;
    normColor: string;
    category?: string;
    demandedSkus: Set<string>;
    distinctSizes: Set<string>;
    sizeNums: number[];
    totalDemQty: number;
    totalDemWeight: number;
    items: ColdCementColorPullItem[];
  }

  const groups = new Map<string, ColdGroup>();
  for (const row of input.demands) {
    if (!Number.isFinite(row.qty) || row.qty <= 0) continue;
    const skuUpper = normalizeStyleLookupKey(row.sku);
    if (!skuUpper) continue;
    const spuUpper =
      normalizeStyleLookupKey(row.spu) ||
      (skuUpper.includes('-') ? skuUpper.split('-')[0] : '');
    const craft = normalizeMoldingCraftLabel(
      row.craftType,
      spuUpper,
      DEFAULT_MOLDING_CRAFT_OVERRIDES,
    );
    if (craft === '注塑') continue;

    const color = String(row.color ?? '').trim();
    const normColor = normalizeColorKey(color);
    const size = cleanMoldingSizeLabel(row.size) || String(row.size ?? '').trim();
    const sizeNum = parseSizeNumber(size);
    const groupKey = `${spuUpper}\u0000${normColor}`;

    let grp = groups.get(groupKey);
    if (!grp) {
      grp = {
        spuUpper,
        color,
        normColor,
        category: row.category,
        demandedSkus: new Set(),
        distinctSizes: new Set(),
        sizeNums: [],
        totalDemQty: 0,
        totalDemWeight: 0,
        items: [],
      };
      groups.set(groupKey, grp);
    }
    if (row.category && !grp.category) grp.category = row.category;
    grp.demandedSkus.add(skuUpper);
    if (size) grp.distinctSizes.add(size);
    if (sizeNum < 100) grp.sizeNums.push(sizeNum);
    grp.totalDemQty += row.qty;
    const w = input.curveWeightsBySku?.[skuUpper] ?? row.curveWeight ?? 0;
    if (w > 0) grp.totalDemWeight += w;

    grp.items.push({
      sku: skuUpper,
      spu: formatDisplayStyleCode(spuUpper),
      rawSpu: spuUpper,
      color,
      size,
      qty20: ceilTo20(row.qty),
      reason: '原冷粘需求按 20 向上取整',
    });
  }

  const candidatesByGroup = new Map<string, ColdCementSizeCandidate[]>();
  for (const cand of input.candidates) {
    const skuUpper = normalizeStyleLookupKey(cand.sku);
    if (!skuUpper) continue;
    const spuUpper =
      normalizeStyleLookupKey(cand.spu) ||
      (skuUpper.includes('-') ? skuUpper.split('-')[0] : '');
    const normColor = normalizeColorKey(cand.color);
    const groupKey = `${spuUpper}\u0000${normColor}`;
    const list = candidatesByGroup.get(groupKey) ?? [];
    list.push({ ...cand, sku: skuUpper, spu: spuUpper });
    candidatesByGroup.set(groupKey, list);
  }

  const allItems: ColdCementColorPullItem[] = [];
  const pulled: ColdCementColorPullItem[] = [];

  for (const [groupKey, grp] of groups.entries()) {
    allItems.push(...grp.items);
    if (grp.distinctSizes.size >= minSizes) continue;

    const rawCands = candidatesByGroup.get(groupKey) ?? [];
    const beforeCount = grp.distinctSizes.size;
    const maleShoe = isMaleShoeGroup(grp.category, [
      ...grp.sizeNums,
      ...rawCands.map((c) => parseSizeNumber(cleanMoldingSizeLabel(c.size) || c.size)),
    ]);

    const sortedCands = rawCands
      .map((cand) => {
        const cleanSize = cleanMoldingSizeLabel(cand.size) || String(cand.size ?? '').trim();
        const sNum = parseSizeNumber(cleanSize);
        const weight = input.curveWeightsBySku?.[cand.sku] ?? cand.curveWeight ?? 0;
        const minDist =
          grp.sizeNums.length > 0 && sNum < 100
            ? Math.min(...grp.sizeNums.map((d) => Math.abs(sNum - d)))
            : 999;
        return { cand, cleanSize, sNum, weight, minDist };
      })
      .filter(
        (c) =>
          !grp.demandedSkus.has(c.cand.sku) &&
          (!c.cleanSize || !grp.distinctSizes.has(c.cleanSize)),
      )
      .sort(
        (a, b) =>
          b.weight - a.weight ||
          a.minDist - b.minDist ||
          (maleShoe ? Number(isMaleMiddleSize(b.sNum)) - Number(isMaleMiddleSize(a.sNum)) : 0) ||
          a.sNum - b.sNum ||
          a.cand.sku.localeCompare(b.cand.sku),
      );

    for (const item of sortedCands) {
      if (grp.distinctSizes.size >= minSizes) break;
      if (item.cleanSize && grp.distinctSizes.has(item.cleanSize)) continue;

      const estRaw =
        item.weight > 0 && grp.totalDemWeight > 0
          ? (grp.totalDemQty * item.weight) / grp.totalDemWeight
          : stepQty;
      const qty20 = Math.max(stepQty, roundStep(estRaw));
      if (item.cleanSize) grp.distinctSizes.add(item.cleanSize);
      grp.demandedSkus.add(item.cand.sku);

      const pulledItem: ColdCementColorPullItem = {
        sku: item.cand.sku,
        spu: formatDisplayStyleCode(grp.spuUpper),
        rawSpu: grp.spuUpper,
        color: item.cand.color || grp.color,
        size: item.cleanSize,
        qty20,
        reason: `冷粘同色仅 ${beforeCount} 码 (<${minSizes}码)，按尺码曲线从同 SKC 补齐 20 双步进 ${qty20} 双`,
      };
      pulled.push(pulledItem);
      allItems.push(pulledItem);
    }
  }

  return { items: allItems, pulled };
}

/**
 * 清洗导入的注塑配码规则表原始行：
 * - 兼容标准表头（SKU编号/SKU）及首列脏表头（如第一行丢失导致键名为 `AST-108`）；
 * - 优先提取 `规格` 末尾数字作为尺码再回落尺码列，清除分号与尾部脏色字；
 * - 工艺空时按三厂配比判定（任一>0 -> 注塑，全空 -> 冷粘），规则空写 `'单色单配比'`；
 * - 提取 `Apex Mold Works` / `Meridian Craft` / `Vanguard Sole Lab` 模位上限并按 `SKU.upper()` 去重。
 */
export function normalizeMoldingRuleRows(
  rawRows: readonly Record<string, unknown>[],
): MoldingRuleItem[] {
  const bySku = new Map<string, MoldingRuleItem>();

  for (const rawRow of rawRows) {
    if (!rawRow || typeof rawRow !== 'object') continue;

    // 1) 提取 SKU：优先标准表头，再兜底脏表头（键名是款号或 __EMPTY，且值是 SKU 编码）
    let skuVal = pickFirstField(rawRow, [
      'SKU编号',
      'SKU',
      'sku',
      'SKU(主键)',
      'skuCode',
      '产品编码',
    ]);
    let dirtyStyleKey: string | null = null;

    if (skuVal === undefined) {
      for (const [k, v] of Object.entries(rawRow)) {
        const keyTrimmed = k.trim();
        const valStr = String(v ?? '').trim();
        if (
          (DIRTY_STYLE_HEADER_PATTERN.test(keyTrimmed) ||
            keyTrimmed.startsWith('__EMPTY')) &&
          SKU_VALUE_PATTERN.test(valStr)
        ) {
          skuVal = valStr;
          if (DIRTY_STYLE_HEADER_PATTERN.test(keyTrimmed)) {
            dirtyStyleKey = keyTrimmed.toUpperCase();
          }
          break;
        }
      }
    }

    const skuUpper = normalizeStyleLookupKey(skuVal);
    if (!skuUpper) continue;

    // 2) 提取款号
    const rawSpu = pickFirstField(rawRow, [
      '款号',
      'SPU',
      'spu',
      '款式编码',
      'appSpu',
    ]);
    const derivedSpu = skuUpper.includes('-') ? skuUpper.split('-')[0] : '';
    const spuUpper =
      normalizeStyleLookupKey(rawSpu) || derivedSpu || dirtyStyleKey || '';
    if (!spuUpper) continue;

    // 3) 拆解规格、颜色、尺码（A1：尺码优先提取规格末尾数字再回落尺码列）
    const specRaw = pickFirstField(rawRow, ['规格', 'spec', '规格型号']);
    const parsedSpec = parseMoldingSpec(specRaw);

    const rawColor = pickFirstField(rawRow, ['颜色', 'color', '色名']);
    const cleanedRawColor = String(rawColor ?? '')
      .replace(/[;；]+/g, '')
      .trim();
    const color = cleanedRawColor || parsedSpec.color || '';

    const rawSize = pickFirstField(rawRow, ['尺码', 'size', '码数']);
    const size = parsedSpec.size || cleanMoldingSizeLabel(rawSize) || '';
    const cleanedSpec = cleanMoldingSpecText(specRaw, color, size);

    const rawCategory = pickFirstField(rawRow, ['品类', '大类', '鞋类', 'category', 'shoeCategory']);
    const category = String(rawCategory ?? '').trim() || undefined;

    // 4) 提取三厂模位上限
    const apexMold = toNonNegativeInt(
      pickFirstField(rawRow, [
        'Apex Mold Works配比',
        'Apex Mold Works',
        'Apex Mold Works模位',
        'Apex Mold Works模具',
      ]),
    );
    const meridianCraft = toNonNegativeInt(
      pickFirstField(rawRow, [
        'Meridian Craft配比',
        'Meridian Craft',
        'Meridian Craft模位',
        'Meridian Craft模具',
      ]),
    );
    const vanguardSole = toNonNegativeInt(
      pickFirstField(rawRow, [
        'Vanguard Sole Lab配比',
        'Vanguard Sole Lab',
        'Vanguard Sole Lab模位',
        'Vanguard Sole Lab模具',
      ]),
    );

    const factoryCaps: Partial<Record<MoldingFactoryName, number>> = {
      'Apex Mold Works': apexMold,
      'Meridian Craft': meridianCraft,
      'Vanguard Sole Lab': vanguardSole,
    };

    // 5) 规则文案与工艺判定
    const rawRuleText = pickFirstField(rawRow, ['配比规则', '配码规则', 'ruleText', '规则']);
    const ruleText = normalizeMoldingRuleLabel(rawRuleText);
    const craftRaw = String(
      pickFirstField(rawRow, ['生产工艺', '工艺', '工艺分类', 'craftType']) ?? '',
    ).trim();
    const craftType = inferMoldingCraftType(craftRaw, factoryCaps, spuUpper);
    const forceColdCement =
      craftType === '冷粘' &&
      DEFAULT_MOLDING_CRAFT_OVERRIDES[spuUpper] !== '注塑';

    const existing = bySku.get(skuUpper);
    if (existing) {
      // 若飞书/Excel 重复 SKU 行，取各厂较大非零配比并保留非空规则文本
      for (const fac of DEFAULT_MOLDING_FACTORIES) {
        existing.factoryCaps[fac] = Math.max(
          existing.factoryCaps[fac] ?? 0,
          factoryCaps[fac] ?? 0,
        );
      }
      if (String(rawRuleText ?? '').trim()) existing.ruleText = ruleText;
      if (color && !existing.color) existing.color = color;
      if (size && !existing.size) existing.size = size;
      if (cleanedSpec && !existing.cleanedSpec) existing.cleanedSpec = cleanedSpec;
      if (category && !existing.category) existing.category = category;
      if (!craftRaw && existing.craftType === '冷粘') {
        const mergedCraft = inferMoldingCraftType('', existing.factoryCaps, spuUpper);
        existing.craftType = mergedCraft;
        existing.forceColdCement =
          mergedCraft === '冷粘' &&
          DEFAULT_MOLDING_CRAFT_OVERRIDES[spuUpper] !== '注塑'
            ? true
            : undefined;
      }
    } else {
      bySku.set(skuUpper, {
        sku: skuUpper,
        spu: spuUpper,
        color,
        size,
        category,
        factoryCaps,
        ruleText,
        craftType,
        cleanedSpec,
        forceColdCement: forceColdCement || undefined,
      });
    }
  }

  return Array.from(bySku.values());
}

// ---------------------------------------------------------------------------
// 5. 内部配码模型与确定性优化求解器
// ---------------------------------------------------------------------------

interface InternalSkuState {
  sku: string;
  spuUpper: string;
  color: string;
  size: string;
  sizeNum: number;
  category?: string;
  demand: number;
  isOriginalDemand: boolean;
  countries: WorkflowCountryCode[];
  rule: MoldingRuleItem;
  parsedRule: ParsedMoldingRule;
  groupKey: string;
}

interface InternalGroupAllocationRow {
  groupKey: string;
  groupNo: number;
  spuUpper: string;
  groupColorLabel: string;
  factory: string;
  rounds: number;
  isTopup: boolean;
  isMaleShoe?: boolean;
  topupGap?: number;
  skus: Array<{
    sku: string;
    spuUpper: string;
    color: string;
    size: string;
    sizeNum: number;
    molds: number;
    rounds: number;
    qty: number;
    demand: number;
    countries: WorkflowCountryCode[];
  }>;
}

interface SolvedBatchCandidate {
  factory: string;
  rounds: number;
  moldTarget: number;
  allocations: Map<string, number>;
  outputBySku: Map<string, number>;
  score: number;
}

function deviationCost(demand: number, output: number): number {
  if (output < demand) return 1.5 * (demand - output);
  return 1.0 * (output - demand);
}

function totalDeviation(
  skus: readonly InternalSkuState[],
  demandMap: ReadonlyMap<string, number>,
  outputMap: ReadonlyMap<string, number>,
): number {
  let sum = 0;
  for (const s of skus) {
    const d = demandMap.get(s.sku) ?? 0;
    const o = outputMap.get(s.sku) ?? 0;
    sum += deviationCost(d, o);
  }
  return sum;
}

function getFactoryCap(
  rule: MoldingRuleItem,
  factory: string,
): number {
  const base = rule.factoryCaps[factory] ?? 0;
  if (base <= 0) return 0;
  if (rule.overrideMoldCap != null && rule.overrideMoldCap > 0) {
    return Math.min(base, rule.overrideMoldCap);
  }
  return base;
}

/**
 * 在固定工厂、总模位数 `moldTarget` 与轮次 `rounds` 下求可分离凸目标函数的精确全局最优解。
 * 约束：每个入组 SKU 至少 1 模且不超过工厂登记上限 `cap`；Σmolds = moldTarget。
 */
function solveSingleGroupFixedMolds(
  skus: readonly InternalSkuState[],
  demandMap: ReadonlyMap<string, number>,
  factory: string,
  moldTarget: number,
  rounds: number,
  isMaleShoe = false,
): SolvedBatchCandidate | null {
  if (skus.length === 0 || moldTarget < skus.length || rounds <= 0) {
    return null;
  }

  let capSum = 0;
  for (const s of skus) {
    const cap = getFactoryCap(s.rule, factory);
    if (cap < 1) return null;
    capSum += cap;
  }
  if (moldTarget > capSum) return null;

  const molds = new Map<string, number>();
  for (const s of skus) {
    molds.set(s.sku, 1);
  }

  const unitOut = PAIRS_PER_MOLD_ROUND * rounds;
  let remaining = moldTarget - skus.length;

  while (remaining > 0) {
    let bestSku: InternalSkuState | null = null;
    let bestDelta = Infinity;
    let bestGap = -Infinity;

    for (const s of skus) {
      const curM = molds.get(s.sku) ?? 0;
      const cap = getFactoryCap(s.rule, factory);
      if (curM >= cap) continue;

      const d = demandMap.get(s.sku) ?? 0;
      const curOut = curM * unitOut;
      const nextOut = (curM + 1) * unitOut;
      const delta = deviationCost(d, nextOut) - deviationCost(d, curOut);
      const gap = d - curOut;
      const preferMiddle =
        isMaleShoe &&
        bestSku !== null &&
        isMaleMiddleSize(s.sizeNum) !== isMaleMiddleSize(bestSku.sizeNum)
          ? isMaleMiddleSize(s.sizeNum)
          : null;

      if (
        delta < bestDelta - 1e-9 ||
        (Math.abs(delta - bestDelta) <= 1e-9 &&
          (gap > bestGap + 1e-9 ||
            (Math.abs(gap - bestGap) <= 1e-9 &&
              bestSku !== null &&
              (preferMiddle !== null
                ? preferMiddle
                : s.sizeNum < bestSku.sizeNum ||
                  (s.sizeNum === bestSku.sizeNum && s.sku < bestSku.sku)))))
      ) {
        bestSku = s;
        bestDelta = delta;
        bestGap = gap;
      }
    }

    if (!bestSku) break;
    molds.set(bestSku.sku, (molds.get(bestSku.sku) ?? 0) + 1);
    remaining -= 1;
  }

  const outputBySku = new Map<string, number>();
  for (const s of skus) {
    outputBySku.set(s.sku, (molds.get(s.sku) ?? 0) * unitOut);
  }

  return {
    factory,
    rounds,
    moldTarget,
    allocations: molds,
    outputBySku,
    score: totalDeviation(skus, demandMap, outputBySku),
  };
}

/** 构造候选轮次集合（围绕总需求/总容量理想值与最大单码需要轮次，完全确定性）。 */
function buildCandidateRounds(
  skus: readonly InternalSkuState[],
  demandMap: ReadonlyMap<string, number>,
  moldTarget: number,
  factory: string,
): number[] {
  const totalDemand = skus.reduce(
    (sum, s) => sum + (demandMap.get(s.sku) ?? 0),
    0,
  );
  if (totalDemand <= 0) return [1];

  const ideal = totalDemand / (moldTarget * PAIRS_PER_MOLD_ROUND);
  const candidates = new Set<number>();
  const floorR = Math.max(1, Math.floor(ideal));
  const ceilR = Math.max(1, Math.ceil(ideal));
  for (let r = Math.max(1, floorR - 1); r <= ceilR + 1; r += 1) {
    candidates.add(r);
  }

  // 若某个码需求显著高、受限模位上限，补充该码所需最小轮次以防高需求欠产漏算
  let maxSingleSkuRounds = 1;
  for (const s of skus) {
    const cap = Math.max(1, getFactoryCap(s.rule, factory));
    const d = demandMap.get(s.sku) ?? 0;
    const reqR = Math.ceil(d / (cap * PAIRS_PER_MOLD_ROUND));
    if (reqR > maxSingleSkuRounds) maxSingleSkuRounds = reqR;
  }
  const cappedMaxR = Math.min(30, maxSingleSkuRounds);
  if (cappedMaxR > ceilR + 1 && cappedMaxR - ceilR <= 8) {
    for (let r = ceilR + 2; r <= cappedMaxR; r += 1) {
      candidates.add(r);
    }
  } else if (cappedMaxR > ceilR + 1) {
    candidates.add(Math.max(1, cappedMaxR - 1));
    candidates.add(cappedMaxR);
  }

  return [...candidates].sort((a, b) => a - b);
}

/** 为一组 SKU 在指定工厂下求解最优的单组方案（枚举 moldTarget 与 rounds）。 */
function solveBestSingleBatch(
  skus: readonly InternalSkuState[],
  demandMap: ReadonlyMap<string, number>,
  factory: string,
  moldRange: readonly [number, number],
  isMaleShoe = false,
): SolvedBatchCandidate | null {
  const [minM, maxM] = moldRange;
  let best: SolvedBatchCandidate | null = null;

  for (let m = maxM; m >= minM; m -= 1) {
    const roundsList = buildCandidateRounds(skus, demandMap, m, factory);
    for (const r of roundsList) {
      const cand = solveSingleGroupFixedMolds(
        skus,
        demandMap,
        factory,
        m,
        r,
        isMaleShoe,
      );
      if (!cand) continue;
      if (
        best === null ||
        cand.score < best.score - 1e-6 ||
        (Math.abs(cand.score - best.score) <= 1e-6 &&
          (cand.moldTarget > best.moldTarget ||
            (cand.moldTarget === best.moldTarget && cand.rounds < best.rounds)))
      ) {
        best = cand;
      }
    }
  }
  return best;
}

/** 求解单工厂下该组 SKU 的最优方案（支持 1 组、悬殊需求自动拆 2 组、超 12 码多片拆分）。 */
function solveGroupForFactory(
  skus: readonly InternalSkuState[],
  demandMap: ReadonlyMap<string, number>,
  factory: string,
  moldRange: readonly [number, number],
  isMaleShoe = false,
): { batches: SolvedBatchCandidate[]; totalScore: number; totalMolds: number } | null {
  const [minM, maxM] = moldRange;

  // 验证每个 SKU 在该厂都有 >=1 模上限
  for (const s of skus) {
    if (getFactoryCap(s.rule, factory) < 1) return null;
  }

  // Case A: 组内码数超过 maxM（如 14 码并组单模装不下）→ 按需求分片为多组，每组 4~maxM 码
  if (skus.length > maxM) {
    const ordered = [...skus].sort((a, b) => {
      const dDiff = (demandMap.get(b.sku) ?? 0) - (demandMap.get(a.sku) ?? 0);
      if (Math.abs(dDiff) > 1e-6) return dDiff;
      return a.sizeNum - b.sizeNum || a.sku.localeCompare(b.sku);
    });
    const chunkCount = Math.ceil(ordered.length / maxM);
    const chunks: InternalSkuState[][] = [];
    let offset = 0;
    const baseSize = Math.floor(ordered.length / chunkCount);
    let extra = ordered.length % chunkCount;
    for (let i = 0; i < chunkCount; i += 1) {
      const len = baseSize + (extra > 0 ? 1 : 0);
      if (extra > 0) extra -= 1;
      chunks.push(ordered.slice(offset, offset + len));
      offset += len;
    }

    const batches: SolvedBatchCandidate[] = [];
    let totalScore = 0;
    let totalMolds = 0;
    for (const chunk of chunks) {
      if (chunk.length < MIN_GROUP_SIZE_COUNT) return null;
      const b = solveBestSingleBatch(chunk, demandMap, factory, moldRange, isMaleShoe);
      if (!b) return null;
      batches.push(b);
      totalScore += b.score;
      totalMolds += b.moldTarget;
    }
    return { batches, totalScore, totalMolds };
  }

  if (skus.length < MIN_GROUP_SIZE_COUNT) return null;

  // Case B: 单组方案
  const bestSingle = solveBestSingleBatch(skus, demandMap, factory, moldRange, isMaleShoe);
  if (!bestSingle) return null;

  let bestSolution: {
    batches: SolvedBatchCandidate[];
    totalScore: number;
    totalMolds: number;
  } = {
    batches: [bestSingle],
    totalScore: bestSingle.score,
    totalMolds: bestSingle.moldTarget,
  };

  // Case C: 高需求或高低悬殊时自动试拆 2 组方案（例如 米灰/藏青 14轮+4轮，灰蓝 3轮+2轮）
  const totalDemand = skus.reduce(
    (sum, s) => sum + (demandMap.get(s.sku) ?? 0),
    0,
  );
  if (
    bestSingle.score > 180 &&
    (totalDemand >= 2200 || bestSingle.rounds >= 2)
  ) {
    const baseIdealR = Math.max(
      2,
      Math.round(totalDemand / (maxM * PAIRS_PER_MOLD_ROUND)),
    );
    const r1Candidates = new Set<number>();
    for (
      let r = Math.max(1, bestSingle.rounds - 3);
      r <= Math.min(24, Math.max(bestSingle.rounds, baseIdealR));
      r += 1
    ) {
      r1Candidates.add(r);
    }
    // 也纳入 1~floor(bestSingle.rounds*0.8) 代表性主力轮次
    if (bestSingle.rounds >= 4) {
      r1Candidates.add(Math.max(1, Math.floor(bestSingle.rounds * 0.7)));
      r1Candidates.add(Math.max(1, Math.floor(bestSingle.rounds * 0.6)));
    }

    for (let m1 = maxM; m1 >= minM; m1 -= 1) {
      for (const r1 of r1Candidates) {
        const b1 = solveSingleGroupFixedMolds(
          skus,
          demandMap,
          factory,
          m1,
          r1,
          isMaleShoe,
        );
        if (!b1) continue;

        // 计算残余需求
        const remMap = new Map<string, number>();
        for (const s of skus) {
          const orig = demandMap.get(s.sku) ?? 0;
          const out1 = b1.outputBySku.get(s.sku) ?? 0;
          remMap.set(s.sku, Math.max(0, orig - out1));
        }

        const positiveRemCount = skus.filter(
          (s) => (remMap.get(s.sku) ?? 0) > 0,
        ).length;
        if (positiveRemCount === 0) continue;

        const byRemDesc = [...skus].sort((a, b) => {
          const rDiff = (remMap.get(b.sku) ?? 0) - (remMap.get(a.sku) ?? 0);
          if (Math.abs(rDiff) > 1e-6) return rDiff;
          return (
            (demandMap.get(b.sku) ?? 0) - (demandMap.get(a.sku) ?? 0) ||
            a.sizeNum - b.sizeNum
          );
        });

        // 第 2 组允许全部 SKU 或残余最急的前 k 个 SKU（最少 4 个）
        const kOptions = Array.from(
          new Set([
            skus.length,
            Math.max(MIN_GROUP_SIZE_COUNT, positiveRemCount),
            Math.max(MIN_GROUP_SIZE_COUNT, skus.length - 1),
          ]),
        ).filter((k) => k >= MIN_GROUP_SIZE_COUNT && k <= skus.length);

        for (const k of kOptions) {
          const sub2 = byRemDesc.slice(0, k);
          const b2 = solveBestSingleBatch(sub2, remMap, factory, moldRange, isMaleShoe);
          if (!b2) continue;

          const combinedOut = new Map<string, number>();
          for (const s of skus) {
            combinedOut.set(
              s.sku,
              (b1.outputBySku.get(s.sku) ?? 0) +
                (b2.outputBySku.get(s.sku) ?? 0),
            );
          }
          const combinedScore = totalDeviation(skus, demandMap, combinedOut);
          const combinedMolds = b1.moldTarget + b2.moldTarget;

          // 仅当 2 组显著优于 1 组（偏差严格减少 > 50 双加权值）时才拆 2 组
          if (combinedScore < bestSolution.totalScore - 50) {
            bestSolution = {
              batches: [b1, b2],
              totalScore: combinedScore,
              totalMolds: combinedMolds,
            };
          }
        }
      }
    }
  }

  return bestSolution;
}

/** 从规则集中抽取所有出现过的工厂名称，保持三家示例工厂优先顺序。 */
function collectCandidateFactories(
  skus: readonly InternalSkuState[],
  preferredFactories?: readonly string[],
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const push = (f: string) => {
    const trimmed = f.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    ordered.push(trimmed);
  };

  if (preferredFactories) {
    for (const f of preferredFactories) push(f);
  }
  for (const f of DEFAULT_MOLDING_FACTORIES) push(f);
  for (const s of skus) {
    for (const [f, cap] of Object.entries(s.rule.factoryCaps)) {
      if ((cap ?? 0) > 0) push(f);
    }
  }
  return ordered;
}

/** 求解整组（支持 auto_single / split_two / multi_by_size）。 */
function solveGroupWithStrategy(
  skus: readonly InternalSkuState[],
  demandMap: ReadonlyMap<string, number>,
  moldRange: readonly [number, number],
  override?: MoldingGroupStrategyOverride,
  isMaleShoe = false,
): { batches: SolvedBatchCandidate[]; totalScore: number } | null {
  const factories = collectCandidateFactories(skus, override?.factories);
  const strategy: MoldingFactoryStrategy = override?.strategy ?? 'auto_single';

  const solveAutoSingle = () => {
    let bestSol: {
      batches: SolvedBatchCandidate[];
      totalScore: number;
      totalMolds: number;
      factoryIdx: number;
    } | null = null;

    factories.forEach((fac, idx) => {
      const sol = solveGroupForFactory(skus, demandMap, fac, moldRange, isMaleShoe);
      if (!sol) return;
      if (
        bestSol === null ||
        sol.totalScore < bestSol.totalScore - 1e-6 ||
        (Math.abs(sol.totalScore - bestSol.totalScore) <= 1e-6 &&
          (sol.totalMolds > bestSol.totalMolds ||
            (sol.totalMolds === bestSol.totalMolds && idx < bestSol.factoryIdx)))
      ) {
        bestSol = { ...sol, factoryIdx: idx };
      }
    });

    return bestSol
      ? { batches: bestSol.batches, totalScore: bestSol.totalScore }
      : null;
  };

  if (strategy === 'split_two') {
    const feasibleFactories = factories.filter((f) => {
      const capSum = skus.reduce(
        (sum, s) => sum + getFactoryCap(s.rule, f),
        0,
      );
      return (
        skus.every((s) => getFactoryCap(s.rule, f) >= 1) &&
        capSum >= moldRange[0]
      );
    });
    if (feasibleFactories.length >= 2) {
      const [f1, f2] = feasibleFactories;
      const d1 = new Map<string, number>();
      const d2 = new Map<string, number>();
      for (const s of skus) {
        const d = demandMap.get(s.sku) ?? 0;
        const half1 = Math.ceil(d / 2);
        d1.set(s.sku, half1);
        d2.set(s.sku, d - half1);
      }
      const sol1 = solveGroupForFactory(skus, d1, f1, moldRange, isMaleShoe);
      const sol2 = solveGroupForFactory(skus, d2, f2, moldRange, isMaleShoe);
      if (sol1 && sol2) {
        const totalOut = new Map<string, number>();
        for (const s of skus) {
          let sum = 0;
          for (const b of [...sol1.batches, ...sol2.batches]) {
            sum += b.outputBySku.get(s.sku) ?? 0;
          }
          totalOut.set(s.sku, sum);
        }
        return {
          batches: [...sol1.batches, ...sol2.batches],
          totalScore: totalDeviation(skus, demandMap, totalOut),
        };
      }
    }
    return solveAutoSingle();
  }

  if (strategy === 'multi_by_size' && skus.length >= MIN_GROUP_SIZE_COUNT * 2) {
    const candidatePairs: Array<[string, string]> = [];
    for (let i = 0; i < factories.length; i += 1) {
      for (let j = i + 1; j < factories.length; j += 1) {
        candidatePairs.push([factories[i], factories[j]]);
      }
    }

    let bestMulti: {
      batches: SolvedBatchCandidate[];
      totalScore: number;
    } | null = null;

    // 尝试两种有序排列切分：按需求升序 & 按尺码升序
    const orderings: InternalSkuState[][] = [
      [...skus].sort((a, b) => {
        const dDiff = (demandMap.get(a.sku) ?? 0) - (demandMap.get(b.sku) ?? 0);
        return dDiff !== 0 ? dDiff : a.sizeNum - b.sizeNum;
      }),
      [...skus].sort((a, b) => {
        return a.sizeNum !== b.sizeNum
          ? a.sizeNum - b.sizeNum
          : a.sku.localeCompare(b.sku);
      }),
    ];

    for (const ordered of orderings) {
      for (
        let split = MIN_GROUP_SIZE_COUNT;
        split <= ordered.length - MIN_GROUP_SIZE_COUNT;
        split += 1
      ) {
        const left = ordered.slice(0, split);
        const right = ordered.slice(split);

        for (const [fa, fb] of candidatePairs) {
          for (const [fLeft, fRight] of [
            [fa, fb],
            [fb, fa],
          ] as const) {
            const solLeft = solveGroupForFactory(
              left,
              demandMap,
              fLeft,
              moldRange,
              isMaleShoe,
            );
            const solRight = solveGroupForFactory(
              right,
              demandMap,
              fRight,
              moldRange,
              isMaleShoe,
            );
            if (!solLeft || !solRight) continue;
            const score = solLeft.totalScore + solRight.totalScore;
            if (bestMulti === null || score < bestMulti.totalScore - 1e-6) {
              bestMulti = {
                batches: [...solLeft.batches, ...solRight.batches],
                totalScore: score,
              };
            }
          }
        }
      }
    }

    if (bestMulti) return bestMulti;
    return solveAutoSingle();
  }

  return solveAutoSingle();
}

// ---------------------------------------------------------------------------
// 6. 模位组合展示格式化 & 合并辅助
// ---------------------------------------------------------------------------

function formatMoldCombo(
  skus: InternalGroupAllocationRow['skus'],
  isMultiColorGroup: boolean,
): string {
  const sorted = [...skus].sort(
    (a, b) =>
      a.sizeNum - b.sizeNum ||
      a.color.localeCompare(b.color) ||
      a.sku.localeCompare(b.sku),
  );
  // 检测组内是否存在同一尺码属于多个颜色（并组多色需加色前缀区别）
  const sizeCounts = new Map<string, number>();
  for (const s of sorted) {
    sizeCounts.set(s.size, (sizeCounts.get(s.size) ?? 0) + 1);
  }
  const needColorPrefix =
    isMultiColorGroup && [...sizeCounts.values()].some((c) => c > 1);

  return sorted
    .map((s) => {
      const sizeLabel = s.size || String(s.sizeNum);
      if (needColorPrefix) {
        const shortColor = normalizeColorKey(s.color).slice(0, 2);
        return `${shortColor}${sizeLabel}×${s.molds}`;
      }
      return `${sizeLabel}×${s.molds}`;
    })
    .join(' + ');
}

function formatCountries(countries: readonly WorkflowCountryCode[]): {
  codes: WorkflowCountryCode[];
  names: string;
} {
  const orderMap = new Map(WORKFLOW_COUNTRY_ORDER.map((c, idx) => [c, idx]));
  const unique = Array.from(new Set(countries)).sort(
    (a, b) => (orderMap.get(a) ?? 99) - (orderMap.get(b) ?? 99),
  );
  return {
    codes: unique,
    names: unique.map((c) => COUNTRY_DISPLAY_NAME[c] ?? c).join('/'),
  };
}

// ---------------------------------------------------------------------------
// 7. 主入口：runInjectionMolding
// ---------------------------------------------------------------------------

/**
 * 执行确定性注塑配码引擎全流程，输出完整 7 页签数据与 SKU 级 `orderQty20` 映射。
 */
export function runInjectionMolding(input: MoldingRunInput): MoldingRunOutput {
  const topupMinGap = input.topupMinGap ?? DEFAULT_TOPUP_MIN_GAP;

  // 合并工艺覆写与固定模位范围覆写
  const mergedCraftOverrides: Record<string, WorkflowCraftType> = {
    ...DEFAULT_MOLDING_CRAFT_OVERRIDES,
  };
  if (input.craftOverrides) {
    for (const [k, v] of Object.entries(input.craftOverrides)) {
      const up = normalizeStyleLookupKey(k);
      if (up) mergedCraftOverrides[up] = v;
    }
  }

  const fixedMoldRanges = new Map<string, readonly [number, number]>();
  const registerRange = (key: string, range: readonly [number, number]) => {
    const [spuPart, colorPart] = key.split('|');
    const spuUpper = normalizeStyleLookupKey(spuPart);
    const colorRaw = String(colorPart ?? '').trim();
    const colorNorm = normalizeColorKey(colorRaw);
    if (spuUpper && colorRaw) {
      fixedMoldRanges.set(`${spuUpper}|${colorRaw}`, range);
    }
    if (spuUpper && colorNorm) {
      fixedMoldRanges.set(`${spuUpper}|${colorNorm}`, range);
    }
  };
  for (const [k, v] of Object.entries(DEFAULT_FIXED_MOLD_RANGE_OVERRIDES)) {
    registerRange(k, v);
  }
  if (input.fixedMoldRangeOverrides) {
    for (const [k, v] of Object.entries(input.fixedMoldRangeOverrides)) {
      registerRange(k, v);
    }
  }

  // 合并模位补登
  const mergedCapOverrides = new Map<
    string,
    Partial<Record<MoldingFactoryName, number>>
  >();
  for (const [sku, caps] of Object.entries(DEFAULT_MOLD_CAP_OVERRIDES)) {
    mergedCapOverrides.set(normalizeStyleLookupKey(sku), { ...caps });
  }
  if (input.moldCapOverrides) {
    for (const [sku, caps] of Object.entries(input.moldCapOverrides)) {
      const up = normalizeStyleLookupKey(sku);
      mergedCapOverrides.set(up, {
        ...(mergedCapOverrides.get(up) ?? {}),
        ...caps,
      });
    }
  }

  // Step 1: 标准化规则表并应用模位补登
  const ruleBySku = new Map<string, MoldingRuleItem>();
  for (const rawRule of input.rules) {
    const skuUpper = normalizeStyleLookupKey(rawRule.sku);
    if (!skuUpper) continue;
    const spuUpper =
      normalizeStyleLookupKey(rawRule.spu) ||
      (skuUpper.includes('-') ? skuUpper.split('-')[0] : '');
    const color = String(rawRule.color ?? '').trim();
    const size = cleanMoldingSizeLabel(rawRule.size) || String(rawRule.size ?? '').trim();
    const caps: Partial<Record<MoldingFactoryName, number>> = {
      ...rawRule.factoryCaps,
    };

    const capOverride = mergedCapOverrides.get(skuUpper);
    if (capOverride) {
      for (const [fac, val] of Object.entries(capOverride)) {
        if ((val ?? 0) > 0 && (caps[fac] ?? 0) <= 0) {
          caps[fac] = val;
        }
      }
    }

    ruleBySku.set(skuUpper, {
      ...rawRule,
      sku: skuUpper,
      spu: spuUpper,
      color,
      size,
      factoryCaps: caps,
    });
  }

  // 针对规则表完全漏登的 SKU（如 AST-117-06）按同款参考注入补充规则
  const demandedSkuSet = new Set(
    input.demands
      .filter((d) => d.qty > 0)
      .map((d) => normalizeStyleLookupKey(d.sku)),
  );
  for (const [skuUpper, capOverride] of mergedCapOverrides.entries()) {
    if (ruleBySku.has(skuUpper)) continue;
    const spuUpper = skuUpper.includes('-') ? skuUpper.split('-')[0] : '';
    const refDemand = input.demands.find(
      (d) => normalizeStyleLookupKey(d.sku) === skuUpper,
    );
    const sameSpuRules = Array.from(ruleBySku.values()).filter(
      (r) => r.spu === spuUpper,
    );
    if (!demandedSkuSet.has(skuUpper) && sameSpuRules.length === 0) continue;

    // 优先匹配同款同色参考规则
    const targetColor =
      String(refDemand?.color ?? '').trim() ||
      (skuUpper === 'AST-117-06' ? '米白' : '');
    const sameColorRules = sameSpuRules.filter(
      (r) =>
        normalizeColorKey(r.color) === normalizeColorKey(targetColor) ||
        !targetColor,
    );
    const refPool = sameColorRules.length > 0 ? sameColorRules : sameSpuRules;
    const sampleRule = refPool[0];

    // 仅在参考色本已有模具记录的工厂上注入补登模位，防止多出幽灵工厂
    const activeFactories = new Set<string>();
    for (const r of refPool) {
      for (const [fac, val] of Object.entries(r.factoryCaps)) {
        if ((val ?? 0) > 0) activeFactories.add(fac);
      }
    }
    const filteredCaps: Partial<Record<MoldingFactoryName, number>> = {};
    for (const [fac, val] of Object.entries(capOverride)) {
      if (
        (val ?? 0) > 0 &&
        (activeFactories.size === 0 || activeFactories.has(fac))
      ) {
        filteredCaps[fac] = val;
      }
    }

    ruleBySku.set(skuUpper, {
      sku: skuUpper,
      spu: spuUpper,
      color: targetColor || sampleRule?.color || '',
      size:
        cleanMoldingSizeLabel(refDemand?.size) ||
        (skuUpper === 'AST-117-06' ? '41' : ''),
      factoryCaps: filteredCaps,
      ruleText: sampleRule?.ruleText ?? '',
      mergeGroupKey: sampleRule?.mergeGroupKey,
    });
  }

  // 解析每条规则的 mergeGroupKey 并按组索引
  const parsedRuleBySku = new Map<string, ParsedMoldingRule>();
  const ruleGroupKeyBySku = new Map<string, string>();
  const allRulesByGroupKey = new Map<string, MoldingRuleItem[]>();

  for (const rule of ruleBySku.values()) {
    const parsed = parseMoldingRuleText(rule.spu, rule.color, rule.ruleText);
    const groupKey =
      rule.mergeGroupKey && rule.mergeGroupKey.trim()
        ? rule.mergeGroupKey.trim()
        : parsed.mergeGroupKey;
    parsedRuleBySku.set(rule.sku, parsed);
    ruleGroupKeyBySku.set(rule.sku, groupKey);

    if (!rule.forceColdCement && mergedCraftOverrides[rule.spu] !== '冷粘') {
      const list = allRulesByGroupKey.get(groupKey) ?? [];
      list.push(rule);
      allRulesByGroupKey.set(groupKey, list);
    }
  }

  // Step 2: 汇总并过滤注塑需求（按 SKU.upper() 关联），同时记录冷粘需求以支持可选同色 >=4 码补齐
  const demandBySku = new Map<
    string,
    {
      sku: string;
      spuUpper: string;
      color: string;
      size: string;
      category?: string;
      qty: number;
      countries: WorkflowCountryCode[];
    }
  >();
  const coldCementDemands: ColdCementSkuInput[] = [];

  for (const item of input.demands) {
    if (!Number.isFinite(item.qty) || item.qty <= 0) continue;
    const skuUpper = normalizeStyleLookupKey(item.sku);
    if (!skuUpper) continue;

    const rule = ruleBySku.get(skuUpper);
    const spuUpper =
      normalizeStyleLookupKey(item.spu) ||
      rule?.spu ||
      (skuUpper.includes('-') ? skuUpper.split('-')[0] : '');

    // 工艺判定：先查覆写表；显式传 craftType 按关键词归一；未传时依规则工艺（含三厂配比>0推断注塑）
    const hasExplicitCraft =
      item.craftType !== undefined && String(item.craftType).trim() !== '';
    const craft = hasExplicitCraft
      ? normalizeMoldingCraftLabel(item.craftType, spuUpper, mergedCraftOverrides)
      : mergedCraftOverrides[spuUpper] ??
        rule?.craftType ??
        (rule?.forceColdCement ? '冷粘' : '注塑');
    if (craft !== '注塑') {
      if (craft === '冷粘') {
        coldCementDemands.push({
          sku: skuUpper,
          spu: spuUpper,
          color: String(item.color ?? '').trim() || rule?.color || '',
          size: cleanMoldingSizeLabel(item.size) || rule?.size || '',
          qty: item.qty,
          craftType: craft,
          category: item.category || rule?.category,
        });
      }
      continue;
    }

    const countries: WorkflowCountryCode[] = [];
    if (item.countries) {
      for (const c of item.countries) {
        const cc = parseWorkflowCountryCode(c);
        if (cc && !countries.includes(cc)) countries.push(cc);
      }
    }
    if (item.qtyByCountry) {
      for (const [k, v] of Object.entries(item.qtyByCountry)) {
        const cc = parseWorkflowCountryCode(k);
        if (cc && (v ?? 0) > 0 && !countries.includes(cc)) countries.push(cc);
      }
    }

    const existing = demandBySku.get(skuUpper);
    if (existing) {
      existing.qty += item.qty;
      if (item.category && !existing.category) existing.category = item.category;
      for (const cc of countries) {
        if (!existing.countries.includes(cc)) existing.countries.push(cc);
      }
    } else {
      demandBySku.set(skuUpper, {
        sku: skuUpper,
        spuUpper,
        color:
          String(item.color ?? '').trim() ||
          rule?.color ||
          '',
        size:
          cleanMoldingSizeLabel(item.size) ||
          rule?.size ||
          '',
        category: item.category || rule?.category,
        qty: item.qty,
        countries,
      });
    }
  }

  const totalDemandBeforePull = Array.from(demandBySku.values()).reduce(
    (sum, d) => sum + d.qty,
    0,
  );
  const demandedSkuCount = demandBySku.size;

  // 分离「无配码记录 / 模位全 0」与「可参与并组配码」的 SKU
  const unmatchedRows: MoldingUnmatchedRow[] = [];
  const groupedDemands = new Map<string, InternalSkuState[]>();
  const workingDemandQty = new Map<string, number>();

  for (const d of demandBySku.values()) {
    const rule = ruleBySku.get(d.sku);
    if (!rule) {
      unmatchedRows.push({
        sku: d.sku,
        spu: formatDisplayStyleCode(d.spuUpper),
        rawSpu: d.spuUpper,
        color: d.color,
        size: d.size,
        demand: Math.round(d.qty),
        reason: '配码表无该 SKU 的模具记录',
      });
      continue;
    }

    const maxCap = Math.max(
      0,
      ...Object.keys(rule.factoryCaps).map((f) => getFactoryCap(rule, f)),
    );
    if (maxCap <= 0) {
      unmatchedRows.push({
        sku: d.sku,
        spu: formatDisplayStyleCode(d.spuUpper),
        rawSpu: d.spuUpper,
        color: d.color || rule.color,
        size: d.size || rule.size,
        demand: Math.round(d.qty),
        reason: '配码表中该 SKU 在各工厂可用模位上限均为 0，无法排产',
      });
      continue;
    }

    const groupKey = ruleGroupKeyBySku.get(d.sku)!;
    const parsedRule = parsedRuleBySku.get(d.sku)!;
    const colorDisplay = rule.color || d.color;
    const sizeDisplay = rule.size || d.size;

    workingDemandQty.set(d.sku, d.qty);

    const list = groupedDemands.get(groupKey) ?? [];
    list.push({
      sku: d.sku,
      spuUpper: rule.spu,
      color: colorDisplay,
      size: sizeDisplay,
      sizeNum: parseSizeNumber(sizeDisplay),
      category: d.category || rule.category,
      demand: d.qty,
      isOriginalDemand: true,
      countries: d.countries,
      rule,
      parsedRule,
      groupKey,
    });
    groupedDemands.set(groupKey, list);
  }

  // Step 3: 先并组 → 再拉码 → 确定性求解各组
  const pullLogs: MoldingPullLogRow[] = [];
  const rebalanceLogs: MoldingRebalanceLogRow[] = [];
  const allocationGroups: InternalGroupAllocationRow[] = [];

  let nextGroupNo = 1;

  for (const groupKey of Array.from(groupedDemands.keys()).sort()) {
    const activeSkus = groupedDemands.get(groupKey)!;
    const allGroupRules = allRulesByGroupKey.get(groupKey) ?? activeSkus.map((s) => s.rule);

    // 决定组内主款号与全写颜色标签（并组写入所有颜色，绝不截断）
    const colorList: string[] = [];
    const seenColorNorm = new Set<string>();
    const spuDemandSums = new Map<string, number>();
    for (const s of activeSkus) {
      const c = s.color || s.rule.color;
      const cn = normalizeColorKey(c);
      if (c && !seenColorNorm.has(cn)) {
        seenColorNorm.add(cn);
        colorList.push(c);
      }
      spuDemandSums.set(
        s.spuUpper,
        (spuDemandSums.get(s.spuUpper) ?? 0) + s.demand,
      );
    }
    const primarySpuUpper = [...spuDemandSums.entries()].sort(
      (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
    )[0][0];

    const strategyOverride =
      input.groupStrategies?.[groupKey] ??
      input.groupStrategies?.[`${primarySpuUpper}|${colorList[0] ?? ''}`];

    // 检查固定模位范围覆写
    let moldRange: readonly [number, number] =
      strategyOverride?.fixedMoldRange ?? [DEFAULT_MOLD_MIN, DEFAULT_MOLD_MAX];
    if (!strategyOverride?.fixedMoldRange) {
      for (const c of colorList) {
        const hit =
          fixedMoldRanges.get(`${primarySpuUpper}|${c}`) ??
          fixedMoldRanges.get(`${primarySpuUpper}|${normalizeColorKey(c)}`);
        if (hit) {
          moldRange = hit;
          break;
        }
      }
    }
    const minMoldThreshold = moldRange[0];

    // 选出拉码参考厂并判断是否需要拉码
    const candFactories = collectCandidateFactories(
      activeSkus,
      strategyOverride?.factories,
    );

    const factoryStats = candFactories.map((fac) => {
      const totalCap = allGroupRules.reduce(
        (sum, r) => sum + getFactoryCap(r, fac),
        0,
      );
      const totalCount = allGroupRules.filter(
        (r) => getFactoryCap(r, fac) > 0,
      ).length;
      const curCap = activeSkus.reduce(
        (sum, s) => sum + getFactoryCap(s.rule, fac),
        0,
      );
      const curCount = activeSkus.filter(
        (s) => getFactoryCap(s.rule, fac) > 0,
      ).length;
      return {
        fac,
        totalCap,
        totalCount,
        curCap,
        curCount,
        feasible: totalCap >= minMoldThreshold && totalCount >= MIN_GROUP_SIZE_COUNT && curCount > 0,
        alreadyReady: curCap >= minMoldThreshold && curCount >= MIN_GROUP_SIZE_COUNT,
      };
    });

    const feasibleStats = factoryStats.filter((st) => st.feasible);
    if (feasibleStats.length === 0) {
      const totalDem = Math.round(
        activeSkus.reduce((sum, s) => sum + s.demand, 0),
      );
      const bestAttempt = [...factoryStats].sort(
        (a, b) => b.totalCap - a.totalCap || b.totalCount - a.totalCount,
      )[0];
      const maxCap = bestAttempt?.totalCap ?? 0;
      const maxCnt = bestAttempt?.totalCount ?? 0;
      const reason =
        totalDem < minMoldThreshold * PAIRS_PER_MOLD_ROUND
          ? `该组四国合计 ${totalDem} 双（${(totalDem / PAIRS_PER_MOLD_ROUND).toFixed(1)} 模）且全组最大可用仅 ${maxCap} 模 / ${maxCnt} 码 < 起订 ${minMoldThreshold} 模（${minMoldThreshold * PAIRS_PER_MOLD_ROUND} 双）且 ≥4 码，无法成组`
          : `该组四国合计 ${totalDem} 双，但各工厂全组最大可用仅 ${maxCap} 模 / ${maxCnt} 码，不足起订门槛（≥${minMoldThreshold} 模 且 ≥4 码）`;

      for (const s of activeSkus) {
        unmatchedRows.push({
          sku: s.sku,
          spu: formatDisplayStyleCode(s.spuUpper),
          rawSpu: s.spuUpper,
          color: s.color,
          size: s.size,
          demand: Math.round(s.demand),
          reason,
        });
      }
      continue;
    }

    const groupCategory =
      activeSkus.find((s) => s.category)?.category ??
      allGroupRules.find((r) => r.category)?.category;
    const isMaleShoe = isMaleShoeGroup(groupCategory, [
      ...activeSkus.map((s) => s.sizeNum),
      ...allGroupRules.map((r) => parseSizeNumber(r.size)),
    ]);

    // 仅当不存在任何已就绪的工厂（所有可行厂均需补码/补模位）时执行拉码
    // 或如果组在最优厂（multi_by_size/auto_single）未满足 4码且 >=10模，拉码直到满足 >=4码 && >=10模立即停止
    const anyReady = feasibleStats.some((st) => st.alreadyReady);
    if (!anyReady) {
      const pullRef = [...feasibleStats].sort(
        (a, b) =>
          b.curCap - a.curCap ||
          b.curCount - a.curCount ||
          b.totalCap - a.totalCap,
      )[0];
      const pullFac = pullRef.fac;
      let curCap = pullRef.curCap;
      let curCount = pullRef.curCount;
      const beforeCap = curCap;
      const beforeCount = curCount;

      const activeSet = new Set(activeSkus.map((s) => s.sku));
      const demandedSizes = activeSkus.map((s) => s.sizeNum);
      const minDistanceToDemanded = (sizeNum: number) =>
        Math.min(...demandedSizes.map((dSize) => Math.abs(sizeNum - dSize)));

      const pullCandidates = allGroupRules
        .filter((r) => !activeSet.has(r.sku) && getFactoryCap(r, pullFac) > 0)
        .map((r) => {
          const sNum = parseSizeNumber(r.size);
          return {
            rule: r,
            sizeNum: sNum,
            dist: minDistanceToDemanded(sNum),
            isMiddle: isMaleShoe && isMaleMiddleSize(sNum),
            cap: getFactoryCap(r, pullFac),
          };
        })
        .sort(
          (a, b) =>
            a.dist - b.dist ||
            Number(b.isMiddle) - Number(a.isMiddle) ||
            b.cap - a.cap ||
            a.sizeNum - b.sizeNum ||
            a.rule.sku.localeCompare(b.rule.sku),
        );

      for (const cand of pullCandidates) {
        if (curCount >= MIN_GROUP_SIZE_COUNT && curCap >= minMoldThreshold) {
          break;
        }
        const r = cand.rule;
        const c = r.color;
        const cn = normalizeColorKey(c);
        if (c && !seenColorNorm.has(cn)) {
          seenColorNorm.add(cn);
          colorList.push(c);
        }

        const pulledState: InternalSkuState = {
          sku: r.sku,
          spuUpper: r.spu,
          color: c,
          size: r.size,
          sizeNum: cand.sizeNum,
          category: r.category || groupCategory,
          demand: PAIRS_PER_MOLD_ROUND,
          isOriginalDemand: false,
          countries: [],
          rule: r,
          parsedRule: parsedRuleBySku.get(r.sku)!,
          groupKey,
        };
        activeSkus.push(pulledState);
        activeSet.add(r.sku);
        workingDemandQty.set(r.sku, PAIRS_PER_MOLD_ROUND);

        curCap += cand.cap;
        curCount += 1;

        pullLogs.push({
          spu: formatDisplayStyleCode(r.spu),
          rawSpu: r.spu,
          color: colorList.length > 1 ? `可通用并组(${colorList.join('+')})` : c,
          sku: r.sku,
          size: r.size,
          qty: PAIRS_PER_MOLD_ROUND,
          factory: pullFac,
          reason: `原组仅 ${beforeCount} 码 / ${beforeCap} 模位（${pullFac}厂需 ≥${MIN_GROUP_SIZE_COUNT} 码且 ≥${minMoldThreshold} 模），拉起邻近码（${pullFac}厂配比 ${cand.cap}）→ 现 ${curCount} 码 / ${curCap} 模`,
        });
      }
    }

    const groupColorLabel =
      colorList.length > 1
        ? `可通用并组(${colorList.join('+')})`
        : colorList[0] ?? '';

    const solved = solveGroupWithStrategy(
      activeSkus,
      workingDemandQty,
      moldRange,
      strategyOverride,
      isMaleShoe,
    );

    if (!solved || solved.batches.length === 0) {
      for (const s of activeSkus) {
        if (!s.isOriginalDemand) continue;
        unmatchedRows.push({
          sku: s.sku,
          spu: formatDisplayStyleCode(s.spuUpper),
          rawSpu: s.spuUpper,
          color: s.color,
          size: s.size,
          demand: Math.round(s.demand),
          reason: `该组当前有需求 ${activeSkus.length} 码，经拉码与多厂求解仍无法满足 ≥${MIN_GROUP_SIZE_COUNT} 码且 ${moldRange[0]}~${moldRange[1]} 模整组约束`,
        });
      }
      continue;
    }

    const stateBySku = new Map(activeSkus.map((s) => [s.sku, s]));
    for (const batch of solved.batches) {
      const gNo = nextGroupNo;
      nextGroupNo += 1;
      const skuEntries: InternalGroupAllocationRow['skus'] = [];
      for (const [sku, mCount] of batch.allocations.entries()) {
        if (mCount <= 0) continue;
        const st = stateBySku.get(sku)!;
        skuEntries.push({
          sku,
          spuUpper: st.spuUpper,
          color: st.color,
          size: st.size,
          sizeNum: st.sizeNum,
          molds: mCount,
          rounds: batch.rounds,
          qty: mCount * PAIRS_PER_MOLD_ROUND * batch.rounds,
          demand: workingDemandQty.get(sku) ?? 0,
          countries: st.countries,
        });
      }

      allocationGroups.push({
        groupKey,
        groupNo: gNo,
        spuUpper: primarySpuUpper,
        groupColorLabel,
        factory: batch.factory,
        rounds: batch.rounds,
        isTopup: false,
        isMaleShoe,
        skus: skuEntries,
      });
    }
  }

  // 计算跨组当前总产量辅助函数
  const getSkuTotalOutput = (sku: string): number => {
    let sum = 0;
    for (const grp of allocationGroups) {
      for (const entry of grp.skus) {
        if (entry.sku === sku) sum += entry.qty;
      }
    }
    return sum;
  };

  // Step 4: 超产 > 200 双组合调剂（仅同组内，按 ① 未下单相邻码 → ② 同组已有且受后 ≤200 减偏差 → ③ 组总模 >10 减模位）
  for (const grp of allocationGroups) {
    if (grp.isTopup) continue;
    const allGroupRules = allRulesByGroupKey.get(grp.groupKey) ?? [];
    const unitTransfer = PAIRS_PER_MOLD_ROUND * grp.rounds;
    const blockedSourceSkus = new Set<string>();

    let guard = 0;
    const isMaleGroup = Boolean(grp.isMaleShoe);
    while (guard < 60) {
      guard += 1;
      const overCandidates = grp.skus
        .filter((entry) => entry.molds > 1 && !blockedSourceSkus.has(entry.sku))
        .map((entry) => ({
          entry,
          isMiddle: isMaleGroup && isMaleMiddleSize(entry.sizeNum),
          over: getSkuTotalOutput(entry.sku) - (workingDemandQty.get(entry.sku) ?? 0),
        }))
        .filter((c) => c.over > OVERPRODUCTION_REBALANCE_THRESHOLD)
        .sort(
          (a, b) =>
            Number(a.isMiddle) - Number(b.isMiddle) ||
            b.over - a.over ||
            a.entry.sku.localeCompare(b.entry.sku),
        );

      if (overCandidates.length === 0) break;

      const src = overCandidates[0].entry;
      const srcDemand = workingDemandQty.get(src.sku) ?? 0;
      const srcTotalOut = getSkuTotalOutput(src.sku);
      const srcOldDev = deviationCost(srcDemand, srcTotalOut);
      const srcNewDev = deviationCost(srcDemand, srcTotalOut - unitTransfer);
      const srcIsProtectedMiddle =
        isMaleGroup &&
        isMaleMiddleSize(src.sizeNum) &&
        srcTotalOut - unitTransfer < srcDemand - 1e-6;

      const inGroupSet = new Set(grp.skus.map((s) => s.sku));

      // ① 先转 1 模给同组原未下单（既不在组内也未在需求里）的相邻码（保组产量；男鞋 40-43 中间段不因喂 0 需求边缘码而陷入欠产）
      const unallocatedNeighborCands = srcIsProtectedMiddle
        ? []
        : allGroupRules
            .filter(
              (r) =>
                !inGroupSet.has(r.sku) &&
                !workingDemandQty.has(r.sku) &&
                getFactoryCap(r, grp.factory) >= 1,
            )
            .map((r) => {
              const sNum = parseSizeNumber(r.size);
              return {
                rule: r,
                sizeNum: sNum,
                isMiddle: isMaleGroup && isMaleMiddleSize(sNum),
                dist: Math.abs(sNum - src.sizeNum),
                sameColor: normalizeColorKey(r.color) === normalizeColorKey(src.color),
              };
            })
            .sort(
              (a, b) =>
                a.dist - b.dist ||
                Number(b.isMiddle) - Number(a.isMiddle) ||
                Number(b.sameColor) - Number(a.sameColor) ||
                a.sizeNum - b.sizeNum ||
                a.rule.sku.localeCompare(b.rule.sku),
            );

      if (unallocatedNeighborCands.length > 0) {
        const targetRule = unallocatedNeighborCands[0].rule;
        src.molds -= 1;
        src.qty = src.molds * unitTransfer;

        grp.skus.push({
          sku: targetRule.sku,
          spuUpper: targetRule.spu,
          color: targetRule.color,
          size: targetRule.size,
          sizeNum: parseSizeNumber(targetRule.size),
          molds: 1,
          rounds: grp.rounds,
          qty: unitTransfer,
          demand: 0,
          countries: [],
        });
        workingDemandQty.set(targetRule.sku, 0);

        rebalanceLogs.push({
          spu: formatDisplayStyleCode(grp.spuUpper),
          rawSpu: grp.spuUpper,
          color: grp.groupColorLabel,
          factory: grp.factory,
          groupNo: grp.groupNo,
          fromSize: src.size,
          fromSku: src.sku,
          toSize: targetRule.size,
          toSku: targetRule.sku,
          source: '同组未下单相邻码',
          transferQty: unitTransfer,
          reason: `${formatDisplaySkuCode(src.sku)} 超产 ${Math.round(overCandidates[0].over)} 双 (>200)，转 1 模给同组原未下单相邻码 ${formatDisplaySkuCode(targetRule.sku)}（保组产量不变）`,
        });
        continue;
      }

      // ② 再转同组已有且接收后超产仍 <= 200 且总偏差严格减小的码（男鞋优先补 40-43 中间段）
      const existingRecvs = grp.skus
        .filter((cand) => {
          if (cand.sku === src.sku) return false;
          if (srcIsProtectedMiddle && !isMaleMiddleSize(cand.sizeNum)) return false;
          const candRule = ruleBySku.get(cand.sku);
          if (!candRule || cand.molds >= getFactoryCap(candRule, grp.factory)) {
            return false;
          }
          const candDemand = workingDemandQty.get(cand.sku) ?? 0;
          const candTotalOut = getSkuTotalOutput(cand.sku);
          const candNewOver = candTotalOut + unitTransfer - candDemand;
          if (candNewOver > OVERPRODUCTION_REBALANCE_THRESHOLD) return false;

          const oldPairDev = srcOldDev + deviationCost(candDemand, candTotalOut);
          const newPairDev =
            srcNewDev + deviationCost(candDemand, candTotalOut + unitTransfer);
          return newPairDev < oldPairDev - 1e-6;
        })
        .map((cand) => {
          const candDemand = workingDemandQty.get(cand.sku) ?? 0;
          const candTotalOut = getSkuTotalOutput(cand.sku);
          const oldPairDev = srcOldDev + deviationCost(candDemand, candTotalOut);
          const newPairDev =
            srcNewDev + deviationCost(candDemand, candTotalOut + unitTransfer);
          return {
            cand,
            isMiddle: isMaleGroup && isMaleMiddleSize(cand.sizeNum),
            improvement: oldPairDev - newPairDev,
            dist: Math.abs(cand.sizeNum - src.sizeNum),
          };
        })
        .sort(
          (a, b) =>
            Number(b.isMiddle) - Number(a.isMiddle) ||
            b.improvement - a.improvement ||
            a.dist - b.dist ||
            a.cand.sku.localeCompare(b.cand.sku),
        );

      if (existingRecvs.length > 0) {
        const recv = existingRecvs[0].cand;
        src.molds -= 1;
        src.qty = src.molds * unitTransfer;
        recv.molds += 1;
        recv.qty = recv.molds * unitTransfer;

        rebalanceLogs.push({
          spu: formatDisplayStyleCode(grp.spuUpper),
          rawSpu: grp.spuUpper,
          color: grp.groupColorLabel,
          factory: grp.factory,
          groupNo: grp.groupNo,
          fromSize: src.size,
          fromSku: src.sku,
          toSize: recv.size,
          toSku: recv.sku,
          source: '同组已有码',
          transferQty: unitTransfer,
          reason: `${formatDisplaySkuCode(src.sku)} 超产 ${Math.round(overCandidates[0].over)} 双 (>200)，转 1 模给同组已有码 ${formatDisplaySkuCode(recv.sku)}（接收后超产≤200且总偏差减小）`,
        });
        continue;
      }

      // ③ 若组总模 > 10 且减 1 模总偏差严格减小则减 1 模（男鞋 40-43 中间段不因减模陷入欠产）
      const groupTotalMolds = grp.skus.reduce((sum, s) => sum + s.molds, 0);
      if (
        !srcIsProtectedMiddle &&
        groupTotalMolds > DEFAULT_MOLD_MIN &&
        srcNewDev < srcOldDev - 1e-6
      ) {
        src.molds -= 1;
        src.qty = src.molds * unitTransfer;

        rebalanceLogs.push({
          spu: formatDisplayStyleCode(grp.spuUpper),
          rawSpu: grp.spuUpper,
          color: grp.groupColorLabel,
          factory: grp.factory,
          groupNo: grp.groupNo,
          fromSize: src.size,
          fromSku: src.sku,
          toSize: '-',
          toSku: null,
          source: '减模位（组内仍≥10模）',
          transferQty: unitTransfer,
          reason: `${formatDisplaySkuCode(src.sku)} 超产 ${Math.round(overCandidates[0].over)} 双 (>200) 且无合适接收方，组总模 ${groupTotalMolds} > 10，减 1 模位降低偏差`,
        });
        continue;
      }

      blockedSourceSkus.add(src.sku);
    }
  }

  // Step 5: 整色总欠产 > 400 双试加 1 轮（仅总绝对偏差严格变小时生效）
  const groupsByKey = new Map<string, InternalGroupAllocationRow[]>();
  for (const grp of allocationGroups) {
    const list = groupsByKey.get(grp.groupKey) ?? [];
    list.push(grp);
    groupsByKey.set(grp.groupKey, list);
  }

  for (const grps of groupsByKey.values()) {
    const uniqueSkus = new Set<string>();
    let totalOut = 0;
    for (const grp of grps) {
      for (const s of grp.skus) {
        uniqueSkus.add(s.sku);
        totalOut += s.qty;
      }
    }
    let totalDem = 0;
    for (const sku of uniqueSkus) {
      totalDem += workingDemandQty.get(sku) ?? 0;
    }

    if (totalDem - totalOut <= COLOR_SHORTFALL_EXTRA_ROUND_THRESHOLD) {
      continue;
    }

    // 找缺口之和最大的组试加 1 轮
    let bestGrp: InternalGroupAllocationRow | null = null;
    let bestGrpGap = -Infinity;
    for (const grp of grps) {
      let grpGap = 0;
      for (const s of grp.skus) {
        const dem = workingDemandQty.get(s.sku) ?? 0;
        const curOut = getSkuTotalOutput(s.sku);
        grpGap += Math.max(0, dem - curOut);
      }
      if (grpGap > bestGrpGap) {
        bestGrpGap = grpGap;
        bestGrp = grp;
      }
    }

    if (!bestGrp) continue;
    const grpMolds = bestGrp.skus.reduce((sum, s) => sum + s.molds, 0);
    const addQty = grpMolds * PAIRS_PER_MOLD_ROUND;
    const newTotalOut = totalOut + addQty;
    if (Math.abs(newTotalOut - totalDem) < Math.abs(totalDem - totalOut)) {
      bestGrp.rounds += 1;
      for (const s of bestGrp.skus) {
        s.rounds = bestGrp.rounds;
        s.qty = s.molds * PAIRS_PER_MOLD_ROUND * bestGrp.rounds;
      }
    }
  }

  // Step 6: 算出 SKU 剩余欠产 -> 生成 gap >= 110 topupCandidates 并执行 selectedTopupSkus 补欠产批
  const topupCandidates: MoldingTopupCandidate[] = [];
  const matchedSkuMeta = new Map<
    string,
    { spuUpper: string; color: string; size: string; countries: WorkflowCountryCode[] }
  >();

  for (const grp of allocationGroups) {
    for (const s of grp.skus) {
      if (!matchedSkuMeta.has(s.sku)) {
        matchedSkuMeta.set(s.sku, {
          spuUpper: s.spuUpper,
          color: s.color,
          size: s.size,
          countries: s.countries,
        });
      }
    }
  }

  const pickBestTopupPlan = (sku: string, gap: number) => {
    const rule = ruleBySku.get(sku);
    if (!rule) return null;
    const candFactories: string[] = [
      ...DEFAULT_MOLDING_FACTORIES,
      ...Object.keys(rule.factoryCaps).filter(
        (f) => !(DEFAULT_MOLDING_FACTORIES as readonly string[]).includes(f),
      ),
    ];
    const bestFac = [...candFactories].sort(
      (a, b) => getFactoryCap(rule, b) - getFactoryCap(rule, a),
    )[0];
    const cap = bestFac ? getFactoryCap(rule, bestFac) : 0;
    if (!bestFac || cap <= 0) return null;

    const maxTopupMolds = Math.min(3, cap);
    let best: { molds: number; rounds: number; qty: number; diff: number } | null =
      null;
    for (let rr = 1; rr <= 3; rr += 1) {
      for (let mm = 1; mm <= maxTopupMolds; mm += 1) {
        const q = mm * PAIRS_PER_MOLD_ROUND * rr;
        const diff = Math.abs(q - gap);
        if (
          best === null ||
          diff < best.diff - 1e-9 ||
          (Math.abs(diff - best.diff) <= 1e-9 && q >= gap && best.qty < gap)
        ) {
          best = { molds: mm, rounds: rr, qty: q, diff };
        }
      }
    }
    return best ? { factory: bestFac, ...best } : null;
  };

  for (const [sku, meta] of matchedSkuMeta.entries()) {
    const dem = workingDemandQty.get(sku) ?? 0;
    const curOut = getSkuTotalOutput(sku);
    const gap = dem - curOut;
    if (gap < topupMinGap) continue;
    const plan = pickBestTopupPlan(sku, gap);
    if (!plan) continue;
    topupCandidates.push({
      sku,
      spu: formatDisplayStyleCode(meta.spuUpper),
      rawSpu: meta.spuUpper,
      color: meta.color,
      size: meta.size,
      demand: Math.round(dem),
      currentOutput: Math.round(curOut),
      gap: Math.round(gap),
      recommendedFactory: plan.factory,
      recommendedMolds: plan.molds,
      recommendedRounds: plan.rounds,
      recommendedQty: plan.qty,
    });
  }
  topupCandidates.sort((a, b) => b.gap - a.gap || a.sku.localeCompare(b.sku));

  const selectedTopupSet = new Set(
    (input.selectedTopupSkus ?? []).map((s) => normalizeStyleLookupKey(s)),
  );
  let topupGroupNo = 91;
  for (const sku of selectedTopupSet) {
    const dem = workingDemandQty.get(sku) ?? 0;
    const curOut = getSkuTotalOutput(sku);
    const gap = dem - curOut;
    if (gap <= 0) continue;
    const plan = pickBestTopupPlan(sku, gap);
    const rule = ruleBySku.get(sku);
    if (!plan || !rule) continue;

    const meta = matchedSkuMeta.get(sku) ?? {
      spuUpper: rule.spu,
      color: rule.color,
      size: rule.size,
      countries: demandBySku.get(sku)?.countries ?? [],
    };
    const gNo = topupGroupNo;
    topupGroupNo += 1;

    allocationGroups.push({
      groupKey: `TOPUP:${sku}:${gNo}`,
      groupNo: gNo,
      spuUpper: meta.spuUpper,
      groupColorLabel: meta.color,
      factory: `${plan.factory}（补欠产）`,
      rounds: plan.rounds,
      isTopup: true,
      topupGap: Math.round(gap),
      skus: [
        {
          sku,
          spuUpper: meta.spuUpper,
          color: meta.color,
          size: meta.size,
          sizeNum: parseSizeNumber(meta.size),
          molds: plan.molds,
          rounds: plan.rounds,
          qty: plan.qty,
          demand: Math.round(dem),
          countries: meta.countries,
        },
      ],
    });
  }

  // Step 7: 构建 7 个页签产出 & SKU 最终汇总
  // 7.1 配码明细按 SKU 合并（绝不跨组/跨厂重复行，需求不重复相加）
  const detailAgg = new Map<
    string,
    {
      spuUpper: string;
      color: string;
      size: string;
      sizeNum: number;
      sku: string;
      factories: string[];
      groupCount: number;
      demand: number;
      totalMolds: number;
      rounds: number[];
      totalOutput: number;
      countries: WorkflowCountryCode[];
    }
  >();

  for (const grp of allocationGroups) {
    for (const s of grp.skus) {
      let agg = detailAgg.get(s.sku);
      if (!agg) {
        agg = {
          spuUpper: s.spuUpper,
          color: s.color,
          size: s.size,
          sizeNum: s.sizeNum,
          sku: s.sku,
          factories: [],
          groupCount: 0,
          demand: Math.round(workingDemandQty.get(s.sku) ?? s.demand),
          totalMolds: 0,
          rounds: [],
          totalOutput: 0,
          countries: [],
        };
        detailAgg.set(s.sku, agg);
      }
      if (!agg.factories.includes(grp.factory)) {
        agg.factories.push(grp.factory);
      }
      agg.groupCount += 1;
      agg.totalMolds += s.molds;
      agg.rounds.push(s.rounds);
      agg.totalOutput += s.qty;
      for (const cc of s.countries) {
        if (!agg.countries.includes(cc)) agg.countries.push(cc);
      }
    }
  }

  // 合入二轮手工调整（已存在 SKU 改最终下单量；未存在 SKU 补明细行）
  const manualAdjustmentRows: MoldingManualAdjustmentRow[] = [];
  const manualOverrideBySku = new Map<string, number>();

  for (const adj of input.manualAdjustments ?? []) {
    const skuUpper = normalizeStyleLookupKey(adj.sku);
    if (!skuUpper) continue;
    const finalQty20 = ceilTo20(adj.finalOrderQty20);
    manualOverrideBySku.set(skuUpper, finalQty20);

    const existingAgg = detailAgg.get(skuUpper);
    const rule = ruleBySku.get(skuUpper);
    const dem = demandBySku.get(skuUpper);
    const spuUpper =
      existingAgg?.spuUpper ??
      rule?.spu ??
      dem?.spuUpper ??
      (skuUpper.includes('-') ? skuUpper.split('-')[0] : '');
    const color = existingAgg?.color ?? rule?.color ?? dem?.color ?? '';
    const size = existingAgg?.size ?? rule?.size ?? dem?.size ?? '';
    const origQty20 = existingAgg ? ceilTo20(existingAgg.totalOutput) : 0;
    const skuDemand =
      existingAgg?.demand ?? Math.round(workingDemandQty.get(skuUpper) ?? dem?.qty ?? 0);

    if (!existingAgg) {
      detailAgg.set(skuUpper, {
        spuUpper,
        color,
        size,
        sizeNum: parseSizeNumber(size),
        sku: skuUpper,
        factories: [],
        groupCount: 0,
        demand: skuDemand,
        totalMolds: 0,
        rounds: [],
        totalOutput: 0,
        countries: dem?.countries ?? [],
      });
    }

    manualAdjustmentRows.push({
      sku: skuUpper,
      spu: formatDisplayStyleCode(spuUpper),
      rawSpu: spuUpper,
      color,
      size,
      demand: skuDemand,
      originalOrderQty20: origQty20,
      finalOrderQty20: finalQty20,
      delta: finalQty20 - origQty20,
      reason: String(adj.reason ?? '').trim(),
    });
  }

  // 配码汇总表：同并组多组按产量比例分摊净需求（扣掉补欠产缺口），尾差归末组
  const normalGroupsByKeyColor = new Map<string, InternalGroupAllocationRow[]>();
  const topupGapBySku = new Map<string, number>();
  for (const grp of allocationGroups) {
    if (grp.isTopup) {
      for (const s of grp.skus) {
        topupGapBySku.set(
          s.sku,
          (topupGapBySku.get(s.sku) ?? 0) + (grp.topupGap ?? 0),
        );
      }
      continue;
    }
    const key = `${grp.spuUpper}\u0000${grp.groupColorLabel}`;
    const list = normalGroupsByKeyColor.get(key) ?? [];
    list.push(grp);
    normalGroupsByKeyColor.set(key, list);
  }

  const groupDemandMap = new Map<number, number>();
  for (const grps of normalGroupsByKeyColor.values()) {
    const skuSet = new Set<string>();
    let totalOut = 0;
    for (const g of grps) {
      for (const s of g.skus) {
        skuSet.add(s.sku);
        totalOut += s.qty;
      }
    }
    let rawDem = 0;
    let subTopup = 0;
    for (const sku of skuSet) {
      rawDem += workingDemandQty.get(sku) ?? 0;
      subTopup += topupGapBySku.get(sku) ?? 0;
    }
    const baseDem = Math.max(0, Math.round(rawDem) - subTopup);

    let acc = 0;
    grps.forEach((g, idx) => {
      const gOut = g.skus.reduce((sum, s) => sum + s.qty, 0);
      if (idx === grps.length - 1) {
        groupDemandMap.set(g.groupNo, baseDem - acc);
      } else {
        const share =
          totalOut > 0 ? Math.round((baseDem * gOut) / totalOut) : 0;
        groupDemandMap.set(g.groupNo, share);
        acc += share;
      }
    });
  }

  const sortedAllocGroups = [...allocationGroups].sort(
    (a, b) =>
      a.spuUpper.localeCompare(b.spuUpper) ||
      a.groupColorLabel.localeCompare(b.groupColorLabel) ||
      a.groupNo - b.groupNo,
  );

  const summaryRows: MoldingSummaryGroupRow[] = sortedAllocGroups.map(
    (grp, idx) => {
      const moldCount = grp.skus.reduce((sum, s) => sum + s.molds, 0);
      const output = grp.skus.reduce((sum, s) => sum + s.qty, 0);
      const demand = grp.isTopup
        ? (grp.topupGap ?? 0)
        : (groupDemandMap.get(grp.groupNo) ?? 0);
      const isMultiColor = grp.groupColorLabel.startsWith('可通用并组(');
      const countryFmt = formatCountries(grp.skus.flatMap((s) => s.countries));

      return {
        seq: idx + 1,
        groupKey: grp.groupKey,
        groupNo: grp.groupNo,
        spu: formatDisplayStyleCode(grp.spuUpper),
        rawSpu: grp.spuUpper,
        color: grp.groupColorLabel,
        factory: grp.factory,
        moldCombo: formatMoldCombo(grp.skus, isMultiColor),
        moldCount,
        rounds: grp.rounds,
        demand,
        output,
        diff: output - demand,
        countries: countryFmt.codes,
        countryNames: countryFmt.names,
        isTopup: grp.isTopup,
      };
    },
  );

  // 配码明细排序：款号 → 颜色首次出现顺序 → 尺码升序
  const colorFirstRank = new Map<string, number>();
  for (const agg of detailAgg.values()) {
    const k = `${agg.spuUpper}\u0000${agg.color}`;
    if (!colorFirstRank.has(k)) colorFirstRank.set(k, colorFirstRank.size);
  }

  const sortedDetailAggs = Array.from(detailAgg.values()).sort((a, b) => {
    if (a.spuUpper !== b.spuUpper) return a.spuUpper < b.spuUpper ? -1 : 1;
    const crA = colorFirstRank.get(`${a.spuUpper}\u0000${a.color}`) ?? 999_999;
    const crB = colorFirstRank.get(`${b.spuUpper}\u0000${b.color}`) ?? 999_999;
    if (crA !== crB) return crA - crB;
    return a.sizeNum - b.sizeNum || a.sku.localeCompare(b.sku);
  });

  const skuMoldedOrderQty20: Record<string, number> = {};
  const detailRows: MoldingDetailSkuRow[] = sortedDetailAggs.map((agg) => {
    const orderQty20 = manualOverrideBySku.has(agg.sku)
      ? manualOverrideBySku.get(agg.sku)!
      : ceilTo20(agg.totalOutput);
    skuMoldedOrderQty20[agg.sku] = orderQty20;

    const uniqueRounds = Array.from(new Set(agg.rounds));
    const roundsDisplay =
      agg.rounds.length === 0
        ? '0'
        : uniqueRounds.length === 1
          ? String(uniqueRounds[0])
          : agg.rounds.join('/');
    const countryFmt = formatCountries(agg.countries);

    return {
      spu: formatDisplayStyleCode(agg.spuUpper),
      rawSpu: agg.spuUpper,
      color: agg.color,
      size: agg.size,
      sku: agg.sku,
      factories: agg.factories.join('/'),
      groupCount: agg.groupCount,
      demand: agg.demand,
      totalMolds: agg.totalMolds,
      roundsDisplay,
      totalOutput: agg.totalOutput,
      diff: agg.totalOutput - agg.demand,
      countries: countryFmt.codes,
      countryNames: countryFmt.names,
      orderQty20,
    };
  });

  const totalPullQty = pullLogs.reduce((sum, p) => sum + p.qty, 0);
  const totalDemandAfterPull = totalDemandBeforePull + totalPullQty;
  const totalOutput = detailRows.reduce((sum, d) => sum + d.totalOutput, 0);
  const totalOrderQty20 = detailRows.reduce((sum, d) => sum + d.orderQty20, 0);

  const ruleNotes: MoldingRuleNoteRow[] = [
    {
      key: '配码范围',
      description:
        '仅工艺为「注塑」的 SKU 参与配码；冷粘与待补 SKU 直接按决策量向上取整 20 下单。',
    },
    {
      key: '模具基数与成组门槛',
      description:
        '1 个模位 × 1 轮 = 110 双；每组 10~12 个模位且至少 4 个尺码，按偏差 1.5×Σ欠产 + 1.0×Σ超产 确定性择优（同分优先模位多）。',
    },
    {
      key: '并组红线',
      description:
        '严格先并组后拉码，仅配比规则明确声明「可通用配比」或跨款拉通的颜色可并组，组名全写所有参与颜色。',
    },
    {
      key: '拉码汇总',
      description:
        pullLogs.length > 0
          ? `共拉起 ${pullLogs.length} 个未下单码，合计 +${totalPullQty} 双（每码基数 110 双，达 ≥4 码且 ≥10 模立即停止）。`
          : '本次所有注塑组均已满足 ≥4 码且 ≥10 模门槛，无需额外拉码。',
    },
    {
      key: '超产调剂',
      description:
        rebalanceLogs.length > 0
          ? `共触发 ${rebalanceLogs.length} 次组内超产 >200 双调剂（优先转同组未下单相邻码，次选同组已有码，末选组模>10时减模）。`
          : '本次无单码超产 >200 双需调剂记录。',
    },
    {
      key: '配码汇总规模',
      description: `原始注塑需求 ${Math.round(totalDemandBeforePull)} 双（拉码后 ${Math.round(totalDemandAfterPull)} 双），共排 ${summaryRows.length} 组，配码产量 ${totalOutput} 双，取整 20 后最终下单 ${totalOrderQty20} 双；未配码 ${unmatchedRows.length} 个 SKU。`,
    },
    {
      key: '历史拍板特例',
      description:
        'AST-115 强制按注塑配码；AST-116 按规则表规格(40-45码)与工艺正常判定；AST-117-06 补登 2 个模位；AST-118 灰蓝锁定 10 模多轮。',
    },
  ];

  const coldCementPulled = input.coldCementCandidates
    ? completeColdCementColorSizes({
        demands: coldCementDemands,
        candidates: input.coldCementCandidates,
      }).pulled
    : undefined;

  return {
    summary: summaryRows,
    details: detailRows,
    unmatched: unmatchedRows,
    ruleNotes,
    pullLogs,
    rebalanceLogs,
    manualAdjustments: manualAdjustmentRows,
    topupCandidates,
    skuMoldedOrderQty20,
    totals: {
      demandedSkuCount,
      matchedSkuCount: detailRows.length,
      unmatchedSkuCount: unmatchedRows.length,
      groupCount: summaryRows.length,
      totalDemandBeforePull: Math.round(totalDemandBeforePull),
      totalPullQty,
      totalDemandAfterPull: Math.round(totalDemandAfterPull),
      totalOutput,
      totalOrderQty20,
    },
    ...(coldCementPulled ? { coldCementPulled } : {}),
  };
}
