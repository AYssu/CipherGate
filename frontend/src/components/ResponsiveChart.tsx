import { useEffect, useRef } from 'react';
import ReactECharts from 'echarts-for-react';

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
    <ReactECharts ref={chart} option={option} style={{ height, width: '100%' }} />
  </div>;
}
