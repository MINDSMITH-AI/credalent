'use client';

// One flagged job listing in the moderation queue (AIV-P5-026, #530), ported from AModeration.dc.html's first card.
// Deviations: the decision is the shared SegmentedControl (native radios) with a visible "Decision" legend, not pressed
// buttons; the message and reason fields both show for "Ask for a fix" and "Remove" (the ticket needs both), empty, not
// prefilled; "Review decision" opens the shared preview-confirm card, which the artboard does not draw; the card title is
// the shared `text-card` token (16 px), the nearest to the artboard's 15 px h3, as an h2 under the page's h1. The message
// and reason are shared `Field`s (label above, error with icon), not the artboard's bare inputs; one primary button.
import { MODERATION_DECISIONS, type ModerationDecision } from '@credalent/jobs';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Field, FieldError, Input, PreviewConfirmCard, SegmentedControl } from '@credalent/ui';
import { useEffect, useId, useRef } from 'react';
import { findingKey, type ListingDecisionView, type QueueItem } from '../domain/moderation.ts';

export function ListingDecision({
  item,
  view,
  emailOn,
}: {
  item: QueueItem;
  view: ListingDecisionView;
  /** Whether the owner is emailed here; where sending is off, the operator tells them. */
  emailOn: boolean;
}) {
  const t = useTranslations('ops.moderation');
  const headingId = useId();
  const decisionErrorId = useId();
  const name = t('heading', { title: item.title, workspace: item.workspaceName });
  const finding = findingKey(item.flags);
  const age = item.flags.find((f) => f.rule === 'age')?.limit;
  const fixes = item.flags.map((f) => t(`fix.${f.rule}`));
  const cardRef = useRef<HTMLElement>(null);
  const { decision, message, reason } = view.errors;
  // The shared field error has no live region: a failed review moves focus to the first invalid field, which reads it.
  useEffect(() => {
    if (decision || message || reason) cardRef.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
  }, [decision, message, reason]);
  const needsText = view.decision === 'fix_asked' || view.decision === 'removed';
  return (
    <Card>
      <section ref={cardRef} aria-labelledby={headingId} className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="inline-flex h-6 items-center rounded-control border border-border bg-surface-subtle px-2 text-meta font-normal text-text-2">
            {t('jobListing')}
          </span>
          <h2 id={headingId} className="min-w-0 flex-1 font-display text-section text-text">
            {name}
          </h2>
        </div>
        {finding && <p className="text-body text-text-2">{t(`finding.${finding}`, { age: age ?? 0 })}</p>}
        {item.flags.some((f) => f.rule === 'pay') && <p className="text-body text-text-2">{t('finding.pay')}</p>}
        <p className="text-meta text-text-2">
          {t('suggested', {
            count: fixes.length,
            first: fixes[0] ?? '',
            second: fixes[1] ?? '',
            third: fixes[2] ?? '',
          })}
        </p>
        <SegmentedControl
          legend={t('decision')}
          value={view.decision ?? ''}
          onValueChange={(value) => view.onDecisionChange(value as ModerationDecision)}
          options={MODERATION_DECISIONS.map((d) => ({ value: d, label: t(`choices.${d}`) }))}
          {...(view.errors.decision && { 'aria-invalid': true, 'aria-describedby': decisionErrorId })}
        />
        {view.errors.decision && (
          <div role="alert">
            <FieldError id={decisionErrorId}>{t('chooseDecision')}</FieldError>
          </div>
        )}
        {needsText && (
          <div className="flex flex-col gap-4">
            <Field label={t('message')} error={view.errors.message ? t('messageError') : undefined}>
              {(control) => (
                <Input
                  {...control}
                  required
                  maxLength={1000}
                  value={view.message}
                  onChange={(event) => view.onMessageChange(event.target.value)}
                />
              )}
            </Field>
            <Field label={t('reason')} error={view.errors.reason ? t('reasonError') : undefined}>
              {(control) => (
                <Input
                  {...control}
                  required
                  maxLength={500}
                  value={view.reason}
                  onChange={(event) => view.onReasonChange(event.target.value)}
                />
              )}
            </Field>
          </div>
        )}
        <PreviewConfirmCard
          title={view.decision ? t(`confirm.${view.decision}.title`, { name }) : ''}
          trigger={
            <Button className="self-start" aria-label={t('reviewLabel', { name })}>
              {t('review')}
            </Button>
          }
          open={view.open}
          onOpenChange={view.onOpenChange}
          closeLabel={t('close')}
          confirmLabel={t('confirmButton')}
          pendingLabel={t('pending')}
          cancelLabel={t('cancel')}
          errorMessage={t('failed')}
          onConfirm={view.onConfirm}
          onCancel={() => {}}
        >
          {view.decision && <p>{t(`confirm.${view.decision}.body`)}</p>}
          {needsText && <p className="mt-3">{t(emailOn ? 'emailed' : 'emailOff')}</p>}
        </PreviewConfirmCard>
      </section>
    </Card>
  );
}
