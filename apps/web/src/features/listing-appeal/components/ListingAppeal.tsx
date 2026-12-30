'use client';

// "Appeal a decision", opened from the decision email (AIV-P5-062). No artboard draws it: AModeration.dc.html says only
// "Owners are told the decision and the reason, and can appeal." It is one card under the job's header, which holds the
// breadcrumb and the h1, on the Forms rule (label above, one primary button).
import { useTranslations } from '@credalent/i18n/react';
import { ButtonRow, Button, buttonClassName, Card, Field, Note, Textarea } from '@credalent/ui';
import { Send } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import type { AppealFormView, AppealPage } from '../domain/appeal.ts';

export function ListingAppeal({ page, view }: { page: AppealPage; view: AppealFormView }) {
  const t = useTranslations('listingAppeal');
  const formRef = useRef<HTMLFormElement>(null);
  // The shared field error has no live region: a blank send moves focus to the field, which reads it.
  useEffect(() => {
    if (view.blank) formRef.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
  }, [view.blank]);
  const back = (
    <Link href={`/app/jobs/${page.jobId}`} className={buttonClassName('ghost')}>
      {t('back')}
    </Link>
  );
  const { appeal } = page;
  return (
    <Card title={t(`decision.${page.decision}`)} level={2} contentClassName="flex max-w-prose flex-col gap-4">
      <p className="text-meta text-text-2">{t('decided', { date: page.decidedOn })}</p>
      <Quoted label={t('reason')} text={page.reason} />
      {appeal ? (
        <>
          <Quoted label={t('sent', { date: appeal.sentOn })} text={appeal.explanation} />
          {appeal.outcome ? (
            <Quoted label={t(`outcome.${appeal.outcome}`)} text={appeal.outcomeReason ?? ''} />
          ) : (
            <Note as="output">{t('waiting')}</Note>
          )}
          <div>{back}</div>
        </>
      ) : page.passed ? (
        <>
          <Note>{t('appeal_window')}</Note>
          <div>{back}</div>
        </>
      ) : (
        <form
          ref={formRef}
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            view.onSubmit();
          }}
        >
          <p className="text-body text-text">{t('until', { date: page.until })}</p>
          <Field label={t('explanation')} help={t('hint')} error={view.blank ? t('explanationError') : undefined}>
            {(control) => (
              <Textarea
                {...control}
                required
                maxLength={1000}
                rows={5}
                value={view.explanation}
                onChange={(event) => view.onExplanationChange(event.target.value)}
              />
            )}
          </Field>
          {view.problem && (
            <p role="alert" className="text-body font-bold text-err-text">
              {t(view.problem)}
            </p>
          )}
          <ButtonRow
            cancel={back}
            main={
              <Button type="submit" variant="primary" disabled={view.pending}>
                <Send aria-hidden="true" className="size-4" />
                {t(view.pending ? 'sending' : 'send')}
              </Button>
            }
          />
        </form>
      )}
    </Card>
  );
}

function Quoted({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <p className="text-meta text-text-2">{label}</p>
      <p className="whitespace-pre-line text-body text-text wrap-anywhere">{text}</p>
    </div>
  );
}
