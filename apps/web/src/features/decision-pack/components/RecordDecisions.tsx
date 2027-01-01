'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Label, PreviewConfirmCard, SegmentedControl, SuccessBanner, Textarea } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useId, useRef } from 'react';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { messageHref } from '@/features/message-candidates/domain/message.ts';
import { NOTE_MAX, OUTCOMES, type Outcome, type PackPage, type RecordView } from '../domain/pack.ts';

// AIV-P2-012: "Record the decision" on the Pack artboard (docs/01-design/artboards/Pack.dc.html), ported as its own
// card (the shared Card) under the members. Deviations:
// - each member's choice is the shared SegmentedControl (a radio group named "Your decision for <name>"), not three
//   toggle buttons, and nothing is chosen at first: Credalent's recommendation decides nothing (AGENTS.md 1.5);
// - that group has a visible legend, "Your decision for <name>", where the artboard has an aria-label only, and it sits
//   on its own ruled-off row at the foot of the member's card, not on the row of "Credalent's recommendation: …": the
//   recommendation belongs to the cited summary, with its sources under it (AIV-P2-011), and the person's decision must
//   never read as Credalent's (AGENTS.md 1.5), so the two are labelled and kept apart; a member still being summarised,
//   or with no summary, has no recommendation row to share. AIV-P1-515 (R-Pack) moves the group beside the score, and
//   the suggestion into the violet "Credalent suggests" note under "Why";
// - the cards' padding is the shared Card's 16 px, not 24 px, as for the rest of the pack (AIV-P2-010);
// - the recorded state says "4 decision emails are ready. Review and send them" (AIV-P2-073: one for each Advance and
//   Do not advance, none for a Hold) to the job's Message candidates page, for the members who record (who send them),
//   and keeps "Schedule Round 2 interviews" beside it;
// - "Record decisions" opens the shared preview-confirm dialog with each
//   decision and the stage it leads to; the artboard records at once and asks for no reason;
// - each member has their own required reason field in that preview, "Reason for <name>", written to that candidate's
//   own audit entry, with an optional "Starting reason for everyone" above the list that "Copy to each reason" copies
//   into the reasons still empty (AIV-P1-272, owner decision of 5 Dec 2026): the audit must say why each person was
//   advanced, held or not advanced (AGENTS.md 1.5: who, when and why), which one shared reason cannot. The artboard
//   draws no reason field at all;
// - the preview is the shared PreviewConfirmCard dialog, not a banner under the pack (AIV-P1-787, F145), and one person
//   gets no "Starting reason for everyone" (F146);
// - "Back to ranking" stays at the foot of the pack, where AIV-P2-010 put it, not beside "Record decisions";
// - a hiring owner or an interviewer sees the choices read-only with "Only the job's recruiters and admins can record
//   decisions" (AIV-P1-217: the recruiter records, the hiring owner reviews); a decided pack shows them read-only with
//   who recorded them and when (the ticket's scenarios);
// - "Advance to Round 2" and "Schedule Round 2 interviews" name the job's next round from its round plan (AIV-P1-287),
//   or read "Advance to the next stage" and "Plan the next interviews" when there is none.

// - "Hire" (AIV-P1-785, owner's word) is offered from a submitted Round 2 scorecard on, beside the three choices: it is on
//   no artboard; it records the hire with the decision and prepares no email.
// - "Hiring owner chose: …" under a choice pre-filled from the shortlist link (AIV-P1-282) is on no artboard.

const focusOnMount = (element: HTMLElement | null) => element?.focus();

/** "Advance to Round 2" and its "Schedule" link, from the job's next round (AIV-P1-287), or the next stage. */
export function roundLabels(
  t: ReturnType<typeof useTranslations<'decisionPack.record'>>,
  tRound: ReturnType<typeof useTranslations<'interviews'>>,
  next: PackPage['nextRound'],
) {
  const round = next && (next.name ?? tRound('roundNumber', { n: next.n }));
  return round
    ? { advance: t('options.advance', { round }), schedule: t('schedule', { round }) }
    : { advance: t('advanceNext'), schedule: t('scheduleNext') };
}

/** One member's decision: chosen by a recruiter or an admin, or read-only (recorded, or anyone else). */
export function DecisionChoice({
  member,
  name,
  record,
  readOnly,
  next,
}: {
  member: PackPage['members'][number];
  name: string;
  record: RecordView | undefined;
  readOnly: boolean;
  /** The job's next round, which names "Advance". */
  next: PackPage['nextRound'];
}) {
  const t = useTranslations('decisionPack.record');
  const tRound = useTranslations('interviews');
  const { advance } = roundLabels(t, tRound, next);
  const errorId = useId();
  const missing = record?.missing.includes(member.candidateId) ?? false;
  const value = member.decision ?? record?.choices[member.candidateId];
  const ownerChose = record?.ownerChose[member.candidateId];
  return (
    <div className="flex flex-col gap-2">
      <SegmentedControl
        legend={t('legend', { name })}
        options={OUTCOMES.filter((o) => o !== 'hire' || value === 'hire' || (member.mayHire && !member.decision)).map(
          (outcome) => ({ value: outcome, label: outcome === 'advance' ? advance : t(`options.${outcome}`) }),
        )}
        // '' checks no option: the group stays controlled before anything is chosen.
        value={value ?? ''}
        disabled={readOnly || !record}
        onValueChange={(decision) => record?.onChoose(member.candidateId, decision as Outcome)}
        aria-invalid={missing}
        {...(missing && { 'aria-describedby': errorId })}
      />
      {/* AIV-P1-282: the hiring owner's answer it started from; the recruiter decides, and it stays beside the decision
          (AIV-P1-799). */}
      {ownerChose && <p className="text-meta text-text-2">{t('ownerChose', { choice: ownerChose })}</p>}
      {missing && (
        <p id={errorId} role="alert" className="text-meta text-err-text">
          {t('choose', { name })}
        </p>
      )}
    </div>
  );
}

/** "Record the decision": the recruiter's one primary action, its preview, and what happened after. */
export function RecordSection({
  pack,
  record,
  names,
}: {
  pack: PackPage;
  record: RecordView | undefined;
  /** Each member's name by candidate id, as the cards show it. */
  names: ReadonlyMap<string, string>;
}) {
  const t = useTranslations('decisionPack.record');
  const tStage = useTranslations('ranking.stages');
  const fieldId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const tShare = useTranslations('decisionPack.share');
  const tRound = useTranslations('interviews');
  const labels = roundLabels(t, tRound, pack.nextRound);
  const outcomeOf = (m: PackPage['members'][number]) =>
    m.decision ?? (record?.recordedAt ? record.choices[m.candidateId] : undefined);
  // Only someone advanced has a next interview to plan (AIV-P1-785).
  const schedule = pack.members.some((m) => outcomeOf(m) === 'advance') && (
    // jobPageHref builds the path from the job id, which typed routes cannot check.
    <Link href={jobPageHref(pack.jobId, 'interviews') as Route} className="underline underline-offset-2">
      {labels.schedule}
    </Link>
  );
  const recordedAt = record?.recordedAt ?? null;
  // One decision email for each Advance and Do not advance; a Hold has none (AIV-P2-073). Nothing is sent from here: the
  // ones still unsent are "ready", and once none is left the line says they were sent.
  const decided = pack.members.filter((m) => {
    const decision = outcomeOf(m);
    return decision === 'advance' || decision === 'do_not_advance';
  });
  const emailed = decided.filter((m) => pack.emailed?.includes(m.candidateId)).length;
  // Failed or bounced (the send log's "Not delivered"): counted apart, never as sent.
  const failed = decided.filter((m) => pack.notDelivered?.includes(m.candidateId)).length;
  // Scheduled for later (AIV-P2-075): counted apart, never as sent.
  const later = decided.filter((m) => pack.scheduled?.includes(m.candidateId)).length;
  const ready = decided.length - emailed;
  // messageHref builds the path from opaque ids, which typed routes cannot check.
  const messagePage = messageHref(pack.jobId, { pack: pack.packId }) as Route;
  const review = pack.mayDecide && (
    <>
      {ready > 0 && (
        <>
          {t('emailsReady', { count: ready })}{' '}
          <Link href={messagePage} className="underline underline-offset-2">
            {t('reviewSend', { count: ready })}
          </Link>{' '}
        </>
      )}
      {ready === 0 && later > 0 && <>{t('emailsScheduled', { count: later })} </>}
      {ready === 0 && emailed - failed - later > 0 && <>{t('emailsSent', { count: emailed - failed - later })} </>}
      {failed > 0 && (
        <>
          {t('emailsNotDelivered', { count: failed })}{' '}
          <Link href={messagePage} className="underline underline-offset-2">
            {t('seeNotDelivered')}
          </Link>{' '}
        </>
      )}
    </>
  );
  return (
    <section aria-labelledby="record-title">
      <Card>
        <div className="flex flex-col gap-3">
          <h3 ref={heading} id="record-title" tabIndex={-1} className="font-display text-card text-text">
            {t('title')}
          </h3>
          {pack.mayDecide && (
            // Mounted empty first, so the confirmation is announced when it arrives.
            <SuccessBanner>
              {recordedAt && (
                <>
                  {t('done', { date: recordedAt })} {review}
                  {schedule}
                </>
              )}
            </SuccessBanner>
          )}
          {recordedAt ? null : pack.decided ? (
            <p className="text-body text-text">
              {pack.decided.by
                ? t('recorded', { name: pack.decided.by, date: pack.decided.at })
                : t('recordedUnknown', { date: pack.decided.at })}{' '}
              {review}
              {schedule}
            </p>
          ) : !pack.mayDecide || !record ? (
            <p className="text-body text-text">{t('onlyOwner')}</p>
          ) : (
            <>
              <PreviewConfirmCard
                title={t('preview.title', { count: pack.members.length })}
                trigger={
                  <Button variant="primary" className="self-start">
                    {t('submit')}
                  </Button>
                }
                open={record.previewing}
                onOpenChange={(open) => (open ? record.onRecord() : record.onCancel())}
                closeLabel={tShare('close')}
                doneFocusRef={heading}
                consequence={t('preview.consequence')}
                confirmLabel={t('preview.confirm', { count: pack.members.length })}
                pendingLabel={t('preview.pending')}
                cancelLabel={t('preview.cancel')}
                errorMessage={t(`preview.${record.error ?? 'failed'}`)}
                onConfirm={record.onConfirm}
                onCancel={() => undefined}
              >
                {/* Nothing to copy to with one person (AIV-P1-787). */}
                {pack.members.length > 1 && (
                  <div className="mb-3 flex flex-col gap-2">
                    <Label htmlFor={`${fieldId}-starting`}>{t('preview.starting')}</Label>
                    <Textarea
                      id={`${fieldId}-starting`}
                      rows={2}
                      maxLength={NOTE_MAX}
                      value={record.starting}
                      onChange={(event) => record.onStartingChange(event.target.value)}
                    />
                    <Button variant="secondary" className="self-start" onClick={record.onCopy}>
                      {t('preview.copy')}
                    </Button>
                  </div>
                )}
                <ul className="flex flex-col divide-y divide-border">
                  {pack.members.map((m) => {
                    const decision = record.choices[m.candidateId];
                    const name = names.get(m.candidateId) ?? '';
                    const reasonId = `${fieldId}-reason-${m.candidateId}`;
                    const noReason = record.unreasoned.includes(m.candidateId);
                    return (
                      <li key={m.candidateId} className="flex flex-col gap-1 py-2">
                        <span className="font-bold">{name}</span>
                        <span className="text-meta text-text-2">
                          {/* shortcut: intake has one advance stage, named for Round 2; the line names it only when
                                Round 2 is the next round, so it never contradicts the label. Name the stage by round
                                when intake keeps one per round. */}
                          {decision === 'advance'
                            ? pack.nextRound?.n === 2
                              ? t('preview.stage', { decision: labels.advance, stage: tStage('round2_shortlist') })
                              : t('preview.advanceShortlist', { decision: labels.advance })
                            : decision === 'do_not_advance'
                              ? t('preview.stage', {
                                  decision: t('options.do_not_advance'),
                                  stage: tStage('not_advanced'),
                                })
                              : decision === 'hire'
                                ? t('preview.hire')
                                : t('preview.hold')}
                        </span>
                        <div className="mt-1 flex flex-col gap-2">
                          <Label htmlFor={reasonId}>{t('preview.reason', { name })}</Label>
                          <Textarea
                            // A confirm with this reason missing moves the focus here; the ref runs when it becomes this one's.
                            ref={record.focusReason === m.candidateId ? focusOnMount : undefined}
                            id={reasonId}
                            required
                            rows={2}
                            maxLength={NOTE_MAX}
                            aria-invalid={noReason || undefined}
                            aria-describedby={noReason ? `${reasonId}-error` : undefined}
                            value={record.reasons[m.candidateId] ?? ''}
                            onChange={(event) => record.onReasonChange(m.candidateId, event.target.value)}
                          />
                          {noReason && (
                            <span id={`${reasonId}-error`} role="alert" className="text-meta text-err-text">
                              {t('preview.reasonRequired', { name })}
                            </span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </PreviewConfirmCard>
            </>
          )}
        </div>
      </Card>
    </section>
  );
}
