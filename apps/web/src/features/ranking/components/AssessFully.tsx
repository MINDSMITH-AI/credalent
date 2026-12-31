'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, PreviewConfirmCard, SuccessBanner } from '@credalent/ui';
import { useEffect, useRef } from 'react';
import type { AssessFullyView, AssessTarget } from '../domain/assessFully.ts';
import { labelName, type CandidateRow } from '../domain/ranking.ts';

// AIV-P2-161: "Assess fully" on the ranking and a profile (no artboard draws it). The shared PreviewConfirmCard dialog
// lists who is assessed; nothing changes until a person confirms (AGENTS.md 1.5).

/**
 * The open preview and what the last confirm did. `askOwn` (AIV-P2-163): when the preview opened for an evidence
 * request, the recruiter may instead ask only her own questions and practical facts, which score nothing.
 */
export function AssessPreview({
  view,
  askOwn,
  themHref,
}: {
  view: AssessFullyView;
  askOwn?: () => void;
  /** Where the people just moved are on the page (AIV-P1-782); left out on a profile, which is the person. */
  themHref?: string;
}) {
  const t = useTranslations('ranking.assess');
  const tRank = useTranslations('ranking');
  const tConfirm = useTranslations('mcp.confirm');
  const { preview, done, refused } = view;
  const alert = useRef<HTMLParagraphElement>(null);
  // After a refused run the preview is gone: focus moves to why (WCAG 2.4.3).
  useEffect(() => {
    if (refused) alert.current?.focus();
  }, [refused]);
  return (
    <>
      <SuccessBanner>
        {done !== null && (
          <>
            {t('done', { count: done })}
            {themHref && (
              <>
                {' '}
                <a href={themHref} className="underline underline-offset-3">
                  {t('seeThem')}
                </a>
              </>
            )}
          </>
        )}
      </SuccessBanner>
      {refused && (
        <p ref={alert} tabIndex={-1} role="alert" className="text-body text-text">
          {t('refused')}
        </p>
      )}
      {preview && (
        <PreviewConfirmCard
          open
          onOpenChange={() => {}}
          closeLabel={tRank('close')}
          title={t('preview', { count: preview.targets.length })}
          consequence={tConfirm('nothingChanges')}
          confirmLabel={t('confirm')}
          pendingLabel={t('pending')}
          cancelLabel={t('cancel')}
          errorMessage={t('failed')}
          onConfirm={view.onConfirm}
          onCancel={view.onCancel}
          secondaryAction={
            preview.why === 'request' &&
            askOwn && (
              <Button onClick={askOwn} className="self-start">
                {t('askOwn')}
              </Button>
            )
          }
        >
          {preview.why && (
            <p className="font-bold">{t(preview.why, { name: preview.targets[0]?.name ?? tRank('unnamed') })}</p>
          )}
          {preview.why === 'request' && askOwn && <p className="text-text-2">{t('askOwnHint')}</p>}
          <ul className="flex flex-col divide-y divide-border">
            {preview.targets.map((person) => (
              <li key={person.candidateId} className="py-2 font-bold">
                {person.name ?? tRank('unnamed')}
              </li>
            ))}
          </ul>
        </PreviewConfirmCard>
      )}
    </>
  );
}

/** One not-assessed row's button; once confirmed the row says so instead. */
export function AssessRow({ row, view }: { row: CandidateRow; view: AssessFullyView }) {
  const t = useTranslations('ranking.assess');
  const tRank = useTranslations('ranking');
  const result = useRef<HTMLOutputElement>(null);
  const target = row.assess;
  const queued = target ? view.queued.has(target.candidateId) : false;
  // The button is gone once queued: focus moves to the result, which is announced as it is filled (WCAG 2.4.3, 4.1.3).
  useEffect(() => {
    if (queued) result.current?.focus();
  }, [queued]);
  if (!target) return null;
  const name = labelName(row, tRank('unnamed'), tRank('nameNotReadFile', { file: row.fileName ?? '' }));
  return (
    <>
      <output ref={result} tabIndex={-1} className="basis-full text-meta text-text-2">
        {queued ? t('queued') : ''}
      </output>
      {!queued && (
        <Button
          size="compact"
          aria-haspopup="dialog"
          aria-label={t('runFor', { name })}
          onClick={() => view.onOpen([{ ...target, name: row.name }])}
        >
          {t('run')}
        </Button>
      )}
    </>
  );
}

/** "Assess all N": everyone held, listed in the preview before anything runs. */
export function AssessAll({ targets, view }: { targets: readonly AssessTarget[]; view: AssessFullyView }) {
  const t = useTranslations('inbox.bulk');
  return (
    <Button aria-haspopup="dialog" onClick={() => view.onOpen(targets)}>
      {t('assessAll', { count: targets.length })}
    </Button>
  );
}
