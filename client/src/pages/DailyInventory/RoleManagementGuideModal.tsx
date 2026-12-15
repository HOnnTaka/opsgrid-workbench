import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ShieldCheck,
  ShieldAlert,
  Copy,
  Check,
  ExternalLink,
  X,
  Info,
  KeyRound,
  Users,
} from 'lucide-react';
import { UniversalLink } from '@/platform-kit/components/UniversalLink';

export interface RoleManagementGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  userName?: string | null;
  userId?: string | null;
  role?: string | null;
  canManage?: boolean;
  roleManageUrl?: string | null;
}

export default function RoleManagementGuideModal({
  isOpen,
  onClose,
  userName,
  userId,
  role,
  canManage = false,
  roleManageUrl = 'https://example.invalid/opsgrid/roles',
}: RoleManagementGuideModalProps) {
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const handleCopyUserId = async () => {
    if (!userId) return;
    try {
      await navigator.clipboard.writeText(userId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = userId;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const roleLabel =
    role === 'inventory_admin'
      ? '管理员 (已获得完整管理权限)'
      : role === 'inventory_operator'
        ? '运营 (具备审批提单权限，无法修改设置与快照)'
        : role === 'inventory_maintainer'
          ? '维护 (目标、比例、定位可直接保存，不可修改设置配置)'
          : '只读 (仅具备只读查看权限)';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="role-guide-modal-backdrop glass-modal-backdrop" onClick={onClose}>
      <div
        className="role-guide-modal glass-modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="role-guide-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="role-guide-modal-header glass-modal-header">
          <div className="role-guide-modal-title-group">
            {canManage ? (
              <ShieldCheck size={18} style={{ color: 'var(--success)' }} />
            ) : (
              <ShieldAlert size={18} style={{ color: 'var(--primary)' }} />
            )}
            <strong id="role-guide-modal-title">OpsGrid 角色分配与管理权限配置指引</strong>
          </div>
          <button
            type="button"
            className="role-guide-modal-close"
            onClick={onClose}
            title="关闭指引"
          >
            <X size={15} />
          </button>
        </div>

        <div className="role-guide-modal-body">
          <div className="role-guide-diag-card">
            <div className="role-guide-diag-row">
              <span className="role-guide-diag-label">当前登录用户</span>
              <span className="role-guide-diag-val">{userName || '未登录 / 未获取'}</span>
            </div>
            <div className="role-guide-diag-row">
              <span className="role-guide-diag-label">用户 ID (userId)</span>
              <span className="role-guide-diag-val">
                <code>{userId || '未知'}</code>
                {userId && (
                  <button
                    type="button"
                    className="role-guide-copy-btn"
                    onClick={() => void handleCopyUserId()}
                    title="点击复制用户 ID"
                  >
                    {copied ? <Check size={11} /> : <Copy size={11} />}
                    {copied ? '已复制' : '复制 ID'}
                  </button>
                )}
              </span>
            </div>
            <div className="role-guide-diag-row">
              <span className="role-guide-diag-label">当前生效权限</span>
              <span
                className="role-guide-diag-val"
                style={{ color: canManage ? 'var(--success)' : 'var(--primary)' }}
              >
                {roleLabel}
              </span>
            </div>
          </div>

          <div className="role-guide-info-banner">
            <Info size={16} />
            <div>
              <strong>如何分配与管理看板角色？</strong>
              <div>
                管理员已可直接在本系统设置的<strong>「角色成员」</strong>面板中，通过「添加」按钮搜索选择人员或行内直接移除成员，改动将实时同步至 OpsGrid 权限底层。若当前账号尚未获得管理员权限，可通过以下途径完成首次授权：
              </div>
            </div>
          </div>

          <div className="role-guide-methods">
            <div className="role-guide-method-card is-primary">
              <div className="role-guide-method-header">
                <div className="role-guide-method-title">
                  <Users size={14} />
                  <span>途径一：在 OpsGrid 工作台直接分配角色（推荐，实时生效）</span>
                </div>
                <span className="role-guide-method-tag tag-recommend">推荐方式</span>
              </div>
              <ol className="role-guide-step-list">
                <li>
                  看向上方工作台顶部工具栏；
                </li>
                <li>
                  在顶部工具栏右侧找到并点击 <strong>[角色与权限]</strong> 盾牌图标（位于「环境变量」右侧）；
                </li>
                <li>
                  按职责选择<strong>「运营」「管理员」或「维护」</strong>；维护角色可直接保存目标、比例和定位，不能修改设置配置；
                </li>
                <li>
                  点击「添加成员」，搜索添加您的姓名（<strong>{userName || '当前账号'}</strong>）并确定；
                </li>
                <li>
                  添加完成后，回到本页面刷新浏览器，即可获得所分配角色的权限，<strong>无需重启服务</strong>。
                </li>
              </ol>
            </div>

            <div className="role-guide-method-card">
              <div className="role-guide-method-header">
                <div className="role-guide-method-title">
                  <KeyRound size={14} />
                  <span>途径二：通过云端环境变量白名单授权（适合快速测试）</span>
                </div>
                <span className="role-guide-method-tag tag-secondary">免改角色</span>
              </div>
              <ol className="role-guide-step-list">
                <li>
                  点击上方控制台工具栏中的 <strong>[环境变量]</strong> 钥匙图标；
                </li>
                <li>
                  找到配置项 <code>INVENTORY_ADMIN_USER_IDS</code>（若不存在则点击右上角「+ 添加」新增）；
                </li>
                <li>
                  将上方复制的当前用户 ID（<code>{userId || '用户ID'}</code>）粘贴至变量值（多个用户用逗号隔开，填 <code>*</code> 则对所有人开放）；
                </li>
                <li>
                  <strong style={{ color: 'var(--warning)' }}>关键提醒：</strong>
                  静态环境变量修改后<strong>不会马上生效</strong>，必须重启服务后刷新页面生效。
                </li>
              </ol>
            </div>
          </div>
        </div>

        <div className="role-guide-modal-footer">
          <UniversalLink
            to={roleManageUrl && !roleManageUrl.includes('feishu') ? roleManageUrl : 'https://example.invalid/opsgrid/roles'}
            target="_blank"
            rel="noopener noreferrer"
            className="admin-platform-link"
            title="前往 OpsGrid 控制台管理角色与权限"
          >
            <ExternalLink size={13} />
            <span>前往控制台管理角色 ↗</span>
          </UniversalLink>
          <button
            type="button"
            className="hud-btn hud-btn-primary"
            onClick={onClose}
          >
            我知道了
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
