import React, { memo, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Sparkles,
  ShieldAlert,
  Flame,
  Star,
  Layers,
  Package,
  Gift,
  AlertTriangle,
  Info,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '@client/src/components/ui/button';
import { useLocale } from '@/i18n';
import {
  POSITION_TIERS,
  POSITION_TIER_CONFIGS,
  type PositionTier,
} from './style-position-service';

interface TierGuidelinesModalProps {
  open: boolean;
  onClose: () => void;
}

const TIER_ICONS: Record<PositionTier, React.ReactNode> = {
  T0: <Flame className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
  T1: <Star className="w-4 h-4 text-blue-600 dark:text-blue-400" />,
  T2: <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
  新品: <Package className="w-4 h-4 text-purple-600 dark:text-purple-400" />,
  礼品: <Gift className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />,
  淘汰: <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400" />,
  未找到: <Info className="w-4 h-4 text-slate-500" />,
};

export const TierGuidelinesModal: React.FC<TierGuidelinesModalProps> = memo(
  ({ open, onClose }) => {
    const { t, td } = useLocale();
    const guides = useMemo<
      Record<
        PositionTier,
        {
          title: string;
          scopeCriteria: string;
          inventoryRule: string;
          decisionImpact: string;
        }
      >
    >(
      () => ({
        T0: {
          title: t('核心大爆款 (TOP Priority)', 'Hero Style (TOP Priority)'),
          scopeCriteria: t(
            '近 30 天销售稳定、销量排名前列、利润为正的月销百万级大爆款。',
            'Top-selling profitable hero styles with stable 30D velocity and flagship revenue scale.',
          ),
          inventoryRule: t(
            '保证不断货，日常重点监控；安全库存覆盖建议 45–60 天，大促前提前深度补货。',
            'Zero-stockout priority with daily monitoring; 45–60 days safety coverage and early pre-promo deep restocking.',
          ),
          decisionImpact: t(
            '返单优先级最高，在供需决策中享受最高返单保障与首选配比权重。',
            'Highest reorder priority with top supply protection and allocation preference.',
          ),
        },
        T1: {
          title: t('关键款式 / 增长放量款', 'Key Growth Style'),
          scopeCriteria: t(
            '业绩主力款与核心增长潜力款，是 T0 的重要补充及升级梯队。',
            'Core revenue drivers and high-potential growth styles feeding the T0 pipeline.',
          ),
          inventoryRule: t(
            '保持基础安全库存，库存覆盖建议 30–45 天；表现优异者可晋升 T0。',
            'Maintain 30–45 days baseline safety coverage; top performers promote to T0.',
          ),
          decisionImpact: t(
            '返单优先级第二，按标准安全天数与返单比例持续补货。',
            'Second-highest reorder priority, replenished steadily per standard safety days and color ratios.',
          ),
        },
        T2: {
          title: t('普通保留款 / 腰部平销', 'Regular Keep / Mid-Tier'),
          scopeCriteria: t(
            '日常腰部平销款式，维持基本在售。',
            'Steady mid-tail styles maintained for baseline assortment coverage.',
          ),
          inventoryRule: t(
            '日常平销关注，不做重点投放与深度备货；库存覆盖建议 15–30 天。',
            'Standard monitoring without heavy ad spend or deep stockpiling; 15–30 days coverage.',
          ),
          decisionImpact: t(
            '按需日常补单，若连续下滑或库存积压严重则转入淘汰清仓。',
            'Routine on-demand replenishment; transition to Obsolete clearance if velocity drops or stock over-accumulates.',
          ),
        },
        新品: {
          title: t('测款观察期 (14~28天)', 'New Arrival Trial (14–28 Days)'),
          scopeCriteria: t(
            '新上架商品，采用“14天初步观察、28天最终确认”测款机制。',
            'Newly launched styles evaluated via a 14-day initial check and 28-day final confirmation.',
          ),
          inventoryRule: t(
            '重点监测销量、GMV、转化率、广告投产与库存消化速度。',
            'Closely track unit sales, GMV, conversion rate, ROAS, and inventory sell-through speed.',
          ),
          decisionImpact: t(
            '跑通后升级 T1/T0；28天仍未跑通则暂停投入或停止补货。',
            'Promote to T1/T0 if validated; pause spend or halt reorders if unvalidated after 28 days.',
          ),
        },
        礼品: {
          title: t('赠品与配件', 'Gifts & Accessories'),
          scopeCriteria: t(
            '袜子、鞋刷、包袋等随单核心赠品配件。',
            'Order add-on gifts and accessories such as socks, shoe brushes, and tote bags.',
          ),
          inventoryRule: t(
            '可用总库存维持不低于 500~800 份，大促前按预计订单量适度备货。',
            'Keep available stock at 500–800+ pcs minimum and stock modestly ahead of major campaigns.',
          ),
          decisionImpact: t(
            '按赠品消耗模型维持安全水位，不参与常规鞋款尺码配比。',
            'Maintained via gift consumption levels; excluded from regular footwear size-curve ratios.',
          ),
        },
        淘汰: {
          title: t('下架停售 / 淘汰清仓', 'Obsolete / Clearance Only'),
          scopeCriteria: t(
            '低动销、低转化、利润不达标或库存长期积压的款式。',
            'Slow-moving, low-converting, unprofitable, or overstocked styles.',
          ),
          inventoryRule: t(
            '彻底停止补货，不可继续采购或发货；按库存金额分批清理库存。',
            'Halt all purchasing and dispatches immediately; clear remaining stock in batches.',
          ),
          decisionImpact: t(
            '【强制拦截】系统强制将建议返单量清零并在尺码配比中置 0.00%。',
            '[Hard Block] Replenishment engine forces suggested order qty to 0 and ratio to 0.00%.',
          ),
        },
        未找到: {
          title: t('站点未引入', 'Not Carried in Market'),
          scopeCriteria: t(
            '该国家站点货盘中暂未引入或未上架该款式颜色。',
            'Style-color is not currently listed or carried in this regional market.',
          ),
          inventoryRule: t('无本地库存配置要求。', 'No local safety stock requirement.'),
          decisionImpact: t('不产生该站点的独立建议返单。', 'Excluded from independent site replenishment suggestions.'),
        },
      }),
      [t],
    );

    if (!open) return null;

    return createPortal(
      <div
        className="glass-modal-backdrop fixed inset-0 z-[1200] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
      >
        <div
          className="glass-modal-panel w-full max-w-2xl bg-card border shadow-2xl rounded-xl overflow-hidden flex flex-col max-h-[90vh]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="glass-modal-header flex items-center justify-between px-6 py-4 border-b bg-muted/40">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-primary/10 text-primary">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                  {t('款式与货盘定位体系规范指南', 'Style & Merchandising Tier Guidelines')}
                  <span className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-semibold border border-primary/20">
                    {t('v3 标准', 'v3 Standard')}
                  </span>
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t(
                    '依据各站点款式与货盘定位业务规范，精简为 6 级标准体系',
                    'Standardized 6-tier merchandising framework across all regional markets',
                  )}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              aria-label={t('关闭', 'Close')}
              className="p-1.5 text-muted-foreground hover:text-foreground rounded-md hover:bg-muted transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 重要规范警示卡 */}
          <div className="mx-6 mt-4 p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed text-rose-950 dark:text-rose-200">
              <span className="font-bold text-rose-700 dark:text-rose-300">
                {t('重构规范核心规则：', 'Core Framework Rule: ')}
              </span>
              {t(
                '彻底废除旧版“普通款”与“滞销款”称谓！凡在任意站点标记为',
                'Legacy "Normal" and "Slow Mover" labels are retired. Any style-color marked ',
              )}
              <b>{t('【淘汰】', '[Obsolete]')}</b>
              {t('的款色，系统智能决策引擎将', ' in a market will trigger ')}
              <b>{t('强制触发返单清零拦截并在配比中置 0.00%', 'a hard zero-order block and 0.00% ratio')}</b>
              {t('，杜绝滞销库存再度扩大。', ' to prevent dead-stock buildup.')}
            </div>
          </div>

          {/* 内容列表 */}
          <div className="p-6 overflow-y-auto space-y-3.5 divide-y divide-border/60">
            {POSITION_TIERS.filter((tierItem) => tierItem !== '未找到').map((tier) => {
              const config = POSITION_TIER_CONFIGS[tier];
              const guide = guides[tier];

              return (
                <div key={tier} className="pt-3.5 first:pt-0 flex items-start gap-3.5">
                  <div className="mt-0.5 shrink-0 flex flex-col items-center gap-1">
                    <div className="p-2 rounded-lg border bg-card shadow-2xs">
                      {TIER_ICONS[tier]}
                    </div>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold ${config.badgeClass}`}
                    >
                      {td(tier)}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-foreground">
                        {guide.title}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-muted-foreground mt-1 bg-muted/20 p-2.5 rounded-md border border-border/40">
                      <div>
                        <span className="font-semibold text-foreground">{t('定位标准：', 'Criteria: ')}</span>
                        {guide.scopeCriteria}
                      </div>
                      <div>
                        <span className="font-semibold text-foreground">{t('库存覆盖：', 'Stock Cover: ')}</span>
                        {guide.inventoryRule}
                      </div>
                      <div className="sm:col-span-2 pt-1 border-t border-border/40">
                        <span className="font-semibold text-foreground">{t('决策联动：', 'Engine Impact: ')}</span>
                        <span className={tier === '淘汰' ? 'text-destructive font-semibold' : ''}>
                          {guide.decisionImpact}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between px-6 py-3 border-t bg-muted/20">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              {t(
                '已与四国每日库销计算引擎及返单配比实时联动',
                'Synced in real time with the 4-site replenishment engine & allocation ratios',
              )}
            </div>
            <Button size="sm" onClick={onClose} className="h-8 text-xs">
              {t('我知道了', 'Got It')}
            </Button>
          </div>
        </div>
      </div>,
      document.body,
    );
  },
);

TierGuidelinesModal.displayName = 'TierGuidelinesModal';
export default TierGuidelinesModal;
