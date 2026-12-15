import type { ReactNode } from 'react';
import { ChevronDown, Clock, Download, History, RotateCcw, RotateCw, Search, X } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import './maintenance-toolbar.css';

/**
 * 三个配置维护页共用的顶部工具栏：左侧搜索、筛选、排序与小统计，右侧页面操作。
 * 结构对齐库销看板首页（.spu-v2-sticky-bar），保证三页与首页视觉一致。
 */
export function MaintenanceToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  filters,
  sort,
  stats,
  hasActiveFilters = false,
  onResetFilters,
  actions,
  onRefresh,
  refreshing = false,
  notice,
}: {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  filters?: ReactNode;
  sort?: ReactNode;
  stats?: ReactNode;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  actions?: ReactNode;
  /** 重新拉取页面配置数据；权限提示条收起后仍需保留该入口 */
  onRefresh?: () => void;
  refreshing?: boolean;
  notice?: ReactNode;
}) {
  return (
    <div className="maint-toolbar">
      <div className="maint-toolbar-row-primary">
        <div className="maint-toolbar-search">
          <Search size={13} className="search-icon" />
          <input
            type="text"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
          />
          {searchValue && (
            <button
              type="button"
              className="clear-btn"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={() => onSearchChange('')}
              aria-label="清空搜索"
              title="清空搜索"
            >
              <X size={12} />
            </button>
          )}
        </div>

        {sort && <div className="maint-toolbar-sort">{sort}</div>}

        {hasActiveFilters && onResetFilters && (
          <button
            type="button"
            className="spu-v2-reset-filters-btn font-mono"
            onClick={onResetFilters}
            title="清空所有已选筛选条件"
          >
            <RotateCcw size={12} />
            <span>重置</span>
          </button>
        )}

        {onRefresh && (
          <button
            type="button"
            className={`maint-toolbar-refresh maint-toolbar-refresh--mobile ${refreshing ? 'is-refreshing' : ''}`}
            onClick={onRefresh}
            disabled={refreshing}
            title={refreshing ? '正在刷新配置数据...' : '重新拉取最新配置数据'}
            aria-label={refreshing ? '正在刷新' : '刷新数据'}
          >
            <RotateCw size={13} className={refreshing ? 'is-spinning' : undefined} />
          </button>
        )}
      </div>

      <div className="maint-toolbar-row-secondary">
        {filters && <div className="maint-toolbar-filters">{filters}</div>}

        {stats && (
          <div className="maint-toolbar-stats font-mono">{stats}</div>
        )}
        {notice && <div className="maint-toolbar-notice">{notice}</div>}

        {(actions || onRefresh) && (
          <div className="maint-toolbar-right">
            {actions}
            {onRefresh && (
              <button
                type="button"
                className={`maint-toolbar-refresh maint-toolbar-refresh--desktop ${refreshing ? 'is-refreshing' : ''}`}
                onClick={onRefresh}
                disabled={refreshing}
                title={refreshing ? '正在刷新配置数据...' : '重新拉取最新配置数据'}
                aria-label={refreshing ? '正在刷新' : '刷新数据'}
              >
                <RotateCw size={13} className={refreshing ? 'is-spinning' : undefined} />
                <span>刷新</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default MaintenanceToolbar;

/**
 * 三页共用的操作入口组：
 * - 「修改历史」独立提升为一级按钮，便于随时打开侧边栏核对人工与自动同步记录；
 * - 「更多操作」收拢导出 / 审批变更记录及页面专属扩展项。
 */
export function MaintenanceMoreMenu({
  onOpenAuditHistory,
  onExport,
  exportLabel = '导出 Excel',
  exportDisabled = false,
  onOpenChangeRecords,
  pendingCount = 0,
  extraItems,
}: {
  onOpenAuditHistory?: () => void;
  onExport?: () => void;
  exportLabel?: string;
  exportDisabled?: boolean;
  onOpenChangeRecords?: () => void;
  pendingCount?: number;
  extraItems?: ReactNode;
}) {
  const hasMoreItems = Boolean(onExport || extraItems || onOpenChangeRecords);
  return (
    <>
      {onOpenAuditHistory && (
        <Button
          variant="outline"
          size="sm"
          onClick={onOpenAuditHistory}
          className="gap-1.5 text-xs px-2.5 text-muted-foreground hover:text-foreground cursor-pointer"
          title="查看修改历史与自动同步审计记录"
        >
          <History className="w-3.5 h-3.5" />
          <span>修改历史</span>
        </Button>
      )}
      {hasMoreItems && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="gap-1 text-xs px-2.5 text-muted-foreground hover:text-foreground"
            >
              <span>更多操作</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="frosted-popover w-52 text-xs">
            {onExport && (
              <DropdownMenuItem onClick={onExport} disabled={exportDisabled} className="gap-2 cursor-pointer">
                <Download className="w-3.5 h-3.5 text-muted-foreground" />
                <span>{exportLabel}</span>
              </DropdownMenuItem>
            )}
            {extraItems}
            {onOpenChangeRecords && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onOpenChangeRecords} className="gap-2 cursor-pointer">
                  <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>审批变更记录</span>
                  {pendingCount > 0 && (
                    <span className="ml-auto rounded bg-primary/12 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                      待审批 {pendingCount}
                    </span>
                  )}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );
}

