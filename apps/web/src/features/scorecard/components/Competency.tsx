'use client';

import { useTranslations } from '@credalent/i18n/react';
import { MARKS, NOTE_MAX, notAssessed, RATINGS, type Mark, type Rating } from '@credalent/interviews';
import { Accordion, Button, Card, Label, SegmentedControl, Textarea } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { CodeCitations, Standing, type Finding } from '@/features/evidence-profile';
import type { ScorecardCompetency } from '../domain/scorecard.ts';
import { CompetencyChip, CompetencyEvidence } from './CompetencyEvidence.tsx';
import { RatingHelp } from './RatingScale.tsx';
import type { Ready } from './Scorecard.tsx';

export function Competency({
  competency,
  view,
  findings = new Map(),
  withEvidence = true,
  withChip = true,
  withScale = true,
  hide = null,
}: {
  competency: ScorecardCompetency;
  view: Ready;
  findings?: ReadonlyMap<string, readonly Finding[]>;
  /** The live page shows the evidence beside the question, as "Evidence so far" (AIV-P1-514). */
  withEvidence?: boolean;
  /** Off where the row above the card already shows the chip (the live page's other questions). */
  withChip?: boolean;
  /** The scale sits beside the rating (the scorecard); off on the live page, which has its own card (AIV-P1-714). */
  withScale?: boolean;
  /** One column: the "Interview guide" tab shows the evidence, "My questions" the questions, rating and note. */
  hide?: 'evidence' | 'questions' | null;
}) {
  const t = useTranslations();
  const { competencyId: id, name, evidence } = competency;
  const found = findings.get(id) ?? [];
  const draft = view.draft.competencies.find((c) => c.competencyId === id);
  if (!draft) return null;
  const untested = notAssessed(draft);
  const noNote = view.noNote.includes(id);
  const scaleIds = withScale ? 'rating-effect rating-scale' : 'rating-scale';
  return (
    <Card>
      <section aria-labelledby={`competency-${id}`} className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {/* Focusable, so the live page can move the focus here when it changes question (AIV-P1-514). */}
          <h2 id={`competency-${id}`} tabIndex={-1} className="flex-[1_1_220px] font-display text-section text-text">
            {name}{' '}
            <span className="font-sans text-meta font-normal text-text-2 tabular-nums">
              {t('candidateProfile.weight', { weight: competency.weightPercent })}
            </span>
          </h2>
          {withChip && <CompetencyChip competency={competency} />}
          {evidence?.lead && <Standing {...evidence.lead} />}
        </div>
        <div className={hide === 'evidence' ? 'hidden' : 'contents'}>
          {withEvidence && (
            // A short summary above, the cited items, their limit and sources one fold away (AIV-P1-714).
            <Accordion title={t('scorecard.viewEvidence')}>
              <CompetencyEvidence competency={competency} findings={found} upTo={view.assessed?.upperBound ?? null} />
            </Accordion>
          )}
          {competency.description && (
            <p className="flex max-w-[72ch] flex-col gap-1 text-body text-text">
              <span className="text-meta font-bold">{t('scorecard.guide.forCandidate')}</span>
              {competency.description}
            </p>
          )}
        </div>
        <div className={hide === 'questions' ? 'hidden' : 'contents'}>
          <div className="flex flex-col gap-2">
            <span className="text-meta font-bold text-text">{t('scorecard.questions')}</span>
            {competency.questions.length === 0 && (
              <p className="text-meta text-text-2">
                {t('scorecard.noQuestions')}{' '}
                {/* profileHref builds the path from opaque ids, which typed routes cannot check. */}
                <Link href={view.profileHref as Route} className="underline underline-offset-2 hover:text-text">
                  {t('scorecard.suggestOnProfile')}
                </Link>
              </p>
            )}
            <ol className="flex max-w-[72ch] flex-col gap-3 text-body text-text">
              {draft.questions.map((question, i) => {
                const suggested = competency.questions[i];
                return (
                  // The model may repeat a question, and questions are never reordered.
                  <li key={`${i}:${question.text}`} className="flex flex-col gap-1">
                    {question.text && (
                      <span className="text-meta font-bold text-text-2">
                        {t('scorecard.questionOf', { number: i + 1, of: competency.questions.length })}
                      </span>
                    )}
                    {question.text && <span className="text-card">{question.text}</span>}
                    {suggested?.code && <CodeCitations code={suggested.code} />}
                    {suggested && <AnswerGuide question={suggested} />}
                    <SegmentedControl
                      // The legend is the visible label of the interviewer's own questions, and read only for the rest.
                      legend={question.text ? t('scorecard.question', { number: i + 1 }) : t('scorecard.ownQuestions')}
                      {...(question.text && { className: '[&>legend]:sr-only' })}
                      options={MARKS.map((mark) => ({ value: mark, label: t(`scorecard.marks.${mark}`) }))}
                      value={question.mark ?? ''}
                      onValueChange={(value) => view.onMark(id, i, value as Mark)}
                      disabled={!view.canEdit}
                    />
                    {/* A radio cannot be unchecked: the way back to "no mark" (the controller clears on the same mark). */}
                    {view.canEdit && question.mark !== null && (
                      <Button
                        variant="ghost"
                        className="self-start"
                        aria-label={t('scorecard.clearMarkFor', {
                          question: question.text
                            ? t('scorecard.question', { number: i + 1 })
                            : t('scorecard.ownQuestions'),
                        })}
                        onClick={() => question.mark && view.onMark(id, i, question.mark)}
                      >
                        {t('scorecard.clearMark')}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ol>
            {!!competency.codeQuestions?.length && (
              <div className="flex max-w-[72ch] flex-col gap-2 text-body text-text">
                <span id={`code-questions-${id}`} className="text-meta font-bold text-text-2">
                  {t('scorecard.codeQuestions')}
                </span>
                <ul aria-labelledby={`code-questions-${id}`} className="flex flex-col gap-3">
                  {competency.codeQuestions.map((question, i) => (
                    // The model may repeat a question, and questions are never reordered.
                    <li key={`${i}:${question.text}`} className="flex flex-col gap-1">
                      <span className="text-card">{question.text}</span>
                      {question.code && <CodeCitations code={question.code} />}
                      <AnswerGuide question={question} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
          {/* A ready guide's live task (AIV-P2-003); the Live task panel above reveals it to the candidate (AIV-P2-055). */}
          {view.guide?.status === 'ready' &&
            (competency.liveTask ? (
              <div className="flex max-w-[72ch] flex-col gap-1 text-body text-text">
                <span className="text-meta font-bold">{t('scorecard.guide.liveTask')}</span>
                <span>{competency.liveTask.scenario}</span>
                <span className="text-meta text-text-2">
                  {t('scorecard.guide.taskMeta', {
                    minutes: competency.liveTask.minutes,
                    policy: t(`scorecard.guide.aiPolicy.${competency.liveTask.aiPolicy}`),
                  })}
                </span>
                <span className="text-meta text-text-2">
                  <strong className="font-bold text-text">{t('scorecard.guide.probes')}</strong>{' '}
                  {competency.liveTask.quotes.map((quote) => `“${quote}”`).join(' ')}
                </span>
              </div>
            ) : (
              <p className="text-meta text-text-2">{t('scorecard.guide.noLiveTask')}</p>
            ))}
          <div className="-mx-4 flex flex-col gap-2 border-t border-border px-4 pt-4">
            <SegmentedControl
              legend={
                <>
                  {t('scorecard.assessment')}
                  <span className="sr-only">{`: ${name}`}</span>
                </>
              }
              options={RATINGS.map((value) => ({ value, label: t(`scorecard.ratings.${value}`) }))}
              // SAFETY: a competency that was not tested shows no rating and takes none (AGENTS.md 1.6).
              value={untested ? '' : (draft.rating ?? '')}
              onValueChange={(value) => view.onRate(id, value as Rating)}
              disabled={untested || !view.canEdit}
              aria-describedby={untested ? `untested-${id} ${scaleIds}` : scaleIds}
            />
            {withScale && <RatingHelp rating={untested ? null : draft.rating} />}
            {untested && (
              <p id={`untested-${id}`} className="text-body font-normal text-text">
                {t('scorecard.notAssessed')}
              </p>
            )}
            <div className="flex flex-col gap-2">
              <Label htmlFor={`note-${id}`}>{t('scorecard.note')}</Label>
              <Textarea
                id={`note-${id}`}
                aria-invalid={noNote}
                aria-describedby={noNote ? `no-note-${id} note-count-${id}` : `note-count-${id}`}
                rows={2}
                maxLength={NOTE_MAX}
                className="resize-y"
                placeholder={t('scorecard.notePlaceholder')}
                value={draft.note}
                disabled={!view.canEdit}
                onChange={(event) => view.onNote(id, event.target.value)}
              />
              <p id={`note-count-${id}`} className="text-meta text-text-2 tabular-nums">
                {t('scorecard.noteCount', { count: draft.note.length, max: NOTE_MAX })}
              </p>
              {noNote && (
                <p id={`no-note-${id}`} role="alert" className="text-body font-normal text-text">
                  {/* Not shown lowers the evidence: its note says what was asked and what was missing (AIV-P1-274). */}
                  {t(draft.rating === 'not_shown' ? 'scorecard.addNoteNotShown' : 'scorecard.addNote')}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </Card>
  );
}

function AnswerGuide({ question }: { question: ScorecardCompetency['questions'][number] }) {
  const t = useTranslations();
  return (
    <Accordion title={t('scorecard.answerGuide')}>
      <span className="text-meta text-text-2">
        <strong className="font-bold text-text">{t('suggestedQuestions.strong')}</strong> {question.strongAnswer}
      </span>
      <span className="text-meta text-text-2">
        <strong className="font-bold text-text">{t('suggestedQuestions.weak')}</strong> {question.weakAnswer}
      </span>
    </Accordion>
  );
}
