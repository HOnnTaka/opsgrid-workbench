import { Search, AlertTriangle, ShieldCheck, X } from 'lucide-react';
import type { InventoryApprovalRequest } from '@shared/api.interface';
import { INVENTORY_CONFIG_CHANGE_DOMAIN_LABELS } from '@shared/api.interface';
import { ApprovalUserAvatar } from './ApprovalUserAvatar';
import {
  filterApprovalRequests,
  formatApprovalDateTime,
  getApprovalStatusText,
} from './approval-center-utils';

export interface ApprovalMasterListProps {
  requests: InventoryApprovalRequest[];
  selectedRequestId?: string;
  onSelectRequest: (id: string, item: InventoryApprovalRequest) => void;
  statusFilter: 'all' | 'pending' | 'approved' | 'rejected';
  onStatusFilterChange: (status: 'all' | 'pending' | 'approved' | 'rejected') => void;
  searchKeyword: string;
  onSearchKeywordChange: (keyword: string) => void;
}

export default function ApprovalMasterList({
  requests,
  selectedRequestId,
  onSelectRequest,
  statusFilter,
  onStatusFilterChange,
  searchKeyword,
  onSearchKeywordChange,
}: ApprovalMasterListProps) {
  const filteredRequests = filterApprovalRequests(
    requests,
    statusFilter,
    searchKeyword,
  );

  const counts = {
    total: requests.length,
    pending: requests.filter((r) => r.status === 'pending').length,
    approved: requests.filter((r) => r.status === 'approved').length,
    rejected: requests.filter((r) => r.status === 'rejected').length,
  };

  return (
    <section className="approval-master-pane">
      {/* 筛选与搜索控制台 */}
      <div className="approval-master-controls">
        <div className="approval-status-tabs">
          <button
            type="button"
            className={`approval-status-tab ${statusFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => onStatusFilterChange('all')}
          >
            全部 <em>{counts.total}</em>
          </button>
          <button
            type="button"
            className={`approval-status-tab ${statusFilter === 'pending' ? 'is-active' : ''}`}
            onClick={() => onStatusFilterChange('pending')}
          >
            待审批 <em>{counts.pending}</em>
          </button>
          <button
            type="button"
            className={`approval-status-tab ${statusFilter === 'approved' ? 'is-active' : ''}`}
            onClick={() => onStatusFilterChange('approved')}
          >
            已通过 <em>{counts.approved}</em>
          </button>
          <button
            type="button"
            className={`approval-status-tab ${statusFilter === 'rejected' ? 'is-active' : ''}`}
            onClick={() => onStatusFilterChange('rejected')}
          >
            已驳回 <em>{counts.rejected}</em>
          </button>
        </div>

        <div className="approval-search-bar">
          <Search size={14} className="approval-search-icon" />
          <input
            className="approval-search-input"
            value={searchKeyword}
            onChange={(e) => onSearchKeywordChange(e.target.value)}
            placeholder="搜索标题、申请人、单号…"
          />
          {searchKeyword && (
            <button
              type="button"
              className="approval-search-clear"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={() => onSearchKeywordChange('')}
              aria-label="清空搜索"
              title="清空搜索"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* 审批单列表容器 */}
      <div className="approval-request-scroll-list">
        {filteredRequests.length > 0 ? (
          filteredRequests.map((item) => {
            const isSelected = selectedRequestId === item.id;
            const domain = String(item.formData?.domain || '');
            const domainLabel =
              (INVENTORY_CONFIG_CHANGE_DOMAIN_LABELS as Record<string, string>)[domain] ||
              (item.title.includes('定位')
                ? '定位维护'
                : item.title.includes('目标')
                  ? '目标维护'
                  : item.title.includes('比例')
                    ? '比例维护'
                    : '补货审批');
            const cardTitle =
              item.title && item.title.trim().length > 1
                ? item.title
                : item.title && /^\d+$/.test(item.title.trim())
                  ? `${domainLabel} #${item.title.trim()}`
                  : item.title || `${domainLabel}申请`;

            return (
              <article
                key={item.id}
                id={`approval-request-${item.id}`}
                className={`approval-master-card ${isSelected ? 'is-selected' : ''}`}
                onClick={() => onSelectRequest(item.id, item)}
              >
                <div className="approval-card-top">
                  <span className="approval-domain-pill">{domainLabel}</span>
                  <span className={`approval-status-tag ${item.status}`}>
                    {getApprovalStatusText(item.status)}
                  </span>
                </div>
                <strong className="approval-card-title" title={item.title}>{cardTitle}</strong>
                <div className="approval-card-meta">
                  <div className="approval-meta-requester">
                    <ApprovalUserAvatar
                      userId={item.requester}
                      userName={item.requesterName}
                      size={18}
                    />
                    <span>{item.requesterName || item.requester}</span>
                  </div>
                  <span className="approval-meta-time">
                    {formatApprovalDateTime(item.submittedAt)}
                  </span>
                </div>
                {item.notificationError && (
                  <div className="approval-card-alert-line" title={item.notificationError}>
                    <AlertTriangle size={12} />
                    <span>通知发送失败</span>
                  </div>
                )}
              </article>
            );
          })
        ) : (
          <div className="approval-list-empty">
            <ShieldCheck size={28} />
            <strong>无匹配审批单</strong>
            <p>未找到符合当前筛选条件的审批记录。</p>
          </div>
        )}
      </div>
    </section>
  );
}
