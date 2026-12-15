import React from 'react';
import { X } from 'lucide-react';
import { useLocale } from '@/i18n';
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
  labelZh: string;
  labelEn: string;
}> = [
  { scope: 'summary', shortLabel: '汇总', labelZh: '全部汇总', labelEn: 'All Sites' },
  { scope: 'thai', shortLabel: '泰', labelZh: '泰国站', labelEn: 'Thailand' },
  { scope: 'philippines', shortLabel: '菲', labelZh: '菲律宾站', labelEn: 'Philippines' },
  { scope: 'indonesia', shortLabel: '印', labelZh: '印尼站', labelEn: 'Indonesia' },
  { scope: 'malaysia', shortLabel: '马', labelZh: '马来西亚站', labelEn: 'Malaysia' },
  { scope: 'vietnam', shortLabel: '越', labelZh: '越南站', labelEn: 'Vietnam' },
];

export const SkuCountryCapsuleNav: React.FC<SkuCountryCapsuleNavProps> = ({
  activeCountry,
  onChangeCountry,
  onClose,
}) => {
  const { t, tc } = useLocale();
  return (
    <div className="sku-dock-nav-bar">
      {/* 6国极简微胶囊切换（纯净文本切片） */}
      <div className="sku-dock-capsules" role="tablist" aria-label={t('国家切换', 'Site switch')}>
        {COUNTRY_OPTIONS.map((item) => {
          const isActive = activeCountry === item.scope;
          const shortText = tc(item.shortLabel, true);
          const fullText = t(item.labelZh, item.labelEn);
          return (
            <button
              key={item.scope}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`sku-dock-capsule-btn ${isActive ? 'is-active' : ''}`}
              onClick={() => onChangeCountry(item.scope)}
              title={`${fullText} (${shortText})`}
            >
              <span className="capsule-label">{shortText}</span>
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
            title={t('关闭 (ESC)', 'Close (ESC)')}
            aria-label={t('关闭详情面板', 'Close detail panel')}
          >
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
};
