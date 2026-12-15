# ConfigChangePanel（配置权限与变更记录面板）

目标维护、定位维护、比例维护三个配置维护页共用的权限提示与变更记录面板。

## 职责

- 展示当前账号在库存角色体系下的写权限级别：只读、运营（提交审批）、管理员（直接生效）、维护（目标、比例、定位直接生效）。
- 展示当前维护页的配置变更记录，支持按条展开查看变更前后明细。
- 不承担任何业务计算，变更明细由 `@client/src/pages/DailyInventory/config-change-service.ts` 归一化。

## 使用方式

```tsx
const access = useInventoryAccess();

<ConfigChangePanel domain="target" access={access} refreshToken={changeRefreshToken} />
```

## Props

| 名称 | 类型 | 说明 |
| --- | --- | --- |
| `domain` | `InventoryConfigChangeDomain` | 变更域，对应三个维护页之一 |
| `access` | `InventoryAccessState` | `useInventoryAccess()` 返回的角色权限状态 |
| `refreshToken` | `number` | 提交成功后自增，用于触发变更记录重新拉取 |

## 约定

- 权限文案与状态标签统一收敛在本组件与 `config-change-service.ts`，页面不得自行拼接权限判断文案。
- 样式只消费主题变量，禁止硬编码色值，并兼容 `prefers-reduced-motion: reduce`。
