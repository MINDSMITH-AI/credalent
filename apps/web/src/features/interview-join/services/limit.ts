import 'server-only';
import { headers } from 'next/headers';
import { windowLimiter } from '@/server/rateLimit';
import { addressOf } from '@/server/client';

// The page is public, so each address gets a budget: 30 page views and ticks a minute (AIV-P1-199).
const allow = windowLimiter(30, 60_000);

/** False once the caller's address spent its minute. */
export async function joinAllowed(): Promise<boolean> {
  return allow(addressOf(await headers()), Date.now());
}
