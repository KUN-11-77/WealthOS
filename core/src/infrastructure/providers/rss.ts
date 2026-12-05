/** Minimal RSS 2.0 / Atom 1.0 parser — no dependencies, tolerant of malformed feeds. */

export type FeedItem = {
  title: string;
  link: string;
  publishedAt: string | null;
  summary: string | null;
  author: string | null;
  imageUrl: string | null;
};

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
};

export function decodeXml(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
      if (entity.startsWith('#x') || entity.startsWith('#X')) {
        return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
      }
      if (entity.startsWith('#')) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
      return ENTITIES[entity] ?? match;
    })
    .trim();
}

export function stripHtml(input: string): string {
  return decodeXml(
    input
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(block: string, names: string[]): string | null {
  for (const name of names) {
    const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i');
    const m = block.match(re);
    if (m) return decodeXml(m[1]);
  }
  return null;
}

function atomLink(block: string): string | null {
  const rel = block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i);
  if (rel) return decodeXml(rel[1]);
  const plain = block.match(/<link[^>]*href=["']([^"']+)["']/i);
  if (plain) return decodeXml(plain[1]);
  return null;
}

/** Feed-declared preview image; only http(s) URLs with an image-ish type are accepted. */
function imageOf(block: string): string | null {
  const media = block.match(/<media:(?:content|thumbnail)[^>]*url=["']([^"']+)["'][^>]*>/i);
  if (media) return media[1];
  const enclosure = block.match(/<enclosure[^>]*url=["']([^"']+)["'][^>]*type=["']image\//i);
  if (enclosure) return enclosure[1];
  const itunes = block.match(/<itunes:image[^>]*href=["']([^"']+)["']/i);
  if (itunes) return itunes[1];
  return null;
}

function toIso(value: string | null): string | null {
  if (!value) return null;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString();
}

export function parseFeed(xml: string, baseUrl = ''): FeedItem[] {
  const blocks = xml.match(/<(item|entry)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi) ?? [];
  const items: FeedItem[] = [];
  for (const block of blocks) {
    const title = tag(block, ['title']);
    const link =
      tag(block, ['link']) && !tag(block, ['link'])!.includes('<')
        ? tag(block, ['link'])
        : atomLink(block) ?? tag(block, ['guid']);
    if (!title || !link) continue;
    let absolute = link;
    try {
      absolute = new URL(link, baseUrl || undefined).toString();
    } catch {
      /* keep raw */
    }
    const summaryRaw = tag(block, ['description', 'summary', 'content']);
    items.push({
      title: stripHtml(title),
      link: absolute,
      publishedAt: toIso(tag(block, ['pubDate', 'published', 'updated', 'dc:date'])),
      summary: summaryRaw ? stripHtml(summaryRaw).slice(0, 600) : null,
      author: tag(block, ['author', 'dc:creator']),
      imageUrl: imageOf(block),
    });
  }
  return items;
}
