import { useEffect, useState } from 'react';
import { cmd } from '../../shared/api/client.ts';
import { useCommand } from '../../shared/api/useCommand.ts';
import { Badge, Card, CardHead, Empty, ErrorNote, Loading, PriceChart } from '../../shared/design-system/ui.tsx';
import { fmtCompact, fmtDate, fmtNum, fmtPct, fmtPrice, signClass, timeAgo } from '../../shared/format.ts';

type Dossier = {
  company: { companyId: string; name: string; ticker: string | null; cik: string | null; exchange: string | null; industry: string | null } | null;
  quote: { price: number; changePct: number | null; asOf: string; freshness: string; marketStatus: string } | null;
  bars: Array<{ ts: string; close: number }>;
  filings: Array<{ filingId: string; formType: string; filedAt: string; period: string | null; url: string; description: string | null }>;
  facts: Array<{ concept: string; label: string; unit: string; value: number; periodEnd: string; periodType: string; fy: number | null }>;
  articles: Array<{ articleId: string; title: string; source: string; publishedAt: string | null; url: string }>;
  projects: Array<{ projectId: string; title: string; status: string; evidenceCount: number }>;
  dataGaps: string[];
};

const SYMBOLS = ['AAPL', 'MSFT', 'NVDA', 'GOOGL', 'AMZN', 'TSLA'];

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

export function ResearchPage({ symbol = 'AAPL', navigate }: { symbol?: string; navigate: (to: string) => void }) {
  const [active, setActive] = useState(symbol);
  useEffect(() => setActive(symbol), [symbol]);
  const { data, error, loading, reload } = useCommand<Dossier>('research.dossier', { symbol: active }, [active]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-kicker">Research</div>
          <h1 className="page-title">研究</h1>
          <p className="page-sub">公司档案由身份、财务事实、监管申报、相关报道与研究项目组成；每个结论都回到证据。</p>
        </div>
        <div className="row">
          <select className="input" style={{ width: 130 }} value={active} onChange={(e) => { setActive(e.target.value); navigate(`#/research/${e.target.value}`); }} aria-label="选择公司">
            {SYMBOLS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <button className="btn" onClick={reload} disabled={loading}>刷新</button>
        </div>
      </div>

      {error ? <ErrorNote message={error.message} /> : null}
      {loading && !data ? <Card className="card-pad"><Loading lines={8} /></Card> : null}

      {data?.company ? (
        <>
          <Card style={{ marginBottom: 16 }}>
            <div className="card-pad row wrap" style={{ alignItems: 'flex-end', gap: 24 }}>
              <div>
                <div className="row" style={{ gap: 8 }}>
                  <span className="kicker">{data.company.exchange}</span>
                  <Badge>{data.company.industry ?? '行业未标注'}</Badge>
                </div>
                <h2 className="serif" style={{ fontSize: 26, margin: '4px 0 2px', fontWeight: 500 }}>{data.company.name}</h2>
                <div className="small muted">
                  {data.company.ticker} · CIK {data.company.cik ?? '—'}
                </div>
              </div>
              <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
                <div className="num" style={{ fontSize: 28 }}>{fmtPrice(data.quote?.price)}</div>
                <div className={`num small ${signClass(data.quote?.changePct)}`}>{fmtPct(data.quote?.changePct)}</div>
                <div className="tiny faint">{data.quote ? `${data.quote.freshness} · ${timeAgo(data.quote.asOf)}` : '无报价'}</div>
              </div>
            </div>
          </Card>

          {data.dataGaps.length ? (
            <div className="err" style={{ marginBottom: 16 }}>
              <strong>数据缺口（不填补，只标注）</strong>
              <div className="tiny" style={{ marginTop: 4 }}>{data.dataGaps.join(' · ')}</div>
            </div>
          ) : null}

          <div className="grid two" style={{ marginBottom: 16 }}>
            <Card>
              <CardHead title="财务事实" meta="SEC XBRL · 最新年度" />
              <div className="card-pad" style={{ paddingTop: 4 }}>
                {data.facts.length ? (
                  <table className="data">
                    <thead>
                      <tr><th>指标</th><th className="right">数值</th><th className="right">期间</th></tr>
                    </thead>
                    <tbody>
                      {data.facts.slice(0, 10).map((f) => (
                        <tr key={f.concept + f.periodEnd}>
                          <td>{FACT_LABELS[f.concept] ?? f.label}</td>
                          <td className="right num">
                            {f.unit === 'USD/shares' ? fmtNum(f.value) : fmtCompact(f.value)}
                          </td>
                          <td className="right num faint">{f.periodEnd}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <Empty title="暂无财务事实" hint="运行 SEC 事实同步。" />
                )}
              </div>
            </Card>

            <Card>
              <CardHead title="价格结构" meta="1 年日线" />
              <div className="card-pad">
                <PriceChart points={data.bars} height={220} label={`${active} 价格`} />
              </div>
            </Card>
          </div>

          <div className="grid two">
            <div className="stack" style={{ gap: 16 }}>
              <Card>
                <CardHead title="监管申报" meta={`${data.filings.length} 条`} />
                <div className="card-pad" style={{ paddingTop: 4 }}>
                  {data.filings.length ? (
                    <table className="data">
                      <tbody>
                        {data.filings.map((f) => (
                          <tr key={f.filingId}>
                            <td style={{ width: 70 }}><Badge>{f.formType}</Badge></td>
                            <td className="num small">{fmtDate(f.filedAt)}</td>
                            <td className="small muted clamp-2">{f.description ?? f.period ?? ''}</td>
                            <td className="right"><a className="btn ghost sm" href={f.url} target="_blank" rel="noreferrer">sec.gov ↗</a></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <Empty title="暂无申报记录" hint="运行申报同步。" />
                  )}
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
                  ) : (
                    <Empty title="没有与该公司的关联报道" hint="新闻提到公司名称或代码时会自动关联。" />
                  )}
                </div>
              </Card>
            </div>

            <Card>
              <CardHead title="研究项目" meta="Thesis · Evidence · Memo" />
              <div className="card-pad" style={{ paddingTop: 8 }}>
                {data.projects.length ? (
                  <div className="stack" style={{ gap: 14 }}>
                    {data.projects.map((p) => (
                      <ProjectPanel key={p.projectId} projectId={p.projectId} title={p.title} evidenceCount={p.evidenceCount} onChanged={reload} />
                    ))}
                  </div>
                ) : (
                  <NewProject companyId={data.company.companyId} onCreated={reload} />
                )}
              </div>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}

function ProjectPanel({ projectId, title, evidenceCount, onChanged }: { projectId: string; title: string; evidenceCount: number; onChanged: () => void }) {
  const { data, error, loading, reload } = useCommand<{
    projectId: string; title: string; question: string | null; thesis: { statement: string; stance: string; confidence: number; version: number; invalidation: string | null } | null;
    evidence: Array<{ evidenceId: string; kind: string; snippet: string | null; stance: string; url: string | null }>;
  }>('research.project', { projectId }, [projectId]);
  const [statement, setStatement] = useState('');
  const [invalidation, setInvalidation] = useState('');
  const [saving, setSaving] = useState(false);
  const [memo, setMemo] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const saveThesis = async () => {
    if (!statement.trim()) return;
    setSaving(true);
    try {
      await cmd('research.saveThesis', { projectId, statement, stance: 'long', confidence: 3, invalidation });
      setStatement('');
      setInvalidation('');
      setNote('已保存新版本 Thesis');
      reload();
      onChanged();
    } finally {
      setSaving(false);
    }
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
      ) : (
        <p className="small muted" style={{ margin: '4px 0 8px' }}>尚未记录 Thesis。没有判断的备忘录只是笔记。</p>
      )}

      <div className="stack" style={{ gap: 6, marginTop: 8 }}>
        <textarea className="input" rows={2} placeholder="写下或修订你的判断（会保存为新版本）" value={statement} onChange={(e) => setStatement(e.target.value)} />
        <input className="input" placeholder="失效条件（什么证据会推翻它）" value={invalidation} onChange={(e) => setInvalidation(e.target.value)} />
        <div className="row">
          <button className="btn primary sm" onClick={saveThesis} disabled={saving || !statement.trim()}>{saving ? '保存中…' : '保存 Thesis'}</button>
          <button className="btn sm" onClick={showMemo}>生成 Memo</button>
          {note ? <span className="tiny pos">{note}</span> : null}
        </div>
      </div>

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
