// Read-only report of who would be flagged, for checking before go-live.
// Only runs selects; writes nothing and sends nothing.
//
// Run:  node --experimental-strip-types --env-file=.env.local scripts/checkins-report.ts [YYYY-MM-DD] [--drafts]
// The optional date pretends "today" is that date, e.g. 2026-12-20 to preview
// the new-season flags.
import { createClient } from '@supabase/supabase-js';
import { SIGNAL_LABEL, getCheckins } from '../lib/admin/checkins.ts';
import { draftMessage } from '../lib/admin/checkin-drafts.ts';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (use --env-file).');

const args = process.argv.slice(2);
const today =
  args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) ??
  new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
const showDrafts = args.includes('--drafts');

const supabase = createClient(url, key, { auth: { persistSession: false } });
const { players, capacity, snoozed, ghostNames } = await getCheckins(supabase, today);

console.log(`Check-ins as of ${today}\n`);

console.log(`GROUPS NEAR CAPACITY (${capacity.length})`);
for (const c of capacity) console.log(`  ${c.date} ${c.start_time.slice(0, 5)} ${c.group}: ${c.reason}`);

const bySignal = new Map<string, number>();
for (const p of players) bySignal.set(p.flags[0].signal, (bySignal.get(p.flags[0].signal) ?? 0) + 1);
console.log(`\nPLAYERS FLAGGED (${players.length})`);
for (const [s, n] of bySignal) console.log(`  ${SIGNAL_LABEL[s as keyof typeof SIGNAL_LABEL]}: ${n}`);

for (const p of players) {
  console.log(`\n${p.name}  (last session ${p.last_session ?? 'none'})`);
  for (const f of p.flags) console.log(`  [${SIGNAL_LABEL[f.signal]}] ${f.reason}`);
  for (const c of p.contacts) console.log(`  ${c.name} <${c.email}>${c.phone ? ` ${c.phone}` : ''}`);
  if (showDrafts) {
    const d = draftMessage(p);
    console.log(`  --- ${d.subject}\n${d.body.replace(/^/gm, '  | ')}`);
  }
}

console.log(`\nRECENTLY FOLLOWED UP (${snoozed.length})`);
for (const s of snoozed) console.log(`  ${s.name}: ${s.action} ${s.acted_at}`);

console.log(`\nHISTORIC NAMES NOT MATCHED: ${ghostNames.unmatched.length} unmatched, ${ghostNames.ambiguous.length} shared`);
if (ghostNames.ambiguous.length) console.log(`  Shared by more than one player: ${ghostNames.ambiguous.join(', ')}`);
if (ghostNames.unmatched.length) console.log(`  Unmatched: ${ghostNames.unmatched.join(', ')}`);
