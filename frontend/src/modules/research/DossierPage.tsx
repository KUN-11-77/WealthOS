import { useState } from 'react';
import { useCommand } from '../../shared/api/useCommand.ts';
import { fmtPct, signClass } from '../../shared/format.ts';

type Fact = { label: string; value: number; unit: string; periodEnd: string; accession?: string | null };
type Dossier = {
  company: { name: string; ticker: string; exchange: string; industry: string; cik: string };
  quote: { price: number; changePct: number; asOf: string; freshness: string } | null;
  filings: Array<{ formType: string; filedAt: string; url: string }>;
  facts: Fact[];
  articles: Array<{ articleId: string; title: string; source: string; publishedAt: string }>;
  dataGaps: string[];
};
type Brief = {
  returns: { d1: number | null; d5: number | null; d20: number | null; d60: number | null };
  peers: Array<{ symbol: string; name: string; changePct: number | null; rel20?: number | null }>;
  signals: Array<{ id: string; title: string; finding: string; direction: string; evidence: Array<{ label: string }> }>;
  caveats: string[];
};

export function DossierPage({ symbol }: { symbol: string }) {
  const [sym, setSym] = useState(symbol.toUpperCase());
  const [input, setInput] = useState(symbol.toUpperCase());
  const d = useCommand<Dossier>('research.dossier', { symbol: sym }, [sym]);
  const b = useCommand<Brief>('research.brief', { symbol: sym }, [sym]);
  const c = d.data?.company;
  const q = d.data?.quote;
  if (!c) return <div className="daily-empty">加载研究中…</div>;

  return (
    <div className="dossier">
      <header className="dossier-head">
        <div className="daily-kicker">RESEARCH DOSSIER · 研究档案</div>
        <div className="row" style={{ gap: 6, margin: '6px 0 10px' }}>
          <input className="input" value={input} onChange={(e) => setInput(e.target.value.toUpperCase())} style={{ maxWidth: 140 }}
            onKeyDown={(e) => { if (e.key === 'Enter' && input.trim()) setSym(input.trim()); }} />
          <button className="btn sm" onClick={() => input.trim() && setSym(input.trim())}>查看</button>
          {['NVDA', 'AMD', 'JPM', 'WMT', 'XOM', 'GOOGL', 'AAPL', 'MSFT'].map((s) => (
            <button key={s} className={`btn ghost sm ${sym === s ? 'active' : ''}`} onClick={() => { setSym(s); setInput(s); }}>{s}</button>
          ))}
        </div>
        <div className="dossier-title-row">
          <h1>{c.name}</h1>
          <div className="dossier-quote">
            <span className="dossier-price">{q ? q.price.toFixed(2) : '—'}</span>
            <span className={signClass(q?.changePct)}>{fmtPct(q?.changePct)}</span>
            <span className="tiny faint">{q?.asOf ?? ''} · {q?.freshness ?? ''}</span>
          </div>
        </div>
        <div className="dossier-meta">{c.ticker} · {c.exchange} · {c.industry} · CIK {c.cik}</div>
      </header>

      <div className="dossier-returns">
        {(['d1', 'd5', 'd20', 'd60'] as const).map((k) => (
          <div key={k}><span>{k.replace('d', '')} 日</span><b className={signClass(b.data?.returns?.[k])}>{fmtPct(b.data?.returns?.[k])}</b></div>
        ))}
      </div>

      <div className="dossier-grid">
        <main>
          <h3 className="front-section">INVESTMENT SIGNALS · 研究信号</h3>
          {(b.data?.signals ?? []).map((s) => (
            <article key={s.id} className="signal">
              <h4>{s.title}</h4>
              <p>{s.finding}</p>
              <div className="signal-evidence">{s.evidence.slice(0, 3).map((e, i) => <span key={i}>{e.label}</span>)}</div>
            </article>
          ))}
          {(b.data?.caveats ?? []).length ? (
            <div className="dossier-caveats"><b>不确定性</b>{b.data!.caveats.slice(0, 4).map((x, i) => <div key={i}>· {x}</div>)}</div>
          ) : null}

          <h3 className="front-section" style={{ marginTop: 22 }}>FINANCIALS · 财务事实</h3>
          <table className="dossier-table"><tbody>
            {(d.data?.facts ?? []).slice(0, 10).map((f, i) => (
              <tr key={i}><td>{f.label}</td><td className="num">{f.value.toLocaleString()}</td><td className="tiny faint">{f.unit} · {f.periodEnd}</td></tr>
            ))}
          </tbody></table>
          <div className="front-note">来源：SEC XBRL；金额单位见行内标注；口径为年度事实。</div>
        </main>

        <aside>
          <section>
            <h3 className="front-section">PEERS · 同业</h3>
            <table className="dossier-table"><tbody>
              {(b.data?.peers ?? []).slice(0, 6).map((p) => (
                <tr key={p.symbol}><td>{p.symbol}</td><td className={`num ${signClass(p.rel20 ?? p.changePct)}`}>{fmtPct(p.rel20 ?? p.changePct)}</td></tr>
              ))}
            </tbody></table>
            <div className="front-note">相对同业的 20 日超额收益</div>
          </section>

          <section>
            <h3 className="front-section">FILINGS · 申报</h3>
            {(d.data?.filings ?? []).slice(0, 5).map((f, i) => (
              <div key={i} className="lib-row"><a href={f.url} target="_blank" rel="noreferrer">{f.formType}</a><span className="tiny faint">{f.filedAt}</span></div>
            ))}
          </section>

          <section>
            <h3 className="front-section">COVERAGE · 最近报道</h3>
            {(d.data?.articles ?? []).slice(0, 5).map((a) => (
              <div key={a.articleId} className="lib-row"><span>{a.title}</span><span className="tiny faint">{a.source}</span></div>
            ))}
          </section>

          {(d.data?.dataGaps ?? []).length ? (
            <section>
              <h3 className="front-section">DATA GAPS · 缺口</h3>
              {d.data!.dataGaps.slice(0, 4).map((g, i) => <div key={i} className="front-note">· {g}</div>)}
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
