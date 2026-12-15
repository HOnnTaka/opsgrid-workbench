import * as React from 'react';
import { useState, useCallback, useRef, memo } from 'react';
import { Copy, Check } from 'lucide-react';
import { toast } from 'sonner';
import { useLocale } from '@/i18n';

/**
 * 复制文本到剪贴板（优先原生 navigator.clipboard，回退至 textarea 模拟）
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 降级使用 document.execCommand
  }
  try {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.left = '-999999px';
    textArea.style.top = '-999999px';
    textArea.style.opacity = '0';
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    const successful = document.execCommand('copy');
    textArea.remove();
    return successful;
  } catch {
    return false;
  }
}

/**
 * 选中文本节点的内容，实现“单击即可选中”
 */
export function selectElementText(el: HTMLElement | null): void {
  if (!el || typeof window === 'undefined') return;
  try {
    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
    }
  } catch {
    // 忽略选区异常
  }
}

/**
 * 判断当前视口是否有鼠标选中的文字，用于规避拖选文字时的点击误触
 */
export function isTextSelected(): boolean {
  if (typeof window === 'undefined') return false;
  const selection = window.getSelection();
  return Boolean(selection && selection.toString().trim().length > 0);
}

export interface CopyableCodeProps {
  code: string;
  label?: string;
  className?: string;
  textClassName?: string;
  iconSize?: number;
  showIcon?: boolean;
  inline?: boolean;
  title?: string;
  as?: 'button' | 'span';
  selectOnClick?: boolean;
  onCopied?: (code: string) => void;
}

/**
 * 可复制的 SPU/SKU/PO/PR 等单号代码组件
 * 单击即可全选文本并复制至剪贴板，悬浮带有提示和复制图标
 */
export const CopyableCode = memo(function CopyableCode({
  code,
  label,
  className = '',
  textClassName = '',
  iconSize = 11,
  showIcon = true,
  inline = false,
  title,
  as = 'button',
  selectOnClick = true,
  onCopied,
}: CopyableCodeProps) {
  const { t, tf, td } = useLocale();
  const displayLabel = label ? td(label) : t('代码', 'Code');
  const [copied, setCopied] = useState(false);
  const textRef = useRef<HTMLSpanElement>(null);

  const handleCopy = useCallback(
    async (event: React.MouseEvent | React.KeyboardEvent) => {
      event.stopPropagation();

      // 视觉上全选文本，满足“单击即可选中”
      if (selectOnClick && textRef.current) {
        selectElementText(textRef.current);
      }

      const ok = await copyToClipboard(code);
      if (ok) {
        setCopied(true);
        toast.success(tf('已复制{label}: {code}', 'Copied {label}: {code}', { label: displayLabel, code }));
        setTimeout(() => setCopied(false), 1500);
        onCopied?.(code);
      } else {
        toast.error(t('复制失败，请手动选择复制', 'Copy failed, please copy manually'));
      }
    },
    [code, displayLabel, selectOnClick, onCopied, t, tf],
  );

  const commonProps = {
    className: `copyable-code-wrapper whitespace-nowrap ${inline ? 'is-inline' : ''} ${copied ? 'is-copied' : ''} ${className}`,
    onClick: handleCopy,
    onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
    title:
      title ||
      tf('单击选中并复制{label}: {code}', 'Click to select & copy {label}: {code}', {
        label: displayLabel,
        code,
      }),
    'aria-label': tf('复制{label} {code}', 'Copy {label} {code}', { label: displayLabel, code }),
  };

  const content = (
    <>
      <span
        ref={textRef}
        className={`copyable-code-text whitespace-nowrap ${textClassName}`}
      >
        {code}
      </span>
      {showIcon && (
        <span className="copyable-code-icon-btn" aria-hidden="true">
          {copied ? (
            <Check size={iconSize} className="copy-icon is-check text-emerald-400" />
          ) : (
            <Copy size={iconSize} className="copy-icon is-copy" />
          )}
        </span>
      )}
    </>
  );

  if (as === 'span') {
    return (
      <span
        role="button"
        tabIndex={0}
        {...commonProps}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleCopy(e);
          }
        }}
      >
        {content}
      </span>
    );
  }

  return (
    <button type="button" {...commonProps}>
      {content}
    </button>
  );
});

export default CopyableCode;
