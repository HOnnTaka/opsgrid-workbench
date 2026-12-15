import { useCallback, useEffect, useRef, useState } from 'react';
import { axiosForBackend } from '@/platform-kit/utils/getAxiosForBackend';
import {
  Building2,
  Check,
  Code2,
  Globe,
  LoaderCircle,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  INVENTORY_ROLE_LABELS,
  type InventoryRole,
  type InventoryRoleDepartment as RoleDepartment,
  type InventoryRoleGroupChat as RoleGroupChat,
  type InventoryRoleMember as RoleMember,
  type InventoryRoleMemberGroup as RoleMemberGroup,
  type SearchEntityResult,
} from '@shared/inventory-access';

export type { RoleMember, RoleDepartment, RoleGroupChat, RoleMemberGroup };

export type EntityType = 'user' | 'department' | 'chat' | 'developer';

export type SelectedEntity = {
  type: EntityType;
  id: string;
  name: string;
  avatar?: string | null;
  sub?: string | null;
};

function initialOf(name: string) {
  return name.replace(/[^一-龥a-zA-Z0-9]/g, '').charAt(0) || '用';
}

const ROLE_DISPLAY_ORDER: Record<string, number> = {
  inventory_maintainer: 1,
  inventory_operator: 2,
  inventory_admin: 3,
  inventory_reader: 4,
};

function errorMessage(error: unknown) {
  if (error && typeof error === 'object' && 'response' in error) {
    const data = (
      error as { response?: { data?: { message?: string | string[] } } }
    ).response?.data;
    if (Array.isArray(data?.message)) return data.message.join('；');
    if (data?.message) return data.message;
  }
  return '角色成员操作失败，请稍后重试。';
}

/**
 * 平等胶囊组件：统一渲染人员、部门、群组与开发者范围
 */
function MemberCapsule({
  type,
  id,
  name,
  avatar,
  sub,
  roleId,
  roleName,
  removable = true,
  disabled = false,
  confirmingKey,
  deletingKey,
  onRequestRemove,
  onCancelRemove,
  onConfirmRemove,
}: {
  type: EntityType;
  id: string;
  name: string;
  avatar?: string | null;
  sub?: string | null;
  roleId: string;
  roleName: string;
  removable?: boolean;
  disabled?: boolean;
  confirmingKey: string | null;
  deletingKey: string | null;
  onRequestRemove: (key: string) => void;
  onCancelRemove: () => void;
  onConfirmRemove: (
    roleId: string,
    roleName: string,
    type: EntityType,
    id: string,
    name: string,
  ) => void;
}) {
  const key = `${roleId}:${type}:${id}`;
  const isConfirming = confirmingKey === key;
  const isDeleting = deletingKey === key;

  return (
    <div
      className={`role-capsule-item role-capsule-${type} ${isConfirming ? 'is-confirming' : ''}`}
      title={sub ? `${name} (${sub})` : name}
    >
      {type === 'user' && (
        <Avatar className="role-capsule-avatar">
          {avatar && <AvatarImage src={avatar} alt={name} loading="lazy" />}
          <AvatarFallback>{initialOf(name)}</AvatarFallback>
        </Avatar>
      )}

      {type === 'department' && (
        <span className="role-capsule-icon-badge department">
          <Building2 size={11} />
        </span>
      )}

      {type === 'chat' &&
        (avatar ? (
          <Avatar className="role-capsule-avatar">
            <AvatarImage src={avatar} alt={name} loading="lazy" />
            <AvatarFallback>
              <MessageSquare size={10} />
            </AvatarFallback>
          </Avatar>
        ) : (
          <span className="role-capsule-icon-badge chat">
            <MessageSquare size={11} />
          </span>
        ))}

      {type === 'developer' && (
        <span className="role-capsule-icon-badge developer">
          <Code2 size={11} />
        </span>
      )}

      <span className="role-capsule-label">{name}</span>
      {sub && type === 'user' && <span className="role-capsule-sub">{sub}</span>}

      {removable && !isConfirming && (
        <button
          type="button"
          className="role-capsule-remove"
          disabled={disabled || isDeleting}
          onClick={() => onRequestRemove(key)}
          title={`从【${roleName}】移除`}
          aria-label={`从${roleName}移除${name}`}
        >
          {isDeleting ? (
            <LoaderCircle className="admin-spinner" size={10} />
          ) : (
            <X size={11} />
          )}
        </button>
      )}

      {removable && isConfirming && (
        <div className="role-capsule-confirm-box">
          <span className="role-capsule-confirm-hint">确认移除?</span>
          <button
            type="button"
            className="role-capsule-confirm-btn"
            disabled={disabled || isDeleting}
            onClick={() => onConfirmRemove(roleId, roleName, type, id, name)}
            title="确认移除"
          >
            {isDeleting ? (
              <LoaderCircle className="admin-spinner" size={10} />
            ) : (
              <Check size={11} />
            )}
          </button>
          <button
            type="button"
            className="role-capsule-cancel-btn"
            disabled={disabled || isDeleting}
            onClick={onCancelRemove}
            title="取消"
          >
            <X size={11} />
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * 统一综合搜索面板（人员、部门、群组）
 */
function UnifiedSearchSection({
  roleId,
  roleName,
  hasAppDeveloper,
  actionBusy,
  onClose,
  onSubmit,
}: {
  roleId: string;
  roleName: string;
  hasAppDeveloper?: boolean;
  actionBusy: boolean;
  onClose: () => void;
  onSubmit: (
    roleId: string,
    roleName: string,
    selected: SelectedEntity[],
  ) => Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<{
    users: Array<{
      id: string;
      name: string;
      avatar: string | null;
      email: string | null;
      department: string | null;
    }>;
    departments: Array<{ id: string; name: string }>;
    chats: Array<{
      id: string;
      name: string;
      avatar: string | null;
      userCount: number | null;
    }>;
  }>({ users: [], departments: [], chats: [] });
  const [selected, setSelected] = useState<SelectedEntity[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // 防抖检索
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults({ users: [], departments: [], chats: [] });
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await axiosForBackend.get<{
          users: any[];
          departments: any[];
          chats: any[];
        }>(`/api/inventory-access/members/search?q=${encodeURIComponent(q)}`);
        setResults({
          users: res.data?.users || [],
          departments: res.data?.departments || [],
          chats: res.data?.chats || [],
        });
      } catch {
        setResults({ users: [], departments: [], chats: [] });
      } finally {
        setSearching(false);
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [query]);

  const toggleSelect = (entity: SelectedEntity) => {
    setSelected((prev) => {
      const exists = prev.some(
        (item) => item.type === entity.type && item.id === entity.id,
      );
      if (exists) {
        return prev.filter(
          (item) => !(item.type === entity.type && item.id === entity.id),
        );
      }
      return [...prev, entity];
    });
  };

  const isChecked = (type: EntityType, id: string) => {
    return selected.some((item) => item.type === type && item.id === id);
  };

  const totalResultsCount =
    results.users.length + results.departments.length + results.chats.length;

  return (
    <div className="role-unified-search-panel">
      <div className="role-unified-search-header">
        <span className="role-unified-search-title">
          添加成员至【{roleName}】
        </span>
        <button
          type="button"
          className="role-unified-close-btn"
          onClick={onClose}
          disabled={actionBusy}
          title="关闭"
        >
          <X size={14} />
        </button>
      </div>

      {/* 已选胶囊列表 */}
      {selected.length > 0 && (
        <div className="role-unified-selected-bar">
          <span className="role-unified-selected-hint">
            已选 {selected.length} 项:
          </span>
          <div className="role-unified-selected-tags">
            {selected.map((item) => (
              <span
                key={`${item.type}:${item.id}`}
                className={`role-selected-chip chip-${item.type}`}
              >
                {item.type === 'user' && (
                  <Users size={11} className="role-chip-icon text-muted-foreground" />
                )}
                {item.type === 'department' && (
                  <Building2 size={11} className="role-chip-icon text-blue-600" />
                )}
                {item.type === 'chat' && (
                  <MessageSquare size={11} className="role-chip-icon text-purple-600" />
                )}
                {item.type === 'developer' && (
                  <Code2 size={11} className="role-chip-icon text-emerald-600" />
                )}
                <span className="role-chip-text">{item.name}</span>
                <button
                  type="button"
                  className="role-chip-remove"
                  onClick={() => toggleSelect(item)}
                  title="取消选中"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 综合搜索输入框 */}
      <div className="role-unified-input-wrap">
        <Search className="role-unified-search-icon" size={14} />
        <input
          ref={inputRef}
          type="text"
          className="role-unified-input"
          placeholder="搜索姓名、邮箱、部门或群聊（如输入“计划”）..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          disabled={actionBusy}
        />
        {query && (
          <button
            type="button"
            className="role-unified-input-clear"
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => setQuery('')}
            aria-label="清空搜索"
            title="清空搜索"
          >
            <X size={12} />
          </button>
        )}
      </div>

      {/* 下拉分类结果区域 */}
      <div className="role-unified-dropdown">
        {searching && (
          <div className="role-unified-loading">
            <LoaderCircle className="admin-spinner" size={14} />
            <span>正在搜索平台通讯录与群组…</span>
          </div>
        )}

        {!searching && query.trim() && totalResultsCount === 0 && (
          <div className="role-unified-empty">
            <span>未找到包含 “{query}” 的人员、部门或群聊</span>
          </div>
        )}

        {!searching && !query.trim() && (
          <div className="role-unified-preset-area">
            <div className="role-unified-preset-hint">
              输入关键词同时搜索平台人员、部门或群聊；也可快捷授权应用开发者：
            </div>
            {!hasAppDeveloper && (
              <div
                className={`role-unified-item ${
                  isChecked('developer', 'app_developer') ? 'is-checked' : ''
                }`}
                onClick={() =>
                  toggleSelect({
                    type: 'developer',
                    id: 'app_developer',
                    name: '当前应用开发者',
                  })
                }
              >
                <div className="role-unified-item-left">
                  <span className="role-item-icon-badge developer">
                    <Code2 size={13} />
                  </span>
                  <div className="role-item-meta">
                    <strong>当前应用开发者</strong>
                    <span>授权当前应用的开发者拥有该角色</span>
                  </div>
                </div>
                <div className="role-unified-checkbox">
                  {isChecked('developer', 'app_developer') && <Check size={12} />}
                </div>
              </div>
            )}
          </div>
        )}

        {!searching && totalResultsCount > 0 && (
          <div className="role-unified-groups">
            {/* 人员 */}
            {results.users.length > 0 && (
              <div className="role-unified-group">
                <div className="role-unified-group-header">
                  <span className="role-unified-group-title">
                    <Users size={12} className="text-muted-foreground" /> 人员 ({results.users.length})
                  </span>
                </div>
                {results.users.map((u) => {
                  const checked = isChecked('user', u.id);
                  return (
                    <div
                      key={u.id}
                      className={`role-unified-item ${
                        checked ? 'is-checked' : ''
                      }`}
                      onClick={() =>
                        toggleSelect({
                          type: 'user',
                          id: u.id,
                          name: u.name,
                          avatar: u.avatar,
                          sub: u.department || u.email,
                        })
                      }
                    >
                      <div className="role-unified-item-left">
                        <Avatar className="role-item-avatar">
                          {u.avatar && (
                            <AvatarImage src={u.avatar} alt={u.name} />
                          )}
                          <AvatarFallback>{initialOf(u.name)}</AvatarFallback>
                        </Avatar>
                        <div className="role-item-meta">
                          <strong>{u.name}</strong>
                          <span>{u.department || u.email || u.id}</span>
                        </div>
                      </div>
                      <div className="role-unified-checkbox">
                        {checked && <Check size={12} />}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 部门 */}
            {results.departments.length > 0 && (
              <div className="role-unified-group">
                <div className="role-unified-group-header">
                  <span className="role-unified-group-title">
                    <Building2 size={12} className="text-blue-600" /> 部门 ({results.departments.length})
                  </span>
                </div>
                {results.departments.map((d) => {
                  const checked = isChecked('department', d.id);
                  return (
                    <div
                      key={d.id}
                      className={`role-unified-item ${
                        checked ? 'is-checked' : ''
                      }`}
                      onClick={() =>
                        toggleSelect({
                          type: 'department',
                          id: d.id,
                          name: d.name,
                        })
                      }
                    >
                      <div className="role-unified-item-left">
                        <span className="role-item-icon-badge department">
                          <Building2 size={13} />
                        </span>
                        <div className="role-item-meta">
                          <strong>{d.name}</strong>
                          <span>组织部门</span>
                        </div>
                      </div>
                      <div className="role-unified-checkbox">
                        {checked && <Check size={12} />}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* 群聊 */}
            {results.chats.length > 0 && (
              <div className="role-unified-group">
                <div className="role-unified-group-header">
                  <span className="role-unified-group-title">
                    <MessageSquare size={12} className="text-purple-600" /> 群聊 ({results.chats.length})
                  </span>
                </div>
                {results.chats.map((c) => {
                  const checked = isChecked('chat', c.id);
                  return (
                    <div
                      key={c.id}
                      className={`role-unified-item ${
                        checked ? 'is-checked' : ''
                      }`}
                      onClick={() =>
                        toggleSelect({
                          type: 'chat',
                          id: c.id,
                          name: c.name,
                          avatar: c.avatar,
                          sub: c.userCount ? `${c.userCount}人` : undefined,
                        })
                      }
                    >
                      <div className="role-unified-item-left">
                        {c.avatar ? (
                          <Avatar className="role-item-avatar">
                            <AvatarImage src={c.avatar} alt={c.name} />
                            <AvatarFallback>
                              <MessageSquare size={11} />
                            </AvatarFallback>
                          </Avatar>
                        ) : (
                          <span className="role-item-icon-badge chat">
                            <MessageSquare size={13} />
                          </span>
                        )}
                        <div className="role-item-meta">
                          <strong>{c.name}</strong>
                          <span>
                            {c.userCount
                              ? `群成员 ${c.userCount} 人`
                              : '协作群聊'}
                          </span>
                        </div>
                      </div>
                      <div className="role-unified-checkbox">
                        {checked && <Check size={12} />}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 底部确认操作 */}
      <div className="role-unified-actions">
        <button
          type="button"
          className="hud-btn hud-btn-ghost hud-btn-xs"
          onClick={onClose}
          disabled={actionBusy}
        >
          取消
        </button>
        <button
          type="button"
          className="hud-btn hud-btn-primary hud-btn-xs"
          disabled={actionBusy || selected.length === 0}
          onClick={() => void onSubmit(roleId, roleName, selected)}
        >
          {actionBusy ? (
            <>
              <LoaderCircle className="admin-spinner" size={12} />
              <span>保存中…</span>
            </>
          ) : (
            <>
              <Check size={12} />
              <span>确认添加 ({selected.length})</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}

export default function RoleMemberManager({ readOnly = false }: { readOnly?: boolean }) {
  const [groups, setGroups] = useState<RoleMemberGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string>();
  const [activeAddRoleId, setActiveAddRoleId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmingKey, setConfirmingKey] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(undefined);
    try {
      const response = await axiosForBackend.get<{
        groups: RoleMemberGroup[];
      }>('/api/inventory-access/members');
      setGroups(response.data?.groups || []);
    } catch (loadError) {
      if (!silent) setGroups([]);
      setError(errorMessage(loadError));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddEntities = useCallback(
    async (roleId: string, roleName: string, selected: SelectedEntity[]) => {
      if (selected.length === 0) return;
      setActionBusy(true);
      const userIds = selected
        .filter((s) => s.type === 'user')
        .map((s) => s.id);
      const departmentIds = selected
        .filter((s) => s.type === 'department')
        .map((s) => s.id);
      const chatIds = selected
        .filter((s) => s.type === 'chat')
        .map((s) => s.id);
      const isContainsAdmin = selected.some((s) => s.type === 'developer')
        ? true
        : undefined;

      try {
        await axiosForBackend.post('/api/inventory-access/members/add', {
          roleId,
          userIds,
          departmentIds,
          chatIds,
          isContainsAdmin,
        });

        const parts: string[] = [];
        if (userIds.length > 0) parts.push(`${userIds.length}位人员`);
        if (departmentIds.length > 0) parts.push(`${departmentIds.length}个部门`);
        if (chatIds.length > 0) parts.push(`${chatIds.length}个群组`);
        if (isContainsAdmin) parts.push('应用开发者');

        toast.success(`已向【${roleName}】成功添加 ${parts.join('、')}`);
        setActiveAddRoleId(null);
        await load(true);
      } catch (addError) {
        toast.error(errorMessage(addError));
      } finally {
        setActionBusy(false);
      }
    },
    [load],
  );

  const handleRemoveEntity = useCallback(
    async (
      roleId: string,
      roleName: string,
      type: EntityType,
      id: string,
      name: string,
    ) => {
      const key = `${roleId}:${type}:${id}`;
      setDeletingKey(key);
      try {
        await axiosForBackend.post('/api/inventory-access/members/remove', {
          roleId,
          type,
          id,
        });
        toast.success(`已从【${roleName}】移除 ${name}`);
        setConfirmingKey(null);
        await load(true);
      } catch (removeError) {
        toast.error(errorMessage(removeError));
      } finally {
        setDeletingKey(null);
      }
    },
    [load],
  );

  if (loading) {
    return (
      <div className="admin-loading">
        <LoaderCircle className="admin-spinner" size={20} />
        正在读取控制台角色成员…
      </div>
    );
  }

  return (
    <div className="role-member-panel">
      <div className="role-member-toolbar">
        <div className="role-member-toolbar-text">
          <strong>角色成员</strong>
          <span>
            {readOnly
              ? '人员、部门与群组均为平等授权实体；当前为只读查看，成员增删仅管理员可操作。'
              : '人员、部门与群组均为平等授权实体，修改实时同步至 OpsGrid 角色与权限，无需跳转管理台。'}
          </span>
        </div>
        <button
          type="button"
          className="hud-btn hud-btn-ghost"
          onClick={() => void load(true)}
          disabled={actionBusy || refreshing}
        >
          <RefreshCw
            size={14}
            className={refreshing ? 'admin-spinner' : undefined}
          />
          刷新
        </button>
      </div>

      {error && (
        <div className="admin-feedback error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="hud-btn hud-btn-ghost"
            onClick={() => void load()}
          >
            <RefreshCw size={14} />
            重试
          </button>
        </div>
      )}

      <div className="role-member-grid">
        {[...groups]
          .sort(
            (a, b) =>
              (ROLE_DISPLAY_ORDER[a.roleId] ?? 99) -
              (ROLE_DISPLAY_ORDER[b.roleId] ?? 99),
          )
          .map((group) => {
            const groupChats = group.groupChats || [];
            const appDevCount = group.hasAppDeveloper ? 1 : 0;
            const totalScopeCount =
              group.members.length +
              group.departments.length +
              groupChats.length +
              appDevCount;
            const isAdding = activeAddRoleId === group.roleId;

            return (
              <section className="role-member-card" key={group.roleId}>
                <header className="role-member-card-header">
                  <div className="role-member-card-title">
                    <ShieldCheck size={14} />
                    <strong>
                      {INVENTORY_ROLE_LABELS[group.roleId as InventoryRole] ||
                        group.roleName}
                    </strong>
                  </div>
                  <div className="role-member-card-header-actions">
                    <span className="role-member-count">
                      {group.grantedToAll ? '全员' : `${totalScopeCount} 项`}
                    </span>
                    {!readOnly && (
                      <button
                        type="button"
                        className={`role-member-add-trigger hud-btn ${
                          isAdding ? 'hud-btn-primary' : 'hud-btn-ghost'
                        }`}
                        disabled={actionBusy}
                        onClick={() => {
                          setActiveAddRoleId(isAdding ? null : group.roleId);
                        }}
                        title={`为【${group.roleName}】添加成员`}
                      >
                        {isAdding ? <X size={12} /> : <UserPlus size={12} />}
                        <span>{isAdding ? '收起' : '添加'}</span>
                      </button>
                    )}
                  </div>
                </header>

                <p className="role-member-desc">{group.description}</p>

                {/* 统一综合搜索与添加面板（只读模式不挂载） */}
                {!readOnly && isAdding && (
                  <UnifiedSearchSection
                    roleId={group.roleId}
                    roleName={group.roleName}
                    hasAppDeveloper={group.hasAppDeveloper}
                    actionBusy={actionBusy}
                    onClose={() => setActiveAddRoleId(null)}
                    onSubmit={handleAddEntities}
                  />
                )}

                {/* 平等胶囊流展示区 */}
                <div className="role-member-capsules-container">
                  <div className="role-member-capsules">
                    {/* 企业全员胶囊 */}
                    {group.grantedToAll && (
                      <div
                        className="role-capsule-item role-capsule-all"
                        title="该角色对企业全员默认生效"
                      >
                        <span className="role-capsule-icon-badge all">
                          <Globe size={11} />
                        </span>
                        <span className="role-capsule-label">企业全员（只读）</span>
                      </div>
                    )}

                    {/* 应用开发者胶囊 */}
                    {group.hasAppDeveloper && (
                      <MemberCapsule
                        type="developer"
                        id="app_developer"
                        name="当前应用开发者"
                        roleId={group.roleId}
                        roleName={group.roleName}
                        removable={!readOnly}
                        confirmingKey={confirmingKey}
                        deletingKey={deletingKey}
                        disabled={actionBusy}
                        onRequestRemove={(k) => setConfirmingKey(k)}
                        onCancelRemove={() => setConfirmingKey(null)}
                        onConfirmRemove={handleRemoveEntity}
                      />
                    )}

                    {/* 部门胶囊 */}
                    {group.departments.map((dept) => (
                      <MemberCapsule
                        key={`dept:${dept.id}`}
                        type="department"
                        id={dept.id}
                        name={dept.name}
                        roleId={group.roleId}
                        roleName={group.roleName}
                        removable={!readOnly}
                        confirmingKey={confirmingKey}
                        deletingKey={deletingKey}
                        disabled={actionBusy}
                        onRequestRemove={(k) => setConfirmingKey(k)}
                        onCancelRemove={() => setConfirmingKey(null)}
                        onConfirmRemove={handleRemoveEntity}
                      />
                    ))}

                    {/* 群聊胶囊 */}
                    {groupChats.map((chat) => (
                      <MemberCapsule
                        key={`chat:${chat.chatId}`}
                        type="chat"
                        id={chat.chatId}
                        name={chat.name}
                        avatar={chat.avatar}
                        roleId={group.roleId}
                        roleName={group.roleName}
                        removable={!readOnly}
                        confirmingKey={confirmingKey}
                        deletingKey={deletingKey}
                        disabled={actionBusy}
                        onRequestRemove={(k) => setConfirmingKey(k)}
                        onCancelRemove={() => setConfirmingKey(null)}
                        onConfirmRemove={handleRemoveEntity}
                      />
                    ))}

                    {/* 人员个人胶囊 */}
                    {group.members.map((member) => (
                      <MemberCapsule
                        key={`user:${member.userId}`}
                        type="user"
                        id={member.userId}
                        name={member.name || member.userId}
                        avatar={member.avatar}
                        sub={member.department || member.email || undefined}
                        roleId={group.roleId}
                        roleName={group.roleName}
                        removable={!readOnly}
                        confirmingKey={confirmingKey}
                        deletingKey={deletingKey}
                        disabled={actionBusy}
                        onRequestRemove={(k) => setConfirmingKey(k)}
                        onCancelRemove={() => setConfirmingKey(null)}
                        onConfirmRemove={handleRemoveEntity}
                      />
                    ))}

                    {totalScopeCount === 0 && !group.grantedToAll && (
                      <div className="role-member-empty-capsule">
                        <Users size={14} />
                        <span>{readOnly ? '暂无成员' : '暂无成员，点击右上角「+ 添加」'}</span>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            );
          })}
      </div>
    </div>
  );
}
