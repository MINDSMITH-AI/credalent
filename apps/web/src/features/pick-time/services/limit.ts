import 'server-only';
import { headers } from 'next/headers';
import { windowLimiter } from '@/server/rateLimit';
import { addressOf } from '@/server/client';

// The page is public, so each address gets a budget: 30 page views and bookings a minute (AIV-P1-312).
const allow = windowLimiter(30, 60_000);

/** False once the caller's address spent its minute. */
export async function pickAllowed(): Promise<boolean> {
  return allow(addressOf(await headers()), Date.now());
}
