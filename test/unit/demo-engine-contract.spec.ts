import { describe, expect, it } from 'vitest';
import { isSnapshotCompatibleWithClientSchema } from '../../client/src/pages/DailyInventory/types';
import {
  createDemoRouter,
  dispatchDemoApi,
} from '../../server/demo-engine/router';
import type {
  DailyInventoryConfig,
  DailyInventorySnapshot,
  SnapshotManifest,
} from '../../shared/api.interface';
import type { MaintenanceReceipt } from '../../shared/maintenance-batch';
import type { FourCountryReplenishmentSnapshot } from '../../shared/replenishment-v9';
import type { MoldingRunOutput } from '../../shared/injection-molding';

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04] as const;

describe('isomorphic demo engine contract & outbox snapshot gate', () => {
  it('aligns manifest, snapshot schema (incl. Vietnam columns), decisionsV2, and four-country replenishment', async () => {
    const router = createDemoRouter();

    const healthRes = await router.dispatch({ method: 'GET', url: '/api/health' });
    expect(healthRes.status).toBe(200);
    const health = healthRes.data as { ok: boolean; version: string; skuCount: number };
    expect(health.ok).toBe(true);
    expect(health.skuCount).toBeGreaterThan(0);

    const manifestRes = await router.dispatch({
      method: 'GET',
      url: '/api/daily-inventory/manifest',
    });
    expect(manifestRes.status).toBe(200);
    const manifest = manifestRes.data as SnapshotManifest;
    expect(manifest.ready).toBe(true);
    expect(manifest.version).toBe(health.version);

    const snapshotRes = await router.dispatch({
      method: 'GET',
      url: '/api/daily-inventory/snapshot',
    });
    expect(snapshotRes.status).toBe(200);
    const snapshot = snapshotRes.data as DailyInventorySnapshot;
    expect(snapshot.manifest.version).toBe(manifest.version);
    expect(isSnapshotCompatibleWithClientSchema(snapshot, manifest)).toBe(true);
    expect(
      snapshot.sheet.columns.some((col) => col.key === 'vietnamAvailableStock'),
    ).toBe(true);
    expect(
      snapshot.sheet.columns.some((col) => col.key === 'vietnamOverseasInTransit'),
    ).toBe(true);
    expect(snapshot.decisionsV2?.rows.length).toBe(snapshot.decisionsV2?.total);

    const fcrRes = await router.dispatch({
      method: 'GET',
      url: '/api/daily-inventory/four-country-replenishment',
    });
    expect(fcrRes.status).toBe(200);
    const fcr = fcrRes.data as FourCountryReplenishmentSnapshot;
    expect(fcr.contractVersion).toBe('four-country-replenishment-v3');
    expect(fcr.version).toBe(manifest.version);
    expect(fcr.rows.length).toBeGreaterThan(0);

    const directHealth = await dispatchDemoApi({ method: 'GET', url: '/api/health' });
    expect(directHealth.status).toBe(200);
  });

  it('generates valid RGBA PNG binaries with PNG magic bytes for shoe thumbnails and static assets', async () => {
    const router = createDemoRouter();

    const thumbRes = await router.dispatch({
      method: 'GET',
      url: '/api/daily-inventory/image-thumb',
      params: { style: 'AST101', color: '黑色', w: 480 },
      responseType: 'arraybuffer',
    });
    expect(thumbRes.status).toBe(200);
    expect(thumbRes.headers['content-type']).toBe('image/png');
    expect(thumbRes.data).toBeInstanceOf(Uint8Array);
    const thumbBytes = thumbRes.data as Uint8Array;
    expect(thumbBytes.length).toBeGreaterThan(64);
    expect(Array.from(thumbBytes.subarray(0, 8))).toEqual([...PNG_MAGIC]);

    const assetPngRes = await router.dispatch({
      method: 'GET',
      url: '/api/assets/shoe/AST101.png',
      responseType: 'arraybuffer',
    });
    expect(assetPngRes.status).toBe(200);
    expect(assetPngRes.headers['content-type']).toBe('image/png');
    expect(
      Array.from((assetPngRes.data as Uint8Array).subarray(0, 8)),
    ).toEqual([...PNG_MAGIC]);

    const assetSvgRes = await router.dispatch({
      method: 'GET',
      url: '/api/assets/shoe/AST101.svg',
      responseType: 'text',
    });
    expect(assetSvgRes.status).toBe(200);
    expect(assetSvgRes.headers['content-type']).toContain('image/svg+xml');
    expect(String(assetSvgRes.data)).toContain('<svg');
  });

  it('enforces PG-First async 202 Outbox, advisory lock serialization, fault-injected 409 snapshot gate, and reconcile recovery', async () => {
    const router = createDemoRouter();

    // Verify keyed advisory lock mutual exclusion for concurrent writers on the same domain
    const timeline: string[] = [];
    await Promise.all([
      router.store.lockManager.runLocked('maintenance:calculation-config', async () => {
        timeline.push('enter-1');
        await new Promise((r) => setTimeout(r, 15));
        timeline.push('exit-1');
      }),
      router.store.lockManager.runLocked('maintenance:calculation-config', async () => {
        timeline.push('enter-2');
        await new Promise((r) => setTimeout(r, 5));
        timeline.push('exit-2');
      }),
    ]);
    expect(timeline).toEqual(['enter-1', 'exit-1', 'enter-2', 'exit-2']);

    const configListRes = await router.dispatch({
      method: 'GET',
      url: '/api/daily-inventory/config',
    });
    const configs = configListRes.data as DailyInventoryConfig[];
    expect(configs.length).toBeGreaterThan(0);
    const firstConfig = configs[0];

    for (const faultMode of ['write_timeout', 'readback_mismatch', 'echo_conflict'] as const) {
      const requestId = `req_fault_${faultMode}`;
      const submitRes = await router.dispatch({
        method: 'POST',
        url: '/api/daily-inventory/maintenance-batches',
        data: {
          requestId,
          domain: 'calculation-config',
          async: true,
          injectFault: faultMode,
          updates: [{ id: firstConfig.id, input: { value: firstConfig.value ?? 1 } }],
        },
      });
      expect(submitRes.status).toBe(202);
      const initialReceipt = submitRes.data as MaintenanceReceipt;
      expect(initialReceipt.databaseCommitted).toBe(true);
      expect(initialReceipt.blocksSnapshot).toBe(true);

      const pollRes = await router.dispatch({
        method: 'GET',
        url: `/api/daily-inventory/maintenance-batches/${requestId}`,
      });
      expect(pollRes.status).toBe(200);
      const failedReceipt = pollRes.data as MaintenanceReceipt;
      expect(failedReceipt.stage).toBe('outbox_failed');
      expect(failedReceipt.blocksSnapshot).toBe(true);

      const blockedGenRes = await router.dispatch({
        method: 'POST',
        url: '/api/daily-inventory/history/generate',
      });
      expect(blockedGenRes.status).toBe(409);
      const blockedBody = blockedGenRes.data as {
        code: string;
        blockingBatches: MaintenanceReceipt[];
      };
      expect(blockedBody.code).toBe('SNAPSHOT_BLOCKED');
      expect(
        blockedBody.blockingBatches.some((b) => b.requestId === requestId),
      ).toBe(true);

      const recoverEndpoint =
        faultMode === 'readback_mismatch' ? 'retry' : 'reconcile';
      const recoverRes = await router.dispatch({
        method: 'POST',
        url: `/api/daily-inventory/maintenance-batches/${requestId}/${recoverEndpoint}`,
      });
      expect(recoverRes.status).toBe(200);
      const recovered = recoverRes.data as MaintenanceReceipt;
      expect(recovered.stage).toBe('synced');
      expect(recovered.blocksSnapshot).toBe(false);
      expect(recovered.error).toBeNull();

      const clearGenRes = await router.dispatch({
        method: 'POST',
        url: '/api/daily-inventory/history/generate',
      });
      expect(clearGenRes.status).toBe(200);
      const clearData = clearGenRes.data as { manifest: SnapshotManifest };
      expect(clearData.manifest.ready).toBe(true);
    }

    // Verify 60s echo fingerprint dedupe
    const echo1 = router.store.checkAndRecordEcho('allocation', 'AST101|黑色', [{ ratio: 0.4 }]);
    expect(echo1.deduped).toBe(false);
    const echo2 = router.store.checkAndRecordEcho('allocation', 'AST101|黑色', [{ ratio: 0.4 }]);
    expect(echo2.deduped).toBe(true);
    expect(echo2.dedupeHits).toBe(1);
    expect(echo2.fingerprint).toBe(echo1.fingerprint);
    const echo3 = router.store.checkAndRecordEcho('allocation', 'AST101|黑色', [{ ratio: 0.5 }]);
    expect(echo3.deduped).toBe(false);
  });

  it('serves delivery-tracking page/rows queries and executes 6-stage workflow molding + .xlsx export', async () => {
    const router = createDemoRouter();

    const dtRes = await router.dispatch({
      method: 'GET',
      url: '/api/daily-inventory/delivery-tracking',
    });
    expect(dtRes.status).toBe(200);
    const dtPage = dtRes.data as { totalGroups: number; groups: unknown[] };
    expect(dtPage.totalGroups).toBeGreaterThan(0);
    expect(dtPage.groups.length).toBeGreaterThan(0);

    const badDtRes = await router.dispatch({
      method: 'GET',
      url: '/api/daily-inventory/delivery-tracking',
      params: { query: '{malformed-json' },
    });
    expect(badDtRes.status).toBe(400);

    const dtRowsRes = await router.dispatch({
      method: 'GET',
      url: '/api/daily-inventory/delivery-tracking/rows',
    });
    expect(dtRowsRes.status).toBe(200);

    const createRes = await router.dispatch({
      method: 'POST',
      url: '/api/replenishment-workflow/batches',
      data: { orderDate: '2026-12-25', title: 'QA 验证补货批次' },
    });
    expect(createRes.status).toBe(201);
    const created = createRes.data as { batch: { id: string; status: string } };
    expect(created.batch.status).toBe('draft');

    const advRes = await router.dispatch({
      method: 'POST',
      url: `/api/replenishment-workflow/batches/${created.batch.id}/advance-to-molding`,
    });
    expect(advRes.status).toBe(200);

    const moldingRes = await router.dispatch({
      method: 'POST',
      url: `/api/replenishment-workflow/batches/${created.batch.id}/molding/run`,
      data: { selectedTopupSkus: [] },
    });
    expect(moldingRes.status).toBe(200);
    const moldingPayload = moldingRes.data as {
      batch: { status: string };
      moldingRun: MoldingRunOutput;
    };
    expect(moldingPayload.batch.status).toBe('molding_done');
    expect(moldingPayload.moldingRun.totals.matchedSkuCount).toBeGreaterThan(0);
    for (const detail of moldingPayload.moldingRun.details) {
      expect(detail.orderQty20 % 20).toBe(0);
    }

    const xlsxRes = await router.dispatch({
      method: 'GET',
      url: `/api/replenishment-workflow/batches/${created.batch.id}/export/molding`,
      responseType: 'arraybuffer',
    });
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers['content-type']).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    const xlsxBytes = xlsxRes.data as Uint8Array;
    expect(Array.from(xlsxBytes.subarray(0, 4))).toEqual([...ZIP_MAGIC]);
  });
});
