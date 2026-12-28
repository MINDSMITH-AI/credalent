import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { MESSAGE_REQUESTS } from '@/features/ops/domain/secondPerson.ts';
import { platformOperator, waitingRequests } from '@/server/operator';

const MESSAGE_KINDS: ReadonlySet<string> = new Set(MESSAGE_REQUESTS);

// The section's roles (ADR-029 point 6), checked above each page's loading state; each page checks again.
export default async function NotificationsLayout({ children }: { children: ReactNode }) {
  await platformOperator('news.write');
  // A message to more than 500 people is not stored or sent while it waits for a second person (AIV-P2-226): every
  // page here says so, as the master data pages do. Always in the page, so it is announced when it fills.
  const waiting = ((await waitingRequests()) ?? []).filter((r) => MESSAGE_KINDS.has(r.what)).length;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <>
      <output
        className={
          waiting > 0
            ? 'mb-4 block rounded-control border border-border bg-surface-subtle p-3 text-body text-text'
            : 'sr-only'
        }
      >
        {waiting > 0 && (
          <>
            {t('ops.secondPerson.messages', { count: waiting })}{' '}
            <Link href="/ops" className="underline underline-offset-2">
              {t('ops.secondPerson.see')}
            </Link>
          </>
        )}
      </output>
      {children}
    </>
  );
}
