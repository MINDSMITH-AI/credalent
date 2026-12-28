import 'server-only';
import { headers } from 'next/headers';
import { windowLimiter } from '@/server/rateLimit';
import { addressOf } from '@/server/client';

// The delete-data page is public, so each address gets a budget: 30 page views and requests a minute (AIV-P2-090).
const allow = windowLimiter(30, 60_000);

/** False once the caller's address spent its minute. */
export async function deleteDataAllowed(): Promise<boolean> {
  return allow(addressOf(await headers()), Date.now());
}
