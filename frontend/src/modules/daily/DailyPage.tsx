import { Fragment } from 'react';
import { useCommand } from '../../shared/api/useCommand.ts';
import { AnnotatedChart } from '../learn/AnnotatedChart.tsx';
import { timeAgo } from '../../shared/format.ts';
import { PUBLICATION } from '../../shared/publication.ts';
import { contentLevelLabel } from '../../shared/content-level.ts';

type Paper = {
  date: string;
  leadImage?: string | null;
  leadReturns?: Array<{ label: string; value: number }> | null;
  analysis: null | {
    contentLevel?: string | null;
    levelReason?: string | null;
    title: string; topicKind: string; topicRef: string | null; createdAt: string;
    payload: { title: string; dek?: string; body?: string[]; counterpoint?: string; watch?: string[]; knowledge?: { term: string; field?: string; plain: string; conceptId?: string } | null };
    citations: Array<{ source: string; url: string }>;
    qualityScore?: number | null;
    checks?: Array<{ key: string; label: string; passed: boolean; detail?: string }>;
    reviewState?: string | null;
    concepts?: Array<{ conceptId: string; title: string; reason: string }>;
    review?: { verdict?: string; issues?: Array<{ type: string; severity: string; suggestion: string }> } | null;
  };
  concept: null | { title: string; plain: string; terms: Array<{ term: string; plain: string }> };
  chartLesson: null | { payload: { title: string; hook: string }; chart: { symbol: string; annotations: Array<{ time: string; price: number; label: string }> } | null };
};

export function DailyPage() {
  const id = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('id');
  const { data: paper } = useCommand<Paper>('paper.today');
  const { data: single } = useCommand<{ analysis: Paper['analysis'] } | null>('briefing.get', { briefingId: id ?? '' }, [id]);
  const data: Paper | null = id && single?.analysis ? { date: new Date().toISOString().slice(0, 10), analysis: single.analysis, concept: null, chartLesson: null } : paper;
  const a = data?.analysis;
  const note = useCommand<{ understand: string; updatedAt: string | null }>('academy.note', { conceptId: a?.payload?.knowledge?.conceptId ?? '' }, [a?.payload?.knowledge?.conceptId]);
  const savedNote = note.data?.understand?.trim();
  const d = data ? new Date(data.date + 'T00:00:00') : new Date();
  const chartSymbol = a?.topicKind === 'mover' && a.topicRef ? a.topicRef : null;
  const chartAnnotations = data?.chartLesson?.chart && data.chartLesson.chart.symbol === chartSymbol ? data.chartLesson.chart.annotations : [];
  if (!a) return <div className="daily-empty">今日尚无文章。</div>;

  return (
    <div className="daily">
      <aside className="daily-toc">
        <div className="daily-toc-label">IN THIS ISSUE</div>
        <button className="daily-toc-item active" onClick={() => scrollToId('lead')}>01 · 头版</button>
        <button className="daily-toc-item" onClick={() => scrollToId('chart')}>02 · 市场反应</button>
        <button className="daily-toc-item" onClick={() => scrollToId('counter')}>03 · 反方与观察</button>
        <button className="daily-toc-item" onClick={() => scrollToId('learn')}>04 · 延伸学习</button>
        <div className="daily-toc-date">{d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })}</div>
      </aside>

      <article className="daily-article" id="lead">
        <div className="daily-masthead">{PUBLICATION.name} · {PUBLICATION.nameZh}</div>
        <div className="daily-kicker">{a.contentLevel ? `${contentLevelLabel(a.contentLevel)} · ` : ''}{a.topicKind === 'mover' ? `COMPANY · ${a.topicRef}` : 'FRONT PAGE · MARKETS'}</div>
        <h1 className="daily-headline">{a.payload.title}</h1>
        {a.payload.dek ? <p className="daily-dek">{a.payload.dek}</p> : null}
        <div className="daily-byline">WEALTHOS RESEARCH DESK · {timeAgo(a.createdAt)}</div>
        {a.concepts?.length ? (
          <div className="daily-concepts">
            <span className="kicker">本文涉及概念</span>
            {a.concepts.map((c) => (
              <button key={c.conceptId} className="concept-link" onClick={() => { window.location.hash = `#/academy?concept=${c.conceptId}`; }}>
                {c.title}
              </button>
            ))}
          </div>
        ) : null}
        {data?.leadImage ? <img className="daily-lead-img" src={data.leadImage} alt="" loading="lazy" /> : null}
        {data?.leadReturns?.length ? (
          <div className="front-returns" style={{ margin: '12px 0 18px' }}>
            <div className="front-ret-caption">区间收益 · 以最新价为终点</div>
            {data.leadReturns.map((r) => {
              const max = Math.max(...data.leadReturns!.map((x) => Math.abs(x.value)), 1);
              const w = Math.max(2, (Math.abs(r.value) / max) * 46);
              return (
                <div key={r.label} className="front-ret-row">
                  <span className="front-ret-label">{r.label}</span>
                  <span className="front-ret-track"><span className={`front-ret-bar ${r.value >= 0 ? 'up' : 'down'}`} style={{ width: `${w}%`, left: r.value >= 0 ? '50%' : `${50 - w}%` }} /></span>
                  <span className={`front-ret-val ${r.value >= 0 ? 'up' : 'down'}`}>{r.value > 0 ? '+' : ''}{r.value.toFixed(2)}%</span>
                </div>
              );
            })}
          </div>
        ) : null}
        {a.checks?.length ? (
          <div className="daily-checks">
            事实核验 {a.qualityScore ?? 0}% · {a.checks.filter((c) => c.passed).length}/{a.checks.length} 项通过
            {a.checks.filter((c) => !c.passed).length ? ` · 待核：${a.checks.filter((c) => !c.passed).map((c) => c.label).join('、')}` : ''}
          </div>
        ) : null}
        <div className="daily-body">
          {(a.payload.body ?? []).map((p, i) => (
            <Fragment key={i}>
              <p>{p}</p>
              {i === 1 && chartSymbol ? (
                <figure className="daily-figure" id="chart">
                  <AnnotatedChart symbol={chartSymbol} annotations={chartAnnotations} height={300} />
                  <figcaption>{chartSymbol} · 日线（Nasdaq，延迟）{chartAnnotations.length ? ' · 标注：成交量峰值 / 最大单日波动 / 均线交叉' : ''}</figcaption>
                </figure>
              ) : null}
            </Fragment>
          ))}
        </div>
        <div id="counter" />
        {a.payload.knowledge ? (
          <div className="daily-knowledge">
            <b>{a.payload.knowledge.field || 'Knowledge Note'}</b>
            <div className="daily-knowledge-term">{a.payload.knowledge.term}</div>
            <p>{a.payload.knowledge.plain}</p>
            {a.payload.knowledge.conceptId ? <a href={`#/academy?concept=${a.payload.knowledge.conceptId}`}>在 The Primer 继续学习 →</a> : null}
          </div>
        ) : null}
        {savedNote ? (
          <div className="daily-recall">
            <b>你写过的理解 · {note.data?.updatedAt?.slice(0, 10) ?? ''}</b>
            <p>{savedNote}</p>
            {a.payload.knowledge?.conceptId ? <a href={`#/academy?concept=${a.payload.knowledge.conceptId}`}>回看这个概念 →</a> : null}
          </div>
        ) : null}
        {a.payload.counterpoint ? <blockquote className="daily-quote"><b>反方观点</b>{a.payload.counterpoint}</blockquote> : null}
        {a.payload.watch?.length ? (
          <div className="daily-watch"><b>接下来看什么</b><ol>{a.payload.watch.map((w, i) => <li key={i}>{w}</li>)}</ol></div>
        ) : null}
        <div className="daily-sources">来源：{[...new Map(a.citations.map((c) => [c.source + c.url, c])).values()].map((c, i) => <a key={i} href={c.url} target="_blank" rel="noreferrer">{c.source}</a>)}</div>
      </article>

      <aside className="daily-rail" id="learn">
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
            <button className="front-link" onClick={() => { window.location.hash = '#/academy'; }}>打开图表课 →</button>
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

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
