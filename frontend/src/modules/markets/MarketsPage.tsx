import { useMemo, useState } from 'react';
import { cmd } from '../../shared/api/client.ts';
import { useCommand } from '../../shared/api/useCommand.ts';
import type { Bar, MacroSeries, Quote } from '../../shared/api/types.ts';
import { Badge, Card, CardHead, CandleChart, Empty, ErrorNote, Loading, PriceChart, Sparkline } from '../../shared/design-system/ui.tsx';
import { fmtNum, fmtPct, fmtPrice, fmtQuoteTime, freshnessLabel, marketStatusLabel, quoteAge, signClass } from '../../shared/format.ts';

type WatchRow = {
  symbol: string;
  name: string;
  company: { companyId: string; name: string; ticker: string | null } | null;
  type: string;
  quote: Quote | null;
  spark: number[];
};

type Overview = {
  indices: Array<{ symbol: string; quote: Quote | null }>;
  breadth: { advancers: number; decliners: number; unchanged: number; total: number };
  vix: { date: string; value: number | null } | null;
  rates: Array<{ label: string; seriesId: string; date: string; value: number | null }>;
  dollar: { label: string; date: string; value: number | null };
  commodity: { label: string; date: string; value: number | null };
};

type ScreenerRow = {
  symbol: string; name: string; type: string; quote: Quote | null; spark: number[];
  returns: { w1: number | null; m1: number | null; m3: number | null; ytd: number | null };
};

type AlertRow = {
  alertId: string; symbol: string; direction: 'above' | 'below'; threshold: number;
  note: string | null; enabled: boolean; lastState: string | null; lastTriggeredAt: string | null; price: number | null;
};

type InstrumentRow = { symbol: string; name: string; type: string; watched: boolean };
type Tab = 'desk' | 'screener' | 'heatmap' | 'alerts' | 'macro';

export function MarketsPage({ navigate, initialSymbol, initialTab }: { navigate: (to: string) => void; initialSymbol?: string; initialTab?: string }) {
  const [symbol, setSymbol] = useState(initialSymbol ?? 'AAPL');
  const [range, setRange] = useState(260);
  const [chartType, setChartType] = useState<'line' | 'candle'>('candle');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() => {
    const allowed: Tab[] = ['desk', 'screener', 'heatmap', 'alerts', 'macro'];
    return allowed.includes(initialTab as Tab) ? (initialTab as Tab) : 'desk';
  });

  const watch = useCommand<{ items: WatchRow[] }>('markets.watchlist');
  const bars = useCommand<{ symbol: string; bars: Bar[] }>('markets.bars', { symbol, limit: range }, [symbol, range]);
  const overview = useCommand<Overview>('markets.overview');
  const macro = useCommand<{ items: MacroSeries[] }>('markets.macro');
  const instruments = useCommand<{ items: InstrumentRow[] }>('markets.instruments');

  const selected = useMemo(() => watch.data?.items.find((w) => w.symbol === symbol), [watch.data, symbol]);

  const toggleWatch = async (row: InstrumentRow) => {
    setBusy(row.symbol);
    try {
      await cmd(row.watched ? 'markets.removeInstrument' : 'markets.addInstrument', { symbol: row.symbol });
      watch.reload();
      instruments.reload();
      overview.reload();
    } finally {
      setBusy(null);
    }
  };

  const refresh = () => {
    watch.reload();
    overview.reload();
    macro.reload();
    bars.reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-kicker">Markets</div>
          <h1 className="page-title">市场</h1>
          <p className="page-sub">
            观察变化并理解上下文。行情来自公开延迟接口，逐条标注延迟与交易状态；没有授权时不显示“实时”。
          </p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => setEditing((v) => !v)} aria-pressed={editing}>
            {editing ? '完成编辑' : '编辑关注'}
          </button>
          <button className="btn" onClick={refresh} disabled={watch.loading || overview.loading}>
            {watch.loading ? '刷新中…' : '刷新行情'}
          </button>
        </div>
      </div>

      {watch.error ? <ErrorNote message={watch.error.message} /> : null}

      <div className="row" style={{ marginBottom: 14 }}>
        <div className="seg" role="tablist" aria-label="市场视图">
          {([['desk', '工作台'], ['screener', '筛选器'], ['heatmap', '热力图'], ['alerts', '提醒'], ['macro', '宏观']] as Array<[Tab, string]>).map(([key, label]) => (
            <button key={key} role="tab" aria-selected={tab === key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>
          ))}
        </div>
      </div>

      {tab === 'desk' ? <OverviewStrip overview={overview} /> : null}

      {tab === 'desk' ? (
      <Card style={{ marginBottom: 16 }}>
        <CardHead
          title="关注列表"
          meta={selected?.quote ? `${selected.quote.source} · ${freshnessLabel(selected.quote.freshness)} · ${quoteAge(selected.quote.asOf)}` : undefined}
        />
        {editing ? (
          <div className="card-pad" style={{ paddingBottom: 0 }}>
            <div className="pill-row">
              {instruments.data?.items.map((row) => (
                <button
                  key={row.symbol}
                  className="btn sm"
                  disabled={busy === row.symbol}
                  aria-pressed={row.watched}
                  onClick={() => toggleWatch(row)}
                  title={row.watched ? '从关注列表移除' : '加入关注列表'}
                >
                  {row.watched ? '−' : '+'} {row.symbol}
                </button>
              ))}
            </div>
            <p className="tiny faint" style={{ margin: '8px 0 0' }}>
              新增标的在下一次行情同步后出现报价；同步前显示“无报价”，不会用占位价格。
            </p>
          </div>
        ) : null}
        {watch.loading && !watch.data ? (
          <div className="card-pad"><Loading lines={5} /></div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data">
              <thead>
                <tr>
                  <th>标的</th>
                  <th className="right">最新价</th>
                  <th className="right">涨跌</th>
                  <th className="right">%</th>
                  <th>30 日</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {watch.data?.items.map((row) => (
                  <tr
                    key={row.symbol}
                    onClick={() => setSymbol(row.symbol)}
                    style={{ cursor: 'pointer', background: row.symbol === symbol ? 'var(--surface-2)' : undefined }}
                  >
                    <td>
                      <div style={{ fontWeight: 600 }}>{row.symbol}</div>
                      <div className="tiny faint clamp-2">{row.type === 'etf' ? 'ETF · 指数基金' : row.name}</div>
                    </td>
                    <td className="right num">{fmtPrice(row.quote?.price)}</td>
                    <td className={`right num ${signClass(row.quote?.change)}`}>
                      {row.quote?.change === null || row.quote?.change === undefined ? '—' : `${row.quote.change > 0 ? '+' : ''}${fmtNum(row.quote.change)}`}
                    </td>
                    <td className={`right num ${signClass(row.quote?.changePct)}`}>{fmtPct(row.quote?.changePct)}</td>
                    <td><Sparkline values={row.spark} /></td>
                    <td>
                      {row.quote ? (
                        <Badge tone={row.quote.freshness === 'realtime' ? 'ok' : undefined}>{marketStatusLabel(row.quote.marketStatus)}</Badge>
                      ) : (
                        <Badge tone="bad">无报价</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      ) : null}

      {tab === 'desk' ? (
      <Card style={{ marginBottom: 16 }}>
        <CardHead
          title={`${symbol} · 日线`}
          meta={
            <span className="row" style={{ gap: 6 }}>
              <span className="seg">
                <button aria-pressed={chartType === 'candle'} onClick={() => setChartType('candle')}>蜡烛</button>
                <button aria-pressed={chartType === 'line'} onClick={() => setChartType('line')}>折线</button>
              </span>
              <span className="seg">
                <button aria-pressed={range === 65} onClick={() => setRange(65)}>3M</button>
                <button aria-pressed={range === 130} onClick={() => setRange(130)}>6M</button>
                <button aria-pressed={range === 260} onClick={() => setRange(260)}>1Y</button>
              </span>
            </span>
          }
        />
        <div className="card-pad">
          <div className="row wrap" style={{ alignItems: 'baseline', gap: 10, marginBottom: 10 }}>
            <span className="num" style={{ fontSize: 26, letterSpacing: '-0.01em' }}>{fmtPrice(selected?.quote?.price)}</span>
            <span className={`num ${signClass(selected?.quote?.changePct)}`}>{fmtPct(selected?.quote?.changePct)}</span>
            <span className="tiny faint">
              {selected?.quote
                ? `${marketStatusLabel(selected.quote.marketStatus)} · ${selected.quote.delayMinutes ? `延迟 ${selected.quote.delayMinutes} 分钟` : '实时'} · ${fmtQuoteTime(selected.quote.asOf)}`
                : '尚无报价'}
            </span>
            <span className="spacer" />
            {selected?.company ? (
              <button className="btn sm" onClick={() => navigate(`#/research/${selected.company?.ticker ?? symbol}`)}>公司研究 →</button>
            ) : null}
          </div>
          {bars.error ? <ErrorNote message={bars.error.message} /> : null}
          {bars.loading && !bars.data ? (
            <Loading lines={4} />
          ) : chartType === 'candle' ? (
            <CandleChart bars={bars.data?.bars ?? []} label={`${symbol} 日线`} />
          ) : (
            <PriceChart points={(bars.data?.bars ?? []).map((b) => ({ ts: b.ts, close: b.close }))} label={`${symbol} 日线`} />
          )}
          <p className="tiny faint" style={{ marginTop: 8 }}>
            数据：Nasdaq 历史日线（收盘）。未做复权调整，仅用于观察趋势；日期缺失时不插值。
          </p>
        </div>
      </Card>
      ) : null}

      {tab === 'screener' ? <Screener /> : null}
      {tab === 'heatmap' ? <Heatmap /> : null}
      {tab === 'alerts' ? <Alerts /> : null}
      {tab === 'macro' ? (
        <Card>
          <CardHead title="宏观面板" meta="FRED · 最新修订值" />
          <div className="card-pad" style={{ paddingTop: 8 }}>
            {macro.loading && !macro.data ? <Loading lines={6} /> : macro.data?.items.length ? (
              <table className="data">
                <tbody>
                  {macro.data.items.map((s) => {
                    const delta = s.latest && s.previous && s.latest.value !== null && s.previous.value !== null ? s.latest.value - s.previous.value : null;
                    return (
                      <tr key={s.seriesId}>
                        <td>
                          <div style={{ fontSize: 12.5 }}>{s.title}</div>
                          <div className="tiny faint">{s.seriesId} · {s.frequency ?? '—'} · {s.latest?.date ?? '—'}</div>
                        </td>
                        <td className="right num">{s.latest?.value === null || s.latest?.value === undefined ? '—' : fmtNum(s.latest.value, 2)}</td>
                        <td className={`right num ${signClass(delta)}`} style={{ width: 70 }}>
                          {delta === null ? '—' : `${delta > 0 ? '+' : ''}${fmtNum(delta, 2)}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : <Empty title="暂无宏观序列" hint="运行一次宏观同步。" />}
          </div>
        </Card>
      ) : null}
    </div>
  );
}

function OverviewStrip({ overview }: { overview: ReturnType<typeof useCommand<Overview>> }) {
  if (overview.error) return <ErrorNote message={overview.error.message} />;
  if (overview.loading && !overview.data) return <Card className="card-pad"><Loading lines={2} /></Card>;
  if (!overview.data) return null;
  const o = overview.data;

  return (
    <div className="grid three" style={{ marginBottom: 16 }}>
      <Card>
        <CardHead title="指数" meta={`广度 ${o.breadth.advancers}↑ / ${o.breadth.decliners}↓`} />
        <div className="card-pad" style={{ paddingTop: 6 }}>
          {o.indices.map(({ symbol, quote }) => (
            <div key={symbol} className="row" style={{ justifyContent: 'space-between', padding: '5px 0' }}>
              <span style={{ fontSize: 12.5 }}>{symbol}</span>
              <span className="num">{fmtPrice(quote?.price)}</span>
              <span className={`num ${signClass(quote?.changePct)}`} style={{ width: 70, textAlign: 'right' }}>{fmtPct(quote?.changePct)}</span>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHead title="利率与波动率" meta="FRED" />
        <div className="card-pad" style={{ paddingTop: 6 }}>
          {o.rates.map((r) => (
            <div key={r.seriesId} className="row" style={{ justifyContent: 'space-between', padding: '5px 0' }}>
              <span style={{ fontSize: 12.5 }}>{r.label} 国债</span>
              <span className="num">{r.value === null ? '—' : `${fmtNum(r.value)}%`}</span>
              <span className="tiny faint" style={{ width: 74, textAlign: 'right' }}>{r.date}</span>
            </div>
          ))}
          <div className="row" style={{ justifyContent: 'space-between', padding: '5px 0', borderTop: '1px solid var(--line)', marginTop: 4 }}>
            <span style={{ fontSize: 12.5 }}>VIX</span>
            <span className="num">{o.vix?.value === null || o.vix?.value === undefined ? '—' : fmtNum(o.vix.value)}</span>
            <span className="tiny faint" style={{ width: 74, textAlign: 'right' }}>{o.vix?.date ?? '—'}</span>
          </div>
        </div>
      </Card>

      <Card>
        <CardHead title="美元与商品" meta="FRED" />
        <div className="card-pad" style={{ paddingTop: 6 }}>
          {[o.dollar, o.commodity].map((m) => (
            <div key={m.label} className="row" style={{ justifyContent: 'space-between', padding: '5px 0' }}>
              <span style={{ fontSize: 12.5 }}>{m.label}</span>
              <span className="num">{m.value === null ? '—' : fmtNum(m.value)}</span>
              <span className="tiny faint" style={{ width: 74, textAlign: 'right' }}>{m.date ?? '—'}</span>
            </div>
          ))}
          <div className="row" style={{ justifyContent: 'space-between', padding: '5px 0', borderTop: '1px solid var(--line)', marginTop: 4 }}>
            <span style={{ fontSize: 12.5 }}>关注广度</span>
            <span className="num">{o.breadth.total ? `${Math.round((o.breadth.advancers / o.breadth.total) * 100)}%` : '—'}</span>
            <span className="tiny faint" style={{ width: 74, textAlign: 'right' }}>上涨占比</span>
          </div>
        </div>
      </Card>
    </div>
  );
}

function Screener() {
  const { data, error, loading } = useCommand<{ items: ScreenerRow[] }>('markets.screener');
  const [sortKey, setSortKey] = useState<'change' | 'w1' | 'm1' | 'm3' | 'ytd'>('change');
  const [desc, setDesc] = useState(true);

  const rows = useMemo(() => {
    const value = (r: ScreenerRow): number => {
      if (sortKey === 'change') return r.quote?.changePct ?? -Infinity;
      return r.returns[sortKey] ?? -Infinity;
    };
    return [...(data?.items ?? [])].sort((a, b) => (desc ? value(b) - value(a) : value(a) - value(b)));
  }, [data, sortKey, desc]);

  const header = (key: typeof sortKey, label: string) => (
    <th
      className="right"
      style={{ cursor: 'pointer', userSelect: 'none' }}
      onClick={() => { if (sortKey === key) setDesc((d) => !d); else { setSortKey(key); setDesc(true); } }}
      aria-sort={sortKey === key ? (desc ? 'descending' : 'ascending') : 'none'}
    >
      {label}{sortKey === key ? (desc ? ' ↓' : ' ↑') : ''}
    </th>
  );

  if (error) return <ErrorNote message={error.message} />;
  if (loading && !data) return <Card className="card-pad"><Loading lines={5} /></Card>;

  return (
    <Card>
      <CardHead title="筛选器" meta="基于关注列表与已存日线，点击表头排序" />
      <div style={{ overflowX: 'auto' }}>
        <table className="data">
          <thead>
            <tr>
              <th>标的</th>
              <th className="right">价格</th>
              {header('change', '当日')}
              {header('w1', '1 周')}
              {header('m1', '1 月')}
              {header('m3', '3 月')}
              {header('ytd', '年初至今')}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.symbol}>
                <td><div style={{ fontWeight: 550 }}>{r.symbol}</div><div className="tiny faint">{r.name}</div></td>
                <td className="right num">{fmtPrice(r.quote?.price)}</td>
                <td className={`right num ${signClass(r.quote?.changePct)}`}>{fmtPct(r.quote?.changePct)}</td>
                <td className={`right num ${signClass(r.returns.w1)}`}>{fmtPct(r.returns.w1)}</td>
                <td className={`right num ${signClass(r.returns.m1)}`}>{fmtPct(r.returns.m1)}</td>
                <td className={`right num ${signClass(r.returns.m3)}`}>{fmtPct(r.returns.m3)}</td>
                <td className={`right num ${signClass(r.returns.ytd)}`}>{fmtPct(r.returns.ytd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Heatmap() {
  const { data, error, loading } = useCommand<{ items: ScreenerRow[] }>('markets.screener');
  if (error) return <ErrorNote message={error.message} />;
  if (loading && !data) return <Card className="card-pad"><Loading lines={4} /></Card>;

  const items = data?.items ?? [];
  const max = Math.max(...items.map((i) => Math.abs(i.quote?.changePct ?? 0)), 1);

  return (
    <Card>
      <CardHead title="热力图" meta="顶部色条与箭头表示方向，数值与颜色同时编码" />
      <div className="card-pad">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
          {items.map((r) => {
            const pct = r.quote?.changePct ?? null;
            const strength = pct === null ? 0 : Math.min(1, Math.abs(pct) / max);
            const tone = pct === null ? 'var(--line-strong)' : pct >= 0 ? 'var(--positive)' : 'var(--negative)';
            return (
              <div
                key={r.symbol}
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--line)',
                  borderTop: `3px solid ${tone}`,
                  borderRadius: 8,
                  padding: '11px 12px',
                  opacity: pct === null ? 0.6 : 0.55 + strength * 0.45,
                }}
                title={`${r.name} ${fmtPct(pct)}`}
              >
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong style={{ fontSize: 13 }}>{r.symbol}</strong>
                  <span className="num small">{fmtPrice(r.quote?.price)}</span>
                </div>
                <div className="num" style={{ fontSize: 19, color: tone }}>
                  {pct === null ? '—' : `${pct >= 0 ? '▲' : '▼'} ${fmtPct(pct)}`}
                </div>
                <div className="tiny faint clamp-2">{r.type === 'etf' ? 'ETF' : r.name}</div>
              </div>
            );
          })}
        </div>
        {!items.length ? <Empty title="关注列表为空" hint="编辑关注列表后热力图会显示对应标的。" /> : null}
        <p className="tiny faint" style={{ marginTop: 10 }}>
          1 周 / 1 月 / 3 月 / 年初至今的收益可在筛选器中查看；热力图只表达当日变化。
        </p>
      </div>
    </Card>
  );
}

function Alerts() {
  const { data, loading, reload } = useCommand<{ items: AlertRow[] }>('markets.alerts');
  const instruments = useCommand<{ items: InstrumentRow[] }>('markets.instruments');
  const [symbol, setSymbol] = useState('AAPL');
  const [direction, setDirection] = useState<'above' | 'below'>('above');
  const [threshold, setThreshold] = useState('');
  const [status, setStatus] = useState<string | null>(null);

  const create = async () => {
    const value = Number(threshold);
    if (!Number.isFinite(value) || value <= 0) {
      setStatus('请输入正数阈值');
      return;
    }
    try {
      await cmd('markets.createAlert', { symbol, direction, threshold: value });
      setThreshold('');
      setStatus(`已创建：${symbol} ${direction === 'above' ? '≥' : '≤'} ${value}`);
      reload();
    } catch (e) {
      setStatus((e as Error).message);
    }
  };

  return (
    <div className="grid two">
      <Card>
        <CardHead title="价格提醒" meta={data ? `${data.items.length} 条` : undefined} />
        <div className="card-pad" style={{ paddingTop: 6 }}>
          {loading && !data ? <Loading lines={4} /> : null}
          {!loading && !data?.items.length ? <Empty title="还没有提醒" hint="设置阈值后，每次行情同步会检查一次，触发状态会保留。" /> : null}
          <div className="stack" style={{ gap: 10 }}>
            {data?.items.map((a) => (
              <div key={a.alertId} className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <strong>{a.symbol}</strong>
                    <Badge>{a.direction === 'above' ? '高于' : '低于'} {a.threshold}</Badge>
                    <Badge tone={a.lastState === 'triggered' ? 'warn' : undefined}>
                      {a.lastState === 'triggered' ? '已触发' : a.lastState === 'armed' ? '待触发' : '未检查'}
                    </Badge>
                  </div>
                  <div className="tiny faint">
                    现价 {fmtPrice(a.price)} · {a.lastTriggeredAt ? `触发于 ${new Date(a.lastTriggeredAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : '尚未触发'}
                  </div>
                </div>
                <button
                  className="btn ghost sm"
                  onClick={async () => {
                    await cmd('markets.deleteAlert', { alertId: a.alertId });
                    reload();
                  }}
                >
                  删除
                </button>
              </div>
            ))}
          </div>
        </div>
      </Card>

      <Card>
        <CardHead title="新建提醒" meta="本地规则，不发送外部通知" />
        <div className="card-pad stack" style={{ gap: 8 }}>
          <select className="input" value={symbol} onChange={(e) => setSymbol(e.target.value)} aria-label="选择标的">
            {(instruments.data?.items ?? []).map((i) => <option key={i.symbol} value={i.symbol}>{i.symbol}</option>)}
          </select>
          <div className="seg">
            <button aria-pressed={direction === 'above'} onClick={() => setDirection('above')}>高于</button>
            <button aria-pressed={direction === 'below'} onClick={() => setDirection('below')}>低于</button>
          </div>
          <input className="input" placeholder="阈值，例如 350" value={threshold} onChange={(e) => setThreshold(e.target.value)} inputMode="decimal" />
          <button className="btn primary" onClick={create}>创建提醒</button>
          {status ? <p className="tiny muted" style={{ margin: 0 }}>{status}</p> : null}
          <p className="tiny faint" style={{ margin: 0 }}>
            提醒在每次行情同步后按最新收盘/延迟价评估；同一侧不会重复触发，状态与最后检查时间写入本地数据库。
          </p>
        </div>
      </Card>
    </div>
  );
}
