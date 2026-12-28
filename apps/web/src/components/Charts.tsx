import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { useAppStore } from '../stores/appStore';

export function TrafficAreaChart({
  series,
  height = 220,
}: {
  series: { timestamp: string; rx_rate_bps: number; tx_rate_bps: number }[];
  height?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const theme = useAppStore((s) => s.theme);

  useEffect(() => {
    if (!ref.current) return;
    const isLight =
      theme === 'light' ||
      (theme === 'system' && window.matchMedia('(prefers-color-scheme: light)').matches);
    const chart = echarts.init(ref.current);
    const labels = series.map((s) => new Date(s.timestamp).toLocaleTimeString());
    const rx = series.map((s) => Number((s.rx_rate_bps / 8192).toFixed(2))); // KB/s
    const tx = series.map((s) => Number((s.tx_rate_bps / 8192).toFixed(2)));

    chart.setOption({
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: isLight ? '#ffffff' : '#101923',
        borderColor: isLight ? '#cbd7e5' : '#223243',
        textStyle: { color: isLight ? '#0e1a2a' : '#e7eff7', fontFamily: 'JetBrains Mono', fontSize: 11 },
      },
      legend: {
        right: 8,
        top: 0,
        textStyle: { color: isLight ? '#4b6078' : '#8fa3b8', fontSize: 10, fontFamily: 'JetBrains Mono' },
      },
      grid: { left: 48, right: 16, top: 30, bottom: 26 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: isLight ? '#cbd7e5' : '#223243' } },
        axisLabel: { color: isLight ? '#4b6078' : '#8fa3b8', fontSize: 10, fontFamily: 'JetBrains Mono' },
      },
      yAxis: {
        type: 'value',
        name: 'KB/s',
        nameTextStyle: { color: isLight ? '#4b6078' : '#8fa3b8', fontSize: 10 },
        splitLine: { lineStyle: { color: isLight ? 'rgba(14,26,42,0.06)' : 'rgba(57,216,237,0.07)' } },
        axisLabel: { color: isLight ? '#4b6078' : '#8fa3b8', fontSize: 10, fontFamily: 'JetBrains Mono' },
      },
      series: [
        {
          name: 'Download (RX)',
          type: 'line',
          smooth: true,
          showSymbol: false,
          data: rx,
          lineStyle: { color: isLight ? '#0A899D' : '#39D8ED', width: 2 },
          itemStyle: { color: isLight ? '#0A899D' : '#39D8ED' },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: isLight ? 'rgba(10,137,157,0.28)' : 'rgba(57,216,237,0.28)' },
              { offset: 1, color: 'rgba(57,216,237,0.01)' },
            ]),
          },
        },
        {
          name: 'Upload (TX)',
          type: 'line',
          smooth: true,
          showSymbol: false,
          data: tx,
          lineStyle: { color: isLight ? '#2860D4' : '#568CFF', width: 2 },
          itemStyle: { color: isLight ? '#2860D4' : '#568CFF' },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: isLight ? 'rgba(40,96,212,0.22)' : 'rgba(86,140,255,0.22)' },
              { offset: 1, color: 'rgba(86,140,255,0.01)' },
            ]),
          },
        },
      ],
    });

    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      chart.dispose();
    };
  }, [series, theme]);

  return <div ref={ref} style={{ width: '100%', height }} />;
}

export function BarDistributionChart({
  items,
  height = 220,
  color = '#39D8ED',
}: {
  items: { name: string; value: number }[];
  height?: number;
  color?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const theme = useAppStore((s) => s.theme);

  useEffect(() => {
    if (!ref.current) return;
    const isLight = theme === 'light';
    const chart = echarts.init(ref.current);
    chart.setOption({
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        backgroundColor: isLight ? '#fff' : '#101923',
        borderColor: isLight ? '#cbd7e5' : '#223243',
        textStyle: { color: isLight ? '#0e1a2a' : '#e7eff7', fontFamily: 'JetBrains Mono', fontSize: 11 },
      },
      grid: { left: 10, right: 20, top: 14, bottom: 20, containLabel: true },
      xAxis: {
        type: 'value',
        splitNumber: 3,
        splitLine: { lineStyle: { color: isLight ? 'rgba(14,26,42,0.06)' : 'rgba(57,216,237,0.07)' } },
        axisLabel: {
          color: isLight ? '#4b6078' : '#8fa3b8',
          fontSize: 10,
          fontFamily: 'JetBrains Mono',
          formatter: (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : String(v)),
        },
      },
      yAxis: {
        type: 'category',
        data: items.map((i) => i.name).reverse(),
        axisLine: { lineStyle: { color: isLight ? '#cbd7e5' : '#223243' } },
        axisLabel: { color: isLight ? '#0e1a2a' : '#e7eff7', fontSize: 10, fontFamily: 'JetBrains Mono' },
      },
      series: [
        {
          type: 'bar',
          data: items.map((i) => i.value).reverse(),
          barMaxWidth: 18,
          itemStyle: { color, borderRadius: [0, 6, 6, 0] },
        },
      ],
    });
    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      chart.dispose();
    };
  }, [items, color, theme]);

  return <div ref={ref} style={{ width: '100%', height }} />;
}

export function RadarFingerprintChart({
  metrics,
  height = 240,
}: {
  metrics: { axis: string; value: number; raw: number }[];
  height?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const theme = useAppStore((s) => s.theme);

  useEffect(() => {
    if (!ref.current) return;
    const isLight = theme === 'light';
    const chart = echarts.init(ref.current);
    chart.setOption({
      backgroundColor: 'transparent',
      tooltip: { trigger: 'item' },
      radar: {
        indicator: metrics.map((m) => ({ name: m.axis, max: 100 })),
        radius: '64%',
        splitArea: { areaStyle: { color: ['rgba(57,216,237,0.03)', 'rgba(86,140,255,0.02)'] } },
        axisLine: { lineStyle: { color: isLight ? '#cbd7e5' : '#223243' } },
        splitLine: { lineStyle: { color: isLight ? '#cbd7e5' : '#223243' } },
        axisName: { color: isLight ? '#4b6078' : '#8fa3b8', fontSize: 10, fontFamily: 'JetBrains Mono' },
      },
      series: [
        {
          type: 'radar',
          data: [
            {
              value: metrics.map((m) => m.value),
              name: 'Observed Fingerprint',
              lineStyle: { color: isLight ? '#0A899D' : '#39D8ED', width: 2 },
              itemStyle: { color: isLight ? '#0A899D' : '#39D8ED' },
              areaStyle: { color: 'rgba(57,216,237,0.22)' },
            },
          ],
        },
      ],
    });
    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      chart.dispose();
    };
  }, [metrics, theme]);

  return <div ref={ref} style={{ width: '100%', height }} />;
}

export function DonutChart({
  items,
  height = 220,
}: {
  items: { name: string; value: number }[];
  height?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const theme = useAppStore((s) => s.theme);

  useEffect(() => {
    if (!ref.current) return;
    const isLight = theme === 'light';
    const chart = echarts.init(ref.current);
    chart.setOption({
      backgroundColor: 'transparent',
      color: ['#38DCF2', '#5B8FFF', '#42E8A3', '#F7BE63', '#9D7DFF', '#FF5F7E'],
      tooltip: {
        trigger: 'item',
        backgroundColor: isLight ? '#fff' : '#0c131d',
        borderColor: isLight ? '#cbd7e5' : '#223243',
        textStyle: { color: isLight ? '#0e1a2a' : '#edf4fb', fontFamily: 'JetBrains Mono', fontSize: 11 },
      },
      legend: {
        bottom: 0,
        textStyle: { color: isLight ? '#435a74' : '#93a9bf', fontSize: 10, fontFamily: 'JetBrains Mono' },
      },
      series: [
        {
          type: 'pie',
          radius: ['52%', '76%'],
          center: ['50%', '44%'],
          avoidLabelOverlap: true,
          itemStyle: { borderRadius: 6, borderColor: isLight ? '#fff' : '#0c131d', borderWidth: 2 },
          label: { show: false },
          data: items,
        },
      ],
    });
    const onResize = () => chart.resize();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      chart.dispose();
    };
  }, [items, theme]);

  return <div ref={ref} style={{ width: '100%', height }} />;
}
