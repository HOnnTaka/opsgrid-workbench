/**
 * Pure TypeScript, Browser + Node Isomorphic 6-Stage Replenishment Workflow Engine.
 * Executes real @shared/replenishment-workflow validation + @shared/injection-molding
 * solver and generates valid multi-sheet .xlsx Uint8Array binaries via xlsx-builder.
 */

import {
  DEFAULT_FIXED_MOLD_RANGE_OVERRIDES,
  DEFAULT_MOLD_CAP_OVERRIDES,
  DEFAULT_MOLDING_CRAFT_OVERRIDES,
  runInjectionMolding,
  type MoldingDemandItem,
  type MoldingManualAdjustment,
  type MoldingRuleItem,
  type MoldingRunOutput,
} from '@shared/injection-molding';
import {
  buildWorkflowExportFileName,
  ceilTo20,
  computeDecisionFinalQty,
  COUNTRY_DISPLAY_NAME,
  DECISION_SHEET_COLUMNS,
  parseDecisionRemark,
  stripRemarkTraceLines,
  validateDecisionRows,
  WORKFLOW_COUNTRY_ORDER,
  type DecisionAction,
  type DecisionUploadDiffItem,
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
  type WorkflowCountryCode,
  type WorkflowCraftType,
  type WorkflowSyncProgressDto,
} from '@shared/replenishment-workflow';
import { formatDisplaySkuCode, formatDisplayStyleCode } from '@shared/style-code-format';
import type { DemoMoldingRuleSeed } from './dataset';
import type { DemoEngineStore } from './store';
import { buildXlsxWorkbookUint8, parseXlsxFirstSheetRecords } from './xlsx-builder';

export interface WorkflowMoldingRunRecord extends MoldingRunOutput {
  id: string;
  batchId: string;
  version: number;
  selectedTopupSkus: string[];
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
}

export interface WorkflowBudgetPreview {
  budgetYuan: number | null;
  p0CutoffDate: string;
  stockCutoffDate: string;
  stockCutoffLabel: string;
  stockTailDays: number;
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
  executablePlans: Array<{
    key: 'p0_plus_new_color' | 'p0_plus_all_new' | 'p0_only';
    label: string;
    pairs: number;
    amountYuan: number;
    diffFromBudgetYuan: number | null;
    withinBudget: boolean | null;
    note: string;
  }>;
  missingCostSkus: string[];
}

interface InternalWorkflowBatch {
  batch: ReplenishmentBatchDto & { title?: string | null };
  rows: ReplenishmentDecisionRowDto[];
  moldingRun: WorkflowMoldingRunRecord | null;
  leaderConfig: LeaderReviewConfigDto;
  artifacts: WorkflowArtifactDto[];
  manualAdjustments: MoldingManualAdjustment[];
  syncProgress: WorkflowSyncProgressDto | null;
}

export class DemoWorkflowEngine {
  private readonly store: DemoEngineStore;
  private readonly batches = new Map<string, InternalWorkflowBatch>();
  private readonly artifactBytes = new Map<string, Uint8Array>();
  private batchCounter = 2;
  private moldingRulesLastSyncedAt: string | null = '2026-12-14T08:00:00.000Z';

  constructor(store: DemoEngineStore) {
    this.store = store;
    this.seedInitialBatches();
  }

  private buildInitialBitableMeta(batchCode: string, status: WorkflowBitableMetaDto['status']): WorkflowBitableMetaDto {
    const baseToken = `demo_base_${batchCode.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
    return {
      baseToken,
      baseUrl: `https://example.invalid/base/${baseToken}`,
      folderBlockId: `blk_${batchCode}`,
      folderName: `补货工作流-${batchCode}`,
      status,
      imageSyncStatus: 'done',
      lastPushedAt: '2026-12-14T08:15:00.000Z',
      lastPulledAt: '2026-12-14T08:20:00.000Z',
      lockedAt: status === 'locked' ? '2026-12-14T08:25:00.000Z' : null,
      tables: {
        decision: {
          key: 'decision',
          tableId: `sheet_dec_${batchCode}`,
          tableName: '01-补货决策表',
          url: `https://example.invalid/base/${baseToken}?table=decision`,
          rowCount: 36,
          lastSyncedAt: '2026-12-14T08:15:00.000Z',
          locked: status === 'locked',
        },
        molding: {
          key: 'molding',
          tableId: `sheet_mld_${batchCode}`,
          tableName: '02-注塑配码与手工调剂',
          url: `https://example.invalid/base/${baseToken}?table=molding`,
          rowCount: 18,
          lastSyncedAt: '2026-12-14T08:20:00.000Z',
          locked: status === 'locked',
        },
      },
    };
  }

  private buildDecisionRowsForBatch(batchId: string, orderDate: string): ReplenishmentDecisionRowDto[] {
    const fcr = this.store.snapshot.fourCountryReplenishment;
    const costBySku = new Map<string, number>();
    const imageBySku = new Map<string, string>();
    const craftBySku = new Map<string, WorkflowCraftType>();
    for (const item of this.store.snapshot.sheet.items) {
      const sku = String(item.cells.skuCode || '').toUpperCase();
      if (!sku) continue;
      costBySku.set(sku, Number(item.cells.cost || 45));
      imageBySku.set(sku, String(item.cells.image || ''));
      const rawCraft = String(item.cells.appReorderTypePmcCategory || '');
      craftBySku.set(sku, rawCraft.includes('冷') ? '冷粘' : '注塑');
    }

    const rows: ReplenishmentDecisionRowDto[] = [];
    let sortOrder = 1;
    // Select first ~16 styles across all 4 workflow countries with non-zero demand/stock to keep workflow responsive and comprehensive
    const sourceRows = (fcr?.rows ?? []).slice(0, 48);
    for (const fcrRow of sourceRows) {
      for (const cc of WORKFLOW_COUNTRY_ORDER) {
        const c = fcrRow.countries[cc];
        if (!c || c.tier === '淘汰' || c.realDaily <= 0) continue;
        const suggested = c.orderPlan.orders.reduce((s, o) => s + o.quantity, 0);
        if (suggested <= 0 && sortOrder % 3 !== 0) continue;
        const planQty = ceilTo20(Math.round(c.realDaily * 35));
        const action: DecisionAction = suggested > 0 ? '✔下单' : '×不下单';
        const finalQty = computeDecisionFinalQty(action, suggested, null, 'v10');
        rows.push({
          id: `${batchId}_row_${sortOrder}`,
          batchId,
          urgency: c.orderPlan.priority === 'P0必下' ? 1 : c.risk.warnings.length > 0 ? 2 : 3,
          spu: formatDisplayStyleCode(fcrRow.styleCode),
          color: fcrRow.color,
          size: fcrRow.size,
          skuImage: imageBySku.get(fcrRow.sku) ?? null,
          sku: formatDisplaySkuCode(fcrRow.sku),
          countryCode: cc,
          tier: c.tier,
          stylePosition: c.tier,
          craftType: craftBySku.get(fcrRow.sku) ?? '注塑',
          pmcCraft: craftBySku.get(fcrRow.sku) ?? '注塑',
          demandTrack: c.rhythmTrack ?? c.orderPlan.track,
          trackDiffPercent: c.targetTooLow ? -18 : 4,
          realDailySales: c.realDaily,
          localStock: c.localStock,
          inTransitStock: c.transitQuantity,
          allocatedProduction: fcrRow.production.allocated[cc] ?? 0,
          totalSupply: c.localStock + c.transitQuantity + (fcrRow.production.allocated[cc] ?? 0),
          stockoutDate: c.risk.firstStockoutDate,
          blankDays: c.risk.stockoutDays,
          coverageDays: c.risk.fullCoverageDays,
          planTrackDemand: planQty,
          targetTrackDemand: Math.round(planQty * 1.05),
          v10OrderQty: suggested,
          planTrackQty: planQty,
          stockoutLostSales: Math.round(c.risk.lostSales),
          grossDemand: suggested,
          poolDeduction: c.orderPlan.orders.reduce((s, o) => s + o.poolDeduction, 0),
          suggestedQty: suggested,
          currentLastStockoutPlan: c.risk.firstStockoutDate,
          currentLastStockoutTarget: c.risk.firstStockoutDate,
          postOrderSellUntilReal: c.boardMetrics?.sellUntilDate ?? '2027-04-20',
          postOrderSellUntilTarget: c.boardMetrics?.sellUntilDate ?? '2027-04-20',
          fullCycleEndDate: '2027-03-15',
          compareFullCycle: '持平',
          exceptionNote: c.risk.warnings.join(' / ') || null,
          otherNote: null,
          decisionAction: action,
          customQty: null,
          remark: c.orderPlan.priority === 'P0必下' ? '优先保供P0' : null,
          prevDecisionText: null,
          moldedTotalQty: null,
          rawSuggestedQty: suggested,
          finalQty,
          costYuan: costBySku.get(fcrRow.sku) ?? 46,
          imageUrl: imageBySku.get(fcrRow.sku) ?? null,
          isRemarkAddedRow: false,
          sourceOrderDate: orderDate,
          parsedRemark: parseDecisionRemark(c.orderPlan.priority === 'P0必下' ? '优先保供P0' : ''),
          remarkInstructionsApplied: true,
          sortOrder,
          moldingBackfillOrig: null,
        });
        sortOrder += 1;
        if (rows.length >= 64) break;
      }
      if (rows.length >= 64) break;
    }
    return rows;
  }

  private summarizeBatch(rows: readonly ReplenishmentDecisionRowDto[]): {
    summary: ReplenishmentBatchSummaryDto;
    validation: DecisionValidationSummary;
  } {
    const validation = validateDecisionRows(rows, { quantitySourceMode: 'v10' });
    const skuSet = new Set(rows.map((r) => r.sku));
    let totalSuggestedQty = 0;
    let totalFinalQty = 0;
    let totalEstimatedAmountYuan = 0;
    let moldedSkuSet = new Set<string>();
    let coldSkuSet = new Set<string>();
    let missingDecisionCount = 0;
    for (const row of rows) {
      totalSuggestedQty += row.suggestedQty;
      totalFinalQty += row.moldedTotalQty !== null ? row.moldedTotalQty : row.finalQty;
      const qtyForAmt = row.finalQty;
      totalEstimatedAmountYuan += qtyForAmt * (row.costYuan ?? 45);
      if (row.craftType === '注塑') moldedSkuSet.add(row.sku);
      else coldSkuSet.add(row.sku);
      if (row.suggestedQty > 0 && !row.decisionAction) missingDecisionCount += 1;
    }
    return {
      summary: {
        totalRows: rows.length,
        uniqueSkuCount: skuSet.size,
        totalSuggestedQty,
        totalFinalQty,
        moldedSkuCount: moldedSkuSet.size,
        coldCementSkuCount: coldSkuSet.size,
        missingDecisionCount,
        blockingErrorCount: validation.blockingCount,
        warningCount: validation.warningCount,
        totalEstimatedAmountYuan: Math.round(totalEstimatedAmountYuan),
      },
      validation,
    };
  }

  private computeBudgetPreview(
    rows: readonly ReplenishmentDecisionRowDto[],
    leaderConfig: LeaderReviewConfigDto,
  ): WorkflowBudgetPreview {
    let oldPairs = 0;
    let oldAmt = 0;
    const skuSet = new Set<string>();
    let p0Pairs = 0;
    let p0Amt = 0;
    const p0Skus = new Set<string>();
    const missingCostSet = new Set<string>();

    for (const r of rows) {
      skuSet.add(r.sku);
      const q = r.finalQty;
      const cost = r.costYuan ?? 45;
      if (r.costYuan === null) missingCostSet.add(r.sku);
      oldPairs += q;
      oldAmt += q * cost;
      if (r.urgency === 1) {
        p0Skus.add(r.sku);
        p0Pairs += q;
        p0Amt += q * cost;
      }
    }

    const newProducts = leaderConfig.newProducts ?? [];
    let firstOrderPairs = 0;
    let firstOrderAmt = 0;
    let newColorPairs = 0;
    let newColorAmt = 0;
    for (const np of newProducts) {
      const c = np.costYuan ?? 48;
      if (np.sourceType === '新加色') {
        newColorPairs += np.totalQty;
        newColorAmt += np.totalQty * c;
      } else {
        firstOrderPairs += np.totalQty;
        firstOrderAmt += np.totalQty * c;
      }
    }
    const npTotalPairs = firstOrderPairs + newColorPairs;
    const npTotalAmt = firstOrderAmt + newColorAmt;
    const totalPairs = oldPairs + npTotalPairs;
    const totalAmountYuan = Math.round(oldAmt + npTotalAmt);
    const budget = leaderConfig.budgetYuan;

    const makePlan = (
      key: WorkflowBudgetPreview['executablePlans'][number]['key'],
      label: string,
      pairs: number,
      amountYuan: number,
      note: string,
    ) => ({
      key,
      label,
      pairs,
      amountYuan: Math.round(amountYuan),
      diffFromBudgetYuan: budget !== null ? Math.round(budget - amountYuan) : null,
      withinBudget: budget !== null ? amountYuan <= budget : null,
      note,
    });

    return {
      budgetYuan: budget,
      p0CutoffDate: leaderConfig.p0CutoffDate,
      stockCutoffDate: leaderConfig.marchMidCutoffDate ?? '2027-03-15',
      stockCutoffLabel: '3月中旬备货截点',
      stockTailDays: leaderConfig.marchTailDays ?? 10,
      totalPairs,
      totalAmountYuan,
      avgCostYuan: totalPairs > 0 ? Number((totalAmountYuan / totalPairs).toFixed(2)) : 0,
      oldFull: { pairs: oldPairs, amountYuan: Math.round(oldAmt), skuCount: skuSet.size },
      oldMarchMid: { pairs: Math.round(oldPairs * 0.78), amountYuan: Math.round(oldAmt * 0.78), ratio: 0.78 },
      newProducts: {
        totalPairs: npTotalPairs,
        totalAmountYuan: Math.round(npTotalAmt),
        firstOrderPairs,
        firstOrderAmountYuan: Math.round(firstOrderAmt),
        newColorPairs,
        newColorAmountYuan: Math.round(newColorAmt),
      },
      combinedFull: {
        pairs: totalPairs,
        amountYuan: totalAmountYuan,
        gapYuan: budget !== null ? Math.round(budget - totalAmountYuan) : null,
      },
      combinedMarchMid: {
        pairs: Math.round(oldPairs * 0.78 + npTotalPairs),
        amountYuan: Math.round(oldAmt * 0.78 + npTotalAmt),
        gapYuan: budget !== null ? Math.round(budget - (oldAmt * 0.78 + npTotalAmt)) : null,
      },
      p0Summary: { skuCount: p0Skus.size, pairs: p0Pairs, amountYuan: Math.round(p0Amt) },
      executablePlans: [
        makePlan('p0_only', '方案 A · 仅保 P0 必下', p0Pairs, p0Amt, '严控现金流底线，只保断货风险款'),
        makePlan('p0_plus_new_color', '方案 B · P0 + 新加色', p0Pairs + newColorPairs, p0Amt + newColorAmt, '兼顾爆款新色扩展'),
        makePlan('p0_plus_all_new', '方案 C · P0 + 全量新品', p0Pairs + npTotalPairs, p0Amt + npTotalAmt, '全量铺新冲刺峰值'),
      ],
      missingCostSkus: [...missingCostSet],
    };
  }

  private executeMoldingForRows(
    batchId: string,
    rows: ReplenishmentDecisionRowDto[],
    version: number,
    selectedTopupSkus: string[],
    manualAdjustments: MoldingManualAdjustment[],
  ): WorkflowMoldingRunRecord {
    const skuDemandMap = new Map<string, MoldingDemandItem>();
    for (const r of rows) {
      if (r.finalQty <= 0) continue;
      const key = r.sku.toUpperCase();
      const existing = skuDemandMap.get(key) ?? {
        sku: r.sku,
        spu: r.spu,
        color: r.color,
        size: r.size,
        craftType: r.craftType,
        qty: 0,
        countries: [],
        qtyByCountry: {},
      };
      existing.qty += r.finalQty;
      if (!existing.countries?.includes(r.countryCode)) {
        existing.countries?.push(r.countryCode);
      }
      if (existing.qtyByCountry) {
        existing.qtyByCountry[r.countryCode] = (existing.qtyByCountry[r.countryCode] ?? 0) + r.finalQty;
      }
      skuDemandMap.set(key, existing);
    }

    const rules: MoldingRuleItem[] = this.store.moldingRules.map((mr: DemoMoldingRuleSeed) => ({
      sku: mr.sku,
      spu: mr.spu,
      color: mr.color,
      size: mr.size,
      category: mr.shoeCategory,
      factoryCaps: mr.factoryCaps,
      ruleText: mr.ruleText,
      craftType: mr.forceCraft ?? (mr.sheetCraftType.includes('冷') ? '冷粘' : '注塑'),
      mergeGroupKey: mr.mergeGroupKey,
    }));

    const moldingOutput = runInjectionMolding({
      demands: [...skuDemandMap.values()],
      rules,
      craftOverrides: DEFAULT_MOLDING_CRAFT_OVERRIDES,
      moldCapOverrides: DEFAULT_MOLD_CAP_OVERRIDES,
      fixedMoldRangeOverrides: DEFAULT_FIXED_MOLD_RANGE_OVERRIDES,
      selectedTopupSkus,
      manualAdjustments,
    });

    const moldedQtyBySku = new Map<string, number>();
    for (const detail of moldingOutput.details) {
      moldedQtyBySku.set(detail.sku.toUpperCase(), detail.orderQty20);
    }
    for (const r of rows) {
      const val = moldedQtyBySku.get(r.sku.toUpperCase());
      if (val !== undefined) r.moldedTotalQty = val;
    }

    return {
      ...moldingOutput,
      id: `mld_${batchId}_v${version}`,
      batchId,
      version,
      selectedTopupSkus,
      createdBy: 'ou_demo_admin_01',
      createdByName: 'Alex Chen',
      createdAt: new Date().toISOString(),
    };
  }

  private createArtifactRecord(
    batchId: string,
    stage: WorkflowArtifactStage,
    fileName: string,
    bytes: Uint8Array,
    existing: WorkflowArtifactDto[],
  ): WorkflowArtifactDto {
    for (const a of existing) {
      if (a.stage === stage) a.isLatest = false;
    }
    const id = `art_${batchId}_${stage}_${existing.length + 1}`;
    this.artifactBytes.set(id, bytes);
    const artifact: WorkflowArtifactDto = {
      id,
      batchId,
      stage,
      fileName,
      bucketId: 'demo-workflow-bucket',
      filePath: `replenishment-workflow/${batchId}/${fileName}`,
      signedUrl: `/api/replenishment-workflow/artifacts/${id}/download`,
      sizeBytes: bytes.byteLength,
      sha256: `sha256_len_${bytes.byteLength}`,
      isLatest: true,
      createdBy: 'ou_demo_admin_01',
      createdByName: 'Alex Chen',
      createdAt: new Date().toISOString(),
    };
    existing.unshift(artifact);
    return artifact;
  }

  private seedInitialBatches(): void {
    // 1. Active showcase batch (Stage 3 molding_done ready for inspection/export/adjust/leader review)
    const id1 = 'batch_261214_active';
    const orderDate1 = '2026-12-16';
    const rows1 = this.buildDecisionRowsForBatch(id1, orderDate1);
    const leaderConfig1: LeaderReviewConfigDto = {
      batchId: id1,
      budgetYuan: 680000,
      p0CutoffDate: '2027-01-15',
      marchMidCutoffDate: '2027-03-15',
      marchTailDays: 10,
      newColorStyles: ['AST101', 'AST105'],
      newProducts: [
        {
          id: 'np_seed_1',
          sku: 'AST125-01-38',
          spu: 'AST125',
          color: '经典黑',
          size: '38码',
          craftType: '注塑',
          sourceType: '新品首单',
          costYuan: 52,
          qtyByCountry: { TH: 120, PH: 80, ID: 60, MY: 40 },
          totalQty: 300,
          note: '春季飞织跑鞋新品首单',
        },
      ],
    };
    const moldingRun1 = this.executeMoldingForRows(id1, rows1, 1, [], []);
    const { summary: summary1 } = this.summarizeBatch(rows1);
    const batch1: InternalWorkflowBatch = {
      batch: {
        id: id1,
        batchCode: 'RW-20261216-01',
        title: '12月中旬四国常规补货与注塑配码演示批',
        orderDate: orderDate1,
        snapshotVersion: this.store.snapshot.manifest.version,
        snapshotDate: this.store.snapshot.manifest.snapshotDate,
        quantitySourceMode: 'v10',
        orderRoundMode: 'first_active_round',
        status: 'molding_done',
        prevBatchId: 'batch_261125_archived',
        budgetYuan: 680000,
        p0CutoffDate: '2027-01-15',
        approvalRequestId: null,
        summary: summary1,
        bitableMeta: this.buildInitialBitableMeta('RW2026121601', 'active'),
        bitablePrunedAt: null,
        archivedAt: null,
        archiveBucket: 'active',
        createdBy: 'ou_demo_admin_01',
        createdByName: 'Alex Chen',
        createdAt: '2026-12-14T08:05:00.000Z',
        updatedAt: '2026-12-14T08:20:00.000Z',
      },
      rows: rows1,
      moldingRun: moldingRun1,
      leaderConfig: leaderConfig1,
      artifacts: [],
      manualAdjustments: [],
      syncProgress: null,
    };
    this.batches.set(id1, batch1);

    // 2. Historical archived reference batch (Stage 6 archived)
    const id2 = 'batch_261125_archived';
    const orderDate2 = '2026-11-25';
    const rows2 = this.buildDecisionRowsForBatch(id2, orderDate2).slice(0, 24);
    const { summary: summary2 } = this.summarizeBatch(rows2);
    const batch2: InternalWorkflowBatch = {
      batch: {
        id: id2,
        batchCode: 'RW-20261125-01',
        title: '11月下旬已定稿归档历史补货批',
        orderDate: orderDate2,
        snapshotVersion: 'opsgrid-2026-12-01-v1@seed',
        snapshotDate: '2026-12-01',
        quantitySourceMode: 'v10',
        orderRoundMode: 'first_active_round',
        status: 'archived',
        prevBatchId: null,
        budgetYuan: 520000,
        p0CutoffDate: '2026-12-25',
        approvalRequestId: null,
        summary: summary2,
        bitableMeta: this.buildInitialBitableMeta('RW2026112501', 'locked'),
        bitablePrunedAt: null,
        archivedAt: '2026-11-26T10:30:00.000Z',
        archiveBucket: 'active',
        createdBy: 'ou_demo_admin_01',
        createdByName: 'Alex Chen',
        createdAt: '2026-11-25T08:00:00.000Z',
        updatedAt: '2026-11-26T10:30:00.000Z',
      },
      rows: rows2,
      moldingRun: null,
      leaderConfig: {
        batchId: id2,
        budgetYuan: 520000,
        p0CutoffDate: '2026-12-25',
        newProducts: [],
      },
      artifacts: [],
      manualAdjustments: [],
      syncProgress: null,
    };
    this.batches.set(id2, batch2);
  }

  listBatches(limit = 50) {
    return [...this.batches.values()]
      .sort((a, b) => b.batch.createdAt.localeCompare(a.batch.createdAt))
      .slice(0, limit)
      .map((b) => b.batch);
  }

  createBatch(input: {
    orderDate?: string;
    title?: string;
    orderRoundMode?: OrderRoundMode;
    prevBatchId?: string | null;
    p0CutoffDate?: string;
  }) {
    this.batchCounter += 1;
    const orderDate = input.orderDate || '2026-12-25';
    const compact = orderDate.replace(/[^0-9]/g, '');
    const id = `batch_${compact}_${this.batchCounter}`;
    const batchCode = `RW-${compact}-${String(this.batchCounter).padStart(2, '0')}`;
    const nowIso = new Date().toISOString();
    const rows = this.buildDecisionRowsForBatch(id, orderDate);
    const { summary } = this.summarizeBatch(rows);

    const record: InternalWorkflowBatch = {
      batch: {
        id,
        batchCode,
        title: input.title || `${orderDate} 周期补货决策批次`,
        orderDate,
        snapshotVersion: this.store.snapshot.manifest.version,
        snapshotDate: this.store.snapshot.manifest.snapshotDate,
        quantitySourceMode: 'v10',
        orderRoundMode: input.orderRoundMode || 'first_active_round',
        status: 'draft',
        prevBatchId: input.prevBatchId ?? null,
        budgetYuan: 650000,
        p0CutoffDate: input.p0CutoffDate || '2027-01-20',
        approvalRequestId: null,
        summary,
        bitableMeta: null,
        bitablePrunedAt: null,
        archivedAt: null,
        archiveBucket: 'active',
        createdBy: 'ou_demo_admin_01',
        createdByName: 'Alex Chen',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      rows,
      moldingRun: null,
      leaderConfig: {
        batchId: id,
        budgetYuan: 650000,
        p0CutoffDate: input.p0CutoffDate || '2027-01-20',
        marchMidCutoffDate: '2027-03-15',
        marchTailDays: 10,
        newProducts: [],
      },
      artifacts: [],
      manualAdjustments: [],
      syncProgress: null,
    };
    this.batches.set(id, record);
    return { batch: record.batch, summary };
  }

  getBatchDetail(batchId: string) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const { validation } = this.summarizeBatch(rec.rows);
    return {
      batch: rec.batch,
      rows: rec.rows,
      validation,
      moldingRun: rec.moldingRun,
      leaderConfig: rec.leaderConfig,
      artifacts: rec.artifacts,
      budgetPreview: this.computeBudgetPreview(rec.rows, rec.leaderConfig),
    };
  }

  exportDecisionExcel(batchId: string, mode: 'initial' | 'latest' = 'initial') {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const headers = DECISION_SHEET_COLUMNS.map((c) => c.label);
    const dataRows = rec.rows.map((row) =>
      DECISION_SHEET_COLUMNS.map((col) => {
        if (col.key === 'skuImage') {
          return `https://assets.example.invalid/shoes/${encodeURIComponent(row.spu)}/${encodeURIComponent(row.sku)}.png`;
        }
        const val = (row as unknown as Record<string, unknown>)[col.key];
        if (col.key === 'countryCode') {
          return COUNTRY_DISPLAY_NAME[row.countryCode] ?? row.countryCode;
        }
        return val === null || val === undefined ? '' : (val as string | number);
      }),
    );
    const bytes = buildXlsxWorkbookUint8([{ name: '补货清单', headers, rows: dataRows }]);
    const namingStage = rec.batch.status === 'archived' || rec.batch.status === 'leader_ready' ? 'final' : 'pending';
    const fileName = buildWorkflowExportFileName(
      mode === 'latest' ? 'decision_ao' : 'decision',
      rec.batch.orderDate,
      namingStage,
    );
    const stage: WorkflowArtifactStage = mode === 'latest' ? 'decision_ao' : 'decision_v1';
    this.createArtifactRecord(batchId, stage, fileName, bytes, rec.artifacts);
    if (rec.batch.status === 'draft') {
      rec.batch.status = 'round1_exported';
      rec.batch.updatedAt = new Date().toISOString();
    }
    return { fileName, bytes };
  }

  uploadDecisionExcel(batchId: string, body: { fileBase64?: string; fileName?: string }): DecisionUploadParseResult | null {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const parsedRows = body.fileBase64 ? parseXlsxFirstSheetRecords(body.fileBase64) : [];
    const diffs: DecisionUploadDiffItem[] = [];
    for (const raw of parsedRows) {
      const skuKey = formatDisplaySkuCode(String(raw.SKU || raw.sku || '').trim()).toUpperCase();
      if (!skuKey) continue;
      const target = rec.rows.find((r) => r.sku.toUpperCase() === skuKey);
      if (!target) continue;
      const nextAction = (String(raw['确认'] || target.decisionAction).trim() || target.decisionAction) as DecisionAction;
      const nextCustomRaw = raw['自填数量'];
      const nextCustom = nextCustomRaw !== '' && nextCustomRaw !== undefined ? Number(nextCustomRaw) : target.customQty;
      const nextRemark = raw['备注'] !== undefined ? String(raw['备注']) : target.remark;
      const nextFinal = computeDecisionFinalQty(nextAction, target.suggestedQty, nextCustom, 'v10');
      if (nextAction !== target.decisionAction || nextFinal !== target.finalQty || nextRemark !== target.remark) {
        diffs.push({
          sku: target.sku,
          countryCode: target.countryCode,
          prevAction: target.decisionAction,
          nextAction,
          prevFinalQty: target.finalQty,
          nextFinalQty: nextFinal,
          prevRemark: target.remark,
          nextRemark: nextRemark ?? null,
        });
        target.decisionAction = nextAction;
        target.customQty = nextCustom;
        target.finalQty = nextFinal;
        target.remark = nextRemark ?? null;
      }
    }
    if (['draft', 'round1_exported'].includes(rec.batch.status)) {
      rec.batch.status = 'round1_uploaded';
    }
    const { summary, validation } = this.summarizeBatch(rec.rows);
    rec.batch.summary = summary;
    rec.batch.updatedAt = new Date().toISOString();
    return {
      totalParsedRows: parsedRows.length,
      matchedRows: rec.rows.length,
      updatedRowCount: diffs.length,
      addedRemarkRowCount: 0,
      unmatchedRows: [],
      remarkChanges: [],
      diffs,
      validation,
      rows: rec.rows,
    };
  }

  patchBatchRows(
    batchId: string,
    updates: Array<{
      id?: string;
      sku: string;
      countryCode: WorkflowCountryCode;
      decisionAction?: DecisionAction;
      customQty?: number | null;
      remark?: string | null;
      remarkInstructionsApplied?: boolean;
    }>,
    roundAllTo20 = false,
  ) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    for (const u of updates) {
      const target =
        (u.id && rec.rows.find((r) => r.id === u.id)) ||
        rec.rows.find(
          (r) =>
            r.sku.toUpperCase() === formatDisplaySkuCode(u.sku).toUpperCase() &&
            r.countryCode === u.countryCode,
        );
      if (!target) continue;
      if (u.decisionAction !== undefined) target.decisionAction = u.decisionAction;
      if (u.customQty !== undefined) target.customQty = u.customQty;
      if (u.remark !== undefined) {
        target.remark = u.remark;
        target.parsedRemark = parseDecisionRemark(u.remark ?? '');
      }
      if (u.remarkInstructionsApplied !== undefined) {
        target.remarkInstructionsApplied = u.remarkInstructionsApplied;
      }
      target.finalQty = computeDecisionFinalQty(target.decisionAction, target.suggestedQty, target.customQty, 'v10');
      if (roundAllTo20 && target.finalQty > 0) {
        target.finalQty = ceilTo20(target.finalQty);
      }
    }
    if (roundAllTo20) {
      for (const row of rec.rows) {
        if (row.finalQty > 0) row.finalQty = ceilTo20(row.finalQty);
      }
    }
    const { summary, validation } = this.summarizeBatch(rec.rows);
    rec.batch.summary = summary;
    rec.batch.updatedAt = new Date().toISOString();
    return { rows: rec.rows, validation, summary };
  }

  applyRemarkInstructions(batchId: string, mode: 'apply_all' | 'ignore_all') {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    for (const r of rec.rows) {
      r.remarkInstructionsApplied = mode === 'apply_all' || r.remarkInstructionsApplied;
      if (mode === 'ignore_all') r.remarkInstructionsApplied = true;
    }
    const { summary, validation } = this.summarizeBatch(rec.rows);
    rec.batch.summary = summary;
    rec.batch.updatedAt = new Date().toISOString();
    return { rows: rec.rows, validation, summary };
  }

  advanceToMolding(batchId: string) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    if (['draft', 'round1_exported'].includes(rec.batch.status)) {
      rec.batch.status = 'round1_uploaded';
      rec.batch.updatedAt = new Date().toISOString();
    }
    return { batch: rec.batch };
  }

  listMoldingRules(search?: string) {
    const q = (search || '').trim().toLowerCase();
    const rules = this.store.moldingRules.filter(
      (r) =>
        !q ||
        `${r.sku} ${r.spu} ${r.displaySpu} ${r.color} ${r.supplierName} ${r.ruleText}`.toLowerCase().includes(q),
    );
    return { rules, total: rules.length, lastSyncedAt: this.moldingRulesLastSyncedAt };
  }

  downloadMoldingRulesTemplate() {
    const headers = ['SKU', 'SPU', '颜色', '尺码', '工厂', '最大模位', '规则说明', '工艺', '品类'];
    const rows = this.store.moldingRules.slice(0, 20).map((r) => [
      formatDisplaySkuCode(r.sku),
      r.displaySpu,
      r.color,
      r.size,
      r.supplierName,
      Object.values(r.factoryCaps)[0] ?? '',
      r.ruleText,
      r.sheetCraftType,
      r.shoeCategory,
    ]);
    return buildXlsxWorkbookUint8([{ name: '注塑配码规则模板', headers, rows }]);
  }

  syncMoldingRulesFromBitable() {
    this.moldingRulesLastSyncedAt = new Date().toISOString();
    return {
      synced: true,
      count: this.store.moldingRules.length,
      rules: this.store.moldingRules,
      message: `已同步 ${this.store.moldingRules.length} 条脱敏示教配码规则（https://example.invalid/sheets/molding-rules）`,
    };
  }

  uploadMoldingRulesExcel(body: { fileBase64?: string }) {
    const parsed = body.fileBase64 ? parseXlsxFirstSheetRecords(body.fileBase64) : [];
    return {
      synced: true as const,
      count: parsed.length || this.store.moldingRules.length,
      rules: this.store.moldingRules,
    };
  }

  updateMoldingRule(ruleId: string, patch: Partial<DemoMoldingRuleSeed>) {
    const target = this.store.moldingRules.find((r) => r.id === ruleId);
    if (!target) return null;
    if (patch.mergeGroupKey !== undefined) target.mergeGroupKey = patch.mergeGroupKey;
    if (patch.factoryMode !== undefined) target.factoryMode = patch.factoryMode;
    if (patch.forceCraft !== undefined) target.forceCraft = patch.forceCraft;
    if (patch.fixedMoldRange !== undefined) target.fixedMoldRange = patch.fixedMoldRange;
    target.updatedAt = new Date().toISOString();
    return { rule: target };
  }

  runMolding(batchId: string, selectedTopupSkus: string[] = []) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const nextVersion = (rec.moldingRun?.version ?? 0) + 1;
    const run = this.executeMoldingForRows(batchId, rec.rows, nextVersion, selectedTopupSkus, rec.manualAdjustments);
    rec.moldingRun = run;
    rec.batch.status = 'molding_done';
    const { summary } = this.summarizeBatch(rec.rows);
    rec.batch.summary = summary;
    rec.batch.updatedAt = new Date().toISOString();
    return { batch: rec.batch, moldingRun: run, rows: rec.rows };
  }

  exportMoldingExcel(batchId: string) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const run = rec.moldingRun ?? this.executeMoldingForRows(batchId, rec.rows, 1, [], []);
    const bytes = buildXlsxWorkbookUint8([
      {
        name: '1-成组求解汇总',
        headers: ['并组键', '款号', '工厂', '模数', '轮次', '产能双数', '需求双数', '超欠差'],
        rows: run.summary.map((g) => [
          g.groupKey,
          formatDisplayStyleCode(g.spu),
          g.factory,
          g.moldCount,
          g.rounds,
          g.output,
          g.demand,
          g.diff,
        ]),
      },
      {
        name: '2-SKU最终下单明细',
        headers: ['SKU', '款号', '颜色', '尺码', 'Factories', '原需求', '配码取整(20)', '调剂差'],
        rows: run.details.map((d) => [
          formatDisplaySkuCode(d.sku),
          formatDisplayStyleCode(d.spu),
          d.color,
          d.size,
          d.factories,
          d.demand,
          d.orderQty20,
          d.diff,
        ]),
      },
      {
        name: '3-未匹配规则',
        headers: ['SKU', '原因'],
        rows: run.unmatched.map((u) => [u.sku, u.reason]),
      },
      {
        name: '4-规则与工艺备注',
        headers: ['键值', '说明'],
        rows: run.ruleNotes.map((n) => [n.key, n.description]),
      },
      {
        name: '5-拉码日志',
        headers: ['款号', 'SKU', '原因'],
        rows: run.pullLogs.map((l) => [l.spu, l.sku, l.reason]),
      },
      {
        name: '6-超产调剂记录',
        headers: ['款号', '原SKU', '调出', '说明'],
        rows: run.rebalanceLogs.map((rb) => [rb.spu, rb.fromSku ?? '', rb.transferQty ?? 0, rb.reason]),
      },
      {
        name: '7-补欠产候选',
        headers: ['SKU', '欠产双数', '推荐模数'],
        rows: run.topupCandidates.map((tc) => [tc.sku, tc.gap, tc.recommendedMolds]),
      },
    ]);
    const namingStage = rec.batch.status === 'archived' || rec.batch.status === 'leader_ready' ? 'final' : 'pending';
    const fileName = buildWorkflowExportFileName('molding', rec.batch.orderDate, namingStage);
    this.createArtifactRecord(batchId, 'molding_v1', fileName, bytes, rec.artifacts);
    return { fileName, bytes };
  }

  patchMoldingAdjustments(batchId: string, adjustments: MoldingManualAdjustment[]) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    rec.manualAdjustments = adjustments;
    const nextVersion = (rec.moldingRun?.version ?? 0) + 1;
    const run = this.executeMoldingForRows(
      batchId,
      rec.rows,
      nextVersion,
      rec.moldingRun?.selectedTopupSkus ?? [],
      adjustments,
    );
    rec.moldingRun = run;
    rec.batch.status = 'round2_confirmed';
    const { summary } = this.summarizeBatch(rec.rows);
    rec.batch.summary = summary;
    rec.batch.updatedAt = new Date().toISOString();
    const bitableSync: WorkflowBitableSyncResultDto = {
      status: 'synced',
      message: `已应用 ${adjustments.length} 条二轮手工调剂并同步工作流明细`,
    };
    return { batch: rec.batch, moldingRun: run, rows: rec.rows, bitableSync };
  }

  uploadMoldingAdjustmentsExcel(batchId: string, body: { fileBase64?: string; fileName?: string }) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const parsed = body.fileBase64 ? parseXlsxFirstSheetRecords(body.fileBase64) : [];
    const adjustments: MoldingManualAdjustment[] = parsed
      .map((r) => ({
        sku: String(r.SKU || r.sku || '').trim(),
        finalOrderQty20: ceilTo20(Number(r['配码取整(20)'] || r['最终下单量'] || r.finalOrderQty20 || 0)),
        reason: String(r['调剂原因'] || r.reason || 'Excel手工二轮上传'),
      }))
      .filter((a) => Boolean(a.sku));
    const patched = this.patchMoldingAdjustments(batchId, adjustments);
    if (!patched) return null;
    const bytes = this.exportMoldingExcel(batchId)?.bytes ?? new Uint8Array(0);
    const artifact = this.createArtifactRecord(
      batchId,
      'molding_adjustments_upload',
      body.fileName || 'molding-adjustments.xlsx',
      bytes,
      rec.artifacts,
    );
    const uploadSummary: MoldingAdjustmentUploadSummary = {
      sourceFormat: 'decision_ao',
      sourceFormatLabel: '回填AO决策表',
      parsedSheetNames: ['补货清单'],
      totalParsedRows: parsed.length,
      matchedSkuCount: adjustments.length,
      appliedAdjustmentCount: adjustments.length,
      changedCount: adjustments.length,
      removedCount: 0,
      roundedTo20Count: adjustments.length,
      changes: [],
      unmatchedRows: [],
    };
    return { ...patched, uploadSummary, artifact };
  }

  exportSkuSummaryExcel(batchId: string) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const bySku = new Map<string, ReplenishmentDecisionRowDto[]>();
    for (const r of rec.rows) {
      const list = bySku.get(r.sku) ?? [];
      list.push(r);
      bySku.set(r.sku, list);
    }
    const headers = ['SKU', '款号', '颜色', '尺码', '工艺', '建议合计', '确认合计', '配码最终量', '预估成本(元)', '备注'];
    const rows = [...bySku.entries()].map(([sku, grp]) => {
      const first = grp[0];
      const sugg = grp.reduce((s, r) => s + r.suggestedQty, 0);
      const fin = grp.reduce((s, r) => s + r.finalQty, 0);
      const molded = first.moldedTotalQty ?? fin;
      const cost = first.costYuan ?? 45;
      return [
        sku,
        first.spu,
        first.color,
        first.size,
        first.craftType,
        sugg,
        fin,
        molded,
        Math.round(molded * cost),
        grp.map((g) => stripRemarkTraceLines(g.remark)).filter(Boolean).join('；'),
      ];
    });
    const bytes = buildXlsxWorkbookUint8([{ name: 'SKU补货汇总表', headers, rows }]);
    const namingStage = rec.batch.status === 'archived' || rec.batch.status === 'leader_ready' ? 'final' : 'pending';
    const fileName = buildWorkflowExportFileName('sku_summary', rec.batch.orderDate, namingStage);
    this.createArtifactRecord(batchId, 'sku_summary', fileName, bytes, rec.artifacts);
    return { fileName, bytes };
  }

  uploadNewProductsExcel(batchId: string, body: { fileBase64?: string }) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const parsed = body.fileBase64 ? parseXlsxFirstSheetRecords(body.fileBase64) : [];
    const items: NewProductItemDto[] = parsed
      .map((r, i) => {
        const th = Number(r['泰国'] || r.TH || 80);
        const ph = Number(r['菲律宾'] || r.PH || 60);
        const id = Number(r['印尼'] || r.ID || 40);
        const my = Number(r['马来西亚'] || r.MY || 20);
        const totalQty = th + ph + id + my;
        return {
          id: `np_up_${i + 1}`,
          sku: String(r.SKU || `AST126-01-${36 + (i % 4)}`),
          spu: String(r['款号'] || 'AST126'),
          color: String(r['颜色'] || '经典黑'),
          size: String(r['尺码'] || '38码'),
          craftType: String(r['工艺'] || '注塑'),
          sourceType: '新品首单' as const,
          costYuan: Number(r['成本'] || 48),
          qtyByCountry: { TH: th, PH: ph, ID: id, MY: my },
          totalQty,
          note: String(r['备注'] || '表格导入新品'),
        };
      })
      .filter((n) => Boolean(n.sku));
    if (items.length > 0) {
      rec.leaderConfig.newProducts = [...(rec.leaderConfig.newProducts ?? []), ...items];
    }
    const budgetPreview = this.computeBudgetPreview(rec.rows, rec.leaderConfig);
    return {
      newProducts: rec.leaderConfig.newProducts ?? [],
      leaderConfig: rec.leaderConfig,
      budgetPreview,
      missingCostSkus: budgetPreview.missingCostSkus,
    };
  }

  patchLeaderConfig(batchId: string, body: Partial<LeaderReviewConfigDto>) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    rec.leaderConfig = { ...rec.leaderConfig, ...body, batchId };
    if (body.budgetYuan !== undefined) rec.batch.budgetYuan = body.budgetYuan;
    if (body.p0CutoffDate !== undefined) rec.batch.p0CutoffDate = body.p0CutoffDate;
    rec.batch.updatedAt = new Date().toISOString();
    const budgetPreview = this.computeBudgetPreview(rec.rows, rec.leaderConfig);
    return {
      batch: rec.batch,
      leaderConfig: rec.leaderConfig,
      budgetPreview,
      missingCostSkus: budgetPreview.missingCostSkus,
    };
  }

  generateLeaderReview(batchId: string, submitApproval = false) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const budgetPreview = this.computeBudgetPreview(rec.rows, rec.leaderConfig);
    const bytes = buildXlsxWorkbookUint8([
      {
        name: '1-预算与可行方案对比',
        headers: ['方案', '采买双数', '金额(元)', '预算差额(元)', '预算内', '说明'],
        rows: budgetPreview.executablePlans.map((p) => [
          p.label,
          p.pairs,
          p.amountYuan,
          p.diffFromBudgetYuan ?? '不限',
          p.withinBudget === null ? '—' : p.withinBudget ? '达标' : '超预算',
          p.note,
        ]),
      },
      {
        name: '2-老款P0与全周期明细',
        headers: ['SKU', '国家', '紧急度', '最终数量', '单价(元)', '金额(元)'],
        rows: rec.rows.map((r) => [
          r.sku,
          COUNTRY_DISPLAY_NAME[r.countryCode],
          r.urgency === 1 ? 'P0必下' : '常规',
          r.finalQty,
          r.costYuan ?? 45,
          Math.round(r.finalQty * (r.costYuan ?? 45)),
        ]),
      },
      {
        name: '3-新品需求',
        headers: ['SKU', '款号', '颜色', '尺码', '工艺', '合计双数'],
        rows: (rec.leaderConfig.newProducts ?? []).map((n) => [n.sku, n.spu, n.color, n.size, String(n.craftType), n.totalQty]),
      },
    ]);
    const fileName = buildWorkflowExportFileName('leader_review', rec.batch.orderDate, 'pending');
    const artifact = this.createArtifactRecord(batchId, 'leader_review', fileName, bytes, rec.artifacts);
    rec.batch.status = 'leader_ready';
    if (submitApproval) {
      const apr = this.store.createApprovalRequest({
        workflowId: 'wf_leader_budget',
        title: `${rec.batch.batchCode} 领导审核版采购审批 (${budgetPreview.totalPairs} 双 / ¥${budgetPreview.totalAmountYuan})`,
        formData: {
          batchCode: rec.batch.batchCode,
          amountYuan: budgetPreview.totalAmountYuan,
        },
      });
      rec.batch.approvalRequestId = apr.id;
    }
    rec.batch.updatedAt = new Date().toISOString();
    return {
      batch: rec.batch,
      artifact,
      missingCostSkus: budgetPreview.missingCostSkus,
      budgetPreview,
    };
  }

  exportLeaderReviewExcel(batchId: string) {
    const res = this.generateLeaderReview(batchId, false);
    if (!res) return null;
    const bytes = this.artifactBytes.get(res.artifact.id) ?? new Uint8Array(0);
    return { fileName: res.artifact.fileName, bytes };
  }

  archiveBatch(batchId: string) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const nowIso = new Date().toISOString();
    rec.batch.status = 'archived';
    rec.batch.archivedAt = nowIso;
    if (rec.batch.bitableMeta) {
      rec.batch.bitableMeta.status = 'locked';
      rec.batch.bitableMeta.lockedAt = nowIso;
      for (const t of Object.values(rec.batch.bitableMeta.tables)) {
        if (t) t.locked = true;
      }
    }
    const indexBytes = buildXlsxWorkbookUint8([
      {
        name: '定稿归档清单',
        headers: ['制品阶段', '文件名', '大小(Bytes)', '生成时间'],
        rows: rec.artifacts.map((a) => [a.stage, a.fileName, a.sizeBytes, a.createdAt]),
      },
    ]);
    this.createArtifactRecord(
      batchId,
      'archive_bundle',
      `归档索引_${rec.batch.batchCode}.xlsx`,
      indexBytes,
      rec.artifacts,
    );
    rec.batch.updatedAt = nowIso;
    return { batch: rec.batch, artifacts: rec.artifacts };
  }

  downloadArtifact(artifactId: string): { fileName: string; bytes: Uint8Array } | null {
    const bytes = this.artifactBytes.get(artifactId);
    if (!bytes) return null;
    for (const rec of this.batches.values()) {
      const found = rec.artifacts.find((a) => a.id === artifactId);
      if (found) return { fileName: found.fileName, bytes };
    }
    return { fileName: `${artifactId}.xlsx`, bytes };
  }

  // ---------------------------------------------------------------------------
  // Simulated Bitable Sync Operations (Zero External SaaS Leakage)
  // ---------------------------------------------------------------------------

  publishDecisionBitable(batchId: string) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const meta = rec.batch.bitableMeta ?? this.buildInitialBitableMeta(rec.batch.batchCode, 'active');
    const nowIso = new Date().toISOString();
    meta.lastPushedAt = nowIso;
    const table = {
      key: 'decision' as const,
      tableId: `sheet_dec_${rec.batch.batchCode}`,
      tableName: '01-补货决策表',
      url: `${meta.baseUrl}?table=decision`,
      rowCount: rec.rows.length,
      lastSyncedAt: nowIso,
      locked: false,
    };
    meta.tables.decision = table;
    rec.batch.bitableMeta = meta;
    if (rec.batch.status === 'draft') rec.batch.status = 'round1_exported';
    rec.batch.updatedAt = nowIso;
    return { batch: rec.batch, bitableMeta: meta, table };
  }

  pullDecisionBitable(batchId: string) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const nowIso = new Date().toISOString();
    if (!rec.batch.bitableMeta) {
      rec.batch.bitableMeta = this.buildInitialBitableMeta(rec.batch.batchCode, 'active');
    }
    rec.batch.bitableMeta.lastPulledAt = nowIso;
    if (['draft', 'round1_exported'].includes(rec.batch.status)) {
      rec.batch.status = 'round1_uploaded';
    }
    const { summary, validation } = this.summarizeBatch(rec.rows);
    rec.batch.summary = summary;
    rec.batch.updatedAt = nowIso;
    return {
      matchedCount: rec.rows.length,
      changedCount: 0,
      addedRemarkRowCount: 0,
      diffs: [],
      remarkChanges: [],
      unmatchedRows: [],
      validation,
      batch: rec.batch,
      bitableMeta: rec.batch.bitableMeta,
    };
  }

  pullMoldingAdjustmentsBitable(batchId: string) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const run = rec.moldingRun ?? this.executeMoldingForRows(batchId, rec.rows, 1, [], rec.manualAdjustments);
    rec.moldingRun = run;
    rec.batch.status = 'round2_confirmed';
    rec.batch.updatedAt = new Date().toISOString();
    return {
      batch: rec.batch,
      moldingRun: run,
      rows: rec.rows,
      changedCount: 0,
      matchedRecordCount: rec.rows.length,
      bitableSync: { status: 'synced' as const, message: '已完成多维表二轮调整直连回拉' },
    };
  }

  publishMoldingSummaryBitable(batchId: string) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const meta = rec.batch.bitableMeta ?? this.buildInitialBitableMeta(rec.batch.batchCode, 'active');
    const nowIso = new Date().toISOString();
    meta.lastPushedAt = nowIso;
    meta.tables.sku_summary = {
      key: 'sku_summary',
      tableId: `sheet_sum_${rec.batch.batchCode}`,
      tableName: '03-SKU补货汇总表',
      url: `${meta.baseUrl}?table=sku_summary`,
      rowCount: rec.moldingRun?.details.length ?? rec.rows.length,
      lastSyncedAt: nowIso,
      locked: false,
    };
    rec.batch.bitableMeta = meta;
    rec.batch.updatedAt = nowIso;
    return { batch: rec.batch, bitableMeta: meta };
  }

  publishLeaderReviewBitable(
    batchId: string,
    options?: { autoArchive?: boolean; submitApproval?: boolean },
  ) {
    const generated = this.generateLeaderReview(batchId, Boolean(options?.submitApproval));
    if (!generated) return null;
    const rec = this.batches.get(batchId)!;
    const meta = rec.batch.bitableMeta ?? this.buildInitialBitableMeta(rec.batch.batchCode, 'active');
    const nowIso = new Date().toISOString();
    meta.tables.leader_detail = {
      key: 'leader_detail',
      tableId: `sheet_ld_${rec.batch.batchCode}`,
      tableName: '04-领导审核总表',
      url: `${meta.baseUrl}?table=leader_detail`,
      rowCount: rec.rows.length,
      lastSyncedAt: nowIso,
      locked: Boolean(options?.autoArchive),
    };
    meta.tables.leader_budget = {
      key: 'leader_budget',
      tableId: `sheet_lb_${rec.batch.batchCode}`,
      tableName: '05-预算可行方案表',
      url: `${meta.baseUrl}?table=leader_budget`,
      rowCount: generated.budgetPreview.executablePlans.length,
      lastSyncedAt: nowIso,
      locked: Boolean(options?.autoArchive),
    };
    rec.batch.bitableMeta = meta;
    let autoArchived = false;
    if (options?.autoArchive) {
      this.archiveBatch(batchId);
      autoArchived = true;
    }
    return {
      batch: rec.batch,
      bitableMeta: rec.batch.bitableMeta!,
      missingCostSkus: generated.missingCostSkus,
      budgetPreview: generated.budgetPreview,
      autoArchived,
      archiveExcelQueued: false,
    };
  }

  getSyncProgress(batchId: string): WorkflowSyncProgressDto | null {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    const nowIso = new Date().toISOString();
    return rec.syncProgress ?? {
      taskId: `sync_${batchId}`,
      kind: 'publish_decision',
      state: 'done',
      percent: 100,
      currentStepLabel: '已完成多维表与制品同步',
      detail: '演示工作流实时同步完成',
      startedAt: nowIso,
      updatedAt: nowIso,
      finishedAt: nowIso,
      steps: [
        { key: 'validate', label: '校验决策数据', status: 'done' },
        { key: 'sync', label: '更新云端工作表视图', status: 'done' },
      ],
    };
  }

  retryArchiveExcels(batchId: string) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    this.exportDecisionExcel(batchId, 'latest');
    return { batch: rec.batch, started: true };
  }

  deleteBatch(batchId: string, confirmArchived = false) {
    const rec = this.batches.get(batchId);
    if (!rec) return null;
    if (rec.batch.status === 'archived' && !confirmArchived) {
      return { blockedArchived: true as const };
    }
    this.batches.delete(batchId);
    return {
      blockedArchived: false as const,
      deleted: true as const,
      batchId,
      batchCode: rec.batch.batchCode,
      bitableCleaned: true,
    };
  }
}
