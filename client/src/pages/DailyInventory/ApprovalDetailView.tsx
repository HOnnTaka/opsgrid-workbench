import { useState } from 'react';
import { useLocale } from '@/i18n';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  FileEdit,
  FileText,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  ActOnInventoryApprovalRequestInput,
  InventoryApprovalRequest,
  InventoryConfigChange,
} from '@shared/api.interface';
import { INVENTORY_CONFIG_CHANGE_DOMAIN_LABELS } from '@shared/api.interface';
import { INVENTORY_ROLE_LABELS } from '@shared/inventory-access';
import { ApprovalUserAvatar } from './ApprovalUserAvatar';
import {
  formatApprovalDateTime,
  getApprovalStatusText,
  parseConfigUpdateItem,
} from './approval-center-utils';

export interface ApprovalDetailViewProps {
  item?: InventoryApprovalRequest;
  detail?: InventoryApprovalRequest;
  change?: InventoryConfigChange | null;
  canAct: boolean;
  actingId?: string;
  rejectComment: string;
  onRejectCommentChange: (comment: string) => void;
  onAct: (
    item: InventoryApprovalRequest,
    action: ActOnInventoryApprovalRequestInput['action'],
  ) => Promise<void>;
}

export default function ApprovalDetailView({
  item,
  detail,
  change,
  canAct,
  actingId,
  rejectComment,
  onRejectCommentChange,
  onAct,
}: ApprovalDetailViewProps) {
  const { locale, t, tf, td, tr } = useLocale();
  const [copied, setCopied] = useState(false);
  const [showAllUpdates, setShowAllUpdates] = useState(false);

  if (!item) {
    return (
      <section className="approval-detail-pane">
        <div className="approval-detail-empty-selection">
          <div className="approval-empty-illustration">
            <FileEdit size={36} />
          </div>
          <h3>{t('请选择左侧审批单', 'Select an approval request')}</h3>
          <p>
            {t(
              '点击左侧审批列表中的卡片，即可在此查看完整的申请数据、配置变更对比与审批流转进度。',
              'Select a card from the list on the left to inspect request details, config change diffs, and approval timeline.',
            )}
          </p>
        </div>
      </section>
    );
  }

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(item.id);
      setCopied(true);
      toast.success(t('审批单号已复制', 'Request ID copied'));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t('复制失败', 'Copy failed'));
    }
  };

  const currentStep = item.workflowSteps?.[item.currentStep ?? 0];
  const domain = String(item.formData?.domain || '');
  const rawDomainLabel =
    (INVENTORY_CONFIG_CHANGE_DOMAIN_LABELS as Record<string, string>)[domain] ||
    (item.title.includes('定位')
      ? '定位维护'
      : item.title.includes('目标')
        ? '目标维护'
        : item.title.includes('比例')
          ? '比例维护'
          : '配置变更');
  const domainLabel = td(rawDomainLabel);

  return (
    <section className="approval-detail-pane">
      <div className="approval-detail-container">
        {/* 详情头部卡片 */}
        <div className="approval-detail-header-card">
          <div className="approval-detail-header-top">
            <div className="approval-detail-title-group">
              <span className="approval-domain-badge">{domainLabel}</span>
              <h2 className="approval-detail-title">{td(item.title)}</h2>
              <span className={`approval-status-badge ${item.status}`}>
                {getApprovalStatusText(item.status, locale)}
              </span>
            </div>

            <div className="approval-detail-id-wrap">
              <span className="approval-detail-id-label">{t('审批单号：', 'Request ID:')}</span>
              <code className="approval-detail-id-code">{item.id}</code>
              <button
                type="button"
                className="approval-copy-id-btn"
                onClick={() => void copyId()}
                title={t('复制审批单号', 'Copy request ID')}
              >
                <Copy size={12} />
                {copied ? t('已复制', 'Copied') : t('复制', 'Copy')}
              </button>
            </div>
          </div>

          {item.notificationError && (
            <div className="approval-detail-notify-alert">
              <AlertTriangle size={15} />
              <div>
                <strong>{t('卡片通知发送异常', 'Card notification error')}</strong>
                <span>{td(item.notificationError)}</span>
              </div>
            </div>
          )}

          <div className="approval-metrics-grid">
            <div className="approval-metric-item">
              <span className="approval-metric-label">{t('申请人', 'Requester')}</span>
              <strong className="approval-metric-val approval-metric-actor">
                <ApprovalUserAvatar
                  userId={item.requester}
                  userName={item.requesterName}
                  size={18}
                />
                <span>{item.requesterName || item.requester}</span>
              </strong>
            </div>
            <div className="approval-metric-item">
              <span className="approval-metric-label">{t('提交时间', 'Submitted At')}</span>
              <strong className="approval-metric-val">
                {formatApprovalDateTime(item.submittedAt, locale)}
              </strong>
            </div>
            <div className="approval-metric-item">
              <span className="approval-metric-label">{t('变更规模', 'Change Scope')}</span>
              <strong className="approval-metric-val">
                {change?.updates?.length
                  ? tf('{count} 项变更', '{count} changes', { count: change.updates.length })
                  : item.formData?.changeCount
                    ? tf('{count} 项', '{count} items', { count: Number(item.formData.changeCount) })
                    : t('单条配置', 'Single Item')}
              </strong>
            </div>
            <div className="approval-metric-item">
              <span className="approval-metric-label">{t('生效状态', 'Effect Status')}</span>
              <strong className="approval-metric-val">
                {item.status === 'approved'
                  ? t('已审核通过并入库', 'Approved & Applied')
                  : item.status === 'rejected'
                    ? t('已被驳回', 'Rejected')
                    : t('待管理员审核', 'Pending Admin Review')}
              </strong>
            </div>
          </div>

          {currentStep && item.status === 'pending' && (
            <div className="approval-detail-step-hint">
              <span className="approval-detail-step-index">
                {tf('第 {step} 步', 'Step {step}', { step: (item.currentStep ?? 0) + 1 })}
              </span>
              <strong>{td(currentStep.name)}</strong>
              <span className="approval-detail-step-role">
                {tf('待 {role} 处理', 'Pending {role}', {
                  role: tr(INVENTORY_ROLE_LABELS[currentStep.roleId] || currentStep.roleId),
                })}
              </span>
            </div>
          )}
        </div>

        {/* 通用工作流表单明细（如日销补货等非三维配置变更） */}
        {(!change?.updates || change.updates.length === 0) &&
          item.formData &&
          Object.keys(item.formData).length > 0 && (
            <div className="approval-updates-card">
              <div className="approval-updates-header-row">
                <div className="approval-updates-title-group">
                  <FileText size={15} />
                  <strong>{t('申请表单明细', 'Form Details')}</strong>
                  <span className="approval-updates-remark-tag">
                    {tf('共 {count} 项表单字段', '{count} form fields', {
                      count: Object.keys(item.formData).length,
                    })}
                  </span>
                </div>
              </div>
              <div className="approval-form-data-grid">
                {Object.entries(item.formData).map(([key, val]) => {
                  if (key === 'domain' || key === 'changeCount') return null;
                  return (
                    <div key={key} className="approval-form-data-item">
                      <span className="approval-form-data-label">{td(key)}</span>
                      <strong className="approval-form-data-val">
                        {val !== null && val !== undefined && val !== ''
                          ? td(String(val))
                          : '—'}
                      </strong>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

        {/* 配置变更明细 - 结构化对比 */}
        {change?.updates && change.updates.length > 0 && (
          <div className="approval-updates-card">
            <div className="approval-updates-header-row">
              <div className="approval-updates-title-group">
                <strong>
                  {tf('配置变更对比明细 ({count} 项)', 'Config Change Diff ({count})', {
                    count: change.updates.length,
                  })}
                </strong>
                {change.remark && (
                  <span className="approval-updates-remark-tag">
                    {tf('申请说明：{remark}', 'Note: {remark}', { remark: td(change.remark) })}
                  </span>
                )}
              </div>
              {change.updates.length > 15 && (
                <button
                  type="button"
                  className="hud-btn hud-btn-ghost approval-btn-sm"
                  onClick={() => setShowAllUpdates((prev) => !prev)}
                >
                  {showAllUpdates
                    ? t('收起部分项', 'Collapse')
                    : tf('展开全部 ({count} 项)', 'Expand All ({count})', {
                        count: change.updates.length,
                      })}
                </button>
              )}
            </div>

            <div className="approval-table-responsive">
              <table className="approval-modern-table">
                <thead>
                  <tr>
                    <th style={{ width: '48px' }}>{t('序号', '#')}</th>
                    <th style={{ width: '130px' }}>{t('款号 (SPU)', 'Style (SPU)')}</th>
                    <th style={{ width: '240px', minWidth: '200px' }}>{t('颜色 / 规格', 'Color / Spec')}</th>
                    <th style={{ width: '110px' }}>{t('变更维度', 'Dimension')}</th>
                    <th>{t('具体调整前后对比 (Before → After)', 'Change Comparison (Before → After)')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(showAllUpdates
                    ? change.updates
                    : change.updates.slice(0, 15)
                  ).map((update: any, idx: number) => {
                    const parsed = parseConfigUpdateItem(update, locale);
                    const hasPositionOrStatus =
                      parsed.positionDiffs.length > 0 || Boolean(parsed.statusDiff);
                    const changedPositionDiffs = parsed.positionDiffs.filter((d) => d.isChanged);
                    const displayPositionDiffs =
                      changedPositionDiffs.length > 0 ? changedPositionDiffs : parsed.positionDiffs;

                    return (
                      <tr key={idx}>
                        <td className="approval-table-idx">{idx + 1}</td>
                        <td className="approval-table-spu">{parsed.spu}</td>
                          <td className="approval-table-color" style={{ whiteSpace: 'nowrap' }}>
                            {parsed.color}
                          </td>
                        <td className="approval-table-dim">
                          <span className="approval-dim-badge">
                            {parsed.dimensionLabel}
                          </span>
                        </td>
                        <td className="approval-table-diff-cell">
                          {hasPositionOrStatus ? (
                            <div className="approval-diff-tags-wrap">
                              {displayPositionDiffs.map((diff, dIdx) => {
                                const tierClass =
                                  diff.tierKind ||
                                  (diff.after === '淘汰'
                                    ? 'weed-out'
                                    : diff.after === '保留'
                                      ? 'keep'
                                      : 'other');
                                return (
                                  <div
                                    key={dIdx}
                                    className={`approval-country-diff-tag ${
                                      diff.isChanged ? 'is-highlight' : ''
                                    }`}
                                  >
                                    <span className="approval-diff-country">
                                      {diff.label}
                                    </span>
                                    <span className="approval-diff-before">
                                      {diff.before}
                                    </span>
                                    <ArrowRight
                                      size={10}
                                      className="approval-diff-arrow"
                                    />
                                    <span className={`approval-diff-after is-${tierClass}`}>
                                      {diff.after}
                                    </span>
                                  </div>
                                );
                              })}
                              {parsed.statusDiff && (
                                <div className="approval-country-diff-tag is-highlight">
                                  <span className="approval-diff-country">
                                    {t('商品状态', 'Product Status')}
                                  </span>
                                  <span className="approval-diff-before">
                                    {parsed.statusDiff.before}
                                  </span>
                                  <ArrowRight
                                    size={10}
                                    className="approval-diff-arrow"
                                  />
                                  <span className="approval-diff-after is-other">
                                    {parsed.statusDiff.after}
                                  </span>
                                </div>
                              )}
                            </div>
                          ) : parsed.targetDiff ? (
                            <div className="approval-metric-diff-box">
                              <span>
                                {tf('原目标：{value} {unit}', 'Previous: {value} {unit}', {
                                  value: String(parsed.targetDiff.before),
                                  unit: parsed.targetDiff.unit,
                                })}
                              </span>
                              <ArrowRight size={12} className="approval-diff-arrow" />
                              <strong className="approval-metric-diff-after">
                                {tf('调整为：{value} {unit}', 'New: {value} {unit}', {
                                  value: String(parsed.targetDiff.after),
                                  unit: parsed.targetDiff.unit,
                                })}
                              </strong>
                            </div>
                          ) : parsed.ratioDiff ? (
                            <div className="approval-metric-diff-box">
                              <span>
                                {tf('原比例：{value}', 'Previous: {value}', {
                                  value: String(parsed.ratioDiff.before),
                                })}
                              </span>
                              <ArrowRight size={12} className="approval-diff-arrow" />
                              <strong className="approval-metric-diff-after">
                                {tf('调整为：{value}', 'New: {value}', {
                                  value: String(parsed.ratioDiff.after),
                                })}
                              </strong>
                            </div>
                          ) : (
                            <div className="approval-diff-tags-wrap">
                              {parsed.extraParams.map(({ key: k, value: v }) => (
                                <span key={k} className="approval-generic-diff-chip">
                                  {td(k)}: {td(v)}
                                  </span>
                                ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {!showAllUpdates && change.updates.length > 15 && (
              <div className="approval-updates-expand-footer">
                <span>
                  {tf('还有 {count} 项变更记录未展开', '{count} more changes hidden', {
                    count: change.updates.length - 15,
                  })}
                </span>
                <button
                  type="button"
                  className="hud-btn hud-btn-ghost approval-btn-sm"
                  onClick={() => setShowAllUpdates(true)}
                >
                  {tf('查看全部 {count} 项', 'View All {count}', {
                    count: change.updates.length,
                  })}
                </button>
              </div>
            )}
          </div>
        )}

        {/* 流转历史记录 */}
        <div className="approval-actions-card">
          <strong className="approval-actions-heading">{t('流转审批记录', 'Approval Timeline')}</strong>
          {detail?.actions && detail.actions.length > 0 ? (
            <div className="approval-timeline">
              {detail.actions.map((actItem) => (
                <div className="approval-timeline-row" key={actItem.id}>
                  <div className="approval-timeline-avatar-wrap">
                    <ApprovalUserAvatar
                      userId={actItem.actor}
                      userName={actItem.actorName}
                      size={24}
                    />
                    {actItem.action === 'approve' ? (
                      <CheckCircle2 size={12} className="approval-timeline-status-icon text-success" />
                    ) : actItem.action === 'reject' ? (
                      <XCircle size={12} className="approval-timeline-status-icon text-destructive" />
                    ) : null}
                  </div>
                  <div className="approval-timeline-body">
                    <div className="approval-timeline-header">
                      <strong className="approval-timeline-actor">
                        {actItem.actorName || actItem.actor}
                      </strong>
                      <span
                        className={`approval-action-badge is-${actItem.action}`}
                      >
                        {{
                          submit: t('提交申请', 'Submitted'),
                          approve: t('审批通过', 'Approved'),
                          reject: t('审批驳回', 'Rejected'),
                          withdraw: t('已撤回', 'Withdrawn'),
                        }[actItem.action] || actItem.action}
                      </span>
                      <span className="approval-timeline-date">
                        {formatApprovalDateTime(actItem.actedAt, locale)}
                      </span>
                    </div>
                    {actItem.comment && (
                      <p className="approval-timeline-comment">
                        {td(actItem.comment)}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="approval-actions-empty">{t('暂无流转审批操作记录', 'No approval actions recorded yet')}</p>
          )}
        </div>

        {/* 底部吸底操作栏（仅待处理状态出现） */}
        {item.status === 'pending' && (
          <div className="approval-sticky-action-bar">
            {canAct ? (
              <>
                <div className="approval-action-comment-box">
                  <span className="approval-comment-label">{t('驳回原因批注', 'Rejection Reason')}</span>
                  <input
                    className="approval-action-input"
                    value={rejectComment}
                    onChange={(e) => onRejectCommentChange(e.target.value)}
                    placeholder={t(
                      '若需驳回，请在此详细填写驳回原因（必填）',
                      'Required if rejecting — explain the reason clearly',
                    )}
                  />
                </div>
                <div className="approval-action-btn-group">
                  <button
                    type="button"
                    className="hud-btn hud-btn-danger approval-action-btn"
                    disabled={actingId === item.id}
                    onClick={() => void onAct(item, 'reject')}
                  >
                    <XCircle size={14} />
                    <span>{t('驳回申请', 'Reject')}</span>
                  </button>
                  <button
                    type="button"
                    className="hud-btn hud-btn-primary approval-action-btn approval-action-btn-approve"
                    disabled={actingId === item.id}
                    onClick={() => void onAct(item, 'approve')}
                  >
                    <CheckCircle2 size={14} />
                    <span>{actingId === item.id ? t('审批中…', 'Processing…') : t('通过审批', 'Approve')}</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="approval-no-perm-hint">
                <ShieldAlert size={14} />
                <span>
                  {t(
                    '您当前角色暂无该节点的审批权限，仅供查看单据详情与流转进度。',
                    'Your role does not have permission to act on this step (view-only).',
                  )}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
