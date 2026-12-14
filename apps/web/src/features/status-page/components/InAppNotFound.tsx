import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { buttonClassName } from '@credalent/ui';
import type { Metadata } from 'next';
import { StatusPage } from './StatusPage.tsx';

export type NotFoundKind = 'job' | 'pack' | 'candidate' | 'interview' | 'compare';

/** "Not found · Credalent" for every in-app not-found, whatever the screen was (AIV-P1-495). */
export async function inAppNotFoundMetadata(): Promise<Metadata> {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('access.inApp.pageTitle') };
}

/**
 * The not-found page inside /app (AIV-P1-495): the recruiter shell stays, the noun says what was not found, and one
 * link leads back to the parent list. `back` may be relative to the address that failed (a pack's or a comparison's job
 * is only in that address). No id or name is echoed (AGENTS.md 1.2).
 */
export async function InAppNotFound({ kind, back }: { kind: NotFoundKind; back: string }) {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <StatusPage inShell code="404" title={t(`access.inApp.${kind}.title`)} body={t(`access.inApp.${kind}.body`)}>
      {/* A plain anchor: a relative `back` resolves against the address that failed, which client routing would not. */}
      <a href={back} className={buttonClassName('primary')}>
        {t(`access.inApp.${kind}.back`)}
      </a>
    </StatusPage>
  );
}
