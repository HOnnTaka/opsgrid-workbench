/** 只广播刷新提示；接收方仍向服务端核验 Manifest，不从事件安装数据。 */
export const SNAPSHOT_REFRESH_EVENT = 'inventory-snapshot-refresh';
export const SNAPSHOT_REFRESH_STORAGE_KEY = 'inventory-snapshot-refresh-hint';
export type SnapshotRefreshHint = { version?: string; generationStarted?: boolean; requestedAt: number };

export function publishSnapshotRefreshHint(hint: Omit<SnapshotRefreshHint, 'requestedAt'>): void {
  if (typeof window === 'undefined') return;
  const detail: SnapshotRefreshHint = { ...hint, requestedAt: Date.now() };
  window.dispatchEvent(new CustomEvent(SNAPSHOT_REFRESH_EVENT, { detail }));
  try {
    window.localStorage.setItem(SNAPSHOT_REFRESH_STORAGE_KEY, JSON.stringify(detail));
  } catch {
    // 存储不可用时同标签页事件仍有效。
  }
}
