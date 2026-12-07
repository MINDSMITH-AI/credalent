import { headers } from 'next/headers';
import { windowLimiter } from '@/server/rateLimit';

// The apply form is public, so each address gets two budgets (AIV-P3-008): 10 sends and upload requests a minute, and
// 120 status steps a minute (an upload polls every 2 s while it is scanned).
const allowWrites = windowLimiter(10, 60_000);
const allowSteps = windowLimiter(120, 60_000);

/**
 * False once the caller's address spent its minute. Behind Azure Container Apps' ingress the last X-Forwarded-For entry
 * is the address the ingress saw; the earlier ones are the client's to write.
 */
export async function applyAllowed(kind: 'write' | 'step' = 'step'): Promise<boolean> {
  const forwarded = (await headers()).get('x-forwarded-for');
  return (kind === 'write' ? allowWrites : allowSteps)(forwarded?.split(',').at(-1)?.trim() || 'unknown', Date.now());
}

// A guest can type anyone's address, so one address gets at most 3 confirmations an hour, whoever sends them (AIV-P3-009).
const allowConfirmations = windowLimiter(3, 3_600_000);

/** False once this address had its confirmations for the hour; the application itself is never refused for it. */
export const confirmationAllowed = (email: string): boolean =>
  allowConfirmations(email.trim().toLowerCase(), Date.now());
