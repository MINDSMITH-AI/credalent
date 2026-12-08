'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, IconButton, Label, Select } from '@credalent/ui';
import { PencilLine, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { REASON_CODES, type FeedbackView } from '../domain/feedback.ts';

// AIV-P1-126: "Helpful", "Not helpful" and "Correct…" beside an AI output. Deviation: no artboard draws a feedback
// control (Candidate.dc.html, Interview.dc.html); this ticket adds it, pending the owner's or designer's approval in
// the PR. Icon buttons, their words in a tooltip and the name (AIV-P1-319, owner, 8 Dec 2026: the words crowded every
// suggested question), ghost so the page keeps its one primary action; "Not helpful" and "Correct…" open a reason list (the reason codes, no free text) and "Record" sends.

export function AiFeedback({ view }: { view: FeedbackView }) {
  const t = useTranslations('aiFeedback');
  const id = useId();
  const reason = useRef<HTMLSelectElement>(null);
  // The reason list takes focus when it opens, so the keyboard goes on from there (WCAG 2.4.3).
  useEffect(() => {
    if (view.asking) reason.current?.focus();
  }, [view.asking]);
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5">
      <legend className="sr-only">{t(`group.${view.kind}`)}</legend>
      <div className="flex flex-wrap items-center gap-1">
        <IconButton
          variant="ghost"
          label={t('helpful')}
          icon={<ThumbsUp aria-hidden="true" className="size-4" />}
          disabled={view.pending}
          onClick={view.onHelpful}
        />
        {(['not_helpful', 'corrected'] as const).map((verdict) => (
          <IconButton
            key={verdict}
            variant="ghost"
            label={t(verdict === 'corrected' ? 'correct' : 'notHelpful')}
            icon={
              verdict === 'corrected' ? (
                <PencilLine aria-hidden="true" className="size-4" />
              ) : (
                <ThumbsDown aria-hidden="true" className="size-4" />
              )
            }
            disabled={view.pending}
            aria-expanded={view.asking === verdict}
            aria-controls={view.asking === verdict ? `${id}-ask` : undefined}
            onClick={() => view.onAsk(verdict)}
          />
        ))}
      </div>
      {view.asking && (
        <form
          id={`${id}-ask`}
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            view.onSend();
          }}
        >
          <span className="flex flex-col gap-1">
            <Label htmlFor={`${id}-reason`}>{t('reason')}</Label>
            <Select
              id={`${id}-reason`}
              ref={reason}
              required
              value={view.reason}
              onChange={(event) => view.onReasonChange(event.target.value as FeedbackView['reason'])}
            >
              <option value="">{t('choose')}</option>
              {REASON_CODES.map((code) => (
                <option key={code} value={code}>
                  {t(`reasons.${code}`)}
                </option>
              ))}
            </Select>
          </span>
          <Button type="submit" disabled={view.pending}>
            {t('record')}
          </Button>
        </form>
      )}
      <output className="text-meta text-text-2 empty:hidden">{view.recorded && t('thanks')}</output>
      {view.failed && (
        <p role="alert" className="text-meta font-semibold text-err-text">
          {t('failed')}
        </p>
      )}
    </fieldset>
  );
}
