import { useEffect, useState } from 'react';
import { useCommand } from '../../shared/api/useCommand.ts';
import { cmd } from '../../shared/api/client.ts';
import { timeAgo } from '../../shared/format.ts';

type Book = { book_id: string; title: string; license: string; module_id: string | null };
type Note = { noteId: string; title: string; updatedAt: string; tags: string[] };
type Lesson = { lessonId: string; title: string; concept: { title: string } | null; createdAt: string };
type Article = { articleId: string; title: string; source: string; publishedAt: string };
type View = { caseId: string; symbol: string | null; question: string; status: string; statement: string | null; due: boolean };

export function LibraryPage() {
  const books = useCommand<{ items: Book[] }>('kb.books');
  const notes = useCommand<{ items: Note[] }>('knowledge.notes');
  const lessons = useCommand<{ items: Lesson[] }>('lesson.list');
  const library = useCommand<{ saved: Article[]; read: Article[] }>('news.library');
  const views = useCommand<{ items: View[] }>('knowledge.viewpoints');
  const stats = useCommand<{ golden: number; approved: number; rejected: number; published: number; target: number }>('editorial.stats');
  const jobs = useCommand<{ items: Array<{ jobId: string; kind: string; status: string; result: { title?: string } | null; error: string | null; createdAt: string }> }>('job.list', { limit: 6 });
  const [symbol, setSymbol] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Array<{ book_id: string; title: string; page_no: number; snippet: string }>>([]);
  const [searching, setSearching] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!jobs.data?.items.some((j) => j.status === 'queued' || j.status === 'running')) return;
    const t = setInterval(() => jobs.reload(), 5000);
    return () => clearInterval(t);
  }, [jobs.data]);
  const queue = useCommand<{ items: Array<{ packetId: string; title: string; verdict: string | null; decision: string | null; qualityScore: number | null; copyeditScore?: number | null; issues: Array<{ severity: string; type: string }>; briefingId: string | null }> }>('editorial.queue', { limit: 8 });
  const weekly = useCommand<{ weekStart: string; weekEnd: string; concepts: Array<{ conceptId: string; title: string; status: string | null; lessonTitle: string | null }>; questions: string[]; stats: { concepts: number; mastered: number; studied: number; lessons: number }; nextWeek: string[] }>('weekly.review');
  const modules = useCommand<{ modules: Array<{ moduleId: string; title: string }> }>('curriculum.tree');
  const moduleName = new Map((modules.data?.modules ?? []).map((m) => [m.moduleId, m.title]));

  const byModule = new Map<string, Book[]>();
  for (const b of books.data?.items ?? []) {
    const k = b.module_id ?? 'other';
    byModule.set(k, [...(byModule.get(k) ?? []), b]);
  }

  return (
    <div className="library">
      <header className="front-masthead">
        <div className="front-eyebrow">LIBRARY · 我的图书馆</div>
        <h1 className="front-name">Library</h1>
        <div className="front-dateline">
          <span>{books.data?.items.length ?? 0} 本教材</span>
          <span>{notes.data?.items.length ?? 0} 条笔记</span>
          <span>{lessons.data?.items.length ?? 0} 节课</span>
        </div>
      </header>

      <section className="weekly" style={{ borderTopColor: 'var(--line-strong)' }}>
        <div className="weekly-head">
          <h3 className="front-section">SEARCH · 知识库检索</h3>
          <span className="tiny faint">按主题/术语查教材原文</span>
        </div>
        <div className="row" style={{ gap: 8, margin: '8px 0' }}>
          <input className="input" placeholder="如 capital expenditure / 折现 / 护城河" value={query}
            onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && query.trim()) { setSearching(true); cmd<{ items: Array<{ book_id: string; title: string; page_no: number; snippet: string }> }>('kb.pages', { q: query.trim(), limit: 8 }).then((r) => setHits(r.items)).finally(() => setSearching(false)); } }} />
          <button className="btn sm" disabled={!query.trim() || searching} onClick={async () => { setSearching(true); try { const r = await cmd<{ items: Array<{ book_id: string; title: string; page_no: number; snippet: string }> }>('kb.pages', { q: query.trim(), limit: 8 }); setHits(r.items); } finally { setSearching(false); } }}>{searching ? '检索中…' : '检索'}</button>
        </div>
        {hits.map((h, i) => (
          <div key={i} className="lib-row">
            <span>{h.snippet.replace(/\n/g, ' ').slice(0, 120)}</span>
            <span className="tiny faint">{h.title} · 第 {h.page_no} 页</span>
          </div>
        ))}
      </section>

      <section className="weekly" style={{ borderTopColor: 'var(--ink)' }}>
        <div className="weekly-head">
          <h3 className="front-section">NEW ANALYSIS · 提交新稿</h3>
          <span className="tiny faint">后台队列，单篇约 10–30 秒</span>
        </div>
        <div className="row" style={{ gap: 8, margin: '8px 0' }}>
          <input className="input" placeholder="代码，如 NVDA / JPM / XOM" value={symbol}
            onChange={(e) => setSymbol(e.target.value.toUpperCase())} style={{ maxWidth: 220 }} />
          <button className="btn primary sm" disabled={!symbol.trim()} onClick={async () => {
            setNote(null);
            try {
              await cmd('job.submit', { ref: symbol.trim(), title: `${symbol.trim()} 当日` });
              setNote(`已提交 ${symbol.trim()}`);
              setSymbol('');
              jobs.reload();
            } catch { setNote('提交失败'); }
          }}>生成分析</button>
          {note ? <span className="tiny" style={{ color: 'var(--accent)' }}>{note}</span> : null}
        </div>
        {jobs.data?.items.length ? (
          <div>
            {jobs.data.items.map((j) => (
              <div key={j.jobId} className="lib-row">
                <span>{j.result?.title ?? (j.error ? `失败：${j.error}` : `${j.kind} · ${j.status}`)}</span>
                <span className="tiny faint">{j.status === 'ok' ? '完成' : j.status === 'running' ? '生成中…' : j.status === 'queued' ? '排队中' : '失败'}</span>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {stats.data ? (
        <div className="row tiny faint" style={{ gap: 14, margin: '2px 0 14px' }}>
          <span>黄金样本 <b style={{ color: 'var(--accent)' }}>{stats.data.golden}</b> / {stats.data.target}</span>
          <span>已认可 {stats.data.approved}</span>
          <span>已发布 {stats.data.published}</span>
          <span>已退回 {stats.data.rejected}</span>
        </div>
      ) : null}

      {queue.data?.items.length ? (
        <section className="weekly" style={{ borderTopColor: 'var(--accent)' }}>
          <div className="weekly-head">
            <h3 className="front-section">EDITORIAL QUEUE · 待编辑</h3>
            <span className="tiny faint">认可 / 退回 / 设为黄金样本</span>
          </div>
          <div className="queue-list">
            {queue.data.items.map((q) => (
              <div key={q.packetId} className="queue-row">
                <div className="queue-main">
                  <span className="tiny faint">{q.verdict ?? '—'} · 质量 {q.qualityScore ?? '—'} · 文风 {q.copyeditScore ?? '—'} · {q.issues.filter((i) => i.severity === 'high').length} 项高严重度</span>
                  <div>{q.title}</div>
                </div>
                <div className="queue-actions">
                  {(['approve', 'golden', 'reject'] as const).map((d) => (
                    <button key={d} className={`btn ghost sm ${q.decision === d ? 'active' : ''}`} disabled={q.decision === d}
                      onClick={async () => { await cmd('editorial.decide', { packetId: q.packetId, decision: d }); queue.reload(); }}>
                      {d === 'approve' ? '认可' : d === 'golden' ? '黄金' : '退回'}
                    </button>
                  ))}
                  {q.briefingId ? (
                    <button className="btn ghost sm" onClick={async () => { await cmd('briefing.hide', { briefingId: q.briefingId, reason: 'editorial' }); queue.reload(); }}>下架</button>
                  ) : null}
                  <span className="tiny faint">{q.decision ? (q.decision === 'approve' ? '已认可' : q.decision === 'golden' ? '黄金样本' : '已退回') : '待定'}</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {weekly.data ? (
        <section className="weekly">
          <div className="weekly-head">
            <h3 className="front-section">WEEKLY REVIEW · 本周复盘</h3>
            <span className="tiny faint">{weekly.data.weekStart} — {weekly.data.weekEnd} · {weekly.data.stats.concepts} 个概念 · {weekly.data.stats.lessons} 节课</span>
          </div>
          <div className="weekly-grid" style={{ gridTemplateColumns: '1.2fr 0.8fr' }}>
            <div>
              <div className="kicker">本周概念</div>
              {weekly.data.concepts.map((c) => (
                <div key={c.conceptId} className="lib-row">
                  <span>{c.title}{c.status === 'mastered' ? ' · 已掌握' : ''}</span>
                  <span className="tiny faint">{c.lessonTitle?.slice(0, 18) ?? ''}</span>
                </div>
              ))}
            </div>
            <div>
              <div className="kicker">下周</div>
              <div className="front-small">{weekly.data.nextWeek.join(' · ') || '按 syllabus 继续'}</div>
            </div>
          </div>
        </section>
      ) : null}

      <div className="library-grid">
        <section>
          <h3 className="front-section">BOOKSHELF · 书架</h3>
          {[...byModule.entries()].map(([mod, list]) => (
            <div key={mod} className="shelf-group">
              <div className="shelf-label">{moduleName.get(mod) ?? '其他'}</div>
              {list.map((b) => (
                <div key={b.book_id} className="shelf-row">
                  <span>{b.title}</span>
                  <span className="tiny faint">{b.license}</span>
                </div>
              ))}
            </div>
          ))}
        </section>

        <aside>
          <section>
            <h3 className="front-section">NOTES · 笔记</h3>
            {(notes.data?.items ?? []).slice(0, 8).map((n) => (
              <div key={n.noteId} className="lib-row">
                <span>{n.title}</span>
                <span className="tiny faint">{timeAgo(n.updatedAt)}</span>
              </div>
            ))}
            {!notes.data?.items.length ? <div className="front-note">还没有笔记。</div> : null}
          </section>

          <section>
            <h3 className="front-section">LESSONS · 已生成的课</h3>
            {(lessons.data?.items ?? []).slice(0, 6).map((l) => (
              <div key={l.lessonId} className="lib-row">
                <span>{l.title}</span>
                <span className="tiny faint">{l.concept?.title ?? ''}</span>
              </div>
            ))}
          </section>

          <section>
            <h3 className="front-section">VIEWPOINTS · 观点</h3>
            {(views.data?.items ?? []).slice(0, 5).map((v) => (
              <div key={v.caseId} className="lib-row">
                <span>{v.symbol ?? '主题'} · {v.statement ?? v.question.slice(0, 24)}</span>
                <span className="tiny faint">{v.due ? '待复核' : '跟踪中'}</span>
              </div>
            ))}
          </section>

          <section>
            <h3 className="front-section">SAVED · 收藏</h3>
            {(library.data?.saved ?? []).slice(0, 5).map((a) => (
              <div key={a.articleId} className="lib-row">
                <span>{a.title}</span>
                <span className="tiny faint">{a.source}</span>
              </div>
            ))}
            {!library.data?.saved?.length ? <div className="front-note">在资讯里点收藏，会出现在这里。</div> : null}
          </section>
        </aside>
      </div>
    </div>
  );
}
