export type BatchSearchMatchMode = 'exact' | 'includes';

export interface BatchSearchValue {
  /** 原始多行文本 */
  text: string;
  /** 解析并去重后的词元列表 */
  tokens: string[];
  /** 匹配模式：exact 精准匹配（默认） | includes 包含匹配 */
  mode: BatchSearchMatchMode;
}

export interface BatchSearchPopoverProps {
  /** 当前选中的词元列表 */
  tokens?: string[];
  /** 匹配模式 */
  mode?: BatchSearchMatchMode;
  /** 触发应用/搜索变更的回调 */
  onChange: (value: BatchSearchValue) => void;
  /** 弹层标题，默认：'批量搜索款号/SKU' */
  title?: string;
  /** 输入框占位符提示 */
  placeholder?: string;
  /** 外部单行搜索词（若用户在单行输入框中输入，打开弹层可自动带入） */
  singleKeyword?: string;
  /** 禁用状态 */
  disabled?: boolean;
  /** 自定义触发按钮 class */
  triggerClassName?: string;
  /** 最大解析条数限制，默认 500 */
  maxCount?: number;
}
