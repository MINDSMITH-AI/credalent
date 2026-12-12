'use client';

import { useTranslations } from '@credalent/i18n/react';
import { useEffect, useRef } from 'react';
import { Button, PreviewBanner, SuccessBanner } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { FirstPassView } from '../domain/firstPass.ts';

// AIV-P1-333: "Run first pass on N" (no artboard draws it; the Inbox artboard assumes every first pass ran). The one
// primary action of the Inbox while anyone waits for a first pass, above the views; its preview is the shared inline
// PreviewBanner listing everyone it runs for, as the bulk bar's; with everyone done, a line links to the ranking.

export function InboxFirstPass({ firstPass }: { firstPass: FirstPassView }) {
  const t = useTranslations('inbox.firstPassRun');
  const tConfirm = useTranslations('mcp.confirm');
  const { people, preview, done, refused } = firstPass;
  const run = useRef<HTMLButtonElement>(null);
  // After a refused run the preview is gone: focus returns to the button that opens it again (WCAG 2.4.3).
  useEffect(() => {
    if (refused) run.current?.focus();
  }, [refused]);
  return (
    <>
      <SuccessBanner>{done !== null && t('done', { count: done })}</SuccessBanner>
      {refused && (
        <p role="alert" className="text-body text-text">
          {t('refused')}
        </p>
      )}
      {people.length > 0 && (
        <div>
          <Button ref={run} variant="primary" aria-expanded={preview !== null} onClick={firstPass.onPreview}>
            {t('run', { count: people.length })}
          </Button>
        </div>
      )}
      {preview && (
        <PreviewBanner
          key={firstPass.opened}
          level={2}
          title={t('preview', { count: preview.length })}
          consequence={tConfirm('nothingChanges')}
          confirmLabel={t('confirm', { count: preview.length })}
          pendingLabel={t('pending')}
          cancelLabel={t('cancel')}
          errorMessage={t('failed')}
          onConfirm={firstPass.onConfirm}
          onCancel={firstPass.onCancel}
        >
          <ul className="flex flex-col divide-y divide-border">
            {preview.map((person) => (
              <li key={person.id} className="py-2 font-semibold">
                {person.name ?? t('unnamed')}
              </li>
            ))}
          </ul>
        </PreviewBanner>
      )}
      {firstPass.everyoneDone && (
        <p className="text-body">
          {t('everyoneDone')} {/* jobPageHref builds the path from an opaque id, which typed routes cannot check. */}
          <Link href={firstPass.everyoneDone.href as Route} className="font-semibold underline underline-offset-2">
            {t(firstPass.everyoneDone.several ? 'openCandidates' : 'openRanking')}
          </Link>
        </p>
      )}
    </>
  );
}
