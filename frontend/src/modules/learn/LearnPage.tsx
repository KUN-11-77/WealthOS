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

export function LearnPage({ initialId }: { initialId?: string }) {
  const lessons = useCommand<{ items: Lesson[] }>('lesson.list');
  const [selected, setSelected] = useState<string | null>(initialId ?? null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'chart' | 'case'>('all');

  useEffect(() => { if (!selected && lessons.data?.items.length) setSelected(lessons.data.items[0].lessonId); }, [lessons.data, selected]);

  const active = lessons.data?.items.find((l) => l.lessonId === selected) ?? lessons.data?.items[0];

  const generate = async () => {
    setBusy(true); setNote(null);
    try {
      const r = await cmd<{ status: string; message?: string; lessonId: string | null }>('lesson.generate', {});
      if (r.status === 'ok') { lessons.reload(); if (r.lessonId) setSelected(r.lessonId); }
      else setNote(r.message ?? r.status);
    } catch { setNote('生成失败'); } finally { setBusy(false); }
  };

  return (
    <div className="learn-layout">
      <aside className="learn-rail">
        <div className="row" style={{ marginBottom: 8 }}>
          <span className="kicker">教材 · 每 3 小时一节</span>
          <span className="spacer" />
          <button className="btn sm" onClick={generate} disabled={busy}>{busy ? '备课中…' : '讲一节'}</button>
          <button className="btn ghost sm" onClick={async () => { setBusy(true); try { const r = await cmd<{ status: string; lessonId: string | null; message?: string }>('lesson.generateChart', { symbol: 'NVDA' }); if (r.status === 'ok') { lessons.reload(); if (r.lessonId) setSelected(r.lessonId); } else setNote(r.message ?? r.status); } finally { setBusy(false); } }} disabled={busy}>K 线课</button>
        </div>
        <div className="row" style={{ gap: 4, marginBottom: 9 }}>
          {([['all', '全部'], ['chart', '图表课'], ['case', '案例课']] as const).map(([k, label]) => (
            <button key={k} className={`chip ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>
        {note ? <div className="tiny" style={{ color: 'var(--accent)', marginBottom: 6 }}>{note}</div> : null}
        {lessons.loading && !lessons.data ? <Loading lines={6} /> : null}
        {!lessons.loading && !lessons.data?.items.length ? <Empty title="还没有课程" hint="点「现在讲一节」，从课程库里选一个概念和一个真实案例。" /> : null}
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
      </aside>

      <main className="learn-main">
        {active ? <LessonView lesson={active} /> : <Card><CardHead title="学习" /><div className="card-pad"><Empty title="选一节课" hint="每节 5–8 分钟：一个概念，一个真实案例，一条反方。" /></div></Card>}
      </main>
    </div>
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
          <div className="kicker">先讲清楚这个概念</div>
          <p className="lesson-body">{p.conceptPlain}</p>
          <div className="kicker" style={{ marginTop: 18 }}>案例</div>
          <p className="lesson-body">{p.caseNarrative}</p>
        </section>
        <aside className="lesson-side">
          <div className="kicker">机制</div>
          <ol className="mechanism">
            {p.mechanism.map((m, i) => (
              <li key={i}><span className="mech-num">{String(i + 1).padStart(2, '0')}</span>{m}</li>
            ))}
          </ol>
          {lesson.facts.length ? (
            <>
              <div className="kicker" style={{ marginTop: 14 }}>关键数字</div>
              <ul className="facts">{lesson.facts.slice(0, 4).map((f, i) => <li key={i}>{f}</li>)}</ul>
            </>
          ) : null}
        </aside>
      </div>

      <div className="lesson-callout">
        <div><b>教材怎么说</b>{p.textbookSays}</div>
        <div><b>反方 / 不确定</b>{p.counterpoint}</div>
      </div>
      <p className="lesson-takeaway">{p.takeaway}</p>
      <div className="lesson-questions">
        <div className="kicker">留给你验证</div>
        <ol>{p.questions.map((q, i) => <li key={i}>{q}</li>)}</ol>
      </div>
      <div className="lesson-sources tiny faint">
        来源：{lesson.sources.map((s, i) => <a key={i} href={s.url} target="_blank" rel="noreferrer">{s.label}</a>)}
        {lesson.caseTitle ? <span> · 案例：{lesson.caseTitle}</span> : null}
      </div>
    </article>
  );
}
