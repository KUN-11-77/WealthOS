import { useEffect, useRef, useState } from 'react';

/**
 * Refresh control with unambiguous feedback:
 *  - shows a spinner while the local data reload runs (minimum visible duration so a
 *    fast local read never looks like "nothing happened");
 *  - on completion shows "✓ 已更新 HH:MM:SS" next to the button and keeps it visible;
 *  - announces the state via aria-live.
 */
export function RefreshButton({
  busy,
  onClick,
  label = '刷新',
  lastUpdated,
}: {
  busy: boolean;
  onClick: () => void;
  label?: string;
  lastUpdated?: string | null;
}) {
  const [phase, setPhase] = useState<'idle' | 'working' | 'done'>('idle');
  const [stamp, setStamp] = useState<string | null>(lastUpdated ?? null);
  const startedAt = useRef(0);
  const timers = useRef<number[]>([]);
  const sawBusy = useRef(false);

  useEffect(() => {
    if (busy) sawBusy.current = true;
  }, [busy]);

  useEffect(() => {
    return () => timers.current.forEach((t) => window.clearTimeout(t));
  }, []);

  const finish = () => {
    setPhase('done');
    setStamp(new Date().toLocaleTimeString('zh-CN', { hour12: false }));
    timers.current.push(window.setTimeout(() => setPhase('idle'), 6000));
  };

  useEffect(() => {
    if (phase !== 'working') return;
    if (busy) return;
    const elapsed = Date.now() - startedAt.current;
    if (!sawBusy.current && elapsed < 700) return; // give the request a beat to start
    const wait = Math.max(0, 700 - elapsed);
    const t = window.setTimeout(finish, wait);
    timers.current.push(t);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, phase]);

  // Safety valve: never leave the user staring at a spinner if a reload never flips busy.
  useEffect(() => {
    if (phase !== 'working') return;
    const t = window.setTimeout(finish, 12_000);
    timers.current.push(t);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const handle = () => {
    startedAt.current = Date.now();
    sawBusy.current = false;
    setPhase('working');
    onClick();
  };

  return (
    <span className="refresh">
      <button className="btn" onClick={handle} disabled={phase === 'working'} aria-describedby="refresh-status">
        {phase === 'working' ? (
          <>
            <span className="spinner" aria-hidden /> 刷新中…
          </>
        ) : phase === 'done' ? (
          <>✓ 已更新</>
        ) : (
          label
        )}
      </button>
      <span id="refresh-status" className="refresh-stamp" aria-live="polite">
        {phase === 'working' ? '正在读取本地数据…' : stamp ? `更新于 ${stamp}` : ''}
      </span>
    </span>
  );
}
