# ADR-0003: Client-Side IndexedDB Image Cache and Bounded Thumbnail Pipeline

- Status: Accepted
- Date: 2026-12-14
- Owners: Frontend Performance & Data Visualization
- Related: [inventory-image-cache-db.ts](../../client/src/pages/DailyInventory/inventory-image-cache-db.ts), [spu-card-thumbnail.ts](../../client/src/pages/DailyInventory/spu-card-thumbnail.ts), [inventory-image-source.ts](../../client/src/pages/DailyInventory/inventory-image-source.ts), [getAxiosForBackend.ts](../../client/src/platform-kit/utils/getAxiosForBackend.ts)

## Context

Operations grids and Excel workbooks render hundreds of SPU thumbnails (`480px` cards) alongside higher-resolution (`1280px`) detail previews and workbook exports. Direct external image URLs face two recurring issues:

1. Cross-origin image URLs often expire or hit rate limits during batch scrolling and multi-tab switching across `Operations`, `Home`, `Hierarchy`, and `Rankings`.
2. Naive browser caching either loads unscaled multi-megabyte originals into memory or caches HTML error/auth redirect responses (`<!DOCTYPE html>...`) as broken binary blobs.
3. Repeated IndexedDB `readwrite` LRU timestamp updates per read caused transaction lock contention under fast virtual scrolling.

## Decision

Implement a two-tier memory + IndexedDB binary caching pipeline backed by the isomorphic thumbnail endpoint:

1. **Zero-Lock Read Path and FIFO Pruning (`daily_inventory_image_cache_v3`)**
   - [inventory-image-cache-db.ts](../../client/src/pages/DailyInventory/inventory-image-cache-db.ts) stores records in object store `images` (`keyPath: 'url'`) with a single `savedAt` index, separating full export Base64 entries (`url`) from display thumbnail `Blob` entries (`blob:["<variant>","<url>"]`).
   - Reads use `readonly` IndexedDB transactions (with `memoryFallback` fallback for headless tests and incognito modes without IndexedDB), eliminating write-lock contention during scrolling.
   - Capacity enforcement runs lazily every `PRUNE_CHECK_INTERVAL = 100` writes and trims the oldest `PRUNE_BATCH_SIZE = 1000` keys when total entries exceed `MAX_CACHE_ENTRIES = 10000` using W3C-compliant `index.getAllKeys(null, PRUNE_BATCH_SIZE)`.
   - Legacy `daily_inventory_image_cache_v1` and `daily_inventory_image_cache_v2` stores are cleaned up asynchronously `5000ms` after DB open.

2. **Strict Stream and Payload Validation**
   - `isValidImageBase64` rejects empty strings, `<svg>` payloads (`PHN2Zy`), HTML documents (`PCFET0NU`, `PGh0bWw`), JSON error payloads (`eyJ`), and non-Base64 prefixes.
   - `isValidThumbnailBlob` verifies non-empty `image/*` MIME types (excluding `image/svg+xml`) bounded by variant limits (`512 KiB` for `spu-card-480-78`, `768 KiB` for `spu-full-1280-85`).

3. **Bounded Memory LRU, Single-Flight Deduplication, and Isomorphic PNG Proxy**
   - [spu-card-thumbnail.ts](../../client/src/pages/DailyInventory/spu-card-thumbnail.ts) maintains an `800`-entry in-memory Blob cache (`MAX_MEMORY_ENTRIES = 800`) paired with reference-counted `ObjectURL` leases (`acquireSpuThumbnailObjectUrl`) so revoked URLs never flicker mid-render.
   - In-flight deduplication collapses concurrent card requests to one lookup/fetch, enforces a `1500ms` IndexedDB timeout (`CACHE_LOOKUP_TIMEOUT_MS`), caps concurrent proxy requests at `PROXY_CONCURRENCY = 6`, and persists to IndexedDB (`rememberSpuThumbnail`) only after successful decode.
   - [getAxiosForBackend.ts](../../client/src/platform-kit/utils/getAxiosForBackend.ts) routes `/api/daily-inventory/image-thumb` seamlessly to either Express (`GET /api/daily-inventory/image-thumb`) or the local Demo Engine (`server/demo-engine/`), returning crisp deterministic PNG blobs in offline showcase builds.

## Consequences

- SPU cards and workbook exports resolve instantaneously from memory/IDB after first load, without write-amplification freezes or cached HTML error poison pills.
- Static GitHub Pages deployments render authentic binary PNG thumbnails offline without external CDN availability.
