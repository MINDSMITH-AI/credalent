import 'server-only';
import { headers } from 'next/headers';
import { windowLimiter } from '@/server/rateLimit';
import { addressOf } from '@/server/client';

// The page is public, so each address gets a budget: page views, autosaves (one every 15 s) and actions, 60 a minute.
const allow = windowLimiter(60, 60_000);

/** False once the caller's address spent its minute. */
export async function taskAllowed(): Promise<boolean> {
  return allow(addressOf(await headers()), Date.now());
}
