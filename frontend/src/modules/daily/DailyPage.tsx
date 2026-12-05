import { useCommand } from '../../shared/api/useCommand.ts';
import { timeAgo } from '../../shared/format.ts';

type Paper = {
  date: string;
  analysis: null | {
    title: string; topicKind: string; topicRef: string | null; createdAt: string;
    payload: { title: string; dek?: string; body?: string[]; counterpoint?: string; watch?: string[] };
    citations: Array<{ source: string; url: string }>;
  };
  concept: null | { title: string; plain: string; terms: Array<{ term: string; plain: string }> };
  chartLesson: null | { payload: { title: string; hook: string } };
};

export function DailyPage() {
  const { data } = useCommand<Paper>('paper.today');
  const a = data?.analysis;
  const d = data ? new Date(data.date + 'T00:00:00') : new Date();
  if (!a) return <div className="daily-empty">今日尚无文章。</div>;

  return (
    <div className="daily">
      <aside className="daily-toc">
        <div className="daily-toc-label">IN THIS ISSUE</div>
        <div className="daily-toc-item active">01 · 头版</div>
        <div className="daily-toc-item">02 · 市场反应</div>
        <div className="daily-toc-item">03 · 反方与观察</div>
        <div className="daily-toc-item">04 · 延伸学习</div>
        <div className="daily-toc-date">{d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })}</div>
      </aside>

      <article className="daily-article">
        <div className="daily-kicker">{a.topicKind === 'mover' ? `COMPANY · ${a.topicRef}` : 'FRONT PAGE · MARKETS'}</div>
        <h1 className="daily-headline">{a.payload.title}</h1>
        {a.payload.dek ? <p className="daily-dek">{a.payload.dek}</p> : null}
        <div className="daily-byline">WEALTHOS RESEARCH DESK · {timeAgo(a.createdAt)}</div>
        <div className="daily-body">
          {(a.payload.body ?? []).map((p, i) => <p key={i}>{p}</p>)}
        </div>
        {a.payload.counterpoint ? <blockquote className="daily-quote"><b>反方观点</b>{a.payload.counterpoint}</blockquote> : null}
        {a.payload.watch?.length ? (
          <div className="daily-watch"><b>接下来看什么</b><ol>{a.payload.watch.map((w, i) => <li key={i}>{w}</li>)}</ol></div>
        ) : null}
        <div className="daily-sources">来源：{[...new Map(a.citations.map((c) => [c.source + c.url, c])).values()].map((c, i) => <a key={i} href={c.url} target="_blank" rel="noreferrer">{c.source}</a>)}</div>
      </article>

      <aside className="daily-rail">
        {data?.concept ? (
          <section>
            <div className="daily-rail-label">CONCEPT</div>
            <h3>{data.concept.title}</h3>
            <p>{data.concept.plain}</p>
            {data.concept.terms.slice(0, 2).map((t) => <div key={t.term} className="daily-term"><b>{t.term}</b>{t.plain}</div>)}
          </section>
        ) : null}
        {data?.chartLesson ? (
          <section>
            <div className="daily-rail-label">CHART LAB</div>
            <h3>{data.chartLesson.payload.title}</h3>
            <p>{data.chartLesson.payload.hook}</p>
            <button className="front-link" onClick={() => { window.location.hash = '#/learn'; }}>打开图表课 →</button>
          </section>
        ) : null}
        <section>
          <div className="daily-rail-label">DATA</div>
          <p>行情为延迟/收盘数据；财报事实来自 SEC XBRL；分析不构成投资建议。</p>
        </section>
      </aside>
    </div>
  );
}
