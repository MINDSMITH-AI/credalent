'use client';

import { FEEDBACK_MAX } from '@credalent/decisions';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Chip, Label, ScoreWithUncertainty, SegmentedControl, Textarea, Avatar } from '@credalent/ui';
import { useId, useState } from 'react';
import { emptyJoin, PAGE_CHOICES, strongestOf, type ClientPage as Page } from '../domain/client.ts';
import type { ClientChoicesView } from '../domain/pack.ts';
import { ClientDetails } from './ClientDetails.tsx';
import { JoinFields } from './JoinFields.tsx';

// AIV-P1-551: one row of the client's comparison table (the approved agency report reference, "Client pack"): the name,
// the shared ScoreWithUncertainty (the pack's snapshot), one line of the strongest observed evidence and "Review",
// which opens the details and the hiring owner's feedback. Deviations from the reference:
// - the feedback is the shared SegmentedControl's Interview / Not now / Question (owner, 5 Dec 2026), not a select of
//   Interview / Hold / Pass; a Question needs its text, every other answer takes an optional reason;
// - a row the send found unanswered opens by itself, so the field it names is never hidden;
// - "Recommended" (the recruiter's choice only, AIV-P1-471) stays beside the name; the reference draws none.

export function ClientReportRow({
  member: m,
  page,
  choices,
  readOnly,
  answering,
  alertId,
}: {
  member: Page['members'][number];
  page: Page;
  /** Null in the recruiter's preview: the answers are drawn, disabled. */
  choices: ClientChoicesView | null;
  readOnly: boolean;
  /** False on a decided pack: the recipient reviews, with no feedback to give (AIV-P1-218). */
  answering: boolean;
  alertId: string;
}) {
  const t = useTranslations('clientPack.report');
  const ts = useTranslations('clientPack.simple');
  const tr = useTranslations();
  const id = useId();
  const [open, setOpen] = useState(false);
  const name = m.name ?? tr('ranking.unnamed');
  const chosen = choices?.choices[m.candidateId];
  const missing = choices?.missing.includes(m.candidateId) ?? false;
  const noText = choices?.needsText.includes(m.candidateId) ?? false;
  const toFix = choices?.joinToFix.includes(m.candidateId) ?? false;
  const shown = open || missing || noText || toFix;
  const strongest = strongestOf(m);
  const upTo = m.upTo ?? m.match;
  const choice = PAGE_CHOICES.find((c) => c === chosen);
  return (
    <li className="border-t border-border">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4.5 gap-y-2 py-4 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1.4fr)_auto]">
        <span className="flex items-center gap-3">
          <Avatar name={m.name ?? ''} />
          <span className="flex min-w-0 flex-col gap-1">
            <strong id={`${id}-name`} className="text-body text-text">
              {name}
            </strong>
            {/* SAFETY: "Recommended" only from the recruiter's choice, never the position (AIV-P1-471, AGENTS.md 1.5). */}
            {m.recommended && (
              <Chip tone="info" className="self-start">
                {ts('recommended')}
              </Chip>
            )}
            {answering && choice && (
              <span className="text-meta text-text-2">{t('yourAnswer', { choice: ts(`choices.${choice}`) })}</span>
            )}
          </span>
        </span>
        <span className="col-span-full flex flex-col gap-0.5 md:col-span-1">
          <ScoreWithUncertainty
            compact
            backed={m.match}
            upTo={upTo}
            backedLabel={(backed) => tr('score.backed', { backed })}
            captionLabel={(backed, up) => tr('score.backedUpToCompact', { backed, upTo: up })}
            upToLabel={(up) => tr('score.upToCompact', { upTo: up })}
            scaleLabel={(score) => tr('score.ofHundred', { score })}
            unavailableLabel={tr('score.unavailable')}
          />
          {upTo === m.match && <span className="text-meta text-text-2">{t('noClaim')}</span>}
        </span>
        <span className="col-span-full text-body text-text md:col-span-1">
          {strongest.kind === 'statement'
            ? strongest.text
            : strongest.kind === 'strength'
              ? ts(strongest.strength.source === 'interview' ? 'interview' : 'proven', {
                  name: strongest.strength.name,
                })
              : strongest.kind === 'met'
                ? t('met', { name: strongest.name })
                : t('noInspected')}
        </span>
        <Button
          variant="secondary"
          className="col-start-2 row-start-1 md:col-start-auto md:row-start-auto"
          aria-expanded={shown}
          aria-controls={`${id}-detail`}
          aria-label={shown ? t('closeName', { name }) : t('reviewName', { name })}
          onClick={() => setOpen(!shown)}
        >
          {shown ? t('close') : t('review')}
        </Button>
      </div>
      <section
        id={`${id}-detail`}
        aria-labelledby={`${id}-name`}
        hidden={!shown}
        className="mb-4 flex flex-col gap-5 rounded-card bg-surface-subtle p-4.5"
      >
        {shown && <ClientDetails member={m} decided={page.decided ?? null} nextRound={page.nextRound ?? null} />}
        {shown && answering && (
          <div className="flex flex-col gap-2 border-t border-border pt-4 print:hidden">
            <p className="text-meta font-bold text-text-2">{t('feedbackTo', { agency: page.workspace })}</p>
            <SegmentedControl
              legend={ts('legend', { name })}
              options={PAGE_CHOICES.map((value) => ({ value, label: ts(`choices.${value}`) }))}
              value={chosen ?? ''}
              disabled={readOnly}
              onValueChange={(value) => choices?.onChoose(m.candidateId, value as (typeof PAGE_CHOICES)[number])}
              aria-invalid={missing}
              {...(missing && { 'aria-describedby': alertId })}
            />
            <Label htmlFor={`${id}-reason`}>
              {chosen === 'question' ? ts('question', { name }) : t('reason', { name })}
            </Label>
            <Textarea
              id={`${id}-reason`}
              rows={2}
              maxLength={FEEDBACK_MAX}
              required={chosen === 'question'}
              readOnly={readOnly}
              aria-invalid={noText || undefined}
              aria-describedby={noText ? `${id}-reason-error` : undefined}
              value={choices?.feedback[m.candidateId] ?? ''}
              onChange={(event) => choices?.onFeedback(m.candidateId, event.target.value)}
            />
            {noText && (
              <span id={`${id}-reason-error`} className="text-meta text-err-text">
                {ts('questionRequired')}
              </span>
            )}
            {chosen === 'interview' && choices && (
              <JoinFields
                name={name}
                join={choices.joins[m.candidateId] ?? emptyJoin()}
                sent={choices.sentJoins[m.candidateId]}
                readOnly={readOnly}
                toFix={toFix}
                onChange={(join) => choices.onJoin(m.candidateId, join)}
              />
            )}
          </div>
        )}
      </section>
    </li>
  );
}
