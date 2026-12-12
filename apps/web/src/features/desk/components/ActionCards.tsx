'use client';
// AIV-P1-266, AIV-P1-506: My desk's "Needs you" card, from the Credalent Blue artboard R-Desk 2.1
// (docs/01-design/artboards/R-Desk.dc.html): one Accordion row per thing that needs the member today, each with a Tile,
// its job, one action and a chevron that opens its age and any status. Deviations, each with its reason:
// - the artboard's "All N tasks" link and its per-row tool names (get_ranking ...) are left out: no page lists every task
//   and a row's detail holds only what the desk already loaded; the rows are the desk's own items, not the artboard's;
// - a row's Tile is one of three icons (check, send, clock) by kind, err-toned for a request not delivered, not one
//   icon per task kind;
// - "Review" is not the first row's primary button: the one primary button of the view is "Add CVs" in the head, so every
//   row's action is a secondary button;
// - AIV-P1-333: every card has one shape, a title, one line of context and a button with a specific verb ("Review 2
//   evidence requests", "Record Round 1 decision"), so the board's big figure and lowercase label ("2 / waiting on
//   evidence") are dropped: the count is in the verb; no card's button reads "Open". The title is "Waiting on
//   evidence", not the ticket's "Waiting on proof": "proof" is a banned word (packages/i18n bannedWords.json);
// - "Round N complete" (every scorecard of the job's latest round in, no decision recorded) and "Not yet assessed"
//   ("Run first pass on N", which opens the Inbox where its preview runs it) are not on the board (AIV-P1-333);
// - "Invite all N" opens the job's ranking with the shared choose-for-interview preview open for those people
//   (AIV-P1-114): nobody changes stage and nobody is contacted until a person confirms with a reason;
// - "Review N evidence requests" (the board's "Send a reminder") opens the job's evidence page, where each request's
//   state is shown: no member-triggered reminder exists yet (the follow-up worker reminds on its own, AIV-P1-040);
// - "Send shortlist" opens the shortlist pack, which shares it: the send-shortlist page is AIV-P1-268;
// - the items the old desk kept "Waiting on you" stay as further cards with their old titles (scoring
//   guides to approve or returned, scorecards, requests not delivered, applications to triage, client decisions and
//   evidence answered), so nothing is lost; "Send again" still opens its inline preview, which sends nothing until the
//   person confirms (AIV-P1-170);
// - the action is the shared Button's `wrap` size (at least 44 px, text at the start edge), not the board's 40 px
//   centred one-line button: a long label ("Review the scoring guide") must wrap at 200% zoom (WCAG 1.4.10,
//   AIV-P1-458); JobCards and QueueRow do the same.

import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import {
  Accordion,
  Button,
  Card,
  CheckIcon,
  ClockIcon,
  PreviewBanner,
  SendIcon,
  StatusBadge,
  SuccessBanner,
  Tile,
  buttonClassName,
  type TileTone,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { scorecardHref } from '@/features/interviews/domain/interviews.ts';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import { packHref } from '@/features/ranking/domain/pack.ts';
import type { AnsweredItem, ClientLinkItem, ResendView, YouItem } from '../domain/desk.ts';

/** The ICU `named` select for a candidate who may not be named yet. */
const named = (candidate: string | null) => ({ named: candidate ? 'yes' : 'no', name: candidate ?? '' });

type Action = { href: string; label: string; name?: string } | { onClick: () => void; label: string; name?: string };

const ICONS = { check: CheckIcon, send: SendIcon, clock: ClockIcon } as const;

function ActionCard({
  title,
  context,
  badge,
  action,
  age,
  icon = 'check',
  tone = 'brand',
}: {
  title: string;
  context: string;
  badge?: ReactNode;
  action?: Action | undefined;
  /** Calendar days waiting; null for an item with no age (a client decision, an answered request). */
  age?: number | null;
  icon?: keyof typeof ICONS;
  tone?: TileTone;
}) {
  const t = useTranslations('desk');
  const Icon = ICONS[icon];
  const button =
    action &&
    ('href' in action ? (
      // The hrefs are built from opaque ids, which typed routes cannot check.
      <Link href={action.href as Route} aria-label={action.name} className={buttonClassName('secondary', 'wrap')}>
        {action.label}
      </Link>
    ) : (
      <Button variant="secondary" size="wrap" aria-label={action.name} onClick={action.onClick}>
        {action.label}
      </Button>
    ));
  return (
    <li>
      <Accordion
        title={title}
        meta={context}
        leading={
          <Tile tone={tone}>
            <Icon className="size-4.5" />
          </Tile>
        }
        action={button}
        toggleLabel={t('showDetail', { title })}
      >
        {badge}
        <p className="text-meta text-text-2">
          {age === null || age === undefined ? t('simple.waitingOnYou') : t('simple.waiting', { days: age })}
        </p>
      </Accordion>
    </li>
  );
}

/**
 * What needs the member today (AIV-P1-266): the candidates to invite, the evidence waiting on proof and the shortlists
 * to send, then the kept items of AIV-P2-017 in age order, the client decisions received (AIV-P2-015) and the answered
 * evidence requests (AIV-P1-042). An undelivered request's "Send again" opens `resend`'s preview (AIV-P1-170).
 */
export function ActionCards({
  items,
  clients,
  answered,
  resend,
  embedded = false,
}: {
  items: YouItem[];
  clients: ClientLinkItem[];
  answered: AnsweredItem[];
  resend?: ResendView;
  /** Inside a page section that names it (Value's "Needs a human decision"): no region or heading of its own. */
  embedded?: boolean;
}) {
  const t = useTranslations('desk');
  const timeZone = useTimeZone();
  const shown = items.filter((item) => !(item.kind === 'undelivered' && resend?.sent.includes(item.requestId)));
  const opened = resend?.opened;
  const Wrapper = embedded ? 'div' : 'section';
  return (
    <Wrapper {...(!embedded && { 'aria-labelledby': 'needs-you' })} className="flex flex-col gap-4">
      {/* Mounted empty from the start: a status region that mounts with its text in it is often not announced. */}
      <SuccessBanner>{resend?.done && t('resend.sent', named(resend.done.candidate))}</SuccessBanner>
      {opened && resend && (
        <PreviewBanner
          key={opened.requestId}
          title={t('resend.title', named(opened.candidate))}
          consequence={t('resend.consequence')}
          confirmLabel={t('sendAgain')}
          pendingLabel={t('resend.pending')}
          cancelLabel={t('resend.cancel')}
          errorMessage={t('resend.failed')}
          onConfirm={resend.onConfirm}
          onCancel={resend.onCancel}
        >
          <p className="text-body">{t('resend.job', { job: opened.job })}</p>
          <p className="mt-2 text-meta text-text-2">{t('resend.message')}</p>
          <p className="mt-1 text-body whitespace-pre-wrap">{opened.message}</p>
        </PreviewBanner>
      )}
      {shown.length + clients.length + answered.length > 0 && (
        <Card flush>
          {!embedded && (
            <h2 id="needs-you" className="px-6 py-4 text-card text-text">
              {t('simple.needsYou')}
            </h2>
          )}
          <ul>
            {shown.map((item) => {
              switch (item.kind) {
                case 'interview': {
                  const count = item.applicationIds.length;
                  const label = t('simple.inviteAll', { count });
                  return (
                    <ActionCard
                      key={item.key}
                      age={item.age}
                      title={t('simple.interview')}
                      context={item.job}
                      action={{
                        href: `/app/jobs/${item.jobId}/candidates?invite=${item.applicationIds.join(',')}`,
                        label,
                        name: t('simple.inviteAllLabel', { count, job: item.job }),
                      }}
                    />
                  );
                }
                case 'proof':
                  return (
                    <ActionCard
                      key={item.key}
                      age={item.age}
                      icon="clock"
                      title={t('simple.proof')}
                      context={t('simple.requested', { job: item.job, days: item.age })}
                      action={{
                        href: `/app/jobs/${item.jobId}/evidence`,
                        label: t('simple.reviewRequests', { count: item.count }),
                        name: t('simple.reviewRequestsLabel', { count: item.count, job: item.job }),
                      }}
                    />
                  );
                case 'pack':
                  return (
                    <ActionCard
                      key={item.key}
                      age={item.age}
                      icon="send"
                      title={t('simple.shortlist')}
                      context={item.client ? t('simple.clientWaiting', { client: item.client }) : item.job}
                      action={{
                        href: packHref(item.jobId, item.packId),
                        label: t('simple.sendShortlist'),
                        name: t('simple.nextLabel', { action: t('simple.sendShortlist'), job: item.job }),
                      }}
                    />
                  );
                case 'roundDone':
                  return (
                    <ActionCard
                      key={item.key}
                      age={item.age}
                      title={t('simple.roundDone', { round: item.round })}
                      context={item.job}
                      action={{
                        href: jobPageHref(item.jobId, 'pack'),
                        label: t('simple.recordDecision', { round: item.round }),
                        name: t('simple.nextLabel', {
                          action: t('simple.recordDecision', { round: item.round }),
                          job: item.job,
                        }),
                      }}
                    />
                  );
                case 'rubric':
                case 'ownerRubric':
                  return (
                    <ActionCard
                      key={item.key}
                      age={item.age}
                      title={t('rubricToApprove')}
                      context={t(item.kind === 'rubric' ? 'rubricContext' : 'ownerRubricContext', {
                        job: item.job,
                        version: item.version,
                      })}
                      badge={
                        item.kind === 'rubric' &&
                        item.returned && <StatusBadge status="needsValidation" label={t('returned')} />
                      }
                      action={{
                        href: `/app/jobs/${item.jobId}/rubric`,
                        label: t('reviewRubric'),
                        name: t('reviewRubricLabel', { job: item.job }),
                      }}
                    />
                  );
                case 'scorecard': {
                  const at = item.scheduledAt ? new Date(item.scheduledAt) : null;
                  return (
                    <ActionCard
                      key={item.key}
                      age={item.age}
                      title={t('scorecard', { round: item.round, ...named(item.candidate) })}
                      context={t('scorecardContext', {
                        job: item.job,
                        when: item.today ? 'today' : at ? 'past' : 'none',
                        at: at ?? new Date(0),
                        zone: zoneLabel(timeZone),
                      })}
                      action={{
                        href: scorecardHref(item.interviewId),
                        label: t('completeScorecard'),
                        name: t('completeScorecardLabel', { round: item.round, job: item.job }),
                      }}
                    />
                  );
                }
                case 'undelivered':
                  return (
                    <ActionCard
                      key={item.key}
                      age={item.age}
                      icon="send"
                      tone="err"
                      title={t('undelivered', named(item.candidate))}
                      context={t('undeliveredContext', { job: item.job, failure: item.failure })}
                      action={
                        resend && {
                          onClick: () => resend.onOpen(item),
                          label: t('sendAgain'),
                          name: t('sendAgainLabel', { job: item.job }),
                        }
                      }
                    />
                  );
                case 'timeOffer':
                  return (
                    <ActionCard
                      key={item.key}
                      age={item.age}
                      icon="clock"
                      title={t(item.at ? 'timePicked' : 'timesGone', named(item.candidate))}
                      context={
                        item.at
                          ? t('timePickedContext', { job: item.job, at: new Date(item.at), zone: zoneLabel(timeZone) })
                          : t(item.undelivered ? 'timesUndeliveredContext' : 'timesGoneContext', { job: item.job })
                      }
                      action={{
                        href: '/app/interviews',
                        label: t('openInterviews'),
                        name: t('openInterviewsFor', { ...named(item.candidate), job: item.job }),
                      }}
                    />
                  );
                case 'triage':
                  return (
                    <ActionCard
                      key={item.key}
                      age={item.age}
                      title={t(item.pending > 0 ? 'notAssessed' : 'triage')}
                      context={
                        item.pending > 0
                          ? t('notAssessedContext', { count: item.pending })
                          : t('triageContext', { count: item.count })
                      }
                      action={{
                        href: '/app/inbox',
                        label:
                          item.pending > 0
                            ? t('runFirstPass', { count: item.pending })
                            : t('reviewApplications', { count: item.count }),
                      }}
                    />
                  );
              }
            })}
            {clients.map((item) => (
              <ActionCard
                key={item.shareId}
                title={t('clientDecisionsFor', { job: item.job })}
                context={t('clientDecisionsFrom', { client: item.client })}
                action={{
                  href: item.href,
                  label: t('reviewClientDecisions'),
                  name: t('reviewClientDecisionsLabel', { job: item.job }),
                }}
              />
            ))}
            {answered.map((item) => (
              <ActionCard
                key={item.requestId}
                title={t('answeredBy', named(item.candidate))}
                context={item.job}
                badge={
                  item.refused > 0 && (
                    <StatusBadge status="needsValidation" label={t('refusedFiles', { count: item.refused })} />
                  )
                }
                action={{
                  href: item.href,
                  label: t('reviewAnswer'),
                  name: t('reviewAnswerLabel', named(item.candidate)),
                }}
              />
            ))}
          </ul>
        </Card>
      )}
    </Wrapper>
  );
}
