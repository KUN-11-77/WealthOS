import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { cmd } from '../../shared/api/client.ts';
import { useCommand } from '../../shared/api/useCommand.ts';
import type { ArticleListItem } from '../../shared/api/types.ts';
import { Badge, Card, CardHead, Empty, ErrorNote, Loading } from '../../shared/design-system/ui.tsx';
import { timeAgo } from '../../shared/format.ts';
import { ReaderPane } from './ReaderPane.tsx';
import { StoryVisual } from '../../shared/design-system/visuals.tsx';
import { AiPanel } from '../../shared/ai/AiPanel.tsx';
import type { AiResult } from '../../shared/ai/types.ts';
import { RefreshButton } from '../../shared/design-system/RefreshButton.tsx';

type Tab = 'feed' | 'explore' | 'events' | 'library';
type ListResponse = { items: ArticleListItem[]; total: number };
type EventRow = {
  eventId: string; type: string; title: string; occurredAt: string; importance: number;
  articleCount: number; leadArticleId: string | null; summary: string | null;
};

const EVENT_LABEL: Record<string, string> = {
  earnings: '财报', mna: '并购', legal: '法律', regulation: '监管',
  product: '产品', personnel: '人事', capital: '资本运作', news: '新闻', macro: '宏观', rates: '利率',
};

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'feed', label: '信息流' },
  { key: 'explore', label: '发现' },
  { key: 'events', label: '事件' },
  { key: 'library', label: '文库' },
];

export function NewsPage({ initialArticle, initialTab, initialEvent }: { initialArticle?: string; initialTab?: string; initialEvent?: string }) {
  const [tab, setTab] = useState<Tab>(() => (TABS.some((t) => t.key === initialTab) ? (initialTab as Tab) : 'feed'));
  const [selected, setSelected] = useState<string | null>(initialArticle ?? null);
  const [reading, setReading] = useState(Boolean(initialArticle));
  const [topic, setTopic] = useState<string | undefined>(undefined);
  const [sourceId, setSourceId] = useState<string | undefined>(undefined);

  // Deep links from the palette / Today must work even when News is already mounted.
  useEffect(() => {
    if (initialArticle) {
      setSelected(initialArticle);
      setReading(true);
      setTab('feed');
    }
  }, [initialArticle]);

  useEffect(() => {
    if (initialTab && TABS.some((t) => t.key === initialTab)) setTab(initialTab as Tab);
  }, [initialTab]);

  const openArticle = (id: string) => {
    setSelected(id);
    setReading(true);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-kicker">News</div>
          <h1 className="page-title">资讯</h1>
          <p className="page-sub">
            发现、订阅与阅读。只保存标题、摘要与原文链接；事件对照会标明独立来源数量，不把转载当交叉验证。
          </p>
        </div>
        {reading ? (
          <button className="btn" onClick={() => setReading(false)}>← 返回列表</button>
        ) : (
          <div className="seg" role="tablist" aria-label="资讯视图">
            {TABS.map((t) => (
              <button key={t.key} role="tab" aria-selected={tab === t.key} aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>{t.label}</button>
            ))}
          </div>
        )}
      </div>

      {reading && selected ? (
        <div className="reader-page">
          <ReaderPane articleId={selected} onChanged={() => undefined} />
        </div>
      ) : (
        <>
          {tab === 'feed' ? (
            <div className="news-layout">
              <NewsSidebar sourceId={sourceId} onSource={setSourceId} topic={topic} onTopic={setTopic} />
              <div className="news-feed">
                <FeedView selected={selected} onOpen={openArticle} topic={topic} onTopic={setTopic} sourceId={sourceId} />
              </div>
            </div>
          ) : null}
          {tab === 'explore' ? <ExploreView onOpenTopic={(t) => { setTopic(t); setTab('feed'); }} /> : null}
          {tab === 'events' ? <EventsView onOpenArticle={openArticle} initialEventId={initialEvent} /> : null}
          {tab === 'library' ? <LibraryView onOpenArticle={openArticle} /> : null}
        </>
      )}
    </div>
  );
}

function NewsSidebar({ sourceId, onSource, topic, onTopic }: {
  sourceId?: string;
  onSource: (id: string | undefined) => void;
  topic?: string;
  onTopic: (t: string | undefined) => void;
}) {
  const { data } = useCommand<{ sources: Array<{ sourceId: string; name: string; enabled: boolean; articleCount: number; tier: number }>; topics: Array<{ topic: string; n: number }> }>('news.explore');
  return (
    <aside className="news-rail">
      <div className="news-rail-title">订阅源</div>
      <button className="news-rail-item" aria-pressed={!sourceId} onClick={() => onSource(undefined)}>
        <span>全部来源</span>
      </button>
      {data?.sources.filter((s) => s.enabled).map((s) => (
        <button key={s.sourceId} className="news-rail-item" aria-pressed={sourceId === s.sourceId} onClick={() => onSource(s.sourceId)}>
          <span className="clamp-1">{s.name}</span>
          <span className="tiny faint">{s.articleCount}</span>
        </button>
      ))}
      <div className="news-rail-title" style={{ marginTop: 12 }}>主题</div>
      {data?.topics.slice(0, 10).map((t) => (
        <button key={t.topic} className="news-rail-item" aria-pressed={topic === t.topic} onClick={() => onTopic(topic === t.topic ? undefined : t.topic)}>
          <span className="clamp-1">{t.topic}</span>
          <span className="tiny faint">{t.n}</span>
        </button>
      ))}
    </aside>
  );
}

function FeedView({
  selected,
  onOpen,
  topic,
  onTopic,
  sourceId,
}: {
  selected: string | null;
  onOpen: (id: string) => void;
  topic?: string;
  onTopic: (t: string | undefined) => void;
  sourceId?: string;
}) {
  const PAGE = 20;
  const [query, setQuery] = useState('');
  const [hours, setHours] = useState(168);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<ArticleListItem[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const sentinel = useRef<HTMLDivElement | null>(null);

  const payload = useMemo(
    () => ({ query: query || undefined, hours, unreadOnly, savedOnly, topic, sourceIds: sourceId ? [sourceId] : undefined, limit: PAGE, offset: (page - 1) * PAGE }),
    [query, hours, unreadOnly, savedOnly, topic, sourceId, page],
  );
  const { data, error, loading, reload } = useCommand<ListResponse>('news.list', payload);

  const syncAndReload = async () => {
    setSyncing(true);
    setSyncNote(null);
    try {
      const result = await cmd<{ results: Array<{ kind: string; ok: boolean; items: number }> }>('system.sync', { kinds: ['news'] });
      const r = result.results[0];
      setSyncNote(r ? `${r.ok ? '同步完成' : '部分来源失败'} · 新增 ${r.items} 条` : '同步完成');
      reload();
    } catch {
      setSyncNote('同步失败，稍后重试');
    } finally {
      setSyncing(false);
    }
  };

  // Infinite scroll: load the next page when the sentinel becomes visible.
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !hasMoreRef.current || loading) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) setPage((p) => p + 1);
    }, { rootMargin: '400px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [loading, items.length]);

  // Reset the accumulated list whenever the filters change.
  useEffect(() => {
    setPage(1);
    setItems([]);
  }, [query, hours, unreadOnly, savedOnly, topic]);

  useEffect(() => {
    if (!data) return;
    setItems((prev) => {
      const seen = new Set(prev.map((i) => i.articleId));
      const merged = page === 1 ? [] : [...prev];
      if (page === 1) seen.clear();
      for (const item of data.items) {
        if (!seen.has(item.articleId)) {
          merged.push(item);
          seen.add(item.articleId);
        }
      }
      return merged;
    });
  }, [data, page]);

  const hasMore = (data?.total ?? 0) > items.length;
  const hasMoreRef = useRef(hasMore);
  hasMoreRef.current = hasMore;

  return (
    <>
      <div className="row wrap" style={{ marginBottom: 14, gap: 8 }}>
        <input
          className="input"
          style={{ maxWidth: 300 }}
          placeholder="搜索标题或摘要…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="搜索资讯"
        />
        <div className="seg" role="group" aria-label="时间范围">
          {[24, 72, 168, 720].map((h) => (
            <button key={h} aria-pressed={hours === h} onClick={() => setHours(h)}>{h === 720 ? '30 天' : `${h / 24} 天`}</button>
          ))}
        </div>
        <button className="btn" aria-pressed={unreadOnly} onClick={() => setUnreadOnly((v) => !v)}>仅未读</button>
        <button className="btn" aria-pressed={savedOnly} onClick={() => setSavedOnly((v) => !v)}>稍后读</button>
        {topic ? <button className="btn" onClick={() => onTopic(undefined)}>主题：{topic} ✕</button> : null}
        <span className="tiny faint">{data ? `${items.length} / ${data.total}` : ''}</span>
        <span className="spacer" />
        {syncNote ? <span className="tiny faint">{syncNote}</span> : null}
        <RefreshButton busy={syncing || loading} onClick={syncAndReload} label="同步并刷新" />
      </div>

      {error ? <ErrorNote message={error.message} /> : null}

      {loading && page === 1 && !items.length ? (
        <div className="news-grid">{Array.from({ length: 6 }).map((_, i) => <Card key={i} className="card-pad"><Loading lines={3} /></Card>)}</div>
      ) : !items.length ? (
        <Card><Empty title="没有符合条件的条目" hint="放宽时间范围、清除主题筛选，或到「发现」检查订阅来源。" /></Card>
      ) : (
        <>
          <div className="news-grid">
            {items.map((item, index) => {
              const prev = items[index - 1];
              const showDay = !prev || dayKey(prev.publishedAt) !== dayKey(item.publishedAt);
              return (
              <Fragment key={item.articleId}>
                {showDay ? <div className="day-sep">{dayLabel(item.publishedAt)}</div> : null}
                <button
                  className={`news-card${item.articleId === selected ? ' active' : ''}`}
                  onClick={async () => {
                    await cmd('news.setState', { articleId: item.articleId, read: true }).catch(() => undefined);
                    onOpen(item.articleId);
                  }}
                >
                <StoryVisual imageUrl={item.imageUrl} topic={item.topic} source={item.source} title={item.title} height={132} width="100%" radius={0} showLabel />
                <div className="news-card-body">
                  <div className="news-meta">
                    <span>{item.source}</span>
                    <span>·</span>
                    <span>{timeAgo(item.publishedAt)}</span>
                    {item.topic ? <><span>·</span><span>{item.topic}</span></> : null}
                    {!item.read ? <span className="badge accent" style={{ marginLeft: 'auto', padding: '0 5px' }}>新</span> : null}
                  </div>
                  <h3 className="news-title clamp-3">{item.title}</h3>
                  {item.summary ? <p className="news-dek clamp-2">{item.summary}</p> : null}
                </div>
                </button>
              </Fragment>
              );
            })}
          </div>
          <div ref={sentinel} className="row" style={{ justifyContent: 'center', marginTop: 18 }}>
            {hasMore ? (
              <button className="btn" onClick={() => setPage((p) => p + 1)} disabled={loading}>
                {loading ? '载入中…' : `加载更多（${items.length}/${data?.total ?? 0}）`}
              </button>
            ) : (
              <span className="tiny faint">已到末尾</span>
            )}
          </div>
        </>
      )}
    </>
  );
}

function ExploreView({ onOpenTopic }: { onOpenTopic: (topic: string) => void }) {
  const { data, error, loading, reload } = useCommand<{
    sources: Array<{ sourceId: string; name: string; provider: string; tier: number; topics: string; enabled: boolean; licenseNote: string | null; lastFetchAt: string | null; lastStatus: string | null; articleCount: number }>;
    topics: Array<{ topic: string; n: number }>;
  }>('news.explore');
  const [busy, setBusy] = useState<string | null>(null);

  const toggle = async (sourceId: string, enabled: boolean) => {
    setBusy(sourceId);
    try {
      await cmd('news.setSource', { sourceId, enabled });
      reload();
    } finally {
      setBusy(null);
    }
  };

  if (error) return <ErrorNote message={error.message} />;
  if (loading && !data) return <Card className="card-pad"><Loading lines={6} /></Card>;

  return (
    <div className="grid two">
      <Card>
        <CardHead title="来源与订阅" meta={`${data?.sources.filter((s) => s.enabled).length ?? 0} / ${data?.sources.length ?? 0} 已订阅`} />
        <div className="card-pad" style={{ paddingTop: 8 }}>
          <div className="stack" style={{ gap: 10 }}>
            {data?.sources.map((s) => (
              <div key={s.sourceId} className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <strong style={{ fontSize: 13.5 }}>{s.name}</strong>
                    <Badge tone={s.tier === 1 ? 'accent' : undefined}>Tier {s.tier}</Badge>
                    {s.lastStatus === 'error' ? <Badge tone="bad">抓取失败</Badge> : null}
                  </div>
                  <div className="tiny faint">
                    {s.provider} · {s.articleCount} 篇 · {s.lastFetchAt ? `更新于 ${timeAgo(s.lastFetchAt)}` : '未抓取'}
                  </div>
                  {s.licenseNote ? <div className="tiny faint">{s.licenseNote}</div> : null}
                </div>
                <button className="btn sm" aria-pressed={s.enabled} disabled={busy === s.sourceId} onClick={() => toggle(s.sourceId, !s.enabled)}>
                  {s.enabled ? '已订阅' : '订阅'}
                </button>
              </div>
            ))}
          </div>
          <p className="tiny faint" style={{ marginTop: 12 }}>
            Tier 1 为官方原始资料（事实确认），Tier 3 为媒体（事件发现）。取消订阅只停止新增抓取，历史条目保留。
          </p>
        </div>
      </Card>

      <Card>
        <CardHead title="主题" meta="按标题规则归类" />
        <div className="card-pad">
          {data?.topics.length ? (
            <div className="pill-row">
              {data.topics.map((t) => (
                <button key={t.topic} className="btn sm" onClick={() => onOpenTopic(t.topic)}>{t.topic} · {t.n}</button>
              ))}
            </div>
          ) : <Empty title="还没有可归类的条目" hint="运行一次新闻同步后，主题会按标题关键词自动归类。" />}
          <p className="tiny faint" style={{ marginTop: 12 }}>
            主题是确定性规则（财报、并购、利率、AI 芯片、能源、监管、汇率、市场），可在测试中复核。
          </p>
        </div>
      </Card>
    </div>
  );
}

function EventsView({ onOpenArticle, initialEventId }: { onOpenArticle: (id: string) => void; initialEventId?: string }) {
  const [selected, setSelected] = useState<string | null>(initialEventId ?? null);
  const list = useCommand<{ items: EventRow[] }>('news.events', { hours: 720 });

  return (
    <div className="grid two">
      <Card>
        <CardHead title="事件" meta={list.data ? `${list.data.items.length} 个` : undefined} />
        <div className="card-pad" style={{ paddingTop: 6 }}>
          {list.loading && !list.data ? <Loading lines={6} /> : null}
          {!list.loading && !list.data?.items.length ? <Empty title="还没有形成事件" hint="需要同一事件的多篇报道，或一条明确重要（≥3）的报道。" /> : null}
          <div className="story-list">
            {list.data?.items.map((e) => (
              <button key={e.eventId} className="story" onClick={() => setSelected(e.eventId)} style={{ background: selected === e.eventId ? 'var(--surface-2)' : undefined, borderRadius: 6, paddingLeft: 8, paddingRight: 8 }}>
                <div className="row wrap" style={{ gap: 6 }}>
                  <Badge tone={e.importance >= 4 ? 'accent' : undefined}>{EVENT_LABEL[e.type] ?? e.type}</Badge>
                  <span className="tiny faint">{e.articleCount} 篇 · {timeAgo(e.occurredAt)}</span>
                </div>
                <h3 className="story-title clamp-2" style={{ marginTop: 4 }}>{e.title}</h3>
              </button>
            ))}
          </div>
        </div>
      </Card>
      <Card>
        <CardHead title="事件对照" meta={selected ? '独立来源与叙事差异' : undefined} />
        {selected ? <EventDetail eventId={selected} onOpenArticle={onOpenArticle} /> : <Empty title="选择一个事件" hint="对照各媒体报道，区分独立报道与转载。" />}
      </Card>
    </div>
  );
}

function EventDetail({ eventId, onOpenArticle }: { eventId: string; onOpenArticle: (id: string) => void }) {
  const ai = useCommand<{ configured: boolean }>('intelligence.status');
  const [aiResult, setAiResult] = useState<AiResult | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const runAi = async () => {
    setAiBusy(true);
    try {
      setAiResult(await cmd<AiResult>('intelligence.compare', { eventId }));
    } finally {
      setAiBusy(false);
    }
  };
  const { data, error, loading } = useCommand<{
    eventId: string; type: string; title: string; occurredAt: string; importance: number;
    sourceCount: number; independentReports: number;
    articles: ArticleListItem[];
  }>('news.event', { eventId }, [eventId]);

  if (error) return <div className="card-pad"><ErrorNote message={error.message} /></div>;
  if (loading && !data) return <div className="card-pad"><Loading lines={5} /></div>;
  if (!data) return null;

  return (
    <div className="card-pad">
      <div className="row wrap" style={{ gap: 6 }}>
        <Badge tone="accent">{EVENT_LABEL[data.type] ?? data.type}</Badge>
        <Badge>{data.sourceCount} 个来源</Badge>
        <Badge tone={data.independentReports < data.articles.length ? 'warn' : 'ok'}>独立报道 {data.independentReports} / {data.articles.length} 篇</Badge>
      </div>
      <h3 className="serif" style={{ fontSize: 19, margin: '8px 0 4px', fontWeight: 500 }}>{data.title}</h3>
      <p className="tiny faint" style={{ marginBottom: 10 }}>独立报道数按标题相似度聚类：同一通讯社稿件被多家转载时只计一篇。</p>
      <div className="row" style={{ marginBottom: 6 }}>
        <button className="btn sm" onClick={runAi} disabled={aiBusy || !ai.data?.configured} title={ai.data?.configured ? '比较多篇报道，引用需通过原文校验' : '未配置模型密钥'}>
          {aiBusy ? '生成中…' : 'AI 对比报道'}
        </button>
      </div>
      {aiResult ? <AiPanel result={aiResult} onClose={() => setAiResult(null)} /> : null}
      <div className="story-list">
        {data.articles.map((a) => (
          <button key={a.articleId} className="story" onClick={() => onOpenArticle(a.articleId)} style={{ textAlign: 'left' }}>
            <h3 className="story-title clamp-2" style={{ fontSize: 15 }}>{a.title}</h3>
            <div className="story-meta"><span>{a.source}</span><span>·</span><span>{timeAgo(a.publishedAt)}</span></div>
          </button>
        ))}
      </div>
    </div>
  );
}

function LibraryView({ onOpenArticle }: { onOpenArticle: (id: string) => void }) {
  const { data, error, loading } = useCommand<{
    saved: ArticleListItem[];
    read: ArticleListItem[];
    highlights: Array<{ highlightId: string; quote: string; comment: string | null; createdAt: string; articleId: string; articleTitle: string }>;
  }>('news.library');

  if (error) return <ErrorNote message={error.message} />;
  if (loading && !data) return <Card className="card-pad"><Loading lines={6} /></Card>;

  return (
    <div className="grid two">
      <div className="stack" style={{ gap: 16 }}>
        <Card>
          <CardHead title="稍后读" meta={`${data?.saved.length ?? 0} 篇`} />
          <div className="card-pad" style={{ paddingTop: 4 }}>
            {data?.saved.length ? (
              <div className="story-list">
                {data.saved.map((a) => (
                  <button key={a.articleId} className="story" onClick={() => onOpenArticle(a.articleId)} style={{ textAlign: 'left' }}>
                    <h3 className="story-title clamp-2" style={{ fontSize: 15 }}>{a.title}</h3>
                    <div className="story-meta"><span>{a.source}</span><span>·</span><span>{timeAgo(a.publishedAt)}</span></div>
                  </button>
                ))}
              </div>
            ) : <Empty title="还没有稍后读" hint="在阅读面板点击「稍后读」，条目会保存在本地。" />}
          </div>
        </Card>
        <Card>
          <CardHead title="阅读历史" meta={`${data?.read.length ?? 0} 篇`} />
          <div className="card-pad" style={{ paddingTop: 4 }}>
            {data?.read.length ? (
              <div className="story-list">
                {data.read.slice(0, 20).map((a) => (
                  <button key={a.articleId} className="story" onClick={() => onOpenArticle(a.articleId)} style={{ textAlign: 'left' }}>
                    <h3 className="story-title clamp-2" style={{ fontSize: 15 }}>{a.title}</h3>
                    <div className="story-meta"><span>{a.source}</span><span>·</span><span>{timeAgo(a.publishedAt)}</span></div>
                  </button>
                ))}
              </div>
            ) : <Empty title="还没有阅读记录" hint="标记已读的条目会出现在这里。" />}
          </div>
        </Card>
      </div>
      <Card>
        <CardHead title="高亮" meta={`${data?.highlights.length ?? 0} 条`} />
        <div className="card-pad">
          {data?.highlights.length ? (
            <div className="stack" style={{ gap: 10 }}>
              {data.highlights.map((h) => (
                <div key={h.highlightId}>
                  <blockquote style={{ borderLeft: '2px solid var(--accent)', margin: 0, paddingLeft: 10, fontSize: 13 }}>{h.quote}</blockquote>
                  <button className="btn ghost sm" style={{ marginTop: 4, paddingLeft: 0 }} onClick={() => onOpenArticle(h.articleId)}>
                    {h.articleTitle.slice(0, 48)}… · {timeAgo(h.createdAt)}
                  </button>
                </div>
              ))}
            </div>
          ) : <Empty title="还没有高亮" hint="在阅读面板选中摘要文字后点击「高亮所选」。" />}
        </div>
      </Card>
    </div>
  );
}


function dayKey(iso: string | null): string {
  if (!iso) return 'unknown';
  return iso.slice(0, 10);
}

function dayLabel(iso: string | null): string {
  if (!iso) return '时间未知';
  const key = dayKey(iso);
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  if (key === today) return '今天';
  if (key === yesterday) return '昨天';
  return new Date(`${key}T00:00:00Z`).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short', timeZone: 'UTC' });
}
