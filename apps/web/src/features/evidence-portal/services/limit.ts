import 'server-only';
import { headers } from 'next/headers';
import { windowLimiter } from '@/server/rateLimit';
import { addressOf } from '@/server/client';

// The portal is public, so each address gets a budget: 60 saves, upload steps and other calls a minute (AIV-P1-041),
// and 60 page views on their own (AIV-P1-777): a save renders the page again while file scans poll, and one shared
// budget could answer it "Too many tries" and drop what she had not saved. So one address may now make 120 a minute.
const allow = windowLimiter(60, 60_000);
const allowPage = windowLimiter(60, 60_000);

/**
 * False once the caller's address spent its minute. Behind Azure Container Apps' ingress the last X-Forwarded-For entry
 * is the address the ingress saw; the earlier ones are the client's to write.
 */
export async function portalAllowed(): Promise<boolean> {
  return allow(addressOf(await headers()), Date.now());
}

/** The same for opening the upload page itself; only `loadPortal` asks. */
export async function portalPageAllowed(): Promise<boolean> {
  return allowPage(addressOf(await headers()), Date.now());
}
