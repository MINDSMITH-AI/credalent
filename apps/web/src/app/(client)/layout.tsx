import { defaultLocale, defaultTimeZone, getTranslations, intlConfig } from '@credalent/i18n';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RootIntl } from '@/features/shell/components/RootIntl.tsx';
import { shareMessages } from './shareMessages.ts';

// The client shortlist page (AIV-P2-013): never indexed, and its link (the token is in the path) is never sent on as a
// referrer.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('clientPack.pageTitle'), robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

export default async function ClientLayout({ children }: { children: ReactNode }) {
  const { messages, ...intl } = await intlConfig(defaultLocale, defaultTimeZone);
  return (
    <RootIntl {...intl} messages={shareMessages(messages)}>
      {children}
    </RootIntl>
  );
}
