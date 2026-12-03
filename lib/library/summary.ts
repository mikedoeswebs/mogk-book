// No runtime imports here: scripts/check-library.ts runs this file under plain
// `node`, which can't resolve the @/ alias.

/** Weeks since a technique was last trained, inclusive upper bounds. */
export const COVERAGE_BANDS = { recentMax: 4, staleMax: 8 } as const;
/** Topics with more live practices than this get flagged as bloated. */
export const LIVE_PRACTICE_LIMIT = 15;

export type Topic = { id: string; name: string; is_thread: boolean; sort_order: number };
export type QueueRow = {
  topic_id: string;
  name: string;
  times_covered: number;
  last_covered: string | null;
  next_stage: number;
};
export type CoverageRow = {
  technique_id: string;
  technique: string;
  topic_id: string;
  live_practices: number;
  times_trained: number;
  last_trained: string | null;
  weeks_since_trained: number | null;
};
export type Status = 'draft' | 'tested' | 'core' | 'retired';
export type Nature = 'closed' | 'semi_open' | 'open';
export type GroupType = 'main' | 'academy' | 'both';
export type PracticeRow = {
  id: string;
  title: string;
  primary_topic: string;
  status: Status;
  group_type: GroupType;
  nature: Nature;
  is_house: boolean;
  house_name: string | null;
  uses: number;
  last_used: string | null;
};
export type SessionRow = { session_date: string; legacy: boolean };

export type RawLibrary = {
  topics: Topic[];
  queue: QueueRow[];
  coverage: CoverageRow[];
  practices: PracticeRow[];
  sessions: SessionRow[];
};

export type Band = 'recent' | 'stale' | 'neglected' | 'never';

export function coverageBand(weeks: number | null): Band {
  if (weeks === null) return 'never';
  if (weeks <= COVERAGE_BANDS.recentMax) return 'recent';
  if (weeks <= COVERAGE_BANDS.staleMax) return 'stale';
  return 'neglected';
}

/** Whole weeks between two YYYY-MM-DD dates; null if never. */
export function weeksSince(date: string | null, today: string): number | null {
  if (!date) return null;
  return Math.floor((Date.parse(today) - Date.parse(date)) / (7 * 864e5));
}

export type TopicStats = {
  topic: Topic;
  live: number;
  core: number;
  tested: number;
  draft: number;
  suitsMain: number;
  closed: number;
  semi_open: number;
  open: number;
  overLimit: boolean;
};

export function summarise(raw: RawLibrary, today: string) {
  const topics = [...raw.topics].sort((a, b) => a.sort_order - b.sort_order);
  const live = raw.practices.filter((p) => p.status !== 'retired');

  const upNext = raw.queue.slice(0, 3).map((q) => ({ ...q, weeks: weeksSince(q.last_covered, today) }));

  // Never trained first, then most neglected, so the gaps lead each group.
  const byNeglect = (a: CoverageRow, b: CoverageRow) =>
    (b.weeks_since_trained ?? Infinity) - (a.weeks_since_trained ?? Infinity) ||
    a.technique.localeCompare(b.technique);
  const coverage = topics
    .map((topic) => ({
      topic,
      techniques: raw.coverage.filter((c) => c.topic_id === topic.id).sort(byNeglect),
    }))
    .filter((g) => g.techniques.length > 0);

  const topicStats: TopicStats[] = topics
    .filter((t) => !t.is_thread)
    .map((topic) => {
      const ps = live.filter((p) => p.primary_topic === topic.id);
      const count = (f: (p: PracticeRow) => boolean) => ps.filter(f).length;
      return {
        topic,
        live: ps.length,
        core: count((p) => p.status === 'core'),
        tested: count((p) => p.status === 'tested'),
        draft: count((p) => p.status === 'draft'),
        suitsMain: count((p) => p.group_type !== 'academy'),
        closed: count((p) => p.nature === 'closed'),
        semi_open: count((p) => p.nature === 'semi_open'),
        open: count((p) => p.nature === 'open'),
        overLimit: ps.length > LIVE_PRACTICE_LIMIT,
      };
    });

  const house = live
    .filter((p) => p.is_house)
    .sort((a, b) => (a.house_name ?? a.title).localeCompare(b.house_name ?? b.title));

  return {
    upNext,
    coverage: coverage.filter((g) => !g.topic.is_thread),
    threads: coverage.filter((g) => g.topic.is_thread),
    topicStats,
    house,
    months: sessionsByMonth(raw.sessions, today),
  };
}

/** Every month from the first session to this month, gaps included. */
export function sessionsByMonth(sessions: SessionRow[], today: string) {
  if (sessions.length === 0) return [];
  const counts = new Map<string, { legacy: number; current: number }>();
  for (const s of sessions) {
    const m = s.session_date.slice(0, 7);
    const c = counts.get(m) ?? { legacy: 0, current: 0 };
    if (s.legacy) c.legacy++;
    else c.current++;
    counts.set(m, c);
  }
  const first = sessions.map((s) => s.session_date).sort()[0].slice(0, 7);
  const last = [today.slice(0, 7), ...counts.keys()].sort().at(-1)!;
  const months = [];
  let [y, m] = first.split('-').map(Number);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    months.push({ month: key, ...(counts.get(key) ?? { legacy: 0, current: 0 }) });
    if (key === last) break;
    if (++m > 12) { m = 1; y++; }
  }
  return months;
}
