import React, { memo, useEffect, useState } from 'react';
import {
  Calendar,
  Clock,
  History,
  Layers,
  PackageCheck,
  Settings2,
  ShieldCheck,
  Sparkles,
  Truck,
} from 'lucide-react';
import {
  REPLENISHMENT_V9_COUNTRIES,
  REPLENISHMENT_V9_PARAMETERS,
  REPLENISHMENT_V10_RULE_VERSION,
  type ReplenishmentV9CountryCode,
} from '@shared/replenishment-v9';
import { useLocale } from '@/i18n';
import { Button } from '@client/src/components/ui/button';
import { Badge } from '@client/src/components/ui/badge';
import type { Config } from './types';
import type { ConfigUpdate } from './inventory-config-persistence';
import { ConfigAuditDrawer } from './ConfigAuditDrawer';
import './calculation-config-page.css';

export interface CalculationConfigPageProps {
  configs?: Config[];
  onSave?: (updates: ConfigUpdate[], retryRequestId?: string) => Promise<boolean>;
  isActive?: boolean;
  /** 动态同步自「摘要推送 → 颜色比例复核预警」的每月复核日期；缺省回退 V10 默认值 */
  colorReviewDays?: readonly number[];
}

function resolveDisplayColorReviewDays(
  days: readonly number[] | undefined,
  fallback: readonly number[],
): number[] {
  const valid = (days ?? []).filter(
    (day) => Number.isInteger(day) && day >= 1 && day <= 31,
  );
  return valid.length > 0
    ? [...new Set(valid)].sort((a, b) => a - b)
    : [...fallback];
}

const COUNTRY_META: Record<
  ReplenishmentV9CountryCode,
  { name: string; englishName: string }
> = {
  TH: { name: '泰国', englishName: 'Thailand' },
  PH: { name: '菲律宾', englishName: 'Philippines' },
  ID: { name: '印度尼西亚', englishName: 'Indonesia' },
  MY: { name: '马来西亚', englishName: 'Malaysia' },
};

const TIERS = ['T0', 'T1', 'T2'] as const;

export const CalculationConfigPage: React.FC<CalculationConfigPageProps> = memo(
  ({ isActive, colorReviewDays: customColorReviewDays }) => {
    const { isEn, t, tf } = useLocale();
    const [auditDrawerOpen, setAuditDrawerOpen] = useState(false);

    useEffect(() => {
      if (isActive === false) {
        setAuditDrawerOpen(false);
      }
    }, [isActive]);

    const {
      productionDays,
      bufferDays,
      logisticsDays,
      safetyDays,
      defaultSafetyDays,
      waterfallDays,
      orderDays,
      colorReviewDays: defaultColorReviewDays,
      snapshotRetentionDays,
    } = REPLENISHMENT_V9_PARAMETERS;
    const colorReviewDays = resolveDisplayColorReviewDays(
      customColorReviewDays,
      defaultColorReviewDays,
    );

    return (
      <div className="calc-config-page">
        <header className="calc-config-header">
          <div className="calc-config-header-left">
            <div className="calc-config-title-row">
              <div className="calc-config-badge-icon">
                <Settings2 className="w-5 h-5 text-primary" />
              </div>
              <h1 className="calc-config-title">{t('四国补货 V10 规则参数', '4-Site Replenishment V10 Rules')}</h1>
              <Badge variant="outline" className="calc-version-badge font-mono">
                <Sparkles className="w-3.5 h-3.5 mr-1 text-amber-500" />
                {REPLENISHMENT_V10_RULE_VERSION}
              </Badge>
              <Badge variant="secondary">{t('只读权威看板', 'Read-only Source of Truth')}</Badge>
            </div>
            <p className="calc-config-subtitle">
              {t(
                '全站补货建议、预警分级与共享生产池 6 档瀑布分货已统一收敛至四国补货 V10 契约；旧 V2 固定周转天数（110/105/120/110）、60%/40% 销量权重与 20 双箱规取整表单已正式退役。',
                'Replenishment recommendations, alert tiers, and 6-tier shared-pool waterfall allocation are unified under the 4-Site V10 contract; legacy V2 fixed turnover days (110/105/120/110), 60%/40% sales weights, and 20-pair carton rounding are retired.',
              )}
            </p>
          </div>

          <div className="calc-config-actions">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAuditDrawerOpen(true)}
            >
              <History className="w-4 h-4 mr-1.5" />
              {t('历史变更审计', 'Audit History')}
            </Button>
          </div>
        </header>

        <div className="calc-stat-bar">
          <div className="calc-stat-item">
            <span className="calc-stat-label">{t('生产周期 + 下单缓冲', 'Production + Order Buffer')}</span>
            <span className="calc-stat-value font-mono">
              {tf('{productionDays} 天 + {bufferDays} 天', '{productionDays}d + {bufferDays}d', {
                productionDays,
                bufferDays,
              })}
            </span>
          </div>
          <div className="calc-stat-divider" />
          <div className="calc-stat-item">
            <span className="calc-stat-label">{t('四国物流周期', '4-Site Transit Lead Time')}</span>
            <span className="calc-stat-value font-mono">
              {tf('TH {th}天 / PH {ph}天 / ID {id}天 / MY {my}天', 'TH {th}d / PH {ph}d / ID {id}d / MY {my}d', {
                th: logisticsDays.TH,
                ph: logisticsDays.PH,
                id: logisticsDays.ID,
                my: logisticsDays.MY,
              })}
            </span>
          </div>
          <div className="calc-stat-divider" />
          <div className="calc-stat-item">
            <span className="calc-stat-label">{t('下单轮次 & 颜色复核', 'Order Cycles & Color Review')}</span>
            <span className="calc-stat-value font-mono">
              {tf('每月 {orderDays} 日下单 · 每月 {reviewDays} 日复核', 'Order on {orderDays} · Review on {reviewDays} monthly', {
                orderDays: orderDays.join('/'),
                reviewDays: colorReviewDays.join('/'),
              })}
            </span>
          </div>
          <div className="calc-stat-divider" />
          <div className="calc-stat-item">
            <span className="calc-stat-label">{t('瀑布分货梯度', 'Waterfall Allocation Tiers')}</span>
            <span className="calc-stat-value font-mono">
              {tf('{tiers} 天梯度', '{tiers}d tiers', { tiers: waterfallDays.join(' / ') })}
            </span>
          </div>
        </div>

        <main className="calc-tab-content">
          <div className="calc-pane-turnover">
            <div className="calc-country-grid">
              {REPLENISHMENT_V9_COUNTRIES.map((code) => {
                const meta = COUNTRY_META[code];
                const countryLogistics = logisticsDays[code];
                const countrySafety = safetyDays[code];
                const arrivalLeadDays = productionDays + countryLogistics;
                return (
                  <div key={code} className="calc-country-card">
                    <div className="calc-country-card-header">
                      <div className="calc-country-name">
                        <span className="calc-country-code-badge">{code}</span>{' '}
                        {isEn ? meta.englishName : `${meta.name} (${meta.englishName})`}
                      </div>
                      <Badge variant="secondary" className="font-mono">
                        {tf('物流 {transit} 天 · 到仓 {arrival} 天', 'Transit {transit}d · Arrival {arrival}d', {
                          transit: countryLogistics,
                          arrival: arrivalLeadDays,
                        })}
                      </Badge>
                    </div>
                    <div className="calc-country-body">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b">
                            <th className="py-1.5 font-semibold">{t('款定位', 'Tier')}</th>
                            <th className="py-1.5 font-semibold">{t('安全天数', 'Safety Days')}</th>
                            <th className="py-1.5 font-semibold">{t('全周期天数 (生产+物流+安全)', 'Full Cycle (Prod + Transit + Safety)')}</th>
                            <th className="py-1.5 font-semibold">
                              {tf('含下单缓冲 ({days}天)', 'With Order Buffer (+{days}d)', { days: bufferDays })}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="font-mono">
                          {TIERS.map((tier) => {
                            const safeDays = countrySafety[tier];
                            const fullCycleDays =
                              productionDays + countryLogistics + safeDays;
                            const bufferedFullCycleDays =
                              fullCycleDays + bufferDays;
                            return (
                              <tr key={tier} className="border-b last:border-0">
                                <td className="py-2 font-semibold">{tier}</td>
                                <td className="py-2">{safeDays}{t(' 天', 'd')}</td>
                                <td className="py-2">{fullCycleDays}{t(' 天', 'd')}</td>
                                <td className="py-2">{bufferedFullCycleDays}{t(' 天', 'd')}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                      <span className="text-xs text-muted-foreground mt-2 block">
                        {tf(
                          '未分级兜底安全天数：{days} 天（越南站点暂不参与四国补货 V10 测算）',
                          'Fallback safety days for untiered styles: {days}d (Vietnam is excluded from V10 4-site calculations).',
                          { days: defaultSafetyDays },
                        )}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="calc-pane-controls mt-4">
            <div className="calc-controls-grid">
              <div className="calc-control-card">
                <div className="calc-control-header">
                  <Clock className="w-4 h-4 mr-2 text-primary" />
                  <span>{t('生产周期与下单缓冲基准', 'Production & Order Buffer Baseline')}</span>
                </div>
                <div className="calc-control-body">
                  <p className="text-xs text-muted-foreground mb-3">
                    {t(
                      '工厂标准生产交期与下单缓冲周期，用于推导新下单预计到仓日与紧急补货/补货预警窗口。',
                      'Standard factory production lead time and order buffer used to derive expected arrival dates and reorder/urgent alert windows.',
                    )}
                  </p>
                  <div className="calc-field-row">
                    <span className="calc-input-label">{t('生产周期', 'Production Lead Time')}</span>
                    <span className="font-mono font-semibold">{productionDays}{t(' 天', 'd')}</span>
                  </div>
                  <div className="calc-field-row mt-2">
                    <span className="calc-input-label">{t('下单缓冲周期', 'Order Buffer')}</span>
                    <span className="font-mono font-semibold">{bufferDays}{t(' 天', 'd')}</span>
                  </div>
                </div>
              </div>

              <div className="calc-control-card">
                <div className="calc-control-header">
                  <Calendar className="w-4 h-4 mr-2 text-primary" />
                  <span>{t('下单轮次与颜色复核日程', 'Order Rounds & Color Review Schedule')}</span>
                </div>
                <div className="calc-control-body">
                  <p className="text-xs text-muted-foreground mb-3">
                    {t(
                      '每月固定两轮集中下单窗口；颜色复核周期已联动「摘要推送 → 颜色比例复核预警」配置，到期当天触发款色比例偏离复核提醒。',
                      'Two fixed monthly ordering rounds; color review dates sync with "Digest Push -> Color Ratio Review Alert" to trigger deviation alerts.',
                    )}
                  </p>
                  <div className="calc-field-row">
                    <span className="calc-input-label">{t('每月固定下单轮次', 'Monthly Order Dates')}</span>
                    <span className="font-mono font-semibold">
                      {isEn ? `Day ${orderDays.join(', ')} of month` : `每月 ${orderDays.join(' 日、')} 日`}
                    </span>
                  </div>
                  <div className="calc-field-row mt-2">
                    <span className="calc-input-label">{t('每月颜色复核周期', 'Monthly Color Review')}</span>
                    <span className="font-mono font-semibold">
                      {isEn ? `Day ${colorReviewDays.join(', ')} of month` : `每月 ${colorReviewDays.join(' 日、')} 日`}
                    </span>
                  </div>
                </div>
              </div>

              <div className="calc-control-card">
                <div className="calc-control-header">
                  <Layers className="w-4 h-4 mr-2 text-primary" />
                  <span>{t('共享生产池瀑布分货梯度', 'Shared Pool Waterfall Tiers')}</span>
                </div>
                <div className="calc-control-body">
                  <p className="text-xs text-muted-foreground mb-3">
                    {t(
                      '按预计出货日期与四国缺口优先级，支持 6 档目标覆盖水位参照，不够分时按逐日累计需求二分齐平并按末端日需求微推。',
                      'Allocates shared stock across 6 target coverage tiers by ship date and deficit priority, with binary equalizing when supply is tight.',
                    )}
                  </p>
                  <div className="calc-field-row">
                    <span className="calc-input-label">{t('瀑布分货梯度', 'Waterfall Tiers')}</span>
                    <span className="font-mono font-semibold">
                      {isEn ? `${waterfallDays.join('d → ')}d → Binary Equalize` : `${waterfallDays.join(' 天 → ')} 天 → 二分齐平微推`}
                    </span>
                  </div>
                  <div className="calc-field-row mt-2">
                    <span className="calc-input-label">{t('四国物流天数 (TH/PH/ID/MY)', '4-Site Transit Days (TH/PH/ID/MY)')}</span>
                    <span className="font-mono font-semibold">
                      {logisticsDays.TH} / {logisticsDays.PH} / {logisticsDays.ID} / {logisticsDays.MY}{t(' 天', 'd')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="calc-control-card">
                <div className="calc-control-header">
                  <ShieldCheck className="w-4 h-4 mr-2 text-primary" />
                  <span>{t('真相源收敛与快照保留周期', 'Source of Truth & Snapshot Retention')}</span>
                </div>
                <div className="calc-control-body">
                  <p className="text-xs text-muted-foreground mb-3">
                    {t(
                      '首页、总览、排行、原始数据抽屉及 Excel 导出统一消费四国补货 V10 宽表字段与决策解析器。',
                      'Homepage, Overview, Rankings, Raw Data Drawer, and Excel exports consume unified V10 fields and decision logic.',
                    )}
                  </p>
                  <div className="calc-field-row">
                    <span className="calc-input-label">{t('默认未定位安全天数', 'Default Untiered Safety Days')}</span>
                    <span className="font-mono font-semibold">{defaultSafetyDays}{t(' 天', 'd')}</span>
                  </div>
                  <div className="calc-field-row mt-2">
                    <span className="calc-input-label">{t('补货快照保留周期', 'Snapshot Retention')}</span>
                    <span className="font-mono font-semibold">{snapshotRetentionDays}{t(' 天', 'd')}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>

        <ConfigAuditDrawer
          open={auditDrawerOpen}
          onClose={() => setAuditDrawerOpen(false)}
          defaultDomain="all"
          title={t('计算配置中心 · 历史变更审计流水', 'Calculation Config · Audit History')}
        />
      </div>
    );
  },
);

CalculationConfigPage.displayName = 'CalculationConfigPage';
export default CalculationConfigPage;
