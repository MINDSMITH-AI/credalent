import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { BackLink } from './BackLink.tsx';
import { StatusPage } from './StatusPage.tsx';

export type NotFoundKind =
  'job' | 'pack' | 'candidate' | 'candidateDesk' | 'interview' | 'compare' | 'message' | 'supportRequest' | 'appeal';

/** "Not found · Credalent" for every in-app not-found, whatever the screen was (AIV-P1-495). */
export async function inAppNotFoundMetadata(): Promise<Metadata> {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('access.inApp.pageTitle') };
}

/** "No access · Credalent": the title of a page whose member is refused what it names (the 403 page shows). */
export async function noAccessMetadata(): Promise<Metadata> {
  return { title: (await getTranslations(defaultLocale, defaultTimeZone))('pageTitles.noAccess') };
}

/** `metadata`, or "No access" when deciding it ends in forbidden(): Next would title that 403 page "Not found". */
export async function orNoAccess(metadata: () => Promise<Metadata>): Promise<Metadata> {
  try {
    return await metadata();
  } catch (error) {
    if ((error as { digest?: unknown } | null)?.digest === 'NEXT_HTTP_ERROR_FALLBACK;403') return noAccessMetadata();
    throw error;
  }
}

/**
 * The not-found page inside /app (AIV-P1-495): the recruiter shell stays, the noun says what was not found, and one
 * link leads back to the parent list. `back` may hold `:jobId`, filled from the address that failed (a pack's or a comparison's job is only there). No id or name is echoed (AGENTS.md 1.2).
 */
export async function InAppNotFound({ kind, back }: { kind: NotFoundKind; back: string }) {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <StatusPage inShell code="404" title={t(`access.inApp.${kind}.title`)} body={t(`access.inApp.${kind}.body`)}>
      <BackLink href={back}>{t(`access.inApp.${kind}.back`)}</BackLink>
    </StatusPage>
  );
}
