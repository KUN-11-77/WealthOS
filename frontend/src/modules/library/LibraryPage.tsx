import { useState } from 'react';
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
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Array<{ book_id: string; title: string; page_no: number; snippet: string }>>([]);
  const [searching, setSearching] = useState(false);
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
