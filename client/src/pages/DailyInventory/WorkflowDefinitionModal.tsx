import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useLocale } from '@/i18n';
import {
  X,
  Save,
  Plus,
  Trash2,
  Layers,
  Bell,
  ListOrdered,
  FileCode2,
} from 'lucide-react';
import { ChatSelect } from '@/components/business-ui/chat-select';
import { UserSelect } from '@/components/business-ui/user-select';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type {
  InventoryApprovalField,
  InventoryApprovalRoleId,
  InventoryApprovalStep,
  InventoryApprovalWorkflow,
} from '@shared/api.interface';
import { CONFIG_CHANGE_WORKFLOW_KEY } from '@shared/api.interface';

export type WorkflowDraft = {
  name: string;
  description: string;
  enabled: boolean;
  steps: InventoryApprovalStep[];
  formSchema: InventoryApprovalField[];
  userIds: string[];
  groupIds: string[];
  notifyApprovers: boolean;
};

export interface WorkflowDefinitionModalProps {
  isOpen: boolean;
  onClose: () => void;
  canManage: boolean;
  currentWorkflowKey: string;
  workflow?: InventoryApprovalWorkflow;
  draft?: WorkflowDraft;
  setDraft: React.Dispatch<React.SetStateAction<WorkflowDraft | undefined>>;
  onSwitchWorkflow: (key: string) => Promise<void>;
  onSaveWorkflow: () => Promise<void>;
  saving: boolean;
}

export default function WorkflowDefinitionModal({
  isOpen,
  onClose,
  canManage,
  currentWorkflowKey,
  workflow,
  draft,
  setDraft,
  onSwitchWorkflow,
  onSaveWorkflow,
  saving,
}: WorkflowDefinitionModalProps) {
  const { t, tf, td, tr } = useLocale();
  const [activeTab, setActiveTab] = useState<string>(currentWorkflowKey);

  useEffect(() => {
    setActiveTab(currentWorkflowKey);
  }, [currentWorkflowKey]);

  if (!isOpen) return null;
  const portalTarget = typeof document !== 'undefined' ? document.body : null;
  if (!portalTarget) return null;

  const handleTabChange = async (key: string) => {
    setActiveTab(key);
    await onSwitchWorkflow(key);
  };

  const updateStep = (index: number, patch: Partial<InventoryApprovalStep>) => {
    setDraft((current) =>
      current
        ? {
            ...current,
            steps: current.steps.map((step, stepIndex) =>
              stepIndex === index ? { ...step, ...patch } : step,
            ),
          }
        : current,
    );
  };

  const removeStep = (index: number) => {
    setDraft((current) =>
      current
        ? {
            ...current,
            steps: current.steps.filter((_, stepIndex) => stepIndex !== index),
          }
        : current,
    );
  };

  const addStep = () => {
    setDraft((current) =>
      current
        ? {
            ...current,
            steps: [
              ...current.steps,
              {
                id: `step-${Date.now()}`,
                name: '',
                roleId: 'inventory_operator',
                mode: 'any',
              },
            ],
          }
        : current,
    );
  };

  const updateField = (
    index: number,
    patch: Partial<InventoryApprovalField>,
  ) => {
    setDraft((current) =>
      current
        ? {
            ...current,
            formSchema: current.formSchema.map((field, fieldIndex) =>
              fieldIndex === index ? { ...field, ...patch } : field,
            ),
          }
        : current,
    );
  };

  const removeField = (index: number) => {
    setDraft((current) =>
      current
        ? {
            ...current,
            formSchema: current.formSchema.filter(
              (_, fieldIndex) => fieldIndex !== index,
            ),
          }
        : current,
    );
  };

  const addField = () => {
    setDraft((current) =>
      current
        ? {
            ...current,
            formSchema: [
              ...current.formSchema,
              {
                key: '',
                label: '',
                type: 'text',
                required: true,
              },
            ],
          }
        : current,
    );
  };

  return createPortal(
    <div className="approval-modal-backdrop" onClick={onClose}>
      <div
        className="approval-modal approval-modal-workflow"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workflow-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="approval-modal-header">
          <div className="approval-modal-title-group">
            <div className="approval-modal-icon-badge">
              <Layers size={18} />
            </div>
            <div>
              <strong id="workflow-modal-title">{t('审批流程定义与配置', 'Approval Workflow Definitions')}</strong>
              <p>
                {canManage
                  ? t('可视化管理审批步骤节点、表单字段及消息通知对象。', 'Configure approval steps, form fields, and notification recipients.')
                  : t('当前流程由管理员维护，您当前处于只读概览模式。', 'Workflows are managed by administrators (read-only view).')}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="approval-modal-close"
            onClick={onClose}
            title={t('关闭弹窗', 'Close dialog')}
          >
            <X size={16} />
          </button>
        </div>

        <div className="approval-modal-tabs">
          <button
            type="button"
            className={`approval-modal-tab ${activeTab === 'replenishment' ? 'is-active' : ''}`}
            onClick={() => void handleTabChange('replenishment')}
          >
            {t('日销补货流程', 'Daily Replenishment Workflow')}
          </button>
          <button
            type="button"
            className={`approval-modal-tab ${activeTab === CONFIG_CHANGE_WORKFLOW_KEY ? 'is-active' : ''}`}
            onClick={() => void handleTabChange(CONFIG_CHANGE_WORKFLOW_KEY)}
          >
            {t('三维配置变更流程', '3D Config Change Workflow')}
          </button>
        </div>

        <div className="approval-modal-body">
          {canManage && draft ? (
            <div className="approval-workflow-form">
              <section className="approval-form-section">
                <div className="approval-form-section-title">
                  <FileCode2 size={15} />
                  <span>{t('基本信息', 'Basic Info')}</span>
                </div>
                <div className="approval-form-grid-2">
                  <label className="approval-form-field">
                    <span className="approval-form-label">{t('流程名称', 'Workflow Name')}</span>
                    <input
                      className="approval-form-input"
                      value={draft.name}
                      onChange={(e) =>
                        setDraft({ ...draft, name: e.target.value })
                      }
                      placeholder={t('例如：补货申请审批', 'e.g., Replenishment Request Approval')}
                    />
                  </label>
                  <label className="approval-form-field">
                    <span className="approval-form-label">{t('流程启用状态', 'Workflow Status')}</span>
                    <label className="approval-toggle-box">
                      <input
                        type="checkbox"
                        checked={draft.enabled}
                        onChange={(e) =>
                          setDraft({ ...draft, enabled: e.target.checked })
                        }
                      />
                      <span>
                        {draft.enabled
                          ? t('流程已启用（可正常提单）', 'Enabled (accepting submissions)')
                          : t('流程已停用（暂无法发起新单）', 'Disabled (submissions paused)')}
                      </span>
                    </label>
                  </label>
                </div>
                <label className="approval-form-field" style={{ marginTop: '12px' }}>
                  <span className="approval-form-label">{t('流程说明', 'Description')}</span>
                  <textarea
                    className="approval-form-textarea"
                    value={draft.description}
                    onChange={(e) =>
                      setDraft({ ...draft, description: e.target.value })
                    }
                    rows={2}
                    placeholder={t('描述该流程的适用场景与审批规则', 'Describe workflow scope and approval rules')}
                  />
                </label>
              </section>

              <section className="approval-form-section">
                <div className="approval-form-section-header">
                  <div className="approval-form-section-title">
                    <ListOrdered size={15} />
                    <span>{tf('审批步骤链 ({count} 步)', 'Approval Steps ({count})', { count: draft.steps.length })}</span>
                  </div>
                  <button
                    className="hud-btn hud-btn-ghost approval-btn-sm"
                    onClick={addStep}
                    type="button"
                  >
                    <Plus size={13} />
                    {t('添加审批步骤', 'Add Step')}
                  </button>
                </div>
                <div className="approval-steps-editor-list">
                  {draft.steps.map((step, index) => (
                    <div className="approval-step-editor-item" key={step.id}>
                      <div className="approval-step-badge">{tf('第 {step} 步', 'Step {step}', { step: index + 1 })}</div>
                      <input
                        className="approval-form-input approval-step-name-input"
                        value={step.name}
                        placeholder={t('请输入步骤名称，如：计划审核', 'Step name, e.g., Planning Review')}
                        onChange={(e) =>
                          updateStep(index, { name: e.target.value })
                        }
                      />
                      <Select
                        value={step.roleId}
                        onValueChange={(value) =>
                          updateStep(index, {
                            roleId: value as InventoryApprovalRoleId,
                          })
                        }
                      >
                        <SelectTrigger size="xs" className="approval-form-select approval-step-role-select min-w-[96px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="frosted-popover">
                          <SelectItem value="inventory_operator">{tr('运营')}</SelectItem>
                          <SelectItem value="inventory_admin">{tr('管理员')}</SelectItem>
                        </SelectContent>
                      </Select>
                      {draft.steps.length > 1 && (
                        <button
                          className="hud-btn hud-btn-danger approval-btn-sm"
                          onClick={() => removeStep(index)}
                          type="button"
                          title={t('删除该步骤', 'Remove step')}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              <section className="approval-form-section">
                <div className="approval-form-section-header">
                  <div className="approval-form-section-title">
                    <FileCode2 size={15} />
                    <span>{tf('表单字段配置 ({count} 个)', 'Form Fields ({count})', { count: draft.formSchema.length })}</span>
                  </div>
                  <button
                    className="hud-btn hud-btn-ghost approval-btn-sm"
                    onClick={addField}
                    type="button"
                  >
                    <Plus size={13} />
                    {t('添加字段', 'Add Field')}
                  </button>
                </div>
                <div className="approval-fields-editor-list">
                  {draft.formSchema.map((field, index) => (
                    <div className="approval-field-editor-item" key={index}>
                      <input
                        className="approval-form-input"
                        value={field.key}
                        placeholder={t('字段标识 (key)', 'Field key')}
                        onChange={(e) =>
                          updateField(index, { key: e.target.value })
                        }
                      />
                      <input
                        className="approval-form-input"
                        value={field.label}
                        placeholder={t('展示名称 (label)', 'Display label')}
                        onChange={(e) =>
                          updateField(index, { label: e.target.value })
                        }
                      />
                      <Select
                        value={field.type}
                        onValueChange={(value) =>
                          updateField(index, {
                            type: value as InventoryApprovalField['type'],
                          })
                        }
                      >
                        <SelectTrigger size="xs" className="approval-form-select min-w-[100px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="frosted-popover">
                          <SelectItem value="text">{t('文本', 'Text')}</SelectItem>
                          <SelectItem value="number">{t('数字', 'Number')}</SelectItem>
                          <SelectItem value="date">{t('日期', 'Date')}</SelectItem>
                          <SelectItem value="textarea">{t('多行文本', 'Textarea')}</SelectItem>
                        </SelectContent>
                      </Select>
                      <label className="approval-checkbox-label">
                        <input
                          type="checkbox"
                          checked={field.required}
                          onChange={(e) =>
                            updateField(index, {
                              required: e.target.checked,
                            })
                          }
                        />
                        <span>{t('必填', 'Required')}</span>
                      </label>
                      <button
                        className="hud-btn hud-btn-danger approval-btn-sm"
                        onClick={() => removeField(index)}
                        type="button"
                        title={t('删除该字段', 'Remove field')}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>

              <section className="approval-form-section">
                <div className="approval-form-section-title">
                  <Bell size={15} />
                  <span>{t('消息通知对象', 'Notifications')}</span>
                </div>
                <p className="approval-section-tip">
                  {t(
                    '审批单提交、各级审批通过、驳回或撤回时，系统将通过 Webhook 机器人向下列人员与群组发送卡片提醒。',
                    'When requests are submitted, approved, rejected, or withdrawn, Webhook bots send card alerts to the recipients below.',
                  )}
                </p>
                <div
                  className="approval-notify-approver-config"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-sm, 6px)',
                    background: 'color-mix(in srgb, var(--primary) 6%, var(--muted))',
                    border: '1px solid var(--border)',
                    marginTop: '12px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <strong style={{ fontSize: '13px', color: 'var(--foreground)' }}>
                      {t('通知当前节点待审人', 'Notify Current Step Approvers')}
                    </strong>
                    <span style={{ fontSize: '12px', color: 'var(--muted-foreground)' }}>
                      {t(
                        '审批单提交或流转至待审节点时，自动向具备审批权限的待审人员推送卡片',
                        'Automatically send cards to eligible approvers when requests reach a pending step',
                      )}
                    </span>
                  </div>
                  <label
                    className="approval-checkbox-label"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      cursor: 'pointer',
                      userSelect: 'none',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={draft.notifyApprovers}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          notifyApprovers: e.target.checked,
                        })
                      }
                    />
                    <span style={{ fontSize: '12px', fontWeight: 600 }}>
                      {draft.notifyApprovers ? t('开启通知', 'Enabled') : t('关闭通知', 'Disabled')}
                    </span>
                  </label>
                </div>
                <div className="approval-form-grid-2" style={{ marginTop: '12px' }}>
                  <div className="approval-form-field">
                    <span className="approval-form-label">{t('通知人员', 'Notify Users')}</span>
                    <UserSelect
                      valueType="string"
                      multiple
                      value={draft.userIds}
                      onChange={(value) =>
                        setDraft({
                          ...draft,
                          userIds: Array.isArray(value)
                            ? value
                            : value
                              ? [value]
                              : [],
                        })
                      }
                      placeholder={t('选择通知人员', 'Select users')}
                    />
                  </div>
                  <div className="approval-form-field">
                    <span className="approval-form-label">{t('通知群组', 'Notify Groups')}</span>
                    <ChatSelect
                      valueType="string"
                      multiple
                      value={draft.groupIds}
                      onChange={(value) =>
                        setDraft({
                          ...draft,
                          groupIds: Array.isArray(value)
                            ? value
                            : value
                              ? [value]
                              : [],
                        })
                      }
                      placeholder={t('选择通知群组', 'Select groups')}
                    />
                  </div>
                </div>
              </section>
            </div>
          ) : (
            <div className="approval-workflow-readonly">
              <div className="approval-readonly-card">
                <div className="approval-readonly-row">
                  <span className="approval-readonly-label">{t('流程名称', 'Workflow Name')}</span>
                  <strong className="approval-readonly-val">{workflow?.name ? td(workflow.name) : '—'}</strong>
                </div>
                <div className="approval-readonly-row">
                  <span className="approval-readonly-label">{t('运行状态', 'Status')}</span>
                  <span className={`approval-status-tag ${workflow?.enabled ? 'approved' : 'withdrawn'}`}>
                    {workflow?.enabled ? t('已启用', 'Enabled') : t('已停用', 'Disabled')}
                  </span>
                </div>
                <div className="approval-readonly-row">
                  <span className="approval-readonly-label">{t('流程说明', 'Description')}</span>
                  <span className="approval-readonly-val">{workflow?.description ? td(workflow.description) : t('无详细说明', 'No description')}</span>
                </div>
              </div>

              <div className="approval-readonly-card">
                <strong className="approval-readonly-heading">{t('审批步骤链', 'Approval Steps')}</strong>
                <div className="approval-readonly-steps">
                  {workflow?.steps.map((step, idx) => (
                    <div className="approval-readonly-step-item" key={step.id}>
                      <span className="approval-step-num">{idx + 1}</span>
                      <div className="approval-step-info">
                        <strong>{step.name ? td(step.name) : t('未命名步骤', 'Unnamed Step')}</strong>
                        <span>{step.roleId === 'inventory_admin' ? t('管理员复核', 'Admin Review') : t('运营审核', 'Operator Review')}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="approval-readonly-card">
                <strong className="approval-readonly-heading">{t('消息通知配置', 'Notification Settings')}</strong>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px', fontSize: '12px' }}>
                  <div>
                    <span style={{ color: 'var(--muted-foreground)' }}>{t('通知节点待审人：', 'Notify Step Approvers: ')}</span>
                    <strong>
                      {workflow?.notifyApprovers !== false
                        ? t('已开启（自动提醒待审人员）', 'Enabled (auto-remind pending approvers)')
                        : t('已关闭（不提醒待审人员）', 'Disabled (no automatic reminders)')}
                    </strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--muted-foreground)' }}>{t('自定义通知接收对象：', 'Custom Recipients: ')}</span>
                    <span>
                      {workflow?.notificationDestinations?.filter((d) => d.type !== 'approver').length
                        ? tf('已配置 {count} 个接收对象', '{count} recipient(s) configured', {
                            count: workflow.notificationDestinations.filter((d) => d.type !== 'approver').length,
                          })
                        : t('未额外配置人员或群组', 'No additional users or groups configured')}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="approval-modal-footer">
          <button
            type="button"
            className="hud-btn hud-btn-ghost"
            onClick={onClose}
          >
            {t('关闭', 'Close')}
          </button>
          {canManage && (
            <button
              type="button"
              className="hud-btn hud-btn-primary"
              disabled={saving || !draft}
              onClick={() => void onSaveWorkflow()}
            >
              <Save size={14} />
              {saving ? t('保存中…', 'Saving…') : t('保存流程配置', 'Save Workflow')}
            </button>
          )}
        </div>
      </div>
    </div>,
    portalTarget,
  );
}
