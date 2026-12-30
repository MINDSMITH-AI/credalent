'use client';

// One support request (AIV-P2-188), ported from A-Ticket.dc.html. Deviations:
// - No "Drafted from the problem report" and no drafted reply: a draft would go through redaction in @credalent/ai,
//   later.
// - No "Add a file": pictures and files come later.
// - No "Look inside their workspace" panel: AIV-P5-060 (#1369).
// - The header's time is to the first answer, the one clock there is (ADR-028 point 10), not "left to solve"; once
//   answered it says so.
// - "Mark as solved" is secondary and "Send and solve" the one primary button (DESIGN.md).
// - "Take it" sits beside "Pass to someone" while nobody has the request (owner, AIV-P2-187).
// - A candidate's question (AIV-P2-194) takes one answer, which solves it: they cannot write back, so "Send, wait for
//   them" and "Mark as solved" are left out, and there are no company facts.
// - "Page" shows the route the request was sent from, ids left out, not a page name; "Browser" the browser's own text.
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { STATUSES, type Rating } from '@credalent/support';
import {
  ButtonRow,
  Breadcrumb,
  Button,
  Card,
  Chip,
  Dialog,
  MessageBubble,
  PageHeader,
  PreviewConfirmCard,
  SegmentedControl,
  Steps,
  Textarea,
  FieldError,
} from '@credalent/ui';
import { Check, Clock, FileText, Lock, Send, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useId, type ReactNode, type Ref } from 'react';
import type {
  AssignTarget,
  ReplyView,
  SavedAnswer,
  SolveView,
  SupportConversationMessage,
  SupportDetail,
  TakeNotice,
  GroupView,
} from '../domain/support.ts';
import { Notice, SupportError, useTimeLeft } from './SupportParts.tsx';
import { ProblemCard } from './SupportProblems.tsx';

type Props = {
  request: SupportDetail;
  answers: SavedAnswer[];
  reply: ReplyView;
  group: GroupView;
  solve: SolveView;
  taking: boolean;
  notice: TakeNotice;
  onTake: (requestId: string) => void;
  onAssign: (target: AssignTarget) => void;
  /** "Support access" for the request's workspace (AIV-P5-060), composed by the page. */
  access?: ReactNode;
};

export function SupportRequestView({
  request,
  answers,
  reply,
  group,
  solve,
  taking,
  notice,
  onTake,
  onAssign,
  access,
}: Props) {
  const t = useTranslations('ops.support');
  const tr = useTranslations('ops.support.request');
  const timeLeft = useTimeLeft();
  const closed = request.status === 'closed';
  const title = request.title ?? t('removed');
  const asker = request.candidate ? t('candidate', { ending: request.candidate }) : (request.asker ?? t('noName'));
  const holder =
    request.assigneeUserId === null
      ? tr('nobody')
      : request.assigneeUserId === request.me
        ? t('you')
        : (request.assigneeName ?? t('noName'));
  return (
    <>
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={tr('breadcrumb')}
            items={[
              <Link key="support" href="/ops/support">
                {t('title')}
              </Link>,
              request.number,
            ]}
          />
        }
        title={title}
        description={tr(request.candidate ? 'summaryCandidate' : 'summary', {
          number: request.number,
          asker,
          company: request.company ?? t('noCompany'),
          stuck: t(`stuck.${request.stuck}`),
          holder,
        })}
        actions={
          <>
            <Chip tone="info" icon={<Clock aria-hidden="true" />}>
              {request.minutesLeft === null
                ? t(request.waiting ? 'waitingForThem' : 'answered')
                : tr('toAnswer', { time: timeLeft(request.minutesLeft) })}
            </Chip>
            {!closed && request.assigneeUserId === null && (
              <Button variant="secondary" disabled={taking} onClick={() => onTake(request.id)}>
                {t('take')}
              </Button>
            )}
            {!closed && (
              <Button variant="secondary" onClick={() => onAssign(request)}>
                <UserPlus aria-hidden="true" className="size-4" />
                {tr('pass')}
              </Button>
            )}
            {!closed && request.status !== 'fixed' && !request.candidate && (
              <PreviewConfirmCard
                title={tr('solve.title', { number: request.number })}
                trigger={
                  <Button variant="secondary">
                    <Check aria-hidden="true" className="size-4" />
                    {tr('solve.open')}
                  </Button>
                }
                open={solve.open}
                onOpenChange={solve.onOpenChange}
                closeLabel={t('dialog.close')}
                confirmLabel={tr('solve.confirm')}
                pendingLabel={tr('solve.pending')}
                cancelLabel={t('dialog.cancel')}
                errorMessage={tr('solve.failed')}
                onConfirm={solve.onConfirm}
                onCancel={() => {}}
              >
                <p>{tr('solve.body', { asker })}</p>
              </PreviewConfirmCard>
            )}
          </>
        }
      />
      <Notice notice={notice} />
      <Steps
        label={tr('progress')}
        doneLabel={tr('done')}
        steps={STATUSES.map((status) => t(`statuses.${status}`))}
        current={STATUSES.indexOf(request.status)}
      />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <Card flush>
          <ol aria-label={tr('conversation')} className="flex flex-col gap-5 p-6 max-sm:p-4">
            <Message
              message={{
                id: request.id,
                kind: 'member',
                author: request.candidate ? asker : request.asker,
                text: request.askerText,
                createdAt: request.createdAt,
              }}
            />
            {request.messages.map((message) => (
              <Message key={message.id} message={message} />
            ))}
          </ol>
          <div className="flex flex-col gap-3 border-t border-border px-6 py-4 max-sm:px-4">
            {closed && !reply.text && !reply.error ? (
              <p className="text-meta text-text-2">{tr('closed')}</p>
            ) : (
              <Composer
                reply={reply}
                answers={answers}
                asker={request.candidate ? tr('theCandidate') : (request.asker?.split(' ')[0] ?? t('noName'))}
                candidate={request.candidate !== null}
              />
            )}
          </div>
        </Card>
        <div className="flex flex-col gap-5">
          <Sent request={request} />
          {request.facts && <Facts facts={request.facts} />}
          {access}
          <ProblemCard request={request} view={group} />
        </div>
      </div>
    </>
  );
}

function Message({ message }: { message: SupportConversationMessage }) {
  const t = useTranslations('ops.support');
  const zone = zoneLabel(useTimeZone());
  const author = message.author ?? t('noName');
  const meta = t('request.by', { author, at: message.createdAt, zone });
  const text = message.text ?? t('removed');
  if (message.kind === 'note')
    return (
      <li className="rounded-control border border-dashed border-warn-border bg-warn-bg px-4 py-3">
        <p className="flex items-center gap-2 text-meta font-bold text-warn-text">
          <Lock aria-hidden="true" className="size-3.5" />
          {t('request.teamOnly')}
        </p>
        <p className="mt-1 text-body whitespace-pre-wrap wrap-anywhere text-text">{text}</p>
        <p className="text-meta text-text-2">{meta}</p>
      </li>
    );
  return (
    <MessageBubble mine={message.kind === 'team'} name={message.author ?? ''} meta={meta}>
      {text}
    </MessageBubble>
  );
}

// shortcut: the picker lists every saved answer; page it as the answers dialog is once a team keeps more than ten.
function Composer({
  reply,
  answers,
  asker,
  candidate,
}: {
  reply: ReplyView & { formRef?: Ref<HTMLFormElement> };
  answers: SavedAnswer[];
  asker: string;
  candidate: boolean;
}) {
  const t = useTranslations('ops.support.request');
  const ts = useTranslations('ops.support');
  const tForm = useTranslations('forms');
  const note = reply.mode === 'note';
  const errorId = useId();
  return (
    <form ref={reply.formRef} className="flex flex-col gap-3" onSubmit={(event) => event.preventDefault()}>
      <SegmentedControl
        legend={<span className="sr-only">{t('write')}</span>}
        value={reply.mode}
        onValueChange={reply.onModeChange}
        options={[
          { value: 'reply', label: t('replyTo', { name: asker }) },
          { value: 'note', label: t('note') },
        ]}
      />
      {note && (
        <p className="flex items-center gap-2 text-meta font-bold text-warn-text">
          <Lock aria-hidden="true" className="size-3.5" />
          {t('teamOnly')}
        </p>
      )}
      <Textarea
        aria-label={t(note ? 'yourNote' : 'yourMessage')}
        rows={4}
        maxLength={5000}
        readOnly={reply.pending}
        value={reply.text}
        onChange={(e) => reply.onTextChange(e.target.value)}
        {...(reply.missing && { 'aria-invalid': true, 'aria-describedby': errorId })}
      />
      {reply.missing && <FieldError id={errorId}>{t(note ? 'writeNote' : 'writeMessage')}</FieldError>}
      <SupportError error={reply.error} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Dialog
          title={ts('answers.title')}
          closeLabel={ts('dialog.close')}
          open={reply.answersOpen}
          onOpenChange={reply.onAnswersOpenChange}
          trigger={
            <Button variant="ghost" disabled={reply.pending}>
              <FileText aria-hidden="true" className="size-4" />
              {t('savedAnswer')}
            </Button>
          }
        >
          {answers.length === 0 ? (
            <p className="text-meta text-text-2">{ts('answers.empty')}</p>
          ) : (
            <ul className="flex flex-col">
              {answers.map((answer) => (
                <li key={answer.id} className="flex items-center gap-2 border-t border-border py-2">
                  <span className="min-w-0 flex-1 truncate text-body text-text">{answer.title}</span>
                  <Button
                    variant="secondary"
                    disabled={reply.pending}
                    aria-label={ts('answers.useNamed', { title: answer.title })}
                    onClick={() => reply.onPickAnswer(answer.text)}
                  >
                    {ts('answers.use')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Dialog>
        <ButtonRow
          secondary={
            !note &&
            !candidate && (
              <Button variant="secondary" disabled={reply.pending} onClick={() => reply.onSend(false)}>
                {t('sendWait')}
              </Button>
            )
          }
          main={
            note ? (
              <Button variant="primary" disabled={reply.pending} onClick={reply.onNote}>
                {tForm('save')}
              </Button>
            ) : (
              <Button variant="primary" disabled={reply.pending} onClick={() => reply.onSend(true)}>
                <Send aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                {t('sendSolve')}
              </Button>
            )
          }
        />
      </div>
    </form>
  );
}

function Rows({ title, rows }: { title: string; rows: [string, ReactNode][] }) {
  return (
    <Card as="section" level={2} title={title}>
      <dl className="flex flex-col">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3 border-t border-border py-2">
            <dt className="text-meta text-text-2">{label}</dt>
            <dd className="min-w-0 text-end text-meta font-bold wrap-anywhere text-text">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function Sent({ request }: { request: SupportDetail }) {
  const t = useTranslations('ops.support.request.sent');
  const zone = zoneLabel(useTimeZone());
  const { page, browser, errorReference, jobId, time } = request.context;
  const none = t('none');
  return (
    <Rows
      title={t('title')}
      rows={[
        [t('page'), page ?? none],
        [t('browser'), browser ?? none],
        [t('error'), errorReference ?? none],
        ...(jobId ? ([[t('job'), jobId]] as [string, ReactNode][]) : []),
        [t('when'), t('at', { at: time ? new Date(time) : request.createdAt, zone })],
      ]}
    />
  );
}

function Facts({ facts }: { facts: NonNullable<SupportDetail['facts']> }) {
  const t = useTranslations('ops.support.request.facts');
  const ts = useTranslations('ops.support');
  const { company, plan, trialEndsOn, members, requestsThisMonth, lastRating } = facts;
  const trial = trialEndsOn && t('trial', { date: new Date(`${trialEndsOn}T00:00:00Z`) });
  // A plan that may not be shown has no line: "No plan" would be untrue.
  const planText = plan === undefined ? null : (plan ?? (trial || t('noPlan')));
  return (
    <Rows
      title={company ?? ts('noCompany')}
      rows={[
        ...(planText ? [[t('plan'), planText] as [string, ReactNode]] : []),
        [t('members'), members ?? t('unknown')],
        [t('requests'), requestsThisMonth],
        [t('rated'), lastRating ? t(`ratings.${lastRating satisfies Rating}`) : t('notRated')],
      ]}
    />
  );
}
