import type { Db } from '../infrastructure/db.ts';
import { copyedit } from './copyedit.ts';
import { newId } from '../infrastructure/log.ts';
import type { EvidenceItem } from '../infrastructure/intelligence.ts';
import { evidenceForTopic, type BriefingTopic } from './briefing.ts';
import { getBars, getQuote } from './market.ts';

export type ResearchPacket = {
  packetId: string;
  topic: BriefingTopic;
  title: string;
  facts: Array<{ sourceId: string; statement: string; source: string; publishedAt: string | null }>;
  market: Array<{ label: string; value: string }>;
  calculations: Array<{ name: string; formula: string; value: string; inputs?: Record<string, string | number | null> }>;
  concepts: Array<{ conceptId: string; title: string; reason: string; plain?: string; chapter?: number; textbook?: string }>;
  evidence: EvidenceItem[];
  counter: string[];
  unknowns: string[];
  sources: Array<{ label: string; url: string }>;
  status: string;
  verdict: string | null;
  review: unknown;
};

function returns(db: Db, symbol: string) {
  const bars = getBars(db, symbol, 65);
  const q = getQuote(db, symbol);
  // Use the quote price as P_t so the packet and the article quote the same number.
  const last = q?.price ?? bars[bars.length - 1]?.close ?? null;
  const ret = (n: number) => {
    if (!last || bars.length < n + 1) return null;
    const start = bars[Math.max(0, bars.length - 1 - n)].close;
    return start ? Number((((last - start) / start) * 100).toFixed(2)) : null;
  };
  return { last, d1: q?.changePct ?? ret(1), d5: ret(5), d20: ret(20), d60: ret(60) };
}

/** Theory retrieval: direct title/alias matches first; a small curated theme map as fallback. */
export function retrieveConcepts(db: Db, text: string, limit = 4): Array<{ conceptId: string; title: string; reason: string; plain: string; chapter: number; textbook: string }> {
  const lower = text.toLowerCase();
  const GENERIC = new Set(['accounting','statement','statements','time','earnings','revenue','market','markets','company','companies','business','price','prices','value','values','risk','risks','cash','stock','stocks','rate','rates','debt','cost','costs','income','profit','profits','growth','capital','financial','finance']);
  const rows = db.prepare('SELECT concept_id,title,alias,plain,chapter,textbook FROM curriculum_concepts').all() as Array<{ concept_id: string; title: string; alias: string | null; plain: string; chapter: number; textbook: string }>;
  const byId = new Map(rows.map((r) => [r.concept_id, r]));
  const out: Array<{ conceptId: string; title: string; reason: string; plain: string; chapter: number; textbook: string }> = [];
  const seen = new Set<string>();
  const push = (id: string, reason: string) => {
    const c = byId.get(id);
    if (!c || seen.has(id)) return;
    seen.add(id);
    out.push({ conceptId: id, title: c.title, reason, plain: c.plain, chapter: c.chapter, textbook: c.textbook });
  };
  // 1) Exact title or alias-token matches, highest confidence.
  for (const c of rows) {
    if (text.includes(c.title) && c.title.length >= 2) push(c.concept_id, `匹配到 “${c.title}”`);
    const alias = (c.alias ?? '').toLowerCase();
    const DOMAIN = new Set(['governance','liquidity','collateral','contango','backwardation','duration','leverage','inflation','deflation','recession','monopoly','oligopoly','arbitrage','volatility','correlation','restructuring','compliance','repo','repurchase']);
    for (const phrase of alias.split(/[;|,]/).map((x) => x.trim()).filter((x) => x.length > 5)) {
      if (lower.includes(phrase)) push(c.concept_id, `匹配到 “${phrase}”`);
    }
    for (const tok of alias.split(/[^a-z0-9]+/).filter((w) => DOMAIN.has(w) && !GENERIC.has(w))) {
      if (new RegExp(`\\b${tok}\\b`, 'i').test(lower)) push(c.concept_id, `匹配到 “${tok}”`);
    }
    if (out.length >= limit) return out.slice(0, limit);
  }
  // 2) Curated theme fallback. Keep it small and transparent.
  const THEMES: Array<[RegExp, string[]]> = [
    [/internal control|material weakness|audit committee|tone at the top|10-q/i, ['c-governance', 'c-regulation', 'c-risk']],
    [/export control|tariff|sanction/i, ['c-regulation', 'c-supplychain']],
    [/inflation|cpi|monetary|fed\b|rate hike/i, ['c-inflation', 'c-monetary', 'c-supplyshock']],
    [/bank run|deposit|liquidity/i, ['c-liquidity', 'c-credit', 'c-risk']],
    [/short squeeze|short interest|buyback/i, ['c-short', 'c-bidask']],
    [/oil|inventory|contango|backwardation/i, ['c-futures', 'c-storage', 'c-termstructure']],
    [/ai capex|data center|capital expenditure/i, ['c-capex', 'c-aicapex', 'c-roic']],
    [/earnings|revenue|guidance/i, ['c-revenue', 'c-expect', 'c-multiples']],
  ];
  for (const [re, ids] of THEMES) {
    if (!re.test(text)) continue;
    for (const id of ids) push(id, `主题匹配：${re.source.split('|')[0]}`);
    break;
  }
  return out.slice(0, limit);
}

export function buildPacket(db: Db, topic: BriefingTopic): ResearchPacket {
  const evidence = evidenceForTopic(db, topic);
  const text = evidence.map((e) => `${e.title} ${e.summary ?? ''}`).join(' ').toLowerCase();
  const theoryText = [topic.title, ...evidence.filter((e) => !/^(market|fact|sec|kb):/.test(e.sourceId)).map((e) => e.title)].join(' ');

  const facts = evidence.map((e) => ({
    sourceId: e.sourceId, statement: e.title, source: e.source, publishedAt: e.publishedAt ?? null,
  }));

  const market: Array<{ label: string; value: string }> = [];
  const calculations: Array<{ name: string; formula: string; value: string }> = [];
  let sym = /^[A-Z.]{1,6}$/.test(topic.ref) ? topic.ref : null;
  if (!sym && topic.kind === 'event') {
    const ev = db.prepare('SELECT title FROM events WHERE event_id=?').get(topic.ref) as { title: string } | undefined;
    if (ev) {
      const companies = db.prepare('SELECT ticker, name FROM companies').all() as Array<{ ticker: string; name: string }>;
      const t = ev.title.toLowerCase();
      const hit = companies.find((c) => t.includes(c.ticker.toLowerCase()) || (c.name.length > 3 && t.includes(c.name.split(' ')[0].toLowerCase())));
      if (hit) sym = hit.ticker;
    }
  }
  if (sym) {
    const q = getQuote(db, sym);
    if (q) market.push({ label: `${sym} 最新价`, value: `${q.price} (${q.changePct ?? 0}%)` });
    const r = returns(db, sym);
    market.push({ label: `${sym} 区间收益`, value: `1日 ${r.d1 ?? '—'}% · 5日 ${r.d5 ?? '—'}% · 20日 ${r.d20 ?? '—'}% · 60日 ${r.d60 ?? '—'}%` });
    const windows: Array<[string, number, number | null]> = [['1 日收益', 1, r.d1], ['5 日收益', 5, r.d5], ['20 日收益', 20, r.d20], ['60 日收益', 60, r.d60]];
    const bars = getBars(db, sym, 65);
    const lastPrice = r.last;
    for (const [name, n, val] of windows) {
      if (val === null || bars.length < n + 1 || !lastPrice) continue;
      const end = bars[bars.length - 1];
      const start = bars[Math.max(0, bars.length - 1 - n)];
      calculations.push({ name, formula: '(P_t / P_{t-n}) - 1', value: `${val}%`, inputs: { P_t: lastPrice, date_t: end.ts.slice(0, 10), [`P_t-${n}`]: start.close, [`date_t-${n}`]: start.ts.slice(0, 10) } });
    }
  }

  const concepts = retrieveConcepts(db, theoryText, 4);

  if (sym) {
    const co = db.prepare('SELECT company_id FROM companies WHERE ticker=?').get(sym) as { company_id: string } | undefined;
    if (co) {
      const filings = db.prepare("SELECT f.filing_id, f.form_type, f.filed_at, f.url, f.description, t.text FROM filings f LEFT JOIN filing_texts t ON t.filing_id=f.filing_id WHERE f.company_id=? AND f.form_type IN ('10-Q','10-K','8-K','NT 10-Q') ORDER BY f.filed_at DESC LIMIT 3").all(co.company_id) as Array<{ filing_id: string; form_type: string; filed_at: string; url: string; description: string | null; text: string | null }>;
      for (const f of filings) {
        evidence.push({ sourceId: `sec:${f.filing_id}`, title: `${f.form_type} · ${f.filed_at}`, summary: (f.text ? f.text.slice(0, 1400) : f.description) ?? f.form_type, url: f.url, source: 'SEC EDGAR', publishedAt: f.filed_at });
      }
      const wanted = ['Revenues','RevenueFromContractWithCustomerExcludingAssessedTax','CostOfRevenue','GrossProfit','NetCashProvidedByUsedInOperatingActivities','AccountsReceivableNetCurrent','Assets'];
      const ff = db.prepare(`SELECT label, value, unit, period_end, form FROM financial_facts WHERE company_id=? AND concept IN (${wanted.map(() => '?').join(',')}) ORDER BY period_end DESC LIMIT 8`).all(co.company_id, ...wanted.map((w) => `us-gaap:${w}`)) as Array<{ label: string; value: number; unit: string; period_end: string; form: string }>;
      for (const f of ff) {
        const v = f.unit === 'USD' ? `${(f.value / 1e9).toFixed(2)}B USD` : `${f.value} ${f.unit}`;
        facts.push({ sourceId: `fact:${f.label}:${f.period_end}`, statement: `${f.label}：${v}（${f.period_end}，${f.form}）`, source: 'SEC XBRL', publishedAt: f.period_end });
      }
    }
  }

  const counter: string[] = [];
  if (sym) counter.push('价格变化与新闻时间相邻不等同于因果，需排除行业与宏观共同因素。');
  counter.push('证据只覆盖标题与摘要，缺少全文与官方口径时，结论应保持保守。');

  const unknowns: string[] = [];
  if (evidence.length < 3) unknowns.push('证据数量偏少，可能存在未覆盖的关键信息。');
  if (!sym) unknowns.push('非公司标的，缺少市场反应数据。');
  if (sym) {
    unknowns.push('缺少成交量、盘前盘后与期权隐含波动率数据，无法判断资金流向。');
    unknowns.push('新闻流只覆盖标题与摘要，未验证是否有未进入 XBRL 的负面信息。');
  }

  return {
    packetId: newId('pkt'),
    topic,
    title: topic.title,
    facts,
    market,
    calculations,
    concepts,
    evidence,
    counter,
    unknowns,
    sources: evidence.map((e) => ({ label: e.source, url: e.url })).filter((s) => s.url),
    status: 'draft',
    verdict: null,
    review: null,
  };
}

export function savePacket(db: Db, packet: ResearchPacket) {
  db.prepare(
    `INSERT INTO research_packets (packet_id,topic_kind,topic_ref,title,facts_json,market_json,calculations_json,concepts_json,evidence_json,counter_json,unknowns_json,sources_json,status,verdict,review_json)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    packet.packetId, packet.topic.kind, packet.topic.ref, packet.title,
    JSON.stringify(packet.facts), JSON.stringify(packet.market), JSON.stringify(packet.calculations),
    JSON.stringify(packet.concepts), JSON.stringify(packet.evidence), JSON.stringify(packet.counter),
    JSON.stringify(packet.unknowns), JSON.stringify(packet.sources), packet.status,
    packet.verdict, packet.review ? JSON.stringify(packet.review) : null,
  );
}

export function reviewPacket(db: Db, packet: ResearchPacket, checks: Array<{ label: string; passed: boolean }>): string {
  const failed = checks.filter((c) => !c.passed);
  const verdict = failed.length === 0 ? 'PASS' : failed.length <= 1 ? 'REVISE' : 'REJECT';
  db.prepare('UPDATE research_packets SET status=?, verdict=?, review_json=? WHERE packet_id=?')
    .run(verdict === 'REJECT' ? 'rejected' : 'reviewed', verdict, JSON.stringify({ checks }), packet.packetId);
  return verdict;
}

export function editorialQueue(db: Db, limit = 10) {
  const rows = db.prepare(
    `SELECT p.packet_id, p.title, p.topic_kind, p.topic_ref, p.status, p.verdict, p.review_json,
            p.created_at, p.editorial_decision, b.briefing_id, b.quality_score
     FROM research_packets p LEFT JOIN briefings b ON b.packet_id = p.packet_id
     ORDER BY p.created_at DESC LIMIT ?`,
  ).all(limit) as Array<Record<string, unknown>>;
  const seen = new Set<string>();
  const items = [] as Array<Record<string, unknown>>;
  for (const r of rows as Array<Record<string, unknown>>) {
    const title = String(r.title);
    const key = `${r.topic_kind}:${r.topic_ref ?? title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const review = r.review_json ? (JSON.parse(String(r.review_json)) as { ai?: { verdict?: string; issues?: Array<{ severity: string; type: string }> } }) : null;
    items.push({
      packetId: r.packet_id, title, topicKind: r.topic_kind, topicRef: r.topic_ref,
      status: r.status, verdict: review?.ai?.verdict ?? r.verdict, decision: r.editorial_decision,
      briefingId: r.briefing_id, qualityScore: r.quality_score,
      copyeditScore: r.briefing_id ? copyedit(db, String(r.briefing_id)).score : null,
      issues: review?.ai?.issues ?? [], createdAt: r.created_at,
    });
  }
  return items;
}

export function decidePacket(db: Db, packetId: string, decision: 'approve' | 'reject' | 'golden') {
  db.prepare('UPDATE research_packets SET editorial_decision=?, decided_at=? WHERE packet_id=?')
    .run(decision, new Date().toISOString(), packetId);
  return { packetId, decision };
}

export function editorialStats(db: Db) {
  const golden = (db.prepare("SELECT COUNT(*) AS n FROM research_packets WHERE editorial_decision='golden'").get() as { n: number }).n;
  const approved = (db.prepare("SELECT COUNT(*) AS n FROM research_packets WHERE editorial_decision='approve'").get() as { n: number }).n;
  const rejected = (db.prepare("SELECT COUNT(*) AS n FROM research_packets WHERE editorial_decision='reject'").get() as { n: number }).n;
  const published = (db.prepare("SELECT COUNT(*) AS n FROM briefings WHERE status='ok'").get() as { n: number }).n;
  return { golden, approved, rejected, published, target: 20 };
}
