import { useState } from 'react';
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

function statusLabel(status: InventoryApprovalRequest['status']) {
  return {
    pending: '待审批',
    approved: '已通过',
    rejected: '已驳回',
    withdrawn: '已撤回',
  }[status];
}

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('zh-CN', { hour12: false });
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
  const [copied, setCopied] = useState(false);
  const [showAllUpdates, setShowAllUpdates] = useState(false);

  if (!item) {
    return (
      <section className="approval-detail-pane">
        <div className="approval-detail-empty-selection">
          <div className="approval-empty-illustration">
            <FileEdit size={36} />
          </div>
          <h3>请选择左侧审批单</h3>
          <p>
            点击左侧审批列表中的卡片，即可在此查看完整的申请数据、配置变更对比与审批流转进度。
          </p>
        </div>
      </section>
    );
  }

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(item.id);
      setCopied(true);
      toast.success('审批单号已复制');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('复制失败');
    }
  };

  const currentStep = item.workflowSteps?.[item.currentStep ?? 0];
  const domain = String(item.formData?.domain || '');
  const domainLabel =
    (INVENTORY_CONFIG_CHANGE_DOMAIN_LABELS as Record<string, string>)[domain] ||
    (item.title.includes('定位')
      ? '定位维护'
      : item.title.includes('目标')
        ? '目标维护'
        : item.title.includes('比例')
          ? '比例维护'
          : '配置变更');

  return (
    <section className="approval-detail-pane">
      <div className="approval-detail-container">
        {/* 详情头部卡片 */}
        <div className="approval-detail-header-card">
          <div className="approval-detail-header-top">
            <div className="approval-detail-title-group">
              <span className="approval-domain-badge">{domainLabel}</span>
              <h2 className="approval-detail-title">{item.title}</h2>
              <span className={`approval-status-badge ${item.status}`}>
                {statusLabel(item.status)}
              </span>
            </div>

            <div className="approval-detail-id-wrap">
              <span className="approval-detail-id-label">审批单号：</span>
              <code className="approval-detail-id-code">{item.id}</code>
              <button
                type="button"
                className="approval-copy-id-btn"
                onClick={() => void copyId()}
                title="复制审批单号"
              >
                <Copy size={12} />
                {copied ? '已复制' : '复制'}
              </button>
            </div>
          </div>

          {item.notificationError && (
            <div className="approval-detail-notify-alert">
              <AlertTriangle size={15} />
              <div>
                <strong>卡片通知发送异常</strong>
                <span>{item.notificationError}</span>
              </div>
            </div>
          )}

          <div className="approval-metrics-grid">
            <div className="approval-metric-item">
              <span className="approval-metric-label">申请人</span>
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
              <span className="approval-metric-label">提交时间</span>
              <strong className="approval-metric-val">
                {formatDate(item.submittedAt)}
              </strong>
            </div>
            <div className="approval-metric-item">
              <span className="approval-metric-label">变更规模</span>
              <strong className="approval-metric-val">
                {change?.updates?.length
                  ? `${change.updates.length} 项变更`
                  : item.formData?.changeCount
                    ? `${item.formData.changeCount} 项`
                    : '单条配置'}
              </strong>
            </div>
            <div className="approval-metric-item">
              <span className="approval-metric-label">生效状态</span>
              <strong className="approval-metric-val">
                {item.status === 'approved'
                  ? '已审核通过并入库'
                  : item.status === 'rejected'
                    ? '已被驳回'
                    : '待管理员审核'}
              </strong>
            </div>
          </div>

          {currentStep && item.status === 'pending' && (
            <div className="approval-detail-step-hint">
              <span className="approval-detail-step-index">
                第 {(item.currentStep ?? 0) + 1} 步
              </span>
              <strong>{currentStep.name}</strong>
              <span className="approval-detail-step-role">
                待 {INVENTORY_ROLE_LABELS[currentStep.roleId] || currentStep.roleId} 处理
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
                  <strong>申请表单明细</strong>
                  <span className="approval-updates-remark-tag">
                    共 {Object.keys(item.formData).length} 项表单字段
                  </span>
                </div>
              </div>
              <div className="approval-form-data-grid">
                {Object.entries(item.formData).map(([key, val]) => {
                  if (key === 'domain' || key === 'changeCount') return null;
                  return (
                    <div key={key} className="approval-form-data-item">
                      <span className="approval-form-data-label">{key}</span>
                      <strong className="approval-form-data-val">
                        {val !== null && val !== undefined && val !== ''
                          ? String(val)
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
                <strong>配置变更对比明细 ({change.updates.length} 项)</strong>
                {change.remark && (
                  <span className="approval-updates-remark-tag">
                    申请说明：{change.remark}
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
                    ? '收起部分项'
                    : `展开全部 (${change.updates.length} 项)`}
                </button>
              )}
            </div>

            <div className="approval-table-responsive">
              <table className="approval-modern-table">
                <thead>
                  <tr>
                    <th style={{ width: '48px' }}>序号</th>
                    <th style={{ width: '130px' }}>款号 (SPU)</th>
                    <th style={{ width: '240px', minWidth: '200px' }}>颜色 / 规格</th>
                    <th style={{ width: '110px' }}>变更维度</th>
                    <th>具体调整前后对比 (Before → After)</th>
                  </tr>
                </thead>
                <tbody>
                  {(showAllUpdates
                    ? change.updates
                    : change.updates.slice(0, 15)
                  ).map((update: any, idx: number) => {
                    const parsed = parseConfigUpdateItem(update);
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
                              {displayPositionDiffs.map((diff, dIdx) => (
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
                                  <span
                                    className={`approval-diff-after is-${
                                      diff.after === '淘汰'
                                        ? 'weed-out'
                                        : diff.after === '保留'
                                          ? 'keep'
                                          : 'other'
                                    }`}
                                  >
                                    {diff.after}
                                  </span>
                                </div>
                              ))}
                              {parsed.statusDiff && (
                                <div className="approval-country-diff-tag is-highlight">
                                  <span className="approval-diff-country">
                                    商品状态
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
                                原目标：{String(parsed.targetDiff.before)} {parsed.targetDiff.unit}
                              </span>
                              <ArrowRight size={12} className="approval-diff-arrow" />
                              <strong className="approval-metric-diff-after">
                                调整为：{String(parsed.targetDiff.after)} {parsed.targetDiff.unit}
                              </strong>
                            </div>
                          ) : parsed.ratioDiff ? (
                            <div className="approval-metric-diff-box">
                              <span>原比例：{String(parsed.ratioDiff.before)}</span>
                              <ArrowRight size={12} className="approval-diff-arrow" />
                              <strong className="approval-metric-diff-after">
                                调整为：{String(parsed.ratioDiff.after)}
                              </strong>
                            </div>
                          ) : (
                            <div className="approval-diff-tags-wrap">
                              {parsed.extraParams.map(({ key: k, value: v }) => (
                                <span key={k} className="approval-generic-diff-chip">
                                  {k}: {v}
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
                <span>还有 {change.updates.length - 15} 项变更记录未展开</span>
                <button
                  type="button"
                  className="hud-btn hud-btn-ghost approval-btn-sm"
                  onClick={() => setShowAllUpdates(true)}
                >
                  查看全部 {change.updates.length} 项
                </button>
              </div>
            )}
          </div>
        )}

        {/* 流转历史记录 */}
        <div className="approval-actions-card">
          <strong className="approval-actions-heading">流转审批记录</strong>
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
                          submit: '提交申请',
                          approve: '审批通过',
                          reject: '审批驳回',
                          withdraw: '已撤回',
                        }[actItem.action] || actItem.action}
                      </span>
                      <span className="approval-timeline-date">
                        {formatDate(actItem.actedAt)}
                      </span>
                    </div>
                    {actItem.comment && (
                      <p className="approval-timeline-comment">
                        {actItem.comment}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="approval-actions-empty">暂无流转审批操作记录</p>
          )}
        </div>

        {/* 底部吸底操作栏（仅待处理状态出现） */}
        {item.status === 'pending' && (
          <div className="approval-sticky-action-bar">
            {canAct ? (
              <>
                <div className="approval-action-comment-box">
                  <span className="approval-comment-label">驳回原因批注</span>
                  <input
                    className="approval-action-input"
                    value={rejectComment}
                    onChange={(e) => onRejectCommentChange(e.target.value)}
                    placeholder="若需驳回，请在此详细填写驳回原因（必填）"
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
                    <span>驳回申请</span>
                  </button>
                  <button
                    type="button"
                    className="hud-btn hud-btn-primary approval-action-btn approval-action-btn-approve"
                    disabled={actingId === item.id}
                    onClick={() => void onAct(item, 'approve')}
                  >
                    <CheckCircle2 size={14} />
                    <span>{actingId === item.id ? '审批中…' : '通过审批'}</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="approval-no-perm-hint">
                <ShieldAlert size={14} />
                <span>您当前角色暂无该节点的审批权限，仅供查看单据详情与流转进度。</span>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
