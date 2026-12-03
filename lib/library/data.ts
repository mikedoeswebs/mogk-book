import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { unstable_cache } from 'next/cache';
import type { RawLibrary } from './summary';

const LIBRARY_URL = 'https://hipehmnhzlelhafaeidc.supabase.co';

/**
 * The practice library lives in its own Supabase project. Every table has RLS
 * with no public policies, so this uses its service key, which also means
 * nothing stops a write except us: only ever call .select() on this client.
 */
function libraryClient() {
  const key = process.env.LIBRARY_SUPABASE_SERVICE_KEY;
  if (!key) throw new Error('LIBRARY_SUPABASE_SERVICE_KEY is not set');
  return createClient(LIBRARY_URL, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function fetchLibrary(): Promise<RawLibrary> {
  const db = libraryClient();
  const [topics, queue, coverage, practices, sessions] = await Promise.all([
    db.from('topics').select('id, name, is_thread, sort_order'),
    db.from('topic_queue').select('topic_id, name, times_covered, last_covered, next_stage'),
    db.from('technique_coverage').select(
      'technique_id, technique, topic_id, live_practices, times_trained, last_trained, weeks_since_trained',
    ),
    db.from('practice_overview').select(
      'id, title, primary_topic, status, group_type, nature, is_house, house_name, uses, last_used',
    ),
    db.from('sessions').select('session_date, legacy'),
  ]);
  for (const r of [topics, queue, coverage, practices, sessions]) {
    if (r.error) throw new Error(`Practice library query failed: ${r.error.message}`);
  }
  return {
    topics: topics.data!,
    queue: queue.data!,
    coverage: coverage.data!,
    practices: practices.data as RawLibrary['practices'],
    sessions: sessions.data!,
  };
}

// The library changes a few times a week at most, so six hours is plenty.
// revalidateTag('library') forces a refresh if that ever matters.
export const getLibrary = unstable_cache(fetchLibrary, ['practice-library'], {
  revalidate: 6 * 60 * 60,
  tags: ['library'],
});
