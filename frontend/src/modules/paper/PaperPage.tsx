import { useCommand } from '../../shared/api/useCommand.ts';
import { Loading } from '../../shared/design-system/ui.tsx';
import { AnnotatedChart } from '../learn/AnnotatedChart.tsx';
import { fmtPct, signClass, timeAgo } from '../../shared/format.ts';

type Paper = {
  date: string;
  analysis: null | {
    title: string; topicKind: string; topicRef: string | null; createdAt: string;
    payload: { title: string; dek?: string; body?: string[]; counterpoint?: string; watch?: string[]; whatHappened?: string; whyItMatters?: string };
    citations: Array<{ source: string; url: string }>;
  };
  quote: null | { symbol: string; price: number; changePct: number | null; freshness: string };
  overview: { indices: Array<{ symbol: string; label?: string; quote: { price: number | null; changePct: number | null } | null }> };
  rotation: { rows: Array<{ symbol: string; name: string; relative: number | null }> };
  chartLesson: null | { payload: { title: string; hook: string }; chart: { symbol: string; annotations: Array<{ time: string; price: number; label: string }> } | null };
  concept: null | { title: string; plain: string; terms: Array<{ term: string; plain: string }> };
  counts: { news: number; filings: number; facts: number; concepts: number };
};

export function PaperPage() {
  const { data, loading } = useCommand<Paper>('paper.today');
  if (loading && !data) return <Loading lines={10} />;
  if (!data) return null;
  const a = data.analysis;
  const d = new Date(data.date + 'T00:00:00');

  return (
    <div className="paper">
      <header className="paper-masthead">
        <div className="paper-meta">VOL. I · NO. 1 · 证据驱动 · 本地生成</div>
        <h1 className="paper-name">WealthOS 日报</h1>
        <div className="paper-date">{d.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' })}</div>
      </header>

      <div className="paper-grid">
        <main className="paper-main">
          {a ? (
            <article>
              <div className="paper-kicker">{a.topicKind === 'mover' ? `公司 · ${a.topicRef}` : '头版 · 市场'}</div>
              <h2 className="paper-headline">{a.payload.title}</h2>
              {a.payload.dek ? <p className="paper-dek">{a.payload.dek}</p> : null}
              <div className="paper-byline">本报研究部 · {timeAgo(a.createdAt)}</div>
              <div className="paper-body">
                {(a.payload.body ?? [a.payload.whatHappened, a.payload.whyItMatters].filter(Boolean) as string[]).map((p, i) => <p key={i}>{p}</p>)}
              </div>
              {a.payload.counterpoint ? <div className="paper-counter"><b>反方</b>{a.payload.counterpoint}</div> : null}
              {a.payload.watch?.length ? (
                <div className="paper-watch"><b>接下来看什么</b><ul>{a.payload.watch.map((w, i) => <li key={i}>{w}</li>)}</ul></div>
              ) : null}
              <div className="paper-sources">来源：{[...new Map(a.citations.map((c) => [c.source + c.url, c])).values()].map((c, i) => <a key={i} href={c.url} target="_blank" rel="noreferrer">{c.source}</a>)}</div>
            </article>
          ) : <p className="muted">今日头版尚未生成。</p>}

          {data.chartLesson?.chart ? (
            <section className="paper-chart">
              <div className="paper-section-rule"><span>图表课</span></div>
              <h3 className="paper-subhead">{data.chartLesson.payload.title}</h3>
              <p className="paper-standfirst">{data.chartLesson.payload.hook}</p>
              <AnnotatedChart symbol={data.chartLesson.chart.symbol} annotations={data.chartLesson.chart.annotations} height={300} />
            </section>
          ) : null}
        </main>

        <aside className="paper-rail">
          <section>
            <div className="paper-section-rule"><span>市场脉搏</span></div>
            <table className="paper-table"><tbody>
              {data.overview.indices.slice(0, 7).map((r) => (
                <tr key={r.symbol}><td>{r.label ?? r.symbol}</td><td className="num">{r.quote?.price?.toFixed(2) ?? '—'}</td><td className={`num ${signClass(r.quote?.changePct)}`}>{fmtPct(r.quote?.changePct)}</td></tr>
              ))}
            </tbody></table>
            <div className="paper-note">行情为延迟/收盘数据；{data.quote ? `${data.quote.symbol} ${data.quote.freshness}` : 'SPY 延迟'}</div>
          </section>

          <section>
            <div className="paper-section-rule"><span>行业轮动</span></div>
            {data.rotation.rows.slice(0, 6).map((r) => (
              <div key={r.symbol} className="paper-rot"><span>{r.name}</span><span className={`num ${signClass(r.relative)}`}>{fmtPct(r.relative)}</span></div>
            ))}
            <div className="paper-note">相对 SPY 的当日超额收益</div>
          </section>

          {data.concept ? (
            <section>
              <div className="paper-section-rule"><span>今日概念</span></div>
              <h3 className="paper-concept">{data.concept.title}</h3>
              <p className="paper-small">{data.concept.plain}</p>
              <div className="paper-terms">{data.concept.terms.slice(0, 2).map((t) => <div key={t.term}><b>{t.term}</b>{t.plain}</div>)}</div>
            </section>
          ) : null}

          <section className="paper-stats">
            <div><b>{data.counts.news}</b>篇报道</div>
            <div><b>{data.counts.filings}</b>份申报</div>
            <div><b>{data.counts.facts}</b>条财报事实</div>
            <div><b>{data.counts.concepts}</b>个概念</div>
          </section>
        </aside>
      </div>

      <footer className="paper-footer">数据：Nasdaq（延迟）· SEC EDGAR · FRED · 公开 RSS；分析由证据包与确定性计算生成，AI 仅负责表述。不构成投资建议。</footer>
    </div>
  );
}
