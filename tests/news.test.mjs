import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.WEALTHOS_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'wealthos-test-'));
const {entitiesOf, isPromotional, isRelevant, scoreOf, classify, rescoreAll} = await import('../src/collectors/news.mjs');
const {migrate, run, all} = await import('../src/lib/db.mjs');

migrate();

const secondary = {grade: 'secondary', category: '科技产业'};
const primary = {grade: 'primary', category: '宏观政策'};

test('consumer deal posts are filtered', () => {
  assert.equal(isPromotional({title: 'Google mesh router on sale for 40% off', summary: ''}), true);
  assert.equal(isPromotional({title: 'Best deals: gift guide for the holidays', summary: ''}), true);
  assert.equal(isPromotional({title: 'NVIDIA unveils new GPU architecture', summary: ''}), false);
});

test('off-topic and low-signal items are rejected for secondary feeds', () => {
  assert.equal(isRelevant({title: 'Celebrity chef opens new restaurant', summary: ''}, secondary), false);
  assert.equal(isRelevant({title: 'NVIDIA unveils new GPU architecture', summary: ''}, secondary), true);
  assert.equal(isRelevant({title: 'Board meeting schedule', summary: ''}, primary), true);
});

test('entities and topic classification', () => {
  assert.deepEqual(entitiesOf('NVIDIA and AMD race on AI chips'), ['NVDA', 'AMD', 'SEMI', 'AI']);
  assert.equal(classify('Fed signals rate cut as inflation cools', '', primary).topic, '宏观政策');
});

test('hard news outranks speech transcripts', () => {
  const hard = scoreOf({title: 'SEC charges Nasdaq over listing rule failures', summary: 'enforcement action', published: new Date().toISOString()}, primary);
  const speech = scoreOf({title: 'Boris Vujčić: The AI opportunity for the euro area', summary: 'remarks at a conference', published: new Date().toISOString()}, primary);
  assert.ok(hard > speech, `expected ${hard} > ${speech}`);
});

test('rescoring updates every stored event', () => {
  run("INSERT OR IGNORE INTO events(title,url,source,category,grade,published,first_seen,summary,content,score) VALUES(?,?,?,?,?,?,?,?,?,?)",
    'Test event', 'https://example.com/test-event', 'SEC Press Releases', '商业金融', 'primary',
    new Date().toISOString(), new Date().toISOString(), 'SEC charges a firm', '', 0);
  const updated = rescoreAll();
  assert.ok(updated >= 1);
  const row = all("SELECT score FROM events WHERE url='https://example.com/test-event'")[0];
  assert.ok(row.score > 0);
});
