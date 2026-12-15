import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  OFFICIAL_31_SIZE_CURVE_TEMPLATES,
  deriveSkuAllocations,
  normalizeSizeWeights,
  type SizeCurveTemplate,
  type SkuAllocationInput,
} from '../../shared/color-size-allocation';
import {
  addV9Days,
  calculateReorderQuantity,
  calculateSafetyStock,
  calculateSiteSummaryOrder,
  calculateSummaryReorderFromGaps,
  calculateV9WaterfallAllocation,
  calculateWeightedDailySales,
  simulateV9Inventory,
} from '../../shared/daily-inventory-semantics';
import {
  normalizeMoldingSizeLabel,
  runInjectionMolding,
  type MoldingDemandItem,
  type MoldingRuleItem,
} from '../../shared/injection-molding';
import {
  buildBitableAddRecordsPayload,
  calculateCountryRatiosForColors,
} from '../../shared/new-product-ratio';
import {
  REPLENISHMENT_V9_COUNTRIES,
  type ReplenishmentV9Vector,
} from '../../shared/replenishment-v9';
import {
  toPercentRatios,
  toStoredRatios,
} from '../../shared/size-curve-ratio-scale';
import {
  LOWERCASE_DISPLAY_STYLE_SET,
  assertNoUppercaseWhitelistSpu,
  formatDisplaySkuCode,
  formatDisplayStyleCode,
  normalizeStyleLookupKey,
} from '../../shared/style-code-format';

const WHITELIST_SPUS = [...LOWERCASE_DISPLAY_STYLE_SET];

const ACTIVE_POSITIVE_TEMPLATES: readonly {
  template: SizeCurveTemplate;
  positiveSizes: string[];
}[] = OFFICIAL_31_SIZE_CURVE_TEMPLATES.map((template) => {
  const positiveSizes = Object.entries(template.weights)
    .filter(([, weight]) => weight > 0)
    .map(([size]) => size);
  return { template, positiveSizes };
}).filter(
  ({ template, positiveSizes }) =>
    template.isActive && positiveSizes.length >= 2,
);

const COLOR_POOL = ['黑色', '米白', '卡其', '棕咖', '雾蓝', '灰粉', '豆绿', '浅灰'] as const;

describe('inventory & planning property invariants', () => {
  it('enforces asT... whitelist casing while keeping uppercase lookup identity invariant', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...WHITELIST_SPUS),
        fc.stringMatching(/^[A-Z0-9]{1,5}$/),
        fc.integer({ min: 34, max: 45 }),
        (spu, colorCode, size) => {
          const mixedCaseInput = ` ${spu.toLowerCase()} `;
          const displaySpu = formatDisplayStyleCode(mixedCaseInput);
          expect(displaySpu.startsWith('asT')).toBe(true);
          expect(displaySpu).toBe(`asT${spu.slice(3)}`);
          expect(normalizeStyleLookupKey(displaySpu)).toBe(spu);

          const rawUpperSku = `${spu}-${colorCode}-${size}`;
          const formattedSku = formatDisplaySkuCode(rawUpperSku);
          expect(formattedSku).toBe(`asT${spu.slice(3)}-${colorCode}-${size}`);
          expect(assertNoUppercaseWhitelistSpu(formattedSku)).toEqual([]);
          expect(assertNoUppercaseWhitelistSpu(rawUpperSku)).toEqual([spu]);
        },
      ),
      { numRuns: 100 },
    );

    fc.assert(
      fc.property(
        fc.integer({ min: 200, max: 999 }),
        (suffix) => {
          const nonWhitelist = `OPS${suffix}`;
          expect(formatDisplayStyleCode(nonWhitelist.toLowerCase())).toBe(nonWhitelist);
          expect(assertNoUppercaseWhitelistSpu(nonWhitelist)).toEqual([]);
        },
      ),
      { numRuns: 50 },
    );
  });

  it('keeps weighted daily sales, safety stock, and reorder quantity finite, non-negative, and zero when blocked', () => {
    const nnDouble = fc.double({ min: 0, max: 5000, noNaN: true, noDefaultInfinity: true });

    fc.assert(
      fc.property(
        nnDouble,
        nnDouble,
        nnDouble,
        fc.double({ min: 0, max: 5, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 3, noNaN: true, noDefaultInfinity: true }),
        fc.integer({ min: 0, max: 90 }),
        fc.double({ min: 0, max: 2, noNaN: true, noDefaultInfinity: true }),
        fc.integer({ min: 0, max: 60 }),
        (sales30d, sales7d, extraSales7d, serviceFactor, variabilityFactor, leadTimeDays, fixedFactor, coverageDays) => {
          const dailyBase = calculateWeightedDailySales(sales30d, sales7d);
          const dailyHigher = calculateWeightedDailySales(sales30d, sales7d + extraSales7d);
          expect(Number.isFinite(dailyBase)).toBe(true);
          expect(dailyBase).toBeGreaterThanOrEqual(0);
          expect(dailyHigher).toBeGreaterThanOrEqual(dailyBase);

          const safetyStock = calculateSafetyStock(
            dailyBase,
            serviceFactor,
            variabilityFactor,
            leadTimeDays,
            fixedFactor,
            coverageDays,
          );
          expect(Number.isFinite(safetyStock)).toBe(true);
          expect(safetyStock).toBeGreaterThanOrEqual(0);
        },
      ),
      { numRuns: 150 },
    );

    fc.assert(
      fc.property(
        fc.double({ min: 0.1, max: 10, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0, max: 20, noNaN: true, noDefaultInfinity: true }),
        nnDouble,
        fc.constantFrom<'正常款' | '滞销款' | '淘汰' | undefined>('正常款', '滞销款', '淘汰', undefined),
        (controlRatio, totalRatio, weightedDailySales, productPosition) => {
          const qty = calculateReorderQuantity({
            controlRatio,
            totalRatio,
            weightedDailySales,
            productPosition,
          });
          expect(Number.isFinite(qty)).toBe(true);
          expect(qty).toBeGreaterThanOrEqual(0);

          if (
            totalRatio >= controlRatio ||
            productPosition === '滞销款' ||
            productPosition === '淘汰'
          ) {
            expect(qty).toBe(0);
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it('rounds summary reorder to integer multiples and is monotonically non-increasing as transit increases', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10000 }),
        fc.integer({ min: 0, max: 10000 }),
        fc.array(fc.integer({ min: -5000, max: 3000 }), { minLength: 4, maxLength: 4 }),
        fc.constantFrom(10, 20, 50),
        (transit, extraTransit, countryGaps, multiple) => {
          const baseReorder = calculateSummaryReorderFromGaps(transit, countryGaps, multiple);
          const increasedTransitReorder = calculateSummaryReorderFromGaps(
            transit + extraTransit,
            countryGaps,
            multiple,
          );

          expect(Number.isFinite(baseReorder)).toBe(true);
          expect(baseReorder).toBeGreaterThanOrEqual(0);
          expect(baseReorder % multiple).toBe(0);
          expect(increasedTransitReorder % multiple).toBe(0);
          expect(increasedTransitReorder).toBeLessThanOrEqual(baseReorder);

          const positiveOrders = countryGaps.map((g) => Math.max(0, -g));
          const siteSummary = calculateSiteSummaryOrder(positiveOrders, multiple);
          expect(siteSummary).toBeGreaterThanOrEqual(0);
          expect(siteSummary % multiple).toBe(0);
        },
      ),
      { numRuns: 150 },
    );
  });

  it('conserves simulated V9 daily mass balance and monotonically reduces lost sales with added supply', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 500 }),
        fc.integer({ min: 0, max: 300 }),
        fc.array(fc.integer({ min: 0, max: 40 }), { minLength: 3, maxLength: 21 }),
        fc.integer({ min: 0, max: 20 }),
        fc.integer({ min: 0, max: 200 }),
        (localStock, extraSupply, dailyDemands, arrivalOffsetRaw, arrivalQty) => {
          const baseDate = '2026-10-01';
          const endDate = addV9Days(baseDate, dailyDemands.length - 1);
          const arrivalDate = addV9Days(baseDate, arrivalOffsetRaw % dailyDemands.length);
          const demandMap = new Map<string, number>();
          dailyDemands.forEach((d, idx) => {
            demandMap.set(addV9Days(baseDate, idx), d);
          });
          const demand = (date: string) => demandMap.get(date) ?? 0;

          const baseSim = simulateV9Inventory({
            baseDate,
            endDate,
            localStock,
            arrivals: [{ date: arrivalDate, quantity: arrivalQty }],
            demand,
          });
          const moreSupplySim = simulateV9Inventory({
            baseDate,
            endDate,
            localStock: localStock + extraSupply,
            arrivals: [{ date: arrivalDate, quantity: arrivalQty }],
            demand,
          });

          expect(baseSim.days.length).toBe(dailyDemands.length);
          expect(Math.abs(baseSim.actualSales + baseSim.lostSales - baseSim.theoreticalNeed)).toBeLessThan(1e-6);
          for (const day of baseSim.days) {
            expect(day.closingStock).toBeGreaterThanOrEqual(0);
            expect(Math.abs(day.actualSales + day.lostSales - day.demand)).toBeLessThan(1e-6);
            expect(Math.abs(day.openingStock + day.arrivalQuantity - day.actualSales - day.closingStock)).toBeLessThan(1e-6);
          }
          expect(moreSupplySim.actualSales).toBeGreaterThanOrEqual(baseSim.actualSales);
          expect(moreSupplySim.lostSales).toBeLessThanOrEqual(baseSim.lostSales);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('conserves waterfall pool allocations across four countries within demand caps', () => {
    const vectorArb = fc.record({
      TH: fc.integer({ min: 0, max: 800 }),
      PH: fc.integer({ min: 0, max: 800 }),
      ID: fc.integer({ min: 0, max: 800 }),
      MY: fc.integer({ min: 0, max: 800 }),
    });

    const scaleVector = (v: ReplenishmentV9Vector, num: number, den: number): ReplenishmentV9Vector => ({
      TH: (v.TH * num) / den,
      PH: (v.PH * num) / den,
      ID: (v.ID * num) / den,
      MY: (v.MY * num) / den,
    });

    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4000 }),
        vectorArb,
        (quantity, fullNeed) => {
          const result = calculateV9WaterfallAllocation({
            quantity,
            fullNeed,
            needs90: scaleVector(fullNeed, 9, 12),
            needs60: scaleVector(fullNeed, 6, 12),
          });

          const totalAllocated = REPLENISHMENT_V9_COUNTRIES.reduce(
            (sum, c) => sum + result.allocated[c],
            0,
          );
          expect(totalAllocated + result.unallocatedQuantity).toBe(quantity);

          for (const country of REPLENISHMENT_V9_COUNTRIES) {
            expect(Number.isInteger(result.allocated[country])).toBe(true);
            expect(result.allocated[country]).toBeGreaterThanOrEqual(0);
            expect(result.allocated[country]).toBeLessThanOrEqual(Math.ceil(fullNeed[country]));
          }

          const totalFullNeed = REPLENISHMENT_V9_COUNTRIES.reduce((s, c) => s + fullNeed[c], 0);
          if (totalFullNeed === 0) {
            expect(result.level).toBe('NO_NEED');
          } else if (quantity >= totalFullNeed) {
            expect(result.level).toBe('FULL');
          }
        },
      ),
      { numRuns: 120 },
    );
  });

  it('produces deterministic multiple-of-20 order quantities and consistent totals in injection molding', () => {
    const sizes = ['36', '37', '38', '39', '40'] as const;

    fc.assert(
      fc.property(
        fc.tuple(
          fc.integer({ min: 40, max: 600 }),
          fc.integer({ min: 40, max: 600 }),
          fc.integer({ min: 40, max: 600 }),
          fc.integer({ min: 40, max: 600 }),
          fc.integer({ min: 40, max: 600 }),
        ),
        (qtys) => {
          const demands: MoldingDemandItem[] = sizes.map((size, idx) => ({
            sku: `OPS901-BLK-${size}`,
            spu: 'OPS901',
            color: '黑色',
            size,
            category: '女鞋',
            craftType: '注塑',
            qty: qtys[idx],
          }));
          const rules: MoldingRuleItem[] = sizes.map((size) => ({
            sku: `OPS901-BLK-${size}`,
            spu: 'OPS901',
            color: '黑色',
            size,
            category: '女鞋',
            craftType: '注塑',
            ruleText: '黑色，可通用配比',
            factoryCaps: { 'Apex Mold Works': 3, 'Meridian Craft': 2 },
          }));

          const out = runInjectionMolding({ demands, rules });
          expect(out.totals.matchedSkuCount).toBe(out.details.length);
          expect(out.totals.unmatchedSkuCount).toBe(out.unmatched.length);
          expect(out.totals.totalDemandAfterPull).toBe(
            out.totals.totalDemandBeforePull + out.totals.totalPullQty,
          );
          expect(out.totals.totalOrderQty20).toBeGreaterThanOrEqual(0);
          expect(out.totals.totalOutput).toBeGreaterThanOrEqual(0);

          for (const detail of out.details) {
            expect(detail.orderQty20 % 20).toBe(0);
            expect(detail.orderQty20).toBeGreaterThanOrEqual(0);
          }
          for (const qty20 of Object.values(out.skuMoldedOrderQty20)) {
            expect(qty20 % 20).toBe(0);
            expect(qty20).toBeGreaterThanOrEqual(0);
          }
        },
      ),
      { numRuns: 50 },
    );

    fc.assert(
      fc.property(
        fc.integer({ min: 34, max: 45 }),
        fc.constantFrom('', '.5', 'W'),
        (num, suffix) => {
          const label = normalizeMoldingSizeLabel(`黑色 ${num}${suffix}码;`, `${num}${suffix}`);
          expect(label).toBe(`${num}${suffix}码`);
        },
      ),
      { numRuns: 40 },
    );
  });

  it('isolates null vs zero country color ratios and normalizes positive ratios to 1.0000', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: COLOR_POOL.length }),
        (colorCount) => {
          const selected = COLOR_POOL.slice(0, colorCount);
          const allZero = selected.map((color, idx) => ({
            color,
            quantity: idx % 2 === 0 ? 0 : null,
          }));
          const map = calculateCountryRatiosForColors(allZero);
          for (const color of selected) {
            expect(map.get(color)).toBeNull();
          }

          const payload = buildBitableAddRecordsPayload(
            selected.map((color) => ({
              allocationKey: `OPS902|${color}`,
              spu: 'OPS902',
              color,
              indonesiaRatio: null,
              philippineRatio: map.get(color) ?? null,
              thaiRatio: null,
              malayRatio: null,
              description: '首次新品比例',
            })),
          );
          for (const row of payload) {
            expect('印尼确认比例' in row.fields).toBe(false);
            expect('菲律宾确认比例' in row.fields).toBe(false);
            expect('泰国确认比例' in row.fields).toBe(false);
            expect('马来确认比例' in row.fields).toBe(false);
          }
        },
      ),
      { numRuns: 30 },
    );

    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 2000 }), { minLength: 1, maxLength: 6 }).filter(
          (arr) => arr.some((n) => n > 0),
        ),
        (quantities) => {
          const inputs = quantities.map((quantity, idx) => ({
            color: COLOR_POOL[idx],
            quantity,
          }));
          const ratioMap = calculateCountryRatiosForColors(inputs);
          let sum = 0;
          for (const item of inputs) {
            const val = ratioMap.get(item.color);
            expect(typeof val).toBe('number');
            if (item.quantity <= 0) {
              expect(val).toBe(0);
            } else {
              expect(val).toBeGreaterThanOrEqual(0);
            }
            sum += val ?? 0;
          }
          expect(Math.abs(sum - 1)).toBeLessThan(1e-6);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('normalizes official size curves to 1.0, isolates obsolete/zero SKUs, and keeps percentage conversion balanced', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...ACTIVE_POSITIVE_TEMPLATES),
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 1, max: 10000 }),
        (entry, maskSeed, rawColorPercent) => {
          const { template, positiveSizes } = entry;
          const subset = positiveSizes.filter((_, idx) => ((maskSeed >> idx) & 1) === 1);
          const availableSizes = subset.length > 0 ? subset : [positiveSizes[0]];

          const norm = normalizeSizeWeights(availableSizes, template);
          expect(norm.status).toBe('SUCCESS');
          const sumWeights = Object.values(norm.weights).reduce((acc, w) => acc + w, 0);
          expect(Math.abs(sumWeights - 1)).toBeLessThan(1e-4);

          const confirmedColorRatio = Number((rawColorPercent / 10000).toFixed(4));
          const skus: SkuAllocationInput[] = availableSizes.map((size) => ({
            sku: `OPS903-BLK-${size}`,
            spu: 'OPS903',
            color: '黑色',
            size,
            country: template.country,
            isObsolete: false,
          }));

          const normalAllocated = deriveSkuAllocations(skus, confirmedColorRatio, template, false);
          const sumSkuRatio = normalAllocated.reduce((acc, row) => acc + row.skuRatio, 0);
          expect(Math.abs(sumSkuRatio - confirmedColorRatio)).toBeLessThan(1e-4);
          for (const row of normalAllocated) {
            expect(row.skuRatio).toBeGreaterThanOrEqual(0);
            expect(row.skuRatio).toBeLessThanOrEqual(confirmedColorRatio + 1e-6);
          }

          const obsoleteAllocated = deriveSkuAllocations(skus, confirmedColorRatio, template, true);
          expect(obsoleteAllocated.every((r) => r.skuRatio === 0)).toBe(true);

          const nullColorAllocated = deriveSkuAllocations(skus, null, template, false);
          expect(nullColorAllocated.every((r) => r.skuRatio === 0)).toBe(true);
        },
      ),
      { numRuns: 100 },
    );

    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 1, max: 1000 }), { minLength: 2, maxLength: 8 }),
        (rawWeights) => {
          const totalRaw = rawWeights.reduce((acc, w) => acc + w, 0);
          const percentRatios = Object.fromEntries(
            rawWeights.map((w, idx) => [`${35 + idx}`, Number(((w / totalRaw) * 100).toFixed(2))]),
          );
          const stored = toStoredRatios(percentRatios);
          const storedValues = Object.values(stored);
          const storedSum = storedValues.reduce((acc, v) => acc + v, 0);
          expect(Math.abs(storedSum - 1)).toBeLessThan(1e-9);
          for (const v of storedValues) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1);
          }

          const roundTripPercent = toPercentRatios(stored);
          const roundTripSum = Object.values(roundTripPercent).reduce((acc, v) => acc + v, 0);
          expect(Math.abs(roundTripSum - 100)).toBeLessThan(0.1);
        },
      ),
      { numRuns: 100 },
    );
  });
});
