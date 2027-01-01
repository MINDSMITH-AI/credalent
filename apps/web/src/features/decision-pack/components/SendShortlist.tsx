'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Card,
  Checkbox,
  Chip,
  Dialog,
  Input,
  Label,
  Note as NoteBox,
  PreviewConfirmCard,
  ReviewBadge,
  SegmentedControl,
  Textarea,
  buttonClassName,
  Avatar,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import type { BrandingView } from '@/features/branding/domain/branding.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { packHref } from '@/features/ranking/domain/pack.ts';
import { clientPageOf } from '../domain/client.ts';
import { NOTE_MAX } from '../domain/pack.ts';
import {
  defaultTicks,
  sendReason,
  type SendPage,
  type SendView,
  type ShortlistRow,
  type UnscoredRow,
} from '../domain/send.ts';
import { ClientGlance } from './ClientGlance.tsx';
import { ClientPage } from './ClientPage.tsx';
import { EmailPreview } from './EmailPreview.tsx';
import { PackList } from './PackList.tsx';
import { ReasonField } from './ReasonField.tsx';
import { SentShortlist } from './SentShortlist.tsx';

// AIV-P1-268: "Send the shortlist" in Simple mode, from board S.6 (docs/01-design/artboards/SimplePack.dc.html).
// Deviations, each with its reason:
// - "Send to …" and its preview are the 40 px standard, not the board's 48 px (DESIGN.md: `large` is for the website and
//   sign-in only, AIV-P1-462);
// - the title is an h2 under the shared job header's h1 and breadcrumb, which the board draws itself;
// - step 1's copy reads "until the client chooses Interview and the candidate accepts the introduction", not "until the
//   client says yes" (AGENTS.md 1.9); each row shows the score as "68 of 100", not the board's 52 px ring (AIV-P1-328: one
//   notation everywhere), without its claim range: this step lists what the client's page will show, and the stored
//   shortlist holds the backed score only, and the suggestion once, as its chip, not also in the line under the name;
// - only Interview and Verify first are listed until "Show everyone", which lists the rest: lower-ranked people stay
//   reachable (AGENTS.md 1.5); the board lists four and has no such control;
// - step 2's recipient is the job's hiring owner, "Hiring owner on this job": no job order or its reference
//   ("From job order FP-2211") is stored on a job yet; a job with none asks for a name and email instead;
// - "Send as" offers only "Secure link": a PDF cannot be revoked or expire (epic #958, "Not in this epic");
// - "Remind … automatically" is in step 2, before sending, as the reminder is stored with the link; the board draws it in
//   the sent card. Where email is off here (OUTBOUND) it is not offered, since no email would follow;
// - the assistant panel and its "Write the note for me" are not drawn: the assistant has no note-writing action yet;
// - after sending, the steps give way to the sent card, with "Send another shortlist" to start a new draft; the board
//   keeps the steps above it. "Earlier shortlists" lists the job's packs, each opening its page to record decisions;
// - AIV-P1-477: "Send to …" opens the shared preview-confirm card (people, addresses, how long the link works), so nothing
//   reaches a client by one click; the board sends at once. "Who goes in" lists the unscored, greyed, with why, and the
//   Decision block says "N interviewed" with a link to the ranking: no artboard draws either; the card's "Reason,
//   recorded in the audit log" (AIV-P1-517) is the share's audit note, which no artboard draws; where email leaves, the
//   card also shows the invitation email itself (AIV-P1-551, EmailPreview.tsx), which no artboard draws;
// - AIV-P1-329: the step's own "Decision" heading and its state (none, or who recorded and when) head the page; "Record
//   decision" opens the pack's page, where the preview-confirm card with each person's reason already is, as a decision
//   is recorded on a pack (none exists before one is made from the ranking); with no one at Interview or no approved
//   guide it says why and hides the steps it cannot complete. No artboard draws this block;
// - "Preview as Huda" opens the client's page (ClientPage.tsx, board S.7) in a dialog, its answers disabled, from the view
//   the send would store now (`previewShortlist`): nothing, not even a pack, exists before "Send" (AIV-P1-801);
// - each person's row says what their interviewers recommended (AIV-P1-801), which the board does not draw;
// - AIV-P1-471: under each ticked person, "Recommend <name> to the client", off by default; only those read
//   "Recommended" on the client's page. The board draws no such choice: it marked the first card, which read the
//   ranking's order as the recruiter's view (AGENTS.md 1.5).

// AIV-P1-515 (R-Pack 6.3, which screens.md maps to this route): this page stays Simple mode's S.6 (DESIGN.md "Simple
// mode", owner 5 Dec 2026) and takes R-Pack's "You record each decision. Credalent only suggests." under its title. R-Pack's
// summary cards, assistant strip, per-person Ring, chips, decision segments and "Why" are on the pack's own page
// (DecisionPack.tsx), where decisions are recorded: a decision needs a pack, and none exists here before "Send".

// A button with a long label ('Send to Head of Engineering') wraps on a phone instead of widening the page (200% zoom).
const WRAP_ON_PHONE = 'max-sm:h-auto max-sm:min-h-11 max-sm:whitespace-normal max-sm:py-2';

export function SendShortlist({ page, view, branding }: { page: SendPage; view: SendView; branding: BrandingView }) {
  const t = useTranslations('decisionPack.send');
  const tPack = useTranslations('decisionPack');
  const name = view.recipients[0]?.name.trim() || null;
  const preview = name ? t('preview', { name }) : t('previewNoName');
  const chosen = page.rows.filter((r) => view.ticked.has(r.candidateId));
  const glance = {
    workspace: page.workspace,
    client: page.client ?? name,
    job: page.job,
    answerBy: view.answerBy,
    members: chosen,
    branding,
  };
  const reason = page.guide
    ? view.ticked.size === 0 && !view.showSent
      ? sendReason(true, page.rows, page.interviewed, page.inPack)
      : null
    : 'noGuide';
  return (
    <div className="flex flex-col gap-6">
      <DecisionState page={page} reason={reason} />
      {reason !== 'noGuide' && (
        <>
          <div className="flex flex-col gap-1">
            <h3 className="font-display text-card text-text">
              {page.client ? t('title', { client: page.client }) : t('titleNoClient')}
            </h3>
            <p className="text-body text-text-2">{tPack('youDecide')}</p>
          </div>
          {view.undo === 'undone' && (
            <output className="block">
              <NoteBox>{t('undone')}</NoteBox>
            </output>
          )}
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-7 lg:grid-cols-[minmax(0,1fr)_360px]">
            <div className="flex flex-col gap-4">
              {view.showSent && page.sent ? (
                <SentShortlist page={page} sent={page.sent} view={view} />
              ) : (
                <>
                  <Step n={1} title={t('who')}>
                    <Candidates rows={page.rows} view={view} jobId={page.jobId} />
                    <Unscored rows={page.unscored} />
                  </Step>
                  {!reason && (
                    <>
                      <Step n={2} title={t('recipients')}>
                        <Recipients page={page} view={view} name={name} />
                      </Step>
                      <Step n={3} title={t('line')}>
                        <Note view={view} />
                      </Step>
                    </>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <ConfirmSend page={page} view={view} name={name} chosen={chosen} />
                    <Button className={WRAP_ON_PHONE} onClick={() => view.onPreview(true)}>
                      {preview}
                    </Button>
                    {view.ticked.size === 0 && (
                      <p id="send-off" className="text-meta text-text-2">
                        {t('tickSomeone')}
                      </p>
                    )}
                    {view.ticked.size > 0 && view.recipientIncomplete && (
                      <p id="send-off" className="text-meta text-text-2">
                        {t('recipientIncomplete')}
                      </p>
                    )}
                  </div>
                  {view.error && (
                    <div role="alert" className="flex flex-wrap items-center gap-3 text-body text-err-text">
                      {view.error === 'rawData' ? t('rawData') : t('failed')}
                      <Button size="compact" onClick={() => view.onConfirming(true)} disabled={!view.canSend}>
                        {t('tryAgain')}
                      </Button>
                    </div>
                  )}
                </>
              )}
              {page.earlier.length > 0 && (
                <section aria-labelledby="earlier-shortlists" className="flex flex-col gap-2 pt-2">
                  <h3 id="earlier-shortlists" className="font-display text-card text-text">
                    {t('earlier')}
                  </h3>
                  <PackList jobId={page.jobId} packs={page.earlier} />
                </section>
              )}
            </div>
            <aside
              className="flex flex-col gap-3 lg:sticky lg:top-[calc(var(--sticky-offset)+1rem)]"
              aria-labelledby="client-sees"
            >
              <span id="client-sees" className="text-meta font-bold text-text-2">
                {name ? t('sees', { name }) : t('seesNoName')}
              </span>
              <ClientGlance {...glance} />
              <Button size="compact" className="self-start" onClick={() => view.onPreview(true)}>
                {t('openPreview')}
              </Button>
            </aside>
          </div>
        </>
      )}
      <Dialog
        open={view.previewing}
        onOpenChange={view.onPreview}
        title={preview}
        closeLabel={tPack('share.close')}
        className="sm:max-w-295"
      >
        {/* The client's page itself (AIV-P1-269), its answers disabled: the view the send would store now (AIV-P1-801).
            With nobody ticked there is no one to read, so only the page around them is drawn. */}
        {chosen.length > 0 && view.clientPage.status !== 'ready' ? (
          <p role={view.clientPage.status === 'failed' ? 'alert' : 'status'} className="text-body text-text">
            {t(view.clientPage.status === 'failed' ? 'previewFailed' : 'previewLoading')}
          </p>
        ) : (
          <ClientPage
            choices={null}
            logoSrc={branding.logoSrc}
            brand={{ color: branding.brandColor, onColor: branding.onBrand }}
            page={
              chosen.length > 0 && view.clientPage.status === 'ready'
                ? clientPageOf({ ...view.clientPage.view, accent: branding.accent })
                : {
                    workspace: page.workspace,
                    accent: branding.accent,
                    client: glance.client,
                    job: page.job,
                    location: page.location,
                    applicants: page.applicants,
                    notAssessed: page.notAssessed,
                    interviewed: false,
                    // The scoring guide's count: every ranked row is scored on all of it.
                    competencyCount: page.rows[0]?.atLevel.of,
                    answerBy: view.answerBy,
                    recruiter: page.sender || null,
                    note: view.note.trim() || null,
                    members: [],
                  }
            }
          />
        )}
      </Dialog>
    </div>
  );
}

/**
 * "Send to {client}" (AIV-P1-477): the shared preview-confirm card, so nothing reaches a client by one click. It names
 * the people, each recipient's address, how long the link works and what the client can do with it. Send stays off
 * until someone is ticked and every recipient has a name and a valid email.
 */
function ConfirmSend({
  page,
  view,
  name,
  chosen,
}: {
  page: SendPage;
  view: SendView;
  name: string | null;
  chosen: readonly ShortlistRow[];
}) {
  const t = useTranslations('decisionPack.send');
  const tShare = useTranslations('decisionPack.share');
  const label = name ? t('send', { name }) : t('sendNoName');
  return (
    <PreviewConfirmCard
      title={name ? t('confirmTitle', { name }) : t('confirmTitleNoName')}
      trigger={
        <Button
          variant="primary"
          className={WRAP_ON_PHONE}
          disabled={!view.canSend}
          aria-describedby={view.ticked.size === 0 || view.recipientIncomplete ? 'send-off' : undefined}
        >
          {label}
        </Button>
      }
      open={view.confirming}
      onOpenChange={view.onConfirming}
      closeLabel={tShare('close')}
      consequence={page.outbound ? t('confirmEmailed') : t('confirmLinked')}
      confirmLabel={label}
      pendingLabel={t('sending')}
      cancelLabel={tShare('cancel')}
      errorMessage={t('failed')}
      confirmDisabled={!view.reason.trim()}
      onConfirm={view.onSend}
      onCancel={() => {}}
    >
      <p className="text-body font-bold text-text">{t('nothingChanges')}</p>
      <ul className="flex flex-col gap-2 text-body text-text">
        <li>{t('confirmPeople', { count: chosen.length, names: chosen.map((r) => r.name ?? '').join(', ') })}</li>
        <li>{t('confirmTo', { emails: view.recipients.map((r) => r.email.trim()).join(', ') })}</li>
        <li>{t('confirmLink', { days: page.linkDays })}</li>
        <li>{t('confirmSummaries')}</li>
      </ul>
      <EmailPreview email={view.email} to={view.recipients.map((r) => r.email.trim())} />
      <ReasonField value={view.reason} onChange={view.onReasonChange} />
    </PreviewConfirmCard>
  );
}

/** The step's heading and where the decision stands, with why Send is off when it is (AIV-P1-329). */
function DecisionState({ page, reason }: { page: SendPage; reason: ReturnType<typeof sendReason> }) {
  const t = useTranslations('decisionPack.send');
  const tRecord = useTranslations('decisionPack.record');
  const { decision } = page;
  return (
    <section aria-labelledby="decision-state" className="flex flex-col items-start gap-3">
      <h2 id="decision-state" className="font-display text-section text-text">
        {t('decisionTitle')}
      </h2>
      <p className="text-body text-text">
        {decision.state === 'recorded'
          ? decision.by
            ? tRecord('recorded', { name: decision.by, date: decision.at })
            : tRecord('recordedUnknown', { date: decision.at })
          : t('decisionNone')}
      </p>
      {decision.state === 'none' &&
        (decision.packId ? (
          // packHref builds the path from opaque ids, which typed routes cannot check.
          <Link href={packHref(page.jobId, decision.packId) as Route} className={buttonClassName('secondary')}>
            {t(decision.mayDecide ? 'recordDecision' : 'openDecisionPack')}
          </Link>
        ) : (
          <p className="max-w-[72ch] text-body text-text-2">{t('noPack')}</p>
        ))}
      {reason && (
        <output className="block max-w-[72ch] text-body text-text">
          {reason === 'interviewed' || reason === 'inPack' ? t(reason, { count: page[reason] }) : t(reason)}{' '}
          {reason === 'interviewed' && (
            // The ranking opens filtered to "Chosen for interview"; its "Add to decision pack" adds them.
            <Link
              href={`${jobPageHref(page.jobId, 'candidates')}?stage=interview` as Route}
              className="underline underline-offset-2"
            >
              {t('toRanking')}
            </Link>
          )}
          {reason === 'noGuide' && (
            <Link href={jobPageHref(page.jobId, 'rubric') as Route} className="underline underline-offset-2">
              {t('toGuide')}
            </Link>
          )}
        </output>
      )}
    </section>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  const id = useId();
  return (
    <Card as="section" aria-labelledby={id} contentClassName="flex items-start gap-5 max-sm:flex-col max-sm:gap-3">
      <span
        aria-hidden="true"
        className="grid size-8.5 shrink-0 place-items-center rounded-full bg-panel font-mono font-bold text-on-panel"
      >
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <h3 id={id} className="font-display text-card text-text">
          {title}
        </h3>
        {children}
      </div>
    </Card>
  );
}

/** Step 1: Interview and Verify first, then everyone on "Show everyone", in rank order. */
function Candidates({ rows, view, jobId }: { rows: ShortlistRow[]; view: SendView; jobId: string }) {
  const t = useTranslations();
  if (rows.length === 0)
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-body text-text-2">{t('decisionPack.send.noneRanked')}</p>
        {/* jobPageHref builds the path from the job id, which typed routes cannot check. */}
        <Link href={jobPageHref(jobId, 'candidates') as Route} className={buttonClassName('secondary')}>
          {t('decisionPack.toRanking')}
        </Link>
      </div>
    );
  const first = rows.filter((r) => r.suggestion === 'interview' || r.suggestion === 'verifyFirst');
  const listed = view.everyone ? rows : first;
  return (
    <>
      <ul className="flex flex-col gap-2">
        {listed.map((r) => (
          <Card as="li" tone="inset" key={r.candidateId}>
            <Checkbox
              className="w-full gap-4 max-sm:gap-2"
              checked={view.ticked.has(r.candidateId)}
              onChange={(event) => view.onTick(r.candidateId, event.target.checked)}
              label={
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1 py-2">
                  <span className="font-mono text-section font-bold text-text">
                    {t('score.ofHundred', { score: r.match })}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-bold text-text">{r.name ?? t('ranking.unnamed')}</span>
                    <span className="text-meta text-text-2">
                      {r.verified === null
                        ? t('decisionPack.send.verifiedNone')
                        : t('decisionPack.send.verified', { percent: r.verified })}
                    </span>
                    {/* What each interviewer recommended, in words (AIV-P1-801): it informs, and nobody is left out. */}
                    {r.interviewers.map((said) => (
                      <span key={`${said.round}:${said.recommendation}`} className="text-meta text-text">
                        {t('decisionPack.summary.interviewer', {
                          round: said.roundName ?? t('interviews.roundNumber', { n: said.round }),
                          recommendation: t(`scorecard.recommendations.${said.recommendation}`, { round: said.round }),
                        })}
                      </span>
                    ))}
                  </span>
                  <ReviewBadge review={r.suggestion} label={t(`ranking.suggestion.${r.suggestion}`)} />
                </span>
              }
            />
            {view.ticked.has(r.candidateId) && (
              <Checkbox
                // Indented under the person's tick from `sm` up; flush on a phone, so 200% zoom never scrolls sideways.
                className="pb-2 sm:ms-8"
                checked={view.recommended.has(r.candidateId)}
                onChange={(event) => view.onRecommend(r.candidateId, event.target.checked)}
                label={t('decisionPack.send.recommend', { name: r.name ?? t('ranking.unnamed') })}
              />
            )}
          </Card>
        ))}
      </ul>
      {rows.length > first.length && (
        <Button
          size="compact"
          className={`self-start ${WRAP_ON_PHONE}`}
          aria-expanded={view.everyone}
          onClick={view.onEveryone}
        >
          {view.everyone
            ? t('decisionPack.send.showFewer')
            : t('decisionPack.send.showEveryone', { count: rows.length })}
        </Button>
      )}
      {defaultTicks(rows).length > 0 && <p className="text-meta text-text-2">{t('decisionPack.send.ticked')}</p>}
    </>
  );
}

/** Who cannot go in yet (AIV-P1-477): greyed, with why and what to do, so nobody silently drops off the list. */
function Unscored({ rows }: { rows: UnscoredRow[] }) {
  const t = useTranslations();
  if (rows.length === 0) return null;
  return (
    <ul aria-label={t('decisionPack.send.unscoredLabel')} className="flex flex-col gap-1 text-meta text-text-2">
      {rows.map((r) => (
        <li key={r.candidateId}>
          <span className="font-bold">{r.name ?? t('ranking.unnamed')}</span>
          {' · '}
          {t(r.noEvidence ? 'decisionPack.send.noEvidenceYet' : 'decisionPack.send.notAssessedYet')}
        </li>
      ))}
    </ul>
  );
}

/** Step 2: the hiring owner offered first, more in copy (each their own link), how it goes and the answer-by day. */
function Recipients({ page, view, name }: { page: SendPage; view: SendView; name: string | null }) {
  const t = useTranslations('decisionPack.send');
  const tShare = useTranslations('decisionPack.share');
  const id = useId();
  return (
    <>
      {!page.recipient && <p className="text-body text-text-2">{t('noRecipient')}</p>}
      {view.recipients.map((row, i) => {
        const errors = view.errors[i] ?? {};
        if (row.owner)
          return (
            <Card key={row.key} tone="inset" contentClassName="flex flex-wrap items-center gap-4">
              <Avatar name={row.name} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-bold text-text">{row.name}</span>
                <span className="text-meta break-all text-text-2">{row.email}</span>
              </span>
              <Chip>{t('fromJob')}</Chip>
            </Card>
          );
        const legend = tShare('person', { n: i + 1 });
        return (
          <Card as="fieldset" tone="inset" key={row.key} legend={legend} contentClassName="flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-${row.key}-name`}>{tShare('clientName')}</Label>
              <Input
                id={`${id}-${row.key}-name`}
                maxLength={120}
                autoComplete="off"
                aria-invalid={errors.name || undefined}
                aria-describedby={errors.name ? `${id}-${row.key}-name-error` : undefined}
                value={row.name}
                onChange={(event) => view.onRecipientChange(i, 'name', event.target.value)}
                onBlur={() => view.onRecipientBlur(i, 'name')}
              />
              {errors.name && error(`${id}-${row.key}-name-error`, tShare('nameRequired'))}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-${row.key}-email`}>{tShare('clientEmail')}</Label>
              <Input
                id={`${id}-${row.key}-email`}
                type="email"
                maxLength={254}
                autoComplete="off"
                aria-invalid={errors.email ? true : undefined}
                aria-describedby={errors.email ? `${id}-${row.key}-email-error` : undefined}
                value={row.email}
                onChange={(event) => view.onRecipientChange(i, 'email', event.target.value)}
                onBlur={() => view.onRecipientBlur(i, 'email')}
              />
              {errors.email &&
                error(
                  `${id}-${row.key}-email-error`,
                  errors.email === 'duplicate' ? tShare('emailDuplicate') : tShare('emailInvalid'),
                )}
            </div>
            {view.recipients.length > 1 && (
              <Button
                size="compact"
                className="self-start"
                aria-label={tShare('removeFor', { who: legend })}
                onClick={() => view.onRemove(i)}
              >
                {tShare('remove')}
              </Button>
            )}
          </Card>
        );
      })}
      {view.onAdd && (
        <Button size="compact" className={`self-start ${WRAP_ON_PHONE}`} onClick={view.onAdd}>
          {t('addCopy')}
        </Button>
      )}
      <div className="flex flex-wrap items-start gap-x-8 gap-y-5">
        {/* One way to send, so plain text, not a one-option control. */}
        <p className="flex flex-col gap-2">
          <span className="text-meta font-bold text-text-2">{t('sendAs')}</span>
          <span>{t('secureLink')}</span>
        </p>
        <SegmentedControl
          legend={t('answerBy')}
          options={page.answerBy.map((day) => ({
            value: day,
            label: <span className="whitespace-nowrap">{t('day', { date: new Date(`${day}T12:00:00Z`) })}</span>,
          }))}
          value={view.answerBy}
          onValueChange={view.onAnswerBy}
        />
      </div>
      {page.outbound && (
        <Checkbox
          checked={view.remind}
          onChange={(event) => view.onRemind(event.target.checked)}
          label={name ? t('remind', { name }) : t('remindNoName')}
        />
      )}
    </>
  );
}

function error(errorId: string, text: string) {
  return (
    <span id={errorId} className="text-meta text-err-text">
      {text}
    </span>
  );
}

/** Step 3: the pack note, signed by the recruiter at the top of the client's page. */
function Note({ view }: { view: SendView }) {
  const t = useTranslations('decisionPack.send');
  const id = useId();
  return (
    <>
      <Label htmlFor={id}>{t('noteLabel')}</Label>
      <Textarea
        id={id}
        rows={3}
        className="max-w-3xl resize-y"
        aria-describedby={`${id}-hint${view.noteTooLong ? ` ${id}-error` : ''}`}
        aria-invalid={view.noteTooLong || undefined}
        value={view.note}
        onChange={(event) => view.onNote(event.target.value)}
      />
      <span id={`${id}-hint`} className="text-meta text-text-2">
        {t('noteHint')}
      </span>
      {view.noteTooLong && (
        <span id={`${id}-error`} className="text-meta text-err-text">
          {t('noteTooLong', { max: NOTE_MAX })}
        </span>
      )}
    </>
  );
}
