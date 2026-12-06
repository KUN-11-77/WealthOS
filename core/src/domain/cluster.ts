/** Deterministic event clustering over headlines (no AI, auditable by tests). */

const MATERIAL_TERMS = [
  'earnings', 'revenue', 'guidance', 'forecast', 'acquire', 'acquisition', 'merger', 'buyout',
  'lawsuit', 'probe', 'investigation', 'antitrust', 'fine', 'settlement', 'recall', 'layoff',
  'ipo', 'offering', 'buyback', 'dividend', 'ceo', 'resign', 'tariff', 'sanction', 'approval',
  'fda', 'contract', 'partnership', 'strike', 'breach', 'outage',
];

const STOP = new Set([
  'a', 'an', 'the', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'as', 'at', 'by', 'with', 'from',
  'is', 'are', 'was', 'were', 'be', 'its', 'it', 'this', 'that', 'after', 'before', 'over', 'amid',
  'new', 'says', 'said', 'will', 'may', 'could', 'up', 'down', 'out', 'into', 'more', 'than',
]);

export function titleTokens(title: string): Set<string> {
  const tokens = title
    .toLowerCase()
    .replace(/[^a-z0-9\s$]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
  return new Set(tokens);
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

export function entityTokens(title: string): Set<string> {
  const out = new Set<string>();
  for (const word of title.split(/\s+/)) {
    const clean = word.replace(/[^A-Za-z0-9]/g, '');
    if (clean.length > 3 && /^[A-Z]/.test(clean) && !STOP.has(clean.toLowerCase())) out.add(clean.toLowerCase());
  }
  return out;
}

export function isMaterial(title: string): boolean {
  const lower = title.toLowerCase();
  return MATERIAL_TERMS.some((term) => lower.includes(term));
}

export type ClusterCandidate = { articleId: string; title: string; publishedAt: string | null; source?: string };

export type Cluster = { seedArticleId: string; title: string; occurredAt: string; articleIds: string[] };

/**
 * Greedy single-pass clustering: an article joins the first existing cluster whose seed
 * shares >= `threshold` title-token Jaccard similarity and is within `windowHours`.
 * Articles that resemble nothing else stay unclustered (reported as single-item clusters
 * only if `includeSingletons`).
 */
export function clusterArticles(
  items: ClusterCandidate[],
  opts: { threshold?: number; windowHours?: number; includeSingletons?: boolean } = {},
): Cluster[] {
  const threshold = opts.threshold ?? 0.34;
  const windowMs = (opts.windowHours ?? 48) * 3600_000;
  const clusters: Array<Cluster & { tokens: Set<string>; sources: Set<string>; entities: Set<string> }> = [];
  const sorted = [...items].sort(
    (a, b) => Date.parse(b.publishedAt ?? '1970-01-01') - Date.parse(a.publishedAt ?? '1970-01-01'),
  );

  for (const item of sorted) {
    const tokens = titleTokens(item.title);
    const entities = entityTokens(item.title);
    const at = Date.parse(item.publishedAt ?? '1970-01-01');
    let placed = false;
    for (const cluster of clusters) {
      if (Math.abs(at - Date.parse(cluster.occurredAt)) > windowMs) continue;
      const similarity = jaccard(tokens, cluster.tokens);
      let shared = 0;
      for (const t of tokens) if (cluster.tokens.has(t)) shared += 1;
      let sharedEntities = 0;
      for (const e of entities) if (cluster.entities.has(e)) sharedEntities += 1;
      const sameSource = Boolean(item.source) && cluster.sources.size === 1 && cluster.sources.has(item.source!);
      // Same outlet publishing two different interviews ("The Banker" vs "The Asian Banker")
      // is not one event; within one source only near-identical headlines may merge.
      const needed = sameSource ? Math.max(threshold, 0.99) : threshold;
      const entityMatch = !sameSource && sharedEntities >= 1 && shared >= 2 && similarity >= 0.15;
      if (similarity >= needed || entityMatch) {
        cluster.articleIds.push(item.articleId);
        for (const t of tokens) cluster.tokens.add(t);
        for (const e of entities) cluster.entities.add(e);
        if (item.source) cluster.sources.add(item.source);
        placed = true;
        break;
      }
    }
    if (!placed) {
      clusters.push({
        seedArticleId: item.articleId,
        title: item.title,
        // Must stay consistent with `at` above: undated items cluster on the epoch, not "now",
        // otherwise every undated article lands in its own cluster.
        occurredAt: item.publishedAt ?? new Date(at).toISOString(),
        articleIds: [item.articleId],
        tokens,
        entities,
        sources: new Set(item.source ? [item.source] : []),
      });
    }
  }

  return clusters
    .filter((c) => (opts.includeSingletons ? true : c.articleIds.length > 1))
    .map(({ tokens: _tokens, sources: _sources, ...rest }) => rest);
}

const TYPE_RULES: Array<[RegExp, string]> = [
  // Legal first: "SEC charges ... CEO" is a legal event, not a personnel move.
  [/\b(lawsuit|probe|investigation|antitrust|fine|penalt|settlement|charge[sd]?|fraud|indict|convict)\b/i, 'legal'],
  [/\b(acquire|acquisition|merger|buyout|takeover|to buy)\b/i, 'mna'],
  [/\b(rate cut|rate hike|holds rates|raises rates|cuts rates|rate decision|fomc)\b/i, 'rates'],
  [/\b(ipo|buyback|dividend|offering|capital raise|share sale)\b/i, 'capital'],
  [/\b(earnings|quarterly results|results beat|revenue|eps|profit (fall|rise|jump|drop)|outlook cut|outlook raise)\b/i, 'earnings'],
  [/\b(tariff|sanction|regulation|rule[s]?|ruling|court|bill|policy|guidance|approv(e|es|al))\b/i, 'regulation'],
  [/\b(launch|unveil|product|chip|model|release|rollout)\b/i, 'product'],
  [/\b(resign|step down|appoint|hire[sd]?|layoff|ceo (exit|depart|leave))\b/i, 'personnel'],
  [/\bboard\s+(approves|rejects|appoints|names|fires)\b/i, 'personnel'],
];

export function classifyEvent(title: string): { type: string; importance: number } {
  for (const [re, type] of TYPE_RULES) if (re.test(title)) return { type, importance: type === 'earnings' || type === 'mna' ? 4 : 3 };
  // Material headlines without a specific rule still outrank noise.
  if (isMaterial(title)) {
    if (/\b(ceo|chief executive|cfo|founder)\b/i.test(title)) return { type: 'personnel', importance: 3 };
    return { type: 'news', importance: 3 };
  }
  return { type: 'news', importance: 2 };
}

const TOPIC_RULES: Array<[RegExp, string]> = [
  [/\b(ai|artificial intelligence|model|llm|chip|semiconductor|gpu)\b/i, 'ai-chips'],
  [/\b(rate|fed|inflation|cpi|treasury|yield|central bank|ecb)\b/i, 'rates'],
  [/\b(earnings|revenue|guidance|quarter|results)\b/i, 'earnings'],
  [/\b(merger|acquisition|buyout|deal|takeover)\b/i, 'mna'],
  [/\b(oil|gas|energy|opec|crude|renewable)\b/i, 'energy'],
  [/\b(regulat|lawsuit|antitrust|court|sec |doj|probe|tariff|sanction)\b/i, 'policy-legal'],
  [/\b(dollar|currency|euro|yen|forex)\b/i, 'fx'],
  [/\b(stock|market|index|s&p|nasdaq|dow|equit)\b/i, 'markets'],
];

/** Coarse topic tagging for Explore/Feed filters; rule-based so it is explainable. */
export function classifyTopic(title: string): string {
  for (const [re, topic] of TOPIC_RULES) if (re.test(title)) return topic;
  return 'general';
}

/** Canonical URL key: drop tracking params and fragments so duplicates collapse. */
export function canonicalizeUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.hash = '';
    const drop = [...url.searchParams.keys()].filter((k) => /^(utm_|ref|source|cmpid|taid|mod|itm_)/i.test(k));
    for (const k of drop) url.searchParams.delete(k);
    url.hostname = url.hostname.replace(/^www\./, '');
    url.searchParams.sort();
    return url.toString();
  } catch {
    return raw;
  }
}

export function contentHash(title: string, publishedAt: string | null): string {
  const payload = `${title.trim().toLowerCase()}|${publishedAt ?? ''}`;
  let hash = 2166136261;
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
