import React from 'react';
import { useLocale } from '@/i18n';
import HudStatusBadge from '@client/src/components/ui/HudStatusBadge';
import { PositionBadge } from './SkuCountryComparisonDrawer';
import { normalizeProductPosition } from './sku-country-comparison-types';

export type CountryOverviewScope = 'thai' | 'philippines' | 'indonesia' | 'malaysia' | 'vietnam';
export type CountryOverviewStatusScope = Exclude<CountryOverviewScope, 'vietnam'>;

export interface SpuCountryOverviewData {
  thaiAvailable: number;
  philippinesAvailable: number;
  idAvailable: number;
  malaysiaAvailable: number;
  vietnamAvailable: number;
  countryPositions: Record<CountryOverviewScope, string>;
  countryStatuses: Record<CountryOverviewStatusScope, string>;
  countryStatusTooltips: Record<CountryOverviewStatusScope, string>;
}

interface CountryOverviewItem {
  scope: CountryOverviewScope;
  label: string;
  shortLabel: string;
  availableField: keyof Pick<
    SpuCountryOverviewData,
    'thaiAvailable' | 'philippinesAvailable' | 'idAvailable' | 'malaysiaAvailable' | 'vietnamAvailable'
  >;
}

const COUNTRY_OVERVIEW_ITEMS: ReadonlyArray<CountryOverviewItem> = [
  { scope: 'thai', label: '泰国', shortLabel: '泰', availableField: 'thaiAvailable' },
  { scope: 'philippines', label: '菲律宾', shortLabel: '菲', availableField: 'philippinesAvailable' },
  { scope: 'indonesia', label: '印尼', shortLabel: '印', availableField: 'idAvailable' },
  { scope: 'malaysia', label: '马来', shortLabel: '马', availableField: 'malaysiaAvailable' },
  { scope: 'vietnam', label: '越南', shortLabel: '越', availableField: 'vietnamAvailable' },
];

const COUNTRY_STATUS_ITEMS = COUNTRY_OVERVIEW_ITEMS.filter(
  (item): item is CountryOverviewItem & { scope: CountryOverviewStatusScope } =>
    item.scope !== 'vietnam',
);

interface SpuCountryOverviewProps {
  spu: SpuCountryOverviewData;
  variant: 'compact' | 'expanded';
  statusLabel?: (status: string) => string;
}

/**
 * 款卡片跨国库存与状态概览条：
 * - 折叠态在桌面/平板端采用 5 列微矩阵（国名 / 可用库存 / 轻量款定位小字）
 * - 展开态采用上下对齐的 5 列横排（可用库存 + 四国补货状态与越南不参算占位）
 */
export const SpuCountryOverview = React.memo(function SpuCountryOverview({
  spu,
  variant,
  statusLabel,
}: SpuCountryOverviewProps) {
  const { t, tf, td, tc, nf } = useLocale();
  const isCompact = variant === 'compact';
  const hasAnyPosition = COUNTRY_OVERVIEW_ITEMS.some(
    ({ scope }) => normalizeProductPosition(spu.countryPositions[scope]) !== '-',
  );

  return (
    <div className="country-overview">
      <div className="country-avail-bar font-mono">
        <div className={`country-chips${isCompact && hasAnyPosition ? ' has-positions' : ''}`}>
          {COUNTRY_OVERVIEW_ITEMS.map(({ scope, label, shortLabel, availableField }) => {
            const available = spu[availableField];
            const position = normalizeProductPosition(spu.countryPositions[scope]);
            const hasPosition = position !== '-';
            const displayLabel = tc(label);
            const displayShort = tc(shortLabel, true);
            return (
              <span
                key={scope}
                className="country-chip-item"
                title={tf('{country} - 可用库存: {avail}{posPart}', '{country} - Avail Stock: {avail}{posPart}', {
                  country: displayLabel,
                  avail: nf(available),
                  posPart: hasPosition
                    ? tf(' | 款定位: {pos}', ' | Tier: {pos}', { pos: td(position) })
                    : '',
                })}
              >
                <span className="country-tag">{displayShort}</span>
                <b>{nf(available)}</b>
                {hasPosition ? (
                  <PositionBadge
                    tier={position}
                    mini
                    className="country-chip-pos-badge"
                  />
                ) : (
                  isCompact &&
                  hasAnyPosition && (
                    <span className="country-chip-pos-empty" aria-hidden="true">
                      -
                    </span>
                  )
                )}
              </span>
            );
          })}
        </div>
      </div>

      {!isCompact && statusLabel && (
        <div className="country-status-bar" aria-label={t('五国补货状态', '5-Site Replenishment Status')}>
          {COUNTRY_STATUS_ITEMS.map(({ scope, shortLabel }) => {
            const rawStatus = spu.countryStatuses[scope];
            const displayStatus = statusLabel(rawStatus);
            const displayShort = tc(shortLabel, true);
            const tooltip = spu.countryStatusTooltips[scope];
            return (
              <span
                key={scope}
                className="country-status-item"
                title={tooltip}
                aria-label={`${displayShort} ${displayStatus}`}
              >
                <small className="country-status-code">{displayShort}</small>
                <HudStatusBadge
                  status={rawStatus}
                  title={tooltip}
                  className="country-status-badge"
                >
                  {displayStatus}
                </HudStatusBadge>
              </span>
            );
          })}
          <span
            className="country-status-item is-untracked"
            title={t('越南站点暂不参与四国补货测算', 'Vietnam site is excluded from 4-site replenishment calculation')}
            aria-label={t('越 暂不参算', 'VN Excluded')}
          >
            <small className="country-status-code">{tc('越', true)}</small>
            <span className="country-status-muted">{t('暂不参算', 'Excluded')}</span>
          </span>
        </div>
      )}
    </div>
  );
});
