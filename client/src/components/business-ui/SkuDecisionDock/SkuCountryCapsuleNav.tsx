import React from 'react';
import { X } from 'lucide-react';
import type { CountryScope } from '@/pages/DailyInventory/types';
import type { SkuDecisionViewMode } from './types';

interface SkuCountryCapsuleNavProps {
  activeCountry: CountryScope;
  onChangeCountry: (scope: CountryScope) => void;
  viewMode?: SkuDecisionViewMode;
  onToggleViewMode?: () => void;
  onClose?: () => void;
}

const COUNTRY_OPTIONS: Array<{
  scope: CountryScope;
  shortLabel: string;
  label: string;
}> = [
  { scope: 'summary', shortLabel: '汇总', label: '全部汇总' },
  { scope: 'thai', shortLabel: '泰', label: '泰国站' },
  { scope: 'philippines', shortLabel: '菲', label: '菲律宾站' },
  { scope: 'indonesia', shortLabel: '印', label: '印尼站' },
  { scope: 'malaysia', shortLabel: '马', label: '马来西亚站' },
  { scope: 'vietnam', shortLabel: '越', label: '越南站' },
];

export const SkuCountryCapsuleNav: React.FC<SkuCountryCapsuleNavProps> = ({
  activeCountry,
  onChangeCountry,
  onClose,
}) => {
  return (
    <div className="sku-dock-nav-bar">
      {/* 6国极简微胶囊切换（纯净文本切片） */}
      <div className="sku-dock-capsules" role="tablist" aria-label="国家切换">
        {COUNTRY_OPTIONS.map((item) => {
          const isActive = activeCountry === item.scope;
          return (
            <button
              key={item.scope}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`sku-dock-capsule-btn ${isActive ? 'is-active' : ''}`}
              onClick={() => onChangeCountry(item.scope)}
              title={`${item.label} (${item.shortLabel})`}
            >
              <span className="capsule-label">{item.shortLabel}</span>
            </button>
          );
        })}
      </div>

      {/* 右侧操作群 */}
      <div className="sku-dock-actions">
        {/* 关闭 */}
        {onClose && (
          <button
            type="button"
            className="sku-dock-ctrl-btn sku-dock-close-btn"
            onClick={onClose}
            title="关闭 (ESC)"
            aria-label="关闭详情面板"
          >
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
};
