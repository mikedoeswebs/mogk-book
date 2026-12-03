import { sendEmail } from './client';
import { formatDate, formatTime, formatPence } from '@/lib/format';
import type { Booking, Session, Parent, Child } from '@/lib/db/types';
import { sessionGenderLabel } from '@/lib/booking/rules';
import { SIGNAL_LABEL, type Checkins } from '@/lib/admin/checkins';
import { draftMessage } from '@/lib/admin/checkin-drafts';

type EmailContext = {
  booking: Booking;
  session: Session;
  parent: Parent;
  child: Child;
};

async function send(to: string, subject: string, text: string, html: string) {
  await sendEmail({ to, subject, text, html });
}

function sessionLine(session: Session) {
  const group = [session.age_group, sessionGenderLabel(session)].filter(Boolean).join(', ');
  return `${formatDate(session.date)} at ${formatTime(session.start_time)}–${formatTime(session.end_time)} ${group ? ` (${group})` : ''}`;
}

const PAYMENT_METHOD_LABEL: Record<string, string> = {
  card: 'card',
  cash: 'cash',
  cheque: 'cheque',
  bank_transfer: 'bank transfer',
  free: 'free',
  credit: 'credit',
  other: 'other',
};

function paidLine(booking: Booking) {
  if (booking.is_free_trial) return 'Free trial';
  const parts = [];
  if (booking.amount_pence > 0) {
    const feeNote = booking.booking_fee_pence > 0
      ? ` (incl. ${formatPence(booking.booking_fee_pence)} booking fee)`
      : '';
    const methodNote = booking.payment_method && booking.payment_method !== 'card'
      ? ` by ${PAYMENT_METHOD_LABEL[booking.payment_method] ?? booking.payment_method}`
      : '';
    parts.push(`${formatPence(booking.amount_pence)}${feeNote}${methodNote}`);
  }
  if (booking.credit_applied_pence > 0) parts.push(`${formatPence(booking.credit_applied_pence)} credit`);
  if (parts.length === 0) {
    return booking.payment_method === 'free' ? 'Free' : 'Free';
  }
  return parts.join(' + ');
}

// ---------------- Bookings ----------------

export async function sendBookingConfirmation(ctx: EmailContext) {
  const { booking, session, parent, child } = ctx;
  const trial = booking.is_free_trial;
  const subject = `${trial ? 'Free trial' : 'Booking'} confirmed - ${formatDate(session.date)}`;
  const intro = trial
    ? `${child.name}'s free trial session is booked - there's nothing to pay.`
    : `Your booking for ${child.name} is confirmed.`;
  const policy = trial
    ? "If you can't make it, cancel at least 24 hours before the session and your free trial stays available to use on another session. Cancellations inside 24 hours use up the trial."
    : 'You can cancel up to 24 hours before the session for a full credit. Cancellations inside 24 hours are recorded for the coach but no credit applies.';
  const text = `Hi ${parent.name},

${intro}

${sessionLine(session)}
Paid: ${paidLine(booking)}

${policy}

Thanks,
Club MO/GK`;
  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>${escape(intro)}</p>
    <p><strong>${escape(sessionLine(session))}</strong><br>
    Paid: ${escape(paidLine(booking))}</p>
    <p>${escape(policy)}</p>
    <p>Thanks,<br>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

export async function sendBookingAwaitingApproval(ctx: EmailContext) {
  const { booking, session, parent, child } = ctx;
  const trial = booking.is_free_trial;
  const subject = `${trial ? 'Free trial' : 'Booking'} received - awaiting approval (${formatDate(session.date)})`;
  const intro = trial
    ? `We've received your free trial booking for ${child.name}.`
    : `We've received your booking for ${child.name} and your payment has gone through.`;
  const outcome = trial
    ? "If we can't accept the booking, your free trial stays available to use on another session."
    : "If we can't accept the booking, your payment will be refunded in full.";
  const text = `Hi ${parent.name},

${intro}

${sessionLine(session)}
Paid: ${paidLine(booking)}

Because this session starts within 24 hours, an admin needs to approve it before it's confirmed. We'll email you as soon as we've reviewed it. ${outcome}

Thanks,
Club MO/GK`;
  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>${escape(intro)}</p>
    <p><strong>${escape(sessionLine(session))}</strong><br>
    Paid: ${escape(paidLine(booking))}</p>
    <p>Because this session starts within 24 hours, an admin needs to approve it before it's confirmed. We'll email you as soon as we've reviewed it. ${escape(outcome)}</p>
    <p>Thanks,<br>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

export async function sendBookingApproved(ctx: EmailContext) {
  const { session, parent, child } = ctx;
  const subject = `Booking approved - ${formatDate(session.date)}`;
  const text = `Hi ${parent.name},

Your late booking for ${child.name} has been approved:

${sessionLine(session)}

See you there.

Club MO/GK`;
  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>Your late booking for <strong>${escape(child.name)}</strong> has been approved:</p>
    <p><strong>${escape(sessionLine(session))}</strong></p>
    <p>See you there.</p>
    <p>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

export async function sendBookingRejected(ctx: EmailContext & { reason?: string }) {
  const { booking, session, parent, child, reason } = ctx;
  if (booking.is_free_trial) {
    const subject = `Booking declined - ${formatDate(session.date)}`;
    const text = `Hi ${parent.name},

Unfortunately we couldn't accept your late free trial booking for ${child.name}:

${sessionLine(session)}

${reason ? `Reason: ${reason}\n\n` : ''}Your free trial is still available, so you can book another session for free. If you have questions, just reply to this email.

Club MO/GK`;
    const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>Unfortunately we couldn't accept your late free trial booking for <strong>${escape(child.name)}</strong>:</p>
    <p><strong>${escape(sessionLine(session))}</strong></p>
    ${reason ? `<p><strong>Reason:</strong> ${escape(reason)}</p>` : ''}
    <p>Your free trial is still available, so you can book another session for free. If you have questions, just reply to this email.</p>
    <p>Club MO/GK</p>
  `;
    await send(parent.email, subject, text, html);
    return;
  }

  const refundedPence = booking.amount_pence - booking.booking_fee_pence;
  const feeNote = booking.booking_fee_pence > 0
    ? ` The ${formatPence(booking.booking_fee_pence)} booking fee is non-refundable, as it covers card processing.`
    : '';
  const subject = `Booking declined - ${formatDate(session.date)} (refunded)`;
  const text = `Hi ${parent.name},

Unfortunately we couldn't accept your late booking for ${child.name}:

${sessionLine(session)}

${reason ? `Reason: ${reason}\n\n` : ''}A refund of ${formatPence(refundedPence)} has been issued and any credit applied has been returned.${feeNote} If you have questions, just reply to this email.

Club MO/GK`;
  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>Unfortunately we couldn't accept your late booking for <strong>${escape(child.name)}</strong>:</p>
    <p><strong>${escape(sessionLine(session))}</strong></p>
    ${reason ? `<p><strong>Reason:</strong> ${escape(reason)}</p>` : ''}
    <p>A refund of <strong>${escape(formatPence(refundedPence))}</strong> has been issued and any credit applied has been returned.${escape(feeNote)} If you have questions, just reply to this email.</p>
    <p>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

// ---------------- Cancellations ----------------

export async function sendCancellationCredit(ctx: EmailContext & { creditIssuedPence: number }) {
  const { session, parent, child, creditIssuedPence } = ctx;
  const subject = `Cancellation confirmed - ${formatDate(session.date)}`;
  const text = `Hi ${parent.name},

Your cancellation for ${child.name}'s session has been recorded:

${sessionLine(session)}

${formatPence(creditIssuedPence)} has been added to your credit balance and will be applied automatically to your next booking.

Club MO/GK`;
  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>Your cancellation for <strong>${escape(child.name)}</strong>'s session has been recorded:</p>
    <p><strong>${escape(sessionLine(session))}</strong></p>
    <p><strong>${escape(formatPence(creditIssuedPence))}</strong> has been added to your credit balance and will be applied automatically to your next booking.</p>
    <p>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

export async function sendCancellationFreeTrial(ctx: EmailContext & { trialKept: boolean }) {
  const { session, parent, child, trialKept } = ctx;
  const subject = `Cancellation confirmed - ${formatDate(session.date)}`;
  const outcome = trialKept
    ? 'Your free trial is still available, so you can book another session for free whenever suits.'
    : "As the session is within 24 hours, your free trial has been used. We've let the coach know.";
  const text = `Hi ${parent.name},

We've cancelled ${child.name}'s free trial session:

${sessionLine(session)}

${outcome}

Club MO/GK`;
  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>We've cancelled <strong>${escape(child.name)}</strong>'s free trial session:</p>
    <p><strong>${escape(sessionLine(session))}</strong></p>
    <p>${escape(outcome)}</p>
    <p>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

export async function sendCancellationNoRefund(ctx: EmailContext) {
  const { session, parent, child } = ctx;
  const subject = `Cancellation recorded - ${formatDate(session.date)}`;
  const text = `Hi ${parent.name},

We've recorded that ${child.name} won't be at:

${sessionLine(session)}

As the session is within 24 hours, no credit applies. We've let the coach know.

Club MO/GK`;
  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>We've recorded that <strong>${escape(child.name)}</strong> won't be at:</p>
    <p><strong>${escape(sessionLine(session))}</strong></p>
    <p>As the session is within 24 hours, no credit applies. We've let the coach know.</p>
    <p>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

export async function sendCancellationRefunded(ctx: EmailContext) {
  const { booking, session, parent, child } = ctx;
  const refundedPence = booking.amount_pence - booking.booking_fee_pence;
  const feeNote = booking.booking_fee_pence > 0
    ? ` The ${formatPence(booking.booking_fee_pence)} booking fee is non-refundable, as it covers card processing.`
    : '';
  const subject = `Cancellation refunded - ${formatDate(session.date)}`;
  const text = `Hi ${parent.name},

Your booking for ${child.name} has been cancelled and ${formatPence(refundedPence)} has been refunded to your card. Any credit applied has been returned to your balance.${feeNote}

${sessionLine(session)}

Club MO/GK`;
  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>Your booking for <strong>${escape(child.name)}</strong> has been cancelled and <strong>${escape(formatPence(refundedPence))}</strong> has been refunded to your card. Any credit applied has been returned to your balance.${escape(feeNote)}</p>
    <p><strong>${escape(sessionLine(session))}</strong></p>
    <p>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

// ---------------- Reminder ----------------

export async function sendReminder(ctx: EmailContext) {
  const { session, parent, child } = ctx;
  const subject = `Reminder - ${child.name}'s session tomorrow`;
  const text = `Hi ${parent.name},

A quick reminder that ${child.name} has a session tomorrow:

${sessionLine(session)}

See you there.

Club MO/GK`;
  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>A quick reminder that <strong>${escape(child.name)}</strong> has a session tomorrow:</p>
    <p><strong>${escape(sessionLine(session))}</strong></p>
    <p>See you there.</p>
    <p>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

// ---------------- "Book the next one" prompt ----------------

type UpcomingSessionPromptContext = {
  parent: Parent;
  sessions: Session[];
  siteUrl: string;
};

export async function sendUpcomingSessionPrompt(ctx: UpcomingSessionPromptContext) {
  const { parent, sessions, siteUrl } = ctx;
  if (sessions.length === 0) return;

  const subject =
    sessions.length === 1
      ? `Coming up: ${sessionLine(sessions[0])}`
      : `Coming up: ${sessions.length} sessions to book`;

  const lines = sessions.map(
    (s) => `• ${sessionLine(s)} - ${formatPence(s.price_pence)}`,
  );
  const htmlLines = sessions
    .map(
      (s) =>
        `<li><strong>${escape(sessionLine(s))}</strong> - ${escape(formatPence(s.price_pence))}</li>`,
    )
    .join('');

  const text = `Hi ${parent.name},

You came along to one of our sessions recently, so here's a heads-up about what's coming up next. Bookings need to be in at least 24 hours before the session starts to avoid going through the approval queue, so don't leave it too late.

${lines.join('\n')}

Book in at ${siteUrl}/sessions

You're getting this because you opted into reminder emails. Turn them off any time at ${siteUrl}/account.

Club MO/GK`;

  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>You came along to one of our sessions recently, so here&apos;s a heads-up about what&apos;s coming up next. Bookings need to be in at least 24 hours before the session starts to avoid going through the approval queue, so don&apos;t leave it too late.</p>
    <ul>${htmlLines}</ul>
    <p><a href="${siteUrl}/sessions">Book now &rarr;</a></p>
    <p style="font-size:12px;color:#666;margin-top:24px;">
      You&apos;re receiving this because you opted into our reminder emails.
      <a href="${siteUrl}/account">Click here</a> to opt out.
    </p>
    <p>Kind regards,<br>Mike, Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

// ---------------- Free trial follow-up ----------------

type TrialFollowUpContext = {
  parent: Parent;
  child: Pick<Child, 'name'>;
  /** Next few sessions in the same group, soonest first. May be empty. */
  sessions: Session[];
  siteUrl: string;
};

export async function sendTrialFollowUp(ctx: TrialFollowUpContext) {
  const { parent, child, sessions, siteUrl } = ctx;
  const subject = `Thanks for coming along, ${child.name}`;
  const intro = `Thanks for bringing ${child.name} to their free trial session yesterday. We hope they enjoyed it.`;
  const next = sessions.length > 0
    ? `If they'd like to keep going, here are the next sessions in the same group:`
    : `If they'd like to keep going, new sessions are added to the calendar regularly.`;
  const policy = 'Book at least 24 hours ahead and the place is confirmed straight away.';

  const lines = sessions.map((s) => `• ${sessionLine(s)} - ${formatPence(s.price_pence)}`);
  const htmlList = sessions.length > 0
    ? `<ul>${sessions
        .map((s) => `<li><strong>${escape(sessionLine(s))}</strong> - ${escape(formatPence(s.price_pence))}</li>`)
        .join('')}</ul>`
    : '';

  const text = `Hi ${parent.name},

${intro}

${next}
${lines.join('\n')}

${policy} Book at ${siteUrl}/sessions

You're getting this because you opted into reminder emails. Turn them off any time at ${siteUrl}/account.

Club MO/GK`;

  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>${escape(intro)}</p>
    <p>${escape(next)}</p>
    ${htmlList}
    <p>${escape(policy)} <a href="${siteUrl}/sessions">Book now &rarr;</a></p>
    <p style="font-size:12px;color:#666;margin-top:24px;">
      You&apos;re receiving this because you opted into our reminder emails.
      <a href="${siteUrl}/account">Click here</a> to opt out.
    </p>
    <p>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

// ---------------- Weekly digest ----------------

type WeeklyDigestContext = {
  parent: Parent;
  sessions: Session[];
  /** session id -> spots left; missing ids fall back to full capacity. */
  remainingBySession?: Map<string, number>;
  siteUrl: string;
};

export async function sendWeeklyDigest(ctx: WeeklyDigestContext) {
  const { parent, sessions, remainingBySession, siteUrl } = ctx;
  if (sessions.length === 0) return;

  const subject = `This week's coaching sessions - ${sessions.length} open`;

  const availability = (s: Session) => {
    const remaining = remainingBySession?.get(s.id) ?? s.capacity;
    if (remaining <= 0) return 'fully booked';
    return `${remaining} of ${s.capacity} spot${s.capacity === 1 ? '' : 's'} left`;
  };

  const lines = sessions.map((s) => {
    const price = formatPence(s.price_pence);
    return `• ${sessionLine(s)} - ${price} - ${availability(s)}`;
  });
  const htmlLines = sessions
    .map((s) => {
      const price = formatPence(s.price_pence);
      return `<li><strong>${escape(sessionLine(s))}</strong> - ${escape(price)} - ${escape(availability(s))}</li>`;
    })
    .join('');

  const text = `Hi ${parent.name},

Here is your reminder of next week's sessions. Please ensure you book at least 24 hours in advance in order to secore your spot.

${lines.join('\n')}

Book in at ${siteUrl}/sessions

You're getting this because you opted into weekly emails. Turn them off any time at ${siteUrl}/account.

Club MO/GK`;

  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>Here is your reminder of next week&apos;s sessions. Please ensure you book at least 24 hours in advance in order to secore your spot.</p>
    <ul>${htmlLines}</ul>
    <p><a href="${siteUrl}/sessions">Book now &rarr;</a></p>
    <p style="font-size:12px;color:#666;margin-top:24px;">
      You&apos;re receiving this reminder because you opted into our weekly reminder emails.
      <a href="${siteUrl}/account">Click here</a> to opt out.
    </p>
    <p>Kind regards,<br>Mike, Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

// ---------------- Admin notifications ----------------

type AdminNewRegistrationContext = {
  parent: Pick<Parent, 'name' | 'email' | 'phone'>;
  siteUrl: string;
};

function getAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
}

export async function sendAdminNewRegistration(ctx: AdminNewRegistrationContext) {
  const recipients = getAdminEmails();
  if (recipients.length === 0) {
    console.warn('[email] ADMIN_EMAILS not set - skipping new-registration notice');
    return;
  }

  const { parent, siteUrl } = ctx;
  const subject = `New parent registered: ${parent.name}`;
  const text = `${parent.name} has just registered.

Name:  ${parent.name}
Email: ${parent.email}
Phone: ${parent.phone ?? '(not provided)'}

View parents: ${siteUrl}/admin/parents

Club MO/GK`;
  const html = `
    <p><strong>${escape(parent.name)}</strong> has just registered.</p>
    <table cellpadding="4" style="border-collapse:collapse;">
      <tr><td><strong>Name</strong></td><td>${escape(parent.name)}</td></tr>
      <tr><td><strong>Email</strong></td><td>${escape(parent.email)}</td></tr>
      <tr><td><strong>Phone</strong></td><td>${escape(parent.phone ?? '(not provided)')}</td></tr>
    </table>
    <p><a href="${siteUrl}/admin/parents">View parents in admin</a></p>
  `;

  await Promise.all(recipients.map((to) => send(to, subject, text, html)));
}

// ---------------- Batch (bulk) bookings ----------------

type BatchItem = {
  booking: Booking;
  session: Session;
  child: Child | null;
};

type BatchContext = {
  parent: Parent;
  items: BatchItem[];
};

function renderBatchLines(items: BatchItem[]): { text: string; html: string } {
  const text = items
    .map((it) => {
      const who = it.child?.name ?? (it.booking.trialist_name ?? 'Trialist');
      return `• ${sessionLine(it.session)} - ${who} (${paidLine(it.booking)})`;
    })
    .join('\n');
  const html = items
    .map((it) => {
      const who = it.child?.name ?? (it.booking.trialist_name ?? 'Trialist');
      return `<li><strong>${escape(sessionLine(it.session))}</strong> - ${escape(who)} (${escape(paidLine(it.booking))})</li>`;
    })
    .join('');
  return { text, html: `<ul>${html}</ul>` };
}

export async function sendBookingsBatchConfirmation(ctx: BatchContext) {
  const { parent, items } = ctx;
  const count = items.length;
  const subject = `${count} booking${count === 1 ? '' : 's'} confirmed`;
  const rendered = renderBatchLines(items);

  const text = `Hi ${parent.name},

We've confirmed ${count} booking${count === 1 ? '' : 's'}:

${rendered.text}

You can cancel any of these up to 24 hours before the session for an account credit.

Thanks,
Club MO/GK`;
  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>We&apos;ve confirmed <strong>${count}</strong> booking${count === 1 ? '' : 's'}:</p>
    ${rendered.html}
    <p>You can cancel any of these up to 24 hours before the session for an account credit.</p>
    <p>Thanks,<br>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

export async function sendBookingsBatchAwaitingApproval(ctx: BatchContext) {
  const { parent, items } = ctx;
  const awaiting = items.filter((i) => i.booking.status === 'awaiting_approval');
  const confirmed = items.filter((i) => i.booking.status !== 'awaiting_approval');

  const subject = `Booking${items.length === 1 ? '' : 's'} received - some need approval`;

  const awaitingRendered = renderBatchLines(awaiting);
  const confirmedRendered = renderBatchLines(confirmed);

  const text = `Hi ${parent.name},

Thanks - we've received your bookings.

${confirmed.length > 0 ? `Confirmed:\n${confirmedRendered.text}\n\n` : ''}${awaiting.length > 0 ? `Awaiting approval (within 24 hours of the session):\n${awaitingRendered.text}\n\nWe'll email you once those are reviewed. If we can't accept any of them, you'll be refunded for those specific sessions.\n\n` : ''}Thanks,
Club MO/GK`;

  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>Thanks - we&apos;ve received your bookings.</p>
    ${confirmed.length > 0 ? `<p><strong>Confirmed:</strong></p>${confirmedRendered.html}` : ''}
    ${awaiting.length > 0 ? `<p><strong>Awaiting approval</strong> (within 24 hours of the session):</p>${awaitingRendered.html}
      <p>We&apos;ll email you once those are reviewed. If we can&apos;t accept any of them, you&apos;ll be refunded for those specific sessions.</p>` : ''}
    <p>Thanks,<br>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

// ---------------- Admin booking / cancellation / roster notices ----------------

type AdminBookingContext = {
  parent: Pick<Parent, 'name' | 'email'>;
  items: BatchItem[];
  siteUrl: string;
};

export async function sendAdminBookingNotification(ctx: AdminBookingContext) {
  const recipients = getAdminEmails();
  if (recipients.length === 0) {
    console.warn('[email] ADMIN_EMAILS not set - skipping booking notice');
    return;
  }

  const { parent, items, siteUrl } = ctx;
  const count = items.length;
  const anyAwaiting = items.some((i) => i.booking.status === 'awaiting_approval');
  const anyTrial = items.some((i) => i.booking.is_free_trial);
  const subject = `New booking${count === 1 ? '' : 's'}: ${parent.name}${anyTrial ? ' (free trial)' : ''}${anyAwaiting ? ' (needs approval)' : ''}`;
  const rendered = renderBatchLines(items);

  const text = `${parent.name} (${parent.email}) just booked ${count} session${count === 1 ? '' : 's'}:

${rendered.text}
${anyAwaiting ? '\nOne or more bookings were made within 24 hours of the session and need approval.\n' : ''}
View bookings: ${siteUrl}/admin/bookings

Club MO/GK`;
  const html = `
    <p><strong>${escape(parent.name)}</strong> (${escape(parent.email)}) just booked <strong>${count}</strong> session${count === 1 ? '' : 's'}:</p>
    ${rendered.html}
    ${anyAwaiting ? '<p>One or more bookings were made within 24 hours of the session and need approval.</p>' : ''}
    <p><a href="${siteUrl}/admin/bookings">View bookings in admin</a></p>
  `;

  await Promise.all(recipients.map((to) => send(to, subject, text, html)));
}

type AdminCancellationContext = {
  parent: Pick<Parent, 'name' | 'email'>;
  child: Child | null;
  session: Session;
  outcome: 'credit_issued' | 'no_refund_late' | 'refunded_pre_service' | null;
  creditIssuedPence?: number;
  isFreeTrial?: boolean;
  siteUrl: string;
};

export async function sendAdminCancellation(ctx: AdminCancellationContext) {
  const recipients = getAdminEmails();
  if (recipients.length === 0) {
    console.warn('[email] ADMIN_EMAILS not set - skipping cancellation notice');
    return;
  }

  const { parent, child, session, outcome, creditIssuedPence = 0, isFreeTrial = false, siteUrl } = ctx;
  const who = child?.name ?? 'a player';
  const outcomeLabel = isFreeTrial
    ? outcome === 'no_refund_late'
      ? 'Free trial - inside 24 hours, trial used'
      : 'Free trial - trial still available'
    : outcome === 'credit_issued'
      ? `Account credit issued: ${formatPence(creditIssuedPence)}`
      : outcome === 'refunded_pre_service'
        ? 'Refunded (booking was awaiting approval)'
        : outcome === 'no_refund_late'
          ? 'Inside 24 hours - no credit issued'
          : 'Cancelled';
  const subject = `Cancellation: ${who} - ${formatDate(session.date)}`;

  const text = `${parent.name} (${parent.email}) cancelled a booking.

Player:  ${who}
Session: ${sessionLine(session)}
Outcome: ${outcomeLabel}

View bookings: ${siteUrl}/admin/bookings

Club MO/GK`;
  const html = `
    <p><strong>${escape(parent.name)}</strong> (${escape(parent.email)}) cancelled a booking.</p>
    <table cellpadding="4" style="border-collapse:collapse;">
      <tr><td><strong>Player</strong></td><td>${escape(who)}</td></tr>
      <tr><td><strong>Session</strong></td><td>${escape(sessionLine(session))}</td></tr>
      <tr><td><strong>Outcome</strong></td><td>${escape(outcomeLabel)}</td></tr>
    </table>
    <p><a href="${siteUrl}/admin/bookings">View bookings in admin</a></p>
  `;

  await Promise.all(recipients.map((to) => send(to, subject, text, html)));
}

type RosterGroup = {
  ageGroup: string | null;
  players: string[];
};

type AdminSessionRosterContext = {
  date: string;
  startTime: string;
  endTime: string;
  groups: RosterGroup[];
  siteUrl: string;
};

export async function sendAdminSessionRoster(ctx: AdminSessionRosterContext) {
  const recipients = getAdminEmails();
  if (recipients.length === 0) {
    console.warn('[email] ADMIN_EMAILS not set - skipping session roster');
    return false;
  }

  const { date, startTime, endTime, groups, siteUrl } = ctx;
  const total = groups.reduce((n, g) => n + g.players.length, 0);
  const when = `${formatDate(date)} at ${formatTime(startTime)}–${formatTime(endTime)}`;
  const subject = `Roster ${formatTime(startTime)} - ${total} player${total === 1 ? '' : 's'}`;

  const textGroups = groups
    .map((g) => {
      const head = `${g.ageGroup ?? 'No group'} (${g.players.length}):`;
      const list = g.players.length
        ? g.players.map((p) => `  - ${p}`).join('\n')
        : '  (none)';
      return `${head}\n${list}`;
    })
    .join('\n\n');
  const htmlGroups = groups
    .map((g) => {
      const items = g.players.length
        ? g.players.map((p) => `<li>${escape(p)}</li>`).join('')
        : '<li><em>None yet</em></li>';
      return `<p><strong>${escape(g.ageGroup ?? 'No group')}</strong> (${g.players.length})</p><ul>${items}</ul>`;
    })
    .join('');

  const text = `Your session in about an hour: ${when}

${textGroups}

View sessions: ${siteUrl}/admin/sessions

Club MO/GK`;
  const html = `
    <p>Your session in about an hour: <strong>${escape(when)}</strong></p>
    ${htmlGroups}
    <p><a href="${siteUrl}/admin/sessions">View sessions in admin</a></p>
  `;

  await Promise.all(recipients.map((to) => send(to, subject, text, html)));
  return true;
}

// ---------------- Weekly check-ins digest (admin) ----------------
//
// Goes to ADMIN_EMAILS only. The drafts inside are for the admin to copy;
// nothing is ever sent to parents from here.

export async function sendAdminCheckinDigest(ctx: { checkins: Checkins; siteUrl: string }) {
  const recipients = getAdminEmails();
  const { checkins, siteUrl } = ctx;
  const { players, capacity } = checkins;
  if (recipients.length === 0) {
    console.warn('[email] ADMIN_EMAILS not set - skipping check-ins digest');
    return false;
  }
  if (players.length === 0 && capacity.length === 0) return false;

  const link = `${siteUrl}/admin/players/check-ins`;
  const subject = `Check-ins: ${players.length} player${players.length === 1 ? '' : 's'}${
    capacity.length ? `, ${capacity.length} session${capacity.length === 1 ? '' : 's'} near capacity` : ''
  }`;

  const contactLine = (c: Checkins['players'][number]['contacts'][number]) =>
    `${c.name}, ${c.email}${c.phone ? `, ${c.phone}` : ''}`;
  const capacityLine = (c: Checkins['capacity'][number]) =>
    `${formatDate(c.date)} ${formatTime(c.start_time)} ${c.group}: ${c.reason}`;

  const textPlayers = players
    .map((p) => {
      const draft = draftMessage(p);
      return [
        `${p.name}`,
        ...p.flags.map((f) => `  ${SIGNAL_LABEL[f.signal]}: ${f.reason}`),
        `  Last session: ${p.last_session ? formatDate(p.last_session) : 'none'}`,
        ...p.contacts.map((c) => `  Contact: ${contactLine(c)}`),
        `  Draft (${draft.subject}):`,
        draft.body.replace(/^/gm, '    '),
      ].join('\n');
    })
    .join('\n\n');

  const htmlPlayers = players
    .map((p) => {
      const draft = draftMessage(p);
      return `
        <h3 style="margin-bottom:4px;">${escape(p.name)}</h3>
        <ul style="margin-top:0;">${p.flags
          .map((f) => `<li><strong>${escape(SIGNAL_LABEL[f.signal])}.</strong> ${escape(f.reason)}</li>`)
          .join('')}</ul>
        <p>Last session: ${p.last_session ? escape(formatDate(p.last_session)) : 'none'}<br>
        ${p.contacts.map((c) => escape(contactLine(c))).join('<br>')}</p>
        <p><strong>Draft:</strong> ${escape(draft.subject)}</p>
        <pre style="white-space:pre-wrap;font-family:inherit;background:#f5f5f5;padding:8px;">${escape(draft.body)}</pre>
      `;
    })
    .join('');

  const text = `${capacity.length ? `Groups near capacity:\n${capacity.map((c) => `- ${capacityLine(c)}`).join('\n')}\n\n` : ''}${
    players.length ? `Players to check in with:\n\n${textPlayers}\n\n` : ''
  }Drafts only - nothing has been sent. Mark players contacted or dismissed at ${link}

Club MO/GK`;
  const html = `
    ${capacity.length ? `<h2>Groups near capacity</h2><ul>${capacity.map((c) => `<li>${escape(capacityLine(c))}</li>`).join('')}</ul>` : ''}
    ${players.length ? `<h2>Players to check in with</h2>${htmlPlayers}` : ''}
    <p>Drafts only - nothing has been sent. <a href="${link}">Mark players contacted or dismissed</a>.</p>
  `;

  await Promise.all(recipients.map((to) => send(to, subject, text, html)));
  return true;
}

// ---------------- Waiting list ----------------

type WaitlistSpaceContext = {
  session: Session;
  parent: Pick<Parent, 'name' | 'email'>;
  child: Pick<Child, 'name'>;
  needsApproval: boolean;
  siteUrl: string;
};

export async function sendWaitlistSpaceAvailable(ctx: WaitlistSpaceContext) {
  const { session, parent, child, needsApproval, siteUrl } = ctx;
  const link = `${siteUrl}/sessions/${session.id}`;
  const approvalNote = needsApproval
    ? ' As the session starts within 24 hours, the booking will need admin approval once paid.'
    : '';
  const subject = `A space has opened up - ${formatDate(session.date)}`;
  const text = `Hi ${parent.name},

Good news - a space has opened up on a session ${child.name} is on the waiting list for:

${sessionLine(session)}

Spaces go to whoever books first, and everyone on the waiting list has been told, so book soon if you'd like it.${approvalNote}

Book now: ${link}

Club MO/GK`;
  const html = `
    <p>Hi ${escape(parent.name)},</p>
    <p>Good news - a space has opened up on a session <strong>${escape(child.name)}</strong> is on the waiting list for:</p>
    <p><strong>${escape(sessionLine(session))}</strong></p>
    <p>Spaces go to whoever books first, and everyone on the waiting list has been told, so book soon if you'd like it.${escape(approvalNote)}</p>
    <p><a href="${link}">Book now</a></p>
    <p>Club MO/GK</p>
  `;
  await send(parent.email, subject, text, html);
}

type AdminWaitlistJoinContext = {
  session: Session;
  parent: Pick<Parent, 'name' | 'email'>;
  child: Pick<Child, 'name'>;
  waitingCount: number;
  siteUrl: string;
};

export async function sendAdminWaitlistJoin(ctx: AdminWaitlistJoinContext) {
  const recipients = getAdminEmails();
  if (recipients.length === 0) {
    console.warn('[email] ADMIN_EMAILS not set - skipping waiting list notice');
    return;
  }

  const { session, parent, child, waitingCount, siteUrl } = ctx;
  const link = `${siteUrl}/admin/sessions/${session.id}/edit`;
  const subject = `Waiting list: ${child.name} - ${formatDate(session.date)}`;
  const text = `${parent.name} (${parent.email}) added ${child.name} to the waiting list.

Session: ${sessionLine(session)}
Now waiting: ${waitingCount}

View session: ${link}

Club MO/GK`;
  const html = `
    <p><strong>${escape(parent.name)}</strong> (${escape(parent.email)}) added <strong>${escape(child.name)}</strong> to the waiting list.</p>
    <table cellpadding="4" style="border-collapse:collapse;">
      <tr><td><strong>Session</strong></td><td>${escape(sessionLine(session))}</td></tr>
      <tr><td><strong>Now waiting</strong></td><td>${waitingCount}</td></tr>
    </table>
    <p><a href="${link}">View session in admin</a></p>
  `;

  await Promise.all(recipients.map((to) => send(to, subject, text, html)));
}

function escape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
