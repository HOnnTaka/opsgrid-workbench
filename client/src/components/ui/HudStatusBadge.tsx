import React from 'react';
import { useLocale } from '@/i18n';

export type StatusVariant =
  | 'safe'         // 库存充足 (绿/灰青)
  | 'below'        // 低于安全库存 (黄/褐)
  | 'warning'      // 库存预警 (橙)
  | 'alarm'        // 预警且需补单 (绝密红)
  | 'order'        // 下单 (莱茵青)
  | 'neutral';      // 默认/中性

interface HudStatusBadgeProps {
  status?: string;
  variant?: StatusVariant;
  className?: string;
  title?: string;
  children?: React.ReactNode;
}

const NEUTRAL_KEYWORDS = [
  '淘汰',
  '无销量',
  '特殊封存',
  '特殊情况',
  '无定位',
  '新品',
  '未就绪',
  '暂不参与',
  '暂不支持',
];

const BELOW_KEYWORDS = ['到仓前断', '远期断货', '待复核', '低于'];

const WARNING_EXACT_KEYWORDS = ['补货预警', '发货预警', '断货预警', '该色断码'];

const ALARM_KEYWORDS = [
  '当前缺货',
  'SKU断货',
  '紧急补货',
  '紧急发货',
  '该色断货',
  '断货',
  '补单',
  '急',
];

const SAFE_KEYWORDS = ['能卖过到仓日', '未预计断码', '正常', '库存充足', '充足'];

export function getStatusVariant(statusText?: string): StatusVariant {
  if (!statusText) return 'neutral';
  const text = String(statusText).trim();
  if (!text) return 'neutral';
  if (NEUTRAL_KEYWORDS.some((kw) => text.includes(kw))) return 'neutral';
  const alarmCandidate = text.replace(/断货预警|远期断货/g, '');
  if (ALARM_KEYWORDS.some((kw) => alarmCandidate.includes(kw))) return 'alarm';
  if (WARNING_EXACT_KEYWORDS.some((kw) => text.includes(kw))) return 'warning';
  if (BELOW_KEYWORDS.some((kw) => text.includes(kw))) return 'below';
  if (text.includes('下单') && !text.includes('预警')) return 'order';
  if (text.includes('预警')) return 'warning';
  if (SAFE_KEYWORDS.some((kw) => text.includes(kw))) return 'safe';
  return 'neutral';
}

/**
 * 统一的 HUD 状态 Badge 标签组件，符合 ARC孤星 颜色规范与物理边框感
 */
export const HudStatusBadge: React.FC<HudStatusBadgeProps> = ({
  status,
  variant,
  className = '',
  title,
  children,
}) => {
  const { isEn, td } = useLocale();
  const activeVariant = variant || getStatusVariant(status);
  const labelText =
    children || (status ? (isEn ? td(status) : status.replace(/^库存/, '')) : '');

  return (
    <span
      className={`hud-badge hud-badge--${activeVariant} ${className}`}
      title={title ? td(title) : undefined}
    >
      {labelText}
    </span>
  );
};

export default HudStatusBadge;
