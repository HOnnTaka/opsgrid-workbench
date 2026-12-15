import type { ReactNode } from 'react';
import type { InventoryConfigChangeDomain } from '@shared/api.interface';
import type { InventoryAccessState } from '@client/src/hooks/use-inventory-access';

export interface ConfigChangePanelProps {
  /** 当前维护页所属的变更域 */
  domain: InventoryConfigChangeDomain;
  /** 当前账号的库存角色权限 */
  access: InventoryAccessState;
  /** 提交成功后自增，用于触发变更记录重新拉取 */
  refreshToken?: number;
  /** 顶栏右侧附加操作区（如待保存草稿操作） */
  actions?: ReactNode;
  /** 重新拉取业务数据；返回 true 才确认刷新成功，void 兼容旧页面但不提示已刷新。 */
  onRefreshData?: () => void | boolean | Promise<void | boolean>;
  /** 不渲染顶部权限提示条：页面已把角色身份下沉到底部用户区时使用 */
  hideBar?: boolean;
  /** 受控的变更记录抽屉开关，用于从页面工具栏的「更多操作」打开 */
  drawerOpen?: boolean;
  onDrawerOpenChange?: (open: boolean) => void;
  /** 待审批数量变化，供页面在工具栏入口上显示角标 */
  onPendingCountChange?: (count: number) => void;
}
