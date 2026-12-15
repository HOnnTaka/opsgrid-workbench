import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale } from '@/i18n';
import ReactECharts from '@client/src/components/ui/DashboardECharts';
import type { EChartsOption } from 'echarts';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { CopyableCode } from '@/components/business-ui/CopyableCode';
import { useDashboardPalette, useDashboardChartTheme, CHART_FONT_SANS, CHART_FONT_MONO } from '@/hooks/use-dashboard-chart-theme';
import type { CountryScope, Item } from './types';
import {
  COMPARISON_COUNTRIES,
  extractColorComparisonMetrics,
  extractSkuComparisonMetrics,
  getPositionTierKey,
  getPositionTone,
  normalizeProductPosition,
  type ColorCountryMetrics,
  type SingleCountryMetrics,
} from './sku-country-comparison-types';
import { SpuCardImage } from './SpuCardImage';

export interface SpuColorSummary {
  key: string;
  name: string;
  hex?: string;
  image?: string;
  skus: Item[];
}

export type ComparisonDrawerTarget =
  | {
      mode: 'sku';
      item: Item;
      skuCode: string;
      size: string;
      colorName: string;
      colorKey: string;
      colorImage?: string;
      spuCode: string;
      spuName?: string;
      allColorSkus: Item[];
      allSpuColors: SpuColorSummary[];
    }
  | {
      mode: 'color';
      colorKey: string;
      colorName: string;
      colorHex?: string;
      colorImage?: string;
      spuCode: string;
      spuName?: string;
      colorSkus: Item[];
      allSpuColors: SpuColorSummary[];
    };

interface SkuCountryComparisonDrawerProps {
  target: ComparisonDrawerTarget | null;
  onClose: () => void;
  onSelectSku: (item: Item) => void;
  onSelectColor: (colorKey: string) => void;
}

export const PositionBadge = React.memo(function PositionBadge({
  tier,
  mini = false,
  block = false,
  className = '',
  title,
}: {
  tier: string;
  mini?: boolean;
  block?: boolean;
  className?: string;
  title?: string;
}) {
  const { td, tf } = useLocale();
  const pos = normalizeProductPosition(tier);
  if (pos === '-') {
    return (
      <span
        className={`spu-cmp-pos-none text-muted-foreground ${block ? 'is-block' : ''} ${className}`}
      >
        -
      </span>
    );
  }

  const tone = getPositionTone(pos);
  const toneClass = `spu-pos-badge-${tone}`;
  const tierKey = getPositionTierKey(pos);
  const tierClass = `spu-tier-${tierKey}`;
  const sizeClass = block ? 'is-block' : mini ? 'is-mini' : '';
  const displayPos = td(pos);

  return (
    <span
      data-tier={tierKey}
      className={`spu-cmp-pos-badge ${toneClass} ${tierClass} ${sizeClass} ${className}`}
      title={title || tf('定位: {pos}', 'Tier: {pos}', { pos: displayPos })}
    >
      {displayPos}
    </span>
  );
});

export default function SkuCountryComparisonDrawer({
  target,
  onClose,
  onSelectSku,
  onSelectColor,
}: SkuCountryComparisonDrawerProps) {
  const { locale, t, tf, td, tc, nf } = useLocale();
  const [chartMode, setChartMode] = useState<'bar' | 'timeline'>('bar');
  const palette = useDashboardPalette();

  // 快捷键监听 (↑/↓/J/K/ESC)
  useEffect(() => {
    if (!target) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      } else if (event.key === 'ArrowUp' || event.key === 'k' || event.key === 'K') {
        handleNavigate(-1);
      } else if (event.key === 'ArrowDown' || event.key === 'j' || event.key === 'J') {
        handleNavigate(1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [target, onClose]);

  const handleNavigate = useCallback(
    (direction: number) => {
      if (!target) return;
      if (target.mode === 'sku') {
        const { allColorSkus, item } = target;
        const index = allColorSkus.findIndex((s) => s.id === item.id);
        if (index < 0) return;
        let nextIndex = index + direction;
        if (nextIndex < 0) nextIndex = allColorSkus.length - 1;
        if (nextIndex >= allColorSkus.length) nextIndex = 0;
        onSelectSku(allColorSkus[nextIndex]);
      } else {
        const { allSpuColors, colorKey } = target;
        const index = allSpuColors.findIndex((c) => c.key === colorKey);
        if (index < 0) return;
        let nextIndex = index + direction;
        if (nextIndex < 0) nextIndex = allSpuColors.length - 1;
        if (nextIndex >= allSpuColors.length) nextIndex = 0;
        onSelectColor(allSpuColors[nextIndex].key);
      }
    },
    [target, onSelectSku, onSelectColor],
  );

  // SKU 数据提取
  const skuMetrics = useMemo(() => {
    if (!target || target.mode !== 'sku') return null;
    return extractSkuComparisonMetrics(target.item);
  }, [target, locale]);

  // 颜色聚合数据提取
  const colorMetrics = useMemo(() => {
    if (!target || target.mode !== 'color') return null;
    return extractColorComparisonMetrics(target.colorSkus);
  }, [target, locale]);

  // ECharts 配置 (完整对齐统一调色盘)
  const chartOption = useMemo<EChartsOption>(() => {
    const countries = COMPARISON_COUNTRIES.filter((c) => c.scope !== 'summary');
    const countryNames = countries.map((c) => tc(c.label));
    const availLegend = t('可用库存', 'Avail Stock');
    const sales30Legend = t('30天销量', '30D Sales');

    if (chartMode === 'bar') {
      const availData = countries.map((c) => {
        if (target?.mode === 'sku' && skuMetrics) {
          return skuMetrics[c.scope].available;
        }
        if (target?.mode === 'color' && colorMetrics) {
          return colorMetrics[c.scope].available;
        }
        return 0;
      });

      const salesData = countries.map((c) => {
        if (target?.mode === 'sku' && skuMetrics) {
          return skuMetrics[c.scope].sales30d;
        }
        if (target?.mode === 'color' && colorMetrics) {
          return colorMetrics[c.scope].sales30d;
        }
        return 0;
      });

      return {
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          backgroundColor: palette.surfaceColor,
          borderColor: palette.borderColor,
          textStyle: { fontSize: 11, color: palette.textColor, fontFamily: CHART_FONT_SANS },
          extraCssText: `font-family: ${CHART_FONT_SANS};`,
        },
        legend: {
          data: [availLegend, sales30Legend],
          top: 0,
          right: 0,
          textStyle: { fontSize: 11, color: palette.textMuted, fontFamily: CHART_FONT_SANS },
          itemWidth: 10,
          itemHeight: 10,
        },
        grid: { top: 26, left: 40, right: 12, bottom: 20 },
        xAxis: {
          type: 'category',
          data: countryNames,
          axisLabel: { fontSize: 11, color: palette.textMuted, fontFamily: CHART_FONT_SANS },
          axisLine: { lineStyle: { color: palette.borderColor } },
        },
        yAxis: {
          type: 'value',
          axisLabel: { fontSize: 10, color: palette.textMuted, fontFamily: CHART_FONT_MONO },
          splitLine: { lineStyle: { color: palette.splitLineColor } },
        },
        series: [
          {
            name: availLegend,
            type: 'bar',
            data: availData,
            itemStyle: {
              color: palette.colors.available,
              borderRadius: [2, 2, 0, 0],
            },
            barWidth: '28%',
          },
          {
            name: sales30Legend,
            type: 'bar',
            data: salesData,
            itemStyle: {
              color: palette.colors.sales,
              borderRadius: [2, 2, 0, 0],
            },
            barWidth: '28%',
          },
        ],
      };
    } else {
      const daysData = countries.map((c) => {
        if (target?.mode === 'sku' && skuMetrics) {
          const avail = skuMetrics[c.scope].available;
          const daily = skuMetrics[c.scope].dailySales || 1;
          return Math.max(0, Math.round(avail / daily));
        }
        if (target?.mode === 'color' && colorMetrics) {
          const avail = colorMetrics[c.scope].available;
          const daily = colorMetrics[c.scope].dailySales || 1;
          return Math.max(0, Math.round(avail / daily));
        }
        return 0;
      });

      return {
        legend: { show: false },
        tooltip: {
          trigger: 'item',
          formatter: t('{b}: 预计可售 {c} 天', '{b}: Est. {c}d coverage'),
          backgroundColor: palette.surfaceColor,
          borderColor: palette.borderColor,
          textStyle: { fontSize: 11, color: palette.textColor, fontFamily: CHART_FONT_SANS },
          extraCssText: `font-family: ${CHART_FONT_SANS};`,
        },
      grid: { top: 10, left: 45, right: 38, bottom: 18 },
        xAxis: {
          type: 'value',
          axisLabel: { fontSize: 10, color: palette.textMuted, fontFamily: CHART_FONT_MONO, formatter: t('{value}天', '{value}d') },
          splitLine: { lineStyle: { color: palette.splitLineColor } },
        },
        yAxis: {
          type: 'category',
          data: countryNames,
        inverse: true,
          axisLabel: { fontSize: 11, color: palette.textMuted, fontFamily: CHART_FONT_SANS },
          axisLine: { lineStyle: { color: palette.borderColor } },
        },
        series: [
          {
            name: t('预计可售天数', 'Est. Coverage Days'),
            type: 'bar',
            data: daysData,
          label: {
            show: true,
            position: 'right',
            formatter: t('{c}天', '{c}d'),
            fontSize: 10,
            fontFamily: CHART_FONT_MONO,
            color: palette.textMuted,
          },
            itemStyle: {
              color: (p: any) => {
                if (p.value <= 5) return palette.colors.risk;
                if (p.value <= 18) return palette.statusColors[1];
                return palette.colors.available;
              },
              borderRadius: [0, 3, 3, 0],
            },
            barWidth: '40%',
          },
        ],
      };
    }
  }, [chartMode, target, skuMetrics, colorMetrics, palette, locale, t, tc]);

  const themedComparisonChart = useDashboardChartTheme(chartOption);

  if (!target) return null;

  const isSkuMode = target.mode === 'sku';
  const summaryPos = isSkuMode
    ? skuMetrics?.summary.position || '-'
    : colorMetrics?.summary.position || '-';

  const allColors = target.allSpuColors || [];
  const currentColorImage =
    target.colorImage ||
    (allColors.find((c) => c.key === target.colorKey)?.image);
  const displayImage =
    (isSkuMode && ((target.item?.cells?.image as string) || (target.item?.cells?.skuImage as string))) ||
    currentColorImage;
  const displayColorName =
    target.colorName === '默认颜色' ? t('默认颜色', 'Default Color') : td(target.colorName);

  return (
    <aside
      className="spu-country-comparison-drawer"
      aria-label={t('款色码跨国对比看板', 'Cross-Site Comparison Drawer')}
    >
      {/* 1. 抽屉顶部控台 */}
      <div className="spu-cmp-drawer-header">
        <div className="spu-cmp-identity">
          {displayImage ? (
            <div className="spu-cmp-swatch-thumb">
              <SpuCardImage
                src={displayImage}
                alt={isSkuMode ? target.skuCode : displayColorName}
                size="thumb"
                eager
                className="w-full h-full object-cover"
              />
            </div>
          ) : isSkuMode ? (
            <div className="spu-cmp-thumb-tag font-mono">SKU</div>
          ) : (
            <div className="spu-cmp-swatch-thumb spu-cmp-swatch-text font-bold">
              {displayColorName.slice(0, 2)}
            </div>
          )}

          <div className="spu-cmp-title-box">
            <h4 className="spu-cmp-title font-mono">
              {isSkuMode ? (
                <CopyableCode
                  code={target.skuCode}
                  label="SKU"
                  iconSize={12}
                  inline
                />
              ) : (
                <span className="spu-cmp-title-spu-group">
                  <CopyableCode
                    code={target.spuCode}
                    label={t('款号', 'Style')}
                    iconSize={12}
                    inline
                  />
                  <span className="spu-cmp-color-text"> · {displayColorName}</span>
                </span>
              )}
              {isSkuMode ? (
                <span className="spu-cmp-size-tag">
                  {tf('{size} 码', 'Size {size}', { size: target.size.replace(/码$/, '') })}
                </span>
              ) : (
                <span className="spu-cmp-size-tag">
                  {tf('颜色级 · {count} 尺码', 'Color · {count} sizes', { count: target.colorSkus.length })}
                </span>
              )}
              {summaryPos !== '-' && <PositionBadge tier={summaryPos} />}
            </h4>
            <p className="spu-cmp-subtitle">
              {isSkuMode
                ? `${target.spuName || target.spuCode} · ${displayColorName}`
                : tf('{name} · 5 国聚合对比', '{name} · 5-Site Comparison', { name: target.spuName || target.spuCode })}
            </p>
          </div>
        </div>

        <div className="spu-cmp-controls">
          <button
            type="button"
            className="spu-cmp-ctrl-btn"
            onClick={() => handleNavigate(-1)}
            title={t('上一个 (快捷键: ↑ / K)', 'Previous (↑ / K)')}
            aria-label={t('上一个款式或颜色', 'Previous item')}
          >
            <ChevronUp size={13} />
          </button>
          <button
            type="button"
            className="spu-cmp-ctrl-btn"
            onClick={() => handleNavigate(1)}
            title={t('下一个 (快捷键: ↓ / J)', 'Next (↓ / J)')}
            aria-label={t('下一个款式或颜色', 'Next item')}
          >
            <ChevronDown size={13} />
          </button>
          <button
            type="button"
            className="spu-cmp-ctrl-btn spu-cmp-close-btn"
            onClick={onClose}
            title={t('关闭面板 (快捷键: ESC)', 'Close panel (ESC)')}
            aria-label={t('关闭面板', 'Close panel')}
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {/* 2. 抽屉滚动内容 */}
      <div className="spu-cmp-drawer-body">
        {/* 模块 1：5国供需健康度可视化 */}
        <div className="spu-cmp-card">
          <div className="spu-cmp-card-header">
            <span className="spu-cmp-card-title">
              {isSkuMode
                ? t('5国供需对比全景', '5-Site Supply & Demand')
                : tf('{color} 5国供需全景 (全尺码合计)', '{color} 5-Site Overview (All Sizes)', { color: displayColorName })}
            </span>
            <div className="spu-cmp-chart-tabs">
              <button
                type="button"
                className={`spu-cmp-tab-btn ${chartMode === 'bar' ? 'is-active' : ''}`}
                onClick={() => setChartMode('bar')}
              >
                {t('供需柱', 'Stock/Sales')}
              </button>
              <button
                type="button"
                className={`spu-cmp-tab-btn ${chartMode === 'timeline' ? 'is-active' : ''}`}
                onClick={() => setChartMode('timeline')}
              >
                {t('断货时间线', 'Coverage Timeline')}
              </button>
            </div>
          </div>
          <div className="spu-cmp-chart-box">
            <ReactECharts
              key={`${themedComparisonChart.themeKey}__${locale}__${chartMode}__${target.mode === 'sku' ? target.skuCode : target.colorKey}`}
              option={themedComparisonChart.option}
              style={{ width: '100%', height: 180 }}
              opts={{ renderer: 'svg' }}
              notMerge={true}
              lazyUpdate={true}
            />
          </div>
        </div>

        {/* 模块 2：5国多维指标横向对比矩阵 */}
        <div className="spu-cmp-card">
          <div className="spu-cmp-card-header">
            <span className="spu-cmp-card-title">
              {isSkuMode
                ? t('5国多维指标横向对比矩阵', '5-Site Multi-Metric Matrix')
                : tf('{color} 5国多维指标矩阵 (全尺码合计)', '{color} 5-Site Metric Matrix (All Sizes)', { color: displayColorName })}
            </span>
            <span className="spu-cmp-card-hint font-mono">{t('口径对齐 shared/', 'Aligned with shared/')}</span>
          </div>

          <div className="spu-cmp-table-responsive">
            <table className="spu-cmp-matrix-table">
              <thead>
                <tr>
                  <th style={{ width: 90 }}>{t('指标项目', 'Metric')}</th>
                  {COMPARISON_COUNTRIES.map(({ scope, label, code }) => (
                    <th key={scope}>
                      {tc(label)}
                      <small className="spu-cmp-th-code">({code})</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {/* 分组 0: 产品定位 */}
                <tr className="spu-cmp-group-row">
                  <td colSpan={7}>{t('0. 产品定位', '0. Product Tier')}</td>
                </tr>
                {isSkuMode && (
                  <tr>
                    <td>{t('款级定位', 'Style Tier')}</td>
                    {COMPARISON_COUNTRIES.map(({ scope }) => {
                      const spuPos = skuMetrics?.[scope]?.spuPosition || '-';
                      return (
                        <td key={scope}>
                          <PositionBadge tier={spuPos} mini />
                        </td>
                      );
                    })}
                  </tr>
                )}
                <tr>
                  <td>{isSkuMode ? t('SKU定位', 'SKU Tier') : t('产品定位', 'Product Tier')}</td>
                  {COMPARISON_COUNTRIES.map(({ scope }) => {
                    const pos = isSkuMode
                      ? skuMetrics?.[scope]?.skuPosition || skuMetrics?.[scope]?.position || '-'
                      : colorMetrics?.[scope]?.position || '-';
                    return (
                      <td key={scope}>
                        <PositionBadge tier={pos} mini />
                      </td>
                    );
                  })}
                </tr>

                {/* 分组 1: 站点库存构成 */}
                <tr className="spu-cmp-group-row">
                  <td colSpan={7}>
                    {isSkuMode
                      ? t('1. 站点库存构成 (件)', '1. Inventory Breakdown (pcs)')
                      : t('1. 站点库存构成 (件，全尺码合计)', '1. Inventory Breakdown (pcs, All Sizes)')}
                  </td>
                </tr>
                <tr>
                  <td>{t('可用库存', 'Available Stock')}</td>
                  {COMPARISON_COUNTRIES.map(({ scope }) => {
                    const v = isSkuMode
                      ? skuMetrics?.[scope]?.available || 0
                      : colorMetrics?.[scope]?.available || 0;
                    return (
                      <td
                        key={scope}
                        className="font-mono font-bold text-primary"
                      >
                        {nf(v)}
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td>{t('海外在途', 'Overseas Transit')}</td>
                  {COMPARISON_COUNTRIES.map(({ scope }) => {
                    const v = isSkuMode
                      ? skuMetrics?.[scope]?.overseasTransit || 0
                      : colorMetrics?.[scope]?.overseasTransit || 0;
                    return (
                      <td key={scope} className="font-mono text-muted">
                        {nf(v)}
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td>{t('采购生产', 'Purchase Pool')}</td>
                  {COMPARISON_COUNTRIES.map(({ scope }) => {
                    const v = isSkuMode
                      ? skuMetrics?.[scope]?.productionTransit || 0
                      : colorMetrics?.[scope]?.productionTransit || 0;
                    return (
                      <td key={scope} className="font-mono text-muted">
                        {nf(v)}
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td>{t('总库存', 'Total Inventory')}</td>
                  {COMPARISON_COUNTRIES.map(({ scope }) => {
                    const v = isSkuMode
                      ? skuMetrics?.[scope]?.totalInventory || 0
                      : colorMetrics?.[scope]?.totalInventory || 0;
                    return (
                      <td key={scope} className="font-mono font-bold">
                        {nf(v)}
                      </td>
                    );
                  })}
                </tr>

                {/* 分组 2: 动销速度 */}
                <tr className="spu-cmp-group-row">
                  <td colSpan={7}>{t('2. 动销速度与走势', '2. Sales Velocity & Trend')}</td>
                </tr>
                <tr>
                  <td>{t('30天销量', '30D Sales')}</td>
                  {COMPARISON_COUNTRIES.map(({ scope }) => {
                    const v = isSkuMode
                      ? skuMetrics?.[scope]?.sales30d || 0
                      : colorMetrics?.[scope]?.sales30d || 0;
                    return (
                      <td key={scope} className="font-mono">
                        {nf(v)}
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td>{t('7天销量', '7D Sales')}</td>
                  {COMPARISON_COUNTRIES.map(({ scope }) => {
                    const v = isSkuMode
                      ? skuMetrics?.[scope]?.sales7d || 0
                      : colorMetrics?.[scope]?.sales7d || 0;
                    return (
                      <td key={scope} className="font-mono">
                        {nf(v)}
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td>{t('日均销量', 'Daily Avg')}</td>
                  {COMPARISON_COUNTRIES.map(({ scope }) => {
                    const v = isSkuMode
                      ? skuMetrics?.[scope]?.dailySales || 0
                      : colorMetrics?.[scope]?.dailySales || 0;
                    return (
                      <td key={scope} className="font-mono">
                        {v.toFixed(1)}
                      </td>
                    );
                  })}
                </tr>

                {/* 分组 3: 供需风险与建议返单 */}
                <tr className="spu-cmp-group-row">
                  <td colSpan={7}>{t('3. 供需风险与建议返单', '3. Risk & Suggested Reorder')}</td>
                </tr>
                <tr>
                  <td>{t('可用库销比', 'Avail Stock/Sales')}</td>
                  {COMPARISON_COUNTRIES.map(({ scope }) => {
                    const v = isSkuMode
                      ? skuMetrics?.[scope]?.availableRatio || 0
                      : colorMetrics?.[scope]?.availableRatio || 0;
                    const isAlarm = v < 0.5 && scope !== 'summary';
                    return (
                      <td
                        key={scope}
                        className={`font-mono ${isAlarm ? 'text-alarm font-bold' : ''}`}
                      >
                        {v.toFixed(2)}
                      </td>
                    );
                  })}
                </tr>
                {isSkuMode && (
                  <tr>
                    <td>{t('断货预测日', 'Est. Stockout')}</td>
                    {COMPARISON_COUNTRIES.map(({ scope }) => {
                      const rawDate = skuMetrics?.[scope]?.stockoutDate || '-';
                      const displayDate = td(rawDate);
                      return (
                        <td
                          key={scope}
                          className="spu-cmp-date-cell font-mono"
                          title={tf('断货预测日: {date}', 'Est. Stockout: {date}', { date: displayDate })}
                        >
                          {displayDate}
                        </td>
                      );
                    })}
                  </tr>
                )}
                <tr>
                  <td>{t('建议返单量', 'Suggested Reorder')}</td>
                  {COMPARISON_COUNTRIES.map(({ scope }) => {
                    const v = isSkuMode
                      ? skuMetrics?.[scope]?.order || 0
                      : colorMetrics?.[scope]?.order || 0;
                    const hasOrder = v > 0;
                    return (
                      <td
                        key={scope}
                        className={`font-mono font-bold ${
                          hasOrder ? 'text-alarm' : 'text-muted'
                        }`}
                      >
                        {hasOrder ? `+${nf(v)}` : '0'}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* 模块 3：颜色 × 国家 定位矩阵 */}
        {allColors.length > 0 && (
          <div className="spu-cmp-card">
            <div className="spu-cmp-card-header">
              <span className="spu-cmp-card-title">
                {t('颜色 × 国家 定位矩阵', 'Color × Site Positioning Matrix')}
              </span>
              <span className="spu-cmp-card-hint font-mono">
                {t('点击切换颜色对比', 'Click color to compare')}
              </span>
            </div>

          <div className="spu-cmp-table-responsive">
            <table className="spu-cmp-matrix-table spu-cmp-color-matrix-table">
              <thead>
                <tr>
                  <th style={{ width: 110 }}>{t('颜色', 'Color')}</th>
                  {COMPARISON_COUNTRIES.map(({ scope, label, code }) => (
                    <th key={scope}>
                      {tc(label)}
                      <small className="spu-cmp-th-code">({code})</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {allColors.map((color) => {
                  const metrics = extractColorComparisonMetrics(color.skus);
                  const isCurrent = target.colorKey === color.key;
                  const cName = color.name === '默认颜色' ? t('默认颜色', 'Default Color') : td(color.name);

                  return (
                    <tr
                      key={color.key}
                      className={`spu-cmp-color-row ${isCurrent ? 'is-selected-color' : ''}`}
                    >
                      <td className="color-name-cell">
                        {color.image ? (
                          <div className="spu-cmp-color-mini-thumb">
                            <SpuCardImage
                              src={color.image}
                              alt={cName}
                              size="thumb"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        ) : (
                          <div className="spu-cmp-color-mini-thumb font-bold">
                            {cName.slice(0, 2)}
                          </div>
                        )}
                        <button
                          type="button"
                          className="color-switch-btn font-bold"
                          onClick={() => onSelectColor(color.key)}
                          title={tf('切换至 {color} 5国对比', 'Switch to {color} 5-site comparison', { color: cName })}
                        >
                          {cName}
                        </button>
                      </td>

                      {COMPARISON_COUNTRIES.map(({ scope, label }) => {
                        const m = metrics[scope];
                        return (
                          <td
                            key={scope}
                            className="pos-cell-interactive"
                            onClick={() => onSelectColor(color.key)}
                            title={tf('{color} 在 {country}: 定位 {pos}, 可用 {avail}件', '{color} in {country}: Tier {pos}, Avail {avail} pcs', {
                              color: cName,
                              country: tc(label),
                              pos: td(m.position),
                              avail: nf(m.available),
                            })}
                          >
                            <PositionBadge tier={m.position} mini />
                            <span className="cell-avail-sub font-mono">
                              {nf(m.available)}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </div>
        )}
      </div>
    </aside>
  );
}
