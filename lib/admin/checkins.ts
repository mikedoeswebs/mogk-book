import type { SupabaseClient } from '@supabase/supabase-js';

// No runtime imports here: scripts/check-checkins.ts and
// scripts/checkins-report.ts run this file under plain `node`, which can't
// resolve the @/ alias.

/**
 * Every threshold for "players to check in with", in one place.
 *
 * "Sessions" here means dates a session actually ran. Schedule gaps, sessions
 * we cancelled and the winter break (season ends mid-December, restarts in
 * January) never count as a missed session, so nobody is flagged for a week
 * there was nothing to come to.
 */
export const CHECKIN_CONFIG = {
  /** Stop flagging a player last seen longer ago than this. */
  forgetAfterDays: 183,
  /** After a flag is marked contacted or dismissed, leave the player alone for this long. */
  snoozeDays: 42,

  /** The original "lapsed players" rule: came a few times early on, then stopped. */
  earlyDropOff: {
    /** Fewer than patternBreak.minSessions, so the two rules meet with no gap. */
    maxSessions: 3,
    firstSeenWithinMonths: 6,
    minSessionsMissed: 3,
  },

  /** Missed more sessions than their own usual rhythm explains. */
  patternBreak: {
    /** Attended sessions needed before a rhythm means anything. */
    minSessions: 4,
    /** Rhythm is the median gap across this many of their most recent sessions. */
    rhythmFromLastSessions: 10,
    /** Flag when sessions missed >= max(minMissed, gapMultiplier x usual gap). */
    minMissed: 2,
    gapMultiplier: 2,
  },

  /** Had the free trial, no other booking since. */
  trial: { followUpAfterDays: 14 },

  /** Still coming, but well below their longer-term rate. */
  lessOften: {
    recentSessions: 6,
    baselineSessions: 20,
    /** Baseline must cover at least this many sessions since they started. */
    minBaselineSessions: 8,
    /** Only for players who came at least this often (0.5 = fortnightly). */
    minBaselineRate: 0.5,
    /** Flag when recent rate <= baseline rate x this. */
    dropRatio: 0.5,
  },

  /** Seasons are calendar years. */
  newSeason: {
    /** MM-DD. After this, next year's season is the one to rebook for. */
    seasonEnd: '12-14',
    /** MM-DD. Stop the rebook flag here; the other signals take over. */
    flagUntil: '02-28',
    /** Active last season = at least minSessions of its final lastSessions. */
    minSessions: 3,
    lastSessions: 12,
  },

  capacity: {
    weeksAhead: 4,
    /** Flag a session with this many places left or fewer. */
    placesLeft: 2,
  },
} as const;

export const SIGNALS = ['trial', 'new_season', 'pattern_break', 'early_drop_off', 'less_often'] as const;
export type Signal = (typeof SIGNALS)[number];

export const SIGNAL_LABEL: Record<Signal, string> = {
  trial: 'Trial, no second booking',
  new_season: 'Not rebooked for new season',
  pattern_break: 'Pattern break',
  early_drop_off: 'Early drop-off',
  less_often: 'Coming less often',
};

export type CheckinContact = { id: string; name: string; email: string; phone: string | null };

export type CheckinData = {
  sessions: {
    id: string;
    date: string;
    start_time: string;
    status: string;
    age_group: string | null;
    capacity: number;
  }[];
  bookings: {
    session_id: string;
    child_id: string | null;
    trialist_name: string | null;
    status: string;
    attended: boolean | null;
    is_free_trial: boolean;
  }[];
  children: { id: string; name: string; same_as: string | null; parents: CheckinContact | null }[];
  actions: { player_id: string; signal: string; action: string; note: string | null; acted_at: string }[];
  waitlist: { session_id: string }[];
};

export type CheckinFlag = { signal: Signal; reason: string };

export type CheckinPlayer = {
  /** children.same_as ?? children.id - one entry per real player. */
  player_id: string;
  name: string;
  contacts: CheckinContact[];
  /** Date of their most recent past session booking, if any. */
  last_session: string | null;
  /** Most important first. */
  flags: CheckinFlag[];
  /** Extra detail for drafts. */
  trial_date?: string;
  trial_absent?: boolean;
  season?: number;
};

export type CapacityFlag = {
  session_id: string;
  date: string;
  start_time: string;
  group: string;
  capacity: number;
  booked: number;
  waiting: number;
  reason: string;
};

export type SnoozedPlayer = {
  player_id: string;
  name: string;
  signal: string;
  action: string;
  note: string | null;
  acted_at: string;
};

export type Checkins = {
  players: CheckinPlayer[];
  capacity: CapacityFlag[];
  snoozed: SnoozedPlayer[];
  /** Historic/ghost names that matched no player, or more than one. */
  ghostNames: { unmatched: string[]; ambiguous: string[] };
};

const LIVE = new Set(['pending_payment', 'awaiting_approval', 'active']);
const DAY_MS = 24 * 60 * 60 * 1000;

const addDays = (iso: string, days: number) =>
  new Date(Date.parse(iso + 'T00:00:00Z') + days * DAY_MS).toISOString().slice(0, 10);

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY_MS);

// Same output as formatDate in lib/format.ts ("Mon 7 Dec 2026"), kept local
// because this file can't import it (see top).
const fmt = (iso: string) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const nameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function rhythm(gap: number): string {
  if (gap <= 1) return 'every week';
  if (gap <= 2) return 'every other week';
  return `about once every ${Math.round(gap)} sessions`;
}

type PlayerAcc = {
  id: string;
  name: string;
  contacts: Map<string, CheckinContact>;
  attended: Set<string>;
  lastSession: string | null;
  hasUpcoming: boolean;
  bookedYears: Set<number>;
  liveBookings: number;
  trials: { date: string; attended: boolean | null }[];
};

/** Pure: works out every flag from already-loaded rows. `today` is YYYY-MM-DD (UK). */
export function computeCheckins(data: CheckinData, today: string, config = CHECKIN_CONFIG): Checkins {
  const sessionById = new Map(data.sessions.map((s) => [s.id, s]));
  const ranDates = [
    ...new Set(data.sessions.filter((s) => s.status === 'open' && s.date < today).map((s) => s.date)),
  ].sort();
  const ranIndex = new Map(ranDates.map((d, i) => [d, i]));
  const missedSince = (date: string) => ranDates.length - 1 - (ranIndex.get(date) ?? ranDates.length - 1);

  // Players, keyed on the main record so two parents' records count once.
  const players = new Map<string, PlayerAcc>();
  const playerOfChild = new Map<string, string>();
  for (const c of data.children) {
    const id = c.same_as ?? c.id;
    playerOfChild.set(c.id, id);
    const acc = players.get(id) ?? {
      id,
      name: c.name,
      contacts: new Map(),
      attended: new Set(),
      lastSession: null,
      hasUpcoming: false,
      bookedYears: new Set(),
      liveBookings: 0,
      trials: [],
    };
    if (!c.same_as) acc.name = c.name;
    if (c.parents) acc.contacts.set(c.parents.id, c.parents);
    players.set(id, acc);
  }

  // Ghost bookings (historic imports, walk-ins) carry only a name. Credit them
  // to a player when exactly one player has that name.
  const playersByName = new Map<string, Set<string>>();
  for (const c of data.children) {
    const key = nameKey(c.name);
    playersByName.set(key, (playersByName.get(key) ?? new Set()).add(playerOfChild.get(c.id)!));
  }
  const unmatched = new Set<string>();
  const ambiguous = new Set<string>();

  for (const b of data.bookings) {
    const s = sessionById.get(b.session_id);
    if (!s) continue;
    let playerId = b.child_id ? playerOfChild.get(b.child_id) : undefined;
    if (!b.child_id && b.trialist_name) {
      const matches = playersByName.get(nameKey(b.trialist_name));
      if (matches?.size === 1) playerId = [...matches][0];
      else (matches ? ambiguous : unmatched).add(b.trialist_name.trim());
    }
    const p = playerId ? players.get(playerId) : undefined;
    if (!p || !LIVE.has(b.status) || s.status !== 'open') continue;

    p.liveBookings++;
    p.bookedYears.add(Number(s.date.slice(0, 4)));
    if (s.date >= today) {
      p.hasUpcoming = true;
      continue;
    }
    if (!p.lastSession || s.date > p.lastSession) p.lastSession = s.date;
    // Same rule as countsAsAttended (lib/booking/milestones.ts).
    if (b.status === 'active' && b.attended !== false) p.attended.add(s.date);
    if (b.is_free_trial && b.status === 'active') p.trials.push({ date: s.date, attended: b.attended });
  }

  // Follow-ups recorded recently take a player off the list.
  const snoozeFrom = addDays(today, -config.snoozeDays);
  const recentActions = data.actions
    .filter((a) => a.acted_at >= snoozeFrom)
    .sort((a, b) => b.acted_at.localeCompare(a.acted_at));
  const snoozedIds = new Set(recentActions.map((a) => a.player_id));
  const snoozed: SnoozedPlayer[] = [];
  const seen = new Set<string>();
  for (const a of recentActions) {
    if (seen.has(a.player_id)) continue;
    seen.add(a.player_id);
    snoozed.push({ ...a, name: players.get(a.player_id)?.name ?? 'Unknown player' });
  }

  const forgetBefore = addDays(today, -config.forgetAfterDays);
  const firstSeenAfter = (() => {
    const d = new Date(today + 'T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() - config.earlyDropOff.firstSeenWithinMonths);
    return d.toISOString().slice(0, 10);
  })();

  // Which season, if any, players should be rebooking for today.
  const year = Number(today.slice(0, 4));
  const mmdd = today.slice(5);
  const rebookSeason =
    mmdd > config.newSeason.seasonEnd ? year + 1 : mmdd <= config.newSeason.flagUntil ? year : null;
  const seasonOpen =
    rebookSeason !== null && data.sessions.some((s) => s.status === 'open' && s.date.startsWith(`${rebookSeason}-`));
  const lastSeasonDates = seasonOpen
    ? ranDates.filter((d) => d.startsWith(`${rebookSeason! - 1}-`)).slice(-config.newSeason.lastSessions)
    : [];

  const out: CheckinPlayer[] = [];
  for (const p of players.values()) {
    if (snoozedIds.has(p.id) || p.contacts.size === 0) continue;
    const dates = [...p.attended].sort();
    const last = dates[dates.length - 1];
    const missed = last ? missedSince(last) : 0;
    const recentEnough = !!last && last >= forgetBefore;
    const flags: CheckinFlag[] = [];
    const extra: Pick<CheckinPlayer, 'trial_date' | 'trial_absent' | 'season'> = {};

    // 1. Trial with no second booking.
    const trial = p.trials.sort((a, b) => a.date.localeCompare(b.date))[0];
    if (
      trial &&
      p.liveBookings === 1 &&
      trial.date <= addDays(today, -config.trial.followUpAfterDays) &&
      trial.date >= forgetBefore
    ) {
      const days = daysBetween(trial.date, today);
      flags.push({
        signal: 'trial',
        reason:
          trial.attended === false
            ? `Booked a free trial on ${fmt(trial.date)} but was marked absent, and hasn't booked since (${days} days).`
            : `Came to a free trial on ${fmt(trial.date)} and hasn't booked again in the ${days} days since.`,
      });
      extra.trial_date = trial.date;
      extra.trial_absent = trial.attended === false;
    }

    // 2. Not rebooked for the new season.
    if (seasonOpen && !p.bookedYears.has(rebookSeason!)) {
      const came = lastSeasonDates.filter((d) => p.attended.has(d)).length;
      if (came >= config.newSeason.minSessions) {
        flags.push({
          signal: 'new_season',
          reason: `Came to ${came} of the last ${lastSeasonDates.length} sessions of ${rebookSeason! - 1}, but has nothing booked for ${rebookSeason}.`,
        });
        extra.season = rebookSeason!;
      }
    }

    if (!p.hasUpcoming && recentEnough) {
      // 3. Pattern break, against their own rhythm.
      const pb = config.patternBreak;
      if (dates.length >= pb.minSessions) {
        const idx = dates.slice(-pb.rhythmFromLastSessions).map((d) => ranIndex.get(d)!);
        const gap = median(idx.slice(1).map((v, i) => v - idx[i]));
        const threshold = Math.max(pb.minMissed, Math.ceil(pb.gapMultiplier * gap));
        if (missed >= threshold) {
          flags.push({
            signal: 'pattern_break',
            reason: `Usually comes ${rhythm(gap)}, but has missed the last ${plural(missed, 'session')} (last seen ${fmt(last)}).`,
          });
        }
      }

      // 4. Early drop-off: the original lapsed-players rule.
      const ed = config.earlyDropOff;
      if (dates.length >= 1 && dates.length <= ed.maxSessions && dates[0] >= firstSeenAfter && missed >= ed.minSessionsMissed) {
        flags.push({
          signal: 'early_drop_off',
          reason: `Came to ${plural(dates.length, 'session')} (${dates.map(fmt).join(', ')}) and hasn't been back for ${plural(missed, 'session')}.`,
        });
      }

      // 5. Coming less often than they used to.
      const lo = config.lessOften;
      const recent = ranDates.slice(-lo.recentSessions);
      const baseline = ranDates
        .slice(-(lo.recentSessions + lo.baselineSessions), -lo.recentSessions)
        .filter((d) => dates.length > 0 && d >= dates[0]);
      if (recent.length === lo.recentSessions && baseline.length >= lo.minBaselineSessions) {
        const r = recent.filter((d) => p.attended.has(d)).length;
        const b = baseline.filter((d) => p.attended.has(d)).length;
        const rate = r / recent.length;
        const baseRate = b / baseline.length;
        if (r > 0 && baseRate >= lo.minBaselineRate && rate <= baseRate * lo.dropRatio) {
          flags.push({
            signal: 'less_often',
            reason: `Came to ${r} of the last ${recent.length} sessions, down from ${b} of ${baseline.length} before that.`,
          });
        }
      }
    }

    if (flags.length === 0) continue;
    // Drop flags another one already explains.
    const has = (s: Signal) => flags.some((f) => f.signal === s);
    const covered = new Set<Signal>();
    if (has('trial')) covered.add('early_drop_off');
    if (has('new_season')) ['pattern_break', 'early_drop_off', 'less_often'].forEach((s) => covered.add(s as Signal));
    if (has('pattern_break')) covered.add('less_often');

    out.push({
      player_id: p.id,
      name: p.name,
      contacts: [...p.contacts.values()],
      last_session: p.lastSession,
      flags: flags.filter((f) => !covered.has(f.signal)),
      ...extra,
    });
  }

  // Most important signal first, then the most recently seen: the warmest leads.
  out.sort(
    (a, b) =>
      SIGNALS.indexOf(a.flags[0].signal) - SIGNALS.indexOf(b.flags[0].signal) ||
      (b.last_session ?? '').localeCompare(a.last_session ?? ''),
  );

  // Group capacity, for upcoming sessions.
  const until = addDays(today, config.capacity.weeksAhead * 7);
  const booked = new Map<string, number>();
  for (const b of data.bookings) {
    if (LIVE.has(b.status)) booked.set(b.session_id, (booked.get(b.session_id) ?? 0) + 1);
  }
  const waiting = new Map<string, number>();
  for (const w of data.waitlist) waiting.set(w.session_id, (waiting.get(w.session_id) ?? 0) + 1);

  const capacity: CapacityFlag[] = data.sessions
    .filter(
      (s) =>
        s.status === 'open' &&
        s.date >= today &&
        s.date < until &&
        s.capacity - (booked.get(s.id) ?? 0) <= config.capacity.placesLeft,
    )
    .map((s) => {
      const n = booked.get(s.id) ?? 0;
      const w = waiting.get(s.id) ?? 0;
      const left = s.capacity - n;
      const queue = w > 0 ? `, ${w} on the waiting list` : '';
      return {
        session_id: s.id,
        date: s.date,
        start_time: s.start_time,
        group: s.age_group ?? 'Session',
        capacity: s.capacity,
        booked: n,
        waiting: w,
        reason:
          left <= 0
            ? `Full: ${n} booked of ${s.capacity}${queue}.`
            : `${plural(left, 'place')} left: ${n} booked of ${s.capacity}${queue}.`,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time));

  return {
    players: out,
    capacity,
    snoozed,
    ghostNames: { unmatched: [...unmatched].sort(), ambiguous: [...ambiguous].sort() },
  };
}

const PAGE_SIZE = 1000;

async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

/** Reads only. Needs the service-role client: it spans every parent's data. */
export async function loadCheckinData(supabase: SupabaseClient, today: string): Promise<CheckinData> {
  const [sessions, bookings, children, waitlist, actions] = await Promise.all([
    fetchAll<CheckinData['sessions'][number]>((from, to) =>
      supabase.from('sessions').select('id, date, start_time, status, age_group, capacity').order('id').range(from, to),
    ),
    fetchAll<CheckinData['bookings'][number]>((from, to) =>
      supabase
        .from('bookings')
        .select('session_id, child_id, trialist_name, status, attended, is_free_trial')
        .in('status', [...LIVE])
        .order('id')
        .range(from, to),
    ),
    fetchAll<CheckinData['children'][number]>((from, to) =>
      supabase
        .from('children')
        .select('id, name, same_as, parents(id, name, email, phone)')
        .order('id')
        .range(from, to)
        .returns<CheckinData['children']>(),
    ),
    fetchAll<CheckinData['waitlist'][number]>((from, to) =>
      supabase.from('waitlist_entries').select('session_id').order('id').range(from, to),
    ),
    supabase
      .from('checkin_actions')
      .select('player_id, signal, action, note, acted_at')
      .gte('acted_at', addDays(today, -CHECKIN_CONFIG.snoozeDays)),
  ]);

  // Tolerate migration 032 not being applied yet, so the read-only report can
  // run first. Recording an action still fails loudly without it.
  let actionRows: CheckinData['actions'] = actions.data ?? [];
  if (actions.error) {
    const code = (actions.error as { code?: string }).code;
    if (code !== '42P01' && code !== 'PGRST205') throw actions.error;
    console.warn('[checkins] checkin_actions table missing - apply db/migrations/032_checkin_actions.sql');
    actionRows = [];
  }

  return { sessions, bookings, children, waitlist, actions: actionRows };
}

export async function getCheckins(supabase: SupabaseClient, today: string): Promise<Checkins> {
  return computeCheckins(await loadCheckinData(supabase, today), today);
}
