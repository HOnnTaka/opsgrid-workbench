import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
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
              <strong id="workflow-modal-title">审批流程定义与配置</strong>
              <p>
                {canManage
                  ? '可视化管理审批步骤节点、表单字段及消息通知对象。'
                  : '当前流程由管理员维护，您当前处于只读概览模式。'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="approval-modal-close"
            onClick={onClose}
            title="关闭弹窗"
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
            日销补货流程
          </button>
          <button
            type="button"
            className={`approval-modal-tab ${activeTab === CONFIG_CHANGE_WORKFLOW_KEY ? 'is-active' : ''}`}
            onClick={() => void handleTabChange(CONFIG_CHANGE_WORKFLOW_KEY)}
          >
            三维配置变更流程
          </button>
        </div>

        <div className="approval-modal-body">
          {canManage && draft ? (
            <div className="approval-workflow-form">
              <section className="approval-form-section">
                <div className="approval-form-section-title">
                  <FileCode2 size={15} />
                  <span>基本信息</span>
                </div>
                <div className="approval-form-grid-2">
                  <label className="approval-form-field">
                    <span className="approval-form-label">流程名称</span>
                    <input
                      className="approval-form-input"
                      value={draft.name}
                      onChange={(e) =>
                        setDraft({ ...draft, name: e.target.value })
                      }
                      placeholder="例如：补货申请审批"
                    />
                  </label>
                  <label className="approval-form-field">
                    <span className="approval-form-label">流程启用状态</span>
                    <label className="approval-toggle-box">
                      <input
                        type="checkbox"
                        checked={draft.enabled}
                        onChange={(e) =>
                          setDraft({ ...draft, enabled: e.target.checked })
                        }
                      />
                      <span>{draft.enabled ? '流程已启用（可正常提单）' : '流程已停用（暂无法发起新单）'}</span>
                    </label>
                  </label>
                </div>
                <label className="approval-form-field" style={{ marginTop: '12px' }}>
                  <span className="approval-form-label">流程说明</span>
                  <textarea
                    className="approval-form-textarea"
                    value={draft.description}
                    onChange={(e) =>
                      setDraft({ ...draft, description: e.target.value })
                    }
                    rows={2}
                    placeholder="描述该流程的适用场景与审批规则"
                  />
                </label>
              </section>

              <section className="approval-form-section">
                <div className="approval-form-section-header">
                  <div className="approval-form-section-title">
                    <ListOrdered size={15} />
                    <span>审批步骤链 ({draft.steps.length} 步)</span>
                  </div>
                  <button
                    className="hud-btn hud-btn-ghost approval-btn-sm"
                    onClick={addStep}
                    type="button"
                  >
                    <Plus size={13} />
                    添加审批步骤
                  </button>
                </div>
                <div className="approval-steps-editor-list">
                  {draft.steps.map((step, index) => (
                    <div className="approval-step-editor-item" key={step.id}>
                      <div className="approval-step-badge">第 {index + 1} 步</div>
                      <input
                        className="approval-form-input approval-step-name-input"
                        value={step.name}
                        placeholder="请输入步骤名称，如：计划审核"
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
                          <SelectItem value="inventory_operator">运营</SelectItem>
                          <SelectItem value="inventory_admin">管理员</SelectItem>
                        </SelectContent>
                      </Select>
                      {draft.steps.length > 1 && (
                        <button
                          className="hud-btn hud-btn-danger approval-btn-sm"
                          onClick={() => removeStep(index)}
                          type="button"
                          title="删除该步骤"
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
                    <span>表单字段配置 ({draft.formSchema.length} 个)</span>
                  </div>
                  <button
                    className="hud-btn hud-btn-ghost approval-btn-sm"
                    onClick={addField}
                    type="button"
                  >
                    <Plus size={13} />
                    添加字段
                  </button>
                </div>
                <div className="approval-fields-editor-list">
                  {draft.formSchema.map((field, index) => (
                    <div className="approval-field-editor-item" key={index}>
                      <input
                        className="approval-form-input"
                        value={field.key}
                        placeholder="字段标识 (key)"
                        onChange={(e) =>
                          updateField(index, { key: e.target.value })
                        }
                      />
                      <input
                        className="approval-form-input"
                        value={field.label}
                        placeholder="展示名称 (label)"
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
                          <SelectItem value="text">文本</SelectItem>
                          <SelectItem value="number">数字</SelectItem>
                          <SelectItem value="date">日期</SelectItem>
                          <SelectItem value="textarea">多行文本</SelectItem>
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
                        <span>必填</span>
                      </label>
                      <button
                        className="hud-btn hud-btn-danger approval-btn-sm"
                        onClick={() => removeField(index)}
                        type="button"
                        title="删除该字段"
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
                  <span>消息通知对象</span>
                </div>
                <p className="approval-section-tip">
                  审批单提交、各级审批通过、驳回或撤回时，系统将通过 Webhook 机器人向下列人员与群组发送卡片提醒。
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
                      通知当前节点待审人
                    </strong>
                    <span style={{ fontSize: '12px', color: 'var(--muted-foreground)' }}>
                      审批单提交或流转至待审节点时，自动向具备审批权限的待审人员推送卡片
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
                      {draft.notifyApprovers ? '开启通知' : '关闭通知'}
                    </span>
                  </label>
                </div>
                <div className="approval-form-grid-2" style={{ marginTop: '12px' }}>
                  <div className="approval-form-field">
                    <span className="approval-form-label">通知人员</span>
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
                      placeholder="选择通知人员"
                    />
                  </div>
                  <div className="approval-form-field">
                    <span className="approval-form-label">通知群组</span>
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
                      placeholder="选择通知群组"
                    />
                  </div>
                </div>
              </section>
            </div>
          ) : (
            <div className="approval-workflow-readonly">
              <div className="approval-readonly-card">
                <div className="approval-readonly-row">
                  <span className="approval-readonly-label">流程名称</span>
                  <strong className="approval-readonly-val">{workflow?.name || '—'}</strong>
                </div>
                <div className="approval-readonly-row">
                  <span className="approval-readonly-label">运行状态</span>
                  <span className={`approval-status-tag ${workflow?.enabled ? 'approved' : 'withdrawn'}`}>
                    {workflow?.enabled ? '已启用' : '已停用'}
                  </span>
                </div>
                <div className="approval-readonly-row">
                  <span className="approval-readonly-label">流程说明</span>
                  <span className="approval-readonly-val">{workflow?.description || '无详细说明'}</span>
                </div>
              </div>

              <div className="approval-readonly-card">
                <strong className="approval-readonly-heading">审批步骤链</strong>
                <div className="approval-readonly-steps">
                  {workflow?.steps.map((step, idx) => (
                    <div className="approval-readonly-step-item" key={step.id}>
                      <span className="approval-step-num">{idx + 1}</span>
                      <div className="approval-step-info">
                        <strong>{step.name || '未命名步骤'}</strong>
                        <span>{step.roleId === 'inventory_admin' ? '管理员复核' : '运营审核'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="approval-readonly-card">
                <strong className="approval-readonly-heading">消息通知配置</strong>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '6px', fontSize: '12px' }}>
                  <div>
                    <span style={{ color: 'var(--muted-foreground)' }}>通知节点待审人：</span>
                    <strong>{workflow?.notifyApprovers !== false ? '已开启（自动提醒待审人员）' : '已关闭（不提醒待审人员）'}</strong>
                  </div>
                  <div>
                    <span style={{ color: 'var(--muted-foreground)' }}>自定义通知接收对象：</span>
                    <span>
                      {workflow?.notificationDestinations?.filter((d) => d.type !== 'approver').length
                        ? `已配置 ${workflow.notificationDestinations.filter((d) => d.type !== 'approver').length} 个接收对象`
                        : '未额外配置人员或群组'}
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
            关闭
          </button>
          {canManage && (
            <button
              type="button"
              className="hud-btn hud-btn-primary"
              disabled={saving || !draft}
              onClick={() => void onSaveWorkflow()}
            >
              <Save size={14} />
              {saving ? '保存中…' : '保存流程配置'}
            </button>
          )}
        </div>
      </div>
    </div>,
    portalTarget,
  );
}
