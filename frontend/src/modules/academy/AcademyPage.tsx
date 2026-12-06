import { useEffect, useState } from 'react';
import { useCommand } from '../../shared/api/useCommand.ts';
import { ACADEMY } from '../../shared/publication.ts';
import { cmd } from '../../shared/api/client.ts';

type Concept = {
  conceptId: string; title: string; plain: string; textbook: string; textbookUrl: string | null;
  chapter: number; level: number; objectives: string[]; terms: Array<{ term: string; plain: string }>;
  pitfalls: string[]; formula: string | null; lessonCount: number;
};
type Module = { moduleId: string; title: string; subtitle: string; concepts: Concept[] };
type CaseItem = { caseId: string; title: string; year: number | null; era: string; summary?: string | null; concepts?: Array<{ title: string }> };
type Book = { book_id: string; title: string; license: string; module_id: string | null; source_url?: string; pages?: number };
type Excerpt = { book: string; page: number; text: string; kind: string; grade?: string };
type Dossier = {
  title: string; plain: string; level: number; chapter: number; textbook: string; textbookUrl: string | null;
  formula: string | null; objectives: string[]; terms: Array<{ term: string; plain: string }>; pitfalls: string[];
  definition: Excerpt[]; mechanism: Excerpt[]; examples: Excerpt[]; debates: Excerpt[]; reading: Excerpt[];
  cases: Array<{ caseId: string; title: string; year: number | null; summary: string }>; sources: string[]; gaps: string[];
  evidenceGrade?: string; evidenceCounts?: { A: number; B: number; C: number };
};
type LessonMeta = { id: string; title: string; dek: string; readMinutes: number; conceptIds: string[]; order?: number; track?: string };
type Lesson = LessonMeta & { caseIds?: string[]; objectives?: string[]; prerequisites?: string[]; question: string; sections: Array<{ title: string; body: string[] }>; sources: Array<{ label: string; url: string }> };
type Path = { id: string; title: string; subtitle: string; goal: string; modules: string[]; conceptCount: number; caseCount: number; lessonCount?: number; lessons?: LessonMeta[]; concepts: Array<{ concept_id: string; title: string; module_id: string; level: number; chapter: number }>; cases: Array<{ case_id: string; title: string; year: number | null }> };

const TABS = [['lesson', '课程'], ['knowledge', '知识体系'], ['cases', '案例研究'], ['reading', '阅读']] as const;

export function AcademyPage({ initialConcept }: { initialConcept?: string }) {
  const tree = useCommand<{ modules: Module[] }>('curriculum.tree');
  const cases = useCommand<{ items: CaseItem[] }>('academy.cases');
  const books = useCommand<{ items: Book[] }>('kb.books');
  const lessons = useCommand<{ items: LessonMeta[] }>('primer.lessons');
  const progress = useCommand<{ items: Array<{ lessonId: string; status: string }> }>('primer.progress');
  const [readLessons, setReadLessons] = useState<Set<string>>(new Set());
  const nextLesson = lessons.data?.items.find((l) => !readLessons.has(l.id)) ?? null;
  const paths = useCommand<{ paths: Path[] }>('academy.paths');
  const initialTab = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('tab');
  const initialLessonId = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('lesson');
  const [tab, setTab] = useState<'lesson' | 'knowledge' | 'cases' | 'reading'>(initialTab === 'cases' || initialTab === 'reading' || initialTab === 'knowledge' ? initialTab : (initialConcept ? 'knowledge' : 'lesson'));
  const [lessonId, setLessonId] = useState<string | null>(initialLessonId);
  const lesson = useCommand<Lesson>('primer.lesson', { lessonId: lessonId ?? '' }, [lessonId]);
  const lessonNote = useCommand<{ understand: string; unclear: string; examples: string; updatedAt: string | null }>('primer.note', { lessonId: lessonId ?? '' }, [lessonId]);
  const [lu, setLu] = useState('');
  const [ln, setLn] = useState('');
  const [le, setLe] = useState('');
  const [lsaved, setLsaved] = useState('');
  const [conceptId, setConceptId] = useState<string | null>(initialConcept ?? null);
  const [pathId, setPathId] = useState<string | null>(null);
  const [caseId, setCaseId] = useState<string | null>(new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('case'));
  const related = useCommand<{ cases: Array<{ caseId: string; title: string; year: number | null }> }>('academy.concept', { conceptId: conceptId ?? '' }, [conceptId]);
  const dossier = useCommand<Dossier>('academy.dossier', { conceptId: conceptId ?? '' }, [conceptId]);
  const note = useCommand<{ understand: string; unclear: string; examples: string; updatedAt: string | null }>('academy.note', { conceptId: conceptId ?? '' }, [conceptId]);
  const allNotes = useCommand<{ items: Array<{ conceptId: string; title: string; understand: string; updatedAt: string }> }>('academy.notes.list');
  const [understand, setUnderstand] = useState('');
  const [unclear, setUnclear] = useState('');
  const [examples, setExamples] = useState('');
  const [saved, setSaved] = useState('');
  useEffect(() => { setUnderstand(note.data?.understand ?? ''); setUnclear(note.data?.unclear ?? ''); setExamples(note.data?.examples ?? ''); setSaved(''); }, [note.data?.updatedAt, conceptId]);
  const detail = useCommand<null | { title: string; year: number | null; era: string; summary: string; facts: string[]; sources: Array<{ label: string; url: string }>; concepts: Array<{ conceptId: string; title: string; plain: string }>; readings: Array<{ conceptId: string; title: string; excerpts: Array<{ book: string; page: number; text: string; kind: string }> }>; theory: Array<{ conceptId: string; question: string; title: string; textbook: string; chapter: number }>; background?: string | null; processText?: string | null; mechanismText?: string | null; debate?: string | null; impact?: string | null }>('academy.case', { caseId: caseId ?? '' }, [caseId]);

  useEffect(() => { if (!conceptId && tree.data?.modules.length) setConceptId(tree.data.modules[0].concepts[0]?.conceptId ?? null); }, [tree.data, conceptId]);
  useEffect(() => { const first = lessons.data?.items?.[0]?.id; if (!lessonId && first) setLessonId(first); }, [lessons.data, lessonId]);
  useEffect(() => { setReadLessons(new Set((progress.data?.items ?? []).filter((p) => p.status === 'read').map((p) => p.lessonId))); }, [progress.data]);
  useEffect(() => { setLu(lessonNote.data?.understand ?? ''); setLn(lessonNote.data?.unclear ?? ''); setLe(lessonNote.data?.examples ?? ''); setLsaved(''); }, [lessonNote.data?.updatedAt, lessonId]);
  const concept = tree.data?.modules.flatMap((m) => m.concepts).find((c) => c.conceptId === conceptId) ?? null;


  return (
    <div className="academy2">
      <header className="academy2-head">
        <div className="front-eyebrow">{ACADEMY.eyebrow}</div>
        <h1 className="academy2-name">{ACADEMY.name}</h1>
        <p className="academy2-tagline">{ACADEMY.tagline} {ACADEMY.nameZh}</p>
        <div className="academy2-tabs">
          {TABS.map(([k, label]) => <button key={k} className={`chip ${tab === k ? 'active' : ''}`} onClick={() => setTab(k)}>{label}</button>)}
        </div>
      </header>

      {tab === 'lesson' ? (
        <div className="academy2-grid">
          {nextLesson ? (
            <section className="continue-bar">
              <div>
                <div className="kicker">Continue Learning · 继续学习</div>
                <b>{nextLesson.title}</b>
                <span>{nextLesson.dek}</span>
              </div>
              <button className="btn sm" onClick={() => setLessonId(nextLesson.id)}>继续 →</button>
            </section>
          ) : (
            <section className="continue-bar done"><b>✓ 十篇课程已读完</b><span>可以回到知识体系，或重读任意一篇。</span></section>
          )}
          <aside className="academy2-toc lesson-list">
            <div className="kicker">Core Lessons</div>
            {(lessons.data?.items ?? []).map((l) => (
              <button key={l.id} className={`toc-item ${lessonId === l.id ? 'active' : ''}`} onClick={() => setLessonId(l.id)}>
                <span className="toc-name">{readLessons.has(l.id) ? '✓ ' : ''}{l.title}</span>
                <span className="toc-chapter">{l.track ? `${l.track} · ` : ''}{l.readMinutes} 分钟</span>
              </button>
            ))}
          </aside>
          <main className="academy2-main">
            {lesson.data ? (
              <article className="lesson-article">
                <div className="academy-module">THE PRIMER · CORE LESSON</div>
                <h1>{lesson.data.title}</h1>
                <p className="lesson-dek">{lesson.data.dek}</p>
                <p className="lesson-question">{lesson.data.question}</p>
                {lesson.data.objectives?.length ? (
                  <div className="lesson-goals">
                    <div><b>学完你应该能</b>{lesson.data.objectives.map((o) => <span key={o}>{o}</span>)}</div>
                    {lesson.data.prerequisites?.length ? <div><b>前置知识</b>{lesson.data.prerequisites.map((o) => <span key={o}>{o}</span>)}</div> : null}
                  </div>
                ) : null}
                {lesson.data.sections.map((sec, i) => (
                  <section key={i} className="lesson-section">
                    <div className="lesson-no">{String(i + 1).padStart(2, '0')}</div>
                    <h2>{sec.title}</h2>
                    {sec.body.map((p, j) => <p key={j}>{p}</p>)}
                  </section>
                ))}
                <section className="lesson-reflection">
                  <div className="kicker">我的理解</div>
                  <div className="note-grid">
                    <label>我现在如何理解这篇<textarea value={lu} onChange={(e) => setLu(e.target.value)} placeholder="用自己的话解释核心机制。" /></label>
                    <label>它能解释什么现实问题<textarea value={le} onChange={(e) => setLe(e.target.value)} placeholder="公司、行业或新闻。" /></label>
                    <label>我还不明白什么<textarea value={ln} onChange={(e) => setLn(e.target.value)} placeholder="留下问题，下次回来验证。" /></label>
                  </div>
                  <div className="row" style={{ gap: 10, alignItems: 'center', marginTop: 8 }}>
                    <button className="btn sm" onClick={async () => { await cmd('primer.note.save', { lessonId: lesson.data?.id, understand: lu, unclear: ln, examples: le }); setLsaved('已保存'); }}>保存我的理解</button>
                    {lsaved ? <span className="tiny muted">{lsaved}</span> : null}
                  </div>
                </section>
                <div className="lesson-actions">
                  {(() => {
                    const items = lessons.data?.items ?? [];
                    const idx = items.findIndex((l) => l.id === lesson.data?.id);
                    const prev = idx > 0 ? items[idx - 1] : null;
                    const next = idx >= 0 && idx < items.length - 1 ? items[idx + 1] : null;
                    return (
                      <>
                        {prev ? <button className="btn ghost sm" onClick={() => setLessonId(prev.id)}>← {prev.title}</button> : <span />}
                        {next ? <button className="btn ghost sm" onClick={() => setLessonId(next.id)}>{next.title} →</button> : <span />}
                      </>
                    );
                  })()}
                </div>
                <div className="lesson-actions">
                  <button className="btn sm"  onClick={async () => { await cmd('primer.progress.save', { lessonId: lesson.data?.id, status: 'read' }); setReadLessons((prev) => new Set(prev).add(lesson.data?.id ?? '')); }}>{readLessons.has(lesson.data.id) ? '✓ 已读' : '标记为已读'}</button>
                  <a className="btn ghost sm" href="#/academy?tab=knowledge">进入知识体系</a>
                </div>
                {lesson.data.caseIds?.length ? (
                  <section className="lesson-cases">
                    <div className="kicker">相关案例</div>
                    <ul className="objectives">
                      {lesson.data.caseIds.map((id) => <li key={id}><a href={`#/academy?tab=cases&case=${id}`}>{id.replace('case-', '').toUpperCase()}</a></li>)}
                    </ul>
                  </section>
                ) : null}
                <div className="lesson-sources">
                  <div className="kicker">Sources & Further Reading</div>
                  {lesson.data.sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer">{s.label}</a>)}
                  <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
                    {lesson.data.conceptIds.map((id) => (
                      <button key={id} className="btn ghost sm" onClick={() => { setTab('knowledge'); setConceptId(id); }}>相关概念 · {id.replace('c-', '')} →</button>
                    ))}
                  </div>
                </div>
              </article>
            ) : <div className="daily-empty">加载课程…</div>}
          </main>
        </div>
      ) : null}

      {tab === 'knowledge' ? (
        <div className="academy2-grid">
          <section className="path-strip">
            <div className="kicker">Learning Paths · 系统学习路径</div>
            <div className="path-grid">
              {(paths.data?.paths ?? []).map((p) => (
                <button key={p.id} className="path-card" onClick={() => setPathId(p.id)}>
                  <b>{p.title}</b>
                  <span>{p.subtitle}</span>
                  <em>{p.goal}</em>
                  <small>{p.conceptCount} 概念 · {p.caseCount} 案例</small>
                </button>
              ))}
            </div>
          </section>
          {allNotes.data?.items?.length ? (
            <section className="my-notes">
              <div className="kicker">My Understanding · 我的理解</div>
              <div className="my-note-list">
                {allNotes.data.items.slice(0, 6).map((n) => (
                  <button key={n.conceptId} className="my-note-row" onClick={() => setConceptId(n.conceptId)}>
                    <b>{n.title}</b>
                    <span>{n.understand.slice(0, 80)}{n.understand.length > 80 ? '…' : ''}</span>
                    <em>{n.updatedAt.slice(0, 10)}</em>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          <aside className="academy2-toc">
            <div className="level-strip">
              {[1, 2, 3, 4, 5].map((lv) => {
                const cs = tree.data?.modules.flatMap((m) => m.concepts).filter((c) => c.level === lv) ?? [];
                return (
                  <button key={lv} className={`level-card ${concept?.level === lv ? 'active' : ''}`} disabled={!cs.length} onClick={() => setConceptId(cs[0]?.conceptId ?? null)}>
                    <b>L{lv}</b><span>{['基础','分析','财务','市场','独立'][lv - 1]}</span><em>{cs.length}</em>
                  </button>
                );
              })}
            </div>
            {tree.data?.modules.map((m) => (
              <div key={m.moduleId} className="toc-module">
                <div className="toc-module-title">{m.title}<span>{m.subtitle}</span></div>
                {m.concepts.map((c) => (
                  <button key={c.conceptId} className={`toc-item ${conceptId === c.conceptId ? 'active' : ''}`} onClick={() => setConceptId(c.conceptId)}>
                    <span className="toc-chapter">L{c.level}</span><span className="toc-name">{c.title}</span>
                  </button>
                ))}
              </div>
            ))}
          </aside>

          <main className="academy2-main">
            {pathId ? (() => {
              const path = paths.data?.paths.find((p) => p.id === pathId);
              if (!path) return null;
              const moduleTitle = (id: string) => tree.data?.modules.find((m) => m.moduleId === id)?.title ?? id;
              return (
                <article className="academy2-article path-detail">
                  <button className="btn ghost sm" onClick={() => setPathId(null)}>← 返回学习路径</button>
                  <div className="academy-module">Learning Path</div>
                  <h1>{path.title}</h1>
                  <p className="academy2-lead">{path.subtitle} · {path.goal}</p>
                  {path.lessons?.length ? (
                    <>
                      <div className="kicker">课程</div>
                      <ul className="objectives">
                        {path.lessons.map((l) => (
                          <li key={l.id}><button className="linklike" onClick={() => { setPathId(null); setTab('lesson'); setLessonId(l.id); }}>{l.title}</button></li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                  <div className="kicker">按顺序学习</div>
                  <ol className="path-steps">
                    {path.concepts.map((c, i) => (
                      <li key={c.concept_id}>
                        <button onClick={() => { setPathId(null); setConceptId(c.concept_id); }}>
                          <span className="path-num">{String(i + 1).padStart(2, '0')}</span>
                          <span><b>{c.title}</b><em>{moduleTitle(c.module_id)} · L{c.level} · 第 {c.chapter} 章</em></span>
                        </button>
                      </li>
                    ))}
                  </ol>
                  {path.cases.length ? (
                    <>
                      <div className="kicker" style={{ marginTop: 20 }}>用案例验证</div>
                      <ul className="objectives">
                        {path.cases.map((c) => <li key={c.case_id}><a href={`#/academy?tab=cases&case=${c.case_id}`}>{c.title}</a>{c.year ? ` · ${c.year}` : ''}</li>)}
                      </ul>
                    </>
                  ) : null}
                </article>
              );
            })() : concept ? (
              <article className="academy2-article">
                <div className="academy-module">L{concept.level} · 第 {concept.chapter} 章</div>
                <h1>{concept.title}</h1>
                <p className="academy2-lead">{concept.plain}</p>
                {dossier.data ? (
                  <div className="dossier-grade">
                    证据等级 <b>{dossier.data.evidenceGrade ?? 'D'}</b>
                    <span>A {dossier.data.evidenceCounts?.A ?? 0} · B {dossier.data.evidenceCounts?.B ?? 0} · C {dossier.data.evidenceCounts?.C ?? 0}</span>
                  </div>
                ) : null}
                {dossier.data?.gaps?.length ? (
                  <div className="dossier-gap"><b>教材缺口</b>{dossier.data.gaps.join('；')}。以下只展示已核验原文，不补写。</div>
                ) : null}

                <section className="dossier-section">
                  <div className="kicker">01 · 直观理解</div>
                  <p>{concept.plain}</p>
                </section>

                <section className="dossier-section">
                  <div className="kicker">02 · 教材定义</div>
                  {dossier.data?.definition?.length ? dossier.data.definition.map((e, i) => (
                    <blockquote key={i}>{e.grade ? <span className={`egrade ${e.grade}`}>{e.grade}</span> : null}{e.text.slice(0, 520)}{e.text.length > 520 ? '…' : ''}<cite>{e.book} · 第 {e.page} 页</cite></blockquote>
                  )) : <p className="muted small">教材中没有可直接引用的定义段落。</p>}
                </section>

                <section className="dossier-section">
                  <div className="kicker">03 · 作用机制</div>
                  {dossier.data?.mechanism?.length ? dossier.data.mechanism.map((e, i) => (
                    <blockquote key={i}>{e.grade ? <span className={`egrade ${e.grade}`}>{e.grade}</span> : null}{e.text.slice(0, 520)}{e.text.length > 520 ? '…' : ''}<cite>{e.book} · 第 {e.page} 页</cite></blockquote>
                  )) : (
                    <div>
                      <p className="muted small">教材尚未提供成段的机制解释。以下是编辑整理的理解要点，不是教材原文。</p>
                      <ul className="objectives">{(dossier.data?.objectives ?? concept.objectives).map((o, i) => <li key={i}>{o}</li>)}</ul>
                    </div>
                  )}
                </section>

                <section className="dossier-section">
                  <div className="kicker">04 · 公式与术语</div>
                  {concept.formula ? <div className="formula">{concept.formula}</div> : null}
                  <div className="terms">{concept.terms.map((t) => <div key={t.term}><b>{t.term}</b>{t.plain}</div>)}</div>
                </section>

                <section className="dossier-section">
                  <div className="kicker">05 · 例子</div>
                  {dossier.data?.examples?.length ? dossier.data.examples.map((e, i) => (
                    <blockquote key={i}>{e.grade ? <span className={`egrade ${e.grade}`}>{e.grade}</span> : null}{e.text.slice(0, 520)}{e.text.length > 520 ? '…' : ''}<cite>{e.book} · 第 {e.page} 页</cite></blockquote>
                  )) : dossier.data?.cases?.length ? (
                    <ul className="objectives">{dossier.data.cases.slice(0, 3).map((c) => <li key={c.caseId}><a href={`#/academy?tab=cases&case=${c.caseId}`}>{c.title}</a>{c.year ? ` · ${c.year}` : ''}</li>)}</ul>
                  ) : <p className="muted small">暂无教材例子或已映射案例。</p>}
                </section>

                <section className="dossier-section">
                  <div className="kicker">06 · 常见误区</div>
                  <ul className="objectives">{(dossier.data?.pitfalls ?? concept.pitfalls).map((o, i) => <li key={i}>{o}</li>)}</ul>
                </section>

                <section className="dossier-section">
                  <div className="kicker">07 · 不同解释</div>
                  {dossier.data?.debates?.length ? dossier.data.debates.map((e, i) => (
                    <blockquote key={i}>{e.grade ? <span className={`egrade ${e.grade}`}>{e.grade}</span> : null}{e.text.slice(0, 520)}{e.text.length > 520 ? '…' : ''}<cite>{e.book} · 第 {e.page} 页</cite></blockquote>
                  )) : <p className="muted small">目前没有不同教材/理论的分歧原文；不把单一解释当成定论。</p>}
                </section>

                <section className="dossier-section">
                  <div className="kicker">08 · 现实应用</div>
                  {related.data?.cases?.length ? (
                    <ul className="objectives">{related.data.cases.map((c) => <li key={c.caseId}><a href={`#/academy?tab=cases&case=${c.caseId}`}>{c.title}</a>{c.year ? ` · ${c.year}` : ''}</li>)}</ul>
                  ) : <p className="muted small">暂无已映射案例。</p>}
                </section>

                <section className="dossier-section">
                  <div className="kicker">09 · 教材精读</div>
                  {dossier.data?.reading?.length ? (
                    <>
                      {dossier.data.reading.slice(0, 4).map((e, i) => (
                        <blockquote key={i}><div className="reading-kind">{e.kind}{e.grade ? ` · ${e.grade}` : ''}</div>{e.text.slice(0, 460)}{e.text.length > 460 ? '…' : ''}<cite>{e.book} · 第 {e.page} 页</cite></blockquote>
                      ))}
                      <p className="tiny muted">共 {dossier.data.reading.length} 段候选原文，来自 {dossier.data.sources.length} 处教材页码。</p>
                    </>
                  ) : <p className="muted small">尚未找到可引用的教材原文。</p>}
                  <p className="tiny muted">{concept.textbook}</p>
                  {concept.textbookUrl ? <a className="btn ghost sm" href={concept.textbookUrl} target="_blank" rel="noreferrer">打开教材</a> : null}
                </section>

                <section className="dossier-section">
                  <div className="kicker">10 · 我的理解</div>
                  <div className="note-grid">
                    <label>我现在如何理解它<textarea value={understand} onChange={(e) => setUnderstand(e.target.value)} placeholder="用你自己的话，不用术语堆砌。" /></label>
                    <label>它能解释哪些现实问题<textarea value={examples} onChange={(e) => setExamples(e.target.value)} placeholder="例如某家公司、某次危机或某条新闻。" /></label>
                    <label>我还不太明白什么<textarea value={unclear} onChange={(e) => setUnclear(e.target.value)} placeholder="把问题留下来，下次读教材或遇到新闻时再验证。" /></label>
                  </div>
                  <div className="row" style={{ gap: 10, alignItems: 'center', marginTop: 10 }}>
                    <button className="btn sm" onClick={async () => { await cmd('academy.note.save', { conceptId: conceptId ?? '', understand, unclear, examples }); setSaved('已保存'); }}>保存我的理解</button>
                    {saved ? <span className="tiny muted">{saved}</span> : null}
                  </div>
                </section>
              </article>
            ) : <div className="daily-empty">加载中…</div>}
          </main>
        </div>
      ) : null}

      {tab === 'cases' ? (
        detail.data ? (
          <article className="academy2-article case-detail">
            <button className="btn ghost sm" onClick={() => setCaseId(null)}>← 返回案例列表</button>
            <div className="academy-module">{detail.data.era}{detail.data.year ? ` · ${detail.data.year}` : ''}</div>
            <h1>{detail.data.title}</h1>
            <p className="academy2-lead">{detail.data.summary}</p>
            {detail.data.background ? <><div className="kicker">研究背景</div><p className="academy2-body">{detail.data.background}</p></> : null}
            {detail.data.processText ? <><div className="kicker" style={{ marginTop: 16 }}>发生过程</div><p className="academy2-body">{detail.data.processText}</p></> : null}
            <div className="kicker">已核实事实</div>
            <ul className="objectives">{detail.data.facts.map((f, i) => <li key={i}>{f}</li>)}</ul>
            {detail.data.theory?.length ? (
              <>
                <div className="kicker" style={{ marginTop: 18 }}>理论地图</div>
                <div className="theory-map">
                  {detail.data.theory.map((t) => (
                    <button key={t.conceptId} className="theory-row" onClick={() => { setTab('knowledge'); setConceptId(t.conceptId); }}>
                      <span className="theory-q">{t.question}</span>
                      <span className="theory-link">{t.title} · 第 {t.chapter} 章 →</span>
                    </button>
                  ))}
                </div>
              </>
            ) : null}
            <div className="kicker" style={{ marginTop: 18 }}>机制与概念</div>
            <div className="terms">{detail.data.concepts.map((c) => <div key={c.conceptId}><b>{c.title}</b>{c.plain}</div>)}</div>
            {detail.data.mechanismText ? <><div className="kicker" style={{ marginTop: 16 }}>机制</div><p className="academy2-body">{detail.data.mechanismText}</p></> : null}
            {detail.data.debate ? <><div className="kicker" style={{ marginTop: 16 }}>不同解释</div><p className="academy2-body">{detail.data.debate}</p></> : null}
            {detail.data.impact ? <><div className="kicker" style={{ marginTop: 16 }}>影响</div><p className="academy2-body">{detail.data.impact}</p></> : null}
            <div className="row wrap tiny" style={{ gap: 8, marginTop: 14 }}>
              {detail.data.concepts.map((c) => (
                <button key={c.conceptId} className="btn ghost sm" onClick={() => { setTab('knowledge'); setConceptId(c.conceptId); }}>{c.title} · 读教材 →</button>
              ))}
            </div>
            <div className="kicker" style={{ marginTop: 18 }}>来源</div>
            <div className="tiny faint">{detail.data.sources.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer">{s.label} </a>)}</div>
          </article>
        ) : (
          <div className="academy2-list">
            {(cases.data?.items ?? []).map((c) => (
              <button key={c.caseId} className="case-row" style={{ textAlign: 'left', background: 'none', border: 0, borderBottom: '1px solid var(--line)', width: '100%', cursor: 'pointer' }} onClick={() => setCaseId(c.caseId)}>
                <div className="tiny faint">{c.era}{c.year ? ` · ${c.year}` : ''}</div>
                <h3>{c.title}</h3>
                {c.summary ? <p>{c.summary}</p> : null}
                <div className="row tiny faint" style={{ gap: 6 }}>{(c.concepts ?? []).slice(0, 4).map((k) => <span key={k.title}>{k.title}</span>)}</div>
              </button>
            ))}
          </div>
        )
      ) : null}

      {tab === 'reading' ? (
        <div className="academy2-list">
          {[['m-accounting','会计与财报'],['m-finance','公司金融与估值'],['m-macro','宏观与利率'],['m-markets','市场与投资'],['m-strategy','战略与商业模式'],['m-ops','运营与供应链'],['m-tech','产业与技术'],['m-history','商业史']].map(([mid, label]) => {
            const items = (books.data?.items ?? []).filter((b) => b.module_id === mid);
            if (!items.length) return null;
            return (
              <section key={mid} className="reading-shelf">
                <h3 className="front-section">{label}</h3>
                {(() => {
                  const groups = new Map<string, Book[]>();
                  for (const b of items) {
                    const base = b.title.replace(/\s*第\s*\d+\s*章\s*$/, '').trim();
                    groups.set(base, [...(groups.get(base) ?? []), b]);
                  }
                  return [...groups.entries()].map(([base, bs]) => (
                    <div key={base} className="lib-row">
                      <span>{base}{bs.length > 1 ? `（${bs.length} 章）` : ''}</span>
                      <span className="tiny faint">
                        {bs[0].license}
                        {bs[0].source_url ? <> · <a href={bs[0].source_url} target="_blank" rel="noreferrer">打开教材 ↗</a></> : null}
                      </span>
                    </div>
                  ));
                })()}
              </section>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
