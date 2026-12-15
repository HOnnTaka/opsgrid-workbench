import type {
  FourCountryReplenishmentResultRow,
  FourCountryReplenishmentSnapshot,
  ReplenishmentV9CountryCode,
  ReplenishmentV9Demand,
  ReplenishmentV9Track,
} from './replenishment-v9';
import type {
  FourCountryReplenishmentBoardArrival,
  FourCountryReplenishmentBoardBatch,
  FourCountryReplenishmentBoardGroup,
  FourCountryReplenishmentInventoryBand,
} from './four-country-replenishment-board';
import {
  calculateV9TargetWindow,
  classifyFourCountryReplenishmentInventoryBand,
  createV9PlanDemand,
  createV10RhythmDemand,
  simulateV9Inventory,
} from './daily-inventory-semantics';
import { normalizeStyleLookupKey } from './style-code-format';

type SimulationContext = Pick<FourCountryReplenishmentSnapshot, 'baseDate' | 'endDate' | 'simulation'> &
  Partial<Pick<FourCountryReplenishmentSnapshot, 'contractVersion' | 'cutDate' | 'judgmentDates'>>;

function resolveStyleCountryTargets(
  snapshot: SimulationContext,
  styleCode: string,
  country: ReplenishmentV9CountryCode,
): Record<string, number> {
  const map = snapshot.simulation?.effectiveTargetsByStyleCountry;
  if (!map) return {};
  return map[`${normalizeStyleLookupKey(styleCode)}|${country}`] ?? map[`${styleCode}|${country}`] ?? {};
}

function buildRowRhythmDemand(
  snapshot: SimulationContext,
  row: FourCountryReplenishmentResultRow,
  country: ReplenishmentV9CountryCode,
  planDemand: ReplenishmentV9Demand,
): { demand: ReplenishmentV9Demand; rhythmDaily: number } {
  const state = row.countries[country];
  const track: ReplenishmentV9Track =
    state.rhythmTrack ?? state.rhythmMetrics?.rhythmTrack ?? state.orderPlan.track ?? 'PLAN';
  const skuShare = state.skuShare;
  const rhythmDaily = state.rhythmDaily ?? state.rhythmMetrics?.rhythmDaily ?? state.realDaily;

  if (
    track === 'PLAN' ||
    track === 'REVIEW_REQUIRED' ||
    skuShare === null ||
    skuShare === undefined ||
    skuShare <= 0
  ) {
    return { demand: planDemand, rhythmDaily };
  }

  const monthlyTargets = resolveStyleCountryTargets(snapshot, row.styleCode, country);
  let choiceNeed = 0;

  if (state.rhythmRate !== undefined && Number.isFinite(state.rhythmRate) && state.rhythmRate >= 0) {
    const { demand } = createV10RhythmDemand({
      monthlyTargets,
      skuShare,
      planDemand,
      choice: { track, need: 0 },
      startDate: snapshot.baseDate,
      endDate: snapshot.endDate,
      rateOverride: state.rhythmRate,
    });
    return { demand, rhythmDaily };
  }
  const planSim = simulateV9Inventory({
    baseDate: snapshot.baseDate,
    endDate: snapshot.endDate,
    localStock: 0,
    arrivals: [],
    demand: planDemand,
  });
  const targetNeed = calculateV9TargetWindow({
    country,
    startDate: snapshot.baseDate,
    endDate: snapshot.endDate,
    monthlyTargets,
    skuShare,
    planDemand,
    eliminatedStyleStock: 0,
  }).need;
  if (targetNeed === null) {
    return { demand: planDemand, rhythmDaily };
  }
  const p = planSim.theoreticalNeed;
  const t = targetNeed;
  choiceNeed =
    track === 'TGTx80'
      ? t * 0.8
      : track === 'TGTx90'
        ? t * 0.9
        : track === 'AVG'
          ? (p + t) / 2
          : track === 'MAXx80'
            ? Math.max(p, t) * 0.8
            : t;

  const { demand } = createV10RhythmDemand({
    monthlyTargets,
    skuShare,
    planDemand,
    choice: { track, need: choiceNeed },
    startDate: snapshot.baseDate,
    endDate: snapshot.endDate,
  });
  return { demand, rhythmDaily };
}

export function reconstructFourCountryReplenishmentTrajectory(
  snapshot: SimulationContext,
  row: FourCountryReplenishmentResultRow,
  country: ReplenishmentV9CountryCode,
): Array<[number, number, number, number]> {
  const state = row.countries[country];
  if (!snapshot.simulation) {
    if (!state.trajectory) throw new Error('历史快照缺少原始库存轨迹，无法重建。');
    return state.trajectory;
  }
  const curve = snapshot.simulation.growthByCountry[country];
  if (!curve) throw new Error('快照缺少冻结的增长输入，库存模拟未就绪。');
  return simulateV9Inventory({
    baseDate: snapshot.baseDate,
    endDate: snapshot.endDate,
    localStock: state.localStock,
    arrivals: [...(state.transitArrivals ?? []), ...row.production.arrivals[country]],
    demand: createV9PlanDemand(state.realDaily, curve, snapshot.simulation.growthTail),
  }).days.map((day) => [day.closingStock, day.demand, day.arrivalQuantity, day.lostSales]);
}

export interface FourCountryReplenishmentChartData {
  stock: number[];
  bands: FourCountryReplenishmentInventoryBand[];
  arrivals: FourCountryReplenishmentBoardArrival[];
  batches: FourCountryReplenishmentBoardBatch[];
  pooled: boolean;
  includesEliminated: boolean;
  rhythmStock?: number[];
  rhythmBands?: FourCountryReplenishmentInventoryBand[];
  rhythmStockoutDate?: string | null;
  hasDualTrack?: boolean;
}

/** 完整组含淘汰库存并允许池内调剂；部分筛选只合计保留SKU，禁止重新分货。 */
export function reconstructFourCountryReplenishmentChart(
  snapshot: SimulationContext,
  rows: readonly FourCountryReplenishmentResultRow[],
  country: ReplenishmentV9CountryCode,
  projection?: FourCountryReplenishmentBoardGroup,
): FourCountryReplenishmentChartData {
  const selected = new Set(rows.map((row) => row.sku));
  const pooled = Boolean(projection && projection.skus.length === selected.size && projection.skus.every((sku) => selected.has(sku)));
  if (pooled && projection && !snapshot.simulation) {
    if (!projection.poolStock || !projection.poolBands) throw new Error('历史快照缺少原始库存池曲线。');
    return {
      stock: projection.poolStock,
      bands: projection.poolBands,
      arrivals: projection.arrivals,
      batches: projection.batches,
      pooled,
      includesEliminated: projection.poolIncludesEliminated,
    };
  }
  const active = pooled ? rows : rows.filter((row) => row.countries[country].risk.status !== 'ELIMINATED');
  const arrivals = new Map<string, FourCountryReplenishmentBoardArrival>();
  const batches = new Map<string, FourCountryReplenishmentBoardBatch>();
  for (const row of active) {
    for (const source of ['transit', 'production'] as const) {
      for (const event of source === 'transit' ? row.countries[country].transitArrivals ?? [] : row.production.arrivals[country]) {
        if (event.quantity <= 0) continue;
        const key = source + ':' + event.date;
        arrivals.set(key, { date: event.date, source, quantity: (arrivals.get(key)?.quantity ?? 0) + event.quantity });
      }
    }
    for (const batch of row.production.batches) {
      const quantity = batch.allocated[country];
      if (quantity <= 0) continue;
      const arrivalDate = batch.arrivalDates[country];
      const key = batch.shipmentDate + ':' + arrivalDate;
      batches.set(key, { shipmentDate: batch.shipmentDate, arrivalDate, quantity: (batches.get(key)?.quantity ?? 0) + quantity });
    }
  }
  const events = [...arrivals.values()].sort((a, b) => a.date.localeCompare(b.date));
  let stock: number[] = [];
  let bands: FourCountryReplenishmentInventoryBand[] = [];
  const isV10DualTrack =
    snapshot.contractVersion === 'four-country-replenishment-v3' &&
    snapshot.simulation?.mode === 'v10_dual_track';
  let rhythmStock: number[] | undefined;
  let rhythmBands: FourCountryReplenishmentInventoryBand[] | undefined;
  let rhythmStockoutDate: string | null | undefined;

  if (pooled && snapshot.simulation) {
    const curve = snapshot.simulation.growthByCountry[country];
    const demands = active.map((row) => createV9PlanDemand(row.countries[country].realDaily, curve, snapshot.simulation!.growthTail));
    const pooledLocalStock = active.reduce((sum, row) => sum + row.countries[country].localStock, 0);
    const simulation = simulateV9Inventory({
      baseDate: snapshot.baseDate,
      endDate: snapshot.endDate,
      localStock: pooledLocalStock,
      arrivals: events,
      demand: (date) => demands.reduce((sum, demand) => sum + demand(date), 0),
    });
    const daily = active.reduce((sum, row) => sum + row.countries[country].realDaily, 0);
    const enabled = active.some((row) => row.countries[country].risk.status !== 'ELIMINATED' && row.countries[country].realDaily > 0);
    stock = simulation.days.map((day) => day.closingStock);
    bands = stock.map((quantity) => classifyFourCountryReplenishmentInventoryBand(quantity, daily, enabled));

    if (isV10DualTrack) {
      const rhythmResolved = active.map((row, idx) => buildRowRhythmDemand(snapshot, row, country, demands[idx]));
      const rhythmSim = simulateV9Inventory({
        baseDate: snapshot.baseDate,
        endDate: snapshot.endDate,
        localStock: pooledLocalStock,
        arrivals: events,
        demand: (date) => rhythmResolved.reduce((sum, item) => sum + item.demand(date), 0),
      });
      const totalRhythmDaily = rhythmResolved.reduce((sum, item) => sum + item.rhythmDaily, 0);
      rhythmStock = rhythmSim.days.map((day) => day.closingStock);
      rhythmBands = rhythmStock.map((quantity) =>
        classifyFourCountryReplenishmentInventoryBand(quantity, totalRhythmDaily, enabled || totalRhythmDaily > 0),
      );
      rhythmStockoutDate = rhythmSim.days.find((day) => day.lostSales > 0)?.date ?? null;
    }
  } else {
    const rank: Record<FourCountryReplenishmentInventoryBand, number> = { unknown: 0, safe: 1, warning: 2, out: 3 };
    if (isV10DualTrack && snapshot.simulation) {
      rhythmStock = [];
      rhythmBands = [];
      rhythmStockoutDate = null;
    }
    const curve = snapshot.simulation?.growthByCountry[country];
    for (const row of active) {
      const state = row.countries[country];
      reconstructFourCountryReplenishmentTrajectory(snapshot, row, country).forEach((day, index) => {
        stock[index] = (stock[index] ?? 0) + day[0];
        const band = snapshot.simulation
          ? classifyFourCountryReplenishmentInventoryBand(day[0], state.realDaily, state.realDaily > 0)
          : state.boardMetrics?.dailyBands?.[index] ?? 'unknown';
        if (rank[band] >= rank[bands[index] ?? 'unknown']) bands[index] = band;
      });
      if (isV10DualTrack && snapshot.simulation && curve && rhythmStock && rhythmBands) {
        const planDemand = createV9PlanDemand(state.realDaily, curve, snapshot.simulation.growthTail);
        const { demand: rhythmDemand, rhythmDaily } = buildRowRhythmDemand(snapshot, row, country, planDemand);
        const rhythmSim = simulateV9Inventory({
          baseDate: snapshot.baseDate,
          endDate: snapshot.endDate,
          localStock: state.localStock,
          arrivals: [...(state.transitArrivals ?? []), ...row.production.arrivals[country]],
          demand: rhythmDemand,
        });
        const enabledRow = state.risk.status !== 'ELIMINATED' && (rhythmDaily > 0 || state.realDaily > 0);
        rhythmSim.days.forEach((day, index) => {
          rhythmStock![index] = (rhythmStock![index] ?? 0) + day.closingStock;
          const band = classifyFourCountryReplenishmentInventoryBand(day.closingStock, rhythmDaily, enabledRow);
          if (rank[band] >= rank[rhythmBands![index] ?? 'unknown']) rhythmBands![index] = band;
        });
        const firstLost = rhythmSim.days.find((day) => day.lostSales > 0)?.date ?? null;
        if (firstLost && (!rhythmStockoutDate || firstLost < rhythmStockoutDate)) {
          rhythmStockoutDate = firstLost;
        }
      }
    }
  }
  const result: FourCountryReplenishmentChartData = {
    stock,
    bands,
    arrivals: events,
    batches: [...batches.values()].sort((a, b) => a.shipmentDate.localeCompare(b.shipmentDate)),
    pooled,
    includesEliminated: pooled && active.some((row) => row.countries[country].risk.status === 'ELIMINATED'),
  };
  if (isV10DualTrack) {
    result.rhythmStock = rhythmStock;
    result.rhythmBands = rhythmBands;
    result.rhythmStockoutDate = rhythmStockoutDate ?? null;
    result.hasDualTrack = true;
  }
  return result;
}
