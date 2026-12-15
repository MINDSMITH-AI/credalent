import 'server-only';
import { headers } from 'next/headers';
import { windowLimiter } from '@/server/rateLimit';

// Anyone can ask whether an address has an account (AIV-P1-531), so each caller address gets 10 asks a minute.
const allowChecks = windowLimiter(10, 60_000);

/**
 * False once the caller's address spent its minute. The last X-Forwarded-For entry is the address Azure Container Apps'
 * ingress saw; the earlier ones are the client's to write.
 * shortcut: without that ingress the header is the client's own and the limit can be dodged; key on the socket address
 * if the app is ever served without a trusted proxy.
 */
export async function emailCheckAllowed(): Promise<boolean> {
  const forwarded = (await headers()).get('x-forwarded-for');
  return allowChecks(forwarded?.split(',').at(-1)?.trim() || 'unknown', Date.now());
}
