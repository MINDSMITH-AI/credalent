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
// - "Page" shows the path the request was sent from, not a page name; "Browser" the browser's own text.
import { useTimeZone, useTranslations, zoneLabel } from '@credalent/i18n/react';
import { STATUSES, type Rating } from '@credalent/support';
import {
  Avatar,
  Button,
  Card,
  Chip,
  Dialog,
  PageHeader,
  PreviewConfirmCard,
  SegmentedControl,
  Steps,
  Textarea,
} from '@credalent/ui';
import { Check, Clock, FileText, Lock, Send, UserPlus } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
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
import { SupportError, useTimeLeft } from './SupportParts.tsx';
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
};

export function SupportRequestView({ request, answers, reply, group, solve, taking, notice, onTake, onAssign }: Props) {
  const t = useTranslations('ops.support');
  const tr = useTranslations('ops.support.request');
  const timeLeft = useTimeLeft();
  const closed = request.status === 'closed';
  const title = request.title ?? t('removed');
  const asker = request.asker ?? t('noName');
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
          <nav aria-label={tr('breadcrumb')} className="flex gap-1.5 text-meta text-text-2">
            <Link href="/ops/support" className="text-action-text underline underline-offset-2">
              {t('title')}
            </Link>
            <span aria-hidden="true">{'/'}</span>
            <span>{request.number}</span>
          </nav>
        }
        title={title}
        description={tr('summary', {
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
            {!closed && request.status !== 'fixed' && (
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
      {notice && 'takenBy' in notice ? (
        <p role="alert" className="text-meta font-bold text-warn-text">
          {t('takenBy', { name: notice.takenBy ?? t('noName') })}
        </p>
      ) : (
        <SupportError error={notice?.error ?? null} />
      )}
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
                author: request.asker,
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
              <Composer reply={reply} answers={answers} asker={request.asker?.split(' ')[0] ?? t('noName')} />
            )}
          </div>
        </Card>
        <div className="flex flex-col gap-5">
          <Sent request={request} />
          <Facts request={request} />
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
        <p className="flex items-center gap-1.5 text-meta font-bold text-warn-text">
          <Lock aria-hidden="true" className="size-3.5" />
          {t('request.teamOnly')}
        </p>
        <p className="mt-1 text-body whitespace-pre-wrap wrap-anywhere text-text">{text}</p>
        <p className="text-meta text-text-2">{meta}</p>
      </li>
    );
  const team = message.kind === 'team';
  return (
    <li className={`flex items-end gap-2.5 ${team ? 'justify-end' : ''}`}>
      {!team && <Avatar name={author} />}
      <div className={`flex max-w-[78%] flex-col gap-1 ${team ? 'items-end' : 'items-start'}`}>
        <p
          className={`rounded-card px-4 py-3 text-body whitespace-pre-wrap wrap-anywhere ${
            team ? 'bg-action text-on-action' : 'bg-surface-subtle text-text'
          }`}
        >
          {text}
        </p>
        <span className="text-meta text-text-2">{meta}</span>
      </div>
    </li>
  );
}

function Composer({ reply, answers, asker }: { reply: ReplyView; answers: SavedAnswer[]; asker: string }) {
  const t = useTranslations('ops.support.request');
  const ts = useTranslations('ops.support');
  const note = reply.mode === 'note';
  return (
    <>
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
        <p className="flex items-center gap-1.5 text-meta font-bold text-warn-text">
          <Lock aria-hidden="true" className="size-3.5" />
          {t('teamOnly')}
        </p>
      )}
      <Textarea
        aria-label={t(note ? 'yourNote' : 'yourMessage')}
        rows={4}
        maxLength={5000}
        value={reply.text}
        onChange={(e) => reply.onTextChange(e.target.value)}
      />
      <SupportError error={reply.error} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Dialog
          title={ts('answers.title')}
          closeLabel={ts('dialog.close')}
          open={reply.answersOpen}
          onOpenChange={reply.onAnswersOpenChange}
          trigger={
            <Button variant="ghost">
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
        <div className="flex flex-wrap gap-2">
          {note ? (
            <Button variant="primary" disabled={reply.pending} onClick={reply.onNote}>
              {t('saveNote')}
            </Button>
          ) : (
            <>
              <Button variant="secondary" disabled={reply.pending} onClick={() => reply.onSend(false)}>
                {t('sendWait')}
              </Button>
              <Button variant="primary" disabled={reply.pending} onClick={() => reply.onSend(true)}>
                <Send aria-hidden="true" className="size-4 rtl:-scale-x-100" />
                {t('sendSolve')}
              </Button>
            </>
          )}
        </div>
      </div>
    </>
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

function Facts({ request }: { request: SupportDetail }) {
  const t = useTranslations('ops.support.request.facts');
  const ts = useTranslations('ops.support');
  const { company, plan, trialEndsOn, members, requestsThisMonth, lastRating } = request.facts;
  return (
    <Rows
      title={company ?? ts('noCompany')}
      rows={[
        [t('plan'), plan ?? (trialEndsOn ? t('trial', { date: new Date(`${trialEndsOn}T00:00:00Z`) }) : t('noPlan'))],
        [t('members'), members ?? t('unknown')],
        [t('requests'), requestsThisMonth],
        [t('rated'), lastRating ? t(`ratings.${lastRating satisfies Rating}`) : t('notRated')],
      ]}
    />
  );
}
