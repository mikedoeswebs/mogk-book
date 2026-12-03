'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/require-user';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { SIGNALS, type Signal } from '@/lib/admin/checkins';
import { londonToday } from '@/lib/format';

const PATH = '/admin/players/check-ins';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function recordCheckinAction(formData: FormData) {
  await requireAdmin();
  const playerId = String(formData.get('player_id') ?? '');
  const signal = String(formData.get('signal') ?? '');
  const action = String(formData.get('action') ?? '');
  const actedAt = String(formData.get('acted_at') ?? '');
  const note = String(formData.get('note') ?? '').trim().slice(0, 500) || null;

  if (!UUID.test(playerId)) redirect(`${PATH}?error=Missing+player`);
  if (!SIGNALS.includes(signal as Signal)) redirect(`${PATH}?error=Unknown+signal`);
  if (action !== 'contacted' && action !== 'dismissed') redirect(`${PATH}?error=Unknown+action`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(actedAt) || actedAt > londonToday()) {
    redirect(`${PATH}?error=Pick+a+date+up+to+today`);
  }

  const supabase = createSupabaseAdminClient();
  const { error } = await supabase
    .from('checkin_actions')
    .insert({ player_id: playerId, signal, action, note, acted_at: actedAt });
  if (error) redirect(`${PATH}?error=${encodeURIComponent(error.message)}`);

  revalidatePath(PATH);
  revalidatePath('/admin');
  redirect(`${PATH}?success=${action === 'contacted' ? 'Marked+as+contacted' : 'Dismissed'}`);
}
