import 'server-only';
import { headers } from 'next/headers';
import { windowLimiter } from '@/server/rateLimit';

// The page is public, so each address gets a budget: page views, autosaves (one every 15 s) and actions, 60 a minute.
const allow = windowLimiter(60, 60_000);

/** False once the caller's address spent its minute; the last X-Forwarded-For entry is the one the ingress saw. */
export async function taskAllowed(): Promise<boolean> {
  const forwarded = (await headers()).get('x-forwarded-for');
  return allow(forwarded?.split(',').at(-1)?.trim() || 'unknown', Date.now());
}
