import { X, Send, PlusCircle } from 'lucide-react';
import { createPortal } from 'react-dom';
import { useLocale } from '@/i18n';
import type {
  InventoryApprovalField,
  InventoryApprovalWorkflow,
} from '@shared/api.interface';

export interface ApprovalSubmitModalProps {
  isOpen: boolean;
  onClose: () => void;
  workflow?: InventoryApprovalWorkflow;
  submitTitle: string;
  setSubmitTitle: (title: string) => void;
  submitForm: Record<string, string | number | null>;
  setSubmitForm: React.Dispatch<
    React.SetStateAction<Record<string, string | number | null>>
  >;
  onSubmit: () => Promise<void>;
  submitting: boolean;
}

export default function ApprovalSubmitModal({
  isOpen,
  onClose,
  workflow,
  submitTitle,
  setSubmitTitle,
  submitForm,
  setSubmitForm,
  onSubmit,
  submitting,
}: ApprovalSubmitModalProps) {
  const { t, tf, td } = useLocale();
  if (!isOpen || !workflow) return null;
  const portalTarget = typeof document !== 'undefined' ? document.body : null;
  if (!portalTarget) return null;

  const fields: InventoryApprovalField[] = workflow.formSchema || [];

  return createPortal(
    <div className="approval-modal-backdrop" onClick={onClose}>
      <div
        className="approval-modal approval-modal-submit"
        role="dialog"
        aria-modal="true"
        aria-labelledby="submit-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="approval-modal-header">
          <div className="approval-modal-title-group">
            <div className="approval-modal-icon-badge">
              <PlusCircle size={18} />
            </div>
            <div>
              <strong id="submit-modal-title">{t('发起审批申请', 'New Approval Request')}</strong>
              <p>
                {tf('当前流程：{name}（填写表单字段并提交流转）', 'Workflow: {name} (fill out form fields to submit)', {
                  name: td(workflow.name),
                })}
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

        <div className="approval-modal-body">
          <div className="approval-submit-form-container">
            <label className="approval-form-field">
              <span className="approval-form-label">
                {t('审批单标题', 'Request Title')} <em>*</em>
              </span>
              <input
                className="approval-form-input"
                value={submitTitle}
                onChange={(e) => setSubmitTitle(e.target.value)}
                placeholder={t('例如：AST-101 补货申请', 'e.g., AST-101 Replenishment Request')}
              />
            </label>

            {fields.map((field) => {
              const fieldLabel = td(field.label || field.key);
              const inputPlaceholder = tf('请输入{label}', 'Enter {label}', { label: fieldLabel });
              return (
                <label className="approval-form-field" key={field.key}>
                  <span className="approval-form-label">
                    {fieldLabel}
                    {field.required && <em> *</em>}
                  </span>
                  {field.type === 'textarea' ? (
                    <textarea
                      className="approval-form-textarea"
                      rows={3}
                      value={String(submitForm[field.key] ?? '')}
                      onChange={(e) =>
                        setSubmitForm((current) => ({
                          ...current,
                          [field.key]: e.target.value,
                        }))
                      }
                      placeholder={inputPlaceholder}
                    />
                  ) : field.type === 'number' ? (
                    <input
                      type="number"
                      className="approval-form-input"
                      value={String(submitForm[field.key] ?? '')}
                      onChange={(e) =>
                        setSubmitForm((current) => ({
                          ...current,
                          [field.key]: e.target.value ? Number(e.target.value) : null,
                        }))
                      }
                      placeholder={inputPlaceholder}
                    />
                  ) : field.type === 'date' ? (
                    <input
                      type="date"
                      className="approval-form-input"
                      value={String(submitForm[field.key] ?? '')}
                      onChange={(e) =>
                        setSubmitForm((current) => ({
                          ...current,
                          [field.key]: e.target.value || null,
                        }))
                      }
                    />
                  ) : (
                    <input
                      className="approval-form-input"
                      value={String(submitForm[field.key] ?? '')}
                      onChange={(e) =>
                        setSubmitForm((current) => ({
                          ...current,
                          [field.key]: e.target.value,
                        }))
                      }
                      placeholder={inputPlaceholder}
                    />
                  )}
                </label>
              );
            })}
          </div>
        </div>

        <div className="approval-modal-footer">
          <button
            type="button"
            className="hud-btn hud-btn-ghost"
            onClick={onClose}
          >
            {t('取消', 'Cancel')}
          </button>
          <button
            type="button"
            className="hud-btn hud-btn-primary"
            disabled={submitting || !submitTitle.trim()}
            onClick={() => void onSubmit()}
          >
            <Send size={14} />
            {submitting ? t('提交中…', 'Submitting…') : t('确认提交审批', 'Submit Request')}
          </button>
        </div>
      </div>
    </div>,
    portalTarget,
  );
}
