'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Chip, Label, PreviewConfirmCard, Textarea } from '@credalent/ui';
import { useId, type ReactNode } from 'react';
import {
  basisKey,
  differences,
  flagBasisKey,
  MERGE_REASON_MAX,
  type DuplicatesView,
  type MergeSide,
  type RowDuplicates,
} from '../domain/duplicates.ts';

// AIV-P1-018: duplicate applicants on the ranked table's candidate cell, from the Inbox artboard's flag chip
// (docs/01-design/artboards/Inbox.dc.html) and the shared preview-confirm card. Deviations:
// - the Inbox is AIV-P1-021 (#85), not built yet, so "2 duplicates merged" and "Possible duplicate of …. Merge?" sit
//   on the job's ranking page, in the row's details (AIV-P1-692) or its not-assessed entry, instead of in an Inbox "Flags" column;
// - the artboard draws no merge preview, prompt or undo: they use the shared PreviewConfirmCard (AGENTS.md 1.5) with a
//   required reason, as the job header's "Change hiring owner" does;
// - "Undo merge" undoes the row's newest merge still inside the workspace's undo window, admins only; listing every
//   merge with its own undo waits for the candidate profile (AIV-P1-043);
// - the preview names each application's job, its stage and its sources as chips, and counts evidence sources; it
//   does not list each evidence item (the evidence profile is AIV-P1-043);
// - AIV-P1-284: the prompt names another job the earlier record applied to, "Possible duplicate of {name} from “{job}”.",
//   which the artboard does not draw, so the recruiter sees where the match is; with none they can see, no "from";
// - AIV-P1-474, AIV-P1-475: every earlier record the row may duplicate is named, those sharing an email or phone first,
//   each with its basis ("…: same email and phone.") and its own "Merge?"; the preview sets both records side by side
//   with their emails, phones, files (each opens through the 5-minute file link, never a URL in the address bar) and
//   jobs, a basis line ("Same email, same phone, same name"), and "Different" on what does not match. None of it is
//   drawn on an artboard;
// - AIV-P1-782: each side states its score on this job, and a line says the one who stays is assessed again;
// - AIV-P1-776: several possible duplicates sit under one "3 possible duplicates" disclosure, which no artboard draws.

/** The row's duplicate flags and actions; renders nothing for a row without duplicates or a viewer who cannot merge. */
export function DuplicateActions({
  rowId,
  duplicates,
  view,
}: {
  rowId: string;
  duplicates: RowDuplicates;
  view: DuplicatesView;
}) {
  const t = useTranslations('ranking.duplicates');
  const reasonId = useId();
  const { possible, undo } = duplicates;
  const reasonField = (
    <div className="mt-4 flex flex-col gap-2">
      <Label htmlFor={reasonId}>{t('reason')}</Label>
      <Textarea
        id={reasonId}
        required
        maxLength={MERGE_REASON_MAX}
        rows={3}
        value={view.reason}
        onChange={(event) => view.onReasonChange(event.target.value)}
      />
    </div>
  );
  const card = {
    cancelLabel: t('cancel'),
    closeLabel: t('close'),
    errorMessage: t(view.askAdmin ? 'askAdmin' : 'failed'),
    onCancel: () => {},
  };

  return (
    <span className="mt-2 flex flex-col items-start gap-2">
      {duplicates.mergedCount > 0 && (
        <span className="flex flex-wrap items-center gap-2">
          <Chip icon={<MergedIcon />}>{t('merged', { count: duplicates.mergedCount })}</Chip>
          {undo && (
            <PreviewConfirmCard
              {...card}
              title={t('undoTitle', { name: undo.name })}
              trigger={
                <Button size="compact" variant="ghost">
                  {t('undo')}
                </Button>
              }
              open={view.isOpen(rowId, 'undo')}
              onOpenChange={(open) => view.onOpenChange(rowId, 'undo', open)}
              confirmLabel={t('undoConfirm')}
              pendingLabel={t('undoPending')}
              confirmDisabled={!view.canConfirm(duplicates, 'undo')}
              onConfirm={() => view.onConfirm(duplicates, 'undo')}
            >
              <p>{t('undoBody', { name: undo.name })}</p>
              {reasonField}
            </PreviewConfirmCard>
          )}
        </span>
      )}
      <Possible count={possible.length}>
        {possible.map((p) => {
          const basis = t('flagBasis', { basis: flagBasisKey(p.reasons) });
          if ('askAdmin' in p)
            return (
              <span key={p.personId} className="text-meta text-text-2">
                {t('possible', { name: p.name, basis })} {t('askAdmin')}
              </span>
            );
          const different = differences(p);
          return (
            <span key={p.personId} className="flex flex-wrap items-center gap-2 text-meta text-text-2">
              {/* Several flags in a row: each "Merge?" is described by its own flag, so a screen reader tells them apart. */}
              <span id={`${reasonId}-${p.personId}`}>
                {p.from
                  ? t('possibleFrom', { name: p.name, job: p.from, basis })
                  : t('possible', { name: p.name, basis })}
              </span>
              <PreviewConfirmCard
                {...card}
                title={t('mergeTitle', { merged: p.merged.name, survivor: p.survivor.name })}
                trigger={
                  <Button size="compact" aria-describedby={`${reasonId}-${p.personId}`}>
                    {t('merge')}
                  </Button>
                }
                open={view.isOpen(rowId, 'merge', p.personId)}
                onOpenChange={(open) => view.onOpenChange(rowId, 'merge', open, p.personId)}
                confirmLabel={t('confirm')}
                pendingLabel={t('pending')}
                confirmDisabled={!view.canConfirm(duplicates, 'merge')}
                onConfirm={() => view.onConfirm(duplicates, 'merge')}
              >
                <p className="font-bold">{t('basis', { basis: basisKey(p.reasons) })}</p>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Side heading={t('stays', { name: p.survivor.name })} side={p.survivor} different={different} />
                  <Side heading={t('mergedIn', { name: p.merged.name })} side={p.merged} different={different} />
                </div>
                {(p.survivor.score || p.merged.score) && (
                  <p className="mt-4 font-bold">{t('assessedAgain', { name: p.survivor.name })}</p>
                )}
                <p className="mt-4 font-bold">{t('nothingDeleted', { name: p.survivor.name })}</p>
                {reasonField}
              </PreviewConfirmCard>
            </span>
          );
        })}
      </Possible>
    </span>
  );
}

/** AIV-P1-776: several possible duplicates are one prompt with their number, so the row stays short. */
function Possible({ count, children }: { count: number; children: ReactNode }) {
  const t = useTranslations('ranking.duplicates');
  if (count < 2) return children;
  return (
    <details className="text-meta text-text-2">
      <summary className="min-h-11 cursor-pointer rounded-xs py-2 text-text underline underline-offset-2">
        {t('several', { count })}
      </summary>
      <div className="flex flex-col items-start gap-2">{children}</div>
    </details>
  );
}

function Side({
  heading,
  side,
  different,
}: {
  heading: string;
  side: MergeSide;
  different: ReturnType<typeof differences>;
}) {
  const t = useTranslations('ranking.duplicates');
  const tStage = useTranslations('ranking.stages');
  const tSource = useTranslations('addApplicants.sources');
  const mark = (on: boolean) => on && <Chip>{t('different')}</Chip>;
  const values = (list: string[]) =>
    list.length === 0 ? <span className="text-text-2">{t('noneOnFile')}</span> : list.join(', ');
  return (
    <Card as="section" tone="inset" contentClassName="flex flex-col gap-2">
      <h3 className="text-body font-bold text-text">{heading}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-meta">
        <dt className="text-text-2">{t('fields.name')}</dt>
        <dd className="flex flex-wrap items-center gap-2 break-words">
          {side.name}
          {mark(different.name)}
        </dd>
        <dt className="text-text-2">{t('fields.emails')}</dt>
        <dd className="flex flex-wrap items-center gap-2 break-all">
          {values(side.emails)}
          {mark(different.emails)}
        </dd>
        <dt className="text-text-2">{t('fields.phones')}</dt>
        <dd className="flex flex-wrap items-center gap-2">
          {values(side.phones)}
          {mark(different.phones)}
        </dd>
        <dt className="text-text-2">{t('fields.score')}</dt>
        <dd>{side.score ? t('score', side.score) : t('noScore')}</dd>
        <dt className="text-text-2">{t('fields.files')}</dt>
        <dd>
          {side.files.length === 0 ? (
            <span className="text-text-2">{t('noneOnFile')}</span>
          ) : (
            <ul className="flex flex-col gap-1">
              {side.files.map((file) => (
                <li key={file.fileId}>
                  {/* The opaque id only: the route redirects to a 5-minute link, kept out of the address bar. */}
                  <a
                    href={`/api/files/${file.fileId}/link`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-all text-text underline underline-offset-3"
                  >
                    {file.name ?? t('file')}
                    <span className="sr-only"> {t('newTab')}</span>
                  </a>{' '}
                  <span className="text-text-2">{t('received', { date: file.receivedAt })}</span>
                </li>
              ))}
            </ul>
          )}
        </dd>
      </dl>
      {side.applications.length === 0 ? (
        <p className="text-meta text-text-2">{t('noApplications')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {side.applications.map((application, i) => (
            <li key={i} className="flex flex-col gap-1">
              <span>{application.job || t('noJob')}</span>
              <span className="text-meta text-text-2">
                {application.keepsStage
                  ? t('stageKept', { stage: tStage(application.stage), kept: tStage(application.keepsStage) })
                  : t('stage', { stage: tStage(application.stage) })}
              </span>
              <span className="flex flex-wrap gap-1">
                {application.sources.map((source) => (
                  <Chip key={source}>{tSource(source)}</Chip>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-meta text-text-2">{t('evidence', { count: side.evidenceSources })}</p>
    </Card>
  );
}

// The Inbox artboard's "duplicates merged" glyph: decorative, the word carries the meaning.
function MergedIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m2 12.5 4.5 4.5L15 8M11.5 16l1 1L22 8" />
    </svg>
  );
}
