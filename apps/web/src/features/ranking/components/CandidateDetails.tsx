'use client';
// A review table row's details (ranking redesign, 15 Dec 2026), what R-Ranking 5.1's ranked list opened
// (docs/01-design/artboards/R-Ranking.dc.html). Deviations:
// - AIV-P1-580: the table uses a full-width detail row and narrow cards keep the panel below the summary;
// - AIV-P1-692: each competency is a tag with its points out of 100 and what they rest on (owner-approved design,
//   19 Dec 2026), not the artboard's bar; a duplicate's Merge and Undo are here, so the closed row stays one line;
// - AIV-P1-685: the cited reason and quote open first in the details, not under the score;
//   for members the server allows, "Invite to
//   interview" unless it is already the row's next step (one control per action), which only opens the
//   shared choose preview: nothing changes until a person confirms (1.5).

import { useTranslations } from '@credalent/i18n/react';
import { Button, buttonClassName } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { profileHref } from '@/features/evidence-profile/domain/profile.ts';
import { nextAction } from '../domain/nextAction.ts';
import { rankedRowId, type CandidateRow } from '../domain/ranking.ts';
import type { DuplicatesView } from '../domain/duplicates.ts';
import { DuplicateActions } from './DuplicateActions.tsx';
import { QuoteLine } from './QuoteLine.tsx';
import { ReasonLine } from './ReasonLine.tsx';

/** Which row's details are open (one at a time) and what they may offer. */
export type DetailsView = {
  openId: string | null;
  /** Opens the choose-for-interview preview for one row; absent when this member may not choose. */
  onInvite?: ((row: CandidateRow) => void) | undefined;
};

export function CandidateDetails({
  row,
  jobId,
  name,
  onInvite,
  duplicates,
}: {
  duplicates?: DuplicatesView | undefined;
  row: CandidateRow;
  jobId: string;
  name: string;
  onInvite?: ((row: CandidateRow) => void) | undefined;
}) {
  const t = useTranslations();
  const { score } = row;
  const flagged = duplicates && row.duplicates;
  if (!score && !flagged) return null;
  return (
    <div id={rankedRowId(row.personId)} className="relative flex flex-col gap-4 text-start">
      {/* AIV-P1-685: the score's cited reason and words, moved here from under the score so every row is one line. */}
      {flagged && row.duplicates && (
        <div className="self-start rounded-control border border-dashed border-field-border px-3 py-2">
          <DuplicateActions rowId={row.id} duplicates={row.duplicates} view={duplicates} />
        </div>
      )}
      {score?.reason && (
        <div>
          <ReasonLine reason={score.reason} glance={score.glance} personId={row.personId} jobId={jobId} />
          {/* AIV-P1-518: the cited words under the reason, which keeps naming the competency they back. */}
          {score.quote && (
            <QuoteLine quote={score.quote} itemId={score.reason.itemId} personId={row.personId} jobId={jobId} />
          )}
        </div>
      )}
      {score && score.skills.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-body font-bold text-text">{t('ranking.details.points')}</p>
          <ul aria-label={t('ranking.details.skills')} className="flex flex-wrap gap-2">
            {score.skills.map((s) => {
              // SAFETY: points come from the proven level alone; a claim shows 0 of its weight (AGENTS.md 1.6).
              const points = Math.round((s.weightPercent * Math.min(s.proven, s.levelNeeded)) / s.levelNeeded);
              const basis = s.proven > 0 ? 'backed' : s.claimed > 0 ? 'claimed' : 'nothing';
              return (
                <li
                  key={s.name}
                  className={`rounded-control border bg-surface px-3 py-1.5 text-meta text-text wrap-anywhere ${basis === 'backed' ? 'border-action' : 'border-dashed border-field-border'}`}
                >
                  {s.name}{' '}
                  <b className="ms-1 tabular-nums">{t('ranking.details.of', { points, weight: s.weightPercent })}</b>{' '}
                  <span className="text-text-2">{t(`ranking.details.basis.${basis}`)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
        <Link
          href={profileHref(row.personId, jobId) as Route}
          aria-label={t('ranking.board.openProfileFor', { name })}
          className={buttonClassName('secondary')}
        >
          {t('ranking.board.openProfile')}
        </Link>
        {/* Only where the row's own next step is not already "Choose for interview": one control per action. */}
        {onInvite && !row.removal && nextAction(row)?.kind !== 'invite' && (
          <Button
            variant="secondary"
            aria-label={t('ranking.simple.inviteFor', { name })}
            onClick={() => onInvite(row)}
          >
            {t('ranking.simple.invite')}
          </Button>
        )}
      </div>
    </div>
  );
}
