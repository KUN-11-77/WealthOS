import { useEffect, useState } from 'react';

/** Split-flap clock: the shipped brand's black/gold, used as a quiet time signal. */
export function FlipClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');

  return (
    <div className="flipclock" aria-label={`本地时间 ${hh}:${mm}:${ss}`}>
      <div className="flip-row">
        <FlipPair value={hh} />
        <span className="flip-colon">:</span>
        <FlipPair value={mm} />
      </div>
      <div className="flip-meta">
        <span>{ss}</span>
        <span>{now.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}</span>
      </div>
    </div>
  );
}

function FlipPair({ value }: { value: string }) {
  return (
    <span className="flip-pair">
      {value.split('').map((d, i) => (
        <span key={`${i}-${d}`} className="flip-card">
          <span className="flip-half top">{d}</span>
          <span className="flip-half bottom">{d}</span>
          <span className="flip-hinge" />
        </span>
      ))}
    </span>
  );
}
