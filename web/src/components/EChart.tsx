import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';

/**
 * Thin React wrapper around ECharts.
 * Options are *merged* on update, so data changes animate in place (morphing)
 * instead of tearing the chart down — that's where the "alive" feel comes from.
 */
export function EChart({ option, height = 220, className, onEvents }: {
  option: object;
  height?: number | string;
  className?: string;
  onEvents?: Record<string, (params: unknown) => void>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current);
    chartRef.current = chart;
    const ro = new ResizeObserver(() => chart.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setOption(option as echarts.EChartsCoreOption, { notMerge: false, lazyUpdate: true });
    if (onEvents) {
      for (const [ev, fn] of Object.entries(onEvents)) {
        chart.off(ev);
        chart.on(ev, fn);
      }
    }
  }, [option, onEvents]);

  return <div ref={ref} className={className} style={{ height, width: '100%' }} />;
}
