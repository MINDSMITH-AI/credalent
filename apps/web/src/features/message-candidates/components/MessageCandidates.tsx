'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Accordion,
  Agent,
  Button,
  buttonClassName,
  Card,
  CheckIcon,
  Chip,
  Input,
  Label,
  PageHeader,
  PreviewBanner,
  SegmentedControl,
  SuccessBanner,
  Textarea,
  Tile,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { WHEN, type Kind, type MessagePage, type MessageView, type When } from '../domain/message.ts';
import { MessagePreview } from './MessagePreview.tsx';
import { Recipients } from './Recipients.tsx';

// AIV-P1-515: ported to the Credalent Blue artboard R-Message 6.5 (docs/01-design/artboards/R-Message.dc.html): "Drafted
// from your decisions. Nothing is sent until you press Send." in the head, the assistant strip, and the card of
// messages by group ("Through to the next round", "Not taken forward"), each row with its tile, the people, their
// count and its draft quoted, opening that message below. Deviations, each with its reason:
// - no "Still deciding" group: a Hold has no decision email (AIV-P2-073);
// - no "Send all 3" and no per-group "Send": each message keeps its own "Review and send" and preview-confirm, as the
//   send of one message is one audited send (AIV-P2-074); the group's button, "Write this message", opens it below;
// - no "Drafted by Credalent" chip: the drafts are the workspace's templates, not the assistant's, and violet is for
//   the assistant only;
// - the strip's question opens Ask Credalent (`onAsk`, from useAskAssistant; no strip for a member who may not ask); its
//   tool is the artboard's `send_interview_invitation`.
// Message candidates (AIV-P2-073, AIV-P2-074), board 6.5: docs/01-design/artboards/Message.dc.html. Deviations:
// - "Edit branding" (to the workspace settings' branding) is shown to admins only: settings are theirs;
// - "What are you sending?" and "When" are the shared SegmentedControl (a radio group), not pressed buttons; the kinds
//   offered are only those with someone to send to: a decision with nobody recorded, or "Your own message" with nobody
//   selected; "When" is absent where Credalent sends no email (there is nothing to schedule), and "Tomorrow at 09:00"
//   names the workspace's own time zone ("Gulf time" for Dubai);
// - after a scheduled send the banner says when it goes and where to cancel it, not "Sent." (AIV-P2-075);
// - no "Their evidence" personal field: an email says the decision and the next step only (rule 1.6's limits, ticket);
//   "Round details" is the job's next round from its plan, the same for everyone;
// - "decision is recorded", not "a hiring owner has recorded": the recruiter or an admin records (AIV-P1-217);
// - no "· English" or "· Arabic" on each person and no "See the Arabic layout": Arabic copies are AIV-P5-020;
// - "Copy email" on each person, and no "Review and send", where Credalent sends no email (OUTBOUND off, AIV-P1-212);
//   someone with no email on record says so and is left out of the send;
// - the preview is the email's own plain text from the real template, in the product's type, not the email's HTML (as
//   the pack's "Email the results" preview), and "Preview as" names people in full;
// - no assistant panel: AI wording help is AIV-P2-E06.

export function MessageCandidates({
  page,
  view,
  onAsk,
}: {
  page: MessagePage;
  view: MessageView | null;
  /** Opens Ask Credalent with the strip's question; without it (a member who may not ask) no strip is drawn. */
  onAsk?: ((question: string) => void) | undefined;
}) {
  const t = useTranslations('messageCandidates');
  const tNav = useTranslations();
  const breadcrumb = (
    <nav aria-label={tNav('jobHeader.breadcrumb')} className="flex flex-wrap gap-1.5 text-meta text-text-2">
      <Link href="/app/jobs" className="underline underline-offset-2 hover:text-text">
        {tNav('shell.nav.jobs')}
      </Link>
      <span aria-hidden="true">{'/'}</span>
      {/* Built from an opaque id, which typed routes cannot check. */}
      <Link
        href={jobPageHref(page.jobId, 'candidates') as Route}
        className="underline underline-offset-2 hover:text-text"
      >
        {page.job}
      </Link>
      <span aria-hidden="true">{'/'}</span>
      <span aria-current="page">{t('title')}</span>
    </nav>
  );
  const back = (
    <Link href={page.rankingHref as Route} className={buttonClassName('ghost')}>
      {view?.sent ? t('backToRanking') : t('cancel')}
    </Link>
  );
  return (
    <>
      <PageHeader
        breadcrumb={breadcrumb}
        title={t('title')}
        description={
          <>
            {t('drafted', { job: page.job })}
            <span className="block">{t('lead', { workspace: page.workspace })}</span>
          </>
        }
        actions={
          page.mayBrand && (
            <Link href="/app/settings#branding" className={buttonClassName('secondary')}>
              {t('editBranding')}
            </Link>
          )
        }
      />
      {onAsk && (
        <Agent
          prompt={t('agent.prompt')}
          suggestions={[{ id: t('agent.warmer'), label: t('agent.warmer') }]}
          onSelect={onAsk}
          tool="send_interview_invitation"
        />
      )}
      {view && page.decisions && <Groups page={page} view={view} />}
      {!view ? (
        <p className="text-body text-text">
          {t('nothing')} {back}
        </p>
      ) : (
        <Form page={page} view={view} back={back} />
      )}
    </>
  );
}

/** R-Message's card of messages by group: one row per decision email with someone in it, its draft quoted. */
function Groups({ page, view }: { page: MessagePage; view: MessageView }) {
  const t = useTranslations('messageCandidates');
  const groups = (['advance', 'not_advanced'] as const).flatMap((kind) => {
    const people = page.decisions?.[kind] ?? [];
    return people.length ? [{ kind, people }] : [];
  });
  if (!groups.length) return null;
  return (
    <Card as="section" flush aria-labelledby="message-groups">
      <h2 id="message-groups" className="px-6 pt-6 pb-4 text-section text-text">
        {t('groups.title', { messages: groups.length, people: groups.reduce((n, g) => n + g.people.length, 0) })}
      </h2>
      {groups.map(({ kind, people }) => (
        <Accordion
          key={kind}
          title={<h3>{t(`groups.${kind}`)}</h3>}
          meta={people.map((p) => p.name ?? t('unnamed')).join(' · ')}
          toggleLabel={t('groups.show', { group: t(`groups.${kind}`) })}
          leading={
            <Tile tone={kind === 'advance' ? 'ok' : 'brand'}>
              {kind === 'advance' ? <CheckIcon className="size-4.5" /> : <ArrowIcon />}
            </Tile>
          }
          action={<Chip>{t('groups.people', { count: people.length })}</Chip>}
        >
          <p className="whitespace-pre-line text-body text-text">
            {t('groups.quote', { text: page.drafts[kind].text })}
          </p>
          {view.kind !== kind && (
            <Button size="compact" className="self-start" onClick={() => view.onKind(kind)}>
              {t('groups.write')}
            </Button>
          )}
        </Accordion>
      ))}
    </Card>
  );
}

const ArrowIcon = () => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-4.5"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M5 12h14M12 5l7 7-7 7" />
  </svg>
);

function Form({ page, view, back }: { page: MessagePage; view: MessageView; back: React.ReactNode }) {
  const t = useTranslations('messageCandidates');
  const zone = zoneLabel(useTimeZone());
  const own = view.kind === 'own';
  const later = view.when === 'tomorrow';
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <div className="flex flex-col gap-2.5">
          <SegmentedControl
            legend={t('kindLegend')}
            options={view.kinds.map((k) => ({ value: k, label: t(`kinds.${k}`) }))}
            value={view.kind}
            onValueChange={(k) => view.onKind(k as Kind)}
          />
          <p className="text-meta text-text-2">{own ? t('ownHint') : t('decisionLead')}</p>
          {!page.outbound && <p className="text-meta text-text-2">{t('emailOffLead')}</p>}
        </div>
      </Card>
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[5_1_440px] flex-col gap-4">
          <Recipients page={page} kind={view.kind} people={view.people} onCopy={page.outbound ? null : view.onCopy} />
          {!page.outbound && (
            <output className="block text-body text-text">
              {view.copied &&
                (view.copied.ok ? t('copied', { name: view.copied.name ?? t('unnamed') }) : t('copyFailed'))}
            </output>
          )}
          <Card>
            <section aria-labelledby="message" className="flex flex-col gap-3.5">
              <h2 id="message" className="text-section text-text">
                {t('messageLegend')}
              </h2>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="message-subject">{t('subject')}</Label>
                <Input
                  id="message-subject"
                  value={view.subject}
                  maxLength={200}
                  aria-invalid={!!view.subjectError}
                  {...(view.subjectError && { 'aria-describedby': 'message-subject-error' })}
                  onChange={(e) => view.onSubject(e.target.value)}
                />
                {view.subjectError && (
                  <p id="message-subject-error" role="alert" className="text-meta text-err-text">
                    {t('errors.subject')}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="message-text">{t('opening')}</Label>
                <Textarea
                  ref={view.opening}
                  id="message-text"
                  rows={own ? 6 : 3}
                  maxLength={5000}
                  value={view.text}
                  aria-describedby="message-text-hint"
                  onChange={(e) => view.onText(e.target.value)}
                />
                <span id="message-text-hint" className="text-meta text-text-2">
                  {own ? t('ownHint') : t('decisionHint')}
                </span>
              </div>
              <fieldset className="flex flex-wrap items-center gap-1.5">
                <legend className="float-start me-1.5 text-meta text-text-2">{t('fieldsLabel')}</legend>
                {view.fields.map((field) => (
                  <Button
                    key={field}
                    size="compact"
                    aria-label={t('insert', { field: t(`fields.${field}`) })}
                    onClick={() => view.onInsert(field)}
                  >
                    {t(`fields.${field}`)}
                  </Button>
                ))}
              </fieldset>
            </section>
          </Card>
          <Card>
            <section aria-labelledby="checks" className="flex flex-col gap-3.5">
              <h2 id="checks" className="text-section text-text">
                {t('checks.title')}
              </h2>
              <ul className="flex flex-col gap-2">
                {[
                  t('checks.header'),
                  t('checks.subject'),
                  t('checks.own'),
                  t('checks.replies', { name: page.sender }),
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2.5 text-body text-text">
                    <CheckIcon className="mt-1 size-4 shrink-0" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
              {page.outbound && !view.sent && !view.open && (
                <SegmentedControl
                  legend={t('when.legend')}
                  options={WHEN.map((w) => ({ value: w, label: t(`when.${w}`, { zone }) }))}
                  value={view.when}
                  onValueChange={(w) => view.onWhen(w as When)}
                />
              )}
              {/* Mounted empty with the page where sending is on, so "Sent." is announced when it arrives. */}
              {page.outbound && (
                <SuccessBanner>
                  {view.sent && (
                    <>
                      {later ? t('scheduled', { zone }) : t('sent')}{' '}
                      <Link href={page.rankingHref as Route} className="underline underline-offset-2">
                        {t('backToRanking')}
                      </Link>
                    </>
                  )}
                </SuccessBanner>
              )}
              {view.open ? (
                <PreviewBanner
                  title={t('confirm.title')}
                  consequence={t('confirm.consequence', { sender: page.sender, workspace: page.workspace })}
                  confirmLabel={t('confirm.send')}
                  pendingLabel={t('confirm.pending')}
                  cancelLabel={t('confirm.back')}
                  errorMessage={t(`errors.${view.error ?? 'failed'}`)}
                  onConfirm={view.onSend}
                  onCancel={() => view.onOpenChange(false)}
                />
              ) : (
                !view.sent && (
                  <div className="flex flex-wrap gap-2">
                    {page.outbound && (
                      <Button variant="primary" disabled={!view.canReview} onClick={() => view.onOpenChange(true)}>
                        {t('review')}
                      </Button>
                    )}
                    {back}
                  </div>
                )
              )}
              {!view.open && view.error && (
                <p role="alert" className="text-meta text-err-text">
                  {t(`errors.${view.error}`)}
                </p>
              )}
            </section>
          </Card>
        </div>
        <div className="flex min-w-0 flex-[4_1_380px] flex-col">
          <MessagePreview view={view} sender={page.sender} workspace={page.workspace} />
        </div>
      </div>
    </div>
  );
}
