'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ApplicationLinks } from '../domain/applicationLinks.ts';
import type { CopyLink } from '../domain/copyLink.ts';

/**
 * The job header's copy-link control (AIV-P1-551): the public apply page's address, where a candidate registers or
 * uploads a CV, ready to paste into LinkedIn or anywhere else. Two buttons, the direct and the LinkedIn-tagged link
 * (the tag only labels the source in the Inbox; it never reaches scoring). A job that is not published has no page yet,
 * so the control says how to get one. Deviation: no artboard draws it.
 */
export function CopyApplyLink({
  links,
  copyLink: { state, copy },
  publishHref,
}: {
  links: ApplicationLinks | null;
  copyLink: CopyLink;
  publishHref: string;
}) {
  const t = useTranslations('applicationLinks');
  if (!links)
    return (
      <Link href={publishHref as Route} className={buttonClassName('secondary', 'wrap')}>
        {t('publishFirst')}
      </Link>
    );
  return (
    <>
      <Button variant="secondary" onClick={() => copy('direct', links.direct)}>
        {t('copyApply')}
      </Button>
      <Button variant="secondary" onClick={() => copy('linkedin', links.linkedin)}>
        {t('copy.linkedin')}
      </Button>
      <output className="sr-only">
        {state && (state.ok ? t('copied', { which: t(state.which) }) : t('copyFailed'))}
      </output>
    </>
  );
}
