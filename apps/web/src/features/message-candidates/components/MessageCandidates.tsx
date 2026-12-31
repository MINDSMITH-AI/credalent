'use client';

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  ButtonRow,
  CardHead,
  Accordion,
  Agent,
  ArrowRightIcon,
  Button,
  buttonClassName,
  Card,
  CheckIcon,
  Chip,
  ClockIcon,
  Input,
  Label,
  PageHeader,
  PreviewConfirmCard,
  SegmentedControl,
  SuccessBanner,
  Textarea,
  Tile,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useRef } from 'react';
import { WHEN, type Kind, type MessagePage, type MessageView, type When } from '../domain/message.ts';
import { MessagePreview } from './MessagePreview.tsx';
import { Recipients } from './Recipients.tsx';

// AIV-P1-515: ported to the Credalent Blue artboard R-Message 6.5 (docs/01-design/artboards/R-Message.dc.html): "Drafted
// from your decisions. Nothing is sent until you press Send." in the head, the assistant strip, and the card of
// messages by group ("Through to the next round", "Not taken forward"), each row with its tile, the people, their
// count and its draft quoted, opening that message below. Deviations, each with its reason:
// - inside the job's own frame (AIV-P1-495): the job header above holds the page's one h1 and the breadcrumb, so this
//   title is the page's h2 and R-Message's own breadcrumb is not drawn (one h1, one breadcrumb landmark);
// - "Send all N" (AIV-P1-515) opens the shared PreviewConfirmCard listing each group, its people, subject and message,
//   and sends only on Confirm, which marks the request `confirmed` (the server re-checks every recipient, the pack decision,
//   authorisation and the OUTBOUND gate); it runs the single send's checks and audit per group
//   (`sendAllIn`). No per-group "Send": each message keeps its own "Review and send" below (AIV-P2-074); the group's
//   button, "Write this message", opens it; the card says when the emails go ("Send now" or tomorrow at 09:00, the
//   workspace's zone), as the single message's "When" does;
// - "Still deciding" lists the people recorded as Hold, not drawn with a quoted draft or "Send": a Hold has no decision
//   email (AIV-P2-073, AGENTS.md 1.5) and no use case changes a decided pack's decision, so there is no "Hold/Pass"
//   button either (a decided pack is final, `pack_decided`); the artboard's "still reviewing" draft is not invented;
// - no "Drafted by Credalent" chip: the drafts are the workspace's templates, not the assistant's, and violet is for
//   the assistant only;
// - the strip's question opens Ask Credalent (`onAsk`, from useAskAssistant; no strip for a member who may not ask); its
//   tool is the artboard's `send_interview_invitation`, shown as drawn beside "Make the rejection warmer", though that
//   MCP tool sends interview invitations, not decision emails: no MCP tool drafts or sends a decision email yet.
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
  const back = (
    <Link href={page.rankingHref as Route} className={buttonClassName('ghost')}>
      {view?.sent ? t('backToRanking') : t('cancel')}
    </Link>
  );
  return (
    <>
      <PageHeader
        step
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
          suggestions={[{ id: tNav('assistant.suggestions.job.1'), label: tNav('assistant.suggestions.job.1') }]}
          onSelect={onAsk}
          actions={[tNav('mcp.titles.send_interview_invitation')]}
        />
      )}
      {view && page.decisions && <Groups page={page} view={view} sender={page.sender} />}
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
function Groups({ page, view, sender }: { page: MessagePage; view: MessageView; sender: string }) {
  const t = useTranslations('messageCandidates');
  const zone = zoneLabel(useTimeZone());
  const groups = (['advance', 'not_advanced'] as const).flatMap((kind) => {
    const people = page.decisions?.[kind] ?? [];
    return people.length ? [{ kind, people }] : [];
  });
  const holding = page.decisions?.hold ?? [];
  if (!groups.length && !holding.length) return null;
  const all = view.all;
  // The artboard's order: through, still deciding, not taken forward.
  const row = (want: 'advance' | 'not_advanced') =>
    groups
      .filter((g) => g.kind === want)
      .map(({ kind, people }) => (
        <Accordion
          key={kind}
          title={<h3>{t(`groups.${kind}`)}</h3>}
          meta={people.map((p) => p.name ?? t('unnamed')).join(' · ')}
          toggleLabel={t('groups.show', { group: t(`groups.${kind}`) })}
          leading={
            <Tile tone={kind === 'advance' ? 'ok' : 'brand'}>
              {kind === 'advance' ? <CheckIcon className="size-4.5" /> : <ArrowRightIcon className="size-4.5" />}
            </Tile>
          }
          action={<Chip>{t('groups.people', { count: people.length })}</Chip>}
        >
          <p className="whitespace-pre-line text-body text-text">
            {t('groups.quote', { text: view.drafts[kind].text })}
          </p>
          {view.kind !== kind && (
            <Button size="compact" className="self-start" onClick={() => view.onKind(kind)}>
              {t('groups.write')}
            </Button>
          )}
        </Accordion>
      ));
  return (
    <Card as="section" flush aria-labelledby="message-groups">
      <CardHead
        level={2}
        id="message-groups"
        title={t('groups.title', { messages: groups.length, people: groups.reduce((n, g) => n + g.people.length, 0) })}
        action={
          // Several people only: one is sent by "Review and send" below (AIV-P1-787).
          all.canSend &&
          all.count > 1 && (
            <PreviewConfirmCard
              open={all.open}
              onOpenChange={all.onOpenChange}
              trigger={<Button variant="secondary">{t('groups.sendAll', { count: all.count })}</Button>}
              closeLabel={t('confirm.close')}
              title={t('groups.sendAllTitle', { count: all.count })}
              consequence={t('groups.sendAllConsequence', { sender, workspace: page.workspace })}
              confirmLabel={t('groups.sendAllConfirm', { count: all.count })}
              pendingLabel={t('confirm.pending')}
              cancelLabel={t('confirm.back')}
              errorMessage={t(`errors.${all.error ?? 'failed'}`)}
              onConfirm={all.onSend}
              onCancel={() => undefined}
            >
              <p className="mb-4 text-meta text-text-2">
                {t('groups.sendAllWhen', { when: t(`when.${view.when}`, { zone }) })}
              </p>
              <ul className="flex flex-col gap-4">
                {all.groups.map((g) => (
                  <li key={g.kind} className="flex flex-col gap-1">
                    <h3 className="text-card text-text">{t(`groups.${g.kind}`)}</h3>
                    <p className="text-meta text-text-2">
                      {t('groups.recipients', { names: g.people.map((p) => p.name ?? t('unnamed')).join(' · ') })}
                    </p>
                    <p className="text-meta text-text-2">{g.subject}</p>
                    <p className="whitespace-pre-line text-body text-text">{t('groups.quote', { text: g.text })}</p>
                  </li>
                ))}
              </ul>
            </PreviewConfirmCard>
          )
        }
      />
      {/* Opened from the ranking: these groups are the recorded decisions, not the people selected there. */}
      {page.selection && (
        <p className="px-6 pb-3 text-meta text-text-2">{t('groups.notSelection', { count: page.selection.length })}</p>
      )}
      {row('advance')}
      {holding.length > 0 && (
        <Accordion
          title={<h3>{t('groups.hold')}</h3>}
          meta={holding.map((p) => p.name ?? t('unnamed')).join(' · ')}
          toggleLabel={t('groups.show', { group: t('groups.hold') })}
          leading={
            <Tile tone="brand">
              <ClockIcon className="size-4.5" />
            </Tile>
          }
          action={<Chip>{t('groups.people', { count: holding.length })}</Chip>}
        >
          <p className="text-body text-text">{t('groups.holdNote')}</p>
        </Accordion>
      )}
      {row('not_advanced')}
    </Card>
  );
}

function Form({ page, view, back }: { page: MessagePage; view: MessageView; back: React.ReactNode }) {
  const t = useTranslations('messageCandidates');
  const zone = zoneLabel(useTimeZone());
  const own = view.kind === 'own';
  const later = view.when === 'tomorrow';
  const checks = useRef<HTMLHeadingElement>(null);
  return (
    <div className="flex flex-col gap-6">
      <Card>
        <div className="flex flex-col gap-3">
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
            <section aria-labelledby="message" className="flex flex-col gap-4">
              <h2 id="message" className="font-display text-section text-text">
                {t('messageLegend')}
              </h2>
              <div className="flex flex-col gap-2">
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
              <div className="flex flex-col gap-2">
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
              <fieldset className="flex flex-wrap items-center gap-2">
                <legend className="float-start me-2 text-meta text-text-2">{t('fieldsLabel')}</legend>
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
            <section aria-labelledby="checks" className="flex flex-col gap-4">
              <h2 ref={checks} id="checks" tabIndex={-1} className="font-display text-section text-text">
                {t('checks.title')}
              </h2>
              <ul className="flex flex-col gap-2">
                {[
                  t('checks.header'),
                  t('checks.subject'),
                  t('checks.own'),
                  t('checks.replies', { name: page.sender }),
                ].map((line) => (
                  <li key={line} className="flex items-start gap-3 text-body text-text">
                    <CheckIcon className="mt-1 size-4 shrink-0" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
              {page.outbound && !view.sent && (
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
              {!view.sent && (
                <ButtonRow
                  cancel={back}
                  main={
                    page.outbound && (
                      <PreviewConfirmCard
                        title={t('confirm.title')}
                        trigger={
                          <Button variant="primary" disabled={!view.canReview}>
                            {t('review')}
                          </Button>
                        }
                        open={view.open}
                        onOpenChange={view.onOpenChange}
                        closeLabel={t('confirm.close')}
                        doneFocusRef={checks}
                        consequence={t('confirm.consequence', { sender: page.sender, workspace: page.workspace })}
                        confirmLabel={t('confirm.send')}
                        pendingLabel={t('confirm.pending')}
                        cancelLabel={t('confirm.back')}
                        errorMessage={t(`errors.${view.error ?? 'failed'}`)}
                        onConfirm={view.onSend}
                        onCancel={() => undefined}
                      >
                        {/* Over the page, the dialog itself says who gets what, and when. */}
                        <div className="flex flex-col gap-1">
                          <p>
                            {t('groups.recipients', {
                              names: view.people
                                .filter((p) => p.reachable && !p.delivery)
                                .map((p) => p.name ?? t('unnamed'))
                                .join(' · '),
                            })}
                          </p>
                          <p>{view.subject}</p>
                          <p className="text-meta text-text-2">
                            {t('groups.sendAllWhen', { when: t(`when.${view.when}`, { zone }) })}
                          </p>
                        </div>
                      </PreviewConfirmCard>
                    )
                  }
                />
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
