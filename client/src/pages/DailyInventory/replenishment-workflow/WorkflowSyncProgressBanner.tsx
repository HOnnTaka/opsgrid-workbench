import { memo, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  LoaderCircle,
  RotateCcw,
  SkipForward,
} from 'lucide-react';
import type {
  WorkflowArchiveExcelProgressDto,
  WorkflowSyncProgressDto,
  WorkflowSyncTaskKind,
  WorkflowSyncTaskState,
} from '@shared/replenishment-workflow';
import { useLocale } from '@/i18n';
import { Button } from '@/components/ui/button';
import { translateWorkflowDynamicText } from './workflow-api';

export interface UseWorkflowSyncProgressOptions {
  batchId: string;
  active: boolean;
  backgroundArchiveRunning?: boolean;
  allowedKinds?: readonly WorkflowSyncTaskKind[];
  onBackgroundArchiveFinished?: (finalState: 'done' | 'error') => void | Promise<void>;
}

export interface UseWorkflowSyncProgressResult {
  progress: WorkflowSyncProgressDto | null;
  elapsedSeconds: number;
  visible: boolean;
}

/** 跨阶段防重复弹窗记录表（key = `${batchId}:${updatedAt}:${state}`）。 */
const notifiedArchiveEventKeys = new Map<string, true>();

function markArchiveEventNotified(key: string): boolean {
  if (notifiedArchiveEventKeys.has(key)) {
    return false;
  }
  if (notifiedArchiveEventKeys.size >= 200) {
    const oldest = notifiedArchiveEventKeys.keys().next().value;
    if (oldest) notifiedArchiveEventKeys.delete(oldest);
  }
  notifiedArchiveEventKeys.set(key, true);
  return true;
}

/**
 * 统一轮询 `/batches/:id/sync-progress`，同时跟踪前台多维表操作进度与后台并行 Excel 归档进度。
 * 前台 `active` 结束时主动补拉终态并清理残余 `running` 状态，杜绝永久转圈；按 `taskId` 过滤旧任务。
 */
export function useWorkflowSyncProgress({
  batchId,
  active,
  backgroundArchiveRunning = false,
  allowedKinds,
  onBackgroundArchiveFinished,
}: UseWorkflowSyncProgressOptions): UseWorkflowSyncProgressResult {
  const [progress, setProgress] = useState<WorkflowSyncProgressDto | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [recentlyDone, setRecentlyDone] = useState(false);

  const prevActiveRef = useRef(false);
  const activeRef = useRef(active);
  activeRef.current = active;
  const startedAtRef = useRef<number>(0);
  const ignoreTaskIdRef = useRef<string | null>(null);
  const latestTaskIdRef = useRef<string | null>(null);
  const doneTimerRef = useRef<number | null>(null);
  const lastArchiveStateRef = useRef<WorkflowSyncTaskState | null>(null);
  const fetchSeqRef = useRef(0);
  const appliedSeqRef = useRef(0);
  const batchEpochRef = useRef(0);
  const allowedKindsRef = useRef(allowedKinds);
  allowedKindsRef.current = allowedKinds;
  const onArchiveFinishedRef = useRef(onBackgroundArchiveFinished);
  onArchiveFinishedRef.current = onBackgroundArchiveFinished;
  latestTaskIdRef.current = progress?.taskId ?? null;

  const clearDoneTimer = () => {
    if (doneTimerRef.current !== null) {
      window.clearTimeout(doneTimerRef.current);
      doneTimerRef.current = null;
    }
  };

  const armRecentlyDone = () => {
    setRecentlyDone(true);
    clearDoneTimer();
    doneTimerRef.current = window.setTimeout(() => {
      setRecentlyDone(false);
      doneTimerRef.current = null;
    }, 5000);
  };

  /**
   * 前台补拉与后台轮询共用同一归档状态处理入口，防止补拉先消费终态导致回调永久跳过。
   */
  const handleArchiveStateTransition = async (
    currentBatchId: string,
    nextArchive: WorkflowArchiveExcelProgressDto | null | undefined,
  ) => {
    const nextArchiveState = nextArchive?.state ?? null;
    if (!nextArchive || !nextArchiveState) return;
    if (
      !activeRef.current &&
      nextArchiveState !== lastArchiveStateRef.current &&
      (nextArchiveState === 'done' || nextArchiveState === 'error')
    ) {
      lastArchiveStateRef.current = nextArchiveState;
      if (nextArchiveState === 'done') {
        armRecentlyDone();
      }
      const notifyKey = `${currentBatchId}:${nextArchive.updatedAt ?? ''}:${nextArchiveState}`;
      if (markArchiveEventNotified(notifyKey)) {
        await Promise.resolve(onArchiveFinishedRef.current?.(nextArchiveState));
      }
    } else if (nextArchiveState === 'running' || !activeRef.current) {
      lastArchiveStateRef.current = nextArchiveState;
    }
  };

  useEffect(() => {
    batchEpochRef.current += 1;
    fetchSeqRef.current = 0;
    appliedSeqRef.current = 0;
    latestTaskIdRef.current = null;
    setProgress(null);
    setElapsedMs(0);
    setRecentlyDone(false);
    prevActiveRef.current = false;
    startedAtRef.current = 0;
    ignoreTaskIdRef.current = null;
    lastArchiveStateRef.current = null;
    clearDoneTimer();
  }, [batchId]);

  useEffect(() => {
    const wasActive = prevActiveRef.current;
    prevActiveRef.current = active;

    if (active && !wasActive) {
      ignoreTaskIdRef.current = latestTaskIdRef.current;
      startedAtRef.current = Date.now();
      setProgress(null);
      setElapsedMs(0);
      setRecentlyDone(false);
      clearDoneTimer();
      return undefined;
    }

    if (!active && wasActive && batchId) {
      let aborted = false;
      const controller = new AbortController();
      const catchupEpoch = batchEpochRef.current;
      const catchupSeq = ++fetchSeqRef.current;
      void (async () => {
        try {
          const { getBatchSyncProgress } = await import('./workflow-api');
          const finalSnap = await getBatchSyncProgress(batchId, controller.signal);
          if (aborted || catchupEpoch !== batchEpochRef.current) return;
          if (
            finalSnap &&
            (!allowedKindsRef.current?.length ||
              allowedKindsRef.current.includes(finalSnap.kind)) &&
            finalSnap.taskId !== ignoreTaskIdRef.current &&
            (finalSnap.state === 'done' || finalSnap.state === 'error') &&
            catchupSeq >= appliedSeqRef.current
          ) {
            appliedSeqRef.current = catchupSeq;
            setProgress(finalSnap);
            if (finalSnap.state === 'done' && finalSnap.archiveExcel?.state !== 'running') {
              armRecentlyDone();
            }
            await handleArchiveStateTransition(batchId, finalSnap.archiveExcel);
            return;
          }
        } catch {
          // 忽略补拉中止与网络瞬断
        }
        if (!aborted && catchupEpoch === batchEpochRef.current && catchupSeq >= appliedSeqRef.current) {
          setProgress((prev) => (prev?.state === 'running' ? null : prev));
        }
      })();
      return () => {
        aborted = true;
        controller.abort();
      };
    }

    if (!active && !backgroundArchiveRunning) {
      startedAtRef.current = 0;
    }
    return undefined;
  }, [active, backgroundArchiveRunning, batchId]);

  useEffect(() => () => clearDoneTimer(), []);

  useEffect(() => {
    if (!active && !backgroundArchiveRunning) {
      return undefined;
    }

    const startTs = startedAtRef.current || Date.now();
    startedAtRef.current = startTs;
    setElapsedMs(Math.max(0, Date.now() - startTs));
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - startTs);
    }, 200);

    return () => window.clearInterval(timer);
  }, [active, backgroundArchiveRunning, batchId]);

  useEffect(() => {
    const shouldPoll = active || backgroundArchiveRunning;
    if (!shouldPoll || !batchId) {
      return undefined;
    }

    let cancelled = false;
    let pollTimer: number | null = null;
    const pollEpoch = batchEpochRef.current;
    const abortController = new AbortController();
    const pollIntervalMs = active ? 550 : 1000;

    const pollOnce = async () => {
      const seq = ++fetchSeqRef.current;
      try {
        const { getBatchSyncProgress } = await import('./workflow-api');
        const next = await getBatchSyncProgress(batchId, abortController.signal);
        if (cancelled || pollEpoch !== batchEpochRef.current || !next) return;
        if (seq < appliedSeqRef.current) return;

        const kinds = allowedKindsRef.current;
        if (active && kinds && kinds.length > 0 && !kinds.includes(next.kind)) {
          return;
        }
        if (active && ignoreTaskIdRef.current && next.taskId === ignoreTaskIdRef.current) {
          return;
        }

        appliedSeqRef.current = seq;
        setProgress(next);

        if (next.state === 'done' && next.archiveExcel?.state !== 'running') {
          armRecentlyDone();
        }

        await handleArchiveStateTransition(batchId, next.archiveExcel);
      } catch {
        // 轮询遇取消或瞬断时静默重试
      }
    };

    const runPollLoop = async () => {
      await pollOnce();
      if (!cancelled && pollEpoch === batchEpochRef.current) {
        pollTimer = window.setTimeout(() => {
          void runPollLoop();
        }, pollIntervalMs);
      }
    };

    void runPollLoop();

    return () => {
      cancelled = true;
      abortController.abort();
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer);
        pollTimer = null;
      }
    };
  }, [active, backgroundArchiveRunning, batchId]);

  const isVisible =
    active ||
    backgroundArchiveRunning ||
    recentlyDone ||
    progress?.state === 'error' ||
    progress?.archiveExcel?.state === 'error';

  return {
    progress,
    elapsedSeconds: Math.max(0, elapsedMs / 1000),
    visible: Boolean(isVisible),
  };
}

export interface WorkflowSyncProgressBannerProps {
  active: boolean;
  progress: WorkflowSyncProgressDto | null;
  fallbackTitle: string;
  elapsedSeconds?: number;
  archiveStatus?: WorkflowSyncTaskState;
  archiveProgress?: Omit<WorkflowArchiveExcelProgressDto, 'state'> | null;
  onRetryArchive?: () => void;
  retryingArchive?: boolean;
  retryDisabled?: boolean;
  standalone?: boolean;
}

export const WorkflowSyncProgressBanner = memo(
  function WorkflowSyncProgressBanner({
    active,
    progress,
    fallbackTitle,
    elapsedSeconds = 0,
    archiveStatus,
    archiveProgress,
    onRetryArchive,
    retryingArchive = false,
    retryDisabled = false,
    standalone = false,
  }: WorkflowSyncProgressBannerProps) {
    const { locale, t, tf } = useLocale();
    const resolvedArchive =
      progress?.archiveExcel ??
      (archiveStatus && archiveStatus !== 'idle'
        ? {
            state: archiveStatus,
            completedCount:
              archiveProgress?.completedCount ?? (archiveStatus === 'done' ? 4 : 0),
            totalCount: archiveProgress?.totalCount ?? 4,
            currentLabel:
              archiveProgress?.currentLabel ??
              (archiveStatus === 'done'
                ? t('定稿 Excel 已全部生成并归档', 'All finalized Excel files generated and archived')
                : archiveStatus === 'error'
                  ? t('定稿 Excel 后台生成失败', 'Background Excel archiving failed')
                  : t('正在后台并行生成定稿 Excel…', 'Generating finalized Excel files in background...')),
            errorMessage: archiveProgress?.errorMessage ?? null,
            updatedAt: archiveProgress?.updatedAt ?? '',
          }
        : null);

    const archiveIsRunning = resolvedArchive?.state === 'running';
    const archiveIsError = resolvedArchive?.state === 'error';
    const isError = progress?.state === 'error' || archiveIsError;
    const isRunning = active || archiveIsRunning;
    const displayPercent = active
      ? progress?.percent ?? 12
      : progress?.state === 'done'
        ? 100
        : progress?.percent ?? 0;
    const displayTitle = progress?.currentStepLabel
      ? translateWorkflowDynamicText(progress.currentStepLabel, locale)
      : fallbackTitle;
    const displayDetail = progress?.detail
      ? translateWorkflowDynamicText(progress.detail, locale)
      : progress?.detail;

    const showArchiveBar = Boolean(
      resolvedArchive &&
        (resolvedArchive.state === 'running' ||
          resolvedArchive.state === 'error' ||
          (resolvedArchive.state === 'done' && !active)),
    );
    const isSingleArchiveOnly =
      progress?.kind === 'archive_excel' && (progress?.steps.length ?? 0) <= 1;
    const showMainBar =
      !(isSingleArchiveOnly && showArchiveBar) &&
      Boolean(
        active ||
          progress?.state === 'error' ||
          (progress?.state === 'done' && (progress?.steps.length ?? 0) > 0),
      );

    if (!showMainBar && !showArchiveBar) {
      return null;
    }

    const archivePercent = resolvedArchive
      ? resolvedArchive.state === 'done'
        ? 100
        : resolvedArchive.totalCount > 0
          ? Math.max(
              10,
              Math.min(
                96,
                Math.round(
                  (resolvedArchive.completedCount / resolvedArchive.totalCount) * 100,
                ),
              ),
            )
          : 20
      : 0;

    const bannerDone =
      !isRunning &&
      !isError &&
      (progress?.state === 'done' || resolvedArchive?.state === 'done');

    return (
      <div
        className={`rw-progress-banner${standalone ? ' is-standalone' : ''}${
          isError ? ' is-error' : ''
        }${bannerDone ? ' is-done' : ''}`}
        role="status"
        aria-live="polite"
      >
        {showMainBar && (
          <>
            <div className="rw-progress-head">
              <div className="rw-progress-title-group">
                {active ? (
                  <LoaderCircle size={14} className="animate-spin rw-progress-icon" />
                ) : progress?.state === 'error' ? (
                  <AlertTriangle size={14} className="rw-progress-icon is-error" />
                ) : (
                  <CheckCircle2 size={14} className="rw-progress-icon is-done" />
                )}
                <strong>{displayTitle}</strong>
                {displayDetail && (
                  <span className="rw-progress-detail">{displayDetail}</span>
                )}
              </div>
              <div className="rw-progress-meta font-mono">
                {elapsedSeconds > 0 && (
                  <span>
                    {tf('已用 {seconds}s', '{seconds}s elapsed', {
                      seconds: elapsedSeconds.toFixed(1),
                    })}
                  </span>
                )}
                <span>{displayPercent}%</span>
              </div>
            </div>

            <div className="rw-progress-track" aria-hidden="true">
              <div
                className="rw-progress-fill"
                style={{ width: `${Math.max(4, Math.min(100, displayPercent))}%` }}
              />
            </div>

            {progress && progress.steps.length > 0 && (
              <div className="rw-progress-steps">
                {progress.steps.map((step) => {
                  const stepLabel = translateWorkflowDynamicText(step.label, locale);
                  const stepDetail = step.detail
                    ? translateWorkflowDynamicText(step.detail, locale)
                    : step.detail;
                  return (
                    <span
                      key={step.key}
                      className={`rw-progress-step is-${step.status}`}
                      title={stepDetail || stepLabel}
                    >
                      {step.status === 'running' ? (
                        <LoaderCircle size={11} className="animate-spin" />
                      ) : step.status === 'done' ? (
                        <CheckCircle2 size={11} />
                      ) : step.status === 'skipped' ? (
                        <SkipForward size={11} />
                      ) : step.status === 'error' ? (
                        <AlertTriangle size={11} />
                      ) : (
                        <Circle size={11} />
                      )}
                      <span>{stepLabel}</span>
                      {stepDetail && (
                        <em className="rw-progress-step-detail font-mono">
                          {stepDetail}
                        </em>
                      )}
                    </span>
                  );
                })}
              </div>
            )}
          </>
        )}

        {showArchiveBar && resolvedArchive && (
          <div className={showMainBar ? 'rw-progress-subarchive' : ''}>
            <div className="rw-progress-head">
              <div className="rw-progress-title-group">
                {resolvedArchive.state === 'running' ? (
                  <LoaderCircle size={13} className="animate-spin rw-progress-icon" />
                ) : resolvedArchive.state === 'error' ? (
                  <AlertTriangle size={13} className="rw-progress-icon is-error" />
                ) : (
                  <CheckCircle2 size={13} className="rw-progress-icon is-done" />
                )}
                <span>{translateWorkflowDynamicText(resolvedArchive.currentLabel, locale)}</span>
                {resolvedArchive.errorMessage && (
                  <span className="rw-progress-error-text">
                    {translateWorkflowDynamicText(resolvedArchive.errorMessage, locale)}
                  </span>
                )}
              </div>
              <div className="rw-progress-meta font-mono">
                {!showMainBar && elapsedSeconds > 0 && (
                  <span>
                    {tf('已用 {seconds}s', '{seconds}s elapsed', {
                      seconds: elapsedSeconds.toFixed(1),
                    })}
                  </span>
                )}
                <span>
                  {tf('Excel 归档 {done} / {total}', 'Excel Archive {done} / {total}', {
                    done: resolvedArchive.completedCount,
                    total: resolvedArchive.totalCount,
                  })}
                </span>
                {resolvedArchive.state === 'error' && onRetryArchive && (
                  <Button
                    type="button"
                    variant="outline"
                    className="rw-inline-action-btn rw-progress-retry-btn"
                    disabled={retryDisabled || retryingArchive}
                    onClick={onRetryArchive}
                  >
                    {retryingArchive ? (
                      <LoaderCircle size={11} className="animate-spin" />
                    ) : (
                      <RotateCcw size={11} />
                    )}
                    <span>{t('重试生成', 'Retry Export')}</span>
                  </Button>
                )}
              </div>
            </div>
            <div className="rw-progress-track is-compact" aria-hidden="true">
              <div
                className={`rw-progress-fill${
                  resolvedArchive.state === 'error' ? ' is-error' : ''
                }`}
                style={{ width: `${Math.max(4, Math.min(100, archivePercent))}%` }}
              />
            </div>
          </div>
        )}
      </div>
    );
  },
);
