import { useCommand } from '../../shared/api/useCommand.ts';
import { FlipClock } from '../../shared/design-system/FlipClock.tsx';
import { PUBLICATION } from '../../shared/publication.ts';
import { contentLevelLabel } from '../../shared/content-level.ts';
import { fmtPct, signClass, timeAgo } from '../../shared/format.ts';

type Analysis = {
  briefingId: string;
  contentLevel?: string | null;
  levelReason?: string | null;
  title: string; topicKind: string; topicRef: string | null; createdAt: string;
  payload: { title: string; dek?: string; body?: string[]; counterpoint?: string; watch?: string[] };
  citations: Array<{ source: string; url: string }>;
};
type Paper = {
  date: string; analysis: Analysis | null; leadImage: string | null; leadReturns: Array<{ label: string; value: number }> | null;
  overview: {
    indices: Array<{ symbol: string; label?: string; quote: { price: number | null; changePct: number | null } | null }>;
    vix?: { value: number; date: string } | null;
    rates?: Array<{ label: string; value: number; date: string }>;
    dollar?: { label: string; value: number } | null;
    commodity?: { label: string; value: number } | null;
  };
  caseLesson?: null | { lessonId: string; payload: { title: string; hook: string } };
  rotation: { rows: Array<{ symbol: string; name: string; relative: number | null }> };
  concept: null | { conceptId: string; title: string; plain: string; terms: Array<{ term: string; plain: string }>; source: { book: string; page: number } | null };
  counts: { news: number; filings: number; facts: number; concepts: number };
};
type Digest = {
  generatedAt: string; marketNote: string | null;
  headlines: Array<{ articleId: string; title: string; summary: string | null; source: string; publishedAt: string }>;
  events: Array<{ eventId: string; title: string; type: string; importance: number; articleCount: number }>;
};

export function TodayPage() {
  const navigate = (hash: string) => { window.location.hash = hash; };
  const paper = useCommand<Paper>('paper.today');
  const digest = useCommand<Digest>('today.digest');
  const editions = useCommand<{ items: Array<{ slot: string; status: string; created_at: string }> }>('edition.today');
  const archive = useCommand<{ items: Array<{ briefingId: string; title: string; topicRef: string | null; topicKind: string; createdAt: string }> }>('briefing.list', { limit: 6 });
  const syllabus = useCommand<{ newConcepts: Array<{ conceptId: string; title: string; chapter: number }>; review: Array<{ conceptId: string; title: string; due: string }>; progress: { taught: number; total: number } }>('syllabus.today');
  const today = new Date();
  const dateLine = today.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
  const a = paper.data?.analysis;
  const ENTITIES = ['openai', 'nvidia', 'jensen huang', 'microsoft', 'google', 'alphabet', 'amazon', 'meta', 'tesla', 'apple', 'broadcom', 'amd', 'intel', 'tsmc', 'fed', 'federal reserve', 'ecb', 'boe', 'opec', 'bitcoin'];
  const topicKey = (title: string) => {
    const t = title.toLowerCase();
    for (const e of ENTITIES) if (t.includes(e)) return e;
    return title.toLowerCase().split(/\s+/).slice(0, 3).join(' ');
  };
  const seenTopics = new Set<string>();
  type Brief = { key: string; kicker: string; title: string; meta: string; articleId?: string };
  const briefs: Brief[] = [];
  for (const e of digest.data?.events ?? []) {
    const k = topicKey(e.title);
    if (seenTopics.has(k)) continue;
    seenTopics.add(k);
    briefs.push({ key: e.eventId, kicker: `${String(e.importance).padStart(2, '0')} / ${e.type}`, title: e.title, meta: `${e.articleCount} 篇报道` });
    if (briefs.length >= 4) break;
  }
  for (const h of digest.data?.headlines ?? []) {
    if (briefs.length >= 4) break;
    const k = topicKey(h.title);
    if (seenTopics.has(k)) continue;
    seenTopics.add(k);
    briefs.push({ key: h.articleId, kicker: h.source, title: h.title, meta: timeAgo(h.publishedAt), articleId: h.articleId });
  }

  return (
    <div className="front">
      <header className="front-masthead">
        <div className="front-eyebrow">{PUBLICATION.eyebrow}{editions.data?.items?.some((e) => e.slot === 'morning' && e.status === 'published') ? ' · MORNING EDITION 已发布' : ''}</div>
        <div className="front-title-row">
          <h1 className="front-name">{PUBLICATION.name}</h1>
          <div className="front-clock"><FlipClock /></div>
        </div>
        <div className="front-dateline">
          <span>{dateLine}</span>
          <span>第 {String(Math.ceil((today.getTime() - new Date(today.getFullYear(), 0, 0).getTime()) / 86400000)).padStart(3, '0')} 期</span>
          <span>{paper.data?.counts.news ?? 0} 篇报道 · {paper.data?.counts.facts ?? 0} 条财报事实</span>
        </div>
        <p className="front-motto">{PUBLICATION.tagline}</p>
      </header>

      {a ? (
        <section className="front-lead" onClick={() => navigate('#/daily')} role="button" tabIndex={0}>
          <div className="front-kicker">{a.contentLevel ? `${contentLevelLabel(a.contentLevel)} · ` : ''}{a.topicKind === 'mover' ? `公司 · ${a.topicRef}` : '头版 · 市场与商业'}</div>
          <h2 className="front-headline">{a.payload.title}</h2>
          {a.payload.dek ? <p className="front-dek">{a.payload.dek}</p> : null}
          {paper.data?.leadReturns?.length ? (
            <div className="front-returns">
              <div className="front-ret-caption">区间收益 · 以最新价为终点</div>
              {paper.data.leadReturns.map((r) => {
                const max = Math.max(...paper.data!.leadReturns!.map((x) => Math.abs(x.value)), 1);
                const w = Math.max(2, (Math.abs(r.value) / max) * 46);
                return (
                  <div key={r.label} className="front-ret-row">
                    <span className="front-ret-label">{r.label}</span>
                    <span className="front-ret-track">
                      <span className={`front-ret-bar ${r.value >= 0 ? 'up' : 'down'}`} style={{ width: `${w}%`, left: r.value >= 0 ? '50%' : `${50 - w}%` }} />
                    </span>
                    <span className={`front-ret-val ${r.value >= 0 ? 'up' : 'down'}`}>{r.value > 0 ? '+' : ''}{r.value.toFixed(2)}%</span>
                  </div>
                );
              })}
            </div>
          ) : null}
          <div className="front-lead-meta">本报研究部 · {timeAgo(a.createdAt)} · 约 {Math.max(4, (a.payload.body?.join('').length ?? 800) / 500)} 分钟</div>
          <div className="front-lead-body">
            {(a.payload.body ?? []).slice(0, 2).map((p, i) => <p key={i}>{p}</p>)}
          </div>
          <span className="front-readmore">继续阅读全文 →</span>
        </section>
      ) : (
        <div className="front-empty">今日暂无达到发布标准的文章。宁可少一篇，也不降低核实与编辑标准。<a href="#/preview">查看一篇审稿中的样稿 →</a></div>
      )}

      {archive.data?.items?.length ? (
        <section className="front-more">
          <h3 className="front-section">MORE ANALYSIS · 更多分析</h3>
          {archive.data.items.filter((b) => b.briefingId !== a?.briefingId).slice(0, 4).map((b) => (
            <button key={b.briefingId} className="front-more-item" onClick={() => navigate(`#/paper?id=${b.briefingId}`)}>
              <span>{b.topicKind === 'event' ? '事件' : (b.topicRef ?? '市场')}</span>
              <b>{b.title}</b>
              <em>{timeAgo(b.createdAt)}</em>
            </button>
          ))}
        </section>
      ) : null}

      <div className="front-rule" />

      <div className="front-columns">
        <section className="front-col">
          <h3 className="front-section">THE DAILY BRIEF · 今日要闻</h3>
          {briefs.map((e) => (
            <article key={e.key} className="brief-item" style={e.articleId ? { cursor: 'pointer' } : undefined}
              onClick={e.articleId ? () => navigate(`#/news?article=${e.articleId}`) : undefined}>
              <div className="brief-index">{e.kicker}</div>
              <h4>{e.title}</h4>
              <div className="brief-meta">{e.meta}</div>
            </article>
          ))}
          {!(digest.data?.events ?? []).length && (digest.data?.headlines ?? []).slice(0, 4).map((h) => (
            <article key={h.articleId} className="brief-item" style={{ cursor: 'pointer' }} onClick={() => navigate(`#/news?article=${h.articleId}`)}>
              <div className="brief-index">{h.source}</div>
              <h4>{h.title}</h4>
              <div className="brief-meta">{timeAgo(h.publishedAt)}</div>
            </article>
          ))}
        </section>

        <aside className="front-rail">
          <section>
            <h3 className="front-section">MARKET PULSE · 市场脉搏</h3>
            <table className="front-table"><tbody>
              {(paper.data?.overview.indices ?? []).slice(0, 6).map((r) => (
                <tr key={r.symbol}>
                  <td>{r.label ?? r.symbol}</td>
                  <td className="num">{r.quote?.price?.toFixed(2) ?? '—'}</td>
                  <td className={`num ${signClass(r.quote?.changePct)}`}>{fmtPct(r.quote?.changePct)}</td>
                </tr>
              ))}
              {paper.data?.overview.vix ? <tr><td>VIX</td><td className="num">{paper.data.overview.vix.value.toFixed(2)}</td><td /></tr> : null}
              {(paper.data?.overview.rates ?? []).slice(0, 1).map((r) => <tr key={r.label}><td>US {r.label}</td><td className="num">{r.value.toFixed(2)}%</td><td /></tr>)}
              {paper.data?.overview.dollar ? <tr><td>DXY</td><td className="num">{paper.data.overview.dollar.value.toFixed(2)}</td><td /></tr> : null}
              {paper.data?.overview.commodity ? <tr><td>WTI</td><td className="num">{paper.data.overview.commodity.value.toFixed(2)}</td><td /></tr> : null}
            </tbody></table>
            <div className="front-note">{digest.data?.marketNote ?? '行情为延迟/收盘数据'}</div>
          </section>

          <section>
            <h3 className="front-section">SECTOR ROTATION · 行业轮动</h3>
            {(paper.data?.rotation.rows ?? []).slice(0, 6).map((r) => (
              <div key={r.symbol} className="front-rot"><span>{r.name}</span><span className={`num ${signClass(r.relative)}`}>{fmtPct(r.relative)}</span></div>
            ))}
            <div className="front-note">相对 SPY 的当日超额收益</div>
          </section>

          {syllabus.data ? (
            <section>
              <h3 className="front-section">TODAY'S SYLLABUS · 今日课程</h3>
              <div className="front-progress">{syllabus.data.progress.taught} / {syllabus.data.progress.total} 概念已讲</div>
              {syllabus.data.newConcepts.map((c, i) => (
                <button key={c.conceptId} className="syllabus-item" onClick={() => { window.location.hash = `#/academy?concept=${c.conceptId}`; }}>
                  <span className="syllabus-num">{String(i + 1).padStart(2, '0')}</span>
                  <span>{c.title}</span>
                </button>
              ))}
              {syllabus.data.review.length ? (
                <div className="syllabus-review">
                  <div className="front-note">复习到期</div>
                  {syllabus.data.review.map((c) => (
                    <button key={c.conceptId} className="syllabus-item" onClick={() => { window.location.hash = `#/academy?concept=${c.conceptId}`; }}>
                      <span className="syllabus-num">↺</span><span>{c.title} · {c.due}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </section>
          ) : null}

          {paper.data?.caseLesson ? (
            <section>
              <h3 className="front-section">HISTORY REPEATS · 历史案例</h3>
              <h4 className="front-concept">{paper.data.caseLesson.payload.title}</h4>
              <p className="front-small">{paper.data.caseLesson.payload.hook}</p>
              <button className="front-link" onClick={() => { window.location.hash = '#/academy'; }}>读这一节 →</button>
            </section>
          ) : null}

          {paper.data?.concept ? (
            <section>
              <h3 className="front-section">THE ECONOMIC IDEA · 今日概念</h3>
              <h4 className="front-concept">{paper.data.concept.title}</h4>
              <p className="front-small">{paper.data.concept.plain}</p>
              <button className="front-link" onClick={() => navigate('#/academy')}>进入知识学院 →</button>
            </section>
          ) : null}
        </aside>
      </div>

      <footer className="front-footer">
        数据：Nasdaq（延迟）· SEC EDGAR · FRED · 公开 RSS ｜ 分析由证据包与确定性计算生成，AI 仅负责表述 ｜ 不构成投资建议
      </footer>
    </div>
  );
}
