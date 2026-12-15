import type { MaintenanceDomain } from './maintenance-batch';

export type InventoryRole = 'inventory_reader' | 'inventory_operator' | 'inventory_admin' | 'inventory_maintainer';

export const INVENTORY_ROLE_LABELS: Record<InventoryRole, string> = {
  inventory_reader: '只读',
  inventory_operator: '运营',
  inventory_admin: '管理员',
  inventory_maintainer: '维护',
};

export type InventoryRoleMember = {
  userId: string;
  name: string | null;
  avatar: string | null;
  email: string | null;
  department: string | null;
};

export type InventoryRoleDepartment = {
  id: string;
  name: string;
};

export type InventoryRoleGroupChat = {
  chatId: string;
  name: string;
  avatar: string | null;
};

export type InventoryRoleMemberGroup = {
  roleId: string;
  roleName: string;
  description: string;
  members: InventoryRoleMember[];
  /** 按部门授权的部门列表（含 id 与名称） */
  departments: InventoryRoleDepartment[];
  /** 按群组授权的群聊列表 */
  groupChats: InventoryRoleGroupChat[];
  /** 是否包含应用开发者（如「当前应用开发者」） */
  hasAppDeveloper: boolean;
  /** 平台按全员授权，无法展开成个人列表时为 true */
  grantedToAll: boolean;
};

export type AddRoleMembersInput = {
  userIds?: string[];
  departmentIds?: string[];
  chatIds?: string[];
  isContainsAdmin?: boolean;
};

export type RemoveRoleMemberInput = {
  type?: 'user' | 'department' | 'chat' | 'developer';
  id?: string;
  userId?: string;
};

export type SearchEntityResult = {
  users: Array<{
    id: string;
    name: string;
    avatar: string | null;
    email: string | null;
    department: string | null;
  }>;
  departments: Array<{
    id: string;
    name: string;
  }>;
  chats: Array<{
    id: string;
    name: string;
    avatar: string | null;
    userCount: number | null;
  }>;
};

/** 多角色快照按 roles 合并判断能力，role 只代表当前最高优先级身份。 */
export function hasInventoryRole(
  snapshot: { role?: InventoryRole | null; roles?: readonly string[] | null },
  target: InventoryRole,
): boolean {
  if (snapshot.role === target) return true;
  return Array.isArray(snapshot.roles) && snapshot.roles.includes(target);
}

/** 维护角色仅可直接保存目标、比例和定位，其他设置继续由管理员管理。 */
export function isMaintainerDomain(domain?: MaintenanceDomain): boolean {
  return domain === 'target' || domain === 'allocation' || domain === 'style-location';
}
