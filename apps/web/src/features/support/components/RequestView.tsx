'use client';

import { RATINGS } from '@credalent/support';
import { defaultLocale, formatDate, formatDateTime } from '@credalent/i18n';
import { useTimeZone, useTranslations } from '@credalent/i18n/react';
import {
  ButtonRow,
  Breadcrumb,
  Button,
  Card,
  Dialog,
  DialogClose,
  DialogFooter,
  Field,
  MessageBubble,
  Note,
  PageHeader,
  Steps,
  Textarea,
} from '@credalent/ui';
import { Check, Send, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Fact } from './Fact.tsx';
import { stepOf, type MessageView, type RequestController, type RequestDetail } from '../domain/help.ts';

// AIV-P2-186: docs/01-design/artboards/R-Ticket.dc.html. Deviations:
// - no access request block ("Allow for 24 hours"): AIV-P5-060; no "Add a file": pictures come later;
// - "Is it solved?" shows only while the request is "Fixed", "How did we do?" once it is closed: the module takes each
//   only then; "Yes, thank you" is then the one primary button, and "Send" is secondary;
// - each message has "Remove text" (ADR-028 point 5), which the artboard does not draw;
// - "First answer" is support time (Monday to Friday, 09:00 to 18:00), the time the clock measures;
// - "Helping you" reads "Nobody yet" until somebody takes it.

function Message({ message, onRemove }: { message: MessageView; onRemove: () => void }) {
  const t = useTranslations('help.request');
  const th = useTranslations('help');
  const zone = useTimeZone();
  const you = message.from === 'you';
  const at = formatDateTime(message.createdAt, defaultLocale, zone);
  const who = you
    ? t('you')
    : message.from === 'team'
      ? message.author
        ? t('teamBy', { name: message.author })
        : t('team')
      : (message.author ?? t('colleague'));
  return (
    <MessageBubble
      mine={you}
      name={message.author ?? ''}
      meta={t('sentBy', { who, at })}
      actions={
        message.text !== null && (
          <Button variant="ghost" size="compact" onClick={onRemove} aria-label={t('removeName', { who, at })}>
            <Trash2 aria-hidden="true" className="size-4" />
            {t('remove')}
          </Button>
        )
      }
    >
      {message.text ?? th('removed')}
    </MessageBubble>
  );
}

export function RequestView({
  request,
  view,
  access,
  accessWaits = false,
}: {
  request: RequestDetail;
  view: RequestController;
  /** Support's request to look at the workspace (AIV-P5-060), for an admin; composed by the page. */
  access?: ReactNode;
  /** The access card waits for an answer: its button is then the page's one primary (DESIGN.md). */
  accessWaits?: boolean;
}) {
  const t = useTranslations('help.request');
  const th = useTranslations('help');
  const tb = useTranslations('breadcrumb');
  const zone = useTimeZone();
  const closed = request.status === 'closed';
  const fixed = request.status === 'fixed';
  const minutes = request.firstAnswerMinutes;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        breadcrumb={
          <Breadcrumb
            label={tb('label')}
            items={[
              <Link key="help" href="/app/help">
                {th('title')}
              </Link>,
              request.number,
            ]}
          />
        }
        title={request.title ?? th('removed')}
        description={t('sent', {
          number: request.number,
          at: formatDateTime(request.createdAt, defaultLocale, zone),
        })}
        actions={
          !closed && (
            <Button onClick={view.onClose} disabled={view.pending}>
              {t('close')}
            </Button>
          )
        }
      />
      <Steps
        label={t('stepsLabel')}
        doneLabel={t('done')}
        current={stepOf(request.status)}
        steps={[th('status.received'), th('status.working'), t('fixedStep'), th('status.closed')]}
      />
      {view.failed === 'change' && (
        <p role="alert" className="text-body font-bold text-err-text">
          {t('changeFailed')}
        </p>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-5">
          {access}
          <Card flush>
            <ol aria-label={t('conversation')} className="flex flex-col gap-5 p-6 max-sm:p-4">
              {request.messages.map((message) => (
                <Message
                  key={message.id ?? 'request'}
                  message={message}
                  onRemove={() => view.onRemoveOpen(message.id)}
                />
              ))}
            </ol>
            <div className="border-t border-border p-6 max-sm:p-4">
              {closed ? (
                <Note>{t('closedNote')}</Note>
              ) : (
                <form
                  noValidate
                  className="flex flex-col gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void view.onSend();
                  }}
                >
                  <Field label={t('reply')} help={th('new.doNotType')} error={view.missing && t('replyMissing')}>
                    {(control) => (
                      <Textarea
                        {...control}
                        rows={3}
                        maxLength={5000}
                        readOnly={view.pending}
                        value={view.reply}
                        onChange={(event) => view.onReplyChange(event.target.value)}
                      />
                    )}
                  </Field>
                  {view.failed === 'reply' && (
                    <p role="alert" className="text-body font-bold text-err-text">
                      {t('replyFailed')}
                    </p>
                  )}
                  <Button
                    type="submit"
                    variant={fixed || accessWaits ? 'secondary' : 'primary'}
                    disabled={view.pending}
                    className="self-end"
                  >
                    <Send aria-hidden="true" className="size-4" />
                    {t('send')}
                  </Button>
                </form>
              )}
            </div>
          </Card>
        </div>
        <div className="flex flex-col gap-5">
          {fixed && (
            <Card title={t('solved.title')} level={2} contentClassName="flex flex-wrap gap-2">
              <ButtonRow
                className="w-full"
                secondary={
                  <Button onClick={() => view.onSolved(false)} disabled={view.pending}>
                    {t('solved.no')}
                  </Button>
                }
                main={
                  <Button
                    variant={accessWaits ? 'secondary' : 'primary'}
                    onClick={() => view.onSolved(true)}
                    disabled={view.pending}
                  >
                    <Check aria-hidden="true" className="size-4" />
                    {t('solved.yes')}
                  </Button>
                }
              />
              {request.closesAt && (
                <p className="w-full text-meta text-text-3">
                  {t('solved.closes', { date: formatDate(request.closesAt, defaultLocale, zone) })}
                </p>
              )}
            </Card>
          )}
          {closed && (
            <Card title={t('rating.title')} level={2} contentClassName="flex flex-wrap gap-2">
              {RATINGS.map((rating) => (
                <Button
                  key={rating}
                  aria-pressed={request.rating === rating}
                  onClick={() => view.onRate(rating)}
                  disabled={view.pending}
                >
                  {request.rating === rating && <Check aria-hidden="true" className="size-4" />}
                  {t(`rating.${rating}`)}
                </Button>
              ))}
              <output className="w-full text-meta text-text-3">{request.rating && t('rating.thanks')}</output>
            </Card>
          )}
          <Card title={t('about.title')} level={2}>
            <dl className="flex flex-col gap-3 text-label">
              <Fact label={t('about.helper')}>{request.helper ?? t('about.nobody')}</Fact>
              <Fact label={t('about.firstAnswer')}>
                {minutes === null
                  ? t('about.notYet')
                  : t('about.duration', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })}
              </Fact>
              {request.job && <Fact label={t('about.job')}>{request.job}</Fact>}
              <Fact label={t('about.who')}>{t('about.youAndAdmins')}</Fact>
            </dl>
          </Card>
        </div>
      </div>
      <Dialog
        open={view.removing !== null}
        onOpenChange={(open) => !open && view.onRemoveCancel()}
        title={t('removeDialog.title')}
        description={t('removeDialog.body')}
        closeLabel={t('removeDialog.closeLabel')}
      >
        <DialogFooter
          cancel={
            <DialogClose asChild>
              <Button>{th('cancel')}</Button>
            </DialogClose>
          }
          main={
            <Button variant="destructive" onClick={() => void view.onRemove()} disabled={view.pending}>
              {t('remove')}
            </Button>
          }
        />
      </Dialog>
    </div>
  );
}
