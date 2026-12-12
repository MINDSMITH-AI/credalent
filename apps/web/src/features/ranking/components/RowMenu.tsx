'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, IconButton } from '@credalent/ui';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import type { CvRetryView } from '@/features/evidence-profile/domain/cvStatus.ts';
import { labelName, type CandidateRow } from '../domain/ranking.ts';

// AIV-P1-465 deviation: no artboard draws Remove from job or Restore to job here; placed as the ticket says until the canvas does.
// AIV-P1-477 deviation: nor "Add to decision pack", which opens the bulk bar's own preview for the one row.
/**
 * "More actions" (AIV-P1-332, as AIV-P1-319 did for interviews): the shared IconButton, its tooltip naming what it holds,
 * opens "Show competencies" (the side panel) and, for admins and recruiters, "Re-assess", in the row itself, so the
 * table's scroll box never clips them. Escape or a choice closes it and returns focus to the button.
 */
export function RowMenu({
  row,
  retry,
  onShow,
  onRemove,
  onAddToPack,
}: {
  row: CandidateRow;
  retry?: CvRetryView | undefined;
  onShow: () => void;
  /** "Remove from job" (AIV-P1-465): opens its preview; given only for a removable row to an admin or recruiter. */
  onRemove?: (() => void) | undefined;
  /** "Add to decision pack" (AIV-P1-477): opens the bulk bar's preview for this one row; for members who may add. */
  onAddToPack?: (() => void) | undefined;
}) {
  const t = useTranslations('ranking');
  const tRemove = useTranslations('removeFromJob');
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const name = labelName(row, t('unnamed'), t('nameNotRead'));
  const target = row.reassess;
  const problem = target && retry?.problemFor(target);
  // Nothing to hold: no score to show competencies for, and no re-assess for this member.
  const empty = !row.score && !(target && retry) && !onRemove && !onAddToPack;
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation();
    close();
  };
  if (empty) return null;
  return (
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape bubbles up from the menu's buttons
    <span
      className="flex flex-col items-end gap-1"
      onKeyDown={onKeyDown}
      // Focus leaving the menu (Tab past it, a click elsewhere) closes it, as a menu does.
      onBlur={(event) => {
        if (open && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <IconButton
        ref={button}
        variant="ghost"
        label={t('rowMenu.tooltip', {
          reassess: String(Boolean(target && retry)),
          pack: String(Boolean(onAddToPack)),
          remove: String(Boolean(onRemove)),
        })}
        aria-label={t('rowMenu.label', { name })}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        icon={
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" className="size-4">
            <circle cx="5" cy="12" r="1.75" />
            <circle cx="12" cy="12" r="1.75" />
            <circle cx="19" cy="12" r="1.75" />
          </svg>
        }
      />
      {open && (
        <span id={id} className="flex min-w-44 flex-col items-stretch gap-1 rounded-card border border-border p-1">
          {row.score && (
            <Button
              size="compact"
              variant="ghost"
              aria-controls="ranked-candidates"
              aria-label={t('rowMenu.showFor', { name })}
              onClick={() => {
                onShow();
                close();
              }}
            >
              {t('rowMenu.show')}
            </Button>
          )}
          {/* Re-runs the evidence mapping while the job runs; the score changes only if the new mapping moves it. */}
          {target && retry && (
            <Button
              size="compact"
              variant="ghost"
              disabled={retry.pending}
              aria-label={t('reassessFor', { name })}
              onClick={() => {
                retry.onRetry(target);
                close();
              }}
            >
              {t('reassess')}
            </Button>
          )}
          {/* SAFETY: only opens the preview; nothing changes until a person confirms (AGENTS.md 1.5). */}
          {onAddToPack && (
            <Button
              size="compact"
              variant="ghost"
              aria-label={t('rowMenu.addToPackFor', { name })}
              onClick={() => {
                setOpen(false);
                onAddToPack();
              }}
            >
              {t('rowMenu.addToPack')}
            </Button>
          )}
          {/* SAFETY: only opens the preview; nothing changes until a person confirms with a reason (AGENTS.md 1.5). */}
          {onRemove && (
            <Button
              size="compact"
              variant="ghost"
              aria-label={tRemove('actionFor', { name })}
              onClick={() => {
                onRemove();
                close();
              }}
            >
              {tRemove('action')}
            </Button>
          )}
        </span>
      )}
      {problem && <output className="text-meta text-text-2">{t(`reassessProblem.${problem}`)}</output>}
      {target && retry?.queuedFor(target) && <output className="text-meta text-text-2">{t('reassessQueued')}</output>}
    </span>
  );
}
