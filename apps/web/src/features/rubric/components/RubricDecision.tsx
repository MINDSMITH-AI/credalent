'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  APPROVAL_REASON_MAX,
  dayAsDate,
  RETURN_NOTE_MAX,
  type ApprovalListing,
  type ProtectedLine,
} from '@credalent/jobs';
import {
  ButtonRow,
  Button,
  Card,
  Checkbox,
  Label,
  Note,
  PreviewConfirmCard,
  SuccessBanner,
  Textarea,
} from '@credalent/ui';
import { useId } from 'react';
import { LevelConflicts } from './RubricSkills.tsx';
import { ListedWordingNote } from '@/features/job-header/index.ts';
import type { ReviewView, RubricDecisionView } from '../domain/rubric.ts';

type Props = {
  review: ReviewView | null;
  decision: RubricDecisionView;
  /** The approval email pointed to an older copy than the one awaiting approval now. */
  outdatedLink: boolean;
  /** Only the job's hiring owner returns a version sent to them; a draft has no one to return it to. */
  canReturn: boolean;
  /** A draft of a job with a hiring owner: "Send to the hiring owner" is offered beside "Approve rubric". */
  canSend: boolean;
  /** A version the viewer sent: it is with the hiring owner, and they may still approve it themselves. */
  withOwner: boolean;
  /**
   * Lines of the job's title and description that ask for a gender, an age, a marital status, a nationality or a photo
   * (AIV-P1-773): quoted in the approval preview, because an approved job may be listed as written. A warning only.
   * The title alone is read for an agency client's job, whose description is not listed.
   */
  flagged: Pick<ProtectedLine, 'line' | 'asks'>[];
  /** What approving does to the job's place on the public Jobs page (AIV-P1-781). */
  listing: ApprovalListing;
  /** Only an admin or recruiter may keep the job off it (`job.publish`); a hiring owner is told, not asked. */
  canKeepOff: boolean;
  /** An agency client's job: candidates read a general sentence, never the guide's evidence (owner, 31 Dec 2026). */
  forClient: boolean;
};

/**
 * The approval panel on the rubric page (AIV-P1-014, ADR-014): which version awaits whom, what changed, the outcome
 * message and the return note while it is written. Its buttons are RubricDecisionActions, in the page head (AIV-P1-508).
 * "Approve rubric" opens the shared preview-confirm card with the version, its
 * competencies and a required reason; only its Confirm approves, and the reason goes to the audit log (AIV-P1-165).
 * No artboard draws it; it follows the Rubric artboard's publish panel and the ERubric and ENewer emails' words.
 */
export function RubricDecision({
  review,
  decision,
  outdatedLink,
  canReturn,
  withOwner,
}: Omit<Props, 'canSend' | 'flagged' | 'listing' | 'canKeepOff' | 'forClient'>) {
  const title = withOwner ? 'titleSent' : canReturn ? 'title' : 'titleDraft';
  const t = useTranslations('rubric.decide');
  const ta = useTranslations('access');
  const noteId = useId();
  const { status } = decision;
  const done = status === 'approved' || status === 'returned' ? status : null;
  const problem =
    status === 'stale' || status === 'skillUnknown' || status === 'failed'
      ? t(status)
      : status === 'saveFailed' || status === 'saveForbidden'
        ? ta(status)
        : null;

  return (
    <Card title={review ? t(title, { version: review.version }) : t('doneTitle')} level={2}>
      <div className="flex flex-col gap-3">
        {/* Mounted empty with the panel, so the message after a decision is announced (SuccessBanner). */}
        <SuccessBanner>
          {done &&
            decision.decided !== null &&
            t(done, { version: decision.decided.version, inForce: decision.decided.inForce ? 'yes' : 'no' })}
          {status === 'sent' && t('sent')}
        </SuccessBanner>
        {review && (
          <>
            {outdatedLink && <Note lead={t('newer')}>{t('newerBody', { version: review.version })}</Note>}
            {review.changeNote && (
              <div className="flex flex-col gap-1">
                <h3 className="text-card">
                  {review.approvedVersion === null
                    ? t('changedNone')
                    : t('changed', { version: review.approvedVersion })}
                </h3>
                <p className="text-meta text-text-2">{review.changeNote}</p>
              </div>
            )}
            {decision.returning && (
              <div className="flex flex-col gap-2">
                <Label htmlFor={noteId} className="text-card">
                  {t('noteLabel')}
                </Label>
                <Textarea
                  id={noteId}
                  value={decision.note}
                  maxLength={RETURN_NOTE_MAX}
                  onChange={(e) => decision.onNote(e.target.value)}
                />
                <ButtonRow
                  cancel={
                    <Button variant="ghost" disabled={decision.pending} onClick={decision.onCancelReturn}>
                      {t('cancel')}
                    </Button>
                  }
                  main={
                    <Button
                      variant="primary"
                      disabled={decision.pending || !decision.note.trim()}
                      onClick={decision.onReturn}
                    >
                      {t('confirmReturn', { version: review.version })}
                    </Button>
                  }
                />
              </div>
            )}
          </>
        )}
        {problem && (
          <div role="alert">
            <Note tone="err" lead={t('problemLead')}>
              {problem}
            </Note>
          </div>
        )}
      </div>
    </Card>
  );
}

/**
 * The decision's buttons, in the page head as the R-Rubric artboard draws them (AIV-P1-508): "Send to the hiring owner"
 * on a draft, "Return with a note" for the job's hiring owner, and the primary "Approve scoring guide", which only opens
 * the shared preview-confirm card; its Confirm is the only path that approves. Hidden while a return note is written.
 * Deviations from the Rubric artboard's "Preview: what candidates will see", which it draws in a separate "Publish this job"
 * panel (AIV-P1-781): approving lists the job (owner, 18 Dec 2026), so what it does is said here, with "Keep this job off the
 * Jobs page" in place of Publish; the evidence candidates read is shown under each competency (F79), or, for a client's
 * job, that they read a general sentence; the artboard's "Hidden: weights, the client's name …" and "Applications arrive in
 * your Inbox" lines are left out, as the card lists the weights the approver agrees to; a skill and a competency that
 * disagree on one need are pointed out (F75).
 */
export function RubricDecisionActions({
  review,
  decision,
  canReturn,
  canSend,
  flagged,
  listing,
  canKeepOff,
  forClient,
}: Omit<Props, 'outdatedLink' | 'withOwner'>) {
  const t = useTranslations('rubric.decide');
  const tr = useTranslations('rubric');
  const tp = useTranslations('proficiency');
  const reasonId = useId();
  const keepOffId = useId();
  if (!review || decision.returning) return null;
  return (
    <>
      {/* Secondary first, the one primary last, as the artboard's head. */}
      {canReturn && (
        <Button disabled={decision.pending} onClick={decision.onStartReturn}>
          {t('return')}
        </Button>
      )}
      {canSend && (
        <Button disabled={decision.pending} onClick={decision.onSend}>
          {t('send')}
        </Button>
      )}
      <PreviewConfirmCard
        title={t('previewTitle', { version: review.version })}
        trigger={
          <Button variant="primary" disabled={decision.pending}>
            {t('approve')}
          </Button>
        }
        open={decision.approving}
        onOpenChange={decision.onApprovingChange}
        closeLabel={t('close')}
        consequence={
          listing && !decision.keepOff
            ? `${t('previewConsequence')} ${listing.from ? t('publicFrom', { day: dayAsDate(listing.from) }) : t(listing.place)}`
            : t('previewConsequence')
        }
        confirmLabel={t('confirmApprove')}
        pendingLabel={t('approving')}
        cancelLabel={t('cancel')}
        errorMessage={t('failed')}
        confirmDisabled={!decision.reason.trim()}
        onConfirm={decision.onApprove}
        onCancel={() => {}}
      >
        <div className="flex flex-col gap-4">
          {listing?.place === 'goesPublic' && canKeepOff && (
            <div className="flex flex-col">
              <Checkbox
                label={t('keepOff')}
                aria-describedby={keepOffId}
                checked={decision.keepOff}
                onChange={(e) => decision.onKeepOff(e.target.checked)}
              />
              <p id={keepOffId} className="text-meta text-text-2">
                {listing.from ? t('keepOffNoteFrom', { day: dayAsDate(listing.from) }) : t('keepOffNote')}
              </p>
            </div>
          )}
          <ListedWordingNote lines={flagged} />
          <p className="text-body">{t(forClient ? 'evidenceShownClient' : 'evidenceShown')}</p>
          <ul className="flex flex-col gap-2">
            {review.competencies.map((c) => (
              <li key={c.name} className="flex flex-col">
                <span className="font-bold">{c.name}</span>
                <span className="text-meta text-text-2">
                  {[
                    tr('weight', { weight: c.weightPercent }),
                    tp('level', { level: c.levelNeeded }),
                    tr(`type.${c.type}`),
                  ].join(tr('separator'))}
                </span>
                {!forClient && c.evidenceExpected && (
                  <span className="text-meta text-text-2">{c.candidateEvidence ?? c.evidenceExpected}</span>
                )}
                <LevelConflicts skills={review.skills ?? []} competency={c} />
              </li>
            ))}
          </ul>
          {review.skills && review.skills.length > 0 && (
            <div className="flex flex-col gap-1">
              <h3 className="text-eyebrow text-text-3 uppercase">{tr('skills.pinnedOnApproval')}</h3>
              <ul className="flex flex-col gap-1">
                {review.skills.map((s) => (
                  <li key={s.skillKey} className="text-meta text-text-2">
                    <span className="font-bold text-text">{s.name}</span>
                    {tr('separator')}
                    {[tp('level', { level: s.levelNeeded }), tr(`type.${s.type}`)].join(tr('separator'))}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-col gap-2">
            <Label htmlFor={reasonId}>{t('reason')}</Label>
            <Textarea
              id={reasonId}
              required
              rows={3}
              maxLength={APPROVAL_REASON_MAX}
              value={decision.reason}
              onChange={(e) => decision.onReason(e.target.value)}
            />
          </div>
        </div>
      </PreviewConfirmCard>
    </>
  );
}
