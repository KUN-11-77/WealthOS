import { useEffect, useMemo, useState } from 'react';
import { cmd } from '../../shared/api/client.ts';
import { useCommand } from '../../shared/api/useCommand.ts';
import type { Article, ArticleListItem } from '../../shared/api/types.ts';
import { Badge, Card, CardHead, Empty, ErrorNote, Loading } from '../../shared/design-system/ui.tsx';
import { fmtDate, timeAgo } from '../../shared/format.ts';

type ListResponse = { items: ArticleListItem[]; total: number };

export function NewsPage({ initialArticle }: { initialArticle?: string }) {
  const [query, setQuery] = useState('');
  const [hours, setHours] = useState(72);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [starredOnly, setStarredOnly] = useState(false);
  const [selected, setSelected] = useState<string | null>(initialArticle ?? null);

  const payload = useMemo(
    () => ({ query: query || undefined, hours, unreadOnly, starredOnly, limit: 60 }),
    [query, hours, unreadOnly, starredOnly],
  );
  const { data, error, loading, reload } = useCommand<ListResponse>('news.list', payload);

  useEffect(() => {
    if (!selected && data?.items.length) setSelected(data.items[0].articleId);
  }, [data, selected]);

  const toggle = async (patch: { read?: boolean; starred?: boolean }) => {
    if (!selected) return;
    await cmd('news.setState', { articleId: selected, ...patch });
    reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-kicker">News</div>
          <h1 className="page-title">资讯</h1>
          <p className="page-sub">按来源、时间与阅读状态筛选；只保存标题、摘要与原文链接，正文请在来源站点阅读。</p>
        </div>
        <div className="row">
          <button className="btn" onClick={reload} disabled={loading}>
            {loading ? '载入中…' : '刷新'}
          </button>
        </div>
      </div>

      <div className="row wrap" style={{ marginBottom: 16, gap: 8 }}>
        <input
          className="input"
          style={{ maxWidth: 320 }}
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
        <button className="btn" aria-pressed={unreadOnly} onClick={() => setUnreadOnly((v) => !v)}>
          {unreadOnly ? '仅未读' : '全部'}
        </button>
        <button className="btn" aria-pressed={starredOnly} onClick={() => setStarredOnly((v) => !v)}>
          ★ 收藏
        </button>
        <span className="tiny faint">{data ? `${data.total} 条` : ''}</span>
      </div>

      {error ? <ErrorNote message={error.message} /> : null}

      <div className="grid two">
        <Card>
          <CardHead title="信息流" meta={data ? `${data.items.length} / ${data.total}` : undefined} />
          <div className="card-pad" style={{ paddingTop: 2, paddingBottom: 4 }}>
            {loading && !data ? (
              <Loading lines={8} />
            ) : !data?.items.length ? (
              <Empty title="没有符合条件的条目" hint="放宽时间范围，或运行一次新闻同步。" />
            ) : (
              <div className="story-list">
                {data.items.map((item) => (
                  <button
                    key={item.articleId}
                    className="story"
                    onClick={() => setSelected(item.articleId)}
                    style={{ background: selected === item.articleId ? 'var(--surface-2)' : undefined, borderRadius: 6, paddingLeft: 8, paddingRight: 8 }}
                  >
                    <div className="row" style={{ gap: 6 }}>
                      {!item.read ? <span className="badge accent" style={{ padding: '0 5px' }}>新</span> : null}
                      {item.starred ? <span style={{ color: 'var(--warning)' }}>★</span> : null}
                      <span className="tiny faint">{item.source}</span>
                      <span className="tiny faint">·</span>
                      <span className="tiny faint">{timeAgo(item.publishedAt)}</span>
                    </div>
                    <h3 className="story-title clamp-2" style={{ marginTop: 3 }}>
                      {item.title}
                    </h3>
                    {item.summary ? <p className="summary clamp-2">{item.summary}</p> : null}
                  </button>
                ))}
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHead title="阅读" meta={selected ? '原文在来源站点' : undefined} />
          {selected ? (
            <ArticleReader articleId={selected} onStateChange={toggle} />
          ) : (
            <Empty title="选择一篇报道" hint="左侧列表中的条目会在此显示摘要与关联实体。" />
          )}
        </Card>
      </div>
    </div>
  );
}

function ArticleReader({ articleId, onStateChange }: { articleId: string; onStateChange: (p: { read?: boolean; starred?: boolean }) => void }) {
  const { data, error, loading } = useCommand<Article>('news.get', { articleId }, [articleId]);

  if (error) return <ErrorNote message={error.message} />;
  if (loading && !data) return <div className="card-pad"><Loading lines={6} /></div>;
  if (!data) return null;

  return (
    <article className="card-pad">
      <div className="row wrap" style={{ gap: 6 }}>
        <Badge>{data.source}</Badge>
        <span className="tiny faint">{fmtDate(data.publishedAt, { dateStyle: 'medium', timeStyle: 'short' } as Intl.DateTimeFormatOptions)}</span>
        {data.read ? <Badge tone="ok">已读</Badge> : <Badge tone="accent">未读</Badge>}
        {data.starred ? <Badge tone="warn">★ 收藏</Badge> : null}
      </div>
      <h2 className="serif" style={{ fontSize: 24, lineHeight: 1.25, margin: '10px 0 8px' }}>
        {data.title}
      </h2>
      {data.summary ? <p className="reading" style={{ fontSize: 14.5 }}>{data.summary}</p> : <p className="small muted">该来源只提供标题与链接。</p>}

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
      <div className="row wrap">
        <a className="btn primary" href={data.url} target="_blank" rel="noreferrer">
          打开原文 ↗
        </a>
        <button className="btn" onClick={() => onStateChange({ read: !data.read })}>
          {data.read ? '标记未读' : '标记已读'}
        </button>
        <button className="btn" onClick={() => onStateChange({ starred: !data.starred })}>
          {data.starred ? '取消收藏' : '收藏'}
        </button>
      </div>
      <p className="tiny faint" style={{ marginTop: 12 }}>
        许可：{data.licenseStatus === 'link-only' ? '仅标题、摘要与链接（不做全文转载）' : data.licenseStatus} · 正文状态：{data.bodyStatus}
      </p>
    </article>
  );
}
