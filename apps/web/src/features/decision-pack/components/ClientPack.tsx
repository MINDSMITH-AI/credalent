'use client';

import { useTranslations } from '@credalent/i18n/react';
import { PageContainer, PageHeader } from '@credalent/ui';
import { clientPageOf, type ClientBrand } from '../domain/client.ts';
import type { ClientChoicesView, ClientView, ShareDates } from '../domain/pack.ts';
import { ClientPage } from './ClientPage.tsx';

/**
 * The client's shortlist page at /share/[token] (AIV-P2-013, AIV-P2-014): the agency's report (ClientPage.tsx, AIV-P1-551,
 * which lists its deviations) from the view stored with the link. On a decided pack (AIV-P1-218) the same report shows
 * the recorded decisions, with no feedback to give and nothing to send.
 */
export function ClientPack({
  view,
  share,
  choices,
  decided,
  logoSrc = null,
  brand,
}: {
  view: ClientView;
  /** The workspace logo, served through the link (AIV-P1-291); null shows the initials. */
  logoSrc?: string | null;
  share: ShareDates;
  choices: ClientChoicesView;
  /** The pack's decisions are recorded now: review only (AIV-P1-218). */
  decided: boolean;
  /** The agency's brand colour, read live in the link's workspace (AIV-P1-551). */
  brand: ClientBrand;
}) {
  return (
    <ClientPage
      page={clientPageOf(view)}
      choices={choices}
      logoSrc={logoSrc}
      brand={brand}
      share={share}
      decided={decided}
    />
  );
}

/** Too many tries from one address: no candidate data. A dead link is the 404 page (AIV-P1-346). */
export function ClientLinkLimited() {
  const t = useTranslations('clientPack');
  return (
    <PageContainer as="main" id="content" tabIndex={-1}>
      <PageHeader title={t('pageTitle')} description={t('limited')} />
    </PageContainer>
  );
}

/** The workspace's plan no longer has this page (AIV-P5-043): no candidate summary, name or score. */
export function ClientLinkLocked() {
  const t = useTranslations('featureLock');
  return (
    <PageContainer as="main" id="content" tabIndex={-1}>
      <PageHeader title={t('clientTitle')} description={t('clientBody')} />
    </PageContainer>
  );
}
