'use client';

// AIV-P1-200: the candidate's answers about a transcript, live tasks and extra time, between the guidelines and the join
// action of the interview page. No artboard draws it (listed deviation); it follows the guidelines section above it. The
// join action never depends on it: "No, notes only", or no answer, joins the same. "Save my answers" is a secondary
// button, so the page keeps one primary action (the join link).
import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Checkbox, RadioGroup } from '@credalent/ui';
import { useId } from 'react';
import type { ConsentModel } from '../domain/consent.ts';

const yesNo = (on: boolean) => (on ? 'yes' : 'no');

export function ConsentSection({ model }: { model: ConsentModel }) {
  const t = useTranslations('interviewJoin');
  // shortcut: one wording exists (interview-consent@1, which `model.wording` always names); a second version adds its
  // namespace here and picks by `model.wording`, so an answer given on the first keeps showing it.
  const c = useTranslations('interviewJoin.consent.interview-consent@1');
  const noteId = useId();
  const transcriptionDetailId = useId();
  const challengesDetailId = useId();
  const { choice, result } = model;
  // `gone` never reaches here: the page above shows the closed-link page.
  const problem = result && result.status !== 'saved' && result.status !== 'gone' ? result.status : null;
  const notTaken = result?.status === 'saved' && !result.taken;
  const status = notTaken
    ? 'notTaken'
    : model.started
      ? model.transcribing
        ? 'startedAgreed'
        : result?.status === 'saved'
          ? 'stopped'
          : 'startedNotes'
      : model.unsaved
        ? 'unsaved'
        : model.answered
          ? 'saved'
          : 'notAnswered';
  return (
    <section aria-labelledby="consent-title" className="flex flex-col gap-4">
      <h2 id="consent-title" className="font-display text-[20px] font-bold">
        {c('heading')}
      </h2>
      <p className="max-w-[62ch] text-[16px] leading-6">{c('intro')}</p>
      {!model.started && (
        <>
          <div className="flex flex-col gap-1.5">
            <RadioGroup
              legend={c('transcriptionQuestion')}
              name="transcription"
              value={yesNo(choice.transcription)}
              onValueChange={(value) => model.onChange({ transcription: value === 'yes' })}
              disabled={model.pending}
              aria-describedby={transcriptionDetailId}
              options={[
                { value: 'yes', label: c('yesTranscribe') },
                { value: 'no', label: c('noNotes') },
              ]}
            />
            <p id={transcriptionDetailId} className="max-w-[62ch] text-meta text-text-2">
              {c('transcriptionDetail')}
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <RadioGroup
              legend={c('challengesQuestion')}
              name="challenges"
              value={yesNo(choice.challenges)}
              onValueChange={(value) => model.onChange({ challenges: value === 'yes' })}
              disabled={model.pending}
              aria-describedby={challengesDetailId}
              options={[
                { value: 'yes', label: c('yes') },
                { value: 'no', label: c('no') },
              ]}
            />
            <p id={challengesDetailId} className="max-w-[62ch] text-meta text-text-2">
              {c('challengesDetail')}
            </p>
          </div>
          <Checkbox
            label={c('extraTime')}
            checked={choice.extraTime}
            disabled={model.pending}
            onChange={(event) => model.onChange({ extraTime: event.target.checked })}
          />
          <button
            type="button"
            className={`${buttonClassName()} self-start`}
            aria-disabled={model.pending}
            onClick={model.onSave}
            aria-describedby={noteId}
          >
            {t('consent.save')}
          </button>
        </>
      )}
      {model.started && model.transcribing && (
        <button
          type="button"
          className={`${buttonClassName()} self-start`}
          aria-disabled={model.pending}
          onClick={model.onStop}
          aria-describedby={noteId}
        >
          {t('consent.stop')}
        </button>
      )}
      {/* Mounted empty, so a message that appears is announced. aria-disabled, not disabled, on the buttons (the shared Button follows `disabled` only): a disabled button drops the focus. */}
      <output id={noteId} ref={model.noteRef} tabIndex={-1} className="block max-w-[62ch] text-meta text-text-2">
        {problem ? '' : t(`consent.${status}`)}
      </output>
      <p role="alert" className="text-meta font-semibold text-err-text empty:hidden">
        {problem && t(problem === 'failed' ? 'consent.failed' : problem)}
      </p>
    </section>
  );
}
