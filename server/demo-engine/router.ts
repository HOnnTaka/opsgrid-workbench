/**
 * Unified Pure-TypeScript Isomorphic API Router (`dispatchDemoApi`).
 * Shared identically by Express 5 (`server/index.ts`) and browser static fallback
 * (`axiosForBackend` in `@client`). Zero Node-only imports (`fs`, `zlib`, `crypto`, `express`).
 */

import {
  DEFAULT_OFFICIAL_SIZE_CURVES,
  type CountrySizeCurvePreset,
} from '@shared/size-curve-constants';
import type {
  CreateInventoryApprovalRequestInput,
  InventoryApprovalWorkflow,
  SubmitInventoryConfigChangeInput,
  SyncScheduleConfig,
  UpdateInventoryApprovalWorkflowInput,
} from '@shared/api.interface';
import {
  maskWebhookUrl,
  stableCanonicalJson,
  type SaveFeishuRobotInput,
} from '@shared/inventory-notifications';
import type { MaintenanceDomain } from '@shared/maintenance-batch';
import type {
  MoldingFactoryStrategy,
  MoldingManualAdjustment,
} from '@shared/injection-molding';
import type {
  AddRoleMembersInput,
  RemoveRoleMemberInput,
} from '@shared/inventory-access';
import type {
  DecisionAction,
  LeaderReviewConfigDto,
  OrderRoundMode,
  WorkflowCountryCode,
  WorkflowCraftType,
} from '@shared/replenishment-workflow';
import type { DeliveryTrackingQuery } from '@shared/delivery-tracking-query';
import {
  renderShoeThumbnailPng,
} from './png-shoe-generator';
import { DemoEngineStore, type InjectFaultMode, type PushConfigRecord } from './store';
import { DemoWorkflowEngine } from './workflow-engine';

export interface DemoApiRequest {
  method: string;
  url: string;
  params?: Record<string, unknown>;
  data?: unknown;
  headers?: Record<string, string>;
  responseType?: 'json' | 'blob' | 'arraybuffer' | 'text';
}

export interface DemoApiResponse {
  status: number;
  headers: Record<string, string>;
  data: unknown;
}

const XLSX_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function jsonRes(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): DemoApiResponse {
  return {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
    data,
  };
}

function pngRes(bytes: Uint8Array, extraHeaders: Record<string, string> = {}): DemoApiResponse {
  return {
    status: 200,
    headers: {
      'content-type': 'image/png',
      'cache-control': 'public, max-age=31536000, immutable',
      ...extraHeaders,
    },
    data: bytes,
  };
}

function xlsxRes(fileName: string, bytes: Uint8Array): DemoApiResponse {
  return {
    status: 200,
    headers: {
      'content-type': XLSX_MIME,
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
    data: bytes,
  };
}

function normalizeApiUrl(rawUrl: string, extraParams?: Record<string, unknown>): {
  path: string;
  query: Record<string, string>;
} {
  const input = String(rawUrl || '/');
  const qIndex = input.indexOf('?');
  const rawPath = qIndex >= 0 ? input.slice(0, qIndex) : input;
  const rawQuery = qIndex >= 0 ? input.slice(qIndex + 1) : '';
  const apiIdx = rawPath.indexOf('/api/');
  const path = (apiIdx >= 0 ? rawPath.slice(apiIdx) : rawPath).replace(/\/+$/, '') || '/';

  const query: Record<string, string> = {};
  if (rawQuery) {
    const usp = new URLSearchParams(rawQuery);
    usp.forEach((val, key) => {
      query[key] = val;
    });
  }
  if (extraParams && typeof extraParams === 'object') {
    for (const [key, val] of Object.entries(extraParams)) {
      if (val !== undefined && val !== null) {
        query[key] = String(val);
      }
    }
  }
  return { path, query };
}

function asRecord(input: unknown): Record<string, unknown> {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function decodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function extractStyleColorFromSrc(src?: string): { styleCode: string; color: string } {
  const raw = String(src || '').trim();
  const astMatch = raw.match(/(ast[-_]?\d{3})/i);
  const styleCode = astMatch ? astMatch[1].replace(/[-_]/g, '').toUpperCase() : 'AST101';
  const colorMatch = raw.match(/(经典黑|米白|深灰蓝|橄榄绿|砂岩棕|赤焰红|01|06|12|18|24|31)/);
  const colorMap: Record<string, string> = {
    '01': '经典黑',
    '06': '米白',
    '12': '深灰蓝',
    '18': '橄榄绿',
    '24': '砂岩棕',
    '31': '赤焰红',
  };
  const rawColor = colorMatch?.[1] ?? '经典黑';
  return {
    styleCode,
    color: colorMap[rawColor] ?? rawColor,
  };
}

function matchPath(path: string, pattern: string): Record<string, string> | null {
  const pathParts = path.split('/').filter(Boolean);
  const patParts = pattern.split('/').filter(Boolean);
  if (pathParts.length !== patParts.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < patParts.length; i += 1) {
    const pp = patParts[i];
    const seg = pathParts[i];
    if (pp.startsWith(':')) {
      params[pp.slice(1)] = decodeSegment(seg);
    } else if (pp !== seg) {
      return null;
    }
  }
  return params;
}

export interface DemoRouterInstance {
  store: DemoEngineStore;
  workflow: DemoWorkflowEngine;
  dispatch: (req: DemoApiRequest) => Promise<DemoApiResponse>;
}

export function createDemoRouter(): DemoRouterInstance {
  const store = new DemoEngineStore();
  const workflow = new DemoWorkflowEngine(store);
  const pngThumbCache = new Map<string, Uint8Array>();

  const dispatch = async (req: DemoApiRequest): Promise<DemoApiResponse> => {
    const method = (req.method || 'GET').toUpperCase();
    const { path, query } = normalizeApiUrl(req.url, req.params);
    const body = asRecord(req.data);

    // Health check
    if (method === 'GET' && path === '/api/health') {
      return jsonRes({
        ok: true,
        mode: 'opsgrid-isomorphic-demo-engine',
        version: store.snapshot.manifest.version,
        skuCount: store.snapshot.summary.skuCount,
      });
    }

    // -------------------------------------------------------------------------
    // 1. Daily Inventory Read Models & Snapshots
    // -------------------------------------------------------------------------

    if (method === 'GET' && path === '/api/daily-inventory/manifest') {
      return jsonRes(store.snapshot.manifest);
    }

    if (method === 'GET' && path === '/api/daily-inventory/snapshot') {
      const requestedVersion = query.version;
      const snap =
        (requestedVersion ? store.snapshotVersions.get(requestedVersion) : undefined) ??
        store.snapshot;
      if (query.exclude === 'fourCountryReplenishment') {
        const { fourCountryReplenishment: _omitted, ...rest } = snap;
        return jsonRes(rest);
      }
      return jsonRes(snap);
    }

    if (method === 'GET' && path === '/api/daily-inventory/pipeline-details') {
      const requestedVersion = query.version;
      return jsonRes({
        ...store.pipeline,
        version: requestedVersion || store.pipeline.version,
      });
    }

    if (method === 'GET' && path === '/api/daily-inventory/four-country-replenishment') {
      return jsonRes(store.snapshot.fourCountryReplenishment);
    }

    if (method === 'GET' && path === '/api/daily-inventory/target-workbook-sales') {
      const baseSales = store.getBaseDataset().targetWorkbookSales;
      const targetVersion =
        query.snapshotVersion || query.version || store.snapshot.manifest.version;
      return jsonRes({
        ...baseSales,
        snapshotVersion: targetVersion,
      });
    }

    if (method === 'GET' && path === '/api/daily-inventory/delivery-tracking') {
      let parsedQuery: DeliveryTrackingQuery = {
        filters: {
          period: 'recent',
          factory: 'all',
          group: 'all',
          receipt: 'all',
          topic: 'all',
          search: '',
        },
        view: 'factory',
        sort: 'risk',
      };
      if (query.query) {
        try {
          parsedQuery = JSON.parse(query.query) as DeliveryTrackingQuery;
        } catch {
          return jsonRes({ message: '货期查询参数格式无效' }, 400);
        }
      }
      return jsonRes(
        store.queryDeliveryTrackingPage({
          version: query.version,
          query: parsedQuery,
          offset: Number(query.offset ?? 0),
        }),
      );
    }

    if (method === 'GET' && path === '/api/daily-inventory/delivery-tracking/rows') {
      let parsedQuery: DeliveryTrackingQuery = {
        filters: {
          period: 'recent',
          factory: 'all',
          group: 'all',
          receipt: 'all',
          topic: 'all',
          search: '',
        },
        view: 'factory',
        sort: 'risk',
      };
      if (query.query) {
        try {
          parsedQuery = JSON.parse(query.query) as DeliveryTrackingQuery;
        } catch {
          return jsonRes({ message: '货期明细查询参数格式无效' }, 400);
        }
      }
      return jsonRes(
        store.queryDeliveryTrackingRows({
          version: query.version,
          query: parsedQuery,
          kind: query.kind || 'scope',
          key: query.key,
          base: query.base === 'true',
          includeSummary: query.includeSummary === 'true',
        }),
      );
    }

    // -------------------------------------------------------------------------
    // 2. Thumbnails & Vector Footwear PNG / SVG Assets
    // -------------------------------------------------------------------------

    if (method === 'GET' && path === '/api/daily-inventory/image-thumb') {
      const derived = extractStyleColorFromSrc(query.src);
      const styleCode = query.style || query.spu || derived.styleCode;
      const color = query.color || derived.color;
      const rawWidth = Number(query.w || query.width || 128);
      const width = Number.isFinite(rawWidth) ? Math.max(64, Math.min(320, Math.round(rawWidth))) : 128;
      const cacheKey = `${styleCode}|${color}|${width}`;
      let bytes = pngThumbCache.get(cacheKey);
      if (!bytes) {
        bytes = renderShoeThumbnailPng({ styleCode, color, width });
        pngThumbCache.set(cacheKey, bytes);
      }
      return pngRes(bytes);
    }

    const assetPngMatch = matchPath(path, '/api/assets/shoe/:styleCode');
    if (method === 'GET' && assetPngMatch) {
      const cleanName = assetPngMatch.styleCode;
      if (cleanName.endsWith('.svg')) {
        const spu = cleanName.slice(0, -4);
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="14" fill="#f1f5f9"/><path d="M20 78 L24 48 L48 52 L106 68 L108 82 L20 82 Z" fill="#1e293b"/><rect x="18" y="82" width="92" height="8" rx="4" fill="#0f172a"/><text x="12" y="22" font-family="sans-serif" font-size="11" font-weight="700" fill="#0f172a">${spu}</text></svg>`;
        return {
          status: 200,
          headers: {
            'content-type': 'image/svg+xml; charset=utf-8',
            'cache-control': 'public, max-age=31536000, immutable',
          },
          data: svg,
        };
      }
      const spu = cleanName.replace(/\.png$/i, '');
      return pngRes(renderShoeThumbnailPng({ styleCode: spu, color: query.color || '经典黑', width: 128 }));
    }

    // -------------------------------------------------------------------------
    // 3. Snapshot History, Trends, Generation Gate & Backfill
    // -------------------------------------------------------------------------

    if (method === 'GET' && path === '/api/daily-inventory/history') {
      const limit = Math.min(200, Math.max(1, Number(query.limit ?? 50)));
      return jsonRes(store.historyRows.slice(0, limit));
    }

    if (method === 'POST' && path === '/api/daily-inventory/history/generate') {
      const result = store.generateSnapshot();
      if (result.ok === false) {
        return jsonRes(result.body, result.status);
      }
      return jsonRes({ manifest: result.manifest, snapshot: result.row });
    }

    if (method === 'GET' && path === '/api/daily-inventory/history-trends') {
      const days = Math.min(90, Math.max(1, Number(query.days ?? 30)));
      return jsonRes(store.historyTrends.slice(-days));
    }

    if (method === 'GET' && path === '/api/daily-inventory/history/base-dates') {
      const limit = Math.min(180, Math.max(1, Number(query.limit ?? 90)));
      return jsonRes(store.getHistoryBaseDates(limit));
    }

    if (method === 'GET' && path === '/api/daily-inventory/history/base-sales-inventory') {
      return jsonRes(store.queryHistoryBaseSales(query));
    }

    if (method === 'POST' && path === '/api/daily-inventory/history/base-sales-inventory/backfill') {
      const limit = Math.min(100, Math.max(1, Number(query.limit ?? 50)));
      return jsonRes(store.backfillHistoryBaseSales(limit));
    }

    // -------------------------------------------------------------------------
    // 4. Master Configuration, Targets, Allocations, Size Curves, Audit, Outbox
    // -------------------------------------------------------------------------

    if (method === 'GET' && path === '/api/daily-inventory/config') {
      return jsonRes(store.configs);
    }

    if (method === 'GET' && path === '/api/daily-inventory/schedule-config') {
      return jsonRes(store.scheduleConfig);
    }

    if ((method === 'POST' || method === 'PATCH') && path === '/api/daily-inventory/schedule-config') {
      return jsonRes(store.updateScheduleConfig(body as Partial<SyncScheduleConfig>));
    }

    if (method === 'GET' && path === '/api/daily-inventory/style-locations') {
      const readAt = new Date().toISOString();
      store.lastStyleLocationReadStartedAt = readAt;
      return jsonRes(store.styleLocations, 200, {
        'x-style-location-read-started-at': readAt,
      });
    }

    if (method === 'GET' && path === '/api/daily-inventory/allocations') {
      const rows = store.allocations.filter((a) => {
        if (query.country && a.country !== query.country) return false;
        if (query.spu && String(a.spu || '').toUpperCase() !== query.spu.toUpperCase()) return false;
        return true;
      });
      return jsonRes(rows);
    }

    if (method === 'PATCH' && path === '/api/daily-inventory/allocation/batch') {
      const updates = Array.isArray(body.updates) ? (body.updates as Array<Record<string, unknown>>) : [];
      for (const u of updates) {
        const sku = String(u.skuCode ?? '').toUpperCase();
        const country = String(u.country ?? '');
        const existing = store.allocations.find(
          (a) => String(a.skuCode || '').toUpperCase() === sku && a.country === country,
        );
        if (existing) {
          existing.skuReorderAllocationRatio =
            u.ratio === null || u.ratio === undefined ? null : Number(u.ratio);
          existing.updatedAt = new Date().toISOString();
        }
      }
      return jsonRes({ ok: true, updated: updates.length });
    }

    if (method === 'GET' && path === '/api/daily-inventory/targets') {
      const rows = store.targets.filter((t) => {
        if (query.country && t.country !== query.country) return false;
        if (query.spu && String(t.appStyleNo || '').toUpperCase() !== query.spu.toUpperCase()) return false;
        return true;
      });
      return jsonRes(rows);
    }

    if (method === 'GET' && path === '/api/daily-inventory/targets/cloud-sync/preview') {
      return jsonRes(store.runTargetCloudSync(true));
    }

    if (method === 'POST' && path === '/api/daily-inventory/targets/cloud-sync/run') {
      return jsonRes(store.runTargetCloudSync(Boolean(body.dryRun)));
    }

    if (method === 'GET' && path === '/api/daily-inventory/targets/cloud-sync/auto-config') {
      return jsonRes(store.targetAutoSyncConfig);
    }

    if (method === 'PATCH' && path === '/api/daily-inventory/targets/cloud-sync/auto-config') {
      store.targetAutoSyncConfig = {
        ...store.targetAutoSyncConfig,
        enabled: body.enabled !== false,
        updatedAt: new Date().toISOString(),
        updatedBy: 'Alex Chen',
      };
      return jsonRes(store.targetAutoSyncConfig);
    }

    if (method === 'GET' && path === '/api/daily-inventory/size-curves') {
      const items = store.sizeCurves.filter((c) => {
        if (query.country && c.country !== query.country) return false;
        if (query.category && c.category !== query.category) return false;
        return true;
      });
      return jsonRes({ items });
    }

    if (method === 'GET' && path === '/api/daily-inventory/size-curves/history') {
      return jsonRes({
        items: store.sizeCurveHistory,
        total: store.sizeCurveHistory.length,
      });
    }

    if (method === 'GET' && path === '/api/daily-inventory/size-curves/smoothed-reference') {
      const windowDays = Math.min(90, Math.max(1, Number(query.windowDays ?? 7)));
      const archiveDates = Array.from({ length: Math.min(7, windowDays) }, (_, idx) => {
        const d = new Date(Date.parse(`${store.getBaseDataset().baseDate}T00:00:00Z`) - idx * 86400000);
        return d.toISOString().slice(0, 10);
      });
      const items = store.sizeCurves.slice(0, 12).map((curve) => {
        const entries = Object.entries(curve.ratios);
        const smoothedRatios: Record<string, number> = {};
        const deviations = entries.map(([size, ratio], i) => {
          const delta = (i % 2 === 0 ? 0.012 : -0.012);
          const sm = Number(Math.max(0.01, Math.min(0.95, ratio + delta)).toFixed(4));
          smoothedRatios[size] = sm;
          const diffPct = Number(((ratio - sm) * 100).toFixed(2));
          return {
            size,
            smoothedPct: Number((sm * 100).toFixed(2)),
            currentPct: Number((ratio * 100).toFixed(2)),
            diffPct,
            absDiffPct: Math.abs(diffPct),
          };
        });
        const maxDeviation = deviations.reduce(
          (best, cur) => (!best || cur.absDiffPct > best.absDiffPct ? cur : best),
          deviations[0] ?? null,
        );
        return {
          country: curve.country,
          category: curve.category,
          sizeSegment: curve.sizeSegment ?? '36-41',
          sourceLabel: '7日销均平滑模型',
          method: 'weighted_moving_average',
          participatingDays: archiveDates.length,
          archiveDates,
          latestSampleSkuCount: 24,
          smoothedRatios,
          currentTemplateId: curve.id,
          currentTemplateName: curve.name,
          currentIsActive: curve.isActive ?? true,
          currentRatios: curve.ratios,
          deviations,
          maxDeviation,
        };
      });
      return jsonRes({
        status: 'ready',
        sourceLabel: '近7日多国尺码销均等权平滑参考',
        latestArchiveDate: archiveDates[0] ?? store.getBaseDataset().baseDate,
        windowDays,
        participatingDays: archiveDates.length,
        archiveDates,
        items,
      });
    }

    const scHistMatch = matchPath(path, '/api/daily-inventory/size-curves/:id/history');
    if (method === 'GET' && scHistMatch) {
      const curve = store.sizeCurves.find((c) => c.id === scHistMatch.id) ?? DEFAULT_OFFICIAL_SIZE_CURVES[0];
      const items = store.sizeCurveHistory.filter((h) => h.templateId === scHistMatch.id);
      return jsonRes({
        templateId: scHistMatch.id,
        currentVersion: (curve as CountrySizeCurvePreset).version ?? 1,
        items,
        rows: items,
      });
    }

    if (method === 'GET' && path === '/api/daily-inventory/color-ratios') {
      const items = store.colorRatios.filter((r) => {
        if (query.country && r.country !== query.country) return false;
        if (query.spu && r.spu.toUpperCase() !== query.spu.toUpperCase()) return false;
        return true;
      });
      return jsonRes(items);
    }

    if (method === 'POST' && path === '/api/daily-inventory/color-ratios') {
      const country = String(body.country ?? '').trim();
      const spu = String(body.spu ?? '').trim().toUpperCase();
      const color = String(body.color ?? '').trim();
      const ratio = body.confirmedRatio === null || body.confirmedRatio === undefined
        ? null
        : Number(body.confirmedRatio);
      const requestId = String(body.requestId || `cr_req_${Date.now()}`);
      const res = await store.submitMaintenanceBatch({
        requestId,
        domain: 'allocation',
        updates: [{ country, spu, color, confirmedRatio: ratio }],
      });
      const rec = store.colorRatios.find(
        (r) => r.country === country && r.spu.toUpperCase() === spu && r.color === color,
      );
      return jsonRes(
        {
          ...(rec ?? { id: `cr_${spu}`, country, spu, color, confirmedRatio: ratio, suggestedRatio: ratio ?? 0.25 }),
          requestId: res.receipt.requestId,
          syncStatus: 'synced',
        },
        res.httpStatus,
      );
    }

    const crRetryMatch = matchPath(path, '/api/daily-inventory/color-ratios/retry/:requestId');
    if (method === 'POST' && crRetryMatch) {
      const receipt = store.retryOrReconcileBatch(crRetryMatch.requestId, false);
      return jsonRes({
        requestId: crRetryMatch.requestId,
        syncStatus: receipt ? 'synced' : 'synced',
      });
    }

    if (method === 'GET' && path === '/api/daily-inventory/color-ratios/review') {
      return jsonRes(
        store.buildColorReviewBundle({
          country: query.country,
          baselineCycle: query.baselineCycle,
        }),
      );
    }

    if (method === 'POST' && path === '/api/daily-inventory/color-ratios/review-schedule') {
      return jsonRes({
        status: 'triggered',
        cycle: '2026-12-05',
        batchId: 'sales_batch_20261205',
        executedAt: new Date().toISOString(),
        message: '已完成 5/20 周期款色销量比对调度',
      });
    }

    if (method === 'GET' && path === '/api/daily-inventory/new-product-auto-positioning/preview') {
      return jsonRes(store.runNewProductAutoPositioning(true));
    }

    if (method === 'POST' && path === '/api/daily-inventory/new-product-auto-positioning/run') {
      return jsonRes(store.runNewProductAutoPositioning(Boolean(body.dryRun)));
    }

    if (method === 'GET' && path === '/api/daily-inventory/audit-logs') {
      return jsonRes(
        store.queryAuditLogs({
          targetType: query.targetType,
          targetId: query.targetId,
          action: query.action,
          page: Number(query.page ?? 1),
          limit: Number(query.limit ?? 50),
        }),
      );
    }

    // -------------------------------------------------------------------------
    // 5. Maintenance Batches Outbox & Mirror Control Plane
    // -------------------------------------------------------------------------

    if (method === 'GET' && path === '/api/daily-inventory/maintenance-batches') {
      return jsonRes(store.listMaintenanceBatches());
    }

    if (method === 'POST' && path === '/api/daily-inventory/maintenance-batches') {
      const result = await store.submitMaintenanceBatch({
        requestId: body.requestId ? String(body.requestId) : undefined,
        domain: String(body.domain || 'calculation-config') as MaintenanceDomain,
        updates: Array.isArray(body.updates) ? (body.updates as Array<Record<string, unknown>>) : [],
        remark: body.remark ? String(body.remark) : undefined,
        operator: body.operator ? String(body.operator) : undefined,
        injectFault: (body.injectFault as InjectFaultMode) || 'none',
        async: body.async === true,
      });
      return jsonRes(result.receipt, result.httpStatus);
    }

    const mbGetMatch = matchPath(path, '/api/daily-inventory/maintenance-batches/:id');
    if (method === 'GET' && mbGetMatch) {
      const receipt = store.getMaintenanceBatch(mbGetMatch.id);
      return receipt ? jsonRes(receipt) : jsonRes({ message: '未找到维护批次' }, 404);
    }

    const mbRetryMatch = matchPath(path, '/api/daily-inventory/maintenance-batches/:id/retry');
    if (method === 'POST' && mbRetryMatch) {
      const receipt = store.retryOrReconcileBatch(mbRetryMatch.id, false);
      return receipt ? jsonRes(receipt) : jsonRes({ message: '未找到维护批次' }, 404);
    }

    const mbReconcileMatch = matchPath(path, '/api/daily-inventory/maintenance-batches/:id/reconcile');
    if (method === 'POST' && mbReconcileMatch) {
      const receipt = store.retryOrReconcileBatch(mbReconcileMatch.id, true);
      return receipt ? jsonRes(receipt) : jsonRes({ message: '未找到维护批次' }, 404);
    }

    const mbDiscardMatch = matchPath(path, '/api/daily-inventory/maintenance-batches/:id/discard');
    if (method === 'POST' && mbDiscardMatch) {
      const receipt = store.discardBatch(mbDiscardMatch.id);
      return receipt ? jsonRes(receipt) : jsonRes({ message: '未找到维护批次' }, 404);
    }

    // -------------------------------------------------------------------------
    // 6. Access Governance, Approvals & Staged Config Changes
    // -------------------------------------------------------------------------

    if (method === 'GET' && path === '/api/inventory-access/me') {
      return jsonRes(store.getDefaultAccessSnapshot());
    }

    if (method === 'GET' && path === '/api/inventory-access/members') {
      return jsonRes({ groups: store.roleGroups });
    }

    if (method === 'GET' && path === '/api/inventory-access/members/search') {
      return jsonRes(store.searchAccessDirectory(query.q || ''));
    }

    if (method === 'POST' && path === '/api/inventory-access/members/add') {
      const updated = store.addRoleMembers(String(body.roleId || ''), body as unknown as AddRoleMembersInput);
      return updated ? jsonRes({ ok: true, group: updated }) : jsonRes({ message: '角色不存在' }, 404);
    }

    if (method === 'POST' && path === '/api/inventory-access/members/remove') {
      const updated = store.removeRoleMember(String(body.roleId || ''), body as unknown as RemoveRoleMemberInput);
      return updated ? jsonRes({ ok: true, group: updated }) : jsonRes({ message: '角色不存在' }, 404);
    }

    if (method === 'GET' && path === '/api/inventory-approval/workflow') {
      const wf =
        store.workflows.find((w) => w.workflowKey === query.key || w.id === query.key) ??
        store.workflows[0];
      return jsonRes(wf);
    }

    const wfPutMatch = matchPath(path, '/api/inventory-approval/workflow/:id');
    if ((method === 'PUT' || method === 'PATCH') && wfPutMatch) {
      const updated = store.updateWorkflow(wfPutMatch.id, body as unknown as UpdateInventoryApprovalWorkflowInput);
      return updated ? jsonRes(updated) : jsonRes({ message: '审批流不存在' }, 404);
    }

    if (method === 'GET' && path === '/api/inventory-approval/requests') {
      const limit = Math.min(200, Math.max(1, Number(query.limit ?? 50)));
      return jsonRes(store.approvalRequests.slice(0, limit));
    }

    if (method === 'POST' && path === '/api/inventory-approval/requests') {
      const created = store.createApprovalRequest(body as unknown as CreateInventoryApprovalRequestInput);
      return jsonRes(created, 201);
    }

    const aprGetMatch = matchPath(path, '/api/inventory-approval/requests/:id');
    if (method === 'GET' && aprGetMatch) {
      const found = store.approvalRequests.find((r) => r.id === aprGetMatch.id);
      return found ? jsonRes(found) : jsonRes({ message: '审批单不存在' }, 404);
    }

    const aprActMatch = matchPath(path, '/api/inventory-approval/requests/:id/actions');
    if (method === 'POST' && aprActMatch) {
      const action = body.action === 'reject' ? 'reject' : 'approve';
      const updated = store.actOnApprovalRequest(aprActMatch.id, action, body.comment ? String(body.comment) : undefined);
      return updated ? jsonRes(updated) : jsonRes({ message: '审批单不存在' }, 404);
    }

    if (method === 'GET' && path === '/api/inventory-config-changes') {
      return jsonRes(store.configChanges);
    }

    if (method === 'POST' && path === '/api/inventory-config-changes') {
      const res = store.createConfigChange(body as unknown as SubmitInventoryConfigChangeInput);
      return jsonRes(res, 201);
    }

    const ccByApprovalMatch = matchPath(path, '/api/inventory-config-changes/by-approval/:approvalId');
    if (method === 'GET' && ccByApprovalMatch) {
      const found = store.configChanges.find((c) => c.approvalRequestId === ccByApprovalMatch.approvalId);
      return found ? jsonRes(found) : jsonRes({ message: '未找到关联配置变更单' }, 404);
    }

    const ccMatch = matchPath(path, '/api/inventory-config-changes/:id');
    if (method === 'GET' && ccMatch) {
      const found = store.configChanges.find((c) => c.id === ccMatch.id);
      return found ? jsonRes(found) : jsonRes({ message: '配置变更单不存在' }, 404);
    }

    if (method === 'PATCH' && ccMatch) {
      const found = store.configChanges.find((c) => c.id === ccMatch.id);
      if (!found) return jsonRes({ message: '配置变更单不存在' }, 404);
      const more = Array.isArray(body.updates) ? body.updates : [];
      found.updates = [...found.updates, ...(more as typeof found.updates)];
      found.changeCount = found.updates.length;
      found.contentHash = stableCanonicalJson(found.updates).slice(0, 16);
      found.updatedAt = new Date().toISOString();
      return jsonRes(found);
    }

    const ccSubmitMatch = matchPath(path, '/api/inventory-config-changes/:id/submit');
    if (method === 'POST' && ccSubmitMatch) {
      const found = store.configChanges.find((c) => c.id === ccSubmitMatch.id);
      if (!found) return jsonRes({ message: '配置变更单不存在' }, 404);
      const apr = store.createApprovalRequest({
        workflowId: 'wf_config_change',
        title: found.title,
        formData: { domain: found.domain, changeCount: found.changeCount, requester: 'Alex Chen' },
      });
      found.status = 'pending';
      found.approvalStatus = 'pending';
      found.approvalRequestId = apr.id;
      found.updatedAt = new Date().toISOString();
      return jsonRes({ mode: 'pending', change: found });
    }

    // -------------------------------------------------------------------------
    // 7. Push Notifications, Webhook Bots & Color Review Alerts
    // -------------------------------------------------------------------------

    if (method === 'GET' && path === '/api/inventory-push/webhook-bots') {
      return jsonRes(store.webhookBots);
    }

    if (method === 'POST' && path === '/api/inventory-push/webhook-bots') {
      return jsonRes(store.upsertWebhookBot(body as unknown as SaveFeishuRobotInput), 201);
    }

    const botPatchMatch = matchPath(path, '/api/inventory-push/webhook-bots/:id');
    if (method === 'PATCH' && botPatchMatch) {
      const bot = store.webhookBots.find(
        (b) => b.rawId === botPatchMatch.id || b.id === botPatchMatch.id || b.id === `bot:${botPatchMatch.id}`,
      );
      if (!bot) return jsonRes({ message: '机器人不存在' }, 404);
      if (body.name) bot.name = String(body.name);
      if (body.webhookUrl) {
        bot.urlMasked = maskWebhookUrl(String(body.webhookUrl));
        bot.webhookUrlMaskedInternal = bot.urlMasked;
      }
      if (body.secret) bot.hasSecret = true;
      if (body.enabled !== undefined) bot.enabled = Boolean(body.enabled);
      if (body.description !== undefined) bot.description = String(body.description);
      bot.updatedAt = new Date().toISOString();
      return jsonRes(bot);
    }

    if (method === 'DELETE' && botPatchMatch) {
      const idx = store.webhookBots.findIndex(
        (b) => b.rawId === botPatchMatch.id || b.id === botPatchMatch.id || b.id === `bot:${botPatchMatch.id}`,
      );
      if (idx >= 0) store.webhookBots.splice(idx, 1);
      return jsonRes({ deleted: true });
    }

    const botDefaultMatch = matchPath(path, '/api/inventory-push/webhook-bots/:id/default');
    if (method === 'PATCH' && botDefaultMatch) {
      const targetId = botDefaultMatch.id.startsWith('bot:') ? botDefaultMatch.id : `bot:${botDefaultMatch.id}`;
      for (const b of store.webhookBots) b.isDefault = b.id === targetId;
      return jsonRes({ ok: true, defaultId: targetId });
    }

    if (method === 'POST' && path === '/api/inventory-push/test-webhook') {
      return jsonRes({
        ok: true,
        message: '已向沙盒 Webhook 发送测试连通性回执（演示模式不触发外网请求）',
        testedAt: new Date().toISOString(),
      });
    }

    if (method === 'GET' && path === '/api/inventory-push/configs') {
      return jsonRes(store.pushConfigs);
    }

    if (method === 'POST' && path === '/api/inventory-push/configs') {
      const created: PushConfigRecord = {
        id: `push_${Date.now()}`,
        name: String(body.name || '新建每日库存推送'),
        kind: body.kind === 'country' ? 'country' : 'daily',
        country: body.country ? String(body.country) : null,
        chatId: String(body.destinationId || body.chatId || 'bot:default'),
        destinations: Array.isArray(body.destinations)
          ? (body.destinations as PushConfigRecord['destinations'])
          : [{ type: 'group', id: 'bot:default', name: '每日库销群机器人' }],
        triggerType: body.triggerType === 'first_daily_update' ? 'first_daily_update' : 'scheduled',
        scheduleTime: String(body.scheduleTime || '09:30'),
        timezone: String(body.timezone || 'Asia/Shanghai'),
        enabled: body.enabled !== false,
        templateType: (body.templateType as PushConfigRecord['templateType']) || 'image',
        template: String(body.template || ''),
        retryLimit: Number(body.retryLimit ?? 3),
      };
      store.pushConfigs.push(created);
      return jsonRes(created, 201);
    }

    const pushCfgMatch = matchPath(path, '/api/inventory-push/configs/:id');
    if (method === 'PATCH' && pushCfgMatch) {
      const target = store.pushConfigs.find((p) => p.id === pushCfgMatch.id);
      if (!target) return jsonRes({ message: '推送配置不存在' }, 404);
      Object.assign(target, body);
      return jsonRes(target);
    }

    if (method === 'DELETE' && pushCfgMatch) {
      const idx = store.pushConfigs.findIndex((p) => p.id === pushCfgMatch.id);
      if (idx >= 0) store.pushConfigs.splice(idx, 1);
      return jsonRes({ deleted: true });
    }

    if (method === 'POST' && path === '/api/inventory-push/preview') {
      return jsonRes(store.buildPushPreview(body as { templateType?: string; template?: string }));
    }

    if (method === 'GET' && path === '/api/inventory-push/preview-image') {
      return pngRes(store.buildPushSummaryPngBytes());
    }

    if (method === 'POST' && (path === '/api/inventory-push/send' || path === '/api/inventory-push/test')) {
      const destinations = Array.isArray(body.destinations)
        ? (body.destinations as Array<{ type: 'user' | 'group'; id: string; name?: string }>)
        : [];
      const result = store.simulatePushDelivery(destinations);
      return jsonRes({
        ...result,
        deliveredTo: destinations.map((d) => d.name || d.id).join('、') || '每日库销群机器人',
      });
    }

    if (method === 'GET' && path === '/api/inventory-push/color-review-notification') {
      return jsonRes(store.colorReviewConfig);
    }

    if (method === 'PATCH' && path === '/api/inventory-push/color-review-notification') {
      store.colorReviewConfig = {
        ...store.colorReviewConfig,
        ...(body as Partial<typeof store.colorReviewConfig>),
      };
      return jsonRes(store.colorReviewConfig);
    }

    if (method === 'GET' && path === '/api/inventory-push/color-review-notification/preview-image') {
      return jsonRes(
        store.buildColorReviewImagePreview({
          threshold: query.threshold ? Number(query.threshold) : undefined,
          thresholdFewColors: query.thresholdFewColors ? Number(query.thresholdFewColors) : undefined,
          thresholdManyColors: query.thresholdManyColors ? Number(query.thresholdManyColors) : undefined,
        }),
      );
    }

    if (
      method === 'POST' &&
      (path === '/api/inventory-push/color-review-notification/send' ||
        path === '/api/inventory-push/color-review-notification/test')
    ) {
      const destinations = Array.isArray(body.destinations)
        ? (body.destinations as Array<{ type: 'user' | 'group'; id: string; name?: string }>)
        : [];
      return jsonRes({
        ...store.simulatePushDelivery(destinations),
        countries: ['泰国', '菲律宾'],
      });
    }

    // -------------------------------------------------------------------------
    // 8. 6-Stage Replenishment Workflow Engine (/api/replenishment-workflow/*)
    // -------------------------------------------------------------------------

    if (method === 'GET' && path === '/api/replenishment-workflow/batches') {
      return jsonRes({ batches: workflow.listBatches(Number(query.limit ?? 50)) });
    }

    if (method === 'POST' && path === '/api/replenishment-workflow/batches') {
      return jsonRes(
        workflow.createBatch({
          orderDate: body.orderDate ? String(body.orderDate) : undefined,
          title: body.title ? String(body.title) : undefined,
          orderRoundMode: body.orderRoundMode as OrderRoundMode | undefined,
          prevBatchId: body.prevBatchId ? String(body.prevBatchId) : null,
          p0CutoffDate: body.p0CutoffDate ? String(body.p0CutoffDate) : undefined,
        }),
        201,
      );
    }

    if (method === 'GET' && path === '/api/replenishment-workflow/molding-rules') {
      return jsonRes(workflow.listMoldingRules(query.search));
    }

    if (method === 'GET' && path === '/api/replenishment-workflow/molding-rules/template') {
      return xlsxRes('补货规则-注塑配码模板.xlsx', workflow.downloadMoldingRulesTemplate());
    }

    if (method === 'POST' && path === '/api/replenishment-workflow/molding-rules/sync-feishu') {
      return jsonRes(workflow.syncMoldingRulesFromBitable());
    }

    if (method === 'POST' && path === '/api/replenishment-workflow/molding-rules/upload') {
      return jsonRes(workflow.uploadMoldingRulesExcel(body as { fileBase64?: string }));
    }

    const mrPatchMatch = matchPath(path, '/api/replenishment-workflow/molding-rules/:ruleId');
    if (method === 'PATCH' && mrPatchMatch) {
      const updated = workflow.updateMoldingRule(mrPatchMatch.ruleId, {
        mergeGroupKey: body.mergeGroupKey ? String(body.mergeGroupKey) : undefined,
        factoryMode: body.factoryMode as MoldingFactoryStrategy | undefined,
        forceCraft:
          body.forceCraft === '注塑' || body.forceCraft === '冷粘'
            ? body.forceCraft
            : body.forceCraft === null
              ? null
              : undefined,
        fixedMoldRange: body.fixedMoldRange as [number, number] | null | undefined,
      });
      return updated ? jsonRes(updated) : jsonRes({ message: '配码规则不存在' }, 404);
    }

    const artMatch = matchPath(path, '/api/replenishment-workflow/artifacts/:artifactId/download');
    if (method === 'GET' && artMatch) {
      const downloaded = workflow.downloadArtifact(artMatch.artifactId);
      return downloaded ? xlsxRes(downloaded.fileName, downloaded.bytes) : jsonRes({ message: '制品不存在' }, 404);
    }

    const wfBatchMatch = matchPath(path, '/api/replenishment-workflow/batches/:id');
    if (method === 'GET' && wfBatchMatch) {
      const detail = workflow.getBatchDetail(wfBatchMatch.id);
      return detail ? jsonRes(detail) : jsonRes({ message: '补货批次不存在' }, 404);
    }

    if (method === 'DELETE' && wfBatchMatch) {
      const res = workflow.deleteBatch(wfBatchMatch.id, query.confirmArchived === 'true');
      if (!res) return jsonRes({ message: '补货批次不存在' }, 404);
      if (res.blockedArchived) {
        return jsonRes({ message: '已归档批次受保护，需传入 confirmArchived=true 确认删除' }, 409);
      }
      return jsonRes(res);
    }

    const wfExpDecMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/export/decision');
    if (method === 'GET' && wfExpDecMatch) {
      const exported = workflow.exportDecisionExcel(
        wfExpDecMatch.id,
        query.mode === 'latest' ? 'latest' : 'initial',
      );
      return exported ? xlsxRes(exported.fileName, exported.bytes) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfUpDecMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/upload/decision');
    if (method === 'POST' && wfUpDecMatch) {
      const parsed = workflow.uploadDecisionExcel(wfUpDecMatch.id, body as { fileBase64?: string; fileName?: string });
      return parsed ? jsonRes(parsed) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfRowsPatchMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/rows');
    if (method === 'PATCH' && wfRowsPatchMatch) {
      const patched = workflow.patchBatchRows(
        wfRowsPatchMatch.id,
        Array.isArray(body.updates)
          ? (body.updates as Array<{
              id?: string;
              sku: string;
              countryCode: WorkflowCountryCode;
              decisionAction?: DecisionAction;
              customQty?: number | null;
              remark?: string | null;
              remarkInstructionsApplied?: boolean;
            }>)
          : [],
        Boolean(body.roundAllTo20),
      );
      return patched ? jsonRes(patched) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfRemarkMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/apply-remark-instructions');
    if (method === 'POST' && wfRemarkMatch) {
      const res = workflow.applyRemarkInstructions(
        wfRemarkMatch.id,
        body.mode === 'ignore_all' ? 'ignore_all' : 'apply_all',
      );
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfAdvMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/advance-to-molding');
    if (method === 'POST' && wfAdvMatch) {
      const res = workflow.advanceToMolding(wfAdvMatch.id);
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfRunMldMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/molding/run');
    if (method === 'POST' && wfRunMldMatch) {
      const res = workflow.runMolding(
        wfRunMldMatch.id,
        Array.isArray(body.selectedTopupSkus) ? (body.selectedTopupSkus as string[]) : [],
      );
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfExpMldMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/export/molding');
    if (method === 'GET' && wfExpMldMatch) {
      const res = workflow.exportMoldingExcel(wfExpMldMatch.id);
      return res ? xlsxRes(res.fileName, res.bytes) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfAdjMldMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/molding/adjustments');
    if (method === 'PATCH' && wfAdjMldMatch) {
      const res = workflow.patchMoldingAdjustments(
        wfAdjMldMatch.id,
        Array.isArray(body.adjustments) ? (body.adjustments as MoldingManualAdjustment[]) : [],
      );
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfUpAdjMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/upload/molding-adjustments');
    if (method === 'POST' && wfUpAdjMatch) {
      const res = workflow.uploadMoldingAdjustmentsExcel(
        wfUpAdjMatch.id,
        body as { fileBase64?: string; fileName?: string },
      );
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfExpSumMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/export/sku-summary');
    if (method === 'GET' && wfExpSumMatch) {
      const res = workflow.exportSkuSummaryExcel(wfExpSumMatch.id);
      return res ? xlsxRes(res.fileName, res.bytes) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfUpNpMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/upload/new-products');
    if (method === 'POST' && wfUpNpMatch) {
      const res = workflow.uploadNewProductsExcel(wfUpNpMatch.id, body as { fileBase64?: string });
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfLeaderCfgMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/leader-config');
    if (method === 'PATCH' && wfLeaderCfgMatch) {
      const res = workflow.patchLeaderConfig(wfLeaderCfgMatch.id, body as Partial<LeaderReviewConfigDto>);
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfGenLeaderMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/generate/leader-review');
    if (method === 'POST' && wfGenLeaderMatch) {
      const res = workflow.generateLeaderReview(wfGenLeaderMatch.id, Boolean(body.submitApproval));
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfExpLeaderMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/export/leader-review');
    if (method === 'GET' && wfExpLeaderMatch) {
      const res = workflow.exportLeaderReviewExcel(wfExpLeaderMatch.id);
      return res ? xlsxRes(res.fileName, res.bytes) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfArchiveMatch = matchPath(path, '/api/replenishment-workflow/batches/:id/archive');
    if (method === 'POST' && wfArchiveMatch) {
      const res = workflow.archiveBatch(wfArchiveMatch.id);
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfBitPubDec = matchPath(path, '/api/replenishment-workflow/batches/:id/bitable/publish-decision');
    if (method === 'POST' && wfBitPubDec) {
      const res = workflow.publishDecisionBitable(wfBitPubDec.id);
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfBitPullDec = matchPath(path, '/api/replenishment-workflow/batches/:id/bitable/pull-decision');
    if (method === 'POST' && wfBitPullDec) {
      const res = workflow.pullDecisionBitable(wfBitPullDec.id);
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfBitPullMld = matchPath(path, '/api/replenishment-workflow/batches/:id/bitable/pull-molding-adjustments');
    if (method === 'POST' && wfBitPullMld) {
      const res = workflow.pullMoldingAdjustmentsBitable(wfBitPullMld.id);
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfBitPubMld = matchPath(path, '/api/replenishment-workflow/batches/:id/bitable/publish-molding-summary');
    if (method === 'POST' && wfBitPubMld) {
      const res = workflow.publishMoldingSummaryBitable(wfBitPubMld.id);
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfBitPubLead = matchPath(path, '/api/replenishment-workflow/batches/:id/bitable/publish-leader-review');
    if (method === 'POST' && wfBitPubLead) {
      const res = workflow.publishLeaderReviewBitable(wfBitPubLead.id, {
        autoArchive: Boolean(body.autoArchive),
        submitApproval: Boolean(body.submitApproval),
      });
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    const wfSyncProg = matchPath(path, '/api/replenishment-workflow/batches/:id/sync-progress');
    if (method === 'GET' && wfSyncProg) {
      const res = workflow.getSyncProgress(wfSyncProg.id);
      return jsonRes(res);
    }

    const wfRetryArch = matchPath(path, '/api/replenishment-workflow/batches/:id/archive-excels/retry');
    if (method === 'POST' && wfRetryArch) {
      const res = workflow.retryArchiveExcels(wfRetryArch.id);
      return res ? jsonRes(res) : jsonRes({ message: '批次不存在' }, 404);
    }

    return jsonRes({ code: 'NOT_FOUND', message: `Unsupported route: ${method} ${path}` }, 404);
  };

  return { store, workflow, dispatch };
}

let defaultRouterSingleton: DemoRouterInstance | null = null;

function getDefaultRouter(): DemoRouterInstance {
  if (!defaultRouterSingleton) {
    defaultRouterSingleton = createDemoRouter();
  }
  return defaultRouterSingleton;
}

/**
 * Shared isomorphic entry point for both Vite browser fallback (`axiosForBackend`)
 * and Express 5 Node server (`server/index.ts`).
 */
export async function dispatchDemoApi(req: DemoApiRequest): Promise<DemoApiResponse> {
  return getDefaultRouter().dispatch(req);
}
