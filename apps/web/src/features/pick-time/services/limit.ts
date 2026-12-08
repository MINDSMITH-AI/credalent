import 'server-only';
import { headers } from 'next/headers';
import { windowLimiter } from '@/server/rateLimit';

// The page is public, so each address gets a budget: 30 page views and bookings a minute (AIV-P1-312).
const allow = windowLimiter(30, 60_000);

/** False once the caller's address spent its minute; the last X-Forwarded-For entry is the one the ingress saw. */
export async function pickAllowed(): Promise<boolean> {
  const forwarded = (await headers()).get('x-forwarded-for');
  return allow(forwarded?.split(',').at(-1)?.trim() || 'unknown', Date.now());
}
