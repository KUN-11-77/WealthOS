import { useState } from 'react';
import { cmd } from '../../shared/api/client.ts';
import { Badge } from '../../shared/design-system/ui.tsx';
import { timeAgo } from '../../shared/format.ts';

export type Pipeline = {
  sources: Array<{
    sourceId: string; name: string; kind: string; provider: string;
    lastFetchAt: string | null; lastStatus: string | null; lastError: string | null;
    overdue: boolean; nextDueAt: string | null;
  }>;
  jobs: Array<{ jobId: string; kind: string; startedAt: string; finishedAt: string | null; status: string; items: number; error: string | null }>;
  summary: { total: number; ok: number; error: number; overdue: number; running: number; staleRunning: number };
};

/** Compact data-pipeline health strip: what refreshed, what failed, when next. */
export function PipelineBar({
  data,
  loading,
  onSynced,
}: {
  data: Pipeline | null;
  loading: boolean;
  onSynced: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const syncAll = async () => {
    setBusy(true);
    setNote(null);
    try {
      const result = await cmd<{ results: Array<{ kind: string; ok: boolean; items: number }> }>('system.sync', {
        kinds: ['quotes', 'news', 'macro'],
      });
      const items = result.results.reduce((n, r) => n + r.items, 0);
      const failed = result.results.filter((r) => !r.ok).length;
      setNote(`${failed ? `${failed} 类失败` : '全部完成'} · 新增/更新 ${items} 项`);
      onSynced();
    } catch {
      setNote('同步失败');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return null;
  if (!data) return null;

  const lastJob = data.jobs[0];
  return (
    <div className="pipe">
      <div className="pipe-row">
        <Badge tone={data.summary.error ? 'warn' : 'ok'}>
          管道 {data.summary.ok}/{data.summary.total}
        </Badge>
        <span className="tiny faint">逾期 {data.summary.overdue} · 运行中 {data.summary.running}{data.summary.staleRunning ? ` · 卡住 ${data.summary.staleRunning}` : ''}</span>
        <span className="tiny faint">
          上次同步 {lastJob ? `${lastJob.kind} · ${timeAgo(lastJob.startedAt)} · ${lastJob.items} 项` : '—'}
        </span>
        {note ? <span className="tiny" style={{ color: 'var(--accent)' }}>{note}</span> : null}
        <span className="spacer" />
        <button className="btn ghost sm" onClick={() => setOpen((v) => !v)}>{open ? '收起' : '详情'}</button>
        <button className="btn sm" onClick={syncAll} disabled={busy}>{busy ? '同步中…' : '同步全部'}</button>
      </div>

      {open ? (
        <div className="pipe-detail">
          <div className="pipe-jobs">
            <div className="kicker">最近任务</div>
            {data.jobs.slice(0, 6).map((j) => (
              <div key={j.jobId} className="pipe-line">
                <span className={`dot ${j.status === 'ok' ? 'ok' : j.status === 'error' ? 'bad' : 'warn'}`} />
                <span className="tiny">{j.kind}</span>
                <span className="tiny faint">{timeAgo(j.startedAt)}</span>
                <span className="tiny faint">{j.items} 项</span>
                {j.error ? <span className="tiny" style={{ color: 'var(--negative)' }}>{j.error.slice(0, 40)}</span> : null}
              </div>
            ))}
          </div>
          <div className="pipe-sources">
            <div className="kicker">来源状态</div>
            {data.sources.filter((s) => s.lastStatus !== 'ok' || s.overdue).slice(0, 8).map((s) => (
              <div key={s.sourceId} className="pipe-line">
                <span className={`dot ${s.lastStatus === 'ok' ? 'ok' : s.lastStatus === 'error' ? 'bad' : 'warn'}`} />
                <span className="tiny clamp-1">{s.name}</span>
                <span className="tiny faint">{s.overdue ? '逾期' : ''}</span>
                <span className="tiny faint">{s.lastError ? s.lastError.slice(0, 32) : ''}</span>
              </div>
            ))}
            {data.sources.every((s) => s.lastStatus === 'ok' && !s.overdue) ? (
              <div className="tiny faint">所有来源都在刷新周期内。</div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
