import { AlertTriangle, RefreshCw, Settings } from 'lucide-react';
import './daily-inventory.css';

export function shouldBypassOfflineGuard(routeKey: string): boolean {
  return routeKey === 'historySnapshots' || routeKey === 'admin';
}

export function LoadingState({
  progress,
}: {
  progress?: { value: number; label: string; detail?: string; active?: boolean };
}) {
  return (
    <div
      className="lt-loading-placeholder daily-inventory-loading-state"
      aria-live="polite"
    >
      <div
        className="lt-loading-spinner loading-spinner"
        aria-hidden="true"
      >
        <span className="spinner-inner" />
      </div>
      <strong>{progress?.label || '正在加载数据…'}</strong>
      {progress?.detail ? (
        <span className="snapshot-loading-detail">{progress.detail}</span>
      ) : (
        <span className="snapshot-loading-detail">请稍候…</span>
      )}
      {progress && (
        <>
          <div
            className="snapshot-loading-track"
            role="progressbar"
            aria-valuenow={progress.value}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="snapshot-loading-fill"
              style={{ width: `${Math.min(100, Math.max(0, progress.value))}%` }}
            />
          </div>
          <span className="snapshot-loading-percent">{Math.min(100, Math.max(0, progress.value))}%</span>
        </>
      )}
    </div>
  );
}

export function OfflineState({
  error,
  reload,
  onOpenAdmin,
}: {
  error?: string;
  reload: () => Promise<void> | Promise<unknown>;
  onOpenAdmin?: () => void;
}) {
  return (
    <div className="lt-empty-placeholder daily-inventory-offline-state">
      <AlertTriangle
        size={32}
        style={{ color: 'var(--lt-color-alarm-red)' }}
      />
      <h3>暂时无法连接数据服务</h3>
      <p>{error || '无法读取库存数据，请检查网络或重试。'}</p>
      <div className="daily-inventory-offline-actions">
        <button className="hud-btn offline-retry-btn" onClick={() => void reload()}>
          <RefreshCw size={14} />
          重新加载
        </button>
        {onOpenAdmin && (
          <button className="hud-btn hud-btn-ghost" onClick={onOpenAdmin}>
            <Settings size={14} />
            前往系统管理
          </button>
        )}
      </div>
    </div>
  );
}

export function PageChunkLoadingState({
  pageName = '页面',
}: {
  pageName?: string;
}) {
  return (
    <div
      className="lt-loading-placeholder page-chunk-loading-state"
      aria-live="polite"
    >
      <div
        className="lt-loading-spinner page-chunk-spinner"
        aria-hidden="true"
      >
        <span className="spinner-inner" />
      </div>
      <strong>正在加载 {pageName}…</strong>
      <span className="page-chunk-label">请稍候…</span>
    </div>
  );
}
