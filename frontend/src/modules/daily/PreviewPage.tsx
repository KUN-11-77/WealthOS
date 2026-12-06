import { useCommand } from '../../shared/api/useCommand.ts';
import { DAILY } from '../../shared/publication.ts';

type Signal = {
  id: string; status: string; level: string; title: string; dek: string; readMinutes: number;
  sections: Array<{ title: string; body: string[] }>;
  sources: Array<{ label: string; url: string }>;
  claims?: Array<{ claim: string; source: string; type: string }>;
};

export function PreviewPage() {
  const { data } = useCommand<Signal>('signal.sample', { id: 'nvidia-10q' });
  if (!data) return <div className="page"><div className="daily-empty">加载样稿…</div></div>;
  return (
    <div className="page preview-page">
      <div className="preview-banner"><b>REVIEW DRAFT</b><span>未发布 · 仅供审稿，不代表已通过编辑门禁</span></div>
      <div className="front-eyebrow">{DAILY.eyebrow}</div>
      <div className="daily-kicker">{data.level} · 审稿样稿 · 约 {data.readMinutes} 分钟</div>
      <h1 className="daily-title">{data.title}</h1>
      <p className="daily-dek">{data.dek}</p>
      <article className="daily-body">
        {data.sections.map((s, i) => (
          <section key={i}>
            <h2>{s.title}</h2>
            {s.body.map((p, j) => <p key={j}>{p}</p>)}
          </section>
        ))}
      </article>
      {data.claims?.length ? (
        <section className="preview-claims">
          <div className="kicker">核查记录 · 审稿用</div>
          <table>
            <thead><tr><th>主张</th><th>来源</th><th>类型</th></tr></thead>
            <tbody>
              {data.claims.map((c, i) => <tr key={i}><td>{c.claim}</td><td>{c.source}</td><td>{c.type}</td></tr>)}
            </tbody>
          </table>
        </section>
      ) : null}
      <div className="daily-sources">
        <div className="kicker">来源</div>
        {data.sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer">{s.label}</a>)}
      </div>
    </div>
  );
}
