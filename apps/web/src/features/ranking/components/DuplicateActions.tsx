'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Chip, Label, PreviewConfirmCard, Textarea } from '@credalent/ui';
import { useId, type ReactNode } from 'react';
import { MergePreview } from './MergePreview.tsx';
import { flagBasisKey, MERGE_REASON_MAX, type DuplicatesView, type RowDuplicates } from '../domain/duplicates.ts';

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
                <MergePreview of={p} />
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
