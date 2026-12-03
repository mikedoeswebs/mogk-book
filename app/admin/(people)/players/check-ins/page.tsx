import Link from 'next/link';
import { requireAdmin } from '@/lib/auth/require-user';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { SubmitButton } from '@/lib/ui/SubmitButton';
import { formatDate, formatTime, londonToday } from '@/lib/format';
import { CHECKIN_CONFIG, SIGNAL_LABEL, getCheckins, type Signal } from '@/lib/admin/checkins';
import { draftMailto, draftMessage } from '@/lib/admin/checkin-drafts';
import { recordCheckinAction } from './actions';

export default async function CheckinsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; success?: string }>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const today = londonToday();
  const { players, capacity, snoozed, ghostNames } = await getCheckins(createSupabaseAdminClient(), today);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Players to check in with</h1>
        <Link href="/admin/players" className="text-sm">&larr; All players</Link>
      </div>

      {sp.success && (
        <p className="p-3 bg-[var(--ok-bg)] border border-[var(--ok-line)] text-[var(--ok-fg)] rounded">{sp.success}</p>
      )}
      {sp.error && (
        <p className="p-3 bg-[var(--danger-bg)] border border-[var(--danger-line)] text-[var(--danger-fg)] rounded">
          {sp.error}
        </p>
      )}

      <p className="text-fg-muted max-w-2xl">
        Players whose booking pattern has changed, worked out against their own usual rhythm. Only sessions that
        actually ran count as missed, so schedule gaps and the winter break never flag anyone. Players with a
        session booked aren&apos;t listed. Marking a player contacted or dismissed takes them off the list
        for {CHECKIN_CONFIG.snoozeDays / 7} weeks. Drafts are never sent from here.
      </p>

      {capacity.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-heading uppercase tracking-wider text-sm text-fg-muted">Groups near capacity</h2>
          <ul className="space-y-1">
            {capacity.map((c) => (
              <li key={c.session_id}>
                <Link href={`/admin/sessions/${c.session_id}/edit`}>
                  {formatDate(c.date)} {formatTime(c.start_time)} &middot; {c.group}
                </Link>
                : {c.reason}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-heading uppercase tracking-wider text-sm text-fg-muted">
          {players.length} {players.length === 1 ? 'player' : 'players'} flagged
        </h2>
        {players.length === 0 && (
          <p className="p-3 bg-surface border border-line rounded text-fg-muted">Nobody to check in with right now.</p>
        )}
        {players.map((p) => {
          const draft = draftMessage(p);
          const signal: Signal = p.flags[0].signal;
          return (
            <article key={p.player_id} className="p-4 bg-surface border border-line rounded space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-lg font-bold">{p.name}</h3>
                <span className="text-sm text-fg-muted">
                  Last session: {p.last_session ? formatDate(p.last_session) : 'none'}
                </span>
              </div>
              <ul className="space-y-1">
                {p.flags.map((f) => (
                  <li key={f.signal}>
                    <strong>{SIGNAL_LABEL[f.signal]}.</strong> {f.reason}
                  </li>
                ))}
              </ul>
              <div className="text-sm space-y-1">
                {p.contacts.map((c) => (
                  <div key={c.id}>
                    <Link href={`/admin/parents/${c.id}`}>{c.name}</Link> &middot;{' '}
                    <a href={`mailto:${c.email}`}>{c.email}</a>
                    {c.phone && (
                      <>
                        {' '}&middot; <a href={`tel:${c.phone}`}>{c.phone}</a>
                      </>
                    )}
                  </div>
                ))}
              </div>
              <details>
                <summary className="cursor-pointer text-sm">Draft message</summary>
                <div className="mt-2 space-y-2">
                  <p className="text-sm">
                    <strong>Subject:</strong> {draft.subject}
                  </p>
                  <textarea readOnly rows={10} defaultValue={draft.body} className="w-full text-sm" aria-label="Draft message" />
                  <a href={draftMailto(p)} className="text-sm">Open in my email app &rarr;</a>
                </div>
              </details>
              <form action={recordCheckinAction} className="flex flex-wrap items-end gap-3 text-sm">
                <input type="hidden" name="player_id" value={p.player_id} />
                <input type="hidden" name="signal" value={signal} />
                <label className="flex flex-col gap-1">
                  Date
                  <input type="date" name="acted_at" required defaultValue={today} max={today} />
                </label>
                <label className="flex flex-col gap-1 flex-1 min-w-48">
                  Note (optional)
                  <input type="text" name="note" maxLength={500} />
                </label>
                <SubmitButton name="action" value="contacted" pendingLabel="Saving…">Contacted</SubmitButton>
                <SubmitButton name="action" value="dismissed" pendingLabel="Saving…" className="bg-transparent border border-line text-fg hover:bg-surface-2 font-normal">
                  Dismiss
                </SubmitButton>
              </form>
            </article>
          );
        })}
      </section>

      {snoozed.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-heading uppercase tracking-wider text-sm text-fg-muted">Recently followed up</h2>
          <ul className="text-sm space-y-1">
            {snoozed.map((s) => (
              <li key={s.player_id}>
                {s.name}: {s.action} on {formatDate(s.acted_at)}
                {SIGNAL_LABEL[s.signal as Signal] ? ` (${SIGNAL_LABEL[s.signal as Signal]})` : ''}
                {s.note ? `. ${s.note}` : ''}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(ghostNames.unmatched.length > 0 || ghostNames.ambiguous.length > 0) && (
        <details className="text-sm text-fg-muted">
          <summary className="cursor-pointer">
            Historic names not matched to a player ({ghostNames.unmatched.length} unmatched,{' '}
            {ghostNames.ambiguous.length} shared by more than one player)
          </summary>
          <p className="mt-2">
            Attendance from the old sheet and walk-ins is credited to a player by name. These names matched no
            registered player, or more than one, so their history isn&apos;t counted.
          </p>
          {ghostNames.ambiguous.length > 0 && <p className="mt-2">Shared: {ghostNames.ambiguous.join(', ')}</p>}
          {ghostNames.unmatched.length > 0 && <p className="mt-2">Unmatched: {ghostNames.unmatched.join(', ')}</p>}
        </details>
      )}
    </div>
  );
}
