import { memo } from 'react';
import {
  getPositionTierKey,
  getPositionTone,
  normalizeProductPosition,
} from '../../sku-country-comparison-types';

/**
 * 复用全站 `.spu-cmp-pos-badge` 样式语义与分级解析逻辑的纯展示定位徽章。
 */
export const PositionBadge = memo(function PositionBadge({
  tier,
  mini = false,
  className = '',
  title,
}: {
  tier: string;
  mini?: boolean;
  className?: string;
  title?: string;
}) {
  const pos = normalizeProductPosition(tier);
  if (pos === '-') {
    return <span className={`spu-cmp-pos-none text-muted-foreground ${className}`}>-</span>;
  }

  const tone = getPositionTone(pos);
  const toneClass = `spu-pos-badge-${tone}`;
  const tierKey = getPositionTierKey(pos);
  const tierClass = `spu-tier-${tierKey}`;

  return (
    <span
      data-tier={tierKey}
      className={`spu-cmp-pos-badge ${toneClass} ${tierClass} ${mini ? 'is-mini' : ''} ${className}`}
      title={title || `定位: ${pos}`}
    >
      {pos}
    </span>
  );
});
