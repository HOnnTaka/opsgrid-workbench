import React, { forwardRef, useCallback, useImperativeHandle, useRef } from 'react';
import ReactECharts, { type EChartsReactProps } from 'echarts-for-react';
import type { ECharts } from 'echarts';
import { useEChartsAutoResize } from '../../hooks/use-echarts-auto-resize';

const HOST_LAYER_STYLE: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  minWidth: 0,
  minHeight: 0,
};

const INNER_CHART_STYLE: React.CSSProperties = {
  width: '100%',
  height: '100%',
  minWidth: 0,
  minHeight: 0,
};

/**
 * 全局统一智能图表容器：
 * 1. 显式设置 autoResize={false}，屏蔽内置 60ms 高频 size-sensor；
 * 2. 外层作为纯 CSS 尺寸测量盒，内层通过绝对定位隔离 ECharts 画布默认像素宽度，
 *    彻底阻止画布反向撑大 Grid 1fr / Flex 轨道导致偏右裁切或拉不满；
 * 3. 委托 useEChartsAutoResize 实施几何测量与保活切页自适应。
 */
export const DashboardECharts = forwardRef<ReactECharts, EChartsReactProps>((props, ref) => {
  const innerRef = useRef<ReactECharts | null>(null);
  const onChartReadyRef = useRef(props.onChartReady);
  onChartReadyRef.current = props.onChartReady;

  useImperativeHandle(ref, () => innerRef.current as ReactECharts, []);

  const { setContainerRef, forceResize } = useEChartsAutoResize(innerRef);

  const handleChartReady = useCallback(
    (instance: ECharts) => {
      try {
        forceResize(instance);
      } catch {
        // 忽略实例尚未就绪异常
      }

      requestAnimationFrame(() => {
        try {
          if (!instance.isDisposed?.()) {
            forceResize(instance);
          }
        } catch {
          // 忽略实例销毁异常
        }
      });

      onChartReadyRef.current?.(instance);
    },
    [forceResize],
  );

  return (
    <div
      ref={setContainerRef}
      style={{
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        position: 'relative',
        overflow: 'hidden',
        ...props.style,
      }}
      className={props.className}
    >
      <div style={HOST_LAYER_STYLE}>
        <ReactECharts
          {...props}
          style={INNER_CHART_STYLE}
          className=""
          ref={innerRef}
          autoResize={false}
          onChartReady={handleChartReady}
        />
      </div>
    </div>
  );
});

DashboardECharts.displayName = 'DashboardECharts';
export default DashboardECharts;
