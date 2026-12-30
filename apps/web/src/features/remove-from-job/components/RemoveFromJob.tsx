'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Label, Note, PreviewConfirmCard, RadioGroup, SuccessBanner, Textarea } from '@credalent/ui';
import { useId } from 'react';
import {
  jobsOf,
  NOTE_MAX,
  removable,
  REMOVAL_REASONS,
  type RemovalReason,
  type RemoveFromJobView,
} from '../domain/removal.ts';

// AIV-P1-465. No artboard draws removal (Inbox, SimpleResults S.3, CandidateNew 5.2c): the preview is the shared
// PreviewConfirmCard dialog (every table and row action opens a dialog, owner, 18 Dec 2026) with the house RadioGroup
// and Textarea for the reason, and the outcome the shared SuccessBanner with Undo. Each placement is a deviation until the canvas draws it.

/** The outcome of the last removal or restore (with Undo), and the open preview. */
export function RemoveFromJob({ view }: { view: RemoveFromJobView }) {
  const t = useTranslations('removeFromJob');
  const id = useId();
  const { preview, done } = view;
  const name = (n: string | null) => n ?? t('unnamed');
  const why =
    done?.kind === 'removed' && done.skipped.map((s) => t(`skipped.${s.reason}`, { name: name(s.name) })).join(' ');
  return (
    <>
      {/* Nobody removed is no success (AIV-P1-784): the lines say why. Mounted empty, so they are announced. */}
      <div role="alert" className="empty:hidden">
        {done?.kind === 'removed' && done.removed.length === 0 && (
          <Note tone="warn" lead={t('none')}>
            {why}
          </Note>
        )}
      </div>
      <SuccessBanner>
        {done?.kind === 'removed' && done.removed.length > 0 && (
          <>
            {done.skipped.length === 0
              ? t('done', { count: done.removed.length, job: jobsOf(done.removed) })
              : t('some', { done: done.removed.length, total: done.total })}{' '}
            {why}
            <Button size="compact" variant="secondary" className="ms-3" disabled={view.pending} onClick={view.onUndo}>
              {view.pending ? t('restoring') : t('undo')}
            </Button>
          </>
        )}
        {done?.kind === 'restored' &&
          (done.restored.length === 1
            ? t('restored', { name: name(done.restored[0]?.name ?? null), job: jobsOf(done.restored) })
            : t('restoredCount', { count: done.restored.length, job: jobsOf(done.restored) }))}
      </SuccessBanner>
      {view.restoreFailed && (
        <p role="alert" className="text-body text-err-text">
          {t('failed')}
        </p>
      )}
      {preview && (
        <PreviewConfirmCard
          key={view.opened}
          open
          onOpenChange={() => {}}
          closeLabel={t('close')}
          title={t('title', { count: preview.targets.length, job: jobsOf(preview.targets) })}
          confirmLabel={t('action')}
          pendingLabel={t('pending')}
          cancelLabel={t('cancel')}
          errorMessage={t('failed')}
          confirmDisabled={!view.canConfirm}
          consequence={
            <>
              {t('body')}
              {preview.openRequests > 0 && ` ${t('requests', { count: preview.openRequests })}`}
            </>
          }
          onConfirm={view.onConfirm}
          onCancel={view.onCancel}
        >
          <ul className="mb-3 flex flex-col divide-y divide-border">
            {preview.targets.map((target) => (
              <li key={target.applicationId} className="py-2 font-bold">
                {name(target.name)}
              </li>
            ))}
          </ul>
          <RadioGroup
            legend={t('reasonLabel')}
            required
            options={REMOVAL_REASONS.map((value) => ({ value, label: t(`reasons.${value}`) }))}
            {...(view.reason && { value: view.reason })}
            onValueChange={(value) => view.onReasonChange(value as RemovalReason)}
          />
          {view.reason === 'other' && (
            <div className="mt-3 flex flex-col gap-1">
              <Label htmlFor={`${id}-note`}>{t('note')}</Label>
              <Textarea
                id={`${id}-note`}
                required
                rows={2}
                maxLength={NOTE_MAX}
                aria-describedby={`${id}-hint`}
                value={view.note}
                onChange={(event) => view.onNoteChange(event.target.value)}
              />
              <p id={`${id}-hint`} className="text-meta text-text-2">
                {t('noteHint', { max: NOTE_MAX })}
              </p>
            </div>
          )}
        </PreviewConfirmCard>
      )}
    </>
  );
}

/** What a removal line and the profile's removal state read from a ranking row. */
type RemovalRow = {
  stage: string;
  inPack?: true;
  removal?: { at: Date; by: string | null; reason: RemovalReason; note: string | null } | undefined;
};

/** "Removed 11 Dec by Ayesha Perera · Wrong CV or duplicate" (AIV-P1-465); "Other" shows the member's own words. */
export function RemovedLine({ removal }: { removal: NonNullable<RemovalRow['removal']> }) {
  const t = useTranslations('removeFromJob');
  return (
    <span className="block text-meta text-text-2">
      {t('removedLine', {
        at: removal.at,
        member: removal.by ?? t('removedBySomeone'),
        reason: removal.reason === 'other' && removal.note ? removal.note : t(`reasons.${removal.reason}`),
      })}
    </span>
  );
}

/**
 * The profile's removal state (AIV-P1-465), a secondary action beside the summary's one primary button: removed, with
 * "Restore to job"; removable, with "Remove from job"; chosen for interview or shortlisted, why it ends in the pack.
 */
export function ProfileRemoval({
  row,
  name,
  view,
  onRemove,
  onRestore,
}: {
  row: RemovalRow;
  name: string;
  view: RemoveFromJobView;
  onRemove: () => void;
  onRestore: () => void;
}) {
  const t = useTranslations('removeFromJob');
  if (row.removal)
    return (
      <span className="flex flex-wrap items-center gap-3">
        <RemovedLine removal={row.removal} />
        <Button
          size="compact"
          variant="secondary"
          disabled={view.pending}
          aria-label={t('restoreFor', { name })}
          onClick={onRestore}
        >
          {view.pending ? t('restoring') : t('restore')}
        </Button>
      </span>
    );
  if (removable(row))
    return (
      // SAFETY: only opens the preview; nothing changes until a person confirms with a reason (AGENTS.md 1.5).
      <Button variant="secondary" aria-label={t('actionFor', { name })} onClick={onRemove}>
        {t('action')}
      </Button>
    );
  return row.stage === 'interview' || row.stage === 'round2_shortlist' ? (
    <span className="text-meta text-text-2">{t(row.stage === 'interview' ? 'refused' : 'refusedShortlisted')}</span>
  ) : null;
}
