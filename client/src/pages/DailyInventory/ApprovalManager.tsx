import { useCallback, useEffect, useState } from 'react';
import { getActiveLocale, tdStatic, useLocale } from '@/i18n';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import {
  LoaderCircle,
  Plus,
  RefreshCw,
  Sliders,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import WorkflowDefinitionModal, {
  type WorkflowDraft,
} from './WorkflowDefinitionModal';
import ApprovalSubmitModal from './ApprovalSubmitModal';
import ApprovalMasterList from './ApprovalMasterList';
import ApprovalDetailView from './ApprovalDetailView';
import type {
  ActOnInventoryApprovalRequestInput,
  InventoryApprovalDestination,
  InventoryApprovalField,
  InventoryApprovalRequest,
  InventoryApprovalRoleId,
  InventoryApprovalStep,
  InventoryApprovalWorkflow,
  UpdateInventoryApprovalWorkflowInput,
  InventoryConfigChange,
} from '@shared/api.interface';

type ApprovalAccess = {
  role: string | null;
  canManage: boolean;
  userId: string | null;
  userName: string | null;
  roles?: string[];
};

async function request<T>(
  method: 'get' | 'post' | 'patch',
  url: string,
  data?: unknown,
): Promise<T> {
  const response = await axiosForBackend.request<T>({ method, url, data });
  return response.data;
}
function errorMessage(error: unknown, fallback: string) {
  if (error && typeof error === 'object' && 'response' in error) {
    const data = (
      error as {
        response?: { data?: { message?: string | string[] } };
      }
    ).response?.data;
    if (Array.isArray(data?.message)) {
      return data.message.map((msg) => tdStatic(msg)).join(getActiveLocale() === 'en' ? '; ' : '；');
    }
    if (data?.message) return tdStatic(data.message);
  }
  return error instanceof Error ? tdStatic(error.message) : fallback;
}

function destinationsToDraft(
  destinations: InventoryApprovalDestination[],
  notifyApproversField?: boolean,
): Pick<WorkflowDraft, 'userIds' | 'groupIds' | 'notifyApprovers'> {
  const hasExplicitApprover = destinations.some((item) => item.type === 'approver');
  const notifyApprovers =
    typeof notifyApproversField === 'boolean'
      ? notifyApproversField
      : hasExplicitApprover;
  return {
    userIds: destinations
      .filter((item) => item.type === 'user')
      .map((item) => item.id),
    groupIds: destinations
      .filter((item) => item.type === 'group')
      .map((item) => item.id),
    notifyApprovers,
  };
}

function draftFromWorkflow(
  workflow: InventoryApprovalWorkflow,
): WorkflowDraft {
  return {
    name: workflow.name,
    description: workflow.description,
    enabled: workflow.enabled,
    steps: workflow.steps.map((step) => ({ ...step })),
    formSchema: workflow.formSchema.map((field) => ({ ...field })),
    ...destinationsToDraft(workflow.notificationDestinations, workflow.notifyApprovers),
  };
}

function draftToInput(draft: WorkflowDraft): UpdateInventoryApprovalWorkflowInput {
  const destinations: InventoryApprovalDestination[] = [
    ...draft.userIds.map((id) => ({ type: 'user' as const, id })),
    ...draft.groupIds.map((id) => ({ type: 'group' as const, id })),
  ];
  if (draft.notifyApprovers) {
    destinations.push({ type: 'approver' as const, id: 'pending_approver' });
  }
  return {
    name: draft.name,
    description: draft.description,
    enabled: draft.enabled,
    steps: draft.steps,
    formSchema: draft.formSchema,
    notificationDestinations: destinations,
    notifyApprovers: draft.notifyApprovers,
  };
}

export default function ApprovalManager({
  access,
  initialRequestId,
}: {
  access: ApprovalAccess;
  initialRequestId?: string;
}) {
  const { t, tf, td } = useLocale();
  const canManage = access.canManage === true;
  const [workflow, setWorkflow] = useState<InventoryApprovalWorkflow>();
  const [draft, setDraft] = useState<WorkflowDraft>();
  const [selectedWorkflowKey, setSelectedWorkflowKey] = useState<string>('replenishment');
  const [requests, setRequests] = useState<InventoryApprovalRequest[]>([]);
  const [details, setDetails] = useState<
    Record<string, InventoryApprovalRequest>
  >({});
  const [changeDetails, setChangeDetails] = useState<
    Record<string, InventoryConfigChange | null>
  >({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [selectedRequestId, setSelectedRequestId] = useState<string>();
  const [expandedId, setExpandedId] = useState<string>();
  const [rejectComments, setRejectComments] = useState<
    Record<string, string>
  >({});
  const [actingId, setActingId] = useState<string>();
  const [showSubmit, setShowSubmit] = useState(false);
  const [submitTitle, setSubmitTitle] = useState('');
  const [submitForm, setSubmitForm] = useState<
    Record<string, string | number | null>
  >({});
  const [submitting, setSubmitting] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [searchKeyword, setSearchKeyword] = useState('');
  const [showWorkflowModal, setShowWorkflowModal] = useState(false);

  const load = useCallback(async (workflowKeyToLoad = selectedWorkflowKey) => {
    setLoading(true);
    setError(undefined);
    try {
      const [nextWorkflow, nextRequests] = await Promise.all([
        request<InventoryApprovalWorkflow>(
          'get',
          `/api/inventory-approval/workflow?key=${encodeURIComponent(workflowKeyToLoad)}`,
        ),
        request<InventoryApprovalRequest[]>(
          'get',
          '/api/inventory-approval/requests?limit=50',
        ),
      ]);
      setWorkflow(nextWorkflow);
      setDraft(draftFromWorkflow(nextWorkflow));
      setRequests(nextRequests);
      setSelectedRequestId((current) =>
        initialRequestId && nextRequests.some((r) => r.id === initialRequestId)
          ? initialRequestId
          : current && nextRequests.some((r) => r.id === current)
            ? current
            : nextRequests.find((r) => r.status === 'pending')?.id ||
              nextRequests[0]?.id,
      );
    } catch (loadError) {
      setError(errorMessage(loadError, t('审批中心加载失败。', 'Failed to load Approval Center.')));
    } finally {
      setLoading(false);
    }
  }, [selectedWorkflowKey, initialRequestId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!initialRequestId || loading) return;
    setSelectedRequestId(initialRequestId);
    const timer = setTimeout(() => {
      const element = document.getElementById(`approval-request-${initialRequestId}`);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [initialRequestId, loading]);

  // 当选中的审批单 ID 变化时，按需拉取单据详情与配置变更差分
  useEffect(() => {
    if (!selectedRequestId) return;
    const matchItem = requests.find((r) => r.id === selectedRequestId);
    void loadDetail(selectedRequestId, matchItem);
  }, [selectedRequestId, requests]);

  const saveWorkflow = async () => {
    if (!workflow || !draft) return;
    if (!draft.name.trim()) {
      toast.error(t('流程名称不能为空。', 'Workflow name cannot be empty.'));
      return;
    }
    if (!draft.steps.length) {
      toast.error(t('至少配置一个审批步骤。', 'Configure at least one approval step.'));
      return;
    }
    if (!draft.formSchema.length) {
      toast.error(t('至少配置一个表单字段。', 'Configure at least one form field.'));
      return;
    }
    setSaving(true);
    try {
      await request<InventoryApprovalWorkflow>(
        'patch',
        `/api/inventory-approval/workflow/${workflow.id}`,
        draftToInput(draft),
      );
      toast.success(t('系统审批流程已保存。', 'Approval workflow saved.'));
      setShowWorkflowModal(false);
      await load(selectedWorkflowKey);
    } catch (saveError) {
      toast.error(errorMessage(saveError, t('流程保存失败。', 'Failed to save workflow.')));
    } finally {
      setSaving(false);
    }
  };

  const switchWorkflow = async (key: string) => {
    setSelectedWorkflowKey(key);
    await load(key);
  };

  const loadDetail = async (id: string, item?: InventoryApprovalRequest) => {
    try {
      let currentDetail = details[id];
      if (!currentDetail) {
        currentDetail = await request<InventoryApprovalRequest>(
          'get',
          `/api/inventory-approval/requests/${id}`,
        );
        setDetails((current) => ({ ...current, [id]: currentDetail }));
      }
      const hasDomain =
        (item?.formData && 'domain' in item.formData) ||
        (currentDetail?.formData && 'domain' in currentDetail.formData);
      if (hasDomain && !(id in changeDetails)) {
        try {
          const change = await request<InventoryConfigChange | null>(
            'get',
            `/api/inventory-config-changes/by-approval/${id}`,
          );
          setChangeDetails((current) => ({ ...current, [id]: change }));
        } catch {
          setChangeDetails((current) => ({ ...current, [id]: null }));
        }
      }
    } catch (detailError) {
      toast.error(errorMessage(detailError, t('审批单详情读取失败。', 'Failed to load request details.')));
    }
  };

  const act = async (
    item: InventoryApprovalRequest,
    action: ActOnInventoryApprovalRequestInput['action'],
  ) => {
    const comment = (rejectComments[item.id] || '').trim();
    if (action === 'reject' && !comment) {
      toast.error(t('驳回时必须填写原因。', 'A reason is required when rejecting.'));
      return;
    }
    setActingId(item.id);
    try {
      await request('post', `/api/inventory-approval/requests/${item.id}/actions`, {
        action,
        comment,
      });
      toast.success(action === 'approve' ? t('审批已通过。', 'Request approved.') : t('审批已驳回。', 'Request rejected.'));
      setRejectComments((current) => ({ ...current, [item.id]: '' }));
      await load();
    } catch (actionError) {
      toast.error(errorMessage(actionError, t('审批操作失败。', 'Approval action failed.')));
    } finally {
      setActingId(undefined);
    }
  };

  const submitRequest = async () => {
    if (!workflow) return;
    if (!submitTitle.trim()) {
      toast.error(t('审批标题不能为空。', 'Request title cannot be empty.'));
      return;
    }
    setSubmitting(true);
    try {
      await request('post', '/api/inventory-approval/requests', {
        workflowId: workflow.id,
        title: submitTitle.trim(),
        formData: submitForm,
      });
      toast.success(t('审批单已提交。', 'Approval request submitted.'));
      setShowSubmit(false);
      setSubmitTitle('');
      setSubmitForm({});
      await load();
    } catch (submitError) {
      toast.error(errorMessage(submitError, t('提交失败。', 'Submission failed.')));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="admin-loading">
        <LoaderCircle className="admin-spinner" size={20} />
        {t('正在加载系统审批…', 'Loading approvals…')}
      </div>
    );
  }
  if (error) {
    return (
      <div className="admin-feedback error" role="alert">
        <XCircle size={18} />
        <span>{td(error)}</span>
        <button className="hud-btn hud-btn-ghost" onClick={() => void load()}>
          <RefreshCw size={14} />
          {t('重试', 'Retry')}
        </button>
      </div>
    );
  }

  const selectedItem = requests.find((r) => r.id === selectedRequestId);
  const selectedDetail = selectedRequestId ? details[selectedRequestId] : undefined;
  const selectedChange = selectedRequestId ? changeDetails[selectedRequestId] : undefined;
  const isSuperAdmin =
    Boolean(access?.canManage) ||
    access?.role === 'inventory_admin' ||
    Boolean(access?.roles?.includes('inventory_admin'));
  const currentStep = selectedItem?.workflowSteps?.[selectedItem.currentStep];
  // 只读查看角色不提供发起审批入口；提单仍由运营与管理员承担
  const canSubmitRequest =
    isSuperAdmin || Boolean(access?.roles?.includes('inventory_operator'));
  const canActOnSelectedStep =
    selectedItem?.status === 'pending' &&
    (isSuperAdmin ||
      (Boolean(currentStep) && Boolean(access?.roles?.includes(currentStep.roleId))));
  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div className="approval-center">
      {/* 顶部工具栏 */}
      <div className="approval-center-toolbar">
        <div className="approval-toolbar-left">
          <div className="approval-toolbar-title-wrap">
            <strong className="approval-title-text">{t('审批中心', 'Approval Center')}</strong>
            {pendingCount > 0 && (
              <span className="approval-badge-pending-count">
                {tf('待处理 {count}', '{count} Pending', { count: pendingCount })}
              </span>
            )}
          </div>
          <span className="approval-toolbar-desc">
            {t(
              '自建审批流转与多级节点校验；Webhook 机器人同步推送审批卡片与流转动态。',
              'Built-in approval routing with multi-step validation; Webhook bots sync approval cards and updates.',
            )}
          </span>
        </div>
        <div className="approval-toolbar-actions">
          <button
            type="button"
            className="hud-btn hud-btn-ghost approval-toolbar-btn"
            onClick={() => setShowWorkflowModal(true)}
            title={t('以弹窗形式管理或查看流程定义', 'View or configure workflow definitions')}
          >
            <Sliders size={14} />
            <span>{t('流程定义', 'Workflows')}</span>
          </button>
          {workflow?.enabled && canSubmitRequest && (
            <button
              type="button"
              className="hud-btn hud-btn-ghost approval-toolbar-btn"
              onClick={() => setShowSubmit(true)}
            >
              <Plus size={14} />
              <span>{t('发起审批', 'New Request')}</span>
            </button>
          )}
          <button
            type="button"
            className="hud-btn hud-btn-ghost approval-toolbar-btn"
            onClick={() => void load()}
            title={t('重新拉取审批单及流程数据', 'Reload requests and workflow definitions')}
          >
            <RefreshCw size={14} />
            <span>{t('刷新', 'Refresh')}</span>
          </button>
        </div>
      </div>

      {/* 核心工作台：Master-Detail 双栏联动 */}
      <div className="approval-workspace">
        <ApprovalMasterList
          requests={requests}
          selectedRequestId={selectedRequestId}
          onSelectRequest={(id, reqItem) => {
            setSelectedRequestId(id);
            void loadDetail(id, reqItem);
          }}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          searchKeyword={searchKeyword}
          onSearchKeywordChange={setSearchKeyword}
        />

        <ApprovalDetailView
          item={selectedItem}
          detail={selectedDetail}
          change={selectedChange}
          canAct={Boolean(canActOnSelectedStep)}
          actingId={actingId}
          rejectComment={selectedItem ? rejectComments[selectedItem.id] || '' : ''}
          onRejectCommentChange={(val) => {
            if (selectedItem) {
              setRejectComments((prev) => ({ ...prev, [selectedItem.id]: val }));
            }
          }}
          onAct={act}
        />
      </div>

      {/* 流程定义弹窗 */}
      <WorkflowDefinitionModal
        isOpen={showWorkflowModal}
        onClose={() => setShowWorkflowModal(false)}
        canManage={canManage}
        currentWorkflowKey={selectedWorkflowKey}
        workflow={workflow}
        draft={draft}
        setDraft={setDraft}
        onSwitchWorkflow={switchWorkflow}
        onSaveWorkflow={saveWorkflow}
        saving={saving}
      />

      {/* 发起审批弹窗 */}
      <ApprovalSubmitModal
        isOpen={showSubmit}
        onClose={() => setShowSubmit(false)}
        workflow={workflow}
        submitTitle={submitTitle}
        setSubmitTitle={setSubmitTitle}
        submitForm={submitForm}
        setSubmitForm={setSubmitForm}
        onSubmit={submitRequest}
        submitting={submitting}
      />
    </div>
  );
}
