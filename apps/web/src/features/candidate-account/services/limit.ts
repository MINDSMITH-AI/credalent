import 'server-only';
import { headers } from 'next/headers';
import { addressOf } from '@/server/client';
import { windowLimiter } from '@/server/rateLimit';

// AIV-P5-061: each request sends an email, so an account gets a few of each kind an hour; the identity-check page is
// public, so each address gets a budget, as the delete-data page does.
const requests = windowLimiter(3, 60 * 60_000);
const links = windowLimiter(30, 60_000);

export const dataRequestAllowed = (accountId: string, kind: string): boolean =>
  requests(`${accountId}:${kind}`, Date.now());

export async function identityLinkAllowed(): Promise<boolean> {
  return links(addressOf(await headers()), Date.now());
}
