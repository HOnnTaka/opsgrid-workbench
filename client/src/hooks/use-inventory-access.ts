import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import { tStatic } from '@/i18n';
import type { MaintenanceDomain } from '@shared/maintenance-batch';
import { hasInventoryRole, isMaintainerDomain, type InventoryRole } from '@shared/inventory-access';

export type { InventoryRole } from '@shared/inventory-access';

export type InventoryAccessSnapshot = {
  authenticated: boolean;
  userId: string | null;
  userName: string | null;
  role: InventoryRole | null;
  canRead: boolean;
  canManage: boolean;
  roles: InventoryRole[];
  tenantId?: string | number | null;
  appId?: string | null;
  roleManageUrl?: string | null;
};

export type InventoryAccessState = InventoryAccessSnapshot & {
  loading: boolean;
  /** 阅读者：仅可查看，所有编辑与保存入口必须关闭 */
  isReadOnly: boolean;
  /** 运营：可编辑，但保存即提交审批，审批通过后才生效 */
  canSubmitApproval: boolean;
  /** 管理员：保存直接生效 */
  canApplyDirectly: boolean;
  /** 是否允许打开系统管理页：全部登录角色均可进入只读查看，编辑与成员增删仍仅管理员可操作 */
  canAccessAdmin: boolean;
};

/**
 * 权限快照缺失时的保守取值：宁可降级为只读，也不放开写权限。
 */
export const EMPTY_INVENTORY_ACCESS: InventoryAccessSnapshot = {
  authenticated: false,
  userId: null,
  userName: null,
  role: null,
  canRead: false,
  canManage: false,
  roles: [],
  tenantId: null,
  appId: null,
  roleManageUrl: null,
};

export function toInventoryAccessState(
  access: InventoryAccessSnapshot | undefined,
  loading: boolean,
  domain?: MaintenanceDomain,
): InventoryAccessState {
  const snapshot = access || EMPTY_INVENTORY_ACCESS;
  // 多角色账号按 roles 合并判断，role 只代表当前最高优先级身份
  const isOperator = hasInventoryRole(snapshot, 'inventory_operator');
  // 双重校验：既要服务端判定可管理，也要角色标识确为管理员，避免异常快照放开直接写入
  const canApplyDirectly =
    (snapshot.canManage === true && snapshot.role === 'inventory_admin') ||
    (snapshot.authenticated && Boolean(snapshot.userId) && snapshot.role === 'inventory_maintainer' && isMaintainerDomain(domain));
  const canSubmitApproval = canApplyDirectly || isOperator;
  // 系统管理页对全部已登录角色开放只读查看；写权限仍由 canManage / canApplyDirectly 单独把关
  const canAccessAdmin = snapshot.authenticated === true;
  return {
    ...snapshot,
    loading,
    isReadOnly: !canSubmitApproval,
    canSubmitApproval,
    canApplyDirectly,
    canAccessAdmin,
  };
}

/**
 * 统一的写权限拒绝提示：加载中提示核验中，其余情况明确只读。
 * 入参只取 loading，便于调用方用 ref 承载最新权限而不受陈旧闭包影响。
 */
export function describeWriteDenial(
  access: Pick<InventoryAccessState, 'loading'>,
): string {
  if (access.loading) {
    return tStatic('正在核验当前账号权限，请稍候再试。', 'Verifying account permissions, please try again shortly.');
  }
  return tStatic('当前角色对本项配置仅有查看权限，无法修改。', 'Your current role has read-only access to this configuration.');
}

/**
 * 统一的系统管理页拒绝提示：仅未登录或权限快照校验失败时触发。
 */
export function describeAdminAccessDenial(
  access?: Pick<InventoryAccessState, 'loading'>,
): string {
  if (access?.loading) {
    return tStatic('正在核验系统管理权限，请稍候再试。', 'Verifying admin access permissions, please try again shortly.');
  }
  return tStatic(
    '当前账号未登录或权限校验失败，无法访问系统管理页，请刷新后重试。',
    'Not signed in or permission verification failed. Please refresh and try again.',
  );
}

/**
 * 写操作文案：管理员直接保存，运营提交审批；无写权限时保持中性文案，按钮由业务侧禁用。
 */
export function describeWriteAction(access: InventoryAccessState): string {
  return access.canSubmitApproval && !access.canApplyDirectly
    ? tStatic('提交审批', 'Submit for Approval')
    : tStatic('保存配置', 'Save Config');
}

const WRITE_DENIAL_COOLDOWN_MS = 800;
let lastWriteDenialAt = 0;

/**
 * 统一的写权限拒绝提示：短时间内重复触发只提示一次，
 * 避免同一个操作里“权限提示”与业务成功提示先后抢屏造成弹窗错序。
 */
export function notifyWriteDenial(
  access: Pick<InventoryAccessState, 'loading'>,
): void {
  const now = Date.now();
  if (now - lastWriteDenialAt < WRITE_DENIAL_COOLDOWN_MS) return;
  lastWriteDenialAt = now;
  toast.info(describeWriteDenial(access));
}

let cachedAccess: InventoryAccessSnapshot | undefined;
let accessPromise: Promise<InventoryAccessSnapshot> | undefined;

export function fetchInventoryAccess(): Promise<InventoryAccessSnapshot> {
  if (cachedAccess) return Promise.resolve(cachedAccess);
  if (!accessPromise) {
    accessPromise = axiosForBackend
      .get<InventoryAccessSnapshot>('/api/inventory-access/me')
      .then((response) => {
        cachedAccess = response.data;
        return cachedAccess;
      })
      .catch(() => EMPTY_INVENTORY_ACCESS)
      .finally(() => {
        accessPromise = undefined;
      });
  }
  return accessPromise;
}

/**
 * 读取当前登录账号的库存角色：阅读者只读、运营提交审批、管理员直接生效。
 */
export function useInventoryAccess(domain?: MaintenanceDomain): InventoryAccessState {
  const [access, setAccess] = useState<InventoryAccessSnapshot | undefined>(
    () => cachedAccess,
  );
  const [loading, setLoading] = useState<boolean>(() => !cachedAccess);

  useEffect(() => {
    if (cachedAccess) return undefined;
    let mounted = true;
    setLoading(true);
    fetchInventoryAccess()
      .then((next) => {
        if (mounted) setAccess(next);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  return toInventoryAccessState(access, loading, domain);
}
