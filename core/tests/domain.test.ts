import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed, stripHtml } from '../src/infrastructure/providers/rss.ts';
import {
  canonicalizeUrl,
  classifyEvent,
  clusterArticles,
  contentHash,
  isMaterial,
  jaccard,
  titleTokens,
} from '../src/domain/cluster.ts';
import { normalizeAsOf } from '../src/infrastructure/providers/market.ts';
import { matchEntities, companyTokens } from '../src/domain/entity.ts';

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel>
<item><title>Fed holds rates steady</title><link>https://example.com/a?utm_source=rss</link>
<description>&lt;p&gt;The &lt;b&gt;Federal Reserve&lt;/b&gt; kept rates.&lt;/p&gt;</description>
<pubDate>Fri, 04 Dec 2026 12:00:00 GMT</pubDate></item>
<item><title>Second story</title><link>/relative/b</link><pubDate>not-a-date</pubDate></item>
</channel></rss>`;

test('rss: parses items, cddata, entities and relative links', () => {
  const items = parseFeed(RSS, 'https://example.com/feed');
  assert.equal(items.length, 2);
  assert.equal(items[0].title, 'Fed holds rates steady');
  assert.equal(items[0].link, 'https://example.com/a?utm_source=rss');
  assert.equal(items[0].summary, 'The Federal Reserve kept rates.');
  assert.equal(items[0].publishedAt, '2026-12-04T12:00:00.000Z');
  assert.equal(items[1].link, 'https://example.com/relative/b');
  assert.equal(items[1].publishedAt, null);
});

test('rss: atom link and html stripping', () => {
  const atom = `<feed><entry><title>A &amp; B</title><link rel="alternate" href="https://x.test/p"/><summary>hi</summary><updated>2026-01-01T00:00:00Z</updated></entry></feed>`;
  const items = parseFeed(atom);
  assert.equal(items[0].title, 'A & B');
  assert.equal(items[0].link, 'https://x.test/p');
  assert.equal(stripHtml('<p>a&nbsp; <b>b</b></p>'), 'a b');
});

test('cluster: near-duplicate headlines merge, unrelated stay apart', () => {
  const items = [
    { articleId: 'a1', title: 'Apple beats earnings estimates as services revenue jumps', publishedAt: '2026-12-04T10:00:00Z' },
    { articleId: 'a2', title: 'Apple beats earnings estimates, services revenue jumps', publishedAt: '2026-12-04T12:00:00Z' },
    { articleId: 'a3', title: 'Oil prices fall on demand worries', publishedAt: '2026-12-04T13:00:00Z' },
  ];
  const clusters = clusterArticles(items, { threshold: 0.34, windowHours: 48 });
  assert.equal(clusters.length, 1);
  assert.deepEqual(clusters[0].articleIds.sort(), ['a1', 'a2']);
});

test('cluster: jaccard and materiality are deterministic', () => {
  assert.equal(jaccard(titleTokens('apple earnings beat'), titleTokens('apple earnings beat')), 1);
  assert.equal(jaccard(titleTokens('apple earnings'), titleTokens('oil prices')), 0);
  assert.equal(isMaterial('Company announces acquisition of rival'), true);
  assert.equal(isMaterial('Weather is nice today'), false);
  assert.equal(classifyEvent('Q4 earnings beat').type, 'earnings');
  assert.equal(classifyEvent('Q4 earnings beat').importance, 4);
});

test('canonicalize: drops tracking params, www and fragments', () => {
  assert.equal(
    canonicalizeUrl('https://www.cnbc.com/a?utm_source=x&b=2&a=1#frag'),
    'https://cnbc.com/a?a=1&b=2',
  );
  assert.equal(canonicalizeUrl('not a url'), 'not a url');
});

test('contentHash: stable and content-sensitive', () => {
  assert.equal(contentHash('Hello', '2026-01-01'), contentHash('Hello', '2026-01-01'));
  assert.notEqual(contentHash('Hello', '2026-01-01'), contentHash('Hello', '2026-01-02'));
});

test('normalizeAsOf: date-only provider strings never shift time zones', () => {
  assert.equal(normalizeAsOf('Dec 4, 2026'), '2026-12-04');
  assert.equal(normalizeAsOf('12/04/2026'), '2026-12-04');
  assert.equal(normalizeAsOf('2026-12-04'), '2026-12-04');
  assert.equal(normalizeAsOf('2026-12-04T21:30:00Z'), '2026-12-04T21:30:00.000Z');
});

test('entity: company tokens skip corporate suffixes', () => {
  assert.deepEqual(companyTokens('Apple Inc.'), ['apple']);
  assert.deepEqual(companyTokens('Alphabet Inc.'), ['alphabet']);
  assert.ok(matchEntities);
});

test('log redaction: tokens never reach the log line', async () => {
  const { redact } = await import('../src/infrastructure/log.ts');
  assert.equal(redact('key sk-abcdef123456 leaked'), 'key sk-*** leaked');
  assert.equal(redact('Authorization: Bearer abc.def.ghi'), 'Authorization: Bearer ***');
  assert.equal(redact('api_key=supersecret123'), 'api_key=***');
  assert.equal(redact('nothing secret here'), 'nothing secret here');
});
