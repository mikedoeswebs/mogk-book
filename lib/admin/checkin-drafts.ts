import type { CheckinPlayer } from './checkins';

// Draft follow-ups for the check-ins list. Drafts only: nothing here sends.
// No runtime imports, for the same reason as checkins.ts.

const first = (name: string) => name.trim().split(/\s+/)[0] ?? name;

const day = (iso: string) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

const SIGN_OFF = `Best wishes,
Mike
Club MO/GK`;

/** One draft per player, written for their most important flag. */
export function draftMessage(p: CheckinPlayer): { subject: string; body: string } {
  const parent = first(p.contacts[0]?.name ?? '');
  const player = first(p.name);
  const hi = parent ? `Hi ${parent},` : 'Hi,';
  const flag = p.flags[0];

  switch (flag.signal) {
    case 'trial': {
      const when = p.trial_date ? ` on ${day(p.trial_date)}` : '';
      return p.trial_absent
        ? {
            subject: `Sorry we missed ${player}`,
            body: `${hi}

We were sorry not to see ${player} at their free session${when}. No problem at all, these things happen.

If they'd still like to come along and give it a go, I'd be happy to help find a session that suits. Just reply here and let me know.

${SIGN_OFF}`,
          }
        : {
            subject: `How did ${player} find their first session?`,
            body: `${hi}

It was great to have ${player} with us for their free session${when}. I hope they enjoyed it.

I'd love to hear how they found it, and if there's anything that would make it easier to come back, whether that's the day, the time or the group, just let me know.

${SIGN_OFF}`,
          };
    }
    case 'new_season':
      return {
        subject: `${player} and the ${p.season ?? 'new'} season`,
        body: `${hi}

Thanks for all of ${player}'s hard work last season, it's been great to see them progress.

The ${p.season ?? 'new'} sessions are now open for booking, and we'd love to have ${player} back with us. If you have any questions about the new season, just reply here.

${SIGN_OFF}`,
      };
    case 'pattern_break':
      return {
        subject: `Checking in about ${player}`,
        body: `${hi}

We've missed ${player} at the last few sessions, so I just wanted to check in and make sure all is well.

If anything has changed with timings, or there's anything we can do to help, let me know. We'd love to see them back whenever it suits.

${SIGN_OFF}`,
      };
    case 'early_drop_off':
      return {
        subject: `How is ${player} getting on?`,
        body: `${hi}

It was lovely having ${player} along to training recently. I wanted to check how they found it, and whether there's anything that would help them keep coming, whether that's a different day, time or group.

Any feedback is really welcome, just reply here.

${SIGN_OFF}`,
      };
    case 'less_often':
      return {
        subject: `Checking in about ${player}`,
        body: `${hi}

Just a quick note to say hello. We've seen a little less of ${player} lately, so I wanted to check everything's OK and that the sessions still work for you.

If a different time or group would suit better, let me know and I'll see what I can do.

${SIGN_OFF}`,
      };
  }
}

/** mailto: link that opens a prefilled draft in your mail app. It doesn't send. */
export function draftMailto(p: CheckinPlayer): string {
  const { subject, body } = draftMessage(p);
  const to = p.contacts.map((c) => encodeURIComponent(c.email)).join(',');
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
