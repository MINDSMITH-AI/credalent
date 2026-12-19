'use client';

// AIV-P1-307: the candidate's interview page link and the invitation text, shown once where Credalent's email is off, each
// with "Copy". It follows the evidence request's link panel (AIV-P1-204): the same fields and words, no artboard draws it
// (listed deviation). The person sends both from their own email; Credalent has emailed nothing. Nothing here is kept in
// browser storage, and closing the panel drops both.
import { useTranslations } from '@credalent/i18n/react';
import { Button, Input, Label, StatusBadge, Textarea } from '@credalent/ui';
import { useId } from 'react';
import type { ScheduleView } from '../domain/schedule.ts';

const focusOnOpen = (element: HTMLElement | null) => element?.focus();

export function InterviewLinkPanel({ view }: { view: ScheduleView }) {
  const t = useTranslations('interviews.invitation');
  // The one wording of this state, shared with the row's badge.
  const row = useTranslations('interviews.linkRow');
  const id = useId();
  const { created } = view;
  if (!created) return null;
  const name = created.name ?? t('unnamed');
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-md border border-border p-4">
      <h3 id={`${id}-title`} className="text-card text-text">
        {t('link.panelTitle', { name })}
      </h3>
      <StatusBadge status="informational" label={row('status')} />
      <p className="text-body">{t('link.once', { name })}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-link`}>{t('link.linkLabel')}</Label>
        <div className="flex gap-2">
          <Input ref={focusOnOpen} id={`${id}-link`} readOnly value={created.url} className="flex-1" />
          <Button aria-label={t('link.copyLink')} onClick={() => void view.onCopy('link')}>
            {t('link.copy')}
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-text`}>{t('link.messageLabel')}</Label>
        <Textarea id={`${id}-text`} readOnly rows={8} value={created.text} />
        <Button className="self-start" aria-label={t('link.copyMessage')} onClick={() => void view.onCopy('message')}>
          {t('link.copy')}
        </Button>
      </div>
      {/* Mounted empty with the panel: a status region that mounts with its text in it is often not announced. */}
      <output className="block text-meta text-text-2">{view.copied && t(`link.copied.${view.copied}`)}</output>
      <Button className="self-start" onClick={view.onClose}>
        {t('link.close')}
      </Button>
    </section>
  );
}
