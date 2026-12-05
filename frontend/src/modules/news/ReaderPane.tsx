import { useState } from 'react';
import { cmd } from '../../shared/api/client.ts';
import { useCommand } from '../../shared/api/useCommand.ts';
import type { Article, ArticleListItem } from '../../shared/api/types.ts';
import { Badge, Empty, ErrorNote, Loading } from '../../shared/design-system/ui.tsx';
import { fmtDate, timeAgo } from '../../shared/format.ts';
import { LeadVisual, StoryVisual } from '../../shared/design-system/visuals.tsx';
import { AiPanel } from '../../shared/ai/AiPanel.tsx';
import type { AiResult } from '../../shared/ai/types.ts';

export type ReaderContext = { articleId: string; onChanged: () => void };

/**
 * Reader: link-only sources show the licensed summary and a prominent original link.
 * Selection → highlight, and "记笔记" writes a real note linked back to the article.
 */
export function ReaderPane({ articleId, onChanged }: ReaderContext) {
  const { data, error, loading, reload } = useCommand<Article>('news.get', { articleId }, [articleId]);
  const highlights = useCommand<{ items: Array<{ highlightId: string; quote: string; comment: string | null; createdAt: string }> }>(
    'news.highlights',
    { articleId },
    [articleId],
  );
  const [selection, setSelection] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteBody, setNoteBody] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const ai = useCommand<{ configured: boolean; spendUsd: number }>('intelligence.status');
  const [aiResult, setAiResult] = useState<AiResult | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [caseBusy, setCaseBusy] = useState(false);

  const createCase = async () => {
    const company = data?.entities.find((e) => e.type === 'company');
    setCaseBusy(true);
    try {
      const result = await cmd<{ caseId: string; symbol: string | null }>('research.case.create', {
        question: `这条报道意味着什么：${data?.title.slice(0, 60) ?? ''}`,
        symbol: company?.id,
        scope: 'company',
      });
      if (result.symbol) window.location.hash = `#/research/${result.symbol}?tab=cases`;
    } finally {
      setCaseBusy(false);
    }
  };

  const runAi = async () => {
    setAiBusy(true);
    try {
      const result = await cmd<AiResult>('intelligence.summarize', { articleId });
      setAiResult(result);
    } finally {
      setAiBusy(false);
    }
  };

  if (error) return <div className="card-pad"><ErrorNote message={error.message} /></div>;
  if (loading && !data) return <div className="card-pad"><Loading lines={6} /></div>;
  if (!data) return null;

  const toggleState = async (patch: Record<string, boolean>) => {
    await cmd('news.setState', { articleId, ...patch });
    reload();
    onChanged();
  };

  const toggleSaved = async () => {
    await cmd('news.save', { articleId, saved: !data.saved });
    reload();
    onChanged();
  };

  const addHighlight = async () => {
    if (!selection.trim()) {
      setStatus('先在摘要中选中一段文字');
      return;
    }
    await cmd('news.addHighlight', { articleId, quote: selection.trim() });
    setSelection('');
    setStatus('已保存高亮');
    highlights.reload();
  };

  const saveNote = async () => {
    const body = `> ${selection.trim() || data.title}\n\n${noteBody}\n\n来源：[${data.source}](${data.url}) · ${data.publishedAt ?? ''}`;
    await cmd('knowledge.saveNote', { title: `摘记：${data.title.slice(0, 60)}`, bodyMd: body });
    setNoteOpen(false);
    setNoteBody('');
    setStatus('已保存为笔记');
  };

  return (
    <article className="card-pad">
      <div className="row wrap" style={{ gap: 6 }}>
        <Badge>{data.source}</Badge>
        {data.topic ? <Badge>{data.topic}</Badge> : null}
        <span className="tiny faint">{fmtDate(data.publishedAt, { dateStyle: 'medium', timeStyle: 'short' } as Intl.DateTimeFormatOptions)}</span>
        {data.readingMinutes ? <span className="tiny faint">· 约 {data.readingMinutes} 分钟</span> : null}
        {data.read ? <Badge tone="ok">已读</Badge> : <Badge tone="accent">未读</Badge>}
        {data.saved ? <Badge tone="warn">稍后读</Badge> : null}
      </div>

      <h2 className="serif" style={{ fontSize: 24, lineHeight: 1.25, margin: '10px 0 8px' }}>
        <a href={data.url} target="_blank" rel="noreferrer">{data.title}</a>
      </h2>
      <LeadVisual imageUrl={data.imageUrl} topic={data.topic} source={data.source} title={data.title} />

      {data.summary ? (
        <p
          className="reading"
          style={{ fontSize: 14.5 }}
          onMouseUp={() => setSelection(window.getSelection()?.toString() ?? '')}
        >
          {data.summary}
        </p>
      ) : (
        <p className="small muted">该来源只提供标题与链接，按许可不展示正文。</p>
      )}

      {data.eventId ? <EventLink eventId={data.eventId} /> : null}

      {data.entities.length ? (
        <div className="pill-row" style={{ marginTop: 14 }}>
          {data.entities.map((e) => (
            <Badge key={`${e.type}-${e.id}`}>
              {e.type === 'company' ? '公司' : e.type === 'event' ? '事件' : '标的'} · {e.name}
            </Badge>
          ))}
        </div>
      ) : null}

      <div className="hairline" style={{ margin: '16px 0 12px' }} />
      <div className="row wrap" style={{ gap: 6 }}>
        <a className="btn primary" href={data.url} target="_blank" rel="noreferrer">打开原文 ↗</a>
        <button className="btn" aria-pressed={data.saved} onClick={toggleSaved}>{data.saved ? '取消稍后读' : '稍后读'}</button>
        <button className="btn" onClick={() => toggleState({ read: !data.read })}>{data.read ? '标记未读' : '标记已读'}</button>
        <button className="btn" onClick={() => toggleState({ starred: !data.starred })}>{data.starred ? '取消收藏' : '收藏'}</button>
        <button className="btn" onClick={addHighlight}>高亮所选</button>
        <button className="btn" onClick={() => setNoteOpen((v) => !v)}>记笔记</button>
        <button className="btn" onClick={createCase} disabled={caseBusy || !data.entities.some((e) => e.type === 'company')} title={data.entities.some((e) => e.type === 'company') ? '以该报道相关公司创建研究案例' : '该报道未关联公司'}>
          {caseBusy ? '创建中…' : '以此建研究'}
        </button>
        <button
          className="btn"
          onClick={runAi}
          disabled={aiBusy || !ai.data?.configured}
          title={ai.data?.configured ? '仅基于本文摘要生成，引用需通过原文校验' : '未配置模型密钥，不生成内容'}
        >
          {aiBusy ? '生成中…' : 'AI 摘要'}
        </button>
      </div>
      {!ai.data?.configured ? <p className="tiny faint" style={{ marginTop: 6 }}>未配置 DEEPSEEK_API_KEY，AI 功能保持关闭。</p> : null}
      {aiResult ? <AiPanel result={aiResult} onClose={() => setAiResult(null)} /> : null}
      {status ? <p className="tiny" style={{ color: 'var(--positive)', marginTop: 6 }}>{status}</p> : null}

      {noteOpen ? (
        <div className="stack" style={{ gap: 6, marginTop: 10 }}>
          <textarea
            className="input"
            rows={3}
            placeholder={selection ? `围绕「${selection.slice(0, 40)}…」写点什么` : '写下你的判断或待验证问题'}
            value={noteBody}
            onChange={(e) => setNoteBody(e.target.value)}
          />
          <div className="row">
            <button className="btn primary sm" onClick={saveNote} disabled={!noteBody.trim()}>保存笔记</button>
            <button className="btn ghost sm" onClick={() => setNoteOpen(false)}>取消</button>
          </div>
        </div>
      ) : null}

      {highlights.data?.items.length ? (
        <div style={{ marginTop: 14 }}>
          <div className="kicker" style={{ marginBottom: 4 }}>高亮 ({highlights.data.items.length})</div>
          {highlights.data.items.map((h) => (
            <blockquote key={h.highlightId} style={{ borderLeft: '2px solid var(--accent)', margin: '6px 0', padding: '2px 0 2px 10px', fontSize: 12.5, color: 'var(--ink-soft)' }}>
              {h.quote}
            </blockquote>
          ))}
        </div>
      ) : null}

      <p className="tiny faint" style={{ marginTop: 12 }}>
        许可：{data.licenseStatus === 'link-only' ? '仅标题、摘要与链接（不转载正文）' : data.licenseStatus} · 正文状态：{data.bodyStatus}
      </p>
    </article>
  );
}

export function StoryRow({ item, active, onClick }: { item: ArticleListItem; active: boolean; onClick: () => void }) {
  return (
    <button
      className="story"
      onClick={onClick}
      style={{
        background: active ? 'var(--surface-2)' : undefined,
        borderRadius: 6,
        paddingLeft: 8,
        paddingRight: 8,
        display: 'flex',
        gap: 12,
        alignItems: 'flex-start',
        textAlign: 'left',
      }}
    >
      <StoryVisual imageUrl={item.imageUrl} topic={item.topic} source={item.source} title={item.title} height={56} width={84} showLabel />
      <span style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span className="row wrap" style={{ gap: 6 }}>
          {!item.read ? <span className="badge accent" style={{ padding: '0 5px' }}>新</span> : null}
          {item.saved ? <span className="tiny" style={{ color: 'var(--warning)' }}>◷</span> : null}
          {item.starred ? <span style={{ color: 'var(--warning)' }}>★</span> : null}
          <span className="tiny faint">{item.source}</span>
          <span className="tiny faint">·</span>
          <span className="tiny faint">{timeAgo(item.publishedAt)}</span>
          {item.topic ? <><span className="tiny faint">·</span><span className="tiny faint">{item.topic}</span></> : null}
        </span>
        <span className="story-title clamp-2" style={{ marginTop: 2 }}>{item.title}</span>
        {item.summary ? <span className="summary clamp-2">{item.summary}</span> : null}
      </span>
    </button>
  );
}

export function EmptyFeed({ title, hint }: { title: string; hint?: string }) {
  return <Empty title={title} hint={hint} />;
}


function EventLink({ eventId }: { eventId: string }) {
  const { data } = useCommand<{ title: string; articles: Array<{ articleId: string }>; sourceCount: number; independentReports: number }>(
    'news.event',
    { eventId },
    [eventId],
  );
  if (!data) return null;
  return (
    <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
      <span className="badge accent">同事件 {data.articles.length} 篇</span>
      <span className="tiny faint">{data.sourceCount} 个来源 · 独立报道 {data.independentReports} 篇</span>
      <button className="btn ghost sm" onClick={() => { window.location.hash = `#/news?tab=events&event=${eventId}`; }}>查看事件对照 →</button>
    </div>
  );
}
