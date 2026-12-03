// Run: node --experimental-strip-types scripts/check-checkins.ts
import assert from 'node:assert/strict';
import { computeCheckins, type CheckinData } from '../lib/admin/checkins.ts';
import { draftMessage } from '../lib/admin/checkin-drafts.ts';

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const mondays = (from: string, count: number) => Array.from({ length: count }, (_, i) => addDays(from, i * 7));

const SEASON_2026 = mondays('2026-01-05', 50); // 5 Jan .. 14 Dec
const SEASON_2027 = mondays('2027-01-11', 40);
const TODAY = '2026-11-25'; // a Wednesday; last session that ran was Mon 23 Nov

function world(dates = SEASON_2026, opts: { cancelled?: string[] } = {}) {
  const data: CheckinData = {
    sessions: dates.map((d) => ({
      id: `s${d}`,
      date: d,
      start_time: '19:00:00',
      status: opts.cancelled?.includes(d) ? 'cancelled' : 'open',
      age_group: 'Main group',
      capacity: 18,
    })),
    bookings: [],
    children: [],
    actions: [],
    waitlist: [],
  };
  let n = 0;
  const player = (name: string, sameAs: string | null = null) => {
    const id = `c${++n}`;
    data.children.push({
      id,
      name,
      same_as: sameAs,
      parents: { id: `p${id}`, name: `Pat ${name}`, email: `${id}@example.com`, phone: null },
    });
    return id;
  };
  const book = (child: string, dateList: string[], extra: Partial<CheckinData['bookings'][number]> = {}) => {
    for (const d of dateList) {
      data.bookings.push({
        session_id: `s${d}`, child_id: child, trialist_name: null,
        status: 'active', attended: null, is_free_trial: false, ...extra,
      });
    }
  };
  const ghost = (name: string, dateList: string[]) => {
    for (const d of dateList) {
      data.bookings.push({
        session_id: `s${d}`, child_id: null, trialist_name: name,
        status: 'active', attended: true, is_free_trial: false,
      });
    }
  };
  return { data, player, book, ghost };
}

const run = (data: CheckinData, today = TODAY) => computeCheckins(data, today);
const flags = (data: CheckinData, id: string, today = TODAY) =>
  run(data, today).players.find((p) => p.player_id === id)?.flags.map((f) => f.signal) ?? [];
const between = (from: string, to: string, dates = SEASON_2026) => dates.filter((d) => d >= from && d <= to);

// ---- Pattern break: against the player's own rhythm ----
{
  const w = world();
  const weeklyMissed2 = w.player('Weekly Two');
  w.book(weeklyMissed2, between('2026-09-07', '2026-11-09'));
  const weeklyMissed1 = w.player('Weekly One');
  w.book(weeklyMissed1, between('2026-09-07', '2026-11-16'));
  const monthlyRecent = w.player('Monthly Recent');
  w.book(monthlyRecent, ['2026-07-13', '2026-08-10', '2026-09-07', '2026-10-05', '2026-11-02']);
  const monthlyGone = w.player('Monthly Gone');
  w.book(monthlyGone, ['2026-06-08', '2026-07-06', '2026-08-03', '2026-08-31', '2026-09-28']);

  assert.deepEqual(flags(w.data, weeklyMissed2), ['pattern_break'], 'weekly regular missing 2 sessions');
  assert.match(run(w.data).players.find((p) => p.player_id === weeklyMissed2)!.flags[0].reason, /every week.*last 2 sessions/);
  assert.deepEqual(flags(w.data, weeklyMissed1), [], 'weekly regular missing 1 session');
  // Monthly, last came 2 Nov: 3 sessions missed, under 2 x their usual gap of 4.
  assert.deepEqual(flags(w.data, monthlyRecent), [], 'monthly player missing a few weeks');
  // Monthly, last came 28 Sep: 8 missed.
  assert.deepEqual(flags(w.data, monthlyGone), ['pattern_break'], 'monthly player gone 8 sessions');
  assert.match(run(w.data).players.find((p) => p.player_id === monthlyGone)!.flags[0].reason, /once every 4 sessions/);
}

// ---- Schedule gaps and cancelled sessions don't count as missed ----
{
  const noSession16Nov = SEASON_2026.filter((d) => d !== '2026-11-16');
  const w = world(noSession16Nov);
  const p = w.player('Gap Week');
  w.book(p, between('2026-09-07', '2026-11-09', noSession16Nov));
  assert.deepEqual(flags(w.data, p), [], 'two calendar weeks but only one session ran');

  const c = world(SEASON_2026, { cancelled: ['2026-11-16'] });
  const q = c.player('Rained Off');
  c.book(q, between('2026-09-07', '2026-11-16'));
  assert.deepEqual(flags(c.data, q), [], 'a booking on a session we cancelled is neither attended nor missed');
}

// ---- Booked ahead ----
{
  const w = world();
  const p = w.player('Booked Ahead');
  w.book(p, between('2026-09-07', '2026-11-02'));
  w.book(p, ['2026-11-30']);
  assert.deepEqual(flags(w.data, p), [], 'missed 3 but has a session booked');
}

// ---- Early drop-off (the old lapsed rule) and new players with little history ----
{
  const w = world();
  const two = w.player('Two Then Gone');
  w.book(two, ['2026-10-26', '2026-11-02']);
  const twoRecent = w.player('Two Recent');
  w.book(twoRecent, ['2026-11-02', '2026-11-09']);
  const three = w.player('Three Then Gone');
  w.book(three, ['2026-10-19', '2026-10-26', '2026-11-02']);
  const brandNew = w.player('Brand New');
  w.book(brandNew, ['2026-11-23']);
  const missedRegister = w.player('Marked Missed');
  w.book(missedRegister, ['2026-10-26', '2026-11-02'], { attended: false });

  assert.deepEqual(flags(w.data, two), ['early_drop_off'], '2 sessions, 3 missed');
  assert.deepEqual(flags(w.data, twoRecent), [], '2 sessions, only 2 missed');
  assert.deepEqual(flags(w.data, three), ['early_drop_off'], '3 sessions falls to early drop-off, not a gap');
  assert.deepEqual(flags(w.data, brandNew), [], 'one session last Monday');
  assert.deepEqual(flags(w.data, missedRegister), [], 'never actually attended');
}

// ---- Trial with no second booking ----
{
  const w = world();
  const gone = w.player('Trial Gone');
  w.book(gone, ['2026-11-02'], { is_free_trial: true, attended: true });
  const tooSoon = w.player('Trial Recent');
  w.book(tooSoon, ['2026-11-16'], { is_free_trial: true });
  const rebooked = w.player('Trial Rebooked');
  w.book(rebooked, ['2026-11-02'], { is_free_trial: true });
  w.book(rebooked, ['2026-11-30']);
  const noShow = w.player('Trial No Show');
  w.book(noShow, ['2026-11-02'], { is_free_trial: true, attended: false });

  assert.deepEqual(flags(w.data, gone), ['trial'], 'trial 23 days ago, early drop-off folded in');
  assert.deepEqual(flags(w.data, tooSoon), [], 'trial only 9 days ago');
  assert.deepEqual(flags(w.data, rebooked), [], 'booked again');
  const ns = run(w.data).players.find((p) => p.player_id === noShow)!;
  assert.deepEqual(ns.flags.map((f) => f.signal), ['trial']);
  assert.equal(ns.trial_absent, true);
  assert.match(draftMessage(ns).subject, /Sorry we missed Trial/);
}

// ---- Coming less often ----
{
  const w = world();
  const p = w.player('Slowing Down');
  w.book(p, between('2026-06-01', '2026-10-12')); // weekly for 20 sessions
  w.book(p, ['2026-11-02', '2026-11-23']); // 2 of the last 6
  const steady = w.player('Fortnightly Always');
  w.book(steady, between('2026-06-01', '2026-11-23').filter((_, i) => i % 2 === 0));

  assert.deepEqual(flags(w.data, p), ['less_often']);
  assert.match(run(w.data).players.find((x) => x.player_id === p)!.flags[0].reason, /2 of the last 6.*20 of 20/);
  assert.deepEqual(flags(w.data, steady), [], 'a steady fortnightly player is not dropping');
}

// ---- Contacted / dismissed ----
{
  const w = world();
  const p = w.player('Followed Up');
  w.book(p, between('2026-09-07', '2026-11-09'));
  w.data.actions.push({ player_id: p, signal: 'pattern_break', action: 'contacted', note: null, acted_at: '2026-11-15' });
  const res = run(w.data);
  assert.equal(res.players.length, 0, 'contacted 10 days ago');
  assert.equal(res.snoozed[0].name, 'Followed Up');

  w.data.actions[0].acted_at = '2026-09-01';
  assert.deepEqual(flags(w.data, p), ['pattern_break'], 'contacted long enough ago to flag again');
}

// ---- Same player, two parents ----
{
  const w = world();
  const main = w.player('Split Family');
  const dup = w.player('Split Family', main);
  w.book(main, between('2026-09-07', '2026-10-12'));
  w.book(dup, between('2026-10-19', '2026-11-09'));
  const res = run(w.data);
  assert.equal(res.players.length, 1);
  assert.equal(res.players[0].player_id, main);
  assert.deepEqual(res.players[0].flags.map((f) => f.signal), ['pattern_break']);
  assert.equal(res.players[0].contacts.length, 2, 'both parents listed');
}

// ---- Historic (ghost) attendance matched by name ----
{
  const w = world();
  const p = w.player('Sam Jones');
  w.ghost('sam  JONES ', between('2026-06-01', '2026-09-28'));
  w.book(p, ['2026-10-05']);
  w.player('Alex Smith');
  w.player('Alex Smith');
  w.ghost('Alex Smith', ['2026-06-01']);
  w.ghost('Old Timer', ['2026-06-01']);

  const res = run(w.data);
  assert.deepEqual(flags(w.data, p), ['pattern_break'], 'history from the old sheet makes this a pattern break');
  assert.deepEqual(res.ghostNames.ambiguous, ['Alex Smith']);
  assert.deepEqual(res.ghostNames.unmatched, ['Old Timer']);
}

// ---- Season break and new season ----
{
  const w = world();
  const regular = w.player('Regular');
  w.book(regular, between('2026-09-07', '2026-12-14'));
  const missedLast = w.player('Missed Last');
  w.book(missedLast, between('2026-09-07', '2026-12-07'));
  const casual = w.player('Casual');
  w.book(casual, ['2026-03-02', '2026-11-16', '2026-12-14']);

  // Over Christmas, 2027 not loaded yet: the break never counts as missed.
  assert.deepEqual(flags(w.data, regular, '2026-12-30'), []);
  assert.deepEqual(flags(w.data, missedLast, '2026-12-30'), [], 'missed 1 session, 3 weeks of holiday');

  // 2027 loaded: active players without a 2027 booking get the rebook flag.
  w.data.sessions.push(...SEASON_2027.map((d) => ({
    id: `s${d}`, date: d, start_time: '19:00:00', status: 'open', age_group: 'Main group', capacity: 18,
  })));
  assert.deepEqual(flags(w.data, regular, '2026-12-30'), ['new_season']);
  assert.equal(run(w.data, '2026-12-30').players.find((p) => p.player_id === regular)!.season, 2027);
  assert.deepEqual(flags(w.data, casual, '2026-12-30'), [], '2 of the last 12 is not active');
  assert.deepEqual(flags(w.data, regular, '2026-12-10'), [], 'season not over yet');

  // Into January: still the rebook flag, not a pattern break as well.
  assert.deepEqual(flags(w.data, regular, '2027-01-20'), ['new_season']);
  // From March the normal signals take over.
  assert.deepEqual(flags(w.data, regular, '2027-03-03'), ['pattern_break']);

  w.book(regular, ['2027-01-11']);
  assert.deepEqual(flags(w.data, regular, '2026-12-30'), [], 'booked for 2027 ahead of time');
}

// ---- Group capacity ----
{
  const w = world();
  const fill = (date: string, n: number) => {
    for (let i = 0; i < n; i++) {
      w.data.bookings.push({
        session_id: `s${date}`, child_id: null, trialist_name: `Walk-in ${i}`,
        status: 'active', attended: null, is_free_trial: false,
      });
    }
  };
  for (const s of w.data.sessions) s.capacity = 13;
  fill('2026-11-30', 11);
  fill('2026-12-07', 10);
  fill('2026-12-14', 13);
  fill('2026-11-23', 13);
  w.data.waitlist.push({ session_id: 's2026-12-14' }, { session_id: 's2026-12-14' });

  const cap = run(w.data).capacity;
  assert.deepEqual(cap.map((c) => c.date), ['2026-11-30', '2026-12-14'], 'near and full upcoming only');
  assert.equal(cap[0].reason, '2 places left: 11 booked of 13.');
  assert.equal(cap[1].reason, 'Full: 13 booked of 13, 2 on the waiting list.');
}

// ---- Drafts: one per signal, personal, no em dashes ----
{
  for (const signal of ['trial', 'new_season', 'pattern_break', 'early_drop_off', 'less_often'] as const) {
    const d = draftMessage({
      player_id: 'x', name: 'Ella Brown', last_session: '2026-11-02', season: 2027, trial_date: '2026-11-02',
      contacts: [{ id: 'p', name: 'Jo Brown', email: 'jo@example.com', phone: null }],
      flags: [{ signal, reason: '' }],
    });
    assert.match(d.body, /^Hi Jo,/, signal);
    assert.match(d.subject + d.body, /Ella/, signal);
    assert.doesNotMatch(d.subject + d.body, /—/, `${signal}: no em dash`);
  }
}

console.log('check-checkins: all assertions passed');
