import { defaultLocale, defaultTimeZone, getTranslations } from '@credalent/i18n';
import type { Metadata } from 'next';
import { candidateSite } from '@/server/flags';
import { CvCheckView } from './CvCheckView.tsx';

export async function generateMetadata(): Promise<Metadata> {
  candidateSite();
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('cvCheck.title'), description: t('cvCheck.intro') };
}

// Public: no account and no session (AIV-P3-010).
export default function CvCheckPage() {
  candidateSite();
  return <CvCheckView />;
}
