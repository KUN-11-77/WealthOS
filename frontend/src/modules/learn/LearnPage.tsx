import { useEffect, useState } from 'react';
import { useCommand } from '../../shared/api/useCommand.ts';
import { cmd } from '../../shared/api/client.ts';
import { Badge, Card, CardHead, Empty, Loading } from '../../shared/design-system/ui.tsx';
import { AnnotatedChart } from './AnnotatedChart.tsx';
import { timeAgo } from '../../shared/format.ts';

type Lesson = {
  lessonId: string; title: string;
  payload: { title: string; hook: string; conceptPlain: string; caseNarrative: string; mechanism: string[]; textbookSays: string; counterpoint: string; takeaway: string; questions: string[] };
  concept: { title: string; textbook: string } | null;
  caseTitle: string | null; year: number | null; facts: string[];
  sources: Array<{ label: string; url: string }>; createdAt: string;
  kind: string; chart: { symbol: string; annotations: Array<{ time: string; price: number; label: string }> } | null;
};
type Concept = {
  conceptId: string; title: string; plain: string; textbook: string; textbookUrl: string | null;
  chapter: number; level: number; objectives: string[]; terms: Array<{ term: string; plain: string }>;
  pitfalls: string[]; formula: string | null; lessonCount: number;
};
type Module = { moduleId: string; title: string; subtitle: string; concepts: Concept[] };

export function LearnPage({ initialId, initialMode, initialConcept }: { initialId?: string; initialMode?: string; initialConcept?: string }) {
  const lessons = useCommand<{ items: Lesson[] }>('lesson.list');
  const tree = useCommand<{ modules: Module[] }>('curriculum.tree');
  const [mode, setMode] = useState<'lessons' | 'textbook'>(initialMode === 'textbook' || initialConcept ? 'textbook' : 'lessons');
  const [selected, setSelected] = useState<string | null>(initialId ?? null);
  const [conceptId, setConceptId] = useState<string | null>(initialConcept ?? null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'chart' | 'case'>('all');

  useEffect(() => { if (!selected && lessons.data?.items.length) setSelected(lessons.data.items[0].lessonId); }, [lessons.data, selected]);
  useEffect(() => { if (!conceptId && tree.data?.modules.length) setConceptId(tree.data.modules[0].concepts[0]?.conceptId ?? null); }, [tree.data, conceptId]);

  const active = lessons.data?.items.find((l) => l.lessonId === selected) ?? lessons.data?.items[0];
  const concept = tree.data?.modules.flatMap((m) => m.concepts).find((c) => c.conceptId === conceptId) ?? null;
  const conceptModule = tree.data?.modules.find((m) => m.concepts.some((c) => c.conceptId === conceptId)) ?? null;

  const generate = async (opts?: { conceptId?: string; chart?: boolean }) => {
    setBusy(true); setNote(null);
    try {
      const name = opts?.chart ? 'lesson.generateChart' : 'lesson.generate';
      const payload = opts?.chart ? { symbol: 'NVDA' } : opts?.conceptId ? { conceptId: opts.conceptId } : {};
      const r = await cmd<{ status: string; message?: string; lessonId: string | null }>(name, payload);
      if (r.status === 'ok') { lessons.reload(); setMode('lessons'); if (r.lessonId) setSelected(r.lessonId); }
      else setNote(r.message ?? r.status);
    } catch { setNote('生成失败'); } finally { setBusy(false); }
  };

  return (
    <div className="learn-layout">
      <aside className="learn-rail">
        <div className="row" style={{ gap: 4, marginBottom: 8 }}>
          <button className={`chip ${mode === 'lessons' ? 'active' : ''}`} onClick={() => setMode('lessons')}>每日课</button>
          <button className={`chip ${mode === 'textbook' ? 'active' : ''}`} onClick={() => setMode('textbook')}>教材</button>
          <span className="spacer" />
          {mode === 'lessons' ? <button className="btn sm" onClick={() => generate()} disabled={busy}>{busy ? '备课中…' : '讲一节'}</button> : null}
        </div>
        {note ? <div className="tiny" style={{ color: 'var(--accent)', marginBottom: 6 }}>{note}</div> : null}

        {mode === 'lessons' ? (
          <>
            <div className="row" style={{ gap: 4, marginBottom: 8 }}>
              {([['all', '全部'], ['chart', '图表课'], ['case', '案例课']] as const).map(([k, label]) => (
                <button key={k} className={`chip ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>{label}</button>
              ))}
              <span className="spacer" />
              <button className="btn ghost sm" onClick={() => generate({ chart: true })} disabled={busy}>K 线课</button>
            </div>
            {lessons.loading && !lessons.data ? <Loading lines={6} /> : null}
            {!lessons.loading && !lessons.data?.items.length ? <Empty title="还没有课程" hint="点「讲一节」。" /> : null}
            <div className="lesson-list">
              {lessons.data?.items.filter((l) => filter === 'all' || l.kind === filter).map((l) => (
                <button key={l.lessonId} className={`lesson-item ${active?.lessonId === l.lessonId ? 'active' : ''}`} onClick={() => setSelected(l.lessonId)}>
                  <div className="row tiny faint" style={{ gap: 6 }}>
                    {l.concept ? <span>{l.concept.title}</span> : null}
                    {l.year ? <span>· {l.year}</span> : null}
                    <span>· {timeAgo(l.createdAt)}</span>
                  </div>
                  <div className="lesson-item-title">{l.payload.title || l.title}</div>
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="toc">
            {tree.data ? (
              <div className="level-strip">
                {[1, 2, 3, 4, 5].map((lv) => {
                  const cs = tree.data!.modules.flatMap((m) => m.concepts).filter((c) => c.level === lv);
                  const first = cs[0];
                  return (
                    <button key={lv} className={`level-card ${first && conceptId === first.conceptId ? 'active' : ''}`} disabled={!first} onClick={() => first && setConceptId(first.conceptId)}>
                      <b>L{lv}</b>
                      <span>{['基础', '分析', '财务', '市场', '独立'][lv - 1]}</span>
                      <em>{cs.length}</em>
                    </button>
                  );
                })}
              </div>
            ) : null}
            {tree.loading && !tree.data ? <Loading lines={8} /> : null}
            {tree.data?.modules.map((m) => (
              <div key={m.moduleId} className="toc-module">
                <div className="toc-module-title">{m.title}<span>{m.subtitle}</span></div>
                {m.concepts.map((c) => (
                  <button key={c.conceptId} className={`toc-item ${conceptId === c.conceptId ? 'active' : ''}`} onClick={() => setConceptId(c.conceptId)}>
                    <span className="toc-chapter">L{c.level}</span>
                    <span className="toc-name">{c.title}</span>
                    {c.lessonCount ? <span className="toc-count">{c.lessonCount}</span> : null}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </aside>

      <main className="learn-main">
        {mode === 'lessons' ? (
          active ? <LessonView lesson={active} /> : <Card><CardHead title="学习" /><div className="card-pad"><Empty title="选一节课" hint="每节 5–8 分钟：一个概念，一个真实案例，一条反方。" /></div></Card>
        ) : (
          concept ? <ConceptView concept={concept} moduleTitle={conceptModule?.title ?? ''} onTeach={() => generate({ conceptId: concept.conceptId })} busy={busy} /> : <Empty title="教材为空" />
        )}
      </main>
    </div>
  );
}

function ConceptView({ concept, moduleTitle, onTeach, busy }: { concept: Concept; moduleTitle: string; onTeach: () => void; busy: boolean }) {
  const prog = useCommand<{ status: string; last_studied: string } | null>('progress.get', { conceptId: concept.conceptId }, [concept.conceptId]);
  const passage = useCommand<{ items: Array<{ book: string; page_no: number; text: string }> }>('kb.retrieve', { conceptId: concept.conceptId, limit: 3 }, [concept.conceptId]);
  const mark = async (status: 'studied' | 'mastered') => {
    await cmd('progress.mark', { conceptId: concept.conceptId, status });
    prog.reload();
  };
  return (
    <article className="academy-page">
      <header className="academy-header">
        <div className="academy-kicker">ACADEMY · 知识学院</div>
        <div className="academy-module">L{concept.level} · {moduleTitle} · 第 {concept.chapter} 章</div>
      </header>
      <div className="row wrap tiny faint" style={{ gap: 8 }}>
        <span>{concept.textbook}</span>
        {passage.data?.items?.[0] ? <span>· 教材原文：{passage.data.items[0].book} 第 {passage.data.items[0].page_no} 页</span> : null}
      </div>
      <h1 className="lesson-title">{concept.title}</h1>
      <p className="lesson-hook">{concept.plain}</p>

      <div className="row" style={{ gap: 8, marginBottom: 16 }}>
        <button className="btn ghost sm" onClick={onTeach} disabled={busy}>{busy ? '生成中…' : '读这一节的案例'}</button>
        {concept.textbookUrl ? <a className="btn ghost sm" href={concept.textbookUrl} target="_blank" rel="noreferrer">打开教材章节</a> : null}
        <span className="tiny faint">已讲 {concept.lessonCount} 次</span>
        {prog.data ? <span className="badge accent">{prog.data.status === 'mastered' ? '已掌握' : '已学'}</span> : null}
      </div>
      <div className="row" style={{ gap: 6, marginBottom: 14 }}>
        <button className="btn ghost sm" onClick={() => mark('studied')}>{prog.data ? '再学一次' : '标记已学'}</button>
        <button className="btn ghost sm" onClick={() => mark('mastered')} disabled={prog.data?.status === 'mastered'}>标记已掌握</button>
      </div>

      {(() => {
        const excerpt = (passage.data?.items ?? []).find((p) => {
          const t = p.text.replace(/\s+/g, ' ').trim();
          if (t.length < 260) return false;
          if (/\bContents\b|Chapter \d|Review Questions|\b\d+\.\d+\b/.test(t)) return false;
          const letters = (t.match(/[A-Za-z]/g) ?? []).length;
          return letters / t.length > 0.55;
        });
        return excerpt ? (
          <section className="reading">
            <div className="kicker">教材原文</div>
            <blockquote>
              {excerpt.text.replace(/\s+/g, ' ').slice(0, 460)}{excerpt.text.length > 460 ? '…' : ''}
              <cite>{excerpt.book} · 第 {excerpt.page_no} 页</cite>
            </blockquote>
          </section>
        ) : null;
      })()}

      <div className="lesson-grid">
        <section>
          <div className="kicker">本章要点</div>
          <ul className="objectives">{concept.objectives.map((o, i) => <li key={i}>{o}</li>)}</ul>
          <div className="kicker" style={{ marginTop: 18 }}>关键术语</div>
          <div className="terms">
            {concept.terms.map((t) => <div key={t.term}><b>{t.term}</b>{t.plain}</div>)}
          </div>
          <div className="kicker" style={{ marginTop: 18 }}>容易混淆</div>
          <ul className="objectives">{concept.pitfalls.map((o, i) => <li key={i}>{o}</li>)}</ul>
        </section>
        <aside className="lesson-side">
          {concept.formula ? <><div className="kicker">公式</div><div className="formula">{concept.formula}</div></> : null}
          <div className="kicker" style={{ marginTop: 14 }}>教材</div>
          <p className="tiny muted" style={{ lineHeight: 1.6 }}>{concept.textbook}<br />{concept.textbookUrl ? <a href={concept.textbookUrl} target="_blank" rel="noreferrer">查看原章节 →</a> : null}</p>
        </aside>
      </div>
    </article>
  );
}

function LessonView({ lesson }: { lesson: Lesson }) {
  const p = lesson.payload;
  return (
    <article className="lesson">
      <div className="row wrap tiny faint" style={{ gap: 8 }}>
        {lesson.concept ? <Badge tone="accent">{lesson.concept.title}</Badge> : null}
        {lesson.year ? <span>{lesson.year} · 历史案例</span> : null}
      </div>
      <h1 className="lesson-title">{p.title}</h1>
      <p className="lesson-hook">{p.hook}</p>
      {lesson.chart ? (
        <figure className="lesson-figure">
          <AnnotatedChart symbol={lesson.chart.symbol} annotations={lesson.chart.annotations} />
          <figcaption>{lesson.chart.symbol} · 日线（Nasdaq，延迟）· 标注来自数据：成交量峰值 / 最大单日波动 / 均线交叉</figcaption>
        </figure>
      ) : null}

      <div className="lesson-grid">
        <section>
          <div className="kicker">正文</div>
          <p className="lesson-body">{p.conceptPlain}</p>
          <div className="kicker" style={{ marginTop: 22 }}>案例</div>
          <p className="lesson-body">{p.caseNarrative}</p>
        </section>
        <aside className="lesson-side lesson-margin">
          <div className="kicker">机制</div>
          <ol className="mechanism">
            {p.mechanism.map((m, i) => <li key={i}>{m}</li>)}
          </ol>
          {lesson.facts.length ? (
            <><div className="kicker" style={{ marginTop: 16 }}>数字</div>
              <ul className="facts">{lesson.facts.slice(0, 4).map((f, i) => <li key={i}>{f}</li>)}</ul></>
          ) : null}
        </aside>
      </div>

      <div className="lesson-notes">
        <div className="lesson-note"><span className="kicker">教材</span><p>{p.textbookSays}</p></div>
        <div className="lesson-note"><span className="kicker">反例</span><p>{p.counterpoint}</p></div>
      </div>
      <p className="lesson-takeaway">{p.takeaway}</p>
      <div className="lesson-sources tiny faint">
        来源：{lesson.sources.map((s, i) => <a key={i} href={s.url} target="_blank" rel="noreferrer">{s.label}</a>)}
        {lesson.caseTitle ? <span> · 案例：{lesson.caseTitle}</span> : null}
      </div>
    </article>
  );
}
