import { useRef, useState, type ReactNode } from 'react';
import { fmtDay } from '../format.ts';

export function Badge({ children, tone }: { children: ReactNode; tone?: 'accent' | 'ok' | 'warn' | 'bad' }) {
  return <span className={`badge${tone ? ` ${tone}` : ''}`}>{children}</span>;
}

export function Kicker({ children }: { children: ReactNode }) {
  return <div className="kicker">{children}</div>;
}

export function Card({
  children,
  className = '',
  style,
}: {
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <section className={`card ${className}`} style={style}>
      {children}
    </section>
  );
}

export function CardHead({ title, meta }: { title: string; meta?: ReactNode }) {
  return (
    <header className="card-head">
      <span className="card-title">{title}</span>
      {meta ? <span className="meta">{meta}</span> : null}
    </header>
  );
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <svg width="46" height="34" viewBox="0 0 46 34" fill="none" aria-hidden="true" style={{ marginBottom: 6 }}>
        <rect x="1" y="6" width="44" height="27" rx="4" stroke="var(--line-strong)" strokeWidth="1.2" />
        <path d="M8 20h9M8 25h14" stroke="var(--faint)" strokeWidth="1.2" strokeLinecap="round" />
        <circle cx="33" cy="17" r="5.5" stroke="var(--faint)" strokeWidth="1.2" />
        <path d="M37 21l4 4" stroke="var(--faint)" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
      <p style={{ margin: '8px 0 4px', color: 'var(--ink-soft)' }}>{title}</p>
      {hint ? <p className="small" style={{ margin: 0 }}>{hint}</p> : null}
      {action ? <div style={{ marginTop: 14 }}>{action}</div> : null}
    </div>
  );
}

export function ErrorNote({ message, hint }: { message: string; hint?: string }) {
  return (
    <div className="err" role="alert">
      <strong>{message}</strong>
      {hint ? <div className="tiny muted" style={{ marginTop: 2 }}>{hint}</div> : null}
    </div>
  );
}

export function Skeleton({ height = 14, width = '100%' }: { height?: number; width?: number | string }) {
  return <div className="skeleton" style={{ height, width }} aria-hidden />;
}

export function Loading({ lines = 3 }: { lines?: number }) {
  return (
    <div className="stack" style={{ padding: 4 }}>
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} height={12} width={i === lines - 1 ? '60%' : '100%'} />
      ))}
    </div>
  );
}

/** Minimal sparkline: no axes, honest scale, sign-colored. */
export function Sparkline({ values, width = 96, height = 26 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return <span className="faint tiny">无数据</span>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = width / (values.length - 1);
  const points = values.map((v, i) => `${(i * step).toFixed(2)},${(height - ((v - min) / span) * (height - 2) - 1).toFixed(2)}`);
  const rising = values[values.length - 1] >= values[0];
  return (
    <svg className="spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="价格走势迷你图">
      <polyline
        points={points.join(' ')}
        fill="none"
        stroke={rising ? 'var(--positive)' : 'var(--negative)'}
        strokeWidth="1.25"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export type SeriesPoint = { ts: string; close: number };

/** Area chart with a precise cursor readout; currency/units live in the caption, not the chart. */
export function PriceChart({
  points,
  height = 300,
  label,
}: {
  points: SeriesPoint[];
  height?: number;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ index: number; x: number; y: number } | null>(null);

  if (points.length < 2) {
    return <Empty title="没有足够的历史数据" hint="运行一次行情同步以获取日线。" />;
  }
  const width = 900;
  const padL = 8;
  const padR = 8;
  const padT = 12;
  const padB = 22;
  const closes = points.map((p) => p.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const span = max - min || 1;
  const x = (i: number) => padL + (i / (points.length - 1)) * (width - padL - padR);
  const y = (v: number) => padT + (1 - (v - min) / span) * (height - padT - padB);
  const line = points.map((p, i) => `${x(i).toFixed(2)},${y(p.close).toFixed(2)}`).join(' ');
  const area = `${padL},${height - padB} ${line} ${width - padR},${height - padB}`;
  const first = points[0].close;
  const last = points[points.length - 1].close;
  const rising = last >= first;
  const stroke = rising ? 'var(--positive)' : 'var(--negative)';
  const ticks = [0, 0.5, 1].map((f) => min + span * f);

  const onMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - box.left) / box.width;
    const index = Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1))));
    setHover({ index, x: x(index), y: y(points[index].close) });
  };

  return (
    <div className="chart-shell" ref={ref}>
      <svg
        className="chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={label ?? '价格历史'}
        preserveAspectRatio="none"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.14" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {ticks.map((t, i) => (
          <line key={i} x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" strokeDasharray={i === 1 ? '2 4' : ''} />
        ))}
        <polygon points={area} fill="url(#areaFill)" />
        <polyline points={line} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinejoin="round" />
        {hover ? (
          <g pointerEvents="none">
            <line x1={hover.x} x2={hover.x} y1={padT} y2={height - padB} stroke="var(--faint)" strokeWidth="1" strokeDasharray="3 3" />
            <circle cx={hover.x} cy={hover.y} r="3.5" fill={stroke} stroke="var(--surface)" strokeWidth="1.5" />
          </g>
        ) : null}
      </svg>
      {hover ? (
        <div
          className="chart-tip"
          style={{
            left: `${(hover.x / width) * 100}%`,
            top: `${(hover.y / height) * 100}%`,
          }}
        >
          {fmtDay(points[hover.index].ts)} · {points[hover.index].close.toFixed(2)}
        </div>
      ) : null}
      <div className="row tiny faint" style={{ justifyContent: 'space-between', marginTop: 6 }}>
        <span>{fmtDay(points[0].ts)}</span>
        <span className="num">
          {min.toFixed(2)} – {max.toFixed(2)}
        </span>
        <span>{fmtDay(points[points.length - 1].ts)}</span>
      </div>
    </div>
  );
}

export type Candle = { ts: string; open?: number; high?: number; low?: number; close: number; volume?: number };

/** Candlestick + volume view; falls back to a line when OHLC is missing. */
export function CandleChart({ bars, height = 320, label }: { bars: Candle[]; height?: number; label?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  if (bars.length < 2) return <Empty title="没有足够的历史数据" hint="运行一次行情同步以获取日线。" />;

  const width = 900;
  const padL = 8;
  const padR = 8;
  const padT = 10;
  const priceH = height - 86;
  const volTop = priceH + 22;
  const volH = height - volTop - 10;
  const highs = bars.map((b) => b.high ?? b.close);
  const lows = bars.map((b) => b.low ?? b.close);
  const max = Math.max(...highs);
  const min = Math.min(...lows);
  const span = max - min || 1;
  const maxVol = Math.max(...bars.map((b) => b.volume ?? 0), 1);
  const slot = (width - padL - padR) / bars.length;
  const bodyW = Math.max(1.5, Math.min(9, slot * 0.62));
  const y = (v: number) => padT + (1 - (v - min) / span) * (priceH - padT);

  const onMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - box.left) / box.width;
    const idx = Math.max(0, Math.min(bars.length - 1, Math.floor(ratio * bars.length)));
    setHover(idx);
  };

  const hovered = hover !== null ? bars[hover] : null;

  return (
    <div className="chart-shell">
      <svg
        className="chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={label ?? 'K 线图'}
        preserveAspectRatio="none"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        {[0, 0.5, 1].map((f, i) => (
          <line key={i} x1={padL} x2={width - padR} y1={y(min + span * f)} y2={y(min + span * f)} stroke="var(--line)" strokeDasharray={i === 1 ? '2 4' : ''} />
        ))}
        {bars.map((b, i) => {
          const cx = padL + slot * i + slot / 2;
          const open = b.open ?? b.close;
          const high = b.high ?? Math.max(open, b.close);
          const low = b.low ?? Math.min(open, b.close);
          const rising = b.close >= open;
          const color = rising ? 'var(--positive)' : 'var(--negative)';
          const top = y(Math.max(open, b.close));
          const bottom = y(Math.min(open, b.close));
          return (
            <g key={b.ts}>
              <line x1={cx} x2={cx} y1={y(high)} y2={y(low)} stroke={color} strokeWidth="1" />
              <rect x={cx - bodyW / 2} y={top} width={bodyW} height={Math.max(1, bottom - top)} fill={color} opacity={rising ? 0.95 : 0.9} />
              {b.volume ? (
                <rect
                  x={cx - bodyW / 2}
                  y={volTop + (1 - b.volume / maxVol) * volH}
                  width={bodyW}
                  height={Math.max(1, (b.volume / maxVol) * volH)}
                  fill={color}
                  opacity="0.28"
                />
              ) : null}
            </g>
          );
        })}
        {hover !== null ? (
          <line
            x1={padL + slot * hover + slot / 2}
            x2={padL + slot * hover + slot / 2}
            y1={padT}
            y2={height - 10}
            stroke="var(--faint)"
            strokeDasharray="3 3"
          />
        ) : null}
      </svg>
      {hovered ? (
        <div className="chart-tip" style={{ left: '50%', top: 0 }}>
          {fmtDay(hovered.ts)} · O {hovered.open?.toFixed(2) ?? '—'} H {hovered.high?.toFixed(2) ?? '—'} L {hovered.low?.toFixed(2) ?? '—'} C {hovered.close.toFixed(2)}
        </div>
      ) : null}
      <div className="row tiny faint" style={{ justifyContent: 'space-between', marginTop: 4 }}>
        <span>{fmtDay(bars[0].ts)}</span>
        <span className="num">{min.toFixed(2)} – {max.toFixed(2)} · 成交量在下</span>
        <span>{fmtDay(bars[bars.length - 1].ts)}</span>
      </div>
    </div>
  );
}

/** Compact bar chart for statement series (periods run right-to-left like the tables). */
export function MiniBars({
  values,
  labels,
  height = 120,
  format = (v: number) => v.toLocaleString('en-US'),
}: {
  values: Array<number | null>;
  labels: string[];
  height?: number;
  format?: (v: number) => string;
}) {
  const max = Math.max(...values.map((v) => v ?? 0), 1);
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height }}>
        {values.map((v, i) => (
          <div key={labels[i] ?? i} style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 4 }}>
            <span className="tiny num faint">{v === null ? '—' : format(v)}</span>
            <div
              title={`${labels[i]}: ${v === null ? '—' : format(v)}`}
              style={{
                width: '100%',
                height: v === null ? 2 : Math.max(2, (v / max) * (height - 24)),
                background: v === null ? 'var(--line)' : 'var(--ink)',
                opacity: v === null ? 1 : 0.82,
                borderRadius: '2px 2px 0 0',
              }}
            />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        {labels.map((l) => (
          <span key={l} className="tiny faint" style={{ flex: 1, textAlign: 'center' }}>{l}</span>
        ))}
      </div>
    </div>
  );
}

/** Compact line chart for ratios (percent). */
export function MiniLine({ values, labels, height = 110, suffix = '%' }: { values: Array<number | null>; labels: string[]; height?: number; suffix?: string }) {
  const points = values.map((v, i) => ({ v, i })).filter((p) => p.v !== null) as Array<{ v: number; i: number }>;
  if (points.length < 2) return <Empty title="数据不足以绘制趋势" hint="至少需要两个期间。" />;
  const min = Math.min(...points.map((p) => p.v));
  const max = Math.max(...points.map((p) => p.v));
  const span = max - min || 1;
  const w = 300;
  const x = (i: number) => 6 + (i / Math.max(values.length - 1, 1)) * (w - 12);
  const y = (v: number) => 8 + (1 - (v - min) / span) * (height - 34);
  const line = points.map((p) => `${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${height}`} style={{ width: '100%', height }} role="img" aria-label="比率趋势">
        {[0, 0.5, 1].map((f, idx) => (
          <line key={idx} x1="6" x2={w - 6} y1={y(min + span * f)} y2={y(min + span * f)} stroke="var(--line)" strokeDasharray={idx === 1 ? '2 4' : ''} />
        ))}
        <polyline points={line} fill="none" stroke="var(--accent)" strokeWidth="1.6" strokeLinejoin="round" />
        {points.map((p) => (
          <g key={p.i}>
            <circle cx={x(p.i)} cy={y(p.v)} r="2.6" fill="var(--accent)" />
            <text x={x(p.i)} y={y(p.v) - 7} textAnchor="middle" fontSize="8" fill="var(--muted)">{`${p.v.toFixed(1)}${suffix}`}</text>
          </g>
        ))}
      </svg>
      <div className="row tiny faint" style={{ justifyContent: 'space-between' }}>
        {labels.map((l) => <span key={l}>{l}</span>)}
      </div>
    </div>
  );
}
