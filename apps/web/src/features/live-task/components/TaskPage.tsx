'use client';

// AIV-P2-055: the candidate's live task page at /t/[token]. No artboard draws it; it follows the upload page
// (Portal.dc.html), whose frame the route puts around it: heading, lead, one card, fields, 48 px primary action. Layout
// choices the artboard does not make, each a deviation until the canvas draws the page:
// - the heading is the task's title and the lead names the job; the page names nobody (AGENTS.md 1.2);
// - the card holds the scenario, the AI-use policy line, "Suggested time" and "Time left" as a counter; until the
//   page's script has started the time box the scenario reads "Opening the task…" and the answer box is disabled;
// - "Answer as" is the shared SegmentedControl ("Text" / "Code"); the code box is the same Textarea in monospace, with no
//   highlighting and nothing run, spell check off, left to right;
// - "Which AI did you use, and for what?" appears only on an AI-allowed task, optional, with its note that telling is
//   never held against the candidate;
// - "Submit answer" is the view's one primary button; "Ask for more time" is a secondary button beside it, and once
//   asked a line says so;
// - an ended task (sent, time up, closed meanwhile) replaces the page with one heading and one line.
import { useTranslations } from '@credalent/i18n/react';
import { Button, Input, Label, SegmentedControl, Textarea } from '@credalent/ui';
import { useId } from 'react';
import { ANSWER_FORMATS, ANSWER_MAX, DISCLOSURE_MAX } from '@credalent/interviews';
import { clock, type AnswerFormat, type TaskPageModel } from '../domain/liveTask.ts';

const heading = 'font-display text-[clamp(28px,4vw,36px)] leading-[1.15] font-bold tracking-[-0.02em] text-balance';
const lead = 'max-w-[62ch] text-[16px] leading-6 text-text-2';

/** A task link that is not open, however it closed, or too many tries: nothing of the job, the task or anyone. */
export function TaskClosed({ reason }: { reason: 'gone' | 'limited' | 'sent' | 'timeUp' }) {
  const t = useTranslations('liveTaskPage');
  return (
    <>
      <h1 className={heading}>{t(reason === 'sent' || reason === 'timeUp' ? 'sentTitle' : 'pageTitle')}</h1>
      {/* A status region: an answer sent by the clock is announced. */}
      <output className={`block ${lead}`}>{t(reason)}</output>
    </>
  );
}

export function TaskPage({ model }: { model: TaskPageModel }) {
  const t = useTranslations('liveTaskPage');
  const answerId = useId();
  const hintId = useId();
  const disclosureId = useId();
  const disclosureHintId = useId();
  const { page, problem } = model;
  const code = model.format === 'code';
  return (
    <>
      <div className="flex flex-col gap-2.5">
        <h1 className={heading}>{page.title}</h1>
        <p className={lead}>{t('lead', { jobTitle: page.jobTitle })}</p>
      </div>
      <div className="flex flex-col gap-4 rounded-card border border-border bg-surface p-6 shadow-1">
        {/* The server sends the scenario once the page's script has started the time box. */}
        <p className="max-w-[72ch] text-[16px] leading-6 whitespace-pre-line">{page.scenario ?? t('loading')}</p>
        <p className="text-body font-semibold">{t(`aiPolicy.${page.aiPolicy}`)}</p>
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-body text-text-2">
          <span>{t('suggested', { minutes: page.minutes })}</span>
          {page.extraMinutes > 0 && <span>{t('extra', { minutes: page.extraMinutes })}</span>}
          <span>
            {t('timeLeft')}{' '}
            <span role="timer" className="font-semibold text-text tabular-nums">
              {clock(model.remainingMs)}
            </span>
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-4">
        <SegmentedControl
          legend={t('formatLegend')}
          options={ANSWER_FORMATS.map((value) => ({ value, label: t(`format.${value}`) }))}
          value={model.format}
          onValueChange={(value) => model.onFormat(value as AnswerFormat)}
        />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={answerId}>{t('answer')}</Label>
          <Textarea
            id={answerId}
            rows={12}
            value={model.answer}
            maxLength={ANSWER_MAX}
            onChange={(event) => model.onAnswer(event.target.value)}
            // Nothing to answer before the task is shown.
            disabled={page.scenario === null}
            aria-describedby={hintId}
            {...(code && { spellCheck: false, autoCapitalize: 'off', autoCorrect: 'off', dir: 'ltr' })}
            className={code ? 'font-mono text-[13px] leading-5' : undefined}
          />
          <p id={hintId} className="text-meta text-text-2">
            {t('answerHint')}
          </p>
        </div>
        {page.aiPolicy === 'allowed_with_disclosure' && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={disclosureId}>{t('disclosure')}</Label>
            <Input
              id={disclosureId}
              className="h-11"
              value={model.disclosure}
              maxLength={DISCLOSURE_MAX}
              onChange={(event) => model.onDisclosure(event.target.value)}
              aria-describedby={disclosureHintId}
            />
            <p id={disclosureHintId} className="text-meta text-text-2">
              {t('disclosureHint')}
            </p>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" size="large" onClick={model.onSubmit} disabled={model.saving}>
          {t('submit')}
        </Button>
        <Button variant="secondary" size="large" onClick={model.onAskForTime} disabled={page.timeRequested}>
          {t('askForTime')}
        </Button>
      </div>
      {/* Mounted empty, so a line that appears is announced. */}
      <output className="block text-meta text-text-2 empty:hidden">{page.timeRequested && t('asked')}</output>
      <p role="alert" className="text-meta font-semibold text-err-text empty:hidden">
        {problem && t(problem)}
      </p>
    </>
  );
}
