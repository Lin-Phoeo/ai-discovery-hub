import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { snapshot } from './snapshot.mjs';

const base = JSON.parse(readFileSync(new URL('../data.json', import.meta.url), 'utf8'));
const now = base.generatedAt + 86_400_000;
const candidate = () => ({ ...structuredClone(base), generatedAt: now });

test('accept an up-to-date public feed without rewriting timestamps', () => {
  const next = candidate();
  assert.deepEqual(snapshot(next, base, now), next);
});
test('an ordinary article slug containing the end of a word like task is not a key', () => {
  const next = candidate();
  next.items[0].url = 'https://dev.to/example/task-scheduling-and-publishing-articles';
  assert.equal(snapshot(next, base, now).items[0].url, next.items[0].url);
});
for (const [name, change] of [
  ['link with user info', f => { f.items[0].url = 'https://example:example@host.invalid/'; }],
  ['encoded credential parameter', f => { f.items[0].url = 'https://host.invalid/post?access%5Ftoken=example'; }],
  ['credential link embedded in summary', f => { f.aiInsight.text = 'See https://host.invalid/?api_key=example'; }],
  ['key-like value at word boundary', f => { f.items[0].brief = 'example: sk-' + 'a'.repeat(32); }],
  ['non-web link', f => { f.items[0].url = 'file:///example'; }],
  ['empty result', f => { f.items = []; f.stats.totalApproved = 0; }],
  ['inconsistent count', f => { f.stats.totalApproved++; }],
  ['stale response', f => { f.generatedAt -= 7_200_000; }],
  ['older than last snapshot', f => { f.generatedAt = base.generatedAt - 1; }],
  ['impossible item date', f => { f.items[0].seenAt = now + 1; }],
  ['older item set with a new build timestamp', f => { f.items.forEach(i => { i.seenAt = 1; }); }],
  ['unexpected data', f => { f.privateNotes = ['not public']; }],
  ['unexpected nested data', f => { f.items[0].extra = 'not public'; }],
  ['invalid score', f => { f.items[0].score = 'not a number'; }],
  ['invalid summary', f => { f.aiInsight = { text: 'no timestamp' }; }],
  ['lost previous summary', f => { f.aiInsight = null; }],
]) {
  test('reject ' + name, () => {
    const next = candidate(); change(next);
    assert.throws(() => snapshot(next, base, now), /snapshot rejected/);
  });
}
