import React, { useEffect, useRef } from 'react';

/** Minimal ECharts wrapper (echarts is loaded on demand so other pages do not pay for it). */
export const EChart = ({ option, height = 280 }: { option: any; height?: number | string }) => {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<any>(null);
  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | null = null;
    import('echarts').then((echarts) => {
      if (disposed || !ref.current) return;
      chart.current = echarts.init(ref.current);
      chart.current.setOption(option, true);
      observer = new ResizeObserver(() => chart.current?.resize());
      observer.observe(ref.current);
    });
    return () => { disposed = true; observer?.disconnect(); chart.current?.dispose(); chart.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { chart.current?.setOption(option, true); }, [option]);
  return <div ref={ref} style={{ width: '100%', height }} />;
};

/** Palette close to the baseline workbench charts. */
export const CHART_COLORS = ['#783887', '#00C261', '#3370FF', '#14C9C9', '#FFA200', '#F76964', '#811FA3', '#FFA1FF', '#AA4FBF', '#9C6ADE'];

/** Grouped bar chart: one series per item, x = categories. */
export const barOption = (categories: string[], series: { name: string; data: number[]; color?: string }[], stacked = false) => ({
  color: CHART_COLORS,
  tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
  legend: { bottom: 0, icon: 'circle', itemWidth: 8, itemHeight: 8, textStyle: { color: '#646466' } },
  grid: { left: 40, right: 16, top: 24, bottom: 48 },
  dataZoom: categories.length > 8 ? [{ type: 'inside', startValue: 0, endValue: 7 }] : [],
  xAxis: { type: 'category', data: categories, axisLabel: { color: '#646466', interval: 0, width: 90, overflow: 'truncate' }, axisLine: { lineStyle: { color: '#EDEDF1' } } },
  yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: '#EDEDF1', type: 'dashed' } }, axisLabel: { color: '#959598' } },
  series: series.map((s) => ({
    name: s.name, type: 'bar', data: s.data, barMaxWidth: 16, stack: stacked ? 'total' : undefined,
    itemStyle: { borderRadius: stacked ? 0 : [2, 2, 0, 0], color: s.color },
  })),
});

/** Donut with the total in the middle. */
export const pieOption = (title: string, total: number, items: { name: string; value: number; color?: string }[]) => ({
  tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
  title: { text: String(total), subtext: title, left: 'center', top: '36%', textStyle: { fontSize: 18, fontWeight: 500 }, subtextStyle: { color: '#959598' } },
  series: [{
    type: 'pie', radius: ['62%', '80%'], center: ['50%', '50%'], avoidLabelOverlap: true, label: { show: false },
    data: items.map((i) => ({ name: i.name, value: i.value, itemStyle: i.color ? { color: i.color } : undefined })),
  }],
  color: CHART_COLORS,
});
