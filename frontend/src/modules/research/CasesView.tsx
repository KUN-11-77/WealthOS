import { useEffect, useState } from 'react';
import { cmd } from '../../shared/api/client.ts';
import { useCommand } from '../../shared/api/useCommand.ts';
import { Badge, Card, CardHead, Empty, ErrorNote, Loading } from '../../shared/design-system/ui.tsx';
import { fmtPct, signClass, timeAgo } from '../../shared/format.ts';

type CaseRow = { caseId: string; symbol: string | null; scope: string; question: string; status: string; updatedAt: string; evidenceCount: number; latestVersion: number | null };
type CaseDetail = {
  caseId: string; symbol: string | null; question: string; status: string; score: number;
  observations: null | { symbol: string; price: number | null; returns: { d5: number | null; d20: number | null; d60: number | null }; articles7d: number; events30d: number };
  checks: Array<{ key: string; label: string; passed: boolean }>;
  hypotheses: Array<{ hypothesisId: string; statement: string; mechanism: string | null; invalidation: string | null; confidence: number }>;
  evidence: Array<{ evidenceId: string; kind: string; label: string; url: string | null; stance: 'support' | 'counter' | 'context'; excerpt: string | null }>;
  evidenceCounts: { support: number; counter: number; context: number };
  conclusions: Array<{ conclusionId: string; version: number; statement: string; confidence: number; nextChecks: string | null; createdAt: string }>;
  reviews: Array<{ reviewId: string; trigger: string; conclusion: string; notes: string | null; createdAt: string }>;
};

const STATUS_LABEL: Record<string, string> = { open: '进行中', testing: '复核中', concluded: '已结论', archived: '归档' };

export function CasesView({ symbol }: { symbol: string }) {
  const list = useCommand<{ items: CaseRow[] }>('research.cases');
  const triage = useCommand<{ items: Array<{ caseId: string; question: string; reasons: string[] }> }>('research.case.triage');
  const [selected, setSelected] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [scope, setScope] = useState('company');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!selected && list.data?.items.length) setSelected(list.data.items[0].caseId);
  }, [list.data, selected]);

  const create = async () => {
    if (question.trim().length < 8) return;
    setBusy(true);
    try {
      const result = await cmd<{ caseId: string }>('research.case.create', { question, symbol, scope });
      setQuestion('');
      setSelected(result.caseId);
      list.reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid two">
      <Card>
        <CardHead title="研究案例" meta={list.data ? `${list.data.items.length} 个` : undefined} />
        <div className="card-pad" style={{ paddingTop: 8 }}>
          <div className="stack" style={{ gap: 6, marginBottom: 10 }}>
            <input className="input" placeholder={`研究问题（以 ${symbol} 为对象，例如：AI CapEx 是否改变其盈利预期？）`} value={question} onChange={(e) => setQuestion(e.target.value)} />
            <div className="row">
              <select className="input" value={scope} onChange={(e) => setScope(e.target.value)} style={{ width: 140 }}>
                <option value="company">公司</option>
                <option value="industry">行业</option>
                <option value="theme">主题</option>
              </select>
              <button className="btn primary" onClick={create} disabled={busy || question.trim().length < 8}>新建研究</button>
            </div>
          </div>
          {triage.data?.items.length ? (
            <div className="triage">
              <div className="triage-head">待复核 · {triage.data.items.length}</div>
              {triage.data.items.map((t) => (
                <button key={t.caseId} className="triage-row" onClick={() => setSelected(t.caseId)}>
                  <span className="clamp-1">{t.question}</span>
                  <span className="tiny faint">{t.reasons.join(' · ')}</span>
                </button>
              ))}
            </div>
          ) : null}
          {list.loading && !list.data ? <Loading lines={4} /> : null}
          {!list.loading && !list.data?.items.length ? <Empty title="还没有研究案例" hint="从一条新闻、一个异动或一个假设开始。" /> : null}
          <div className="story-list">
            {list.data?.items.map((c) => (
              <button key={c.caseId} className="story" onClick={() => setSelected(c.caseId)} style={{ background: selected === c.caseId ? 'var(--surface-2)' : undefined, borderRadius: 6, padding: '8px', textAlign: 'left' }}>
                <div className="row wrap" style={{ gap: 6 }}>
                  <Badge tone={c.status === 'concluded' ? 'ok' : c.status === 'testing' ? 'warn' : undefined}>{STATUS_LABEL[c.status] ?? c.status}</Badge>
                  {c.symbol ? <span className="tiny faint">{c.symbol}</span> : null}
                  <span className="tiny faint">{c.evidenceCount} 证据</span>
                  {c.latestVersion ? <span className="tiny faint">结论 v{c.latestVersion}</span> : null}
                  <span className="tiny faint">{timeAgo(c.updatedAt)}</span>
                </div>
                <div className="story-title" style={{ fontSize: 14, marginTop: 4 }}>{c.question}</div>
              </button>
            ))}
          </div>
        </div>
      </Card>

      <Card>
        <CardHead title="案例工作台" meta={selected ? '问题 → 假设 → 证据 → 结论 → 复核' : undefined} />
        {selected ? <CaseDetail caseId={selected} onChange={() => list.reload()} /> : <Empty title="选择或新建一个研究案例" hint="每份研究必须有明确问题、假设、证据与失效条件。" />}
      </Card>
    </div>
  );
}

function CaseDetail({ caseId, onChange }: { caseId: string; onChange: () => void }) {
  const { data, error, loading, reload } = useCommand<CaseDetail>('research.case.get', { caseId }, [caseId]);
  const [hypothesis, setHypothesis] = useState('');
  const [invalidation, setInvalidation] = useState('');
  const [evidenceLabel, setEvidenceLabel] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [stance, setStance] = useState<'support' | 'counter' | 'context'>('support');
  const [conclusion, setConclusion] = useState('');
  const [nextChecks, setNextChecks] = useState('');
  const [reviewNote, setReviewNote] = useState('');
  const [reviewVerdict, setReviewVerdict] = useState<'hold' | 'revise' | 'invalidate'>('revise');
  const [report, setReport] = useState<string | null>(null);
  const [noteStatus, setNoteStatus] = useState<string | null>(null);
  const suggestions = useCommand<{ items: Array<{ kind: string; label: string; url: string | null; refId: string | null; reason: string }> }>('research.case.suggest', { caseId }, [caseId, data?.evidence.length]);

  if (error) return <div className="card-pad"><ErrorNote message={error.message} /></div>;
  if (loading && !data) return <div className="card-pad"><Loading lines={6} /></div>;
  if (!data) return null;

  const save = async (name: string, payload: Record<string, unknown>) => {
    await cmd(name, { caseId, ...payload });
    reload();
    onChange();
  };

  return (
    <div className="card-pad stack" style={{ gap: 12 }}>
      <div>
        <div className="row wrap" style={{ gap: 6 }}>
          <Badge tone={data.status === 'concluded' ? 'ok' : data.status === 'testing' ? 'warn' : undefined}>{STATUS_LABEL[data.status] ?? data.status}</Badge>
          <Badge>完整度 {data.score}%</Badge>
        </div>
        <h3 className="serif" style={{ fontSize: 19, margin: '6px 0 2px', fontWeight: 500 }}>{data.question}</h3>
        {data.observations ? (
          <div className="row wrap tiny faint" style={{ gap: 10 }}>
            <span>{data.observations.symbol}</span>
            <span className={signClass(data.observations.returns.d5)}>5 日 {fmtPct(data.observations.returns.d5)}</span>
            <span className={signClass(data.observations.returns.d20)}>20 日 {fmtPct(data.observations.returns.d20)}</span>
            <span>近 7 日 {data.observations.articles7d} 篇报道</span>
            <span>近 30 日 {data.observations.events30d} 个事件</span>
          </div>
        ) : null}
      </div>

      <div className="row wrap" style={{ gap: 6 }}>
        <button className="btn sm" onClick={async () => { const r = await cmd<{ markdown: string }>('research.case.export', { caseId }); setReport(r.markdown); }}>导出报告</button>
        <button className="btn sm" onClick={async () => {
          const r = await cmd<{ markdown: string }>('research.case.export', { caseId });
          await cmd('knowledge.saveNote', { title: `研究结论：${data.question.slice(0, 60)}`, bodyMd: r.markdown, caseId });
          setNoteStatus('已存入知识库');
        }}>存为笔记</button>
        {noteStatus ? <span className="tiny" style={{ color: 'var(--positive)' }}>{noteStatus}</span> : null}
      </div>

      {report ? (
        <div>
          <div className="row"><span className="kicker">报告预览</span><span className="spacer" /><button className="btn ghost sm" onClick={() => setReport(null)}>收起</button></div>
          <pre className="mono" style={{ background: 'var(--surface-2)', border: '1px solid var(--line)', borderRadius: 8, padding: 10, maxHeight: 260, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{report}</pre>
        </div>
      ) : null}

      <div className="row wrap" style={{ gap: 6 }}>
        {data.checks.map((c) => (
          <span key={c.key} className="tiny" style={{ color: c.passed ? 'var(--positive)' : 'var(--negative)' }}>{c.passed ? '✓' : '✗'} {c.label}</span>
        ))}
      </div>

      <div>
        <div className="kicker">假设</div>
        {data.hypotheses.map((h) => (
          <div key={h.hypothesisId} style={{ borderLeft: '2px solid var(--line-strong)', paddingLeft: 8, margin: '6px 0' }}>
            <div className="small">{h.statement}</div>
            <div className="tiny faint">{h.mechanism ? `机制：${h.mechanism}` : ''} {h.invalidation ? ` · 失效：${h.invalidation}` : ''} · 信心 {h.confidence}/5</div>
          </div>
        ))}
        <div className="stack" style={{ gap: 4, marginTop: 6 }}>
          <input className="input" placeholder="假设（可证伪）" value={hypothesis} onChange={(e) => setHypothesis(e.target.value)} />
          <input className="input" placeholder="失效条件" value={invalidation} onChange={(e) => setInvalidation(e.target.value)} />
          <button className="btn sm" onClick={() => hypothesis.trim() && save('research.case.hypothesis', { statement: hypothesis, invalidation }).then(() => { setHypothesis(''); setInvalidation(''); })}>添加假设</button>
        </div>
      </div>

      <div>
        <div className="kicker">证据矩阵（支持 {data.evidenceCounts.support} · 反证 {data.evidenceCounts.counter} · 背景 {data.evidenceCounts.context}）</div>
        {(['support', 'counter', 'context'] as const).map((s) => (
          <div key={s} style={{ marginTop: 4 }}>
            <div className="tiny faint">{s === 'support' ? '支持' : s === 'counter' ? '反证' : '背景'}</div>
            {data.evidence.filter((e) => e.stance === s).map((e) => (
              <div key={e.evidenceId} className="small" style={{ margin: '2px 0' }}>
                · {e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.label}</a> : e.label}
                <span className="tiny faint"> [{e.kind}]</span>
              </div>
            ))}
          </div>
        ))}
        <div className="stack" style={{ gap: 4, marginTop: 6 }}>
          <div className="row" style={{ gap: 6 }}>
            <select className="input" value={stance} onChange={(e) => setStance(e.target.value as typeof stance)} style={{ width: 96 }}>
              <option value="support">支持</option>
              <option value="counter">反证</option>
              <option value="context">背景</option>
            </select>
            <input className="input" placeholder="证据说明" value={evidenceLabel} onChange={(e) => setEvidenceLabel(e.target.value)} />
          </div>
          <input className="input" placeholder="来源链接（可选）" value={evidenceUrl} onChange={(e) => setEvidenceUrl(e.target.value)} />
          <button className="btn sm" onClick={() => evidenceLabel.trim() && save('research.case.evidence', { kind: 'note', label: evidenceLabel, stance, url: evidenceUrl || undefined }).then(() => { setEvidenceLabel(''); setEvidenceUrl(''); })}>添加证据</button>
        </div>
      </div>

      <div>
        <div className="kicker">建议证据（不会自动加入，需选择立场）</div>
        {suggestions.data?.items.length ? suggestions.data.items.map((sug) => (
          <div key={`${sug.kind}-${sug.label}`} className="row" style={{ gap: 6, alignItems: 'flex-start', padding: '3px 0' }}>
            <span className="small clamp-2" style={{ flex: 1, minWidth: 0 }}>
              {sug.url ? <a href={sug.url} target="_blank" rel="noreferrer">{sug.label}</a> : sug.label}
              <span className="tiny faint"> · {sug.reason}</span>
            </span>
            <button className="btn ghost sm" onClick={() => save('research.case.evidence', { kind: sug.kind, label: sug.label, url: sug.url ?? undefined, refId: sug.refId ?? undefined, stance: 'support' }).then(() => suggestions.reload())}>支持</button>
            <button className="btn ghost sm" onClick={() => save('research.case.evidence', { kind: sug.kind, label: sug.label, url: sug.url ?? undefined, refId: sug.refId ?? undefined, stance: 'counter' }).then(() => suggestions.reload())}>反证</button>
            <button className="btn ghost sm" onClick={() => save('research.case.evidence', { kind: sug.kind, label: sug.label, url: sug.url ?? undefined, refId: sug.refId ?? undefined, stance: 'context' }).then(() => suggestions.reload())}>背景</button>
          </div>
        )) : <div className="tiny faint">暂无可建议的证据（或已全部加入）。</div>}
      </div>

      <div>
        <div className="kicker">结论</div>
        {data.conclusions.map((c) => (
          <div key={c.conclusionId} style={{ margin: '6px 0' }}>
            <div className="small"><Badge tone="accent">v{c.version}</Badge> {c.statement}</div>
            <div className="tiny faint">信心 {c.confidence}/5 {c.nextChecks ? `· 观察：${c.nextChecks}` : ''} · {timeAgo(c.createdAt)}</div>
          </div>
        ))}
        <div className="stack" style={{ gap: 4, marginTop: 6 }}>
          <textarea className="input" rows={2} placeholder="结论（必须能被证据支持，并写出不确定性）" value={conclusion} onChange={(e) => setConclusion(e.target.value)} />
          <input className="input" placeholder="后续观察指标" value={nextChecks} onChange={(e) => setNextChecks(e.target.value)} />
          <button className="btn primary sm" onClick={() => conclusion.trim() && save('research.case.conclude', { statement: conclusion, confidence: 3, nextChecks }).then(() => { setConclusion(''); setNextChecks(''); })}>保存结论</button>
        </div>
      </div>

      <div>
        <div className="kicker">复核</div>
        {data.reviews.map((r) => (
          <div key={r.reviewId} className="small" style={{ margin: '4px 0' }}>
            <Badge tone={r.conclusion === 'invalidate' ? 'bad' : r.conclusion === 'hold' ? 'ok' : 'warn'}>{r.conclusion}</Badge>
            <span className="tiny faint"> {r.trigger} · {timeAgo(r.createdAt)}</span>
            {r.notes ? <div className="tiny muted">{r.notes}</div> : null}
          </div>
        ))}
        <div className="stack" style={{ gap: 4, marginTop: 6 }}>
          <div className="row" style={{ gap: 6 }}>
            <select className="input" value={reviewVerdict} onChange={(e) => setReviewVerdict(e.target.value as typeof reviewVerdict)} style={{ width: 110 }}>
              <option value="hold">维持</option>
              <option value="revise">修改</option>
              <option value="invalidate">推翻</option>
            </select>
            <input className="input" placeholder="复核说明" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
          </div>
          <button className="btn sm" onClick={() => save('research.case.review', { trigger: 'manual', conclusion: reviewVerdict, notes: reviewNote }).then(() => setReviewNote(''))}>记录复核</button>
        </div>
      </div>
    </div>
  );
}
