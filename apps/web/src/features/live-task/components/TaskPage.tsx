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
// - an ended task (sent, time up, closed meanwhile) replaces the page with one heading and one line;
// - AIV-P2-102: a multiple-choice warm-up shows its options as the shared RadioGroup instead of the answer box (no
//   "Answer as", no AI fields), with the line that it is not counted; on the interview page (`heading` "h2") the title is
//   an h3 under the section's h2 (the page's own h1 above it), and the suggested time reads "(includes extra time)" once any extra time is added;
// - AIV-P2-103: "explain your own code" shows the candidate's own lines read-only under the question (OwnCode), and the
//   answer box says it is optional, since they may explain aloud in the call;
// - AIV-P2-056: on an AI-allowed task once opened, the "AI helper" card sits right under the answer box (the page is one
//   column at every width, so "next to" is below it): its heading says every prompt and reply is shared, then the trail
//   as "You:" and "AI helper:" lines, a prompt box with its hint and a secondary "Send" button; at the allowance, or
//   when the model is unavailable, one status line under the box says so. A not-allowed task has no such card.
import { useTranslations } from '@credalent/i18n/react';
import { ButtonRow, Button, Input, Label, RadioGroup, SegmentedControl, Textarea, Card } from '@credalent/ui';
import { useId } from 'react';
import { ANSWER_FORMATS, ANSWER_MAX, DISCLOSURE_MAX } from '@credalent/interviews';
import { clock, PROMPT_MAX, type AnswerFormat, type TaskPageModel } from '../domain/liveTask.ts';
import { OwnCode } from './OwnCode.tsx';
import { portalTitle, portalTitleInApp } from '@/features/evidence-portal/domain/portal.ts';

const lead = 'max-w-[62ch] text-lead leading-6 text-text-2';

/** A task link that is not open, however it closed, or too many tries: nothing of the job, the task or anyone. */
export function TaskClosed({ reason }: { reason: 'gone' | 'limited' | 'sent' | 'timeUp' }) {
  const t = useTranslations('liveTaskPage');
  return (
    <>
      <h1 className={portalTitle}>{t(reason === 'sent' || reason === 'timeUp' ? 'sentTitle' : 'pageTitle')}</h1>
      {/* A status region: an answer sent by the clock is announced. */}
      <output className={`block ${lead}`}>{t(reason)}</output>
    </>
  );
}

export function TaskPage({ model, heading: Heading = 'h1' }: { model: TaskPageModel; heading?: 'h1' | 'h2' | 'h3' }) {
  const t = useTranslations('liveTaskPage');
  const answerId = useId();
  const hintId = useId();
  const disclosureId = useId();
  const disclosureHintId = useId();
  const { page, problem } = model;
  const code = model.format === 'code';
  return (
    <>
      <div className="flex flex-col gap-3">
        <Heading className={Heading === 'h1' ? portalTitle : portalTitleInApp}>{page.title}</Heading>
        <p className={lead}>{t('lead', { jobTitle: page.jobTitle })}</p>
      </div>
      <Card contentClassName="flex flex-col gap-4">
        {/* The server sends the scenario once the page's script has started the time box. */}
        <p className="max-w-[72ch] text-lead leading-6 whitespace-pre-line">{page.scenario ?? t('loading')}</p>
        {page.code && <OwnCode code={page.code} />}
        <p className="text-body font-bold">{t(`aiPolicy.${page.aiPolicy}`)}</p>
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-body text-text-2">
          <span>
            {page.extraMinutes > 0
              ? t('suggestedExtra', { minutes: page.minutes + page.extraMinutes })
              : t('suggested', { minutes: page.minutes })}
          </span>
          <span>
            {t('timeLeft')}{' '}
            <span role="timer" className="font-bold text-text tabular-nums">
              {clock(model.remainingMs)}
            </span>
          </span>
        </div>
      </Card>
      {page.options && (
        <div className="flex flex-col gap-2">
          <RadioGroup
            legend={t('options')}
            name="warm-up-answer"
            options={page.options.map((option) => ({ value: option, label: option }))}
            value={model.answer}
            onValueChange={model.onAnswer}
          />
          <p className="text-meta text-text-2">{t('warmUp')}</p>
        </div>
      )}
      {!page.options && (
        <div className="flex flex-col gap-4">
          <SegmentedControl
            legend={t('formatLegend')}
            options={ANSWER_FORMATS.map((value) => ({ value, label: t(`format.${value}`) }))}
            value={model.format}
            onValueChange={(value) => model.onFormat(value as AnswerFormat)}
          />
          <div className="flex flex-col gap-2">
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
              className={code ? 'font-mono text-meta leading-5' : undefined}
            />
            <p id={hintId} className="text-meta text-text-2">
              {page.code && `${t('code.optional')} `}
              {t('answerHint')}
            </p>
          </div>
          {page.aiPolicy === 'allowed_with_disclosure' && (
            <div className="flex flex-col gap-2">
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
      )}
      {page.aiPolicy === 'allowed_with_disclosure' && page.opened && <Assistant model={model} />}
      <ButtonRow
        secondary={
          <Button variant="secondary" size="large" onClick={model.onAskForTime} disabled={page.timeRequested}>
            {t('askForTime')}
          </Button>
        }
        main={
          <Button variant="primary" size="large" onClick={model.onSubmit} disabled={model.saving}>
            {t('submit')}
          </Button>
        }
      />
      {/* Mounted empty, so a line that appears is announced. */}
      <output className="block text-meta text-text-2 empty:hidden">{page.timeRequested && t('asked')}</output>
      <p role="alert" className="text-meta font-bold text-err-text empty:hidden">
        {problem && t(problem)}
      </p>
    </>
  );
}

/** The AI helper (AIV-P2-056): the trail so far, a prompt box and "Send". Every prompt and reply goes to the interviewer. */
function Assistant({ model }: { model: TaskPageModel }) {
  const t = useTranslations('liveTaskPage.assistant');
  const headingId = useId();
  const promptId = useId();
  const hintId = useId();
  const { page } = model;
  const used = page.allowanceUsed || model.assistant === 'allowance_used';
  const asking = model.assistant === 'asking';
  return (
    <Card as="section" aria-labelledby={headingId} contentClassName="flex flex-col gap-4">
      <h2 id={headingId} className="text-lead leading-6 font-bold">
        {t('title')}
      </h2>
      {page.assistant.length === 0 ? (
        <p className="text-meta text-text-2">{t('empty')}</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {page.assistant.map((turn, i) => (
            <li key={i} className="flex flex-col gap-1 border-t border-border pt-3 first:border-t-0 first:pt-0">
              <p className="text-body whitespace-pre-line">
                <strong className="font-bold">{t('you')}</strong> {turn.prompt}
              </p>
              <p className="text-body whitespace-pre-line">
                <strong className="font-bold">{t('helper')}</strong> {turn.reply}
              </p>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor={promptId}>{t('prompt')}</Label>
        <Textarea
          id={promptId}
          rows={3}
          value={model.prompt}
          maxLength={PROMPT_MAX}
          disabled={used}
          onChange={(event) => model.onPrompt(event.target.value)}
          aria-describedby={hintId}
        />
        <p id={hintId} className="text-meta text-text-2">
          {t('promptHint', { max: PROMPT_MAX })}
        </p>
      </div>
      <div>
        <Button
          variant="secondary"
          aria-busy={asking || undefined}
          disabled={used || !model.prompt.trim()}
          onClick={model.onAsk}
        >
          {asking ? t('sending') : t('send')}
        </Button>
      </div>
      {/* Mounted empty, so a line that appears is announced. */}
      <output className="block text-body font-bold empty:hidden">
        {used ? t('allowanceUsed') : model.assistant === 'unavailable' ? t('unavailable') : null}
      </output>
    </Card>
  );
}
