import type { ReactNode } from 'react';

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
      <div className="glyph" aria-hidden>
        ◌
      </div>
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

/** Area chart with crosshair readout; currency/units live in the caption, not the chart. */
export function PriceChart({
  points,
  height = 300,
  label,
}: {
  points: SeriesPoint[];
  height?: number;
  label?: string;
}) {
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

  return (
    <div>
      <svg className="chart-svg" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label ?? '价格历史'} preserveAspectRatio="none">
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
      </svg>
      <div className="row tiny faint" style={{ justifyContent: 'space-between', marginTop: 6 }}>
        <span>{new Date(points[0].ts).toLocaleDateString('zh-CN')}</span>
        <span className="num">
          {min.toFixed(2)} – {max.toFixed(2)}
        </span>
        <span>{new Date(points[points.length - 1].ts).toLocaleDateString('zh-CN')}</span>
      </div>
    </div>
  );
}
