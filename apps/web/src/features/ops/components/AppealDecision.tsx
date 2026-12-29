'use client';

// An owner's appeal of a moderation decision, in the queue (AIV-P5-062). AModeration.dc.html draws no appeal card, only
// "Owners ... can appeal", so this follows ListingDecision.tsx: the same card, segmented choice, reason and preview.
import { APPEAL_OUTCOMES, type AppealOutcome } from '@credalent/jobs';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Field, FieldError, Input, Note, PreviewConfirmCard, SegmentedControl } from '@credalent/ui';
import { Scale } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import type { AppealDecisionView, AppealItem } from '../domain/moderation.ts';
import { ListingFinding } from './ListingFinding.tsx';

export function AppealDecision({
  item,
  view,
  emailOn,
}: {
  item: AppealItem;
  view: AppealDecisionView;
  /** Whether whoever appealed is emailed here; where sending is off, the operator tells them. */
  emailOn: boolean;
}) {
  const t = useTranslations('ops.moderation');
  const headingId = useId();
  const outcomeErrorId = useId();
  const name = t('heading', { title: item.title, workspace: item.workspaceName });
  const cardRef = useRef<HTMLElement>(null);
  const { outcome, reason } = view.errors;
  // As in ListingDecision: a failed review moves focus to the first invalid field, which reads its error.
  useEffect(() => {
    if (outcome || reason) cardRef.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
  }, [outcome, reason]);
  const facts = [
    [t('appeal.first'), t(`appeal.firstDecision.${item.decision}`, { date: item.decidedOn })],
    [t('appeal.firstReason'), item.reason],
    [t('appeal.explanation', { date: item.appealedOn }), item.explanation],
  ] as const;
  return (
    <Card>
      <section ref={cardRef} aria-labelledby={headingId} className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="inline-flex h-6 items-center gap-1 rounded-control border border-border bg-surface-subtle px-2 text-meta font-normal text-text-2">
            <Scale aria-hidden="true" className="size-3.5" />
            {t('appeal.marker')}
          </span>
          <h2 id={headingId} className="min-w-0 flex-1 font-display text-section text-text">
            {name}
          </h2>
        </div>
        <dl className="flex flex-col gap-2.5">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-meta text-text-2">{label}</dt>
              <dd className="whitespace-pre-line text-body text-text wrap-anywhere">{value}</dd>
            </div>
          ))}
          <div>
            <dt className="text-meta text-text-2">{t('appeal.now')}</dt>
            <dd>
              {item.flags.length ? (
                <ListingFinding flags={item.flags} />
              ) : (
                <p className="text-body text-text">{t('appeal.clear')}</p>
              )}
            </dd>
          </div>
        </dl>
        {item.leaveToAnother ? (
          <Note>{t('appeal.own')}</Note>
        ) : (
          <>
            <SegmentedControl
              legend={t('decision')}
              value={view.outcome ?? ''}
              onValueChange={(value) => view.onOutcomeChange(value as AppealOutcome)}
              options={APPEAL_OUTCOMES.map((o) => ({ value: o, label: t(`appeal.choices.${o}`) }))}
              {...(outcome && { 'aria-invalid': true, 'aria-describedby': outcomeErrorId })}
            />
            {outcome && (
              <div role="alert">
                <FieldError id={outcomeErrorId}>{t('chooseDecision')}</FieldError>
              </div>
            )}
            <Field label={t('reason')} error={reason ? t('reasonError') : undefined}>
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
            <PreviewConfirmCard
              title={view.outcome ? t(`appeal.confirm.${view.outcome}.title`, { name }) : ''}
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
              {view.outcome && <p>{t(`appeal.confirm.${view.outcome}.${item.decision}`)}</p>}
              <p className="mt-3">{t(emailOn ? 'appeal.emailed' : 'appeal.emailOff')}</p>
            </PreviewConfirmCard>
          </>
        )}
      </section>
    </Card>
  );
}
