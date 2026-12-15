import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  GitBranchPlus,
  LoaderCircle,
  RefreshCw,
  Table2,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import type { WorkflowExcelImageMode } from '@shared/replenishment-workflow';
import { copyToClipboard } from '@/components/business-ui/CopyableCode';
import {
  BATCH_STATUS_LABELS,
  exportDecisionExcel,
  exportLeaderReviewExcel,
  exportMoldingExcel,
  exportSkuSummaryExcel,
  extractWorkflowErrorMessage,
  formatWorkflowInt,
  type ReplenishmentBatchViewDto,
} from './workflow-api';

export interface BatchContextMenuTarget {
  batch: ReplenishmentBatchViewDto;
  x: number;
  y: number;
}

export interface BatchContextMenuCapabilities {
  isArchived: boolean;
  isPruned: boolean;
  hasBitableBaseUrl: boolean;
  decisionExportMode: 'initial' | 'latest';
  canExportDecision: boolean;
  canExportMolding: boolean;
  canExportSkuSummary: boolean;
  canExportLeaderReview: boolean;
  canCreateFromBatch: boolean;
  canDeleteBatch: boolean;
}

export function resolveBatchContextMenuCapabilities(
  batch: ReplenishmentBatchViewDto,
  options: { isReadOnly: boolean },
): BatchContextMenuCapabilities {
  const isArchived = batch.status === 'archived';
  const isPruned = Boolean(
    batch.bitablePrunedAt || batch.bitableMeta?.status === 'pruned_to_excel',
  );
  const hasBitableBaseUrl = Boolean(batch.bitableMeta?.baseUrl && !isPruned);
  const hasMoldingStage =
    batch.status === 'molding_done' ||
    batch.status === 'round2_confirmed' ||
    batch.status === 'leader_ready' ||
    batch.status === 'archived';
  const hasLeaderStage =
    batch.status === 'leader_ready' || batch.status === 'archived';
  const decisionExportMode: 'initial' | 'latest' =
    batch.status === 'draft' || batch.status === 'round1_exported'
      ? 'initial'
      : 'latest';

  return {
    isArchived,
    isPruned,
    hasBitableBaseUrl,
    decisionExportMode,
    canExportDecision: !(options.isReadOnly && batch.status === 'draft'),
    canExportMolding: hasMoldingStage,
    canExportSkuSummary: hasMoldingStage,
    canExportLeaderReview: hasLeaderStage,
    canCreateFromBatch: !options.isReadOnly,
    canDeleteBatch: !options.isReadOnly,
  };
}

export interface BatchContextMenuProps {
  target: BatchContextMenuTarget | null;
  selectedBatchId: string | null;
  isReadOnly: boolean;
  imageMode: WorkflowExcelImageMode;
  onClose: () => void;
  onSelectBatch: (batchId: string) => void;
  onRefreshBatch?: () => Promise<void> | void;
  onCreateFromBatch?: (batch: ReplenishmentBatchViewDto) => void;
  onRequestDeleteBatch?: (batch: ReplenishmentBatchViewDto) => void;
}

type ExportActionKey = 'decision' | 'molding' | 'sku' | 'leader';

export const BatchContextMenu: React.FC<BatchContextMenuProps> = ({
  target,
  selectedBatchId,
  isReadOnly,
  imageMode,
  onClose,
  onSelectBatch,
  onRefreshBatch,
  onCreateFromBatch,
  onRequestDeleteBatch,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exportingKey, setExportingKey] = useState<ExportActionKey | null>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(
    null,
  );

  useEffect(() => {
    setCopiedKey(null);
    setExportingKey(null);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleScroll = () => {
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [target, onClose]);

  useLayoutEffect(() => {
    if (!target || typeof window === 'undefined') {
      setPosition(null);
      return;
    }
    const el = menuRef.current;
    const width = el?.offsetWidth || 256;
    const height = el?.offsetHeight || 360;
    const left = Math.max(8, Math.min(target.x, window.innerWidth - width - 12));
    const top = Math.max(8, Math.min(target.y, window.innerHeight - height - 12));
    setPosition({ left, top });
  }, [target]);

  const handleCopy = useCallback(
    async (text: string, label: string, key: string) => {
      const ok = await copyToClipboard(text);
      if (ok) {
        setCopiedKey(key);
        toast.success(`已复制${label}: ${text}`);
        window.setTimeout(() => {
          setCopiedKey(null);
          onClose();
        }, 240);
      } else {
        toast.error('复制失败，请重试');
      }
    },
    [onClose],
  );

  const capabilities = useMemo(() => {
    if (!target) return null;
    return resolveBatchContextMenuCapabilities(target.batch, { isReadOnly });
  }, [target, isReadOnly]);

  if (!target || !capabilities || typeof document === 'undefined') {
    return null;
  }

  const { batch } = target;
  const isSelected = batch.id === selectedBatchId;
  const statusLabel = BATCH_STATUS_LABELS[batch.status] || batch.status;
  const qty =
    batch.summary?.totalFinalQty && batch.summary.totalFinalQty > 0
      ? batch.summary.totalFinalQty
      : (batch.summary?.totalSuggestedQty ?? 0);

  const fallbackLeft = Math.max(
    8,
    Math.min(
      target.x,
      (typeof window !== 'undefined' ? window.innerWidth : 1200) - 256 - 12,
    ),
  );
  const fallbackTop = Math.max(
    8,
    Math.min(
      target.y,
      (typeof window !== 'undefined' ? window.innerHeight : 800) - 360 - 12,
    ),
  );

  const handleQuickExport = async (kind: ExportActionKey) => {
    setExportingKey(kind);
    try {
      const filename =
        kind === 'decision'
          ? await exportDecisionExcel(
              batch.id,
              capabilities.decisionExportMode,
              batch.orderDate,
              imageMode,
            )
          : kind === 'molding'
            ? await exportMoldingExcel(batch.id, batch.orderDate, imageMode)
            : kind === 'sku'
              ? await exportSkuSummaryExcel(batch.id, batch.orderDate, imageMode)
              : await exportLeaderReviewExcel(
                  batch.id,
                  batch.orderDate,
                  imageMode,
                );
      toast.success(`已导出：${filename}`);
      onClose();
    } catch (error) {
      toast.error(extractWorkflowErrorMessage(error, '导出文件失败'));
    } finally {
      setExportingKey(null);
    }
  };

  return createPortal(
    <div
      ref={menuRef}
      className="fixed z-[1300] min-w-[244px] max-w-[280px] max-h-[calc(100vh-24px)] overflow-y-auto rounded-lg border border-border frosted-popover p-1.5 text-popover-foreground shadow-2xl animate-in fade-in-0 zoom-in-95 text-xs select-none"
      style={{
        left: `${position?.left ?? fallbackLeft}px`,
        top: `${position?.top ?? fallbackTop}px`,
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* 批次头部 */}
      <div className="flex items-center justify-between border-b border-border/80 px-2 py-1.5 mb-1">
        <div className="flex flex-col min-w-0 pr-1">
          <span className="font-mono font-bold text-foreground text-xs truncate">
            {batch.batchCode}
          </span>
          <span className="text-[10px] text-muted-foreground truncate">
            {statusLabel} · 下单 {batch.orderDate} · {formatWorkflowInt(qty)} 双
          </span>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy(batch.batchCode, '批次号', 'header-code')}
          className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground transition-colors shrink-0"
          title="复制批次号"
        >
          {copiedKey === 'header-code' ? (
            <Check className="w-3 h-3 text-emerald-500" />
          ) : (
            <Copy className="w-3 h-3" />
          )}
        </button>
      </div>

      {/* 批次工作台主操作 */}
      <div className="space-y-0.5">
        {!isSelected ? (
          <button
            type="button"
            onClick={() => {
              onSelectBatch(batch.id);
              onClose();
            }}
            className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md text-left hover:bg-accent hover:text-accent-foreground cursor-pointer transition-colors group"
          >
            <FolderOpen className="w-3.5 h-3.5 shrink-0 text-primary" />
            <div className="flex flex-col flex-1 min-w-0">
              <span className="font-medium text-foreground text-xs leading-tight group-hover:text-primary">
                切换并打开此批次
              </span>
              <span className="text-[10px] text-muted-foreground leading-tight truncate">
                加载决策表与当前进度工作台
              </span>
            </div>
          </button>
        ) : (
          onRefreshBatch && (
            <button
              type="button"
              onClick={() => {
                onClose();
                void onRefreshBatch();
              }}
              className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md text-left hover:bg-accent hover:text-accent-foreground cursor-pointer transition-colors group"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0 text-primary" />
              <div className="flex flex-col flex-1 min-w-0">
                <span className="font-medium text-foreground text-xs leading-tight group-hover:text-primary">
                  刷新当前批次数据
                </span>
                <span className="text-[10px] text-muted-foreground leading-tight truncate">
                  重新同步最新状态、配码与多维表信息
                </span>
              </div>
            </button>
          )
        )}

        {capabilities.canCreateFromBatch && onCreateFromBatch && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onCreateFromBatch(batch);
            }}
            className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md text-left hover:bg-accent hover:text-accent-foreground cursor-pointer transition-colors group"
          >
            <GitBranchPlus className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
            <div className="flex flex-col flex-1 min-w-0">
              <span className="font-medium text-foreground text-xs leading-tight group-hover:text-primary">
                基于此批次新建下一版
              </span>
              <span className="text-[10px] text-muted-foreground leading-tight truncate">
                自动关联本批作为上一版决策（填充 AN 列）
              </span>
            </div>
          </button>
        )}
      </div>

      {/* 快捷导出 Excel */}
      <div className="border-t border-border/80 mt-1 pt-1 space-y-0.5">
        <button
          type="button"
          disabled={!capabilities.canExportDecision || exportingKey !== null}
          onClick={() => void handleQuickExport('decision')}
          className={`w-full flex items-center gap-2 px-2 py-1 rounded-md text-left text-[11px] transition-colors ${
            !capabilities.canExportDecision || exportingKey !== null
              ? 'opacity-50 cursor-not-allowed text-muted-foreground'
              : 'hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer'
          }`}
        >
          {exportingKey === 'decision' ? (
            <LoaderCircle className="w-3 h-3 shrink-0 animate-spin" />
          ) : (
            <Download className="w-3 h-3 shrink-0 text-blue-500" />
          )}
          <span className="truncate">
            {capabilities.decisionExportMode === 'latest'
              ? '导出回填 AO 决策表 (.xlsx)'
              : '导出 41 列决策表 (.xlsx)'}
          </span>
        </button>

        {capabilities.canExportMolding && (
          <button
            type="button"
            disabled={exportingKey !== null}
            onClick={() => void handleQuickExport('molding')}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors cursor-pointer disabled:opacity-50"
          >
            {exportingKey === 'molding' ? (
              <LoaderCircle className="w-3 h-3 shrink-0 animate-spin" />
            ) : (
              <Download className="w-3 h-3 shrink-0 text-indigo-500" />
            )}
            <span className="truncate">导出注塑配码清单 (.xlsx)</span>
          </button>
        )}

        {capabilities.canExportSkuSummary && (
          <button
            type="button"
            disabled={exportingKey !== null}
            onClick={() => void handleQuickExport('sku')}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors cursor-pointer disabled:opacity-50"
          >
            {exportingKey === 'sku' ? (
              <LoaderCircle className="w-3 h-3 shrink-0 animate-spin" />
            ) : (
              <Download className="w-3 h-3 shrink-0 text-emerald-500" />
            )}
            <span className="truncate">导出 SKU 汇总 (.xlsx)</span>
          </button>
        )}

        {capabilities.canExportLeaderReview && (
          <button
            type="button"
            disabled={exportingKey !== null}
            onClick={() => void handleQuickExport('leader')}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors cursor-pointer disabled:opacity-50"
          >
            {exportingKey === 'leader' ? (
              <LoaderCircle className="w-3 h-3 shrink-0 animate-spin" />
            ) : (
              <Download className="w-3 h-3 shrink-0 text-amber-500" />
            )}
            <span className="truncate">导出领导审核版 (.xlsx)</span>
          </button>
        )}
      </div>

      {/* 在线多维表与复制 */}
      <div className="border-t border-border/80 mt-1 pt-1 space-y-0.5">
        {capabilities.hasBitableBaseUrl && batch.bitableMeta?.baseUrl && (
          <>
            <button
              type="button"
              onClick={() => {
                window.open(
                  batch.bitableMeta!.baseUrl,
                  '_blank',
                  'noopener,noreferrer',
                );
                onClose();
              }}
              className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <Table2 className="w-3 h-3 shrink-0 text-primary" />
                <span className="truncate">打开归档多维表</span>
              </span>
              <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-70" />
            </button>
            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  batch.bitableMeta!.baseUrl,
                  '多维表链接',
                  'bitable-url',
                )
              }
              className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors cursor-pointer"
            >
              <Copy className="w-3 h-3 shrink-0" />
              <span className="truncate">复制多维表归档链接</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => void handleCopy(batch.batchCode, '批次号', 'batch-code')}
          className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors cursor-pointer"
        >
          <Copy className="w-3 h-3 shrink-0" />
          <span className="truncate">复制批次号 ({batch.batchCode})</span>
        </button>

        {batch.title && (
          <button
            type="button"
            onClick={() => void handleCopy(batch.title!, '批次名称', 'batch-title')}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-muted text-muted-foreground hover:text-foreground text-[11px] transition-colors cursor-pointer"
          >
            <Copy className="w-3 h-3 shrink-0" />
            <span className="truncate">复制批次名称</span>
          </button>
        )}
      </div>

      {/* 危险操作 */}
      {capabilities.canDeleteBatch && onRequestDeleteBatch && (
        <div className="border-t border-border/80 mt-1 pt-1">
          <button
            type="button"
            onClick={() => {
              onClose();
              onRequestDeleteBatch(batch);
            }}
            className="w-full flex items-center gap-2 px-2 py-1 rounded-md text-left hover:bg-destructive/10 text-destructive text-[11px] font-medium transition-colors cursor-pointer"
          >
            <Trash2 className="w-3 h-3 shrink-0" />
            <span className="truncate">删除此批次…</span>
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
};

export default BatchContextMenu;
