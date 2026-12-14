'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import { useId } from 'react';
import Link from 'next/link';
import type { ApplicationLinks as Links } from '../domain/applicationLinks.ts';
import type { CopyLink } from '../domain/copyLink.ts';

/**
 * "Application links" (AIV-P3-018): the direct and the LinkedIn-tagged address of a published job, each with Copy, and
 * how to post it. Deviations: R-Intake's "Share one link" card draws one link, this shows two (direct and LinkedIn) with
 * the LinkedIn how-to and the listing link, as a panel under the cards (a later ticket may fold it into the card grid); on
 * the Rubric publish card it holds "View public listing", which the artboard puts beside Unpublish.
 */
export function ApplicationLinks({ links, copyLink }: { links: Links; copyLink: CopyLink }) {
  const t = useTranslations('applicationLinks');
  const { state, copy } = copyLink;
  const headingId = useId();
  const rows = [{ which: 'direct', url: links.direct } as const, { which: 'linkedin', url: links.linkedin } as const];
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-body font-bold">
        {t('title')}
      </h3>
      <ul className="flex flex-col gap-2">
        {rows.map(({ which, url }) => (
          <li key={which} className="flex flex-wrap items-center gap-2">
            <span className="min-w-28 text-meta text-text-2">{t(which)}</span>
            <code className="break-all text-meta">{url}</code>
            <Button variant="secondary" onClick={() => copy(which, url)}>
              {t(`copy.${which}`)}
            </Button>
          </li>
        ))}
      </ul>
      <output className="text-meta text-text-2">
        {state && (state.ok ? t('copied', { which: t(state.which) }) : t('copyFailed'))}
      </output>
      <p className="text-meta text-text-2">{t('help')}</p>
      <Link href={links.listing as Route} className={buttonClassName('secondary') + ' self-start'}>
        {t('viewListing')}
      </Link>
    </section>
  );
}
