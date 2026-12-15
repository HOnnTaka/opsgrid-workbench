'use client';

import { useMemo } from 'react';
import { normalizeHighlightTokens, splitHighlightParts } from './highlight-ranges';

export type HighlightTextProps = {
  text: string;
  /** 单个关键词或关键词数组；数组时任一关键词命中即高亮 */
  highlight?: string | string[];
  className?: string;
  highlightClassName?: string;
};

/**
 * 高亮文本组件
 * 将文本中匹配的部分用高亮样式标记（大小写不敏感，数字忽略千分位）
 */
export const HighlightText = ({
  text,
  highlight,
  className,
  highlightClassName = 'text-primary',
}: HighlightTextProps) => {
  const tokens = useMemo(() => normalizeHighlightTokens(highlight), [highlight]);

  const parts = useMemo(() => splitHighlightParts(text, tokens), [text, tokens]);

  return (
    <span className={className}>
      {parts.map((part, index) =>
        part.isMatch ? (
          <span key={index} className={highlightClassName}>
            {part.text}
          </span>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </span>
  );
};
