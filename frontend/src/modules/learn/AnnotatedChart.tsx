import { useEffect, useRef } from 'react';
import { CandlestickSeries, HistogramSeries, createChart, createSeriesMarkers } from 'lightweight-charts';
import { useCommand } from '../../shared/api/useCommand.ts';

type Bar = { ts: string; open: number; high: number; low: number; close: number; volume: number };
type Annotation = { time: string; price: number; label: string };

export function AnnotatedChart({ symbol, annotations, height = 320 }: { symbol: string; annotations: Annotation[]; height?: number }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const { data } = useCommand<{ bars: Bar[] }>('markets.bars', { symbol, limit: 200 }, [symbol]);

  useEffect(() => {
    if (!ref.current || !data?.bars.length) return;
    const chart = createChart(ref.current, {
      height,
      layout: { background: { color: 'transparent' }, textColor: '#7a7468', fontFamily: 'Georgia, serif' },
      grid: { vertLines: { color: '#e7e1d4' }, horzLines: { color: '#e7e1d4' } },
      rightPriceScale: { borderColor: '#d9d2c3' },
      timeScale: { borderColor: '#d9d2c3' },
      crosshair: { mode: 0 },
    });
    const candles = chart.addSeries(CandlestickSeries, { upColor: '#3f6b4f', downColor: '#a4463a', borderVisible: false, wickUpColor: '#3f6b4f', wickDownColor: '#a4463a' });
    candles.setData(data.bars.map((b) => ({ time: b.ts.slice(0, 10), open: b.open, high: b.high, low: b.low, close: b.close })));
    const vol = chart.addSeries(HistogramSeries, { priceScaleId: 'vol', color: '#d8cfbc', priceFormat: { type: 'volume' } });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    vol.setData(data.bars.map((b) => ({ time: b.ts.slice(0, 10), value: b.volume })));
    const valid = annotations.filter((a) => data.bars.some((b) => b.ts.slice(0, 10) === a.time.slice(0, 10)));
    createSeriesMarkers(candles, valid.map((a) => ({ time: a.time.slice(0, 10), position: 'aboveBar', color: '#8a6a1f', shape: 'circle', text: a.label })));
    chart.timeScale().fitContent();
    return () => chart.remove();
  }, [data, annotations, height]);

  if (!data?.bars.length) return null;
  return <div className="annotated-chart" ref={ref} />;
}
