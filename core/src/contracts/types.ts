/**
 * Shared contracts between the local core service and the frontend.
 * Blueprint §15.3: stable service contracts, typed error model.
 * Plain types only (Node type-stripping compatible).
 */

export type ErrorCode =
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'CONFLICT'
  | 'UNAVAILABLE'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'PROVIDER_ERROR'
  | 'INTERNAL';

export type CommandError = {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
};

export type Ok<T> = { ok: true; data: T };
export type Err = { ok: false; error: CommandError };
export type Result<T> = Ok<T> | Err;

export type Freshness = 'realtime' | 'delayed' | 'eod' | 'stale' | 'unknown';
export type MarketStatus = 'pre' | 'open' | 'post' | 'closed' | 'unknown';

export type Quote = {
  symbol: string;
  price: number;
  change: number | null;
  changePct: number | null;
  prevClose: number | null;
  volume: number | null;
  asOf: string;
  marketStatus: MarketStatus;
  delayMinutes: number;
  freshness: Freshness;
  source: string;
};

export type Company = {
  companyId: string;
  cik: string | null;
  name: string;
  ticker: string | null;
  exchange: string | null;
  industry: string | null;
};

export type ArticleListItem = {
  articleId: string;
  title: string;
  summary: string | null;
  source: string;
  url: string;
  publishedAt: string | null;
  read: boolean;
  starred: boolean;
  saved: boolean;
  topic: string | null;
  readingMinutes: number | null;
  imageUrl: string | null;
  eventId: string | null;
};

export type Article = ArticleListItem & {
  author: string | null;
  licenseStatus: string;
  bodyStatus: string;
  entities: Array<{ type: string; id: string; name: string }>;
};

export type Filing = {
  filingId: string;
  companyId: string;
  formType: string;
  filedAt: string;
  period: string | null;
  url: string;
  description: string | null;
};

export type FinancialFact = {
  concept: string;
  label: string | null;
  unit: string;
  value: number;
  periodEnd: string;
  periodType: string;
  fy: number | null;
  fp: string | null;
};

export type Bar = { ts: string; close: number; open?: number; high?: number; low?: number; volume?: number };

export type MacroSeries = {
  seriesId: string;
  title: string;
  unit: string | null;
  frequency: string | null;
  latest: { date: string; value: number | null } | null;
  previous: { date: string; value: number | null } | null;
};

export type Evidence = {
  evidenceId: string;
  kind: string;
  refId: string | null;
  url: string | null;
  snippet: string | null;
  stance: 'support' | 'counter' | 'context';
  addedAt: string;
};

export type Thesis = {
  thesisId: string;
  version: number;
  statement: string;
  stance: 'long' | 'short' | 'neutral';
  confidence: number;
  invalidation: string | null;
  createdAt: string;
};

export type ResearchProject = {
  projectId: string;
  companyId: string | null;
  title: string;
  question: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  evidenceCount: number;
  thesis: Thesis | null;
};

export type Note = {
  noteId: string;
  projectId: string | null;
  title: string;
  bodyMd: string;
  createdAt: string;
  updatedAt: string;
};

export type SourceHealth = {
  sourceId: string;
  name: string;
  kind: string;
  tier: number;
  provider: string;
  licenseNote: string | null;
  enabled: boolean;
  lastFetchAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
};

export type SystemStatus = {
  version: string;
  dbPath: string;
  counts: Record<string, number>;
  sources: SourceHealth[];
  lastSync: { jobId: string; kind: string; startedAt: string; finishedAt: string | null; status: string; items: number } | null;
  scheduler: {
    enabled: boolean;
    running: boolean;
    lastTickAt: string | null;
    lastRun: { kinds: string[]; at: string; ok: boolean; items: number } | null;
    nextDueAt: string | null;
  };
};

export type TodayDigest = {
  generatedAt: string;
  marketNote: string;
  headlines: Array<ArticleListItem & { reason: string }>;
  events: Array<{ eventId: string; title: string; type: string; occurredAt: string; importance: number; articleCount: number }>;
  companyFocus: Array<{ company: Company; quote: Quote | null }>;
  emptyReason: string | null;
};
