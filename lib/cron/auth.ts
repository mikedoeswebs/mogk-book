import { NextResponse, type NextRequest } from 'next/server';

/**
 * Checks the cron bearer token. Fails closed: if CRON_SECRET is missing
 * outside local dev, every request is refused rather than let through, so a
 * dropped env var can't open the mass-email routes to the internet.
 * Returns a 401 response to send back, or null when the caller may proceed.
 */
export function cronUnauthorized(request: NextRequest): NextResponse | null {
  const expected = process.env.CRON_SECRET;
  if (!expected) {
    if (process.env.NODE_ENV === 'development') return null;
    console.error('[cron] CRON_SECRET is not set - refusing request');
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (request.headers.get('authorization') !== `Bearer ${expected}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  return null;
}
