import { useEffect, useState } from 'react';
import { cmd } from '../../shared/api/client.ts';
import { useCommand } from '../../shared/api/useCommand.ts';
import { Badge, Card, CardHead, Empty, ErrorNote, Loading, MiniBars, MiniLine, PriceChart } from '../../shared/design-system/ui.tsx';
import { fmtCompact, fmtDate, fmtNum, fmtPct, fmtPrice, signClass, timeAgo } from '../../shared/format.ts';
import { CasesView } from './CasesView.tsx';

type Dossier = {
  company: { companyId: string; name: string; ticker: string | null; cik: string | null; exchange: string | null; industry: string | null } | null;
  quote: { price: number; changePct: number | null; asOf: string; freshness: string; marketStatus: string } | null;
  bars: Array<{ ts: string; close: number }>;
  filings: Array<{ filingId: string; formType: string; filedAt: string; period: string | null; url: string; description: string | null }>;
  facts: Array<{ concept: string; label: string; unit: string; value: number; periodEnd: string; periodType: string; fy: number | null; accession: string | null }>;
  articles: Array<{ articleId: string; title: string; source: string; publishedAt: string | null; url: string }>;
  projects: Array<{ projectId: string; title: string; status: string; evidenceCount: number }>;
  dataGaps: string[];
};

type Statements = {
  company: { name: string; ticker: string | null };
  periodType: 'FY' | 'Q';
  periods: string[];
  statements: {
    income: Array<{ label: string; unit: string; values: Array<number | null> }>;
    balance: Array<{ label: string; unit: string; values: Array<number | null> }>;
    cash: Array<{ label: string; unit: string; values: Array<number | null> }>;
  };
  ratios: Array<{ period: string; grossMargin: number | null; operatingMargin: number | null; netMargin: number | null; roe: number | null; debtToEquity: number | null; fcf: number | null }>;
};

type Brief = {
  returns: { d1: number | null; d5: number | null; d20: number | null; d60: number | null };
  articles: Array<{ articleId: string; title: string; source: string; url: string; publishedAt: string | null }>;
  events: Array<{ eventId: string; type: string; title: string; occurredAt: string; importance: number }>;
  peers: Array<{ symbol: string; name: string; r5: number | null; r20: number | null; pe: number | null; ps: number | null }>;
  fundamentals: { revenueGrowth: number | null; grossMargin: number | null; grossDelta: number | null; netMargin: number | null; netDelta: number | null; latestPeriod: string | null };
  signals: Array<{
    id: string; title: string; finding: string; direction: 'positive' | 'negative' | 'neutral' | 'mixed';
    strength: 'weak' | 'moderate' | 'strong'; caveat: string;
    evidence: Array<{ kind: string; label: string; ref: string | null; url?: string | null }>;
  }>;
  caveats: string[];
};

type Comps = {
  target: string;
  industry: string | null;
  peers: Array<{ symbol: string; name: string; price: number | null; marketCap: number | null; pe: number | null; ps: number | null; roe: number | null; isTarget: boolean }>;
  note: string;
};

type Valuation = {
  defaults: { baseFcf: number | null; cash: number; debt: number; shares: number | null; price: number | null; gaps: string[] };
  result: null | {
    projections: Array<{ year: number; fcf: number; pv: number }>;
    pvExplicit: number; terminalValue: number; pvTerminal: number; enterpriseValue: number; equityValue: number;
    perShare: number | null; warnings: string[];
    sensitivity: Array<{ discount: number; growth: number; perShare: number | null }>;
  };
  blocked: string[];
};

const SYMBOLS = ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'TSLA', 'META', 'AVGO', 'JPM', 'XOM', 'JNJ', 'WMT', 'NFLX', 'AMD', 'CRM', 'ORCL'];

const EVENT_LABEL: Record<string, string> = {
  earnings: '财报', mna: '并购', legal: '法律', regulation: '监管',
  product: '产品', personnel: '人事', capital: '资本运作', news: '新闻', macro: '宏观', rates: '利率',
};
type Tab = 'overview' | 'fundamentals' | 'statements' | 'valuation' | 'cases' | 'projects';

const FACT_LABELS: Record<string, string> = {
  'us-gaap:Assets': '总资产',
  'us-gaap:Liabilities': '总负债',
  'us-gaap:StockholdersEquity': '股东权益',
  'us-gaap:Revenues': '营业收入',
  'us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax': '营业收入',
  'us-gaap:GrossProfit': '毛利',
  'us-gaap:OperatingIncomeLoss': '营业利润',
  'us-gaap:NetIncomeLoss': '净利润',
  'us-gaap:EarningsPerShareDiluted': '稀释每股收益',
  'us-gaap:NetCashProvidedByUsedInOperatingActivities': '经营现金流',
};

export function ResearchPage({ symbol = 'AAPL', navigate, initialTab }: { symbol?: string; navigate: (to: string) => void; initialTab?: string }) {
  const [active, setActive] = useState(symbol);
  const [tab, setTab] = useState<Tab>(() => {
    const allowed: Tab[] = ['overview', 'fundamentals', 'statements', 'valuation', 'cases', 'projects'];
    return allowed.includes(initialTab as Tab) ? (initialTab as Tab) : 'overview';
  });
  useEffect(() => setActive(symbol), [symbol]);
  const { data, error, loading, reload } = useCommand<Dossier>('research.dossier', { symbol: active }, [active]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-kicker">Research</div>
          <h1 className="page-title">研究</h1>
          <p className="page-sub">身份、财务事实、申报、报道与判断连成一条证据链；估值只做确定性计算，不生成未经核验的结论。</p>
        </div>
        <div className="row">
          <select className="input" style={{ width: 120 }} value={active} onChange={(e) => { setActive(e.target.value); navigate(`#/research/${e.target.value}`); }} aria-label="选择公司">
            {SYMBOLS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button className="btn" onClick={reload} disabled={loading}>刷新</button>
        </div>
      </div>

      {error ? <ErrorNote message={error.message} /> : null}
      {loading && !data ? <Card className="card-pad"><Loading lines={8} /></Card> : null}

      {data?.company ? (
        <>
          <Card style={{ marginBottom: 14 }}>
            <div className="card-pad row wrap" style={{ alignItems: 'flex-end', gap: 24 }}>
              <div>
                <div className="row" style={{ gap: 8 }}>
                  <span className="kicker">{data.company.exchange}</span>
                  <Badge>{data.company.industry ?? '行业未标注'}</Badge>
                </div>
                <h2 className="serif" style={{ fontSize: 26, margin: '4px 0 2px', fontWeight: 500 }}>{data.company.name}</h2>
                <div className="small muted">{data.company.ticker} · CIK {data.company.cik ?? '—'}</div>
              </div>
              <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
                <div className="num" style={{ fontSize: 28 }}>{fmtPrice(data.quote?.price)}</div>
                <div className={`num small ${signClass(data.quote?.changePct)}`}>{fmtPct(data.quote?.changePct)}</div>
                <div className="tiny faint">{data.quote ? `${data.quote.freshness} · ${timeAgo(data.quote.asOf)}` : '无报价'}</div>
              </div>
            </div>
          </Card>

          <div className="row" style={{ marginBottom: 14 }}>
            <div className="seg" role="tablist" aria-label="研究视图">
              {([['overview', '简报'], ['statements', '财务报表'], ['valuation', '估值'], ['cases', '研究案例'], ['projects', '项目']] as Array<[Tab, string]>).map(([key, label]) => (
                <button key={key} role="tab" aria-selected={tab === key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>
              ))}
            </div>
          </div>

          {data.dataGaps.length ? (
            <div className="err" style={{ marginBottom: 14 }}>
              <strong>数据缺口（不填补，只标注）</strong>
              <div className="tiny" style={{ marginTop: 4 }}>{data.dataGaps.join(' · ')}</div>
            </div>
          ) : null}

          {tab === 'overview' ? <BriefView symbol={active} /> : null}

          {tab === 'fundamentals' ? (
            <div className="grid two">
              <Card>
                <CardHead title="财务事实" meta="SEC XBRL · 最新年度" />
                <div className="card-pad" style={{ paddingTop: 4 }}>
                  {data.facts.length ? (
                    <table className="data">
                      <thead><tr><th>指标</th><th className="right">数值</th><th>单位</th><th className="right">期间</th><th className="right">来源</th></tr></thead>
                      <tbody>
                        {data.facts.slice(0, 10).map((f) => (
                          <tr key={f.concept + f.periodEnd}>
                            <td>{FACT_LABELS[f.concept] ?? f.label}</td>
                            <td className="right num">{f.unit === 'USD/shares' ? fmtNum(f.value) : fmtCompact(f.value)}</td>
                            <td className="tiny faint">{f.unit === 'USD' ? 'USD' : 'USD/股'}</td>
                            <td className="right num faint">{f.periodEnd}</td>
                            <td className="right">
                              {f.accession ? (
                                <a className="tiny" href={`https://www.sec.gov/Archives/edgar/data/${Number(data.company?.cik)}/${f.accession.replace(/-/g, '')}/`} target="_blank" rel="noreferrer">10-K ↗</a>
                              ) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : <Empty title="暂无财务事实" hint="运行 SEC 事实同步。" />}
                </div>
              </Card>
              <Card>
                <CardHead title="价格结构" meta="1 年日线" />
                <div className="card-pad"><PriceChart points={data.bars} height={220} label={`${active} 价格`} /></div>
              </Card>
              <Card>
                <CardHead title="监管申报" meta={`${data.filings.length} 条`} />
                <div className="card-pad" style={{ paddingTop: 4 }}>
                  {data.filings.length ? (
                    <table className="data">
                      <tbody>
                        {data.filings.slice(0, 8).map((f) => (
                          <tr key={f.filingId}>
                            <td style={{ width: 70 }}><Badge>{f.formType}</Badge></td>
                            <td className="num small">{fmtDate(f.filedAt)}</td>
                            <td className="small muted clamp-2">{f.description ?? f.period ?? ''}</td>
                            <td className="right"><a className="btn ghost sm" href={f.url} target="_blank" rel="noreferrer">sec.gov ↗</a></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : <Empty title="暂无申报记录" hint="运行申报同步。" />}
                </div>
              </Card>
              <Card>
                <CardHead title="相关报道" meta={`${data.articles.length} 条`} />
                <div className="card-pad" style={{ paddingTop: 4 }}>
                  {data.articles.length ? (
                    <div className="story-list">
                      {data.articles.map((a) => (
                        <a key={a.articleId} className="story" href={a.url} target="_blank" rel="noreferrer">
                          <h3 className="story-title clamp-2" style={{ fontSize: 15 }}>{a.title}</h3>
                          <div className="story-meta"><span>{a.source}</span><span>·</span><span>{timeAgo(a.publishedAt)}</span></div>
                        </a>
                      ))}
                    </div>
                  ) : <Empty title="没有与该公司的关联报道" hint="新闻提到公司名称或代码时会自动关联。" />}
                </div>
              </Card>
            </div>
          ) : null}

          {tab === 'cases' ? <CasesView symbol={active} /> : null}
          {tab === 'statements' ? <StatementsView symbol={active} /> : null}
          {tab === 'valuation' ? <ValuationView symbol={active} /> : null}
          {tab === 'projects' ? (
            <Card>
              <CardHead title="研究项目" meta="Thesis · Evidence · Red Team · Memo" />
              <div className="card-pad" style={{ paddingTop: 8 }}>
                {data.projects.length ? (
                  <div className="stack" style={{ gap: 18 }}>
                    {data.projects.map((p) => (
                      <ProjectPanel key={p.projectId} projectId={p.projectId} title={p.title} evidenceCount={p.evidenceCount} onChanged={reload} />
                    ))}
                  </div>
                ) : (
                  <NewProject companyId={data.company.companyId} onCreated={reload} />
                )}
              </div>
            </Card>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function BriefView({ symbol }: { symbol: string }) {
  const { data, error, loading } = useCommand<Brief>('research.brief', { symbol }, [symbol]);

  if (error) return <ErrorNote message={error.message} />;
  if (loading && !data) return <Card className="card-pad"><Loading lines={6} /></Card>;
  if (!data) return null;

  const tone = (d: string) => (d === 'positive' ? 'ok' : d === 'negative' ? 'bad' : d === 'mixed' ? 'warn' : undefined);

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="ticker">
        {([['1 日', data.returns.d1], ['5 日', data.returns.d5], ['20 日', data.returns.d20], ['60 日', data.returns.d60]] as Array<[string, number | null]>).map(([label, v]) => (
          <div key={label} className="ticker-cell">
            <span className="tiny faint">{label}</span>
            <span className={`num small ${signClass(v)}`}>{fmtPct(v)}</span>
          </div>
        ))}
        <div className="ticker-cell">
          <span className="tiny faint">最新财年</span>
          <span className="num small">{data.fundamentals.latestPeriod ?? '—'}</span>
        </div>
        <div className="ticker-cell">
          <span className="tiny faint">收入同比</span>
          <span className={`num small ${signClass(data.fundamentals.revenueGrowth)}`}>{fmtPct(data.fundamentals.revenueGrowth)}</span>
        </div>
        <div className="ticker-cell">
          <span className="tiny faint">毛利率变化</span>
          <span className={`num small ${signClass(data.fundamentals.grossDelta)}`}>{data.fundamentals.grossDelta === null ? '—' : `${data.fundamentals.grossDelta > 0 ? '+' : ''}${data.fundamentals.grossDelta}pt`}</span>
        </div>
      </div>

      <div className="grid two">
        {data.signals.map((sig) => (
          <Card key={sig.id}>
            <CardHead title={sig.title} meta={<Badge tone={tone(sig.direction)}>{sig.direction === 'positive' ? '偏正面' : sig.direction === 'negative' ? '偏负面' : sig.direction === 'mixed' ? '混合' : '中性'} · {sig.strength === 'strong' ? '强' : sig.strength === 'moderate' ? '中' : '弱'}</Badge>} />
            <div className="card-pad" style={{ paddingTop: 8 }}>
              <p className="small" style={{ margin: '0 0 8px' }}>{sig.finding}</p>
              <div className="tiny faint">证据</div>
              <ul className="small" style={{ margin: '4px 0 8px', paddingLeft: 16 }}>
                {sig.evidence.map((e, i) => (
                  <li key={`${sig.id}-${i}`} style={{ marginBottom: 2 }}>
                    {e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.label}</a> : e.label}
                  </li>
                ))}
              </ul>
              <p className="tiny faint" style={{ margin: 0, borderLeft: '2px solid var(--line-strong)', paddingLeft: 8 }}>{sig.caveat}</p>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid two">
        <Card>
          <CardHead title="相关事件" meta={`${data.events.length} 个`} />
          <div className="card-pad" style={{ paddingTop: 4 }}>
            {data.events.length ? (
              <table className="data">
                <tbody>
                  {data.events.map((e) => (
                    <tr key={e.eventId}>
                      <td className="num tiny faint" style={{ width: 92 }}>{fmtDate(e.occurredAt)}</td>
                      <td><Badge>{EVENT_LABEL[e.type] ?? e.type}</Badge></td>
                      <td className="small clamp-2">{e.title}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <Empty title="没有关联事件" hint="新闻形成事件并提到该公司后会出现。" />}
          </div>
        </Card>

        <Card>
          <CardHead title="相关报道" meta={`${data.articles.length} 篇`} />
          <div className="card-pad" style={{ paddingTop: 4 }}>
            {data.articles.length ? (
              <div className="story-list">
                {data.articles.slice(0, 8).map((a) => (
                  <a key={a.articleId} className="story" href={a.url} target="_blank" rel="noreferrer">
                    <h3 className="story-title clamp-2" style={{ fontSize: 14 }}>{a.title}</h3>
                    <div className="story-meta"><span>{a.source}</span><span>·</span><span>{timeAgo(a.publishedAt)}</span></div>
                  </a>
                ))}
              </div>
            ) : <Empty title="没有提到该公司的报道" hint="关联依赖标题/摘要中的公司名或代码。" />}
          </div>
        </Card>
      </div>

      <Card>
        <CardHead title="同业表现" meta={data.peers.length ? `${data.peers.length} 家` : undefined} />
        <div style={{ overflowX: 'auto' }}>
          <table className="data">
            <thead><tr><th>公司</th><th className="right">5 日</th><th className="right">20 日</th><th className="right">P/E</th><th className="right">P/S</th></tr></thead>
            <tbody>
              {data.peers.map((p) => (
                <tr key={p.symbol}>
                  <td><span style={{ fontWeight: 550 }}>{p.symbol}</span><span className="tiny faint" style={{ marginLeft: 8 }}>{p.name}</span></td>
                  <td className={`right num ${signClass(p.r5)}`}>{fmtPct(p.r5)}</td>
                  <td className={`right num ${signClass(p.r20)}`}>{fmtPct(p.r20)}</td>
                  <td className="right num">{p.pe === null ? '—' : `${p.pe}x`}</td>
                  <td className="right num">{p.ps === null ? '—' : `${p.ps}x`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHead title="方法与局限" />
        <div className="card-pad tiny muted stack" style={{ gap: 4 }}>
          {data.caveats.map((c) => <span key={c}>· {c}</span>)}
        </div>
      </Card>
    </div>
  );
}

function StatementsView({ symbol }: { symbol: string }) {
  const [periodType, setPeriodType] = useState<'FY' | 'Q'>('FY');
  const { data, error, loading } = useCommand<Statements>('research.statements', { symbol, periodType, periods: 5 }, [symbol, periodType]);

  if (error) return <ErrorNote message={error.message} />;
  if (loading && !data) return <Card className="card-pad"><Loading lines={8} /></Card>;
  if (!data) return null;
  if (!data.periods.length) {
    return (
      <Card>
        <Empty title="还没有可用的财务报表数据" hint="运行一次 SEC 财务事实同步；未同步时不展示空白表格。" />
      </Card>
    );
  }

  const fmt = (v: number | null, unit: string) => {
    if (v === null) return '—';
    if (unit === 'USD/shares') return fmtNum(v);
    return fmtCompact(v);
  };

  const Block = ({ title, lines }: { title: string; lines: Statements['statements']['income'] }) => (
    <Card style={{ marginBottom: 14 }}>
      <CardHead title={title} meta={data.periodType === 'FY' ? '年度' : '季度'} />
      <div style={{ overflowX: 'auto' }}>
        <table className="data">
          <thead>
            <tr><th>项目</th>{data.periods.map((p) => <th key={p} className="right">{p}</th>)}</tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.label}>
                <td>{line.label}</td>
                {line.values.map((v, i) => (
                  <td key={i} className="right num">{fmt(v, line.unit)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );

  return (
    <div>
      <div className="row" style={{ marginBottom: 10 }}>
        <div className="seg">
          <button aria-pressed={periodType === 'FY'} onClick={() => setPeriodType('FY')}>年度</button>
          <button aria-pressed={periodType === 'Q'} onClick={() => setPeriodType('Q')}>季度</button>
        </div>
        <span className="tiny faint">口径：SEC XBRL 原始申报值，未做重述或调整；缺失期间显示 —。</span>
      </div>

      <div className="grid two" style={{ marginBottom: 14 }}>
        <Card>
          <CardHead title="收入趋势" meta={data.periods[data.periods.length - 1] + ' → ' + data.periods[0]} />
          <div className="card-pad">
            <MiniBars
              values={[...(data.statements.income.find((l) => l.label === '收入')?.values ?? [])].reverse()}
              labels={[...data.periods].reverse().map((p) => p.slice(0, 7))}
              format={(v) => fmtCompact(v)}
            />
          </div>
        </Card>
        <Card>
          <CardHead title="净利率与营业利润率" meta="由报表原始值计算" />
          <div className="card-pad">
            <MiniLine values={[...data.ratios].reverse().map((r) => r.netMargin)} labels={[...data.periods].reverse().map((p) => p.slice(0, 7))} />
            <div className="tiny faint" style={{ marginTop: 4 }}>
              营业利润率：{[...data.ratios].reverse().map((r) => (r.operatingMargin === null ? '—' : `${r.operatingMargin.toFixed(1)}%`)).join(' · ')}
            </div>
          </div>
        </Card>
      </div>

      <Block title="利润表" lines={data.statements.income} />
      <Block title="资产负债表" lines={data.statements.balance} />
      <Block title="现金流与股本" lines={data.statements.cash} />

      <Card>
        <CardHead title="关键比率" meta="由上述原始值直接计算" />
        <div style={{ overflowX: 'auto' }}>
          <table className="data">
            <thead>
              <tr><th>期间</th><th className="right">毛利率</th><th className="right">营业利润率</th><th className="right">净利率</th><th className="right">ROE</th><th className="right">负债/权益</th><th className="right">自由现金流</th></tr>
            </thead>
            <tbody>
              {data.ratios.map((r) => (
                <tr key={r.period}>
                  <td className="num">{r.period}</td>
                  <td className="right num">{fmtPct(r.grossMargin)}</td>
                  <td className="right num">{fmtPct(r.operatingMargin)}</td>
                  <td className="right num">{fmtPct(r.netMargin)}</td>
                  <td className="right num">{fmtPct(r.roe)}</td>
                  <td className="right num">{r.debtToEquity === null ? '—' : `${fmtNum(r.debtToEquity / 100)}x`}</td>
                  <td className="right num">{r.fcf === null ? '—' : fmtCompact(r.fcf)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function CompsTable({ symbol }: { symbol: string }) {
  const { data, error, loading } = useCommand<Comps>('research.comps', { symbol }, [symbol]);
  if (error) return <ErrorNote message={error.message} />;
  if (loading && !data) return <Card className="card-pad"><Loading lines={4} /></Card>;
  if (!data) return null;

  return (
    <Card style={{ marginTop: 14 }}>
      <CardHead title="可比公司" meta={data.industry ?? '行业未标注'} />
      <div style={{ overflowX: 'auto' }}>
        <table className="data">
          <thead>
            <tr><th>公司</th><th className="right">价格</th><th className="right">市值</th><th className="right">P/E</th><th className="right">P/S</th><th className="right">ROE</th></tr>
          </thead>
          <tbody>
            {data.peers.map((p) => (
              <tr key={p.symbol} style={{ background: p.isTarget ? 'var(--surface-2)' : undefined }}>
                <td>
                  <span style={{ fontWeight: p.isTarget ? 650 : 500 }}>{p.symbol}</span>
                  <span className="tiny faint" style={{ marginLeft: 8 }}>{p.name}</span>
                </td>
                <td className="right num">{fmtPrice(p.price)}</td>
                <td className="right num">{p.marketCap === null ? '—' : fmtCompact(p.marketCap)}</td>
                <td className="right num">{p.pe === null ? '—' : `${p.pe}x`}</td>
                <td className="right num">{p.ps === null ? '—' : `${p.ps}x`}</td>
                <td className="right num">{p.roe === null ? '—' : `${p.roe}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="tiny faint" style={{ padding: '8px 14px', margin: 0 }}>{data.note}</p>
    </Card>
  );
}

function ValuationView({ symbol }: { symbol: string }) {
  const [inputs, setInputs] = useState<Record<string, number>>({});
  const [runKey, setRunKey] = useState(0);
  const { data, error, loading } = useCommand<Valuation>('research.valuation', { symbol, ...inputs }, [symbol, runKey]);

  useEffect(() => setInputs({}), [symbol]);

  if (error) return <ErrorNote message={error.message} />;
  if (loading && !data) return <Card className="card-pad"><Loading lines={6} /></Card>;
  if (!data) return null;

  const d = data.defaults;
  const result = data.result;

  return (
    <div className="grid two">
      <Card>
        <CardHead title="DCF 假设" meta="基期数据来自最新年报" />
        <div className="card-pad stack" style={{ gap: 8 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="small">基期自由现金流</span>
            <span className="num small">{d.baseFcf === null ? '—' : fmtCompact(d.baseFcf)}</span>
          </div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="small">现金 / 长期债务</span>
            <span className="num small">{fmtCompact(d.cash)} / {fmtCompact(d.debt)}</span>
          </div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="small">稀释股本</span>
            <span className="num small">{d.shares ? fmtCompact(d.shares) : '—'}</span>
          </div>

          <label className="tiny faint">增长率（默认 8%）<input className="input" inputMode="decimal" placeholder="0.08" onChange={(e) => setInputs((v) => ({ ...v, growth: Number(e.target.value) }))} /></label>
          <label className="tiny faint">折现率（默认 9%）<input className="input" inputMode="decimal" placeholder="0.09" onChange={(e) => setInputs((v) => ({ ...v, discount: Number(e.target.value) }))} /></label>
          <label className="tiny faint">永续增长率（默认 2.5%）<input className="input" inputMode="decimal" placeholder="0.025" onChange={(e) => setInputs((v) => ({ ...v, terminalGrowth: Number(e.target.value) }))} /></label>
          <label className="tiny faint">预测年数（默认 5）<input className="input" inputMode="numeric" placeholder="5" onChange={(e) => setInputs((v) => ({ ...v, years: Number(e.target.value) }))} /></label>

          <button className="btn primary" onClick={() => setRunKey((k) => k + 1)}>重新计算</button>
          <p className="tiny faint" style={{ margin: 0 }}>
            计算是确定性的：EV = Σ PV(FCF) + PV(终值)，股权价值 = EV + 现金 − 债务。结果不是投资建议。
          </p>
        </div>
      </Card>

      <Card>
        <CardHead title="估值结果" meta={result?.perShare ? `每股 ${result.perShare}` : undefined} />
        <div className="card-pad">
          {data.blocked.length ? (
            <Empty title="缺少估值所需数据" hint={data.blocked.join(' ')} />
          ) : result ? (
            <>
              {result.warnings.length ? (
                <div className="err" style={{ marginBottom: 10 }}>{result.warnings.map((w) => <div key={w} className="tiny">{w}</div>)}</div>
              ) : null}
              <table className="data">
                <tbody>
                  <tr><td>显式期现值</td><td className="right num">{fmtCompact(result.pvExplicit)}</td></tr>
                  <tr><td>终值 / 现值</td><td className="right num">{fmtCompact(result.terminalValue)} / {fmtCompact(result.pvTerminal)}</td></tr>
                  <tr><td>企业价值</td><td className="right num">{fmtCompact(result.enterpriseValue)}</td></tr>
                  <tr><td>股权价值</td><td className="right num">{fmtCompact(result.equityValue)}</td></tr>
                  <tr><td><strong>每股价值</strong></td><td className="right num"><strong>{result.perShare === null ? '—' : fmtPrice(result.perShare)}</strong></td></tr>
                  {d.price ? <tr><td>当前价格</td><td className="right num">{fmtPrice(d.price)}</td></tr> : null}
                </tbody>
              </table>

              <div className="kicker" style={{ margin: '14px 0 6px' }}>敏感性（折现率 × 增长率）</div>
              <table className="data">
                <thead><tr><th>折现率 \ 增长</th>{[...new Set(result.sensitivity.map((s) => s.growth))].map((g) => <th key={g} className="right">{fmtPct(g * 100)}</th>)}</tr></thead>
                <tbody>
                  {[...new Set(result.sensitivity.map((s) => s.discount))].map((disc) => (
                    <tr key={disc}>
                      <td className="num">{fmtPct(disc * 100)}</td>
                      {[...new Set(result.sensitivity.map((s) => s.growth))].map((g) => {
                        const cell = result.sensitivity.find((s) => s.discount === disc && s.growth === g);
                        return <td key={g} className="right num">{cell?.perShare === null || cell === undefined ? '—' : fmtPrice(cell.perShare)}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="kicker" style={{ margin: '14px 0 6px' }}>显式期现金流</div>
              <table className="data">
                <thead><tr><th>年</th><th className="right">FCF</th><th className="right">现值</th></tr></thead>
                <tbody>
                  {result.projections.map((p) => (
                    <tr key={p.year}><td>第 {p.year} 年</td><td className="right num">{fmtCompact(p.fcf)}</td><td className="right num">{fmtCompact(p.pv)}</td></tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}
        </div>
      </Card>

      <div style={{ gridColumn: '1 / -1' }}>
        <CompsTable symbol={symbol} />
      </div>
    </div>
  );
}

function ProjectPanel({ projectId, title, evidenceCount, onChanged }: { projectId: string; title: string; evidenceCount: number; onChanged: () => void }) {
  const { data, error, loading, reload } = useCommand<{
    projectId: string; title: string; question: string | null; thesis: { statement: string; stance: string; confidence: number; version: number; invalidation: string | null } | null;
    evidence: Array<{ evidenceId: string; kind: string; snippet: string | null; stance: string; url: string | null }>;
  }>('research.project', { projectId }, [projectId]);
  const red = useCommand<{ checks: Array<{ key: string; label: string; passed: boolean; detail: string }>; score: number; nextActions: string[] }>('research.redTeam', { projectId }, [projectId]);
  const [statement, setStatement] = useState('');
  const [invalidation, setInvalidation] = useState('');
  const [memo, setMemo] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const saveThesis = async () => {
    if (!statement.trim()) return;
    await cmd('research.saveThesis', { projectId, statement, stance: 'long', confidence: 3, invalidation });
    setStatement('');
    setInvalidation('');
    setStatus('已保存新版本 Thesis');
    reload();
    red.reload();
    onChanged();
  };

  const showMemo = async () => {
    const result = await cmd<{ markdown: string }>('research.memo', { projectId });
    setMemo(result.markdown);
  };

  return (
    <div>
      <div className="row" style={{ gap: 8 }}>
        <strong className="serif" style={{ fontSize: 17, fontWeight: 500 }}>{data?.title ?? title}</strong>
        <Badge>{evidenceCount} 证据</Badge>
        {red.data ? <Badge tone={red.data.score >= 70 ? 'ok' : 'warn'}>Red Team {red.data.score}%</Badge> : null}
      </div>
      {data?.question ? <p className="small muted" style={{ margin: '4px 0 8px' }}>{data.question}</p> : null}
      {error ? <ErrorNote message={error.message} /> : null}
      {loading && !data ? <Loading lines={3} /> : null}

      {data?.thesis ? (
        <div style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 8, padding: '10px 12px', margin: '8px 0' }}>
          <div className="row" style={{ gap: 6 }}>
            <Badge tone="accent">Thesis v{data.thesis.version}</Badge>
            <span className="tiny faint">{data.thesis.stance} · 信心 {data.thesis.confidence}/5</span>
          </div>
          <p className="small" style={{ margin: '6px 0 0' }}>{data.thesis.statement}</p>
          {data.thesis.invalidation ? <p className="tiny faint" style={{ margin: '6px 0 0' }}>失效条件：{data.thesis.invalidation}</p> : null}
        </div>
      ) : <p className="small muted" style={{ margin: '4px 0 8px' }}>尚未记录 Thesis。没有判断的备忘录只是笔记。</p>}

      <div className="stack" style={{ gap: 6, marginTop: 8 }}>
        <textarea className="input" rows={2} placeholder="写下或修订判断（保存为新版本）" value={statement} onChange={(e) => setStatement(e.target.value)} />
        <input className="input" placeholder="失效条件（什么证据会推翻它）" value={invalidation} onChange={(e) => setInvalidation(e.target.value)} />
        <div className="row">
          <button className="btn primary sm" onClick={saveThesis} disabled={!statement.trim()}>保存 Thesis</button>
          <button className="btn sm" onClick={showMemo}>生成 Memo</button>
          {status ? <span className="tiny pos">{status}</span> : null}
        </div>
      </div>

      {red.data ? (
        <div style={{ marginTop: 12 }}>
          <div className="kicker" style={{ marginBottom: 4 }}>Red Team 检查</div>
          {red.data.checks.map((c) => (
            <div key={c.key} className="row" style={{ gap: 6, padding: '2px 0' }}>
              <span style={{ color: c.passed ? 'var(--positive)' : 'var(--negative)', width: 12 }}>{c.passed ? '✓' : '✗'}</span>
              <span className="small">{c.label}</span>
              <span className="tiny faint">{c.detail}</span>
            </div>
          ))}
          {red.data.nextActions.length ? <p className="tiny faint" style={{ marginTop: 4 }}>待补：{red.data.nextActions.join('、')}</p> : null}
        </div>
      ) : null}

      {data?.evidence.length ? (
        <div style={{ marginTop: 10 }}>
          <div className="kicker" style={{ marginBottom: 4 }}>证据</div>
          <ul className="small" style={{ margin: 0, paddingLeft: 16 }}>
            {data.evidence.map((e) => (
              <li key={e.evidenceId} style={{ marginBottom: 4 }}>
                <span className="tiny faint">[{e.stance}]</span> {e.snippet ?? e.kind}
                {e.url ? <> · <a href={e.url} target="_blank" rel="noreferrer">来源</a></> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {memo ? (
        <div style={{ marginTop: 12 }}>
          <div className="row">
            <span className="kicker">Markdown 预览</span>
            <span className="spacer" />
            <button className="btn ghost sm" onClick={() => setMemo(null)}>收起</button>
          </div>
          <pre className="mono" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 8, padding: 10, maxHeight: 260, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{memo}</pre>
        </div>
      ) : null}
    </div>
  );
}

function NewProject({ companyId, onCreated }: { companyId: string; onCreated: () => void }) {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <p className="small muted" style={{ margin: 0 }}>该公司还没有研究项目。</p>
      <input className="input" placeholder="研究问题标题，例如：服务业务毛利率能否维持？" value={title} onChange={(e) => setTitle(e.target.value)} />
      <button
        className="btn primary sm"
        disabled={!title.trim() || busy}
        onClick={async () => {
          setBusy(true);
          try {
            await cmd('research.createProject', { title, symbol: companyId });
            setTitle('');
            onCreated();
          } finally {
            setBusy(false);
          }
        }}
      >
        创建项目
      </button>
    </div>
  );
}
