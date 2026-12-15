import {
  CellApiModule,
  CellStyleModule,
  ClientSideRowModelModule,
  ColumnApiModule,
  LocaleModule,
  ModuleRegistry,
  RowApiModule,
  RowStyleModule,
  TooltipModule,
  themeQuartz,
  type ColDef,
  type GridApi,
  type Module,
} from 'ag-grid-community';
import type { WorkbookPosition } from '../target-workbook-selection';

const COMMON_WORKBOOK_MODULES: readonly Module[] = [
  ClientSideRowModelModule,
  ColumnApiModule,
  LocaleModule,
  RowApiModule,
  CellApiModule,
  CellStyleModule,
  RowStyleModule,
  TooltipModule,
];

const registeredModules = new Set<Module>();

/**
 * 幂等注册工作簿表格共享 AG Grid 模块及各表格额外模块。
 */
export function registerWorkbookGridModules(extraModules: readonly Module[] = []): void {
  const pending: Module[] = [];
  for (const mod of [...COMMON_WORKBOOK_MODULES, ...extraModules]) {
    if (!registeredModules.has(mod)) {
      registeredModules.add(mod);
      pending.push(mod);
    }
  }
  if (pending.length > 0) {
    ModuleRegistry.registerModules(pending);
  }
}

export const WORKBOOK_THEME_BASE_PARAMS = {
  backgroundColor: 'var(--glass-ag-bg, var(--card))',
  foregroundColor: 'var(--foreground)',
  borderColor: 'var(--glass-border-color, var(--border))',
  accentColor: 'var(--primary)',
  fontSize: 12,
  wrapperBorderRadius: 6,
} as const;

export type WorkbookThemeOverrides = Partial<{
  headerBackgroundColor: string;
  headerTextColor: string;
  spacing: number;
  rowBorder: boolean;
}>;

/**
 * 基于工作簿统一语义 CSS 变量构建 themeQuartz 主题。
 */
export function createWorkbookGridTheme(overrides: WorkbookThemeOverrides = {}) {
  return themeQuartz.withParams({
    ...WORKBOOK_THEME_BASE_PARAMS,
    ...overrides,
  });
}

/**
 * 构建工作簿通用默认列定义，避免三张表重复声明排序与拖拽约束。
 */
export function createWorkbookDefaultColDef<TData>(overrides: Partial<ColDef<TData>> = {}): ColDef<TData> {
  return {
    sortable: false,
    resizable: true,
    suppressMovable: true,
    cellDataType: false,
    ...overrides,
  };
}

export const WORKBOOK_GRID_SHARED_PROPS = {
  animateRows: false,
  headerHeight: 30,
  suppressContextMenu: true,
  suppressMovableColumns: true,
  tooltipShowDelay: 250,
} as const;

/**
 * 判断点击事件是否为无修饰键（Shift/Ctrl/Meta/Alt）的左键单击。
 */
export function isPlainPrimaryMouseClick(event: unknown): boolean {
  const mouseEvent = event as MouseEvent | null | undefined;
  if (!mouseEvent) return true;
  return !(
    mouseEvent.shiftKey ||
    mouseEvent.ctrlKey ||
    mouseEvent.metaKey ||
    mouseEvent.altKey ||
    mouseEvent.button !== 0
  );
}

/**
 * 将 AG Grid 单元格聚焦事件同步到工作簿选区焦点保持逻辑。
 */
export function syncWorkbookFocusedCell<TData>(
  params: {
    api: GridApi<TData>;
    rowIndex: number | null;
    column: { getColId(): string } | string | null;
    rowPinned?: string | null;
  },
  retainSelectionAt: (columns: ReturnType<GridApi<TData>['getAllDisplayedColumns']>, pos: WorkbookPosition) => void,
): void {
  if (params.rowIndex != null && params.column && !params.rowPinned) {
    retainSelectionAt(params.api.getAllDisplayedColumns(), {
      rowIndex: params.rowIndex,
      colId: typeof params.column === 'string' ? params.column : params.column.getColId(),
    });
  }
}
