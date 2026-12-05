import { useEffect, useMemo, useState } from 'react';
import { cmd } from '../../shared/api/client.ts';
import { useCommand } from '../../shared/api/useCommand.ts';
import type { ArticleListItem } from '../../shared/api/types.ts';
import { Badge, Card, CardHead, Empty, ErrorNote, Loading } from '../../shared/design-system/ui.tsx';
import { timeAgo } from '../../shared/format.ts';
import { ReaderPane, StoryRow } from './ReaderPane.tsx';
import { AiPanel } from '../../shared/ai/AiPanel.tsx';
import type { AiResult } from '../../shared/ai/types.ts';

type Tab = 'feed' | 'explore' | 'events' | 'library';
type ListResponse = { items: ArticleListItem[]; total: number };
type EventRow = {
  eventId: string; type: string; title: string; occurredAt: string; importance: number;
  articleCount: number; leadArticleId: string | null; summary: string | null;
};

const EVENT_LABEL: Record<string, string> = {
  earnings: '财报', mna: '并购', legal: '法律', regulation: '监管',
  product: '产品', personnel: '人事', capital: '资本运作', news: '新闻', macro: '宏观',
};

const TABS: Array<{ key: Tab; label: string; hint: string }> = [
  { key: 'feed', label: '信息流', hint: '浏览、筛选与阅读' },
  { key: 'explore', label: '发现', hint: '来源、主题与订阅' },
  { key: 'events', label: '事件', hint: '多来源对照' },
  { key: 'library', label: '文库', hint: '稍后读、历史与高亮' },
];

export function NewsPage({ initialArticle, initialTab }: { initialArticle?: string; initialTab?: string }) {
  const [tab, setTab] = useState<Tab>(() => {
    const allowed: Tab[] = ['feed', 'explore', 'events', 'library'];
    return allowed.includes(initialTab as Tab) ? (initialTab as Tab) : 'feed';
  });
  const [selected, setSelected] = useState<string | null>(initialArticle ?? null);
  const [topic, setTopic] = useState<string | undefined>(undefined);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-kicker">News</div>
          <h1 className="page-title">资讯</h1>
          <p className="page-sub">
            发现、订阅、阅读与核查。只保存标题、摘要与原文链接；事件对照会标明独立来源数量，不把转载当交叉验证。
          </p>
        </div>
        <div className="seg" role="tablist" aria-label="资讯视图">
          {TABS.map((t) => (
            <button key={t.key} role="tab" aria-selected={tab === t.key} aria-pressed={tab === t.key} onClick={() => setTab(t.key)} title={t.hint}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'feed' ? (
        <FeedView
          selected={selected}
          onSelect={setSelected}
          topic={topic}
          onTopic={(t) => { setTopic(t); }}
        />
      ) : null}
      {tab === 'explore' ? <ExploreView onOpenTopic={(t) => { setTopic(t); setTab('feed'); }} /> : null}
      {tab === 'events' ? <EventsView onOpenArticle={(id) => { setSelected(id); setTab('feed'); }} /> : null}
      {tab === 'library' ? <LibraryView onOpenArticle={(id) => { setSelected(id); setTab('feed'); }} /> : null}
    </div>
  );
}

function FeedView({
  selected,
  onSelect,
  topic,
  onTopic,
}: {
  selected: string | null;
  onSelect: (id: string) => void;
  topic?: string;
  onTopic: (t: string | undefined) => void;
}) {
  const [query, setQuery] = useState('');
  const [hours, setHours] = useState(168);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);

  const payload = useMemo(
    () => ({ query: query || undefined, hours, unreadOnly, savedOnly, topic, limit: 60 }),
    [query, hours, unreadOnly, savedOnly, topic],
  );
  const { data, error, loading, reload } = useCommand<ListResponse>('news.list', payload);

  useEffect(() => {
    if (!selected && data?.items.length) onSelect(data.items[0].articleId);
  }, [data, selected, onSelect]);

  return (
    <>
      <div className="row wrap" style={{ marginBottom: 16, gap: 8 }}>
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
            <button key={h} aria-pressed={hours === h} onClick={() => setHours(h)}>
              {h === 720 ? '30 天' : `${h / 24} 天`}
            </button>
          ))}
        </div>
        <button className="btn" aria-pressed={unreadOnly} onClick={() => setUnreadOnly((v) => !v)}>仅未读</button>
        <button className="btn" aria-pressed={savedOnly} onClick={() => setSavedOnly((v) => !v)}>稍后读</button>
        {topic ? (
          <button className="btn" onClick={() => onTopic(undefined)}>主题：{topic} ✕</button>
        ) : null}
        <span className="tiny faint">{data ? `${data.total} 条` : ''}</span>
        <span className="spacer" />
        <button className="btn" onClick={reload} disabled={loading}>{loading ? '载入中…' : '刷新'}</button>
      </div>

      {error ? <ErrorNote message={error.message} /> : null}

      <div className="grid two">
        <Card>
          <CardHead title="信息流" meta={data ? `${data.items.length} / ${data.total}` : undefined} />
          <div className="card-pad" style={{ paddingTop: 2, paddingBottom: 4 }}>
            {loading && !data ? (
              <Loading lines={8} />
            ) : !data?.items.length ? (
              <Empty title="没有符合条件的条目" hint="放宽时间范围、清除主题筛选，或到「发现」检查订阅来源。" />
            ) : (
              <div className="story-list">
                {data.items.map((item) => (
                  <StoryRow key={item.articleId} item={item} active={item.articleId === selected} onClick={() => onSelect(item.articleId)} />
                ))}
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHead title="阅读" meta={selected ? '原文在来源站点' : undefined} />
          {selected ? (
            <ReaderPane articleId={selected} onChanged={reload} />
          ) : (
            <Empty title="选择一篇报道" hint="左侧条目会在此显示摘要、关联实体与高亮操作。" />
          )}
        </Card>
      </div>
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
                <button key={t.topic} className="btn sm" onClick={() => onOpenTopic(t.topic)}>
                  {t.topic} · {t.n}
                </button>
              ))}
            </div>
          ) : (
            <Empty title="还没有可归类的条目" hint="运行一次新闻同步后，主题会按标题关键词自动归类。" />
          )}
          <p className="tiny faint" style={{ marginTop: 12 }}>
            主题是确定性规则（财报、并购、利率、AI 芯片、能源、监管、汇率、市场），可在测试中复核；不是模型猜测。
          </p>
        </div>
      </Card>
    </div>
  );
}

function EventsView({ onOpenArticle }: { onOpenArticle: (id: string) => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const list = useCommand<{ items: EventRow[] }>('news.events', { hours: 720 });

  return (
    <div className="grid two">
      <Card>
        <CardHead title="事件" meta={list.data ? `${list.data.items.length} 个` : undefined} />
        <div className="card-pad" style={{ paddingTop: 6 }}>
          {list.loading && !list.data ? <Loading lines={6} /> : null}
          {!list.loading && !list.data?.items.length ? (
            <Empty title="还没有形成事件" hint="需要同一事件的多篇报道，或一条明确重要（≥3）的报道。" />
          ) : null}
          <div className="story-list">
            {list.data?.items.map((e) => (
              <button
                key={e.eventId}
                className="story"
                onClick={() => setSelected(e.eventId)}
                style={{ background: selected === e.eventId ? 'var(--surface-2)' : undefined, borderRadius: 6, paddingLeft: 8, paddingRight: 8 }}
              >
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
        <Badge tone={data.independentReports < data.articles.length ? 'warn' : 'ok'}>
          独立报道 {data.independentReports} / {data.articles.length} 篇
        </Badge>
      </div>
      <h3 className="serif" style={{ fontSize: 19, margin: '8px 0 4px', fontWeight: 500 }}>{data.title}</h3>
      <p className="tiny faint" style={{ marginBottom: 10 }}>
        独立报道数按标题相似度聚类：同一通讯社稿件被多家转载时只计一篇。
      </p>
      <div className="row" style={{ marginBottom: 6 }}>
        <button className="btn sm" onClick={runAi} disabled={aiBusy || !ai.data?.configured} title={ai.data?.configured ? '比较多篇报道，引用需通过原文校验' : '未配置模型密钥'}>
          {aiBusy ? '生成中…' : 'AI 对比报道'}
        </button>
        {!ai.data?.configured ? <span className="tiny faint">未配置密钥，保持关闭</span> : null}
      </div>
      {aiResult ? <AiPanel result={aiResult} onClose={() => setAiResult(null)} /> : null}
      <div className="story-list">
        {data.articles.map((a) => (
          <StoryRow key={a.articleId} item={a} active={false} onClick={() => onOpenArticle(a.articleId)} />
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
                {data.saved.map((a) => <StoryRow key={a.articleId} item={a} active={false} onClick={() => onOpenArticle(a.articleId)} />)}
              </div>
            ) : (
              <Empty title="还没有稍后读" hint="在阅读面板点击「稍后读」，条目会保存在本地。" />
            )}
          </div>
        </Card>
        <Card>
          <CardHead title="阅读历史" meta={`${data?.read.length ?? 0} 篇`} />
          <div className="card-pad" style={{ paddingTop: 4 }}>
            {data?.read.length ? (
              <div className="story-list">
                {data.read.slice(0, 20).map((a) => <StoryRow key={a.articleId} item={a} active={false} onClick={() => onOpenArticle(a.articleId)} />)}
              </div>
            ) : (
              <Empty title="还没有阅读记录" hint="标记已读的条目会出现在这里。" />
            )}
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
                  <blockquote style={{ borderLeft: '2px solid var(--accent)', margin: 0, paddingLeft: 10, fontSize: 13 }}>
                    {h.quote}
                  </blockquote>
                  <button className="btn ghost sm" style={{ marginTop: 4, paddingLeft: 0 }} onClick={() => onOpenArticle(h.articleId)}>
                    {h.articleTitle.slice(0, 48)}… · {timeAgo(h.createdAt)}
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="还没有高亮" hint="在阅读面板选中摘要文字后点击「高亮所选」。" />
          )}
        </div>
      </Card>
    </div>
  );
}
