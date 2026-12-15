import type { EChartsOption } from 'echarts';
import { useTheme } from '@/components/theme-provider';
import { useMemo } from 'react';
import { useGlassMode, useThemeStyle, type ThemeStyle } from './use-theme-style';

export interface DashboardChartPalette {
  themeStyle: ThemeStyle;
  isDark: boolean;
  glassMode: boolean;
  themeKey: string;
  colors: {
    available: string;
    transit: string;
    production: string;
    sales: string;
    risk: string;
  };
  statusColors: [string, string, string, string];
  ageColors: [string, string, string, string, string];
  matrixColors: {
    urgent: string;
    warning: string;
    safe: string;
    info: string;
    bgUrgent: string;
    bgWarning: string;
    bgSafe: string;
    bgInfo: string;
  };
  paceColors: {
    pace30d: string;
    pace7d: string;
  };
  shoeBarColor: string;
  /** V10 双轨模拟中的补货节奏轨线条色槽，严格区分于真实动销轨状态色 */
  rhythmTrack: string;
  textColor: string;
  textMuted: string;
  splitLineColor: string;
  lineColor: string;
  surfaceColor: string;
  borderColor: string;
}

/**
 * 规范化双体系配色方案：
 * 1. modern (现代 SaaS): 孟菲斯风格 (Memphis: #5ec9db, #fdc765, #f27d51, #6462cc)
 * 2. arc & classic: 莫兰迪风格 (Morandi: #869f82, #c6c6bc, #e3ddbd, #d3c2ba)
 */
const PALETTES: Record<ThemeStyle, { light: DashboardChartPalette['colors']; dark: DashboardChartPalette['colors'] }> = {
  modern: {
    light: {
      available: '#5ec9db', // 孟菲斯湖蓝 (可用库存)
      transit: '#fdc765',   // 孟菲斯暖阳黄 (海外在途)
      production: '#f27d51',// 孟菲斯珊瑚橙 (生产在途)
      sales: '#6462cc',     // 孟菲斯极光紫 (30d销量)
      risk: '#f27d51',      // 孟菲斯珊瑚橙红 (预警)
    },
    dark: {
      available: '#38bdf8', // 通透科技天蓝
      transit: '#fbbf24',   // 暖阳金黄
      production: '#fb7185',// 珊瑚粉橙
      sales: '#818cf8',     // 极光青紫
      risk: '#fb7185',      // 珊瑚粉橙
    },
  },
  arc: {
    light: {
      available: '#869f82', // 莫兰迪鼠尾草绿 (可用库存)
      transit: '#718c97',   // 莫兰迪莱茵灰蓝 (海外在途)
      production: '#d3c2ba',// 莫兰迪杏仁粉灰 (生产在途)
      sales: '#e3ddbd',     // 莫兰迪和纸米黄 (30d销量)
      risk: '#c96f5c',      // 莫兰迪陶土红 (预警)
    },
    dark: {
      available: '#869f82', // 莫兰迪柔绿
      transit: '#8ea3ad',   // 莫兰迪柔灰蓝
      production: '#cbb3a3',// 莫兰迪柔粉灰
      sales: '#dac396',     // 莫兰迪柔米黄
      risk: '#d88270',      // 莫兰迪柔陶红
    },
  },
  classic: {
    light: {
      available: '#718c97', // 经典莱茵灰蓝
      transit: '#819788',   // 经典鼠尾草绿
      production: '#ab8a76',// 经典麦金灰褐
      sales: '#d49a65',     // 经典暖木色
      risk: '#c96f5c',      // 经典珊瑚红
    },
    dark: {
      available: '#91acb6', // 亮灰蓝
      transit: '#98b3a0',   // 亮鼠尾草绿
      production: '#cbb3a3',// 亮粉灰
      sales: '#c7b27a',     // 亮麦金
      risk: '#d58b82',      // 亮珊瑚红
    },
  },
};

const STATUS_PALETTES: Record<ThemeStyle, { light: [string, string, string, string]; dark: [string, string, string, string] }> = {
  modern: {
    // 孟菲斯状态流：充足(湖蓝) -> 偏低(暖阳黄) -> 预警(珊瑚橙) -> 紧急(极光紫)
    light: ['#5ec9db', '#fdc765', '#f27d51', '#6462cc'],
    dark: ['#38bdf8', '#fbbf24', '#fb7185', '#818cf8'],
  },
  arc: {
    // 莫兰迪状态流：充足(鼠尾草绿) -> 偏低(和纸米黄) -> 预警(杏仁粉灰) -> 紧急(陶土红)
    light: ['#869f82', '#e3ddbd', '#d3c2ba', '#c96f5c'],
    dark: ['#869f82', '#dac396', '#cbb3a3', '#d88270'],
  },
  classic: {
    // 经典原版状态流保持既有灰蓝与麦金配色
    light: ['#718c97', '#aa9a73', '#d3c2ba', '#c96f5c'],
    dark: ['#91acb6', '#c7b27a', '#cbb3a3', '#d58b82'],
  },
};

const AGE_PALETTES: Record<ThemeStyle, { light: [string, string, string, string, string]; dark: [string, string, string, string, string] }> = {
  modern: {
    // 孟菲斯 5 梯队：≤30d(湖蓝) -> 31-60d(天蓝) -> 61-90d(暖阳黄) -> 91-180d(珊瑚橙) -> >180d(胭脂红)
    light: ['#5ec9db', '#38bdf8', '#fdc765', '#f27d51', '#e11d48'],
    dark: ['#38bdf8', '#60a5fa', '#fbbf24', '#fb7185', '#f43f5e'],
  },
  arc: {
    // 莫兰迪 5 梯队：≤30d(鼠尾草绿) -> 31-60d(浅灰绿) -> 61-90d(和纸米黄) -> 91-180d(杏仁粉灰) -> >180d(陶土红)
    light: ['#869f82', '#a2b99f', '#e3ddbd', '#d3c2ba', '#c96f5c'],
    dark: ['#869f82', '#9cb399', '#dac396', '#cbb3a3', '#d88270'],
  },
  classic: {
    // 经典 5 梯队：经典灰绿 -> 浅灰绿 -> 麦金 -> 灰褐 -> 珊瑚红
    light: ['#819788', '#98ac9e', '#aa9a73', '#ab8a76', '#c96f5c'],
    dark: ['#98b3a0', '#a8c2b0', '#c7b27a', '#cbb3a3', '#d58b82'],
  },
};

const MATRIX_PALETTES: Record<ThemeStyle, { light: DashboardChartPalette['matrixColors']; dark: DashboardChartPalette['matrixColors'] }> = {
  modern: {
    light: {
      urgent: '#ef4444',
      warning: '#f59e0b',
      safe: '#10b981',
      info: '#3b82f6',
      bgUrgent: 'rgba(239, 68, 68, 0.12)',
      bgWarning: 'rgba(245, 158, 11, 0.14)',
      bgSafe: 'rgba(16, 185, 129, 0.12)',
      bgInfo: 'rgba(59, 130, 246, 0.10)',
    },
    dark: {
      urgent: '#fb7185',
      warning: '#fbbf24',
      safe: '#34d399',
      info: '#60a5fa',
      bgUrgent: 'rgba(251, 113, 133, 0.14)',
      bgWarning: 'rgba(251, 191, 36, 0.10)',
      bgSafe: 'rgba(52, 211, 153, 0.10)',
      bgInfo: 'rgba(96, 165, 250, 0.08)',
    },
  },
  arc: {
    light: {
      urgent: '#c96f5c',
      warning: '#d98a32',
      safe: '#689f78',
      info: '#628796',
      bgUrgent: 'rgba(201, 111, 92, 0.12)',
      bgWarning: 'rgba(217, 138, 50, 0.12)',
      bgSafe: 'rgba(104, 159, 120, 0.12)',
      bgInfo: 'rgba(98, 135, 150, 0.10)',
    },
    dark: {
      urgent: '#d88270',
      warning: '#dac396',
      safe: '#8fb898',
      info: '#8ea3ad',
      bgUrgent: 'rgba(216, 130, 112, 0.14)',
      bgWarning: 'rgba(218, 195, 150, 0.10)',
      bgSafe: 'rgba(143, 184, 152, 0.10)',
      bgInfo: 'rgba(142, 163, 173, 0.08)',
    },
  },
  classic: {
    light: {
      urgent: '#c96f5c',
      warning: '#aa9a73',
      safe: '#6c967a',
      info: '#668b9a',
      bgUrgent: 'rgba(201, 111, 92, 0.12)',
      bgWarning: 'rgba(170, 154, 115, 0.14)',
      bgSafe: 'rgba(108, 150, 122, 0.12)',
      bgInfo: 'rgba(102, 139, 154, 0.10)',
    },
    dark: {
      urgent: '#d58b82',
      warning: '#c7b27a',
      safe: '#8cad96',
      info: '#88abbc',
      bgUrgent: 'rgba(213, 139, 130, 0.14)',
      bgWarning: 'rgba(199, 178, 122, 0.10)',
      bgSafe: 'rgba(140, 173, 150, 0.10)',
      bgInfo: 'rgba(136, 171, 188, 0.08)',
    },
  },
};

export function useDashboardPalette(): DashboardChartPalette {
  const { resolvedTheme } = useTheme();
  const { themeStyle } = useThemeStyle();
  const { glassMode } = useGlassMode();
  const isDark = resolvedTheme === 'dark';
  const mode = isDark ? 'dark' : 'light';
  const style = themeStyle || 'modern';

  return useMemo<DashboardChartPalette>(() => {
    const colors = PALETTES[style]?.[mode] || PALETTES.modern[mode];
    const statusColors = STATUS_PALETTES[style]?.[mode] || STATUS_PALETTES.modern[mode];
    const ageColors = AGE_PALETTES[style]?.[mode] || AGE_PALETTES.modern[mode];
    const matrixColors = MATRIX_PALETTES[style]?.[mode] || MATRIX_PALETTES.modern[mode];

    let textColor = '#0F172A';
    let textMuted = '#64748B';
    let splitLineColor = 'rgba(15, 23, 42, 0.06)';
    let lineColor = colors.sales;
    let surfaceColor = '#FFFFFF';
    let borderColor = 'rgba(15, 23, 42, 0.08)';
    let paceColors = { pace30d: 'rgba(100, 98, 204, 0.22)', pace7d: colors.sales };
    let shoeBarColor = colors.sales;
    let rhythmTrack = '#7c3aed';

    if (style === 'modern') {
      // 孟菲斯 SaaS 风格
      if (isDark) {
        textColor = '#F8FAFC';
        textMuted = '#94A3B8';
        splitLineColor = 'rgba(255, 255, 255, 0.07)';
        lineColor = '#818cf8';
        surfaceColor = '#151e34';
        borderColor = 'rgba(255, 255, 255, 0.09)';
        paceColors = { pace30d: 'rgba(129, 140, 248, 0.28)', pace7d: colors.sales };
        shoeBarColor = colors.sales;
        rhythmTrack = '#a78bfa';
      } else {
        textColor = '#0F172A';
        textMuted = '#64748B';
        splitLineColor = 'rgba(15, 23, 42, 0.06)';
        lineColor = '#6462cc';
        surfaceColor = '#FFFFFF';
        borderColor = 'rgba(15, 23, 42, 0.08)';
        paceColors = { pace30d: 'rgba(100, 98, 204, 0.22)', pace7d: colors.sales };
        shoeBarColor = colors.sales;
        rhythmTrack = '#7c3aed';
      }
    } else if (style === 'arc') {
      // 莫兰迪 ARC 终端风格
      if (isDark) {
        textColor = '#E6ECE9';
        textMuted = '#8FA39E';
        splitLineColor = 'rgba(255, 255, 255, 0.08)';
        lineColor = '#9cb399';
        surfaceColor = '#182022';
        borderColor = 'rgba(255, 255, 255, 0.1)';
        paceColors = { pace30d: 'rgba(223, 210, 203, 0.28)', pace7d: colors.available };
        shoeBarColor = colors.available;
        rhythmTrack = '#b3a3c7';
      } else {
        textColor = '#1A2A2E';
        textMuted = '#5C6E6D';
        splitLineColor = 'rgba(27, 43, 43, 0.1)';
        lineColor = '#869f82';
        surfaceColor = '#FFFFFF';
        borderColor = 'rgba(27, 43, 43, 0.12)';
        paceColors = { pace30d: 'rgba(211, 194, 186, 0.32)', pace7d: colors.available };
        shoeBarColor = colors.available;
        rhythmTrack = '#7b6d8d';
      }
    } else {
      // 莫兰迪经典原版风格
      if (isDark) {
        textColor = '#D2D9D7';
        textMuted = '#99A5A1';
        splitLineColor = 'rgba(228, 232, 231, 0.08)';
        lineColor = '#91acb6';
        surfaceColor = '#1B2021';
        borderColor = 'rgba(228, 232, 231, 0.14)';
        paceColors = { pace30d: 'rgba(223, 210, 203, 0.32)', pace7d: colors.available };
        shoeBarColor = colors.available;
        rhythmTrack = '#a995ba';
      } else {
        textColor = '#2D4143';
        textMuted = '#71807D';
        splitLineColor = 'rgba(45, 65, 67, 0.08)';
        lineColor = '#718c97';
        surfaceColor = '#FAF8F1';
        borderColor = 'rgba(45, 65, 67, 0.14)';
        paceColors = { pace30d: 'rgba(211, 194, 186, 0.35)', pace7d: colors.available };
        shoeBarColor = colors.available;
        rhythmTrack = '#6e5a7f';
      }
    }

    return {
      themeStyle: style,
      isDark,
      glassMode,
      themeKey: `${style}-${mode}-${glassMode ? 'glass' : 'solid'}`,
      colors,
      statusColors,
      ageColors,
      matrixColors,
      paceColors,
      shoeBarColor,
      rhythmTrack,
      textColor,
      textMuted,
      splitLineColor,
      lineColor,
      surfaceColor,
      borderColor,
    };
  }, [style, mode, isDark, glassMode]);
}

export const CHART_FONT_SANS =
  "'Inter', 'Noto Sans SC', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'PingFang SC', 'Microsoft YaHei', sans-serif";

export const CHART_FONT_MONO =
  "'Inter', 'Noto Sans SC', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'PingFang SC', 'Microsoft YaHei', monospace, sans-serif";

/**
 * 统一将标准无衬线黑体与 Tooltip 规范注入到 EChartsOption 中，
 * 彻底消除 Windows DirectWrite / Canvas 回退到中易宋体 (SimSun) 的问题。
 */
export function applyChartThemeDefaults(option: EChartsOption, palette?: DashboardChartPalette): EChartsOption {
  if (!option) return option;

  const patched: EChartsOption = { ...option };

  // 1. 注入根级别默认 textStyle，作为所有 Canvas 绘制文本的第一继承源
  patched.textStyle = {
    fontFamily: CHART_FONT_SANS,
    ...(patched.textStyle || {}),
  };

  // 2. 注入全局 Tooltip 字体与毛玻璃样式适配
  if (patched.tooltip) {
    const rawTooltip = Array.isArray(patched.tooltip) ? patched.tooltip[0] : patched.tooltip;
    const extraCss = rawTooltip.extraCssText || '';
    const fontCss = `font-family: ${CHART_FONT_SANS};`;
    let mergedExtraCss = extraCss.includes('font-family') ? extraCss : `${fontCss} ${extraCss}`.trim();

    let nextBackgroundColor = rawTooltip.backgroundColor;
    let nextBorderColor = rawTooltip.borderColor;
    if (palette?.glassMode) {
      nextBackgroundColor = palette.isDark
        ? 'rgba(19, 27, 46, 0.72)'
        : 'rgba(255, 255, 255, 0.62)';
      nextBorderColor = palette.isDark
        ? 'rgba(255, 255, 255, 0.14)'
        : 'rgba(15, 23, 42, 0.10)';
      const glassCss =
        '-webkit-backdrop-filter: var(--glass-popover-backdrop, blur(21px) saturate(2.05)); backdrop-filter: var(--glass-popover-backdrop, blur(21px) saturate(2.05)); box-shadow: var(--glass-popover-shadow, 0 18px 42px -12px rgba(15, 23, 42, 0.18));';
      if (!mergedExtraCss.includes('backdrop-filter')) {
        mergedExtraCss = `${mergedExtraCss} ${glassCss}`.trim();
      }
    }

    const mergedTooltip = {
      ...rawTooltip,
      backgroundColor: nextBackgroundColor,
      borderColor: nextBorderColor,
      className: rawTooltip.className ? `${rawTooltip.className} echarts-dashboard-tooltip` : 'echarts-dashboard-tooltip',
      textStyle: {
        fontFamily: CHART_FONT_SANS,
        ...(rawTooltip.textStyle || {}),
      },
      extraCssText: mergedExtraCss,
    };

    patched.tooltip = Array.isArray(patched.tooltip) ? [mergedTooltip] : mergedTooltip;
  }

  // 3. 补齐 xAxis 轴标签默认字体
  if (patched.xAxis) {
    const patchXAxisItem = (axis: any) => {
      if (!axis || typeof axis !== 'object') return axis;
      return {
        ...axis,
        axisLabel: {
          fontFamily: CHART_FONT_SANS,
          ...(axis.axisLabel || {}),
        },
        nameTextStyle: {
          fontFamily: CHART_FONT_SANS,
          ...(axis.nameTextStyle || {}),
        },
      };
    };
    patched.xAxis = Array.isArray(patched.xAxis) ? patched.xAxis.map(patchXAxisItem) : patchXAxisItem(patched.xAxis);
  }

  // 4. 补齐 yAxis 轴标签默认字体
  if (patched.yAxis) {
    const patchYAxisItem = (axis: any) => {
      if (!axis || typeof axis !== 'object') return axis;
      return {
        ...axis,
        axisLabel: {
          fontFamily: CHART_FONT_SANS,
          ...(axis.axisLabel || {}),
        },
        nameTextStyle: {
          fontFamily: CHART_FONT_SANS,
          ...(axis.nameTextStyle || {}),
        },
      };
    };
    patched.yAxis = Array.isArray(patched.yAxis) ? patched.yAxis.map(patchYAxisItem) : patchYAxisItem(patched.yAxis);
  }

  // 5. 补齐 legend 默认字体
  if (patched.legend) {
    const patchLegendItem = (legend: any) => {
      if (!legend || typeof legend !== 'object') return legend;
      return {
        ...legend,
        textStyle: {
          fontFamily: CHART_FONT_SANS,
          ...(legend.textStyle || {}),
        },
      };
    };
    patched.legend = Array.isArray(patched.legend) ? patched.legend.map(patchLegendItem) : patchLegendItem(patched.legend);
  }

  // 6. 补齐 title 默认字体
  if (patched.title) {
    const patchTitleItem = (title: any) => {
      if (!title || typeof title !== 'object') return title;
      return {
        ...title,
        textStyle: {
          fontFamily: CHART_FONT_SANS,
          ...(title.textStyle || {}),
        },
        subtextStyle: {
          fontFamily: CHART_FONT_SANS,
          ...(title.subtextStyle || {}),
        },
      };
    };
    patched.title = Array.isArray(patched.title) ? patched.title.map(patchTitleItem) : patchTitleItem(patched.title);
  }

  return patched;
}

export function useDashboardChartTheme(option: EChartsOption) {
  const palette = useDashboardPalette();
  const themeOption = useMemo(() => {
    return applyChartThemeDefaults(option, palette);
  }, [option, palette]);
  return { option: themeOption, themeKey: palette.themeKey };
}

