import { useState } from 'react';
import { useCommand } from '../../shared/api/useCommand.ts';
import { cmd } from '../../shared/api/client.ts';
import type { TodayDigest } from '../../shared/api/types.ts';
import { Badge, Card, CardHead, Empty, ErrorNote, Loading } from '../../shared/design-system/ui.tsx';
import { fmtPct, fmtPrice, freshnessLabel, signClass, timeAgo } from '../../shared/format.ts';
import { LeadVisual, StoryVisual } from '../../shared/design-system/visuals.tsx';
import { Sparkline } from '../../shared/design-system/ui.tsx';
import { RefreshButton } from '../../shared/design-system/RefreshButton.tsx';
import { FlipClock } from '../../shared/design-system/FlipClock.tsx';

type Briefing = {
  briefingId: string;
  title: string;
  topicKind: string;
  topicRef: string | null;
  payload: {
    title: string; whatHappened?: string; whyItMatters?: string;
    mechanism?: string[]; terms?: Array<{ term: string; plain: string }>;
    watch?: string[]; uncertainties?: string[];
    dek?: string; body?: string[]; counterpoint?: string;
  };
  citations: Array<{ sourceId: string; quote: string; url: string; source: string }>;
  createdAt: string;
  costUsd: number;
};

type DailyQuote = {
  quoteId: string; textZh: string; textEn: string | null; author: string; source: string | null;
  year: number | null; tags: string[]; note: string | null; verified: boolean; index: number; total: number;
};

const EVENT_LABEL: Record<string, string> = {
  earnings: '财报', mna: '并购', legal: '法律', regulation: '监管',
  product: '产品', personnel: '人事', news: '新闻', macro: '宏观',
};

export function TodayPage({ navigate }: { navigate: (to: string) => void }) {
  const { data, error, loading, reload } = useCommand<TodayDigest>('today.digest');
  const [quoteOffset, setQuoteOffset] = useState(0);
  const quote = useCommand<DailyQuote>('today.quote', { offset: quoteOffset }, [quoteOffset]);
  const briefings = useCommand<{ items: Briefing[] }>('briefing.today');
  const [briefBusy, setBriefBusy] = useState(false);
  const [briefNote, setBriefNote] = useState<string | null>(null);
  const watch = useCommand<{ items: Array<{ symbol: string; name: string; type: string; quote: { price: number; changePct: number | null; freshness: string; asOf: string } | null; spark: number[] }> }>('markets.watchlist');
  const alerts = useCommand<{ items: Array<{ alertId: string; symbol: string; direction: 'above' | 'below'; threshold: number; lastState: string | null; price: number | null }> }>(
    'markets.alerts',
  );
  const triggered = alerts.data?.items.filter((a) => a.lastState === 'triggered') ?? [];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-kicker">
            {new Date().toLocaleDateString('zh-CN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
          </div>
          <h1 className="page-title">今日</h1>
          <p className="page-sub">
            {data ? data.marketNote : '正在读取本地数据…'}
          </p>
        </div>
        <FlipClock />
          <RefreshButton busy={loading} onClick={reload} label="刷新" lastUpdated={data ? new Date(data.generatedAt).toLocaleTimeString('zh-CN', { hour12: false }) : null} />
      </div>

      {error ? <ErrorNote message={error.message} hint="本地核心服务可能在重启；稍后重试。" /> : null}

      {quote.data ? (
        <section className="quote-hero">
          <div className="quote-mark" aria-hidden>“</div>
          <blockquote>{quote.data.textZh}</blockquote>
          {quote.data.textEn ? <p className="quote-en">{quote.data.textEn}</p> : null}
          <div className="quote-meta">
            <span className="quote-author">— {quote.data.author}</span>
            {quote.data.source ? <span>{quote.data.source}{quote.data.year ? `, ${quote.data.year}` : ''}</span> : null}
            {quote.data.verified ? <span className="badge ok">已核</span> : <span className="badge warn">待核</span>}
            <span className="spacer" />
            <button className="btn ghost sm" onClick={() => setQuoteOffset((v) => v + 1)}>换一条</button>
            <button className="btn ghost sm" onClick={() => setQuoteOffset(Math.floor(Math.random() * (quote.data?.total ?? 1)))}>随机</button>
            <span className="tiny faint">{quote.data.index} / {quote.data.total}</span>
          </div>
          {quote.data.note ? <p className="quote-note">{quote.data.note}</p> : null}
        </section>
      ) : null}

      <section className="briefings">
        <div className="row" style={{ marginBottom: 8 }}>
          <span className="kicker">今日解读 · 带你读懂市场与新闻</span>
          <span className="spacer" />
          {briefNote ? <span className="tiny faint">{briefNote}</span> : null}
          <button
            className="btn sm"
            disabled={briefBusy}
            onClick={async () => {
              setBriefBusy(true);
              setBriefNote(null);
              try {
                const r = await cmd<{ results: Array<{ status: string; title: string | null }> }>('briefing.generate', { limit: 2 });
                const ok = r.results.filter((x) => x.status === 'ok').length;
                setBriefNote(`已生成 ${ok} 篇`);
                briefings.reload();
              } catch {
                setBriefNote('生成失败');
              } finally {
                setBriefBusy(false);
              }
            }}
          >
            {briefBusy ? 'DeepSeek 解读中…' : '生成解读'}
          </button>
        </div>
        {briefings.data?.items.length ? (
          <div className="brief-grid">
            {briefings.data.items.map((b) => b.payload.body?.length ? (
              <article key={b.briefingId} className="analysis">
                <div className="analysis-kicker">新闻分析 · {b.topicKind === 'mover' ? b.topicRef : b.topicKind}</div>
                <h2 className="analysis-title">{b.payload.title}</h2>
                {b.payload.dek ? <p className="analysis-dek">{b.payload.dek}</p> : null}
                <div className="analysis-body">
                  {b.payload.body.map((para, i) => <p key={i}>{para}</p>)}
                </div>
                {b.payload.counterpoint ? <div className="analysis-counter"><b>反方</b>{b.payload.counterpoint}</div> : null}
                {b.payload.watch?.length ? (
                  <div className="analysis-watch"><div className="kicker">接下来看什么</div><ul>{b.payload.watch.map((w, i) => <li key={i}>{w}</li>)}</ul></div>
                ) : null}
                <div className="brief-sources tiny faint">
                  来源：{[...new Map(b.citations.map((c) => [c.source + (c.url ?? ''), c])).values()].map((c, i) => c.url ? <a key={i} href={c.url} target="_blank" rel="noreferrer">{c.source}</a> : <span key={i}>{c.source}</span>)}
                </div>
              </article>
            ) : (
              <article key={b.briefingId} className="brief-card">
                <h3 className="brief-title">{b.payload.title || b.title}</h3>
                <p className="brief-para"><b>发生了什么</b>{b.payload.whatHappened}</p>
                <p className="brief-para"><b>为什么重要</b>{b.payload.whyItMatters}</p>
                {(b.payload.mechanism ?? []).length ? (
                  <div className="brief-mech">
                    <span className="kicker">传导机制</span>
                    <ol>{(b.payload.mechanism ?? []).map((m, i) => <li key={i}>{m}</li>)}</ol>
                  </div>
                ) : null}
                {(b.payload.terms ?? []).length ? (
                  <div className="brief-terms">
                    {(b.payload.terms ?? []).map((t) => (
                      <span key={t.term} className="brief-term" title={t.plain}><b>{t.term}</b> {t.plain}</span>
                    ))}
                  </div>
                ) : null}
                {(b.payload.watch ?? []).length ? <p className="tiny muted"><b>接下来看什么：</b>{(b.payload.watch ?? []).join('；')}</p> : null}
                {(b.payload.uncertainties ?? []).length ? <p className="tiny faint"><b>不确定：</b>{(b.payload.uncertainties ?? []).join('；')}</p> : null}
                <div className="brief-sources tiny faint">
                  来源：{[...new Map(b.citations.map((c) => [c.source + (c.url ?? ''), c])).values()].map((c, i) => c.url ? <a key={i} href={c.url} target="_blank" rel="noreferrer">{c.source}</a> : <span key={i}>{c.source}</span>)}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>还没有今日解读。点击“生成解读”，DeepSeek 会基于本地新闻与行情生成一篇带引用的学习材料。</p>
        )}
      </section>

      {watch.data?.items.length ? (
        <div className="market-strip">
          {watch.data.items.slice(0, 8).map((w) => (
            <button key={w.symbol} className="market-chip" onClick={() => navigate(`#/research/${w.symbol}`)} title={w.name}>
              <div className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
                <span style={{ fontWeight: 600, fontSize: 12 }}>{w.symbol}</span>
                <span className={`num tiny ${signClass(w.quote?.changePct)}`}>{fmtPct(w.quote?.changePct)}</span>
              </div>
              <Sparkline values={w.spark.slice(-24)} width={112} height={22} />
              <div className="num tiny muted">{fmtPrice(w.quote?.price)}</div>
            </button>
          ))}
        </div>
      ) : null}

      {loading && !data ? (
        <Card className="card-pad">
          <Loading lines={6} />
        </Card>
      ) : data ? (
        data.headlines.length === 0 ? (
          <Card>
            <Empty
              title="今天还没有可核验的内容"
              hint={data.emptyReason ?? '先运行一次新闻同步。'}
              action={
                <button className="btn primary" onClick={() => navigate('#/settings')}>
                  前往同步
                </button>
              }
            />
          </Card>
        ) : (
          <div className="grid two">
            <div className="stack" style={{ gap: 16 }}>
              {data.headlines[0] ? (
                <Card>
                  <article className="lead-story">
                    <div className="row" style={{ gap: 8 }}>
                      <Badge tone="accent">编辑精选</Badge>
                      <span className="tiny faint">{data.headlines[0].reason}</span>
                    </div>
                    <LeadVisual
                      imageUrl={data.headlines[0].imageUrl}
                      topic={data.headlines[0].topic}
                      source={data.headlines[0].source}
                      title={data.headlines[0].title}
                    />
                    <h2>
                      <a href={data.headlines[0].url} target="_blank" rel="noreferrer">
                        {data.headlines[0].title}
                      </a>
                    </h2>
                    {data.headlines[0].summary ? <p className="dek clamp-3">{data.headlines[0].summary}</p> : null}
                    <div className="byline">
                      <span>{data.headlines[0].source}</span>
                      <span>·</span>
                      <span>{timeAgo(data.headlines[0].publishedAt)}</span>
                      <span>·</span>
                      <button className="btn ghost sm" onClick={() => navigate('#/news')}>
                        在资讯中打开
                      </button>
                    </div>
                  </article>
                </Card>
              ) : null}

              <Card>
                <CardHead title="其他值得关注" meta={`${Math.max(data.headlines.length - 1, 0)} 条`} />
                <div className="card-pad" style={{ paddingTop: 4, paddingBottom: 6 }}>
                  <div className="story-list">
                    {data.headlines.slice(1).map((h) => (
                      <a key={h.articleId} className="story" href={h.url} target="_blank" rel="noreferrer" style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                        <StoryVisual imageUrl={h.imageUrl} topic={h.topic} source={h.source} title={h.title} height={52} width={78} />
                        <span style={{ minWidth: 0 }}>
                        <h3 className="story-title clamp-2">{h.title}</h3>
                        <div className="story-meta">
                          <span>{h.source}</span>
                          <span>·</span>
                          <span>{timeAgo(h.publishedAt)}</span>
                          <span>·</span>
                          <span className="faint">{h.reason}</span>
                        </div>
                        </span>
                      </a>
                    ))}
                    {data.headlines.length === 1 ? <p className="small muted">没有更多经过整理的条目。</p> : null}
                  </div>
                </div>
              </Card>
            </div>

            <div className="stack" style={{ gap: 16 }}>
              <Card>
                <CardHead title="关注列表" meta="延迟 15 分钟" />
                <table className="data">
                  <tbody>
                    {data.companyFocus.map(({ company, quote }) =>
                      company ? (
                        <tr key={company.companyId} style={{ cursor: 'pointer' }} onClick={() => navigate(`#/research/${company.ticker ?? company.companyId}`)}>
                          <td>
                            <div style={{ fontWeight: 550 }}>{company.ticker}</div>
                            <div className="tiny faint">{company.name}</div>
                          </td>
                          <td className="right num">{fmtPrice(quote?.price)}</td>
                          <td className={`right num ${signClass(quote?.changePct)}`} style={{ width: 78 }}>
                            {fmtPct(quote?.changePct)}
                          </td>
                        </tr>
                      ) : null,
                    )}
                  </tbody>
                </table>
                {!data.companyFocus.length ? <Empty title="关注列表为空" hint="在设置中添加标的。" /> : null}
              </Card>

              <Card>
                <CardHead title="事件" meta="近 72 小时" />
                <div className="card-pad" style={{ paddingTop: 6 }}>
                  {data.events.length ? (
                    <div className="stack" style={{ gap: 12 }}>
                      {data.events.map((e) => (
                        <div key={e.eventId}>
                          <div className="row" style={{ gap: 6 }}>
                            <Badge tone={e.importance >= 4 ? 'accent' : undefined}>{EVENT_LABEL[e.type] ?? e.type}</Badge>
                            <span className="tiny faint">{e.articleCount} 篇 · {timeAgo(e.occurredAt)}</span>
                          </div>
                          <p className="small" style={{ margin: '4px 0 0', lineHeight: 1.4 }}>{e.title}</p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="small muted" style={{ margin: '4px 0 8px' }}>
                      还没有形成多来源事件；单条重要新闻会先进入上方列表。
                    </p>
                  )}
                </div>
              </Card>

              {triggered.length ? (
                <Card>
                  <CardHead title="已触发提醒" meta={`${triggered.length} 条`} />
                  <div className="card-pad" style={{ paddingTop: 6 }}>
                    {triggered.map((a) => (
                      <div key={a.alertId} className="row" style={{ justifyContent: 'space-between', padding: '4px 0' }}>
                        <span className="small">{a.symbol} {a.direction === 'above' ? '≥' : '≤'} {a.threshold}</span>
                        <span className="num small">{a.price?.toFixed(2)}</span>
                      </div>
                    ))}
                    <button className="btn ghost sm" style={{ paddingLeft: 0, marginTop: 4 }} onClick={() => navigate('#/markets?tab=alerts')}>
                      管理提醒 →
                    </button>
                  </div>
                </Card>
              ) : null}

              <Card>
                <CardHead title="数据状态" />
                <div className="card-pad tiny muted stack" style={{ gap: 6 }}>
                  <span>生成时间：{timeAgo(data.generatedAt)}</span>
                  <span>所有标题均来自已登记来源，保留原文链接。</span>
                  <span>行情状态：{freshnessLabel('delayed')}，不做插值。</span>
                </div>
              </Card>
            </div>
          </div>
        )
      ) : null}
    </div>
  );
}
