import {
  classifyColorPositioning, colorAllocationKey, deriveSkuAllocations, findMatchingSizeCurveTemplate,
  indexColorAllocations, normalizeCountryName,
  type ColorPositioningStatus, type ConfirmedColorRatioRecord, type SizeCurveTemplate,
  type SkuAllocationInput,
} from './color-size-allocation';
import type { SalesBatchItem } from './inventory-sales-batch';
import { buildStylePositionResolver } from './style-position-resolver';

const COUNTRY_FIELDS = [
  { country: '泰国', style: 'thaiStylePos', product: 'thaiProductPos', s30: 'thaiSales30d', s90: 'thaiSales90d' },
  { country: '菲律宾', style: 'philippineStylePos', product: 'philippineProductPos', s30: 'philippinesSales30d', s90: 'philippinesSales90d' },
  { country: '印度尼西亚', style: 'indonesiaStylePos', product: 'indonesiaProductPositioning', s30: 'indonesiaSales30d', s90: 'indonesiaSales90d' },
  { country: '马来西亚', style: 'malayStylePositioning', product: 'malayProductPositioning', s30: 'malaysiaSales30d', s90: 'malaysiaSales90d' },
  { country: '越南', style: 'vietnamStylePos', product: 'vietnamProductPos', s30: 'vietnamSales30d', s90: 'vietnamSales90d' },
] as const;
const text = (value: unknown) => String(value ?? '').trim();
const key = (...parts: string[]) => JSON.stringify(parts);
const STATUS_STYLE_RE = /淘汰|不返单|新品|新款|礼品|赠品/;
const OBSOLETE_STATUS_RE = /淘汰|不返单/;
const TAIL_SIZE_RE = /(\d)码$/;

export interface MaintainedColorAllocationOptions {
  /** 零动销新色（未维护确认比例且 30/90 天无动销）按 0% 放行，不阻塞同款同国在售色。 */
  zeroSalesNewColorPassThrough?: boolean;
  /** 有动销缺比例色按同款同国在售保留色动销占比兜底测算，并标记「比例待确认」。 */
  allowActiveColorSalesFallback?: boolean;
}

export interface MaintainedColorAllocationContext {
  colorIndex: Map<string, ConfirmedColorRatioRecord>;
  groups: Map<string, Array<SkuAllocationInput & { positioning: ColorPositioningStatus; sales30d: number; sales90d: number }>>;
}

export function prepareMaintainedColorAllocationContext(
  sourceRows: readonly Record<string, unknown>[],
  locations: readonly Record<string, unknown>[],
  colors: readonly ConfirmedColorRatioRecord[],
): MaintainedColorAllocationContext {
  const resolvePosition = buildStylePositionResolver(locations);
  const colorIndex = indexColorAllocations(colors);
  const groups: MaintainedColorAllocationContext['groups'] = new Map();
  for (const row of sourceRows) {
    const sku = text(row.skuCode), spu = text(row.appSpu), color = text(row.color);
    if (!sku || !spu || !color) continue;
    const categoryText = text(row.category);
    const category = ['童鞋', '男鞋', '女鞋'].find((value) => categoryText.includes(value)) || categoryText;
    const normalizedSize = text(row.size).replace(TAIL_SIZE_RE, '$1');
    const isProductObsolete = OBSOLETE_STATUS_RE.test(text(row.productStatus));
    const spuUpper = spu.toUpperCase();
    const loc = resolvePosition(sku, spu, color);
    for (const mapping of COUNTRY_FIELDS) {
      const style = text(loc?.[mapping.style]);
      // T0/T1/T2 是等级，不当成经营状态；款淘汰、新品仍参与优先级判定。
      const styleStatus = STATUS_STYLE_RE.test(style) ? style : null;
      // 商品状态里的「停售」只是停止销售，不等于经营定位淘汰；并入淘汰会让整款比例被强制清零。
      const positioning = classifyColorPositioning({
        productPosition: styleStatus, spuPosition: text(loc?.[mapping.product]),
        isObsolete: isProductObsolete,
      }).status;
      const groupKey = `${mapping.country}\0${spuUpper}\0${category}`;
      let group = groups.get(groupKey);
      if (!group) {
        group = [];
        groups.set(groupKey, group);
      }
      group.push({
        sku, spu, color, size: normalizedSize, country: mapping.country,
        category, positioning, isObsolete: positioning !== 'retained',
        sales30d: Math.max(0, Number(row[mapping.s30]) || 0),
        sales90d: Math.max(0, Number(row[mapping.s90]) || 0),
      });
    }
  }
  return { colorIndex, groups };
}

/** 只将货盘真实 SKU 派生到计算契约；旧三段键、空 SKU 行不能进入正式分配。 */
export function buildMaintainedColorAllocation(
  sourceRows: readonly Record<string, unknown>[],
  locations: readonly Record<string, unknown>[],
  colors: readonly ConfirmedColorRatioRecord[],
  templates: readonly SizeCurveTemplate[],
  options: MaintainedColorAllocationOptions = {},
): { allocations: Record<string, unknown>[]; salesItems: SalesBatchItem[] } {
  return buildMaintainedColorAllocationFromContext(
    prepareMaintainedColorAllocationContext(sourceRows, locations, colors),
    templates,
    options,
  );
}

export function buildMaintainedColorAllocationFromContext(
  context: MaintainedColorAllocationContext,
  templates: readonly SizeCurveTemplate[],
  options: MaintainedColorAllocationOptions = {},
): { allocations: Record<string, unknown>[]; salesItems: SalesBatchItem[] } {
  const { colorIndex, groups } = context;
  const templatesByCountry = new Map<string, SizeCurveTemplate[]>();
  for (const tpl of templates) {
    const normCountry = normalizeCountryName(tpl.country);
    let bucket = templatesByCountry.get(normCountry);
    if (!bucket) {
      bucket = [];
      templatesByCountry.set(normCountry, bucket);
    }
    bucket.push(tpl);
  }
  const templateMatchCache = new Map<string, SizeCurveTemplate | null>();
  const allocations: Record<string, unknown>[] = [];
  const sales = new Map<string, SalesBatchItem>();
  for (const group of groups.values()) {
    type GroupSku = typeof group[number];
    const byGroupColor = new Map<string, GroupSku[]>();
    for (const sku of group) {
      let colorList = byGroupColor.get(sku.color);
      if (!colorList) {
        colorList = [];
        byGroupColor.set(sku.color, colorList);
      }
      colorList.push(sku);
    }
    const entries: Array<{
      color: string; skus: GroupSku[]; retained: boolean; positioning: ColorPositioningStatus;
      pendingSave: boolean; maintainedRatio: number | null;
      colorSales30d: number; colorSales90d: number; hasSales: boolean; salesWeight: number;
      zeroSalesPassThrough: boolean;
    }> = [];
    let retainedColors = 0;
    let explicitZeroRetainedColors = 0;
    let retainedConfirmed = 0;
    let allConfirmed = 0;
    for (const [color, skus] of byGroupColor) {
      const first = skus[0];
      const maintained = colorIndex.get(colorAllocationKey(first.country, first.spu, color));
      const retained = skus.some((row) => row.positioning === 'retained');
      const positioning: ColorPositioningStatus = retained ? 'retained' :
        skus.every((row) => row.positioning === 'eliminated') ? 'eliminated' :
        skus.some((row) => row.positioning === 'new_product') ? 'new_product' : 'not_found';
      const salesKey = colorAllocationKey(first.country, first.spu, color);
      const old = sales.get(salesKey);
      const colorSales30d = skus.reduce((sum, row) => sum + row.sales30d, 0);
      const colorSales90d = skus.reduce((sum, row) => sum + row.sales90d, 0);
      sales.set(salesKey, { country: first.country, spu: first.spu, color,
        sales30d: (old?.sales30d || 0) + colorSales30d,
        sales90d: (old?.sales90d || 0) + colorSales90d,
        positioning: positioning === 'retained' ? 'retained' : positioning === 'eliminated' ? 'obsolete' : positioning === 'new_product' ? 'new' : 'none',
      });
      const pendingSave = Boolean(maintained?.syncStatus && maintained.syncStatus !== 'synced');
      const maintainedRatio = maintained?.confirmedRatio ?? null;
      const hasSales = colorSales30d > 0 || colorSales90d > 0;
      const salesWeight = colorSales30d > 0 ? colorSales30d : colorSales90d / 3;
      const zeroSalesPassThrough = Boolean(
        options.zeroSalesNewColorPassThrough &&
        retained &&
        !pendingSave &&
        maintainedRatio === null &&
        !hasSales,
      );
      if (retained && !zeroSalesPassThrough) {
        retainedColors++;
        retainedConfirmed += pendingSave || maintainedRatio === null ? 0 : maintainedRatio;
        if (maintainedRatio === 0 && !pendingSave) explicitZeroRetainedColors++;
      }
      // 淘汰色仍保留底表比例，但不参与保留色合计；只有其份额能补齐整组 100% 时才用于归一。
      allConfirmed += zeroSalesPassThrough || pendingSave || maintainedRatio === null ? 0 : maintainedRatio;
      entries.push({
        color, skus, retained, positioning, pendingSave, maintainedRatio,
        colorSales30d, colorSales90d, hasSales, salesWeight, zeroSalesPassThrough,
      });
    }
    const allRetainedColorsExplicitZero = retainedColors > 0 && explicitZeroRetainedColors === retainedColors;
    const hasActiveMissingConfirmed = entries.some(
      (entry) => entry.retained && !entry.zeroSalesPassThrough && (entry.pendingSave || entry.maintainedRatio === null),
    );
    const obsoleteBridgesSum = retainedConfirmed > 0 && Math.abs(allConfirmed - 1) <= 0.0005;
    const hasConfirmedSumMismatch =
      retainedColors > 0 &&
      !allRetainedColorsExplicitZero &&
      Math.abs(retainedConfirmed - 1) > 0.0005 &&
      !obsoleteBridgesSum;
    let normalizeRetained = 1;
    let groupReview = false;
    let fallbackRatioPending = false;
    let fallbackReasonText = '';
    const fallbackColorRatios = new Map<string, number>();
    const reviewReasons = new Set<string>();
    if (hasConfirmedSumMismatch || hasActiveMissingConfirmed) {
      if (options.allowActiveColorSalesFallback && !allRetainedColorsExplicitZero && retainedColors > 0) {
        const candidates = entries.filter(
          (entry) => entry.retained && !entry.zeroSalesPassThrough && !(entry.maintainedRatio === 0 && !entry.pendingSave),
        );
        const rawWeights = new Map<string, number>();
        if (!hasActiveMissingConfirmed) {
          for (const candidate of candidates) {
            rawWeights.set(candidate.color, Math.max(0, candidate.maintainedRatio ?? 0));
          }
          fallbackReasonText = `比例待确认（保留色确认合计 ${(retainedConfirmed * 100).toFixed(2)}%，暂按确认比例等比归一测算）`;
        } else {
          const totalSalesWeight = candidates.reduce((sum, candidate) => sum + candidate.salesWeight, 0);
          for (const candidate of candidates) {
            if (!candidate.pendingSave && candidate.maintainedRatio !== null) {
              rawWeights.set(candidate.color, candidate.maintainedRatio);
            } else {
              rawWeights.set(candidate.color, totalSalesWeight > 0 ? candidate.salesWeight / totalSalesWeight : 0);
            }
          }
          fallbackReasonText = '比例待确认：缺少颜色确认比例，已按在售色动销占比兜底测算';
        }
        const sumRaw = [...rawWeights.values()].reduce((sum, val) => sum + val, 0);
        if (sumRaw > 1e-9) {
          for (const candidate of candidates) {
            fallbackColorRatios.set(candidate.color, (rawWeights.get(candidate.color) ?? 0) / sumRaw);
          }
          fallbackRatioPending = true;
        } else {
          groupReview = true;
          reviewReasons.add('在售保留色缺少确认比例且无动销权重参考');
        }
      } else if (hasConfirmedSumMismatch) {
        groupReview = true;
        reviewReasons.add(`保留色确认合计 ${(retainedConfirmed * 100).toFixed(2)}%，需为 100%`);
      }
    } else if (retainedColors > 0 && !allRetainedColorsExplicitZero && obsoleteBridgesSum && Math.abs(retainedConfirmed - 1) > 0.0005) {
      // 淘汰/非保留色持有的份额全部让给保留色：保留色按原比例等比放大到 100%，不改底表淘汰比例。
      normalizeRetained = 1 / retainedConfirmed;
    }
    const derived: Array<{
      sku: GroupSku; ratio: number; colorRatio: number; sizeRatio: number; paused: boolean; reason?: string;
      zeroSalesPassThrough: boolean; ratioPending: boolean;
    }> = [];
    for (const entry of entries) {
      const first = entry.skus[0];
      const normCountry = normalizeCountryName(first.country);
      const retainedSizes: string[] = [];
      for (const sku of entry.skus) {
        if (!sku.isObsolete) retainedSizes.push(sku.size);
      }
      const cacheKey = `${normCountry}\0${first.category || ''}\0${retainedSizes.join('\x01')}`;
      let template = templateMatchCache.get(cacheKey);
      if (template === undefined) {
        const countryPool = templatesByCountry.get(normCountry) ?? [];
        template = findMatchingSizeCurveTemplate(first.country, first.category || '', null, retainedSizes, countryPool);
        templateMatchCache.set(cacheKey, template);
      }
      let confirmedRatio: number | null;
      if (!entry.retained || entry.zeroSalesPassThrough) {
        confirmedRatio = 0;
      } else if (fallbackRatioPending) {
        confirmedRatio = entry.maintainedRatio === 0 && !entry.pendingSave ? 0 : (fallbackColorRatios.get(entry.color) ?? null);
      } else {
        confirmedRatio = entry.pendingSave || entry.maintainedRatio === null ? null : entry.maintainedRatio * normalizeRetained;
      }
      const outputs = deriveSkuAllocations(entry.skus, confirmedRatio, template, entry.positioning === 'eliminated');
      if (!entry.zeroSalesPassThrough && outputs.some((row) => row.status === 'review_required') && entry.retained) {
        groupReview = true;
        for (const output of outputs) if (output.reviewReason) reviewReasons.add(`${entry.color}：${output.reviewReason}`);
      }
      const colorRatioPending = Boolean(
        fallbackRatioPending &&
        entry.retained &&
        !entry.zeroSalesPassThrough &&
        !(entry.maintainedRatio === 0 && !entry.pendingSave),
      );
      for (let i = 0; i < outputs.length; i++) {
        const output = outputs[i], sku = entry.skus[i];
        derived.push({ sku, ratio: output.skuRatio, colorRatio: output.colorRatio, sizeRatio: output.sizeRatio,
          paused: output.status !== 'normal',
          zeroSalesPassThrough: entry.zeroSalesPassThrough && sku.positioning === 'retained',
          ratioPending: colorRatioPending && sku.positioning === 'retained' && output.status === 'normal',
          reason: entry.zeroSalesPassThrough && sku.positioning === 'retained'
            ? '零动销新色缺确认比例，已自动放行同款在售色'
            : colorRatioPending && sku.positioning === 'retained' && output.status === 'normal'
              ? fallbackReasonText
              : sku.positioning === 'retained' ? output.reviewReason :
                sku.positioning === 'new_product' ? '新品待确认，暂停自动分配' : sku.positioning === 'eliminated' ? '定位淘汰，不分配' : '无定位，不参与自动分配',
        });
      }
    }
    for (const row of derived) {
      const paused = row.paused || groupReview;
      const reviewRequired = groupReview && row.sku.positioning === 'retained' && !row.zeroSalesPassThrough;
      allocations.push({ skuCode: row.sku.sku, appSpu: row.sku.spu, country: row.sku.country,
        colorReorderRatio: row.colorRatio, sizeReorderRatio: row.sizeRatio,
        skuReorderAllocationRatio: reviewRequired ? null : row.ratio,
        allocationReviewRequired: reviewRequired,
        automaticReorderPaused: paused,
        ratioPendingConfirmation: !groupReview && row.ratioPending,
        allocationReason: reviewRequired
          ? `同款同国颜色或曲线待复核，暂停自动分配（${[...reviewReasons].join('；')}）` : row.reason,
      });
    }
  }
  return { allocations, salesItems: [...sales.values()].sort((a, b) => key(a.country, a.spu, a.color).localeCompare(key(b.country, b.spu, b.color))) };
}
