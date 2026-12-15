import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import { PageHeader } from '@credalent/ui';
import type { Metadata } from 'next';
import { candidateSite } from '@/server/flags';

// Where "Delete my account and data" lands, signed out (AIV-P3-014). Public: it says nothing about whose account it was.
// No artboard draws it; it is the CDash page header alone.
export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('candidate.deleteAccount.deletedTitle'), robots: { index: false, follow: false } };
}

export default async function AccountDeletedPage() {
  candidateSite();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return (
    <PageHeader title={t('candidate.deleteAccount.deletedTitle')} description={t('candidate.deleteAccount.deleted')} />
  );
}
