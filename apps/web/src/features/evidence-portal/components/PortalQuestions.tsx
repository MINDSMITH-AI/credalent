'use client';

import { ANSWER_MAX, DISCLOSURE_MAX, type PortalView as Page } from '@credalent/evidence';
import { useTranslations } from '@credalent/i18n/react';
import { Card, Checkbox, FieldError, FilePicker, Input, Label, Note, RadioGroup, Textarea, Tile } from '@credalent/ui';
import { MessageSquareText } from 'lucide-react';
import { useId } from 'react';
import type { PortalModel, QuestionState } from '../domain/portal.ts';

// AIV-P2-163: the recruiter's own questions and work sample on the upload page. Deviations: Portal.dc.html draws only the
// competency items; each question takes the artboard's item card (its tile, numbered title, guidance line and 44 px
// fields) with the field its type needs, a "Required" or "Optional" word beside the title, and, for a work sample, the
// task, "Suggested time", the AI-use policy, an answer, a file, the AI-use disclosure and "I cannot do this", which costs
// nothing. The tile is one generic icon: a question has no competency icon. A required question left unanswered at a
// send (AIV-P2-165) marks its field invalid with its own error line, a file question's in the file picker's error line.

type Question = Page['questions'][number];

export function QuestionCard({
  n,
  question,
  state,
  model,
}: {
  n: number;
  question: Question;
  state: QuestionState;
  model: PortalModel;
}) {
  const t = useTranslations();
  const id = useId();
  const disabled = model.preview;
  const set = (patch: Partial<QuestionState>) => model.onQuestion(question.id, patch);
  const work = question.type === 'work_sample';
  const missing = model.missing.questions.includes(question.id);
  const missingText = t(work ? 'portal.questions.missingWork' : 'portal.questions.missingOne');
  return (
    <Card as="section" aria-labelledby={`${id}-title`} contentClassName="flex flex-col gap-3.5">
      <div className="flex items-center gap-3">
        <Tile>
          <MessageSquareText className="size-4.5" />
        </Tile>
        <h2 id={`${id}-title`} className="font-display text-section text-text">
          {t('portal.questions.title', { n, label: question.label })}{' '}
          <span className="text-meta font-normal text-text-2">
            {t(question.required ? 'portal.questions.required' : 'portal.questions.optional')}
          </span>
        </h2>
      </div>
      {work ? (
        <>
          <p className="text-text-2">
            {question.competencyName
              ? t('portal.questions.workSample', { competency: question.competencyName })
              : t('portal.questions.workSampleUnnamed')}
          </p>
          <p className="whitespace-pre-line">{question.task}</p>
          {question.minutes !== null && (
            <p className="font-bold">{t('portal.questions.suggested', { minutes: question.minutes })}</p>
          )}
          {question.aiPolicy && <p>{t(`portal.questions.aiPolicies.${question.aiPolicy}`)}</p>}
        </>
      ) : (
        question.help && <p className="text-text-2">{question.help}</p>
      )}
      {/* The group the focus moves to when a send found it missing: its first control takes focus. */}
      <div data-invalid={missing || undefined} className="flex flex-col gap-3.5">
        <Answer
          id={id}
          question={question}
          state={state}
          model={model}
          set={set}
          missing={missing ? missingText : null}
        />
        {missing && question.type !== 'file' && <FieldError id={`${id}-missing`}>{missingText}</FieldError>}
      </div>
      {work && (
        <>
          <Checkbox
            className="min-h-11 border-t border-border pt-2.5"
            label={t('portal.questions.cannotDo')}
            disabled={disabled}
            checked={state.declined}
            onChange={(event) => set({ declined: event.target.checked })}
          />
          <Note>{t('portal.questions.cannotDoNote')}</Note>
        </>
      )}
    </Card>
  );
}

/** The field the question's type needs; a declined work sample's fields stay disabled. `missing` is its error line. */
function Answer({
  id,
  question,
  state,
  model,
  set,
  missing,
}: {
  id: string;
  question: Question;
  state: QuestionState;
  model: PortalModel;
  set: (patch: Partial<QuestionState>) => void;
  missing: string | null;
}) {
  const t = useTranslations();
  const disabled = model.preview || state.declined;
  const answer = t('portal.questions.answer');
  const invalid = missing ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-missing` } : {};
  switch (question.type) {
    case 'short_text':
    case 'long_text':
      return (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-answer`}>{answer}</Label>
          {question.type === 'short_text' ? (
            <Input
              id={`${id}-answer`}
              className="min-h-11"
              maxLength={ANSWER_MAX.short_text}
              disabled={disabled}
              {...invalid}
              value={state.text}
              onChange={(event) => set({ text: event.target.value })}
            />
          ) : (
            <Textarea
              id={`${id}-answer`}
              rows={5}
              maxLength={ANSWER_MAX.long_text}
              disabled={disabled}
              {...invalid}
              value={state.text}
              onChange={(event) => set({ text: event.target.value })}
            />
          )}
        </div>
      );
    case 'number':
      return (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-answer`}>{answer}</Label>
          <Input
            id={`${id}-answer`}
            type="number"
            inputMode="decimal"
            className="min-h-11 max-w-48"
            disabled={disabled}
            {...invalid}
            value={state.number}
            onChange={(event) => set({ number: event.target.value })}
          />
        </div>
      );
    case 'link':
      return (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-answer`}>{answer}</Label>
          <Input
            id={`${id}-answer`}
            type="url"
            inputMode="url"
            maxLength={2048}
            placeholder={t('portal.linkPlaceholder')}
            className="min-h-11"
            disabled={disabled}
            {...invalid}
            value={state.link}
            onChange={(event) => set({ link: event.target.value })}
          />
        </div>
      );
    case 'yes_no':
      return (
        <RadioGroup
          legend={t('portal.questions.chooseOne')}
          disabled={disabled}
          {...invalid}
          value={state.yes === null ? '' : state.yes ? 'yes' : 'no'}
          onValueChange={(value) => set({ yes: value === 'yes' })}
          options={[
            { value: 'yes', label: t('portal.questions.yes') },
            { value: 'no', label: t('portal.questions.no') },
          ]}
        />
      );
    case 'single_choice':
      return (
        <RadioGroup
          legend={t('portal.questions.chooseOne')}
          disabled={disabled}
          {...invalid}
          value={state.choices[0] ?? ''}
          onValueChange={(value) => set({ choices: [value] })}
          options={question.options.map((o) => ({ value: o, label: o }))}
        />
      );
    case 'multiple_choice':
      return (
        <fieldset className="flex flex-col" aria-describedby={missing ? `${id}-missing` : undefined}>
          <legend className="mb-1 text-meta font-bold text-text">{t('portal.questions.chooseAny')}</legend>
          {question.options.map((o) => (
            <Checkbox
              key={o}
              label={o}
              disabled={disabled}
              aria-invalid={missing ? true : undefined}
              checked={state.choices.includes(o)}
              onChange={(event) =>
                set({
                  choices: event.target.checked
                    ? question.options.filter((x) => x === o || state.choices.includes(x))
                    : state.choices.filter((x) => x !== o),
                })
              }
            />
          ))}
        </fieldset>
      );
    case 'file':
      return <Upload state={state} model={model} question={question} disabled={disabled} missing={missing} />;
    case 'work_sample':
      return (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-answer`}>{t('portal.questions.workAnswer')}</Label>
            <Textarea
              id={`${id}-answer`}
              rows={6}
              maxLength={ANSWER_MAX.work_sample}
              disabled={disabled}
              {...invalid}
              value={state.text}
              onChange={(event) => set({ text: event.target.value })}
            />
          </div>
          <Upload state={state} model={model} question={question} disabled={disabled} />
          {question.aiPolicy === 'allowed_with_disclosure' && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-ai`}>{t('portal.questions.aiUse')}</Label>
              <Textarea
                id={`${id}-ai`}
                rows={2}
                maxLength={DISCLOSURE_MAX}
                disabled={disabled}
                value={state.aiUse}
                onChange={(event) => set({ aiUse: event.target.value })}
              />
            </div>
          )}
        </>
      );
  }
}

function Upload({
  question,
  state,
  model,
  disabled,
  missing = null,
}: {
  question: Question;
  state: QuestionState;
  model: PortalModel;
  disabled: boolean;
  /** A required file question left without one at a send (AIV-P2-165): said in the picker's error line. */
  missing?: string | null;
}) {
  const t = useTranslations();
  const { upload } = state;
  const status =
    upload.phase === 'uploading'
      ? t('files.uploading', { percent: upload.percent })
      : upload.phase === 'checking'
        ? t(upload.slow ? 'files.stillChecking' : 'portal.checking')
        : state.fileId
          ? t('portal.uploaded')
          : null;
  const error = state.tooLarge
    ? t('portal.tooLarge')
    : upload.phase === 'error'
      ? t(`files.${upload.message}`)
      : missing;
  return (
    <FilePicker
      label={t('files.upload')}
      hint={t('files.limits.evidence')}
      dropText={t('portal.drop')}
      accept={model.accept}
      disabled={disabled || upload.phase === 'uploading' || upload.phase === 'checking'}
      progress={upload.phase === 'uploading' ? upload.percent : null}
      status={status}
      error={error}
      onSelect={([file]) => file && model.onQuestionFile(question.id, file)}
    />
  );
}
