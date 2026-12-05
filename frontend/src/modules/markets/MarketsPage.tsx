import { useMemo, useState } from 'react';
import { cmd } from '../../shared/api/client.ts';
import { useCommand } from '../../shared/api/useCommand.ts';
import type { MacroSeries, Quote } from '../../shared/api/types.ts';
import { Badge, Card, CardHead, Empty, ErrorNote, Loading } from '../../shared/design-system/ui.tsx';
import { ChartWorkstation } from './ChartWorkstation.tsx';
import { RefreshButton } from '../../shared/design-system/RefreshButton.tsx';
import { PipelineBar } from './PipelineBar.tsx';
import { fmtCompact, fmtNum, fmtPct, fmtPrice, signClass } from '../../shared/format.ts';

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
  const chartDark = document.documentElement.dataset.theme === 'dark';
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() => {
    const allowed: Tab[] = ['desk', 'screener', 'heatmap', 'alerts', 'macro'];
    return allowed.includes(initialTab as Tab) ? (initialTab as Tab) : 'desk';
  });

  const watch = useCommand<{ items: WatchRow[] }>('markets.watchlist');
  const overview = useCommand<Overview>('markets.overview');
  const macro = useCommand<{ items: MacroSeries[] }>('markets.macro');
  const instruments = useCommand<{ items: InstrumentRow[] }>('markets.instruments');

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

  const [syncing, setSyncing] = useState(false);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const pipeline = useCommand<Parameters<typeof PipelineBar>[0]['data']>('system.pipeline');

  const refresh = async () => {
    setSyncing(true);
    setSyncNote(null);
    try {
      const result = await cmd<{ results: Array<{ kind: string; ok: boolean; items: number; error?: string }> }>('system.sync', {
        kinds: ['quotes'],
      });
      const r = result.results[0];
      setSyncNote(r ? `${r.ok ? '同步完成' : '部分失败'} · ${r.items} 项` : '同步完成');
      watch.reload();
      overview.reload();
      macro.reload();
      pipeline.reload();
    } catch {
      setSyncNote('同步失败');
    } finally {
      setSyncing(false);
    }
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
          <RefreshButton busy={syncing || watch.loading || overview.loading} onClick={refresh} label="同步并刷新" />
          {syncNote ? <span className="tiny faint">{syncNote}</span> : null}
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
        <PipelineBar
          data={pipeline.data}
          loading={pipeline.loading}
          onSynced={() => {
            pipeline.reload();
            watch.reload();
            overview.reload();
          }}
        />
      ) : null}

      {tab === 'desk' ? (
        <div className="desk">
          <ChartWorkstation symbol={symbol} onSymbol={setSymbol} watchlist={watch.data?.items ?? []} dark={chartDark} />
          <aside className="desk-rail">
            <div className="desk-rail-head">
              <span className="kicker">自选</span>
              <button className="btn ghost sm" onClick={() => setEditing((v) => !v)} aria-pressed={editing}>
                {editing ? '完成' : '编辑'}
              </button>
            </div>
            {editing ? (
              <div className="desk-edit">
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
                  新增标的会在下一次行情同步后出现报价。
                </p>
              </div>
            ) : null}
            {(watch.data?.items ?? []).map((row) => (
              <button key={row.symbol} className="desk-row" aria-current={row.symbol === symbol} onClick={() => setSymbol(row.symbol)}>
                <span style={{ minWidth: 0 }}>
                  <span style={{ fontWeight: 600 }}>{row.symbol}</span>
                  <span className="tiny faint clamp-2" style={{ display: 'block' }}>{row.type === 'etf' ? 'ETF' : row.name}</span>
                </span>
                <span className="num">{fmtPrice(row.quote?.price)}</span>
                <span className={`num ${signClass(row.quote?.changePct)}`}>{fmtPct(row.quote?.changePct)}</span>
              </button>
            ))}
            <div className="desk-edit">
              <button className="btn ghost sm" onClick={() => navigate(`#/research/${symbol}`)}>公司研究 →</button>
            </div>
          </aside>
        </div>
      ) : null}

      {tab === 'screener' ? <Screener /> : null}
      {tab === 'heatmap' ? <Heatmap onPick={(symbol) => { setSymbol(symbol); setTab('desk'); }} /> : null}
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
  if (overview.loading && !overview.data) return <Card className="card-pad"><Loading lines={1} /></Card>;
  if (!overview.data) return null;
  const o = overview.data;
  const cells: Array<{ key: string; label: string; value: string; tone?: string }> = [
    ...o.indices.map(({ symbol, quote }) => ({
      key: symbol,
      label: symbol,
      value: `${fmtPrice(quote?.price)} ${fmtPct(quote?.changePct)}`,
      tone: signClass(quote?.changePct),
    })),
    { key: 'vix', label: 'VIX', value: o.vix?.value === null || o.vix?.value === undefined ? '—' : fmtNum(o.vix.value) },
    { key: '10y', label: '10Y', value: `${o.rates.find((r) => r.seriesId === 'DGS10')?.value ?? '—'}%` },
    { key: 'wti', label: 'WTI', value: fmtNum(o.commodity.value) },
    { key: 'dxy', label: 'DXY', value: fmtNum(o.dollar.value) },
    { key: 'breadth', label: '广度', value: `${o.breadth.advancers}↑ / ${o.breadth.decliners}↓` },
  ];

  return (
    <div className="ticker">
      {cells.map((c) => (
        <div key={c.key} className="ticker-cell">
          <span className="tiny faint">{c.label}</span>
          <span className={`num small ${c.tone ?? ''}`}>{c.value}</span>
        </div>
      ))}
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

function Heatmap({ onPick }: { onPick: (symbol: string) => void }) {
  const [period, setPeriod] = useState<'d1' | 'w1' | 'm1'>('d1');
  const { data, error, loading } = useCommand<{
    period: string;
    sectors: Array<{
      sector: string; avg: number | null;
      members: Array<{ symbol: string; name: string; type: string; price: number | null; change: number | null; marketCap: number | null }>;
    }>;
  }>('markets.heatmap', { period }, [period]);

  if (error) return <ErrorNote message={error.message} />;
  if (loading && !data) return <Card className="card-pad"><Loading lines={4} /></Card>;

  const maxAbs = Math.max(...(data?.sectors.flatMap((s) => s.members.map((m) => Math.abs(m.change ?? 0))) ?? [1]), 1);
  const maxCap = Math.max(...(data?.sectors.flatMap((s) => s.members.map((m) => m.marketCap ?? 0)) ?? [1]), 1);

  return (
    <Card>
      <CardHead
        title="行业热力图"
        meta={
          <span className="seg">
            <button aria-pressed={period === 'd1'} onClick={() => setPeriod('d1')}>当日</button>
            <button aria-pressed={period === 'w1'} onClick={() => setPeriod('w1')}>1 周</button>
            <button aria-pressed={period === 'm1'} onClick={() => setPeriod('m1')}>1 月</button>
          </span>
        }
      />
      <div className="card-pad">
        {data?.sectors.map((sector) => (
          <div key={sector.sector} className="hm-sector">
            <div className="hm-head">
              <span className="hm-sector-name">{sector.sector}</span>
              <span className={`num ${signClass(sector.avg)}`}>{sector.avg === null ? '—' : fmtPct(sector.avg)}</span>
              <span className="tiny faint">{sector.members.length} 个标的</span>
            </div>
            <div className="hm-grid">
              {sector.members.map((m) => {
                const c = m.change;
                const strength = c === null ? 0 : Math.min(1, Math.abs(c) / maxAbs);
                const bg = c === null
                  ? 'var(--surface-2)'
                  : c >= 0
                    ? `color-mix(in srgb, var(--positive) ${Math.round(12 + strength * 46)}%, var(--surface))`
                    : `color-mix(in srgb, var(--negative) ${Math.round(12 + strength * 46)}%, var(--surface))`;
                return (
                  <div
                    key={m.symbol}
                    className="hm-tile hm-tile-link"
                    role="button"
                    tabIndex={0}
                    onClick={() => onPick(m.symbol)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onPick(m.symbol); }}
                    style={{ background: bg, flexGrow: Math.max(1, Math.round(((m.marketCap ?? maxCap * 0.05) / maxCap) * 10)) }}
                    title={`${m.name} · ${fmtPct(c)}${m.marketCap ? ` · 市值 ${fmtCompact(m.marketCap)}` : ''} · 点击查看 K 线`}
                  >
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <strong>{m.symbol}</strong>
                      <span className="num tiny">{fmtPrice(m.price)}</span>
                    </div>
                    <div className={`num ${signClass(c)}`} style={{ fontSize: 17 }}>{c === null ? '—' : `${c >= 0 ? '▲' : '▼'} ${fmtPct(c)}`}</div>
                    <div className="tiny faint clamp-2">{m.type === 'etf' ? 'ETF' : m.name}</div>
                    {m.marketCap ? <div className="tiny faint">{fmtCompact(m.marketCap)}</div> : null}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        <p className="tiny faint" style={{ marginTop: 6 }}>
          绿色上涨、红色下跌，深浅表示幅度；同时显示数值与箭头，颜色不是唯一编码。ETF 单列，避免与个股混算。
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
