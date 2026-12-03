// Run: node --experimental-strip-types scripts/check-library.ts
import assert from 'node:assert/strict';
import { coverageBand, sessionsByMonth, summarise, weeksSince, type RawLibrary } from '../lib/library/summary.ts';

assert.equal(coverageBand(null), 'never');
assert.equal(coverageBand(0), 'recent');
assert.equal(coverageBand(4), 'recent');
assert.equal(coverageBand(5), 'stale');
assert.equal(coverageBand(8), 'stale');
assert.equal(coverageBand(9), 'neglected');

assert.equal(weeksSince(null, '2026-12-03'), null);
assert.equal(weeksSince('2026-12-03', '2026-12-03'), 0);
assert.equal(weeksSince('2026-11-27', '2026-12-03'), 0);
assert.equal(weeksSince('2026-11-26', '2026-12-03'), 1);

// Gaps filled, year rollover, runs up to this month even with no sessions in it.
assert.deepEqual(
  sessionsByMonth(
    [
      { session_date: '2025-11-10', legacy: true },
      { session_date: '2025-11-20', legacy: false },
      { session_date: '2026-01-05', legacy: false },
    ],
    '2026-02-14',
  ),
  [
    { month: '2025-11', legacy: 1, current: 1 },
    { month: '2025-12', legacy: 0, current: 0 },
    { month: '2026-01', legacy: 0, current: 1 },
    { month: '2026-02', legacy: 0, current: 0 },
  ],
);
assert.deepEqual(sessionsByMonth([], '2026-02-14'), []);

const practice = (id: string, over: Partial<RawLibrary['practices'][number]>) => ({
  id,
  title: id,
  primary_topic: 'handling',
  status: 'core' as const,
  group_type: 'both' as const,
  nature: 'closed' as const,
  is_house: false,
  house_name: null,
  uses: 0,
  last_used: null,
  ...over,
});
const raw: RawLibrary = {
  topics: [
    { id: 'comms', name: 'Communication', is_thread: true, sort_order: 90 },
    { id: 'handling', name: 'Handling', is_thread: false, sort_order: 1 },
  ],
  queue: ['a', 'b', 'c', 'd'].map((t) => ({ topic_id: t, name: t, times_covered: 0, last_covered: null, next_stage: 1 })),
  coverage: [
    { technique_id: 'x', technique: 'X', topic_id: 'handling', live_practices: 1, times_trained: 1, last_trained: null, weeks_since_trained: 2 },
    { technique_id: 'y', technique: 'Y', topic_id: 'handling', live_practices: 0, times_trained: 0, last_trained: null, weeks_since_trained: null },
    { technique_id: 'z', technique: 'Z', topic_id: 'comms', live_practices: 2, times_trained: 3, last_trained: null, weeks_since_trained: 10 },
  ],
  practices: [
    ...Array.from({ length: 16 }, (_, i) => practice(`p${i}`, {})),
    practice('academy', { status: 'tested', group_type: 'academy', nature: 'open' }),
    practice('gone', { status: 'retired', is_house: true, house_name: 'Old' }),
    practice('house', { status: 'draft', is_house: true, house_name: 'Diveball', nature: 'semi_open' }),
  ],
  sessions: [],
};
const s = summarise(raw, '2026-12-03');

assert.equal(s.upNext.length, 3);
assert.deepEqual(s.coverage.map((g) => g.topic.id), ['handling']);
assert.deepEqual(s.threads.map((g) => g.topic.id), ['comms']);
assert.deepEqual(s.coverage[0].techniques.map((t) => t.technique_id), ['y', 'x'], 'never trained leads');

assert.equal(s.topicStats.length, 1, 'threads have no health row');
const h = s.topicStats[0];
assert.equal(h.live, 18, 'retired excluded');
assert.deepEqual([h.core, h.tested, h.draft], [16, 1, 1]);
assert.equal(h.suitsMain, 17, 'academy-only excluded');
assert.deepEqual([h.closed, h.semi_open, h.open], [16, 1, 1]);
assert.equal(h.overLimit, true);
assert.deepEqual(s.house.map((p) => p.id), ['house'], 'retired house practice excluded');

console.log('check-library: all assertions passed');
