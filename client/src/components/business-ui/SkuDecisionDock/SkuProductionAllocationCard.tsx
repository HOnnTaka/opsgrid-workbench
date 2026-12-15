import * as React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useLocale } from '@/i18n';
import { decisionCountryByCode, normalizeDecisionCountry } from '@shared/daily-inventory-v2';
import { REPLENISHMENT_V9_COUNTRIES, isReplenishmentV9Country } from '@shared/replenishment-v9';
import { summarizeFourCountryProductionAllocation } from '@shared/four-country-replenishment-wide-fields';
import type { CountryScope, Item } from '@/pages/DailyInventory/types';

export function SkuProductionAllocationCard({ items, countryScope, snapshotVersion, replenishmentHref }: {
  items: readonly Item[]; countryScope: CountryScope; snapshotVersion: string; replenishmentHref?: string;
}) {
  const { t, tf, tc, nf } = useLocale();
  const summary = React.useMemo(() => summarizeFourCountryProductionAllocation(items.map((item) => item.cells), snapshotVersion), [items, snapshotVersion]);
  const country = normalizeDecisionCountry(countryScope);
  const v9Country = country && isReplenishmentV9Country(country.code) ? country : undefined;
  const isVietnamScope = country?.code === 'VN';
  const scopeName = v9Country ? tc(v9Country.name) : t('四国汇总', '4-Site Total');
  const label = isVietnamScope
    ? t('越南分到生产', 'Vietnam Allocated Prod')
    : tf('{scope}分到生产', '{scope} Allocated Prod', { scope: scopeName });
  const allocated = isVietnamScope ? null : v9Country ? summary.countries[v9Country.code] : summary.total;
  const format = (value: number | null | undefined) => (value == null ? '—' : nf(value));

  return (
    <Card className="sku-production-allocation-card" aria-label={t('当前选择的生产分货', 'Production allocation for current selection')}>
      <CardHeader className="sku-production-allocation-header flex-row items-start justify-between gap-2 space-y-0 p-3 pb-2">
        <div>
          <CardTitle className="sku-production-allocation-title">{t('生产分货', 'Production Allocation')}</CardTitle>
          <CardDescription className="sku-production-allocation-description">
            {t('与首页“分到生产”一致，随当前款、颜色、SKU 和国家切换。', 'Matches Home "Allocated Prod" and updates with style, color, SKU, and site.')}
          </CardDescription>
        </div>
        {replenishmentHref && (
          <Button asChild variant="outline" size="sm" className="shrink-0 gap-1 text-primary">
            <Link to={replenishmentHref} title={t('在四国补货页查看该款色码的补货详情', 'View replenishment details for this style/color/size on 4-Site Replenishment')}>
              {t('补货详情', 'Replenish Details')}
              <ArrowUpRight data-icon="inline-end" />
            </Link>
          </Button>
        )}
      </CardHeader>
      <CardContent className="px-3 pb-3">
        <dl className="sku-production-allocation-totals">
          <div><dt>{label}</dt><dd><output aria-label={label}>{format(allocated)}</output></dd></div>
          <div><dt>{t('共享余池', 'Shared Pool')}</dt><dd><output aria-label={t('共享余池', 'Shared Pool')}>{format(summary.unallocated)}</output></dd></div>
        </dl>
        <dl className="sku-production-allocation-countries">
          {REPLENISHMENT_V9_COUNTRIES.map((code) => {
            const entry = decisionCountryByCode(code);
            const countryLabel = tc(entry.name);
            return (
              <div key={code} data-active={code === v9Country?.code}>
                <dt>{countryLabel}</dt>
                <dd><output aria-label={tf('{country}已分配', '{country} allocated', { country: countryLabel })}>{format(summary.countries[code])}</output></dd>
              </div>
            );
          })}
        </dl>
        <p className="sku-production-allocation-note">
          {isVietnamScope
            ? t('越南站点第一阶段暂不参与四国生产池分配，以下仅展示泰 / 菲 / 印 / 马四国分货。', 'Vietnam is excluded from Phase 1 4-site production pool allocation; showing TH / PH / ID / MY only.')
            : allocated === null
              ? t('当前选择暂无完整同版本分货结果。', 'No complete same-version allocation result for current selection.')
              : t('共享余池尚未分配至国家，不计入分到生产。', 'Shared Pool is unallocated across sites and excluded from Allocated Prod.')}
        </p>
      </CardContent>
    </Card>
  );
}
