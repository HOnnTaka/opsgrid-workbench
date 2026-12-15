import { useCallback, useEffect, useRef, useState } from 'react';
import { LoaderCircle, X } from 'lucide-react';
import { MAINTENANCE_DISCARDABLE_STAGES, MAINTENANCE_DISCARDED_MESSAGE, MAINTENANCE_SAVED_MESSAGE, MAINTENANCE_TERMINAL_STAGES, type MaintenanceDomain, type MaintenanceReceipt } from '@shared/maintenance-batch';
import { MAINTENANCE_PROGRESS_EVENT, MAINTENANCE_SAVED_EVENT, announce, discardMaintenanceBatch, isMaintenanceBatchInFlight, markPendingUnregistered, markPendingCompleted, pendingMaintenance, queryMaintenanceBatch, receiptErrorText, retryMaintenanceBatch } from './maintenance-batch-service';
import { tStatic, tfStatic, useLocale } from '@/i18n';

const DOMAIN_LABELS: Record<MaintenanceDomain, { zh: string; en: string }> = {
  allocation: { zh: '返单比例', en: 'Alloc Ratios' },
  'style-location': { zh: '款色定位', en: 'Style Positioning' },
  target: { zh: '月度目标', en: 'Monthly Targets' },
  'size-curve': { zh: '尺码曲线', en: 'Size Curves' },
  'calculation-config': { zh: '计算配置', en: 'Calc Config' },
};

const STAGE_LABELS: Partial<Record<MaintenanceReceipt['stage'], { zh: string; en: string }>> = {
  queued: { zh: '排队中', en: 'Queued' },
  validating: { zh: '校验中', en: 'Validating' },
  writing: { zh: '写入多维表', en: 'Writing to sheet' },
  verifying: { zh: '回读核验', en: 'Verifying' },
  committing: { zh: '提交数据库', en: 'Committing' },
  outbox_pending: { zh: '数据库已提交，等待多维表核验', en: 'Committed, awaiting sheet verification' },
  outbox_failed: { zh: '多维表回写失败', en: 'Sheet write-back failed' },
  validation_failed: { zh: '写入前校验未通过', en: 'Pre-write validation failed' },
  base_failed: { zh: '多维表未完成', en: 'Sheet write incomplete' },
  database_failed: { zh: '数据库未提交', en: 'Database commit failed' },
  conflict: { zh: '版本或原值冲突', en: 'Version or value conflict' },
};

// 接口异常时可能把 {error:{code,message,...}} 信封当回执返回，缺 requestId/stage 的载荷必须丢弃，否则整页崩成错误边界。
function toReceipt(value: unknown, domain: MaintenanceDomain): MaintenanceReceipt | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<MaintenanceReceipt> & { error?: unknown };
  if (typeof candidate.requestId !== 'string' || typeof candidate.stage !== 'string') return null;
  if (candidate.domain !== domain) return null;
  return { ...(value as MaintenanceReceipt), error: receiptErrorText(candidate.error) || null };
}

export function MaintenanceSaveStatus({ domain, requestId }: { domain: 'style-location' | 'target'; requestId?: string }) {
  const { locale, t } = useLocale();
  const [receipt, setReceipt] = useState<MaintenanceReceipt | null>(null);

  useEffect(() => {
    const receive = (event: Event) => {
      const next = toReceipt((event as CustomEvent<unknown>).detail, domain);
      if (next && next.requestId === requestId) setReceipt(next);
    };
    window.addEventListener(MAINTENANCE_PROGRESS_EVENT, receive);
    return () => window.removeEventListener(MAINTENANCE_PROGRESS_EVENT, receive);
  }, [domain, requestId]);

  const current = receipt?.requestId === requestId ? receipt : null;
  const stage = current?.stage;
  const name = domain === 'style-location' ? t('款式定位', 'Positioning') : t('月度目标', 'Monthly Targets');
  const stageObj = stage ? STAGE_LABELS[stage] : undefined;
  const phase =
    stage === 'synced'
      ? t('正在刷新数据', 'Refreshing data')
      : stageObj
        ? (locale === 'en' ? stageObj.en : stageObj.zh)
        : stage || t('正在提交', 'Submitting');
  const total = current?.total ?? 0;
  const count = stage === 'writing' ? current?.written : stage === 'verifying' ? current?.verified : undefined;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/30 px-3 py-2 text-sm">
      <span role="status" className="inline-flex items-center gap-2">
        <LoaderCircle aria-hidden="true" className="size-4 text-primary motion-safe:animate-spin" />
        {name}：{phase}{total > 0 && count !== undefined ? ` ${count}/${total}` : ''}
      </span>
      {total > 0 && count !== undefined && (
        <progress className="w-28 accent-primary" aria-label={`${name}${phase}`} max={total} value={count} />
      )}
    </div>
  );
}

export function MaintenanceProgress({ domain, canManage = false, onSaved }: { domain: MaintenanceDomain; canManage?: boolean; onSaved?: () => void }) {
  const { locale, t, tf, td } = useLocale();
  const [batches, setBatches] = useState<Record<string, MaintenanceReceipt>>({});
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState<string | null>(null);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  const failureCountRef = useRef<Map<string, number>>(new Map());
  const notFoundCountRef = useRef<Map<string, number>>(new Map());
  const autoDismissTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismissBatch = useCallback((requestId: string) => {
    const existing = autoDismissTimersRef.current.get(requestId);
    if (existing) {
      clearTimeout(existing);
      autoDismissTimersRef.current.delete(requestId);
    }
    setBatches((previous) => {
      if (!previous[requestId]) return previous;
      const next = { ...previous };
      delete next[requestId];
      return next;
    });
  }, []);

  useEffect(() => {
    let active = true;
    let refreshing = false;
    const lastStages = new Map<string, string>();
    const failures = failureCountRef.current;
    const notFound = notFoundCountRef.current;
    const timers = autoDismissTimersRef.current;

    const install = (payload: unknown) => {
      if (!active) return;
      const receipt = toReceipt(payload, domain);
      if (!receipt) return;
      const prior = lastStages.get(receipt.requestId);
      // 放弃是前端发起的终态：轮询已停，不能再被放弃前发出的旧回执覆盖回冲突状态。
      if (receipt.stage !== 'discarded' && lastStages.get(receipt.requestId) === 'discarded') return;
      lastStages.set(receipt.requestId, receipt.stage);
      failures.delete(receipt.requestId);
      notFound.delete(receipt.requestId);
      setBatches((previous) => {
        const prev = previous[receipt.requestId];
        if (
          prev &&
          prev.stage === receipt.stage &&
          prev.written === receipt.written &&
          prev.verified === receipt.verified &&
          prev.error === receipt.error
        ) {
          return previous;
        }
        return { ...previous, [receipt.requestId]: receipt };
      });
      if (receipt.stage === 'synced') {
        markPendingCompleted(receipt.requestId);
        const directlySaving = (domain === 'style-location' || domain === 'target') && isMaintenanceBatchInFlight(receipt.requestId);
        if (prior && prior !== 'synced' && !directlySaving) {
          onSavedRef.current?.();
        }
      }

      // 已保存或已放弃等终态提示展示 5 秒后自动淡出消失，避免长期常驻占位
      if (receipt.stage === 'synced' || receipt.stage === 'discarded') {
        const existingTimer = timers.get(receipt.requestId);
        if (existingTimer) clearTimeout(existingTimer);
        const timerId = setTimeout(() => {
          dismissBatch(receipt.requestId);
        }, 5000);
        timers.set(receipt.requestId, timerId);
      } else {
        const existingTimer = timers.get(receipt.requestId);
        if (existingTimer) {
          clearTimeout(existingTimer);
          timers.delete(receipt.requestId);
        }
      }
    };
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      const pendingIds = pendingMaintenance(domain);
      for (const requestId of pendingIds) {
        if (!active) break;
        const prior = lastStages.get(requestId);
        if (prior && MAINTENANCE_TERMINAL_STAGES.includes(prior as MaintenanceReceipt['stage'])) continue;
        const failCount = failures.get(requestId) || 0;
        if (failCount >= 3) continue;
        try {
          const receipt = await queryMaintenanceBatch(requestId);
          announce(receipt);
          install(receipt);
          if (active && error) setError('');
        } catch (err: unknown) {
          const status = (err as { response?: { status?: number } })?.response?.status;
          if (status === 404) {
            // 连续三次 404 后停止查询，为刷新前发出的保存请求留出登记时间。
            const notFoundCount = (notFound.get(requestId) || 0) + 1;
            if (notFoundCount >= 3) {
              markPendingUnregistered(requestId);
              failures.delete(requestId);
              notFound.delete(requestId);
            } else {
              notFound.set(requestId, notFoundCount);
            }
          } else {
            notFound.delete(requestId);
            failures.set(requestId, failCount + 1);
            if (active && failCount === 0) {
              setError(tStatic('批次进度暂不可用，未重复提交保存。', 'Batch progress temporarily unavailable; not resubmitted.'));
            }
          }
        }
      }
      refreshing = false;
    };
    // 事件 detail 来自全局广播，可能缺失或不是回执；统一交给 install 按 domain 过滤。
    const receive = (event: Event) => install((event as CustomEvent<unknown>).detail);
    const saved = (event: Event) => install((event as CustomEvent<unknown>).detail);
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 2500);
    window.addEventListener(MAINTENANCE_PROGRESS_EVENT, receive);
    window.addEventListener(MAINTENANCE_SAVED_EVENT, saved);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener(MAINTENANCE_PROGRESS_EVENT, receive);
      window.removeEventListener(MAINTENANCE_SAVED_EVENT, saved);
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
    };
  }, [dismissBatch, domain]);

  const batchList = Object.values(batches).slice(-3);
  if (batchList.length === 0 && !error) return null;

  return (
    <div className="space-y-2 text-xs text-muted-foreground" aria-live="polite">
      {batchList.map((batch) => (
        <div
          key={batch.requestId}
          data-request-id={batch.requestId}
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card p-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground">
              {DOMAIN_LABELS[batch.domain] ? (locale === 'en' ? DOMAIN_LABELS[batch.domain].en : DOMAIN_LABELS[batch.domain].zh) : t('配置保存', 'Config Save')}
            </span>
            <span>
              {batch.stage === 'synced'
                ? td(MAINTENANCE_SAVED_MESSAGE)
                : batch.stage === 'discarded'
                  ? td(MAINTENANCE_DISCARDED_MESSAGE)
                  : tf(
                      '{stage}：已写入 {w}/{t}，已核验 {v}/{t}',
                      '{stage}: written {w}/{t}, verified {v}/{t}',
                      {
                        stage: STAGE_LABELS[batch.stage] ? (locale === 'en' ? STAGE_LABELS[batch.stage]!.en : STAGE_LABELS[batch.stage]!.zh) : batch.stage,
                        w: batch.written,
                        v: batch.verified,
                        t: batch.total,
                      },
                    )}
            </span>
            {batch.error && <span className="text-destructive">{td(batch.error)}</span>}
            {canManage && batch.stage !== 'synced' && batch.stage !== 'discarded' && MAINTENANCE_TERMINAL_STAGES.includes(batch.stage) && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    void retryMaintenanceBatch(batch.requestId).catch((failure: Error) => setError(failure.message));
                  }}
                >
                  {t('重试保存', 'Retry Save')}
                </button>
                {batch.blocksSnapshot && batch.stage !== 'outbox_failed' && (
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      void retryMaintenanceBatch(batch.requestId, true).catch((failure: Error) => setError(failure.message));
                    }}
                  >
                    {t('按多维表最新值核对', 'Reconcile with Sheet')}
                  </button>
                )}
                {!batch.written && !batch.writeStartedAt && MAINTENANCE_DISCARDABLE_STAGES.includes(batch.stage) && (
                  confirming === batch.requestId ? (
                    <button
                      type="button"
                      className="text-destructive"
                      title={t('不会写入任何数据；放弃后不再重试，也不再阻塞快照更新', 'No writes performed; discarding stops retries and unblocks snapshots')}
                      onClick={() => {
                        setConfirming(null);
                        setError('');
                        void discardMaintenanceBatch(batch.requestId).catch((failure: Error) => setError(failure.message));
                      }}
                    >
                      {t('确认放弃', 'Confirm Discard')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      title={t('未写入任何数据；放弃后不再重试，也不再阻塞快照', 'No writes performed; discard to unblock snapshots')}
                      onClick={() => setConfirming(batch.requestId)}
                    >
                      {t('放弃本次记录', 'Discard Batch')}
                    </button>
                  )
                )}
              </>
            )}
          </div>
          <button
            type="button"
            className="inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onClick={() => dismissBatch(batch.requestId)}
            title={t('关闭提示', 'Dismiss')}
            aria-label={t('关闭提示', 'Dismiss')}
          >
            <X size={13} />
          </button>
        </div>
      ))}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
