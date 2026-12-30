import { defaultLocale, defaultTimeZone, getTranslations, intlConfig } from '@credalent/i18n';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { RootIntl } from '@/features/shell/components/RootIntl.tsx';

// The candidate's pages opened by a link (the upload portal, AIV-P1-041, and others since): never indexed, and the link,
// whose token is in the path, is never sent on as a referrer.
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  return { title: t('portal.pageTitle'), robots: { index: false, follow: false }, referrer: 'no-referrer' };
}

// Only the strings the portal reads cross to the browser: a public page carries none of the product's other copy.
export default async function PortalLayout({ children }: { children: ReactNode }) {
  const { messages, ...intl } = await intlConfig(defaultLocale, defaultTimeZone);
  const {
    portal,
    files,
    shell,
    deleteData,
    pickTime,
    jobInvite,
    interviewJoin,
    liveTaskPage,
    branding,
    access,
    applicationFacts,
    candidate,
    evidenceRequests,
  } = messages;
  return (
    <RootIntl
      {...intl}
      messages={{
        errors: messages.errors,
        // "Leave without saving?" on the upload page (AIV-P1-777).
        forms: { leave: messages.forms.leave },
        portal,
        files,
        deleteData,
        pickTime,
        jobInvite,
        interviewJoin,
        liveTaskPage,
        shell: { wordmark: shell.wordmark },
        // A link that closes mid-visit says what the 404 page says (JoinClosed).
        access: { linkTitle: access.linkTitle, linkBody: access.linkBody },
        // The workspace's header on the upload page (AIV-P2-079): its logo's name and "powered by Credalent".
        branding: { logo: { alt: branding.logo.alt }, preview: { poweredBy: branding.preview.poweredBy } },
        // The request form's "Practical facts" block (AIV-P2-163): its field labels and why each is asked.
        applicationFacts,
        candidate: { details: candidate.details },
        // What an item is asked to be shown with (AIV-P1-561).
        evidenceRequests: { asksFor: evidenceRequests.asksFor },
      }}
    >
      {children}
    </RootIntl>
  );
}
