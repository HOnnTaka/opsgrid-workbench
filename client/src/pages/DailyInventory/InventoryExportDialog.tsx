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
import { useLocale } from '@/i18n';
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
  const { t, tf, td, tc } = useLocale();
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

  const rawScopeName = SCOPE_NAMES[targetCountry] || '汇总';
  const scopeLabel = tc(rawScopeName);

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
      toast.error(t('请至少选择一张要导出的表格', 'Please select at least one sheet to export'));
      return;
    }

    if (currentItems.length === 0) {
      toast.error(t('当前选择的数据范围内无商品数据，无法导出', 'No product rows in current scope to export'));
      return;
    }

    setIsExporting(true);
    setShowFinishedPill(false);
    setProgress({
      stage: t('正在准备导出任务...', 'Preparing export...'),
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
        toast.success(
          tf('成功导出 {scope} · {count} 个 Excel 表格', 'Exported {scope} · {count} Excel workbook(s)', {
            scope: scopeLabel,
            count: selectedTables.length,
          }),
        );
        onClose();
        setTimeout(() => {
          setShowFinishedPill(false);
        }, 4000);
      } else {
        toast.error(res.error || t('导出失败，请重试', 'Export failed, please retry'));
        setIsExporting(false);
        setProgress(null);
      }
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : undefined;
      toast.error(errMsg || t('导出过程中发生异常', 'An unexpected error occurred during export'));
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
    t,
    tf,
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
                title={
                  progress?.stage
                    ? td(progress.stage)
                    : isExporting
                      ? t('正在后台导出报表...', 'Exporting workbooks in background...')
                      : t('报表已导出完成', 'Export complete')
                }
              >
                {isExporting ? (
                  <>
                    <Loader2 size={13} className="inline mr-1.5 animate-spin text-[var(--lt-color-rhine-blue)]" />
                    <span>{progress?.stage ? td(progress.stage) : t('正在后台生成报表...', 'Generating workbooks...')}</span>
                  </>
                ) : (
                  <>
                    <Check size={13} className="inline mr-1.5 text-emerald-500" />
                    <span>
                      {tf('已完成导出 ({scope} · {count} 个表格)', 'Exported ({scope} · {count} sheets)', {
                        scope: scopeLabel,
                        count: finishedCount,
                      })}
                    </span>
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
            (progress?.stage?.includes('图片') ||
              progress?.stage?.includes('缩略图') ||
              progress?.stage?.includes('压缩') ||
              progress?.stage?.toLowerCase().includes('image')) && (
              <button
                type="button"
                className="export-floating-expand-btn"
                style={{ color: 'var(--lt-color-rhine-blue)' }}
                onClick={() => {
                  activePoolRef.current?.abortRemaining();
                  toast.info(t('已跳过剩余图片，正在生成文件...', 'Skipped remaining images, finalizing file...'));
                }}
                title={t('跳过剩余图片，立即生成', 'Skip remaining images & generate now')}
              >
                {t('跳过图片', 'Skip Images')}
              </button>
            )}
          {isExporting && onReopen && (
            <button
              type="button"
              className="export-floating-expand-btn"
              onClick={onReopen}
              title={t('查看导出进度', 'View export progress')}
            >
              {t('展开', 'Expand')}
            </button>
          )}
          {!isExporting && (
            <button
              type="button"
              className="export-floating-expand-btn"
              onClick={() => setShowFinishedPill(false)}
              title={t('关闭提示', 'Dismiss')}
            >
              {t('关闭', 'Close')}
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
            <span>{t('导出数据报表', 'Export Data Reports')}</span>
          </div>
          <button
            type="button"
            className="export-dialog-close-btn"
            onClick={onClose}
            title={isExporting ? t('收起弹窗', 'Minimize') : t('关闭', 'Close')}
            aria-label={t('关闭', 'Close')}
          >
            <X size={15} />
          </button>
        </div>

        {/* 表单内容 */}
        <div className="export-dialog-body">
          {/* 1. 表格选择 */}
          <div className="export-form-group">
            <div className="export-group-header">
              <span className="export-group-title">{t('选择导出表格', 'Select Sheets to Export')}</span>
              <div className="export-quick-actions">
                <button
                  type="button"
                  className="export-text-action"
                  onClick={selectCore}
                  disabled={isExporting}
                  title={t(
                    '仅勾选核心业务报表（款色码分析、宽表、在途流水、采购流水）',
                    'Select core reports (SPU/SKU analysis, wide sheet, in-transit, PO)',
                  )}
                >
                  {t('核心报表', 'Core')}
                </button>
                <span className="export-action-divider">/</span>
                <button
                  type="button"
                  className="export-text-action"
                  onClick={selectMaintenance}
                  disabled={isExporting}
                  title={t('仅勾选各维护配置表（目标、定位、比例）', 'Select maintenance sheets (Targets, Positioning, Ratios)')}
                >
                  {t('维护表', 'Config')}
                </button>
                <span className="export-action-divider">/</span>
                <button
                  type="button"
                  className="export-text-action"
                  onClick={selectAll}
                  disabled={isExporting}
                  title={t('勾选全部表格与维护配置', 'Select all tables')}
                >
                  {t('全选', 'All')}
                </button>
                <span className="export-action-divider">/</span>
                <button
                  type="button"
                  className="export-text-action"
                  onClick={clearAll}
                  disabled={isExporting}
                >
                  {t('清空', 'Clear')}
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
                        <span>{td(conf.name)}</span>
                        {['targetMonthly', 'styleColorPosition', 'reorderAllocation'].includes(key) && (
                          <span className="export-speed-badge" style={{ fontSize: '10px', height: '15px', marginLeft: '4px' }}>
                            {t('维护', 'Config')}
                          </span>
                        )}
                      </div>
                      <div className="export-table-desc">{td(conf.desc)}</div>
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
                <span className="export-group-title">{t('图片画质', 'Image Quality')}</span>
                {RESOLUTION_CONFIGS[resolution]?.estTimeHint && (
                  <span className="export-speed-badge">
                    {td(RESOLUTION_CONFIGS[resolution].estTimeHint)}
                  </span>
                )}
              </div>
              <span className="export-group-hint">
                {td(RESOLUTION_CONFIGS[resolution]?.tag)}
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
                    title={td(conf.tag)}
                  >
                    {td(conf.label)}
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
                <span>
                  {t(
                    '原图模式未读缓存需网络下载，首次导出需缓存较慢（后续导出直接读本地缓存秒级完成）',
                    'Original images require network download on first run (cached in IndexedDB for instant repeat exports)',
                  )}
                </span>
              </div>
            )}
          </div>

          {/* 3. 报表国家视角 */}
          <div className="export-form-group">
            <div className="export-group-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span className="export-group-title">{t('报表国家视角', 'Report Country Scope')}</span>
              </div>
              <span className="export-group-hint">
                {targetCountry === 'summary'
                  ? t('多国综合指标与全部在途批次', 'Multi-site consolidated KPIs & all transit shipments')
                  : tf('{scope}单国指标与该国在途流水', '{scope} metrics & country in-transit pipeline', { scope: scopeLabel })}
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
                    {opt.scope === 'summary' ? t('全盘汇总', 'All Sites') : tc(opt.label)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. 数据范围 */}
          <div className="export-form-group">
            <div className="export-group-header">
              <span className="export-group-title">{t('数据范围', 'Data Scope')}</span>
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
                  {tf('当前筛选结果 ({n} SKU)', 'Filtered View ({n} SKUs)', { n: items.length.toLocaleString() })}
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
                    {tf('全量商品数据 ({n} SKU)', 'All Products ({n} SKUs)', { n: allSheetItems.length.toLocaleString() })}
                  </span>
                </label>
              )}
            </div>
          </div>

          {/* 辅助说明（替代原有浅蓝大横幅） */}
          <div className="export-footnote">
            {t('注：勾选多张表格时将依次生成独立的 Excel 文件自动下载。', 'Note: Selecting multiple sheets downloads each as a separate Excel file.')}
          </div>

          {/* 导出进度 */}
          {isExporting && progress && (
            <div className="export-progress-box">
              <div className="export-progress-header">
                <span className="export-progress-stage" title={td(progress.stage)}>
                  <Loader2 size={12} className="animate-spin text-[var(--lt-color-rhine-blue)] shrink-0" />
                  <span className="truncate">{td(progress.stage)}</span>
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                  {resolution !== 'none' &&
                    !activePoolRef.current?.isAborted() &&
                    (progress.stage.includes('图片') ||
                      progress.stage.includes('缩略图') ||
                      progress.stage.includes('压缩') ||
                      progress.stage.toLowerCase().includes('image')) && (
                      <button
                        type="button"
                        className="export-skip-images-btn"
                        onClick={() => {
                          activePoolRef.current?.abortRemaining();
                          toast.info(
                            t(
                              '已跳过剩余图片处理，正在直接封装并导出表格...',
                              'Skipped remaining images, packaging workbook now...',
                            ),
                          );
                        }}
                        title={t('不愿等待剩余图片？点击立即按已有数据极速生成文件', 'Generate immediately without waiting for remaining images')}
                      >
                        {t('跳过图片直接出表', 'Skip Images')}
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
              title={t('收起弹窗并在右下角保持微型进度条', 'Minimize dialog and track progress in corner pill')}
            >
              {t('后台运行', 'Run in Background')}
            </button>
          ) : (
            <button
              type="button"
              className="export-btn export-btn-secondary"
              onClick={onClose}
            >
              {t('取消', 'Cancel')}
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
                <span>{tf('正在导出 ({p}%)...', 'Exporting ({p}%)...', { p: progressPercent })}</span>
              </>
            ) : (
              <>
                <Download size={13} />
                <span>{tf('开始导出 ({n})', 'Start Export ({n})', { n: selectedTables.length })}</span>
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
