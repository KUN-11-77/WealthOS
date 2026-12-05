import test from 'node:test';
import assert from 'node:assert/strict';
import {stripTags, canonicalUrl, truncate, parseDate, daysAgo} from '../src/lib/text.mjs';

test('stripTags decodes entities and removes markup', () => {
  assert.equal(stripTags('<p>AT&amp;T <b>rises</b>&nbsp;2%</p>'), 'AT&T rises 2%');
  assert.equal(stripTags('<![CDATA[Fed holds rates]]>'), 'Fed holds rates');
});

test('canonicalUrl strips tracking parameters and duplicate slashes', () => {
  assert.equal(
    canonicalUrl('https://www.ecb.europa.eu//press/pr/date/2026/html/item.html?utm_source=x&utm_medium=rss#top'),
    'https://ecb.europa.eu/press/pr/date/2026/html/item.html',
  );
});

test('truncate keeps word boundary', () => {
  const out = truncate('one two three four five six seven', 18);
  assert.ok(out.endsWith('…'));
  assert.ok(out.length <= 19);
});

test('parseDate accepts RFC822 and ISO, rejects garbage', () => {
  assert.equal(parseDate('Fri, 05 Dec 2026 03:00:00 GMT'), '2026-12-05T03:00:00.000Z');
  assert.equal(parseDate('2026-12-05T03:00:00Z'), '2026-12-05T03:00:00.000Z');
  assert.equal(parseDate('not a date'), '');
});

test('daysAgo is infinite without a date', () => {
  assert.equal(daysAgo(''), Infinity);
});
