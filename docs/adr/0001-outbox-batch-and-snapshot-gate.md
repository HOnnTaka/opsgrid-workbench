# ADR-0001: PG-First Maintenance Outbox, 60s Echo Suppression, and Snapshot Publish Gate

- Status: Accepted
- Date: 2026-12-14
- Owners: Backend Platform & Data Integrity
- Related: [0001_postgres_outbox_and_audit_trigger.sql](../migrations/0001_postgres_outbox_and_audit_trigger.sql), [store.ts](../../server/demo-engine/store.ts), [router.ts](../../server/demo-engine/router.ts), [maintenance-batch.ts](../../shared/maintenance-batch.ts), [demo-engine-contract.spec.ts](../../test/unit/demo-engine-contract.spec.ts)

## Context

OpsGrid persists five operational maintenance domains (`allocation`, `style-location`, `target`, `size-curve`, `calculation-config`) inside PostgreSQL while mirroring edits to an external collaborative spreadsheet via asynchronous callbacks. Without strict coordination, dual writes exhibit four failure modes:

1. Concurrent maintenance submissions on the same domain race and leave stale values in downstream read models.
2. External API timeouts or partial batch writes split database state from mirror state.
3. Mirror webhook echoes arrive out of order within seconds of an authoritative write and threaten to overwrite newer PostgreSQL rows.
4. Publishing a new daily inventory snapshot during an unresolved mirror sync leaks inconsistent ratios or config parameters into replenishment runs.

## Decision

Establish PostgreSQL (and the isomorphic `DemoEngineStore` state machine in standalone mode) as the transactional authority via a three-part coordination contract:

1. **PG-First Commit with Keyed Advisory Locks and Asynchronous Outbox (`202 Accepted`)**
   - In production SQL ([0001_postgres_outbox_and_audit_trigger.sql](../migrations/0001_postgres_outbox_and_audit_trigger.sql)), every domain write acquires concurrency protection, records a batch row in `opsgrid_maintenance_batches` (`blocks_snapshot = true`, stage `'outbox_pending'`), and enqueues work in `opsgrid_maintenance_outbox`. Workers dequeue non-conflicting jobs via `fn_opsgrid_claim_outbox_jobs` using `FOR UPDATE SKIP LOCKED` and array overlap checks on `business_keys`.
   - In the isomorphic TypeScript runtime ([store.ts](../../server/demo-engine/store.ts)), `KeyedAdvisoryLockManager` serializes submissions per `maintenance:<domain>` key, commits the state immediately (`databaseCommitted: true`), returns HTTP `202` from `POST /api/daily-inventory/maintenance-batches`, and executes external verification asynchronously.

2. **BEFORE Mirror Guard and AFTER 60-Second Echo Fingerprint Dedupe**
   - `fn_opsgrid_guard_outbox_mirror` intercepts `BEFORE INSERT OR UPDATE OR DELETE` events on all five domain tables. Trusted dispatcher writes pass immediately via `current_setting('app.opsgrid_outbox_write', true) = '1'`, while external mirror echoes matching `opsgrid_outbox_mirror_guards.stale_fields_list` are suppressed (`RETURN NULL`) and flagged with `needs_authority_check = true`.
   - `fn_opsgrid_audit_echo_dedupe` (and `DemoEngineStore.checkAndRecordEcho` with canonical FNV-1a JSON fingerprints) suppresses duplicate callbacks carrying an identical payload fingerprint within a `60`-second window while incrementing `dedupe_hits`.

3. **Transactional `409 SNAPSHOT_BLOCKED` Publish Gate and Fault Recovery**
   - `fn_opsgrid_assert_snapshot_gate` acquires `pg_advisory_xact_lock` and raises `SNAPSHOT_BLOCKED` (SQLSTATE `55000`) whenever any batch has `blocks_snapshot = true` or sits in `outbox_pending` / `processing` / `outbox_failed`.
   - In [router.ts](../../server/demo-engine/router.ts), `POST /api/daily-inventory/history/generate` returns HTTP `409` with `{ code: 'SNAPSHOT_BLOCKED', activeVersion, blockingBatches }` until the operator resolves blocked batches via `POST /api/daily-inventory/maintenance-batches/:id/retry`, `/reconcile`, or `/discard`.
   - Three fault modes (`write_timeout`, `readback_mismatch`, `echo_conflict`) are deterministically testable through the API and verified in [demo-engine-contract.spec.ts](../../test/unit/demo-engine-contract.spec.ts).

## Consequences

- Snapshot consumers always read a self-consistent `manifest.version` and `decisionsV2` bundle even when external mirror networks degrade.
- Operators gain full receipt visibility, audit logs, and deterministic retry/reconcile/discard remediation without restarting servers or manually editing tables.
