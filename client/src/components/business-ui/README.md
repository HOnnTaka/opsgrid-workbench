# 业务组件文档

本文档说明 `client/src/components/business-ui/` 中现存公共业务组件的类型与调用接口（已移除历史上未使用的独立展示/部门选择组件）。

---

## 目录

- [现有组件总览](#现有组件总览)
- [类型统一规范](#类型统一规范)
- [UserSelect 用户选择组件](#userselect-用户选择组件)
- [ChatSelect 群组选择组件](#chatselect-群组选择组件)
- [UserProfile 用户详情组件](#userprofile-用户详情组件)

---

## 现有组件总览

- `UserSelect`（`user-select/`）：平台用户搜索与选择组件
- `ChatSelect`（`chat-select/`）：协作群聊搜索与选择组件，见 [chat-select/README.md](./chat-select/README.md)
- `UserProfile`（`user-profile/`）：用户资料与名片渲染组件
- `SkuDecisionDock`（`SkuDecisionDock/`）：侧边决策详情抽屉，见 [SkuDecisionDock/README.md](./SkuDecisionDock/README.md)
- `DualTrackInventoryChart`（`DualTrackInventoryChart/`）：双轨库存推演图组件
- `BatchSearchPopover`（`batch-search-popover/`）：批量款号/SKU 搜索弹层，见 [batch-search-popover/README.md](./batch-search-popover/README.md)
- `ConfigChangePanel`（`config-change-panel/`）：配置权限与变更记录面板，见 [config-change-panel/README.md](./config-change-panel/README.md)
- `GlobalFilterPopover` 与 `SpuFilterPopovers`：全局/SPU 多维筛选浮层组件
- `OperationalPage`：运营工作台通用页头与面板容器

---

## 类型统一规范

### 部门类型

```typescript
interface Department {
  id: string;
  name: string;
}
```

### 群组类型

```typescript
interface Chat {
  id: string;
  name: string;
  avatar: string;
}
```

---

## UserSelect 用户选择组件

**组件路径**：`@/components/business-ui/user-select`

### 功能概述

- 用于表单录入人员字段，打开弹层后提供内置搜索。
- 仅支持 **ID 模式**：`value` / `onChange` 使用用户 `user_id`（string）。
- 组件内置用户检索接口调用，无需由业务页传入数据源。

### 类型定义

```typescript
type TriggerType = 'button' | 'search' | 'custom';

interface UserSelectSingleProps {
  value: string | null;
  onChange: (value: string | null) => void;
  multiple?: false;
  triggerType?: TriggerType;
  disabled?: boolean;
  placeholder?: string;
}

interface UserSelectMultipleProps {
  value: string[];
  onChange: (value: string[]) => void;
  multiple: true;
  triggerType?: TriggerType;
  disabled?: boolean;
  placeholder?: string;
}

type UserSelectProps = UserSelectSingleProps | UserSelectMultipleProps;
```

### Props 说明

| 属性 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `value` | `string \| null` / `string[]` | - | **必填**。单选传 `string \| null`，多选传 `string[]` |
| `onChange` | `function` | - | **必填**。值变化回调，返回值形态与 `value` 匹配 |
| `multiple` | `boolean` | `false` | 是否多选 |
| `triggerType` | `'button' \| 'search' \| 'custom'` | `'button'` | 触发器类型，仅影响外观 |
| `disabled` | `boolean` | `false` | 是否禁用 |
| `placeholder` | `string` | `'请选择'` | 占位文本 |

### 受控规范

1. 始终传 `value` 与 `onChange`。
2. 禁止传入 `undefined` 或原始 `User` 对象。
3. 单选清空传 `null`，多选清空传 `[]`。

### 使用示例

```tsx
import { useState } from 'react';
import { UserSelect } from '@/components/business-ui/user-select';

function SingleSelectExample() {
  const [userId, setUserId] = useState<string | null>(null);
  return <UserSelect value={userId} onChange={setUserId} placeholder="请选择用户" />;
}
```

---

## ChatSelect 群组选择组件

**组件路径**：`@/components/business-ui/chat-select`

### 功能概述

- 用于表单录入协作群组字段，内置检索与选中回显。
- 仅支持 **ID 模式**：`value` / `onChange` 使用协作群 `chatID`（string）。

### 类型定义

```typescript
interface ChatSelectSingleProps {
  value: string | null;
  onChange: (value: string | null) => void;
  multiple?: false;
  triggerType?: 'button' | 'search' | 'custom';
  disabled?: boolean;
  placeholder?: string;
}

interface ChatSelectMultipleProps {
  value: string[];
  onChange: (value: string[]) => void;
  multiple: true;
  triggerType?: 'button' | 'search' | 'custom';
  disabled?: boolean;
  placeholder?: string;
}
```

### Props 说明

| 属性 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `value` | `string \| null` / `string[]` | - | **必填**。单选传 `string \| null`（群组 ID），多选传 `string[]` |
| `onChange` | `function` | - | **必填**。值变化回调，返回值形态与 `value` 匹配 |
| `multiple` | `boolean` | `false` | 是否多选 |
| `triggerType` | `'button' \| 'search' \| 'custom'` | `'button'` | 触发器类型，仅影响样式 |
| `disabled` | `boolean` | `false` | 是否禁用 |
| `placeholder` | `string` | `'请选择'` | 占位文本 |
| `getOptionDisabled` | `(chat) => boolean` | - | 判断选项是否禁用 |

### 使用示例

```tsx
import { useState } from 'react';
import { ChatSelect } from '@/components/business-ui/chat-select';

function SingleSelectExample() {
  const [chatId, setChatId] = useState<string | null>(null);
  return <ChatSelect value={chatId} onChange={setChatId} placeholder="请选择群组" />;
}
```

---

## UserProfile 用户详情组件

**组件路径**：`@/components/business-ui/user-profile/user-profile`

### 功能概述

- 展示用户详细信息卡片，支持标准资料卡片与邮箱跳转与错误重试。

### Props 说明

| 属性 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `value` | `string \| UserInput` | - | 用户 ID 或用户对象 |
| `userId` / `user_id` | `string` | - | 兼容传入的用户 ID |
| `accountType` | `'apaas' \| 'lark'` | `'apaas'` | 账号体系 |

### 使用示例

```tsx
import { UserProfile } from '@/components/business-ui/user-profile/user-profile';

function BasicExample() {
  return <UserProfile value="user-123" />;
}
```
