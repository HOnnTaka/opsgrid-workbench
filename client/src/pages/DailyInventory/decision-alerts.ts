import {
  getActiveLocale,
  nfStatic,
  tdStatic,
  tfStatic,
  translateCountryScope,
  tStatic,
  type AppLocale,
} from '@/i18n';
import type {
  DecisionAlertCategoryV2,
  DecisionAlertSeverityV2,
  DecisionAlertV2,
  DecisionCountryCode,
} from '@shared/daily-inventory-v2';
import {
  V9_WARNING_PRIORITY_ORDER,
  type V9CellDecision,
} from '@shared/four-country-replenishment-wide-fields';

import type { CountryScope } from './types';

const COUNTRY_CODE_BY_SCOPE: Partial<
  Record<CountryScope, DecisionCountryCode>
> = {
  thai: 'TH',
  philippines: 'PH',
  indonesia: 'ID',
  malaysia: 'MY',
  vietnam: 'VN',
};

export const DECISION_ALERT_CATEGORY_LABELS: Record<
  DecisionAlertCategoryV2,
  string
> = {
  'data-quality': '数据异常',
  'inventory-risk': '库存风险',
  'replenishment-suggestion': '补货建议',
};

const CATEGORY_RANK: Record<DecisionAlertCategoryV2, number> = {
  'data-quality': 2,
  'inventory-risk': 3,
  'replenishment-suggestion': 1,
};

const SEVERITY_RANK: Record<DecisionAlertSeverityV2, number> = {
  info: 1,
  warning: 2,
  high: 3,
  critical: 4,
};

export const decisionCountryCodeForScope = (scope: CountryScope) =>
  COUNTRY_CODE_BY_SCOPE[scope];

export const decisionAlertsForScope = (
  alerts: readonly DecisionAlertV2[],
  scope: CountryScope,
) => {
  const countryCode = decisionCountryCodeForScope(scope);
  return alerts.filter(
    (alert) =>
      !countryCode || !alert.countryCode || alert.countryCode === countryCode,
  );
};

export const decisionAlertPriority = (alerts: readonly DecisionAlertV2[]) =>
  alerts.length
    ? Math.max(
        ...alerts.map(
          (alert) =>
            SEVERITY_RANK[alert.severity] * 10 + CATEGORY_RANK[alert.category],
        ),
      )
    : 0;

const DOWNGRADED_RISK_PRIORITY: Record<string, number> = {
  HOLD: 4,
  NO_SALES: 3,
  UNCLASSIFIED: 2,
  ELIMINATED: 1,
};

export type V9StatusState = {
  status: string;
  primaryStatus: string;
  statusRank: number;
  riskStatus: string;
  ready: boolean;
  supported: boolean;
};

export function toV9StatusState(decision: V9CellDecision): V9StatusState {
  return {
    status: decision.shortStatus,
    primaryStatus: decision.primaryStatus,
    statusRank: decision.statusRank,
    riskStatus: decision.riskStatus,
    ready: decision.ready,
    supported: decision.supported,
  };
}

/**
 * 在售/保留 SKU 优先的状态聚合比较：
 * - 支持且就绪的状态优先于未就绪/暂不支持
 * - 高 statusRank (8→1) 胜出；仅全组均为 rank=0 时，才按 HOLD > NO_SALES > UNCLASSIFIED > ELIMINATED 取中性灰状态
 */
export function pickStrongerV9StatusState(
  current: V9StatusState | null,
  next: V9StatusState,
): V9StatusState {
  if (!current) return next;
  if (next.supported !== current.supported) {
    return next.supported ? next : current;
  }
  if (next.ready !== current.ready) {
    return next.ready ? next : current;
  }
  if (next.statusRank !== current.statusRank) {
    return next.statusRank > current.statusRank ? next : current;
  }
  const nextDown = DOWNGRADED_RISK_PRIORITY[next.riskStatus] ?? 0;
  const currentDown = DOWNGRADED_RISK_PRIORITY[current.riskStatus] ?? 0;
  return nextDown > currentDown ? next : current;
}

export function formatV9SkuStatusTooltip(decision: V9CellDecision): string {
  if (!decision.supported) {
    return tStatic(
      '越南站点暂不参与四国补货测算',
      'Vietnam site is excluded from 4-site replenishment calculation',
    );
  }
  if (!decision.ready) {
    return tStatic(
      '四国补货快照未就绪，请刷新快照',
      '4-site replenishment snapshot is not ready; please refresh',
    );
  }

  const warningTokens = [
    decision.currentStockout ? tStatic('当前缺货', 'Out of Stock') : '',
    ...decision.warnings.map((warning) => tdStatic(warning)),
  ].filter(Boolean);

  const parts: string[] = [];
  if (warningTokens.length > 0) {
    parts.push(
      tfStatic('预警: {items}', 'Alerts: {items}', {
        items: warningTokens.join(tStatic('、', ', ')),
      }),
    );
  }
  if (decision.packageStatus) {
    parts.push(
      tfStatic('定性: {status}', 'Status: {status}', {
        status: tdStatic(decision.packageStatus),
      }),
    );
  }
  if (decision.riskStatus === 'REVIEW_REQUIRED') {
    parts.push(
      tStatic(
        '配比待复核（暂停自动下单）',
        'Size ratio pending review (auto-order paused)',
      ),
    );
  }
  if (decision.nextOrderDate && decision.orderQuantity > 0) {
    parts.push(
      tfStatic('首个下单日: {date}', 'First order date: {date}', {
        date: decision.nextOrderDate,
      }),
    );
  }
  return parts.join(' · ') || tdStatic(decision.primaryStatus);
}

export type SpuV9StatusFilterKey =
  | 'all'
  | 'order'
  | 'stockout'
  | 'urgentReplenish'
  | 'urgentShip'
  | 'warnReplenish'
  | 'warnShip'
  | 'reviewOrSpecial'
  | 'safe';

export const SPU_V9_STATUS_FILTER_OPTIONS: ReadonlyArray<{
  key: SpuV9StatusFilterKey;
  label: string;
  shortLabel: string;
  badgeClass: string;
}> = [
  { key: 'all', label: '全部状态', shortLabel: '全部', badgeClass: '' },
  { key: 'order', label: '需下单 (建议下单>0)', shortLabel: '需下单', badgeClass: 'chip-order' },
  { key: 'stockout', label: '当前缺货·SKU断货', shortLabel: '断货', badgeClass: 'chip-alarm' },
  { key: 'urgentReplenish', label: '紧急补货', shortLabel: '紧急补货', badgeClass: 'chip-alarm' },
  { key: 'urgentShip', label: '紧急发货', shortLabel: '紧急发货', badgeClass: 'chip-alarm' },
  { key: 'warnReplenish', label: '补货预警', shortLabel: '补货预警', badgeClass: 'chip-warning' },
  { key: 'warnShip', label: '发货预警', shortLabel: '发货预警', badgeClass: 'chip-warning' },
  { key: 'reviewOrSpecial', label: '待复核·特殊', shortLabel: '待复核·特殊', badgeClass: 'chip-below' },
  { key: 'safe', label: '正常 (库存充足)', shortLabel: '正常', badgeClass: 'chip-safe' },
];

const SPU_V9_STATUS_FILTER_OPTIONS_EN: Record<
  SpuV9StatusFilterKey,
  { label: string; shortLabel: string }
> = {
  all: { label: 'All Statuses', shortLabel: 'All' },
  order: { label: 'Order Needed (> 0)', shortLabel: 'Order' },
  stockout: { label: 'Out of Stock · SKU Out', shortLabel: 'Stockout' },
  urgentReplenish: { label: 'Urgent Reorder', shortLabel: 'Urgent Reorder' },
  urgentShip: { label: 'Urgent Dispatch', shortLabel: 'Urgent Ship' },
  warnReplenish: { label: 'Reorder Alert', shortLabel: 'Reorder Alert' },
  warnShip: { label: 'Dispatch Alert', shortLabel: 'Dispatch Alert' },
  reviewOrSpecial: { label: 'Review · Hold', shortLabel: 'Review / Hold' },
  safe: { label: 'Healthy (Sufficient)', shortLabel: 'Healthy' },
};

export function getSpuV9StatusFilterOptions(locale: AppLocale = getActiveLocale()) {
  if (locale !== 'en') return SPU_V9_STATUS_FILTER_OPTIONS;
  return SPU_V9_STATUS_FILTER_OPTIONS.map((opt) => ({
    ...opt,
    label: SPU_V9_STATUS_FILTER_OPTIONS_EN[opt.key].label,
    shortLabel: SPU_V9_STATUS_FILTER_OPTIONS_EN[opt.key].shortLabel,
  }));
}

export type SpuV9FilterMatchTarget = {
  order: number;
  statusRank: number;
  v9Warnings: ReadonlySet<string>;
  hasCurrentStockout: boolean;
  hasReviewOrSpecial: boolean;
};

export function matchesSpuV9StatusFilter(
  spu: SpuV9FilterMatchTarget,
  filterKey: SpuV9StatusFilterKey,
): boolean {
  switch (filterKey) {
    case 'all':
      return true;
    case 'order':
      return spu.order > 0;
    case 'stockout':
      return spu.hasCurrentStockout || spu.v9Warnings.has('SKU断货');
    case 'urgentReplenish':
      return spu.v9Warnings.has('紧急补货');
    case 'urgentShip':
      return spu.v9Warnings.has('紧急发货');
    case 'warnReplenish':
      return spu.v9Warnings.has('补货预警');
    case 'warnShip':
      return spu.v9Warnings.has('发货预警');
    case 'reviewOrSpecial':
      return spu.hasReviewOrSpecial;
    case 'safe':
      return spu.statusRank === 1;
    default:
      return false;
  }
}

export type CountryV9StatusSummary = {
  shortStatus: string;
  statusRank: number;
  orderQuantity: number;
  tooltip: string;
};

export function summarizeV9CountryStatus(
  decisions: readonly V9CellDecision[],
  label: string,
  position: string,
): CountryV9StatusSummary {
  let statusState: V9StatusState | null = null;
  let orderQuantity = 0;
  let currentStockoutCount = 0;
  const warningCounts = new Map<string, number>();

  for (const decision of decisions) {
    statusState = pickStrongerV9StatusState(statusState, toV9StatusState(decision));
    if (decision.ready) {
      orderQuantity += decision.orderQuantity;
      if (decision.currentStockout) {
        currentStockoutCount += 1;
      }
      for (const warning of decision.warnings) {
        warningCounts.set(warning, (warningCounts.get(warning) ?? 0) + 1);
      }
    }
  }

  const displayLabel = translateCountryScope(label);
  const displayPos = tdStatic(position);

  const resolvedState = statusState ?? {
    status: '未就绪',
    primaryStatus: '未就绪',
    statusRank: 0,
    riskStatus: '',
    ready: false,
    supported: true,
  };

  if (!resolvedState.supported) {
    return {
      shortStatus: resolvedState.status,
      statusRank: 0,
      orderQuantity: 0,
      tooltip: tfStatic(
        '{country}：暂不参与四国补货测算',
        '{country}: Excluded from 4-site replenishment',
        { country: displayLabel },
      ),
    };
  }

  if (!resolvedState.ready) {
    return {
      shortStatus: '未就绪',
      statusRank: 0,
      orderQuantity: 0,
      tooltip: tfStatic(
        '{country}：四国补货快照未就绪',
        '{country}: 4-site replenishment snapshot not ready',
        { country: displayLabel },
      ),
    };
  }

  const roundedOrder = Math.round((orderQuantity + Number.EPSILON) * 10000) / 10000;
  const warningParts: string[] = [];
  if (currentStockoutCount > 0) {
    warningParts.push(
      tfStatic('当前缺货({count}码)', 'Out of Stock ({count} sizes)', {
        count: currentStockoutCount,
      }),
    );
  }
  for (const warning of V9_WARNING_PRIORITY_ORDER) {
    const count = warningCounts.get(warning) ?? 0;
    if (count > 0) {
      warningParts.push(
        tfStatic('{warn}({count}码)', '{warn} ({count} sizes)', {
          warn: tdStatic(warning),
          count,
        }),
      );
    }
  }

  const tooltipParts = [
    tfStatic('{country}：{status}', '{country}: {status}', {
      country: displayLabel,
      status: tdStatic(resolvedState.status),
    }),
    tfStatic('建议下单: {qty}', 'Suggested Order: {qty}', {
      qty: nfStatic(roundedOrder),
    }),
  ];
  if (warningParts.length > 0) {
    tooltipParts.push(
      tfStatic('命中预警: {items}', 'Alerts: {items}', {
        items: warningParts.join(tStatic('、', ', ')),
      }),
    );
  }
  if (position && position !== '-') {
    tooltipParts.push(
      tfStatic('款定位: {pos}', 'Tier: {pos}', {
        pos: displayPos,
      }),
    );
  }

  return {
    shortStatus: resolvedState.status,
    statusRank: resolvedState.statusRank,
    orderQuantity: roundedOrder,
    tooltip: tooltipParts.join(' | '),
  };
}

export function v9DecisionPriority(decision: V9CellDecision): number {
  if (!decision.supported || !decision.ready) return 0;
  return (
    decision.statusRank * 1000 +
    decision.warnings.length * 10 +
    (decision.orderQuantity > 0 ? 1 : 0)
  );
}

export function isV9DecisionRiskEntry(decision: V9CellDecision): boolean {
  return (
    decision.supported &&
    decision.ready &&
    (decision.statusRank >= 3 ||
      decision.orderQuantity > 0 ||
      decision.riskStatus === 'REVIEW_REQUIRED')
  );
}
