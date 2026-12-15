import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Check,
  FileSpreadsheet,
  X,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import type { CountryScope, Item } from './types';
import {
  type ResolutionTier,
  EXPORT_RESOLUTION_OPTIONS,
  type ExportTableKey,
  type ExportProgressInfo,
  TABLE_CONFIGS,
  RESOLUTION_CONFIGS,
  executeInventoryExport,
  ImageCompressionPool,
} from './inventory-excel-export-service';
import './inventory-export-dialog.css';

export interface InventoryExportDialogProps {
  open: boolean;
  onClose: () => void;
  onReopen?: () => void;
  items: Item[];
  allSheetItems?: Item[];
  countryScope: CountryScope;
  dateStr?: string;
}

const SCOPE_NAMES: Record<CountryScope, string> = {
  summary: '汇总',
  thai: '泰国',
  philippines: '菲律宾',
  indonesia: '印尼',
  malaysia: '马来',
  vietnam: '越南',
};

const EXPORT_COUNTRY_OPTIONS: ReadonlyArray<{ scope: CountryScope; label: string }> = [
  { scope: 'summary', label: '全盘汇总' },
  { scope: 'thai', label: '泰国' },
  { scope: 'philippines', label: '菲律宾' },
  { scope: 'indonesia', label: '印尼' },
  { scope: 'malaysia', label: '马来' },
  { scope: 'vietnam', label: '越南' },
];


export const InventoryExportDialog: React.FC<InventoryExportDialogProps> = ({
  open,
  onClose,
  onReopen,
  items,
  allSheetItems = [],
  countryScope,
  dateStr,
}) => {
  const [selectedTables, setSelectedTables] = useState<ExportTableKey[]>([
    'spuAnalysis',
    'wideTable',
    'inTransit',
    'purchase',
  ]);
  const [resolution, setResolution] = useState<ResolutionTier>('formula');
  const [dataScope, setDataScope] = useState<'filtered' | 'all'>('filtered');
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgressInfo | null>(null);
  const [showFinishedPill, setShowFinishedPill] = useState(false);
  const [finishedCount, setFinishedCount] = useState(0);
  const activePoolRef = React.useRef<ImageCompressionPool | null>(null);
  const [targetCountry, setTargetCountry] = useState<CountryScope>(countryScope);

  React.useEffect(() => {
    if (open) {
      setTargetCountry(countryScope);
    }
  }, [open, countryScope]);

  const scopeLabel = SCOPE_NAMES[targetCountry] || '汇总';

  const currentItems = useMemo(() => {
    return dataScope === 'filtered' ? items : (allSheetItems.length > 0 ? allSheetItems : items);
  }, [dataScope, items, allSheetItems]);

  const toggleTable = useCallback((key: ExportTableKey) => {
    setSelectedTables((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }, []);

  const selectCore = useCallback(() => {
    setSelectedTables(['spuAnalysis', 'wideTable', 'inTransit', 'purchase']);
  }, []);

  const selectMaintenance = useCallback(() => {
    setSelectedTables(['targetMonthly', 'styleColorPosition', 'reorderAllocation']);
  }, []);

  const selectAll = useCallback(() => {
    setSelectedTables(Object.keys(TABLE_CONFIGS) as ExportTableKey[]);
  }, []);

  const clearAll = useCallback(() => {
    setSelectedTables([]);
  }, []);

  const handleStartExport = useCallback(async () => {
    if (selectedTables.length === 0) {
      toast.error('请至少选择一张要导出的表格');
      return;
    }

    if (currentItems.length === 0) {
      toast.error('当前选择的数据范围内无商品数据，无法导出');
      return;
    }

    setIsExporting(true);
    setShowFinishedPill(false);
    setProgress({
      stage: '正在准备导出任务...',
      current: 0,
      total: 100,
    });

    try {
      const pool = new ImageCompressionPool();
      activePoolRef.current = pool;
      const res = await executeInventoryExport({
        tables: selectedTables,
        resolution,
        countryScope: targetCountry,
        scopeLabel,
        items: currentItems,
        allSheetItems: allSheetItems.length > 0 ? allSheetItems : items,
        dateStr,
        imagePool: pool,
        onProgress: setProgress,
      });

      if (res.success) {
        setFinishedCount(selectedTables.length);
        setIsExporting(false);
        setShowFinishedPill(true);
        toast.success(`成功导出 ${scopeLabel} · ${selectedTables.length} 个 Excel 表格`);
        onClose();
        setTimeout(() => {
          setShowFinishedPill(false);
        }, 4000);
      } else {
        toast.error(res.error || '导出失败，请重试');
        setIsExporting(false);
        setProgress(null);
      }
    } catch (err: any) {
      toast.error(err?.message || '导出过程中发生异常');
      setIsExporting(false);
      setProgress(null);
    }
  }, [
    selectedTables,
    resolution,
    targetCountry,
    scopeLabel,
    currentItems,
    allSheetItems,
    items,
    dateStr,
    onClose,
  ]);

  const progressPercent =
    progress && progress.total > 0
      ? Math.min(100, Math.max(0, Math.round((progress.current / progress.total) * 100)))
      : 0;

  // 弹窗关闭且后台导出进行中，或刚刚导出完成时的微型悬浮条
  if (!open) {
    if (isExporting || showFinishedPill) {
      const pillElement = (
        <div className="export-floating-pill" role="status" aria-live="polite">
          <div className="export-floating-pill-content">
            <div className="export-floating-pill-header">
              <span
                className="export-floating-pill-title"
                title={progress?.stage || (isExporting ? '正在后台导出报表...' : '报表已导出完成')}
              >
                {isExporting ? (
                  <>
                    <Loader2 size={13} className="inline mr-1.5 animate-spin text-[var(--lt-color-rhine-blue)]" />
                    <span>{progress?.stage || '正在后台生成报表...'}</span>
                  </>
                ) : (
                  <>
                    <Check size={13} className="inline mr-1.5 text-emerald-500" />
                    <span>已完成导出 ({scopeLabel} · {finishedCount} 个表格)</span>
                  </>
                )}
              </span>
              <span className="export-floating-pill-percent">
                {isExporting ? `${progressPercent}%` : '100%'}
              </span>
            </div>
            <div className="export-floating-progress-track">
              <div
                className="export-floating-progress-bar"
                style={{
                  width: isExporting ? `${progressPercent}%` : '100%',
                }}
              />
            </div>
          </div>
          {isExporting &&
            resolution !== 'none' &&
            !activePoolRef.current?.isAborted() &&
            (progress?.stage?.includes('图片') || progress?.stage?.includes('缩略图') || progress?.stage?.includes('压缩')) && (
              <button
                type="button"
                className="export-floating-expand-btn"
                style={{ color: 'var(--lt-color-rhine-blue)' }}
                onClick={() => {
                  activePoolRef.current?.abortRemaining();
                  toast.info('已跳过剩余图片，正在生成文件...');
                }}
                title="跳过剩余图片，立即生成"
              >
                跳过图片
              </button>
            )}
          {isExporting && onReopen && (
            <button
              type="button"
              className="export-floating-expand-btn"
              onClick={onReopen}
              title="查看导出进度"
            >
              展开
            </button>
          )}
          {!isExporting && (
            <button
              type="button"
              className="export-floating-expand-btn"
              onClick={() => setShowFinishedPill(false)}
              title="关闭提示"
            >
              关闭
            </button>
          )}
        </div>
      );

      return typeof document !== 'undefined'
        ? createPortal(pillElement, document.body)
        : pillElement;
    }
    return null;
  }

  const modalElement = (
    <div className="export-dialog-backdrop" onClick={onClose}>
      <div
        className="export-dialog-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        {/* 头部 */}
        <div className="export-dialog-header">
          <div className="export-dialog-title">
            <FileSpreadsheet size={16} className="text-[var(--lt-color-rhine-blue)]" />
            <span>导出数据报表</span>
          </div>
          <button
            type="button"
            className="export-dialog-close-btn"
            onClick={onClose}
            title={isExporting ? '收起弹窗' : '关闭'}
            aria-label="关闭"
          >
            <X size={15} />
          </button>
        </div>

        {/* 表单内容 */}
        <div className="export-dialog-body">
          {/* 1. 表格选择 */}
          <div className="export-form-group">
            <div className="export-group-header">
              <span className="export-group-title">选择导出表格</span>
              <div className="export-quick-actions">
                <button
                  type="button"
                  className="export-text-action"
                  onClick={selectCore}
                  disabled={isExporting}
                  title="仅勾选核心业务报表（款色码分析、宽表、在途流水、采购流水）"
                >
                  核心报表
                </button>
                <span className="export-action-divider">/</span>
                <button
                  type="button"
                  className="export-text-action"
                  onClick={selectMaintenance}
                  disabled={isExporting}
                  title="仅勾选各维护配置表（目标、定位、比例）"
                >
                  维护表
                </button>
                <span className="export-action-divider">/</span>
                <button
                  type="button"
                  className="export-text-action"
                  onClick={selectAll}
                  disabled={isExporting}
                  title="勾选全部表格与维护配置"
                >
                  全选
                </button>
                <span className="export-action-divider">/</span>
                <button
                  type="button"
                  className="export-text-action"
                  onClick={clearAll}
                  disabled={isExporting}
                >
                  清空
                </button>
              </div>
            </div>

            <div className="export-tables-grid">
              {(Object.keys(TABLE_CONFIGS) as ExportTableKey[]).map((key) => {
                const conf = TABLE_CONFIGS[key];
                const isSelected = selectedTables.includes(key);

                return (
                  <label
                    key={key}
                    className={`export-table-item ${isSelected ? 'is-selected' : ''}`}
                  >
                    <input
                      type="checkbox"
                      className="export-native-checkbox sr-only"
                      checked={isSelected}
                      onChange={() => !isExporting && toggleTable(key)}
                      disabled={isExporting}
                    />
                    <div className="export-check-indicator">
                      {isSelected && <Check size={11} strokeWidth={3} />}
                    </div>
                    <div className="export-table-text">
                      <div className="export-table-name">
                        <span>{conf.name}</span>
                        {['targetMonthly', 'styleColorPosition', 'reorderAllocation'].includes(key) && (
                          <span className="export-speed-badge" style={{ fontSize: '10px', height: '15px', marginLeft: '4px' }}>
                            维护
                          </span>
                        )}
                      </div>
                      <div className="export-table-desc">{conf.desc}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* 2. 图片画质规格 */}
          <div className="export-form-group">
            <div className="export-group-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span className="export-group-title">图片画质</span>
                {RESOLUTION_CONFIGS[resolution]?.estTimeHint && (
                  <span className="export-speed-badge">
                    {RESOLUTION_CONFIGS[resolution].estTimeHint}
                  </span>
                )}
              </div>
              <span className="export-group-hint">
                {RESOLUTION_CONFIGS[resolution]?.tag}
              </span>
            </div>

            <div className="export-segmented-control" role="radiogroup">
              {EXPORT_RESOLUTION_OPTIONS.map((tier) => {
                const conf = RESOLUTION_CONFIGS[tier];
                const isSelected = resolution === tier;
                const isTierDisabled = isExporting;

                return (
                  <button
                    key={tier}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    aria-disabled={isTierDisabled}
                    className={`export-segmented-item ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => {
                      if (!isExporting) {
                        setResolution(tier);
                      }
                    }}
                    disabled={isTierDisabled}
                    title={conf.tag}
                  >
                    {conf.label}
                  </button>
                );
              })}
            </div>
            {resolution === "original" && (
              <div
                className="export-cache-warning-hint"
                style={{
                  marginTop: "6px",
                  fontSize: "11px",
                  color: "var(--lt-color-text-secondary, #6b7280)",
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                <AlertCircle size={12} className="text-amber-500 shrink-0" />
                <span>原图模式未读缓存需网络下载，首次导出需缓存较慢（后续导出直接读本地缓存秒级完成）</span>
              </div>
            )}
          </div>

          
          {/* 3. 报表国家视角 */}
          <div className="export-form-group">
            <div className="export-group-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span className="export-group-title">报表国家视角</span>
              </div>
              <span className="export-group-hint">
                {targetCountry === 'summary'
                  ? '多国综合指标与全部在途批次'
                  : `${SCOPE_NAMES[targetCountry]}单国指标与该国在途流水`}
              </span>
            </div>

            <div className="export-segmented-control" role="radiogroup">
              {EXPORT_COUNTRY_OPTIONS.map((opt) => {
                const isSelected = targetCountry === opt.scope;

                return (
                  <button
                    key={opt.scope}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={`export-segmented-item ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => {
                      if (!isExporting) setTargetCountry(opt.scope);
                    }}
                    disabled={isExporting}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. 数据范围 */}
          <div className="export-form-group">
            <div className="export-group-header">
              <span className="export-group-title">数据范围</span>
            </div>

            <div className="export-scope-row">
              <label className="export-scope-label">
                <input
                  type="radio"
                  name="exportDataScope"
                  className="export-radio-input"
                  checked={dataScope === 'filtered'}
                  onChange={() => setDataScope('filtered')}
                  disabled={isExporting}
                />
                <span className="export-scope-text">
                  当前筛选结果 ({items.length.toLocaleString()} SKU)
                </span>
              </label>

              {allSheetItems.length > 0 && (
                <label className="export-scope-label">
                  <input
                    type="radio"
                    name="exportDataScope"
                    className="export-radio-input"
                    checked={dataScope === 'all'}
                    onChange={() => setDataScope('all')}
                    disabled={isExporting}
                  />
                  <span className="export-scope-text">
                    全量商品数据 ({allSheetItems.length.toLocaleString()} SKU)
                  </span>
                </label>
              )}
            </div>
          </div>

          {/* 辅助说明（替代原有浅蓝大横幅） */}
          <div className="export-footnote">
            注：勾选多张表格时将依次生成独立的 Excel 文件自动下载。
          </div>

          {/* 导出进度 */}
          {isExporting && progress && (
            <div className="export-progress-box">
              <div className="export-progress-header">
                <span className="export-progress-stage" title={progress.stage}>
                  <Loader2 size={12} className="animate-spin text-[var(--lt-color-rhine-blue)] shrink-0" />
                  <span className="truncate">{progress.stage}</span>
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                  {resolution !== 'none' &&
                    !activePoolRef.current?.isAborted() &&
                    (progress.stage.includes('图片') || progress.stage.includes('缩略图') || progress.stage.includes('压缩')) && (
                      <button
                        type="button"
                        className="export-skip-images-btn"
                        onClick={() => {
                          activePoolRef.current?.abortRemaining();
                          toast.info('已跳过剩余图片处理，正在直接封装并导出表格...');
                        }}
                        title="不愿等待剩余图片？点击立即按已有数据极速生成文件"
                      >
                        跳过图片直接出表
                      </button>
                    )}
                  <span className="export-progress-percent font-mono">
                    {progressPercent}%
                  </span>
                </div>
              </div>
              <div className="export-progress-track">
                <div
                  className="export-progress-bar"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* 底部按钮栏 */}
        <div className="export-dialog-footer">
          {isExporting ? (
            <button
              type="button"
              className="export-btn export-btn-ghost"
              onClick={onClose}
              title="收起弹窗并在右下角保持微型进度条"
            >
              后台运行
            </button>
          ) : (
            <button
              type="button"
              className="export-btn export-btn-secondary"
              onClick={onClose}
            >
              取消
            </button>
          )}

          <button
            type="button"
            className="export-btn export-btn-primary"
            onClick={handleStartExport}
            disabled={isExporting || selectedTables.length === 0 || currentItems.length === 0}
          >
            {isExporting ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>正在导出 ({progressPercent}%)...</span>
              </>
            ) : (
              <>
                <Download size={13} />
                <span>开始导出 ({selectedTables.length})</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalElement, document.body)
    : modalElement;
};

export default InventoryExportDialog;
