import { memo } from 'react';
import { Check, Lock } from 'lucide-react';
import { useLocale } from '@/i18n';
import {
  getBatchStatusLabel,
  getWorkflowStages,
  type ReplenishmentBatchViewDto,
  type WorkflowStageNumber,
} from './workflow-api';

export interface WorkflowStepperProps {
  batch: ReplenishmentBatchViewDto;
  activeStage: WorkflowStageNumber;
  maxReachedStage: WorkflowStageNumber;
  onSelectStage: (stage: WorkflowStageNumber) => void;
}

export const WorkflowStepper = memo(function WorkflowStepper({
  batch,
  activeStage,
  maxReachedStage,
  onSelectStage,
}: WorkflowStepperProps) {
  const { locale, t, tf, td } = useLocale();
  const isArchived = batch.status === 'archived';
  const statusLabel = getBatchStatusLabel(batch.status, locale);
  const stages = getWorkflowStages(locale);

  return (
    <section
      className="rw-stepper-card"
      aria-label={t('补货下单 6 阶段流程进度', '6-Stage Replenishment Workflow Progress')}
    >
      <div className="rw-stepper-batch-bar">
        <div className="rw-stepper-batch-ident">
          <strong className="font-mono">{batch.batchCode}</strong>
          {batch.title && <span className="rw-stepper-batch-title">{td(batch.title)}</span>}
          <span className={`rw-batch-status-pill is-${batch.status}`}>
            {statusLabel}
          </span>
        </div>
        <div className="rw-stepper-batch-meta font-mono">
          <span>{tf('下单日 {date}', 'Order {date}', { date: batch.orderDate })}</span>
          <span>{tf('快照 {date}', 'Snapshot {date}', { date: batch.snapshotDate })}</span>
          {batch.prevBatchId && <span>{t('已关联上一版决策', 'Linked Previous Batch')}</span>}
        </div>
      </div>

      <ol className="rw-stepper-track">
        {stages.map((item) => {
          const isCurrent = item.stage === activeStage;
          const isReachable = isArchived || item.stage <= maxReachedStage;
          const isCompleted =
            isArchived ||
            item.stage < maxReachedStage ||
            (batch.status === 'archived' && item.stage === 6);

          return (
            <li
              key={item.stage}
              className={`rw-stepper-step${isCurrent ? ' is-current' : ''}${
                isCompleted ? ' is-completed' : ''
              }${!isReachable ? ' is-locked' : ''}`}
            >
              <button
                type="button"
                className="rw-stepper-btn"
                disabled={!isReachable}
                aria-current={isCurrent ? 'step' : undefined}
                title={
                  isReachable
                    ? tf('切换查看 {title}', 'Switch to {title}', { title: item.title })
                    : t('完成前置阶段检查后解锁此阶段', 'Complete previous stage checks to unlock')
                }
                onClick={() => {
                  if (isReachable) onSelectStage(item.stage);
                }}
              >
                <span className="rw-stepper-node font-mono">
                  {isCompleted && !isCurrent ? (
                    <Check size={12} aria-hidden="true" />
                  ) : !isReachable ? (
                    <Lock size={11} aria-hidden="true" />
                  ) : (
                    item.stage
                  )}
                </span>
                <span className="rw-stepper-text">
                  <span className="rw-stepper-title">{item.shortTitle}</span>
                  <span className="rw-stepper-sub">{item.subtitle}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
});

export default WorkflowStepper;
