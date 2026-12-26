import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { MASTER_DATA_REQUESTS } from '@/features/ops/domain/secondPerson.ts';
import { platformOperator, waitingRequests } from '@/server/operator';

// AIV-P2-199 (ADR-029 point 6): the section's roles, checked here, above each page's loading state, so a role that may
// not open it gets a 403 and not a 200 with the refusal in its body. Each page still checks its own action.
const MASTER_DATA_KINDS: ReadonlySet<string> = new Set(MASTER_DATA_REQUESTS);

export default async function MasterDataLayout({ children }: { children: ReactNode }) {
  await platformOperator('master_data.view');
  // A save that waits for a second person is not live (AIV-P2-200): every master data page says so while one waits.
  const waiting = ((await waitingRequests()) ?? []).filter((r) => MASTER_DATA_KINDS.has(r.what)).length;
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  // Always in the page, empty while nothing waits: a status line that is already there is announced when it fills, and
  // the page below it keeps its place in the tree, so asking does not reset the form that asked (the import's result).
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
            {t('ops.secondPerson.masterData', { count: waiting })}{' '}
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
