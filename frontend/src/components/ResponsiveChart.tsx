import { useEffect, useRef } from 'react';
import ReactECharts from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

/** Charts also need to follow the content width when a sidebar changes without a window resize. */
export default function ResponsiveChart({ option, height }: { option: object; height: number }) {
  const host = useRef<HTMLDivElement>(null);
  const chart = useRef<ReactECharts>(null);
  useEffect(() => {
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width;
      if (width) chart.current?.getEchartsInstance()?.resize({ width });
    });
    if (host.current) observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={host} style={{ width: '100%', minWidth: 0 }}>
    <ReactECharts echarts={echarts} ref={chart} option={option} style={{ height, width: '100%' }} />
  </div>;
}
