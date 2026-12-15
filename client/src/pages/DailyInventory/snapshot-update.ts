import type { SnapshotManifest } from './types';

export type SnapshotUpdateNotice =
  | { state: 'syncing'; readyAt: string | null }
  | { state: 'available'; manifest: SnapshotManifest }
  | { state: 'refreshing'; manifest: SnapshotManifest }
  | { state: 'ready'; manifest: SnapshotManifest }
  | { state: 'failed'; manifest: SnapshotManifest; message: string };

export type PreferredSnapshot = {
  version: string;
  serverActiveVersion: string;
};

/**
 * The outer response always represents the server-side active snapshot.
 * Remove update-only metadata before using it as the startup install target.
 */
export function resolveActiveSnapshotManifest(
  manifest: SnapshotManifest,
): SnapshotManifest {
  const activeManifest = { ...manifest };
  delete activeManifest.latestVersion;
  delete activeManifest.latestManifest;
  return activeManifest;
}

/**
 * The management endpoint can return the active historical manifest as the
 * outer object. Prefer the explicit newest manifest and keep compatibility
 * with older responses that only exposed latestVersion.
 */
export function resolveLatestSnapshotManifest(
  manifest: SnapshotManifest,
): SnapshotManifest {
  if (manifest.latestManifest?.version) return manifest.latestManifest;
  if (manifest.latestVersion && manifest.latestVersion !== manifest.version) {
    return {
      ...manifest,
      version: manifest.latestVersion,
      latestVersion: undefined,
      latestManifest: undefined,
    };
  }
  return manifest;
}

export function resolveSnapshotUpdateNotice(
  currentVersion: string | undefined,
  manifest: SnapshotManifest,
): SnapshotUpdateNotice | undefined {
  const latestManifest = resolveLatestSnapshotManifest(manifest);
  if (!latestManifest.ready)
    return { state: 'syncing', readyAt: latestManifest.readyAt };
  if (latestManifest.version === currentVersion) return undefined;
  return { state: 'available', manifest: latestManifest };
}

/**
 * A user-triggered refresh to the newest live snapshot is a local preference.
 * Keep it across reloads while the server-side active version has not changed.
 * A later administrator activate/restore operation changes that baseline and
 * therefore takes precedence over the local preference.
 */
export function shouldKeepPreferredSnapshot(
  cachedManifest: SnapshotManifest,
  preference: PreferredSnapshot | undefined,
  activeManifest: SnapshotManifest,
): boolean {
  return Boolean(
    preference &&
    preference.version === cachedManifest.version &&
    preference.serverActiveVersion === activeManifest.version,
  );
}
