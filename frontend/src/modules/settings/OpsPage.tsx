import { useCommand } from '../../shared/api/useCommand.ts';

type Ops = {
  queue: { byStatus: Array<{ status: string; n: number }>; byOutcome: Array<{ outcome: string; n: number }>; stuck: number; dead: number };
  jobs: Array<{ jobId: string; kind: string; status: string; outcome: string | null; attempts: number; error: string | null; createdAt: string }>;
  sync: Array<{ kind: string; status: string; started_at: string; finished_at: string | null; error: string | null }>;
  sources: { total: number; enabled: number; stale: number };
  pipeline: { packets: number; published: number; hidden: number; running: number; finished: number };
  editions: Array<{ edition_date: string; slot: string; status: string }>;
  spendUsd: number;
};

const count = (rows: Array<{ n: number }> | undefined) => (rows ?? []).reduce((a, b) => a + Number(b.n), 0);

export function OpsPage() {
  const { data } = useCommand<Ops>('ops.overview');
  const q = data?.queue;
  return (
    <div className="page ops-page">
      <header className="page-head">
        <div>
          <div className="kicker">Editorial Control Center</div>
          <h1>运营</h1>
          <p className="muted">只读监控：队列、来源、生产管线、成本。不是内容编辑界面。</p>
        </div>
      </header>

      <section className="ops-grid">
        <div className="ops-card"><b>{count(q?.byStatus)}</b><span>总任务</span></div>
        <div className="ops-card"><b>{q?.stuck ?? 0}</b><span>卡死 &gt;10min</span></div>
        <div className="ops-card"><b>{q?.dead ?? 0}</b><span>死信</span></div>
        <div className="ops-card"><b>{data?.sources?.stale ?? 0}</b><span>过期来源</span></div>
        <div className="ops-card"><b>{data?.pipeline?.published ?? 0}</b><span>已发布</span></div>
        <div className="ops-card"><b>${(data?.spendUsd ?? 0).toFixed(3)}</b><span>累计 API</span></div>
      </section>

      <section className="ops-section">
        <div className="kicker">任务状态</div>
        <div className="tiny muted">编辑 hold 与系统 failed 已分开记录。</div>
        <div className="ops-chips">
          {(q?.byStatus ?? []).map((s) => <span key={s.status} className="chip">{s.status} {s.n}</span>)}
          {(q?.byOutcome ?? []).map((s) => <span key={s.outcome} className="chip">{s.outcome} {s.n}</span>)}
        </div>
      </section>

      <section className="ops-section">
        <div className="kicker">最近任务</div>
        <table className="ops-table">
          <thead><tr><th>任务</th><th>状态</th><th>结果</th><th>尝试</th><th>错误</th></tr></thead>
          <tbody>
            {(data?.jobs ?? []).map((j) => (
              <tr key={j.jobId}><td>{j.kind}</td><td>{j.status}</td><td>{j.outcome ?? '—'}</td><td>{j.attempts}</td><td className="tiny">{j.error ?? ''}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="ops-section">
        <div className="kicker">来源与同步</div>
        <div className="tiny muted">启用 {data?.sources?.enabled ?? 0} / {data?.sources?.total ?? 0} · 过期 {data?.sources?.stale ?? 0}</div>
        <table className="ops-table">
          <thead><tr><th>类型</th><th>状态</th><th>开始</th><th>错误</th></tr></thead>
          <tbody>
            {(data?.sync ?? []).map((s, i) => (
              <tr key={i}><td>{s.kind}</td><td>{s.status}</td><td className="tiny">{s.started_at}</td><td className="tiny">{s.error ?? ''}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="ops-section">
        <div className="kicker">生产管线</div>
        <div className="ops-chips">
          <span className="chip">packets {data?.pipeline?.packets ?? 0}</span>
          <span className="chip">published {data?.pipeline?.published ?? 0}</span>
          <span className="chip">hidden {data?.pipeline?.hidden ?? 0}</span>
          <span className="chip">runs {data?.pipeline?.running ?? 0} running / {data?.pipeline?.finished ?? 0} finished</span>
        </div>
      </section>
    </div>
  );
}
