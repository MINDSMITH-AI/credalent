// The page a person came from, held in this tab's memory only (never browser storage) until they ask for help, and
// the last crash's reference.
import { lastError, rememberError } from '@/features/status-page/domain/lastError.ts';
import { pagePath } from '../domain/page.ts';

let page: string | null = null;

export function rememberPage(path: string): void {
  page = pagePath(path) ?? page;
}

export function cameFrom(): { page: string | null; errorReference: string | null } {
  // After a full load there is nothing remembered: the referrer, when it is our own page, says it.
  const referrer = URL.parse(document.referrer);
  const referred = referrer?.origin === window.location.origin ? pagePath(referrer.pathname) : null;
  return { page: page ?? referred, errorReference: lastError() };
}

/** The crash was reported with a request, so the next one does not carry it. */
export const forgetError = () => rememberError(null);
