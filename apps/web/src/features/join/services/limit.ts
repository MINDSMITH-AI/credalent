import 'server-only';
import { headers } from 'next/headers';
import { windowLimiter } from '@/server/rateLimit';

// The invitation page is public and looks a token up, so each address gets 30 views a minute (AIV-P2-217).
const allow = windowLimiter(30, 60_000);

/**
 * False once the caller's address spent its minute; the last X-Forwarded-For entry is the one the ingress saw.
 * shortcut: the limit is per replica and in memory (rateLimit.ts); move it to the edge with the WAF.
 */
export async function inviteAllowed(): Promise<boolean> {
  const forwarded = (await headers()).get('x-forwarded-for');
  return allow(forwarded?.split(',').at(-1)?.trim() || 'unknown', Date.now());
}
