import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { ListFilter, Sparkles, Trash2, Check, X } from 'lucide-react';
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  parseBatchSearchTokens,
  formatTokensToMultiline,
  normalizeBatchText,
} from './utils';
import type {
  BatchSearchPopoverProps,
  BatchSearchMatchMode,
} from './types';
import './batch-search-popover.css';

export const BatchSearchPopover: React.FC<BatchSearchPopoverProps> = ({
  tokens = [],
  mode = 'exact',
  onChange,
  title = '批量搜索款号/SKU',
  placeholder = '粘贴或输入多个款号/SKU，每行一个\n支持换行、制表符、逗号、顿号分割自动识别',
  singleKeyword = '',
  disabled = false,
  triggerClassName = '',
  maxCount = 500,
}) => {
  const [open, setOpen] = useState(false);
  const [rawText, setRawText] = useState(() => formatTokensToMultiline(tokens));
  const [currentMode, setCurrentMode] = useState<BatchSearchMatchMode>(mode);

  // 当外部 tokens 或 mode 变更且弹窗未打开时，保持同步
  useEffect(() => {
    if (!open) {
      if (tokens.length > 0) {
        setRawText(formatTokensToMultiline(tokens));
      } else if (singleKeyword.trim()) {
        setRawText(singleKeyword.trim());
      } else {
        setRawText('');
      }
      setCurrentMode(mode);
    }
  }, [tokens, mode, open, singleKeyword]);

  // 实时解析词元
  const parsedTokens = useMemo(() => {
    return parseBatchSearchTokens(rawText, maxCount);
  }, [rawText, maxCount]);

  // 处理粘贴事件：自动清洗分隔符并格式化为标准多行文本
  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
      const pasted = e.clipboardData.getData('text');
      if (!pasted) return;

      // 如果包含常见非纯单行字符（换行/制表符/逗号/顿号/分号/多空格）
      if (/[\r\n,\t，、;；]/.test(pasted)) {
        e.preventDefault();
        const existingTokens = parseBatchSearchTokens(rawText, maxCount);
        const newTokens = parseBatchSearchTokens(pasted, maxCount);
        // 合并并去重
        const combined = Array.from(new Set([...existingTokens, ...newTokens])).slice(0, maxCount);
        setRawText(formatTokensToMultiline(combined));
      }
    },
    [rawText, maxCount],
  );

  // 一键规整格式化
  const handleFormat = () => {
    const formatted = normalizeBatchText(rawText, maxCount);
    setRawText(formatted);
  };

  // 清空
  const handleClear = () => {
    setRawText('');
  };

  // 应用搜索
  const handleApply = () => {
    onChange({
      text: rawText,
      tokens: parsedTokens,
      mode: currentMode,
    });
    setOpen(false);
  };

  // 取消并还原
  const handleCancel = () => {
    setRawText(formatTokensToMultiline(tokens));
    setCurrentMode(mode);
    setOpen(false);
  };

  const activeCount = tokens.length;
  const isApplied = activeCount > 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={`batch-search-trigger-btn ${isApplied ? 'is-active' : ''} ${triggerClassName}`}
          aria-label={isApplied ? `批量搜索中 (${activeCount}项)` : '展开批量搜索'}
          title={isApplied ? `批量搜索中 (${activeCount}项)` : '批量搜索款号/SKU（多行/表格粘贴）'}
        >
          <ListFilter size={14} />
          {isApplied && <span className="batch-search-badge-dot" />}
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        side="bottom"
        sideOffset={6}
        avoidCollisions={true}
        collisionPadding={{ left: 16, right: 16, top: 12, bottom: 12 }}
        className="batch-search-popover-content"
      >
        {/* 头部标题与已识别徽标 */}
        <div className="batch-search-header">
          <div className="batch-search-title-wrap">
            <span className="batch-search-title">{title}</span>
          </div>
          <Badge
            variant={parsedTokens.length > 0 ? 'default' : 'secondary'}
            className="font-mono text-[11px] px-1.5 py-0.5"
          >
            {parsedTokens.length > 0
              ? `已识别 ${parsedTokens.length} 项`
              : '未输入内容'}
          </Badge>
        </div>

        {/* 辅助说明提示 */}
        <div className="batch-search-tip">
          支持从 Excel/表格直接粘贴，自动按换行、Tab、逗号、顿号拆分清洗。
        </div>

        {/* 核心多行输入区 */}
        <div className="batch-search-textarea-wrap">
          <textarea
            className="batch-search-textarea"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            onPaste={handlePaste}
            placeholder={placeholder}
            rows={7}
            autoFocus
          />
        </div>

        {/* 匹配模式与快捷排版 */}
        <div className="batch-search-mode-bar">
          <div className="batch-search-mode-selector">
            <button
              type="button"
              className={`batch-search-mode-btn ${currentMode === 'exact' ? 'is-active' : ''}`}
              onClick={() => setCurrentMode('exact')}
              title="款号/SKU 完全相同（推荐，防止误伤）"
            >
              精确匹配
            </button>
            <button
              type="button"
              className={`batch-search-mode-btn ${currentMode === 'includes' ? 'is-active' : ''}`}
              onClick={() => setCurrentMode('includes')}
              title="只要包含对应关键词即可匹配"
            >
              包含匹配
            </button>
          </div>

          <div className="batch-search-quick-actions">
            <button
              type="button"
              className="batch-search-text-action inline-flex items-center gap-1"
              onClick={handleFormat}
              title="重新整理排版并去重"
            >
              <Sparkles size={11} />
              整理去重
            </button>
            {rawText && (
              <button
                type="button"
                className="batch-search-text-action inline-flex items-center gap-1"
                onClick={handleClear}
                title="清空文本"
              >
                <Trash2 size={11} />
                清空
              </button>
            )}
          </div>
        </div>

        {/* 底部确认栏 */}
        <div className="batch-search-footer">
          <div className="batch-search-footer-left">
            {isApplied && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
                onClick={() => {
                  setRawText('');
                  onChange({
                    text: '',
                    tokens: [],
                    mode: currentMode,
                  });
                  setOpen(false);
                }}
              >
                重置筛选
              </Button>
            )}
          </div>

          <div className="batch-search-footer-right">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              onClick={handleCancel}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-7 px-3 text-xs"
              onClick={handleApply}
            >
              确定查询
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default BatchSearchPopover;
export * from './types';
export * from './utils';
