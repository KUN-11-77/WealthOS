import type { Db } from '../infrastructure/db.ts';
import { listBriefings } from './briefing.ts';
import { getMacro, getOverview, getQuote, getSectorRotation } from './market.ts';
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
  const leadSymbol = analysis?.topicRef && /^[A-Z.]{1,6}$/.test(analysis.topicRef) ? analysis.topicRef : null;
  const leadQuote = leadSymbol ? getQuote(db, leadSymbol) : null;

  return {
    date: new Date().toISOString().slice(0, 10),
    generatedAt: new Date().toISOString(),
    analysis,
    quote: leadQuote,
    overview,
    rotation,
    macro,
    chartLesson,
    caseLesson,
    concept,
    counts: {
      news: (db.prepare('SELECT COUNT(*) AS n FROM articles').get() as { n: number }).n,
      filings: (db.prepare('SELECT COUNT(*) AS n FROM filings').get() as { n: number }).n,
      facts: (db.prepare('SELECT COUNT(*) AS n FROM financial_facts').get() as { n: number }).n,
      concepts: modules.reduce((n, m) => n + m.concepts.length, 0),
    },
  };
}
