import type { Db } from '../infrastructure/db.ts';
import { listBriefings } from './briefing.ts';
import { getBars, getCompanyBySymbol, getMacro, getOverview, getQuote, getSectorRotation } from './market.ts';
import { curriculumTree, listLessons } from './lesson.ts';

/** Assemble the daily paper from already-generated, evidence-backed pieces. */
export function getPaper(db: Db) {
  const briefings = listBriefings(db, 12);
  const analysis = briefings.find((b) => (b as unknown as { promptId?: string }).promptId === 'news.analysis') ?? briefings[0] ?? null;
  const lessons = listLessons(db, 8);
  const chartLesson = lessons.find((l) => l.kind === 'chart') ?? lessons[0] ?? null;
  const caseLesson = lessons.find((l) => l.kind !== 'chart') ?? null;
  const overview = getOverview(db);
  const rotation = getSectorRotation(db, 'd1');
  const macro = getMacro(db).slice(0, 4);
  const modules = curriculumTree(db);
  const concept = modules.flatMap((m) => m.concepts).sort((a, b) => b.lessonCount - a.lessonCount)[0] ?? null;
  const conceptSource = concept
    ? (db.prepare(
        `SELECT b.title AS book, s.page_no AS page
         FROM kb_concept_sources s JOIN kb_books b ON b.book_id = s.book_id
         WHERE s.concept_id = ? ORDER BY s.score DESC, s.page_no LIMIT 1`,
      ).get(concept.conceptId) as { book: string; page: number } | undefined) ?? null
    : null;
  const leadSymbol = analysis?.topicRef && /^[A-Z.]{1,6}$/.test(analysis.topicRef) ? analysis.topicRef : null;
  const leadQuote = leadSymbol ? getQuote(db, leadSymbol) : null;
  let leadReturns: Array<{ label: string; value: number }> | null = null;
  if (leadSymbol) {
    // Prefer the packet that produced the article, so the bars and the prose agree.
    const packet = db.prepare("SELECT calculations_json FROM research_packets WHERE topic_ref=? ORDER BY created_at DESC LIMIT 1").get(leadSymbol) as { calculations_json: string } | undefined;
    if (packet) {
      try {
        const calcs = JSON.parse(packet.calculations_json) as Array<{ name: string; value: string }>;
        const pick = (name: string) => {
          const hit = calcs.find((c) => c.name === name);
          const n = hit ? Number.parseFloat(hit.value) : NaN;
          return Number.isFinite(n) ? n : null;
        };
        const mapped: Array<{ label: string; value: number }> = [];
        for (const [label, name] of [['1D', '1 日收益'], ['5D', '5 日收益'], ['20D', '20 日收益'], ['60D', '60 日收益']] as const) {
          const v = pick(name);
          if (v !== null) mapped.push({ label, value: v });
        }
        if (mapped.length) leadReturns = mapped;
      } catch { /* fall through to bars */ }
    }
    if (!leadReturns && leadQuote?.price) {
      const bars = getBars(db, leadSymbol, 65);
      const ret = (n: number) => {
        if (bars.length < n + 1) return null;
        const start = bars[bars.length - 1 - n].close;
        return start ? Number((((leadQuote.price! - start) / start) * 100).toFixed(2)) : null;
      };
      leadReturns = [
        { label: '1D', value: leadQuote.changePct ?? 0 },
        { label: '5D', value: ret(5) ?? 0 },
        { label: '20D', value: ret(20) ?? 0 },
        { label: '60D', value: ret(60) ?? 0 },
      ].filter((r) => Number.isFinite(r.value));
    }
  }
  let leadImage: string | null = null;
  if (leadSymbol) {
    const company = getCompanyBySymbol(db, leadSymbol);
    if (company) {
      const row = db.prepare(
        `SELECT a.image_url FROM article_entities ae JOIN articles a ON a.article_id = ae.article_id
         WHERE ae.entity_type='company' AND ae.entity_id=? AND a.image_url IS NOT NULL
         ORDER BY a.published_at DESC LIMIT 1`,
      ).get(company.companyId) as { image_url: string } | undefined;
      leadImage = row?.image_url ?? null;
    }
  }


  return {
    date: new Date().toISOString().slice(0, 10),
    generatedAt: new Date().toISOString(),
    analysis,
    quote: leadQuote,
    leadImage,
    leadReturns,
    overview,
    rotation,
    macro,
    chartLesson,
    caseLesson,
    concept: concept ? { ...concept, source: conceptSource } : null,
    counts: {
      news: (db.prepare('SELECT COUNT(*) AS n FROM articles').get() as { n: number }).n,
      filings: (db.prepare('SELECT COUNT(*) AS n FROM filings').get() as { n: number }).n,
      facts: (db.prepare('SELECT COUNT(*) AS n FROM financial_facts').get() as { n: number }).n,
      concepts: modules.reduce((n, m) => n + m.concepts.length, 0),
    },
  };
}
