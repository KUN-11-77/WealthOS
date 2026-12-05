import { useMemo, useState } from 'react';
import { useCommand } from '../../shared/api/useCommand.ts';
import type { Bar, MacroSeries, Quote } from '../../shared/api/types.ts';
import { Badge, Card, CardHead, Empty, ErrorNote, Loading, PriceChart, Sparkline } from '../../shared/design-system/ui.tsx';
import { fmtNum, fmtPct, fmtPrice, fmtQuoteTime, freshnessLabel, marketStatusLabel, signClass, timeAgo } from '../../shared/format.ts';

type WatchRow = {
  symbol: string;
  name: string;
  company: { companyId: string; name: string; ticker: string | null } | null;
  type: string;
  quote: Quote | null;
  spark: number[];
};

export function MarketsPage({ navigate, initialSymbol }: { navigate: (to: string) => void; initialSymbol?: string }) {
  const [symbol, setSymbol] = useState(initialSymbol ?? 'AAPL');
  const [range, setRange] = useState(260);
  const watch = useCommand<{ items: WatchRow[] }>('markets.watchlist');
  const bars = useCommand<{ symbol: string; bars: Bar[] }>('markets.bars', { symbol, limit: range }, [symbol, range]);
  const macro = useCommand<{ items: MacroSeries[] }>('markets.macro');

  const selected = useMemo(() => watch.data?.items.find((w) => w.symbol === symbol), [watch.data, symbol]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-kicker">Markets</div>
          <h1 className="page-title">市场</h1>
          <p className="page-sub">
            行情来自公开延迟接口，明确标注延迟与交易状态；历史日线用于观察结构，不用于时点回测。
          </p>
        </div>
        <button className="btn" onClick={watch.reload} disabled={watch.loading}>
          {watch.loading ? '刷新中…' : '刷新行情'}
        </button>
      </div>

      {watch.error ? <ErrorNote message={watch.error.message} /> : null}

      <Card style={{ marginBottom: 16 }}>
        <CardHead title="关注列表" meta={selected?.quote ? `${selected.quote.source} · ${freshnessLabel(selected.quote.freshness)} · ${timeAgo(selected.quote.asOf)}` : undefined} />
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
                      <div className="tiny faint clamp-2">
                        {row.type === 'etf' ? 'ETF · 指数基金' : row.name}
                      </div>
                    </td>
                    <td className="right num">{fmtPrice(row.quote?.price)}</td>
                    <td className={`right num ${signClass(row.quote?.change)}`}>{row.quote?.change === null || row.quote?.change === undefined ? '—' : `${row.quote.change > 0 ? '+' : ''}${fmtNum(row.quote.change)}`}</td>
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

      <div className="grid two">
        <Card>
          <CardHead
            title={`${symbol} · 日线`}
            meta={
              <span className="row" style={{ gap: 6 }}>
                <span className="seg">
                  <button aria-pressed={range === 65} onClick={() => setRange(65)}>3M</button>
                  <button aria-pressed={range === 130} onClick={() => setRange(130)}>6M</button>
                  <button aria-pressed={range === 260} onClick={() => setRange(260)}>1Y</button>
                </span>
              </span>
            }
          />
          <div className="card-pad">
            <div className="row" style={{ alignItems: 'baseline', gap: 10, marginBottom: 10 }}>
              <span className="num" style={{ fontSize: 26, letterSpacing: '-0.01em' }}>{fmtPrice(selected?.quote?.price)}</span>
              <span className={`num ${signClass(selected?.quote?.changePct)}`}>{fmtPct(selected?.quote?.changePct)}</span>
              <span className="tiny faint">
                {selected?.quote ? `${marketStatusLabel(selected.quote.marketStatus)} · ${selected.quote.delayMinutes ? `延迟 ${selected.quote.delayMinutes} 分钟` : '实时'} · ${fmtQuoteTime(selected.quote.asOf)}` : '尚无报价'}
              </span>
              <span className="spacer" />
              {selected?.company ? (
                <button className="btn sm" onClick={() => navigate(`#/research/${selected.company?.ticker ?? symbol}`)}>
                  公司研究 →
                </button>
              ) : null}
            </div>
            {bars.error ? <ErrorNote message={bars.error.message} /> : null}
            {bars.loading && !bars.data ? <Loading lines={4} /> : <PriceChart points={(bars.data?.bars ?? []).map((b) => ({ ts: b.ts, close: b.close }))} label={`${symbol} 日线`} />}
            <p className="tiny faint" style={{ marginTop: 8 }}>
              数据：Nasdaq 历史日线（收盘）。图中不含复权调整，仅用于观察趋势。
            </p>
          </div>
        </Card>

        <Card>
          <CardHead title="宏观面板" meta="FRED · 最新修订值" />
          <div className="card-pad" style={{ paddingTop: 8 }}>
            {macro.loading && !macro.data ? (
              <Loading lines={6} />
            ) : macro.data?.items.length ? (
              <table className="data">
                <tbody>
                  {macro.data.items.map((s) => {
                    const delta = s.latest && s.previous && s.latest.value !== null && s.previous.value !== null ? s.latest.value - s.previous.value : null;
                    return (
                      <tr key={s.seriesId}>
                        <td>
                          <div style={{ fontSize: 12.5 }}>{s.title}</div>
                          <div className="tiny faint">{s.seriesId} · {s.frequency ?? '—'}</div>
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
            ) : (
              <Empty title="暂无宏观序列" hint="运行一次宏观同步。" />
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
