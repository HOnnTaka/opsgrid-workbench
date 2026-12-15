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
import { useLocale } from '@/i18n';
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
  const { t } = useLocale();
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
      ? t('管理员 (已获得完整管理权限)', 'Administrator (Full management permissions)')
      : role === 'inventory_operator'
        ? t('运营 (具备审批提单权限，无法修改设置与快照)', 'Operator (Can submit approvals; cannot edit settings or snapshots)')
        : role === 'inventory_maintainer'
          ? t('维护 (目标、比例、定位可直接保存，不可修改设置配置)', 'Maintainer (Can save targets, ratios, and positioning directly; cannot edit settings)')
          : t('只读 (仅具备只读查看权限)', 'Read-Only (View access only)');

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
            <strong id="role-guide-modal-title">{t('OpsGrid 角色分配与管理权限配置指引', 'OpsGrid Role Assignment & Access Guide')}</strong>
          </div>
          <button
            type="button"
            className="role-guide-modal-close"
            onClick={onClose}
            title={t('关闭指引', 'Close guide')}
          >
            <X size={15} />
          </button>
        </div>

        <div className="role-guide-modal-body">
          <div className="role-guide-diag-card">
            <div className="role-guide-diag-row">
              <span className="role-guide-diag-label">{t('当前登录用户', 'Current User')}</span>
              <span className="role-guide-diag-val">{userName || t('未登录 / 未获取', 'Not signed in / Unknown')}</span>
            </div>
            <div className="role-guide-diag-row">
              <span className="role-guide-diag-label">{t('用户 ID (userId)', 'User ID (userId)')}</span>
              <span className="role-guide-diag-val">
                <code>{userId || t('未知', 'Unknown')}</code>
                {userId && (
                  <button
                    type="button"
                    className="role-guide-copy-btn"
                    onClick={() => void handleCopyUserId()}
                    title={t('点击复制用户 ID', 'Copy User ID')}
                  >
                    {copied ? <Check size={11} /> : <Copy size={11} />}
                    {copied ? t('已复制', 'Copied') : t('复制 ID', 'Copy ID')}
                  </button>
                )}
              </span>
            </div>
            <div className="role-guide-diag-row">
              <span className="role-guide-diag-label">{t('当前生效权限', 'Effective Role')}</span>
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
              <strong>{t('如何分配与管理看板角色？', 'How to assign and manage workbench roles?')}</strong>
              <div>
                {t(
                  '管理员已可直接在本系统设置的',
                  'Administrators can directly manage members in the ',
                )}
                <strong>{t('「角色成员」', '"Role Members"')}</strong>
                {t(
                  '面板中，通过「添加」按钮搜索选择人员或行内直接移除成员，改动将实时同步至 OpsGrid 权限底层。若当前账号尚未获得管理员权限，可通过以下途径完成首次授权：',
                  ' tab below via the "Add" search or inline removal, syncing live with OpsGrid permissions. If your account does not yet have Admin access, complete initial authorization via either option below:',
                )}
              </div>
            </div>
          </div>

          <div className="role-guide-methods">
            <div className="role-guide-method-card is-primary">
              <div className="role-guide-method-header">
                <div className="role-guide-method-title">
                  <Users size={14} />
                  <span>{t('途径一：在 OpsGrid 工作台直接分配角色（推荐，实时生效）', 'Option 1: Assign Roles Directly in OpsGrid Console (Recommended, Instant)')}</span>
                </div>
                <span className="role-guide-method-tag tag-recommend">{t('推荐方式', 'Recommended')}</span>
              </div>
              <ol className="role-guide-step-list">
                <li>
                  {t('看向上方工作台顶部工具栏；', 'Locate the top toolbar of the workbench console;')}
                </li>
                <li>
                  {t('在顶部工具栏右侧找到并点击 ', 'On the right side of the top toolbar, click the ')}
                  <strong>{t('[角色与权限]', '[Roles & Permissions]')}</strong>
                  {t(' 盾牌图标（位于「环境变量」右侧）；', ' shield icon (next to Environment Variables);')}
                </li>
                <li>
                  {t('按职责选择', 'Select ')}
                  <strong>{t('「运营」「管理员」或「维护」', '"Operator", "Admin", or "Maintainer"')}</strong>
                  {t('；维护角色可直接保存目标、比例和定位，不能修改设置配置；', ' according to responsibility (Maintainers can save targets/ratios/positioning directly without Admin settings access);')}
                </li>
                <li>
                  {t('点击「添加成员」，搜索添加您的姓名（', 'Click "Add Member", search for your name (')}
                  <strong>{userName || t('当前账号', 'Current Account')}</strong>
                  {t('）并确定；', ') and confirm;')}
                </li>
                <li>
                  {t('添加完成后，回到本页面刷新浏览器，即可获得所分配角色的权限，', 'Once added, return here and refresh your browser to activate the role — ')}
                  <strong>{t('无需重启服务', 'no server restart required')}</strong>
                  {t('。', '.')}
                </li>
              </ol>
            </div>

            <div className="role-guide-method-card">
              <div className="role-guide-method-header">
                <div className="role-guide-method-title">
                  <KeyRound size={14} />
                  <span>{t('途径二：通过云端环境变量白名单授权（适合快速测试）', 'Option 2: Cloud Environment Variable Allowlist (For Quick Testing)')}</span>
                </div>
                <span className="role-guide-method-tag tag-secondary">{t('免改角色', 'No Role Edit')}</span>
              </div>
              <ol className="role-guide-step-list">
                <li>
                  {t('点击上方控制台工具栏中的 ', 'Click the ')}
                  <strong>{t('[环境变量]', '[Environment Variables]')}</strong>
                  {t(' 钥匙图标；', ' key icon in the top console toolbar;')}
                </li>
                <li>
                  {t('找到配置项 ', 'Find ')}
                  <code>INVENTORY_ADMIN_USER_IDS</code>
                  {t('（若不存在则点击右上角「+ 添加」新增）；', ' (or click "+ Add" in the top-right corner if missing);')}
                </li>
                <li>
                  {t('将上方复制的当前用户 ID（', 'Paste your copied User ID (')}
                  <code>{userId || t('用户ID', 'User ID')}</code>
                  {t('）粘贴至变量值（多个用户用逗号隔开，填 ', ') into the value field (comma-separate multiple IDs, or use ')}
                  <code>*</code>
                  {t(' 则对所有人开放）；', ' to allow everyone);')}
                </li>
                <li>
                  <strong style={{ color: 'var(--warning)' }}>{t('关键提醒：', 'Important: ')}</strong>
                  {t('静态环境变量修改后', 'Static env var changes ')}
                  <strong>{t('不会马上生效', 'do not take effect immediately')}</strong>
                  {t('，必须重启服务后刷新页面生效。', ' — restart the service and refresh the page.')}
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
            title={t('前往 OpsGrid 控制台管理角色与权限', 'Open OpsGrid Console to manage roles & permissions')}
          >
            <ExternalLink size={13} />
            <span>{t('前往控制台管理角色 ↗', 'Manage Roles in Console ↗')}</span>
          </UniversalLink>
          <button
            type="button"
            className="hud-btn hud-btn-primary"
            onClick={onClose}
          >
            {t('我知道了', 'Got It')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
