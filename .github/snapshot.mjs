import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function check(condition, reason) {
  if (!condition) throw new Error(`snapshot rejected: ${reason}`);
}

function fields(obj, names) {
  return obj !== null && typeof obj === 'object' && !Array.isArray(obj)
    && Object.keys(obj).length === names.length && names.every(k => Object.hasOwn(obj, k));
}

const positive = n => Number.isSafeInteger(n) && n > 0;
const newest = items => items.reduce((t, item) => Math.max(t, item.seenAt || 0), 0);
const counters = ['totalApproved', 'todayCount', 'urgentCount', 'linuxdoCount', 'offersCount', 'toolsCount', 'enabledSources', 'totalSources'];
const strings = ['title', 'brief', 'terms', 'url', 'col', 'colLabel', 'category', 'sourceId', 'source'];
const flags = ['isLinuxDo', 'verified', 'urgent'];
const itemFields = [...strings, ...flags, 'id', 'deadlineAt', 'seenAt', 'score'];

// Only accept the public feed contract. A new server field requires review before publication.
export function snapshot(data, previous, now = Date.now()) {
  check(fields(data, ['generatedAt', 'stats', 'items', 'sources', 'aiInsight']), 'feed fields');
  const { generatedAt, stats, items, sources, aiInsight } = data;
  check(positive(generatedAt) && generatedAt >= previous.generatedAt && generatedAt >= now - 3600000 && generatedAt <= now + 300000, 'feed timestamp');
  check(fields(stats, counters) && counters.every(k => Number.isSafeInteger(stats[k]) && stats[k] >= 0), 'statistics');
  check(Array.isArray(items) && items.length > 0 && items.length === stats.totalApproved, 'item count');
  check(Array.isArray(sources) && sources.every(s => fields(s, ['id', 'label', 'count']) && typeof s.id === 'string' && typeof s.label === 'string' && positive(s.count)), 'sources');
  const sensitive = /(?:\b(?:sk-|gh[pousr]_|github_pat_)[a-z0-9_-]{22,}|-----BEGIN [A-Z ]*PRIVATE KEY|[?&#](?:access_token|token|api[_-]?key|authorization|client_secret)=)/i;
  check(!sensitive.test(JSON.stringify(data)), 'sensitive value');
  for (const item of items) {
    if (item?.url) {
      const url = URL.parse(item.url);
      check(url && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password, 'non-public URL');
      for (const key of url.searchParams.keys()) check(!sensitive.test(`?${key}=`), 'sensitive URL parameter');
    }
    check(fields(item, itemFields) && strings.every(k => typeof item[k] === 'string') && flags.every(k => typeof item[k] === 'boolean'), 'item fields');
    check(positive(item.id) && item.title.trim() && ['offers', 'tools'].includes(item.col) && Number.isFinite(item.score), 'item values');
    check(positive(item.seenAt) && item.seenAt <= generatedAt && (item.deadlineAt === null || positive(item.deadlineAt)), 'item dates');
  }
  check(newest(items) >= newest(previous.items), 'newest item regressed');
  if (aiInsight !== null || previous.aiInsight) {
    check(fields(aiInsight, ['generatedAt', 'text', 'model']) && typeof aiInsight.text === 'string' && aiInsight.text.trim() && typeof aiInsight.model === 'string', 'insight fields');
    check(positive(aiInsight.generatedAt) && aiInsight.generatedAt <= generatedAt && aiInsight.generatedAt >= (previous.aiInsight?.generatedAt ?? 0), 'insight timestamp');
  }
  return data;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const target = new URL('../data.json', import.meta.url);
  const previous = JSON.parse(readFileSync(target, 'utf8'));
  let input;
  try { input = JSON.parse(readFileSync(process.argv[2], 'utf8')); }
  catch { throw new Error('snapshot rejected: unreadable feed'); }
  const next = snapshot(input, previous);
  const temp = new URL(`../data.json.${process.pid}.tmp`, import.meta.url);
  writeFileSync(temp, JSON.stringify(next), { flag: 'wx' });
  renameSync(temp, target);
  console.log(JSON.stringify({ items: next.items.length, generatedAt: next.generatedAt, newest: newest(next.items), insightAt: next.aiInsight?.generatedAt }));
}
