import type { Db } from '../infrastructure/db.ts';
import { runSync, type SyncKind } from '../infrastructure/sync.ts';
import { getBars, getMacro, getQuote, getSystemStatus, getWatchlist, searchAll } from '../services/market.ts';
import { buildToday, getArticle, getEvent, listArticles, listEvents, setArticleState } from '../services/news.ts';
import { addEvidence, createProject, getDossier, getProject, listProjects, renderMemo, saveThesis } from '../services/research.ts';
import { exportVault, getNote, listNotes, saveNote } from '../services/knowledge.ts';

export class CommandFailure extends Error {
  code: string;
  details?: Record<string, unknown>;
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

const need = (payload: Record<string, unknown>, key: string): string => {
  const value = payload[key];
  if (typeof value !== 'string' || !value.trim()) throw new CommandFailure('VALIDATION', `"${key}" is required`);
  return value.trim();
};

export type Handler = (db: Db, payload: Record<string, unknown>) => Promise<unknown> | unknown;

export const handlers: Record<string, Handler> = {
  'system.status': (db) => getSystemStatus(db),

  'system.sync': async (db, payload) => {
    const raw = (payload.kinds as string[] | undefined) ?? ['news', 'quotes', 'macro'];
    const allowed: SyncKind[] = ['news', 'filings', 'facts', 'quotes', 'macro'];
    const kinds = raw.filter((k): k is SyncKind => allowed.includes(k as SyncKind));
    if (!kinds.length) throw new CommandFailure('VALIDATION', 'No valid sync kinds requested', { allowed });
    return { results: await runSync(db, kinds) };
  },

  'today.digest': (db) => buildToday(db),

  'news.list': (db, payload) =>
    listArticles(db, {
      query: typeof payload.query === 'string' ? payload.query : undefined,
      sourceIds: Array.isArray(payload.sourceIds) ? (payload.sourceIds as string[]) : undefined,
      hours: typeof payload.hours === 'number' ? payload.hours : undefined,
      unreadOnly: payload.unreadOnly === true,
      starredOnly: payload.starredOnly === true,
      limit: typeof payload.limit === 'number' ? payload.limit : undefined,
      offset: typeof payload.offset === 'number' ? payload.offset : undefined,
    }),

  'news.get': (db, payload) => {
    const article = getArticle(db, need(payload, 'articleId'));
    if (!article) throw new CommandFailure('NOT_FOUND', 'Article not found');
    return article;
  },

  'news.setState': (db, payload) => {
    const ok = setArticleState(db, need(payload, 'articleId'), {
      read: typeof payload.read === 'boolean' ? payload.read : undefined,
      starred: typeof payload.starred === 'boolean' ? payload.starred : undefined,
    });
    if (!ok) throw new CommandFailure('NOT_FOUND', 'Article not found');
    return { updated: true };
  },

  'news.events': (db, payload) => ({ items: listEvents(db, typeof payload.hours === 'number' ? payload.hours : 168) }),

  'news.event': (db, payload) => {
    const event = getEvent(db, need(payload, 'eventId'));
    if (!event) throw new CommandFailure('NOT_FOUND', 'Event not found');
    return event;
  },

  'markets.watchlist': (db) => ({ items: getWatchlist(db) }),

  'markets.quote': (db, payload) => {
    const quote = getQuote(db, need(payload, 'symbol').toUpperCase());
    if (!quote) throw new CommandFailure('NOT_FOUND', 'No quote stored for this symbol yet — run a market sync');
    return quote;
  },

  'markets.bars': (db, payload) => ({
    symbol: need(payload, 'symbol').toUpperCase(),
    bars: getBars(db, need(payload, 'symbol').toUpperCase(), typeof payload.limit === 'number' ? payload.limit : 260),
  }),

  'markets.macro': (db) => ({ items: getMacro(db) }),

  'research.dossier': (db, payload) => {
    const dossier = getDossier(db, need(payload, 'symbol'));
    if (!dossier) throw new CommandFailure('NOT_FOUND', 'Company not found');
    return dossier;
  },

  'research.projects': (db) => ({ items: listProjects(db) }),

  'research.project': (db, payload) => {
    const project = getProject(db, need(payload, 'projectId'));
    if (!project) throw new CommandFailure('NOT_FOUND', 'Project not found');
    return project;
  },

  'research.createProject': (db, payload) => {
    const title = need(payload, 'title');
    return createProject(db, {
      title,
      symbol: typeof payload.symbol === 'string' ? payload.symbol : undefined,
      question: typeof payload.question === 'string' ? payload.question : undefined,
    });
  },

  'research.saveThesis': (db, payload) => {
    const stance = String(payload.stance ?? 'neutral');
    if (!['long', 'short', 'neutral'].includes(stance)) throw new CommandFailure('VALIDATION', 'Invalid stance');
    const confidence = Number(payload.confidence ?? 3);
    if (!Number.isFinite(confidence) || confidence < 1 || confidence > 5) throw new CommandFailure('VALIDATION', 'confidence must be 1..5');
    const result = saveThesis(db, {
      projectId: need(payload, 'projectId'),
      statement: need(payload, 'statement'),
      stance: stance as 'long' | 'short' | 'neutral',
      confidence,
      invalidation: typeof payload.invalidation === 'string' ? payload.invalidation : undefined,
    });
    if (!result) throw new CommandFailure('NOT_FOUND', 'Project not found');
    return result;
  },

  'research.addEvidence': (db, payload) => {
    const result = addEvidence(db, {
      projectId: need(payload, 'projectId'),
      kind: need(payload, 'kind'),
      refId: typeof payload.refId === 'string' ? payload.refId : undefined,
      url: typeof payload.url === 'string' ? payload.url : undefined,
      snippet: typeof payload.snippet === 'string' ? payload.snippet : undefined,
      stance: (payload.stance as 'support' | 'counter' | 'context' | undefined) ?? 'support',
    });
    if (!result) throw new CommandFailure('NOT_FOUND', 'Project not found');
    return result;
  },

  'research.memo': (db, payload) => {
    const memo = renderMemo(db, need(payload, 'projectId'));
    if (!memo) throw new CommandFailure('NOT_FOUND', 'Project not found');
    return { markdown: memo };
  },

  'knowledge.notes': (db) => ({ items: listNotes(db) }),

  'knowledge.note': (db, payload) => {
    const note = getNote(db, need(payload, 'noteId'));
    if (!note) throw new CommandFailure('NOT_FOUND', 'Note not found');
    return note;
  },

  'knowledge.saveNote': (db, payload) => {
    const result = saveNote(db, {
      noteId: typeof payload.noteId === 'string' ? payload.noteId : undefined,
      title: need(payload, 'title'),
      bodyMd: typeof payload.bodyMd === 'string' ? payload.bodyMd : '',
      projectId: typeof payload.projectId === 'string' ? payload.projectId : undefined,
    });
    if (!result) throw new CommandFailure('NOT_FOUND', 'Note not found');
    return result;
  },

  'knowledge.export': (db, payload) => exportVault(db, { targetDir: typeof payload.targetDir === 'string' ? payload.targetDir : undefined }),

  'search.query': (db, payload) => searchAll(db, need(payload, 'q')),
};
