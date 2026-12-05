import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type SeriesType,
  type Time,
} from 'lightweight-charts';
import { useCommand } from '../../shared/api/useCommand.ts';
import type { Bar, Quote } from '../../shared/api/types.ts';
import { fmtPct, fmtPrice, signClass } from '../../shared/format.ts';
import { aggregate, sma, type Interval } from './indicators.ts';

type ChartKind = 'candle' | 'bar' | 'line' | 'area';
type WatchItem = { symbol: string; name: string; type: string; quote: Quote | null; spark: number[] };

const UP = '#26a69a';
const DOWN = '#ef5350';
const MA_COLORS = { sma20: '#f0b90b', sma50: '#5b9cf5', sma200: '#e05c5c' };
const RANGES: Array<{ label: string; bars: number }> = [
  { label: '1M', bars: 21 },
  { label: '3M', bars: 63 },
  { label: '6M', bars: 130 },
  { label: '1Y', bars: 260 },
];

type Legend = { o: number; h: number; l: number; c: number; v: number } | null;

/**
 * TradingView Lightweight Charts integration (open source, Apache-2.0) — the blueprint's
 * own chart choice. We only feed it stored daily bars; no synthetic candles.
 */
export function ChartWorkstation({
  symbol,
  onSymbol,
  watchlist,
  dark,
}: {
  symbol: string;
  onSymbol: (s: string) => void;
  watchlist: WatchItem[];
  dark: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const priceRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const volRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const maRefs = useRef<Record<string, ISeriesApi<'Line'> | null>>({});

  const [interval, setInterval] = useState<Interval>('D');
  const [themeDark, setThemeDark] = useState(dark);
  useEffect(() => setThemeDark(dark), [dark]);
  const [rangeBars, setRangeBars] = useState(260);
  const [kind, setKind] = useState<ChartKind>('candle');
  const [show, setShow] = useState({ sma20: true, sma50: true, sma200: false, volume: true });
  const [legend, setLegend] = useState<Legend>(null);
  const [search, setSearch] = useState('');
  const [priceLines, setPriceLines] = useState<Array<{ id: string; price: number }>>([]);
  const [tool, setTool] = useState<'cursor' | 'hline'>('cursor');

  const { data, error, loading } = useCommand<{ symbol: string; bars: Bar[] }>('markets.bars', { symbol, limit: 1000 }, [symbol]);
  const daily = data?.bars ?? [];
  const bars = useMemo(() => aggregate(daily, interval), [daily, interval]);
  const item = watchlist.find((w) => w.symbol === symbol);
  const quote = item?.quote ?? null;

  // Create the chart once; theme changes update options rather than recreating.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const chart = createChart(host, {
      width: host.clientWidth,
      height: 540,
      layout: {
        background: { color: themeDark ? '#131722' : '#ffffff' },
        textColor: themeDark ? '#d1d4dc' : '#131722',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: themeDark ? '#1f2430' : '#eef0f3' },
        horzLines: { color: themeDark ? '#1f2430' : '#eef0f3' },
      },
      rightPriceScale: { borderColor: themeDark ? '#2a2e39' : '#e0e3eb' },
      timeScale: { borderColor: themeDark ? '#2a2e39' : '#e0e3eb', rightOffset: 4, barSpacing: 7 },
      crosshair: { mode: 0 },
      localization: { locale: 'zh-CN' },
      autoSize: false,
    });
    chartRef.current = chart;

    const observer = new ResizeObserver(() => {
      if (host.clientWidth) chart.applyOptions({ width: host.clientWidth });
    });
    observer.observe(host);

    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      priceRef.current = null;
      volRef.current = null;
      maRefs.current = {};
    };
  }, [themeDark]);

  // (Re)build the price series when the chart type changes.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    if (priceRef.current) {
      chart.removeSeries(priceRef.current);
      priceRef.current = null;
    }
    const common = {
      priceLineVisible: true,
      lastValueVisible: true,
      priceFormat: { type: 'price' as const, precision: 2, minMove: 0.01 },
    };
    priceRef.current =
      kind === 'candle'
        ? chart.addSeries(CandlestickSeries, { ...common, upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN })
        : kind === 'bar'
          ? chart.addSeries(BarSeries, { ...common, upColor: UP, downColor: DOWN })
          : kind === 'line'
            ? chart.addSeries(LineSeries, { ...common, color: '#2962ff', lineWidth: 2 })
            : chart.addSeries(AreaSeries, {
                ...common,
                lineColor: '#2962ff',
                topColor: 'rgba(41,98,255,0.28)',
                bottomColor: 'rgba(41,98,255,0.02)',
              });
  }, [kind]);

  // Feed data + volume + moving averages whenever bars change.
  useEffect(() => {
    const chart = chartRef.current;
    const price = priceRef.current;
    if (!chart || !price) return;

    const time = (iso: string) => (iso.length >= 10 ? iso.slice(0, 10) : iso) as Time;
    if (kind === 'candle' || kind === 'bar') {
      price.setData(
        bars.map((b) => ({
          time: time(b.ts),
          open: b.open ?? b.close,
          high: b.high ?? b.close,
          low: b.low ?? b.close,
          close: b.close,
        })),
      );
    } else {
      price.setData(bars.map((b) => ({ time: time(b.ts), value: b.close })));
    }

    if (!volRef.current) {
      volRef.current = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: 'volume',
        color: themeDark ? 'rgba(38,166,154,0.4)' : 'rgba(8,153,129,0.28)',
      });
      chart.priceScale('volume').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    }
    volRef.current.applyOptions({ visible: show.volume });
    volRef.current.setData(
      bars.map((b) => ({ time: time(b.ts), value: b.volume ?? 0, color: b.close >= (b.open ?? b.close) ? 'rgba(38,166,154,0.45)' : 'rgba(239,83,80,0.45)' })),
    );

    const closes = bars.map((b) => b.close);
    for (const key of ['sma20', 'sma50', 'sma200'] as const) {
      const period = key === 'sma20' ? 20 : key === 'sma50' ? 50 : 200;
      if (!show[key]) {
        if (maRefs.current[key]) {
          chart.removeSeries(maRefs.current[key]!);
          maRefs.current[key] = null;
        }
        continue;
      }
      if (!maRefs.current[key]) {
        maRefs.current[key] = chart.addSeries(LineSeries, {
          color: MA_COLORS[key],
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
          crosshairMarkerVisible: false,
        });
      }
      const values = sma(closes, period);
      maRefs.current[key]!.setData(
        bars
          .map((b, i) => ({ time: time(b.ts), value: values[i] }))
          .filter((p): p is { time: Time; value: number } => p.value !== null),
      );
    }

    const visible = bars.slice(-rangeBars);
    if (visible.length) chart.timeScale().setVisibleRange({ from: time(visible[0].ts), to: time(visible[visible.length - 1].ts) });
  }, [bars, kind, rangeBars, show, themeDark]);

  // Persisted horizontal lines (price lines), per symbol.
  useEffect(() => {
    const price = priceRef.current;
    if (!price) return;
    const key = `wealthos.hlines.${symbol}`;
    try {
      const raw = localStorage.getItem(key);
      setPriceLines(raw ? (JSON.parse(raw) as Array<{ id: string; price: number }>) : []);
    } catch {
      setPriceLines([]);
    }
  }, [symbol, kind]);

  useEffect(() => {
    const price = priceRef.current;
    if (!price) return;
    price.priceLines().forEach((line) => price.removePriceLine(line));
    for (const line of priceLines) {
      price.createPriceLine({ price: line.price, color: '#f0b90b', lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '' });
    }
  }, [priceLines, kind]);

  // Crosshair legend.
  useEffect(() => {
    const chart = chartRef.current;
    const price = priceRef.current;
    if (!chart || !price) return;
    const handler = (param: Parameters<Parameters<IChartApi['subscribeCrosshairMove']>[0]>[0]) => {
      const bar = param.seriesData.get(price) as { open?: number; high?: number; low?: number; close?: number } | undefined;
      if (!bar || bar.close === undefined) {
        setLegend(null);
        return;
      }
      const timeKey = typeof param.time === 'string' ? param.time : '';
      const src = bars.find((b) => b.ts.slice(0, 10) === timeKey) ?? bars[bars.length - 1];
      setLegend({ o: bar.open ?? bar.close, h: bar.high ?? bar.close, l: bar.low ?? bar.close, c: bar.close, v: src?.volume ?? 0 });
    };
    chart.subscribeCrosshairMove(handler);
    return () => chart.unsubscribeCrosshairMove(handler);
  }, [bars]);

  // Click to add a horizontal line when the tool is active.
  const onHostClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (tool !== 'hline' || !priceRef.current) return;
    const y = event.nativeEvent.offsetY;
    const price = priceRef.current.coordinateToPrice(y);
    if (price === null) return;
    const next = [...priceLines, { id: `l-${Date.now()}`, price: Number(price) }];
    setPriceLines(next);
    localStorage.setItem(`wealthos.hlines.${symbol}`, JSON.stringify(next));
  };

  return (
    <div className="tv" data-theme={themeDark ? 'dark' : 'light'}>
      <div className="tv-head">
        <form
          className="tv-symbol"
          onSubmit={(e) => {
            e.preventDefault();
            const next = search.trim().toUpperCase();
            if (next) {
              onSymbol(next);
              setSearch('');
            }
          }}
        >
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={symbol} aria-label="切换标的" list="tv-symbols" />
          <datalist id="tv-symbols">
            {watchlist.map((w) => <option key={w.symbol} value={w.symbol}>{w.name}</option>)}
          </datalist>
        </form>
        <div className="tv-price">
          <span className="num" style={{ fontSize: 20 }}>{fmtPrice(quote?.price)}</span>
          <span className={`num ${signClass(quote?.changePct)}`}>{fmtPct(quote?.changePct)}</span>
          <span className="tv-muted">{quote?.source ?? '—'} · {quote?.freshness ?? '—'}</span>
        </div>
        <div className="tv-controls">
          <div className="tv-seg">
            {(['D', 'W', 'M'] as Interval[]).map((iv) => (
              <button key={iv} aria-pressed={interval === iv} onClick={() => setInterval(iv)}>{iv === 'D' ? '日' : iv === 'W' ? '周' : '月'}</button>
            ))}
          </div>
          <div className="tv-seg">
            {RANGES.map((r) => (
              <button key={r.label} aria-pressed={rangeBars === r.bars} onClick={() => setRangeBars(r.bars)}>{r.label}</button>
            ))}
          </div>
          <select className="tv-select" value={kind} onChange={(e) => setKind(e.target.value as ChartKind)} aria-label="图表类型">
            <option value="candle">蜡烛</option>
            <option value="bar">美国线</option>
            <option value="line">折线</option>
            <option value="area">面积</option>
          </select>
          <button className="tv-icon" onClick={() => setThemeDark((v) => !v)} title="切换图表主题" aria-label="切换图表主题">◐</button>
          <button
            className="tv-icon"
            title="全屏"
            aria-label="全屏"
            onClick={() => {
              const el = hostRef.current?.closest('.tv') as HTMLElement | null;
              if (!el) return;
              if (document.fullscreenElement) void document.exitFullscreen();
              else void el.requestFullscreen?.();
            }}
          >
            ⤢
          </button>
        </div>
      </div>

      <div className="tv-body">
        <div className="tv-tools" role="toolbar" aria-label="图表工具">
          <button aria-pressed={tool === 'cursor'} title="光标" onClick={() => setTool('cursor')}>✛</button>
          <button aria-pressed={tool === 'hline'} title="点击添加水平线" onClick={() => setTool('hline')}>―</button>
          <button
            title="清除水平线"
            onClick={() => {
              setPriceLines([]);
              localStorage.removeItem(`wealthos.hlines.${symbol}`);
            }}
          >
            ⌫
          </button>
          <div className="tv-tools-sep" />
          {(['sma20', 'sma50', 'sma200'] as const).map((k) => (
            <button key={k} aria-pressed={show[k]} onClick={() => setShow((s) => ({ ...s, [k]: !s[k] }))} style={{ color: show[k] ? MA_COLORS[k] : undefined }} title={`MA${k.slice(3)}`}>
              {k.slice(3)}
            </button>
          ))}
          <button aria-pressed={show.volume} onClick={() => setShow((s) => ({ ...s, volume: !s.volume }))} title="成交量">V</button>
        </div>

        <div className="tv-canvas">
          <div ref={hostRef} className="tv-host" onClick={onHostClick} style={{ cursor: tool === 'hline' ? 'crosshair' : 'default' }} />
          <div className="tv-legend">
            <span className="tv-legend-symbol">{symbol}</span>
            <span className="tv-muted">{interval === 'D' ? '1D' : interval === 'W' ? '1W' : '1M'}</span>
            {legend ? (
              <>
                <span>O <b className="num">{legend.o.toFixed(2)}</b></span>
                <span>H <b className="num">{legend.h.toFixed(2)}</b></span>
                <span>L <b className="num">{legend.l.toFixed(2)}</b></span>
                <span>C <b className="num">{legend.c.toFixed(2)}</b></span>
                <span className="tv-muted">Vol <b className="num">{Math.round(legend.v).toLocaleString('en-US')}</b></span>
              </>
            ) : null}
            {show.sma20 ? <span style={{ color: MA_COLORS.sma20 }}>MA20</span> : null}
            {show.sma50 ? <span style={{ color: MA_COLORS.sma50 }}>MA50</span> : null}
            {show.sma200 ? <span style={{ color: MA_COLORS.sma200 }}>MA200</span> : null}
          </div>
          {loading && !data ? <div className="tv-loading">载入日线…</div> : null}
          {error ? <div className="tv-loading">{error.message}</div> : null}
          {!loading && !error && bars.length === 0 ? <div className="tv-loading">没有历史数据：先运行一次行情同步。</div> : null}
        </div>
      </div>

      <div className="tv-foot">
        <span>滚轮缩放 · 拖动平移 · 水平线保存在本地</span>
        <span className="tv-muted">数据：{quote?.source ?? '—'} · 日线未复权 · {bars.length} 根</span>
      </div>
    </div>
  );
}
