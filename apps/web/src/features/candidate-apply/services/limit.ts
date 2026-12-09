import 'server-only';
import { headers } from 'next/headers';
import { windowLimiter } from '@/server/rateLimit';

// Anyone can create an account, so each address gets two budgets (AIV-P3-008): 10 sends and upload requests a minute, and
// 120 status steps a minute (an upload polls every 2 s while it is scanned).
const allowWrites = windowLimiter(10, 60_000);
const allowSteps = windowLimiter(120, 60_000);

/**
 * False once the caller's address spent its minute. Behind Azure Container Apps' ingress the last X-Forwarded-For entry
 * is the address the ingress saw; the earlier ones are the client's to write.
 * shortcut: without that ingress (an exposed `next start`), the header is the client's own and the limit can be dodged;
 * key on the socket address if the app is ever served without a trusted proxy.
 */
export async function applyAllowed(kind: 'write' | 'step' = 'step'): Promise<boolean> {
  const forwarded = (await headers()).get('x-forwarded-for');
  return (kind === 'write' ? allowWrites : allowSteps)(forwarded?.split(',').at(-1)?.trim() || 'unknown', Date.now());
}
