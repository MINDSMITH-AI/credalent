'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  ButtonRow,
  Button,
  Checkbox,
  Field,
  IconButton,
  Input,
  Note,
  RadioGroup,
  Select,
  Textarea,
} from '@credalent/ui';
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import { useId } from 'react';
import {
  AI_POLICIES,
  HELP_MAX,
  LABEL_MAX,
  MAX_QUESTIONS,
  OPTION_MAX,
  OPTIONS_MAX,
  QUESTION_TYPES,
  questionError,
  WORDING_MAX,
  WORK_MINUTES,
  WORK_TASK_MAX,
  WORK_TITLE_MAX,
  type QuestionEditorView,
  type WordingView,
} from '../domain/questions.ts';
import { ASKS_FOR_KEYS, type AsksFor } from '@credalent/evidence';
import type { RequestItemView } from '../domain/request.ts';

// AIV-P2-163: one person's evidence request as a form, inside the preview's PreviewConfirmCard. Deviations: no artboard
// draws the question editor, the work sample's fields or the per-item wording edit (EEvidence.dc.html draws the email,
// R-EvidenceRequest.dc.html the request without them; the ticket asks the owner to add them to the canvas). They follow
// DESIGN.md Forms with the shared Field, Select, RadioGroup, Checkbox and IconButton: a question is written one at a
// time in an inline form and every change is saved on the draft at once (nothing is sent until the card's confirm);
// the saved questions list with icon-only Edit, Move up, Move down and Remove (their words in tooltips); a reworded item
// reads "Reworded by you" in words, not a colour.

/** One claim or ask, with its wording as the upload page will show it, and "Edit wording". */
export function ItemWording({ n, item, wording }: { n: number; item: RequestItemView; wording: WordingView }) {
  const t = useTranslations('evidenceRequests.form.items');
  const tForm = useTranslations('forms');
  const asks = useTranslations('evidenceRequests.asksFor');
  const id = useId();
  const text = item.kind === 'claim' && !item.worded ? t('quoted', { text: item.text }) : item.text;
  if (wording.editing !== item.key)
    return (
      <span className="flex flex-wrap items-start gap-x-2">
        <span className="min-w-0 flex-1">
          {/* An item asking only for skills has no text of its own. */}
          {text && (item.kind === 'ask' && !item.worded && item.name ? t('askOf', { name: item.name, text }) : text)}
          {item.worded && <span className="ms-2 text-meta text-text-2">{t('worded')}</span>}
          {item.skills && <span className="block">{t('skills', { names: item.skills.join(', ') })}</span>}
        </span>
        <IconButton
          variant="ghost"
          icon={<Pencil aria-hidden="true" className="size-4" />}
          label={t('edit')}
          aria-label={t('editOf', { n })}
          onClick={() => wording.onEdit(item.key, item.text)}
        />
        {/* AIV-P1-561: what the answer should be, saved at once. */}
        <Field className="w-full" label={asks('label', { n })}>
          {(control) => (
            <Select
              {...control}
              value={item.asksFor ?? ''}
              onChange={(event) => wording.onAskFor(item.key, (event.target.value || null) as AsksFor | null)}
            >
              <option value="">{asks('any')}</option>
              {ASKS_FOR_KEYS.map((value) => (
                <option key={value} value={value}>
                  {asks(value)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </span>
    );
  return (
    <span className="flex flex-col gap-2">
      <label htmlFor={id} className="text-meta font-bold text-text">
        {t('label', { n })}
      </label>
      <Textarea
        id={id}
        rows={3}
        maxLength={WORDING_MAX}
        value={wording.draft}
        onChange={(event) => wording.onChange(event.target.value)}
      />
      <ButtonRow
        cancel={
          <Button size="compact" variant="ghost" onClick={wording.onCancel}>
            {t('cancel')}
          </Button>
        }
        main={
          <Button
            aria-label={t('save')}
            size="compact"
            aria-busy={wording.status === 'saving' || undefined}
            onClick={wording.onSave}
          >
            {tForm('save')}
          </Button>
        }
      />
    </span>
  );
}

/** The outcome of the last wording save, mounted empty so it is announced. */
export function WordingStatus({ wording }: { wording: WordingView }) {
  const t = useTranslations('evidenceRequests.form.items');
  const { status } = wording;
  return (
    <output className="block text-meta text-text-2 empty:hidden">
      {status === 'saved' && t('saved')}
      {status && status !== 'saved' && status !== 'saving' && (
        <span className="text-err-text">{t(`errors.${status}`)}</span>
      )}
    </output>
  );
}

/** The recruiter's own questions and work sample: the saved list, then the one being written. */
export function QuestionEditor({ editor }: { editor: QuestionEditorView }) {
  const t = useTranslations('evidenceRequests.form.questions');
  const titleId = useId();
  const { questions, editing, status } = editor;
  return (
    <section aria-labelledby={titleId} className="mt-3 flex flex-col gap-2">
      <h3 id={titleId} className="text-meta font-bold text-text">
        {t('title')}
      </h3>
      <p className="text-meta text-text-2">{t('hint', { max: MAX_QUESTIONS })}</p>
      {questions.length > 0 && (
        <ol className="flex flex-col gap-1">
          {questions.map((q, i) =>
            editing === q.id ? (
              <li key={q.id}>
                <QuestionForm editor={editor} />
              </li>
            ) : (
              <li
                key={q.id}
                className="flex flex-wrap items-center gap-x-2 border-t border-border py-1 first:border-t-0"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-body text-text">{t('row', { n: i + 1, label: q.label })}</span>
                  <span className="text-meta text-text-2">
                    {t('meta', {
                      type: t(`types.${q.type}`),
                      required: q.required ? 'yes' : 'no',
                      minutes: q.minutes ?? 0,
                      timed: q.minutes === null ? 'no' : 'yes',
                    })}
                  </span>
                </span>
                <span className="flex">
                  <IconButton
                    variant="ghost"
                    icon={<Pencil aria-hidden="true" className="size-4" />}
                    label={t('edit')}
                    aria-label={t('editOf', { n: i + 1 })}
                    disabled={editing !== null}
                    onClick={() => editor.onEdit(q.id)}
                  />
                  <IconButton
                    variant="ghost"
                    icon={<ArrowUp aria-hidden="true" className="size-4" />}
                    label={t('moveUp')}
                    aria-label={t('moveUpOf', { n: i + 1 })}
                    disabled={i === 0 || editing !== null}
                    onClick={() => editor.onMove(q.id, -1)}
                  />
                  <IconButton
                    variant="ghost"
                    icon={<ArrowDown aria-hidden="true" className="size-4" />}
                    label={t('moveDown')}
                    aria-label={t('moveDownOf', { n: i + 1 })}
                    disabled={i === questions.length - 1 || editing !== null}
                    onClick={() => editor.onMove(q.id, 1)}
                  />
                  <IconButton
                    variant="ghost"
                    icon={<Trash2 aria-hidden="true" className="size-4" />}
                    label={t('remove')}
                    aria-label={t('removeOf', { n: i + 1 })}
                    disabled={editing !== null}
                    onClick={() => editor.onRemove(q.id)}
                  />
                </span>
              </li>
            ),
          )}
        </ol>
      )}
      {editor.adding ? (
        <QuestionForm editor={editor} />
      ) : (
        editing === null && (
          <Button className="self-start" disabled={questions.length >= MAX_QUESTIONS} onClick={editor.onAdd}>
            {t('add')}
          </Button>
        )
      )}
      <output className="block text-meta text-text-2 empty:hidden">
        {status === 'saved' && t('saved')}
        {status && status !== 'saved' && status !== 'saving' && (
          <span className="text-err-text">{t(`errors.${status}`)}</span>
        )}
      </output>
    </section>
  );
}

/** One question being written: its type, wording and, by type, its options or the work sample's task. */
function QuestionForm({ editor }: { editor: QuestionEditorView }) {
  const t = useTranslations('evidenceRequests.form.questions');
  const tForm = useTranslations('forms');
  const { form, competencies } = editor;
  const { register, errors, type } = form;
  const work = type === 'work_sample';
  const choice = type === 'single_choice' || type === 'multiple_choice';
  // Through questionError: a message off the list (zod's own) reads as "That did not go through", never a missing key.
  const error = (message: string | undefined) => message && t(`errors.${questionError(message)}`);
  return (
    <fieldset className="flex flex-col gap-3 rounded-control border border-border p-3">
      <legend className="px-1 text-meta font-bold text-text">{t(editor.adding ? 'newTitle' : 'editTitle')}</legend>
      <Field label={t('type')}>
        {(control) => (
          <Select {...control} {...register('type')}>
            {QUESTION_TYPES.map((value) => (
              <option key={value} value={value} disabled={value === 'work_sample' && competencies.length === 0}>
                {t(`types.${value}`)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {work && <Note>{t('workSampleNote')}</Note>}
      {work && (
        <Field label={t('competency')} error={error(errors.competencyId?.message)}>
          {(control) => (
            <Select {...control} {...register('competencyId')}>
              <option value="">{t('chooseCompetency')}</option>
              {competencies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <Field label={t(work ? 'titleLabel' : 'label')} error={error(errors.label?.message)}>
        {(control) => <Input {...control} {...register('label')} maxLength={work ? WORK_TITLE_MAX : LABEL_MAX} />}
      </Field>
      {work ? (
        <Field label={t('task')} error={error(errors.task?.message)}>
          {(control) => <Textarea {...control} {...register('task')} rows={4} maxLength={WORK_TASK_MAX} />}
        </Field>
      ) : (
        <Field label={t('help')} error={error(errors.help?.message)}>
          {(control) => <Textarea {...control} {...register('help')} rows={2} maxLength={HELP_MAX} />}
        </Field>
      )}
      {choice && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-meta font-bold text-text">{t('options')}</legend>
          {form.options.map((_, i) => (
            <div key={i} className="flex items-end gap-2">
              <Field className="flex-1" label={t('option', { n: i + 1 })} error={error(errors.options?.[i]?.message)}>
                {(control) => <Input {...control} {...register(`options.${i}`)} maxLength={OPTION_MAX} />}
              </Field>
              <IconButton
                variant="ghost"
                icon={<Trash2 aria-hidden="true" className="size-4" />}
                label={t('removeOption', { n: i + 1 })}
                disabled={form.options.length <= 2}
                onClick={() => form.onRemoveOption(i)}
              />
            </div>
          ))}
          {errors.options?.message && <p className="text-meta text-err-text">{error(errors.options.message)}</p>}
          <Button
            size="compact"
            className="self-start"
            disabled={form.options.length >= OPTIONS_MAX}
            onClick={form.onAddOption}
          >
            {t('addOption')}
          </Button>
        </fieldset>
      )}
      {work && (
        <RadioGroup
          legend={t('minutes')}
          value={form.minutes}
          onValueChange={form.onMinutes}
          options={WORK_MINUTES.map((m) => ({ value: String(m), label: t('minutesValue', { minutes: m }) }))}
        />
      )}
      {work && (
        <RadioGroup
          legend={t('aiPolicy')}
          value={form.aiPolicy}
          onValueChange={form.onAiPolicy}
          options={AI_POLICIES.map((p) => ({ value: p, label: t(`aiPolicies.${p}`) }))}
        />
      )}
      <Checkbox label={t('required')} {...register('required')} />
      <ButtonRow
        cancel={
          <Button variant="ghost" onClick={form.onCancel}>
            {t('cancel')}
          </Button>
        }
        main={
          <Button aria-label={t('save')} aria-busy={editor.status === 'saving' || undefined} onClick={form.onSubmit}>
            {tForm('save')}
          </Button>
        }
      />
    </fieldset>
  );
}
