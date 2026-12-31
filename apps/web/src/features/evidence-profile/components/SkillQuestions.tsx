'use client';
// AIV-P1-564: "Questions by skill" under an interview's scorecard. The Interview artboard draws the guide per competency
// only; this card is under the competency in the guide tab (AIV-P1-787), not inside its card.

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, StatusBadge } from '@credalent/ui';
import { purposeOf, type SkillQuestion } from '../domain/skillQuestions.ts';
import { SKILL_STATE_TONE } from '../domain/skillGaps.ts';

export function SkillQuestions({ questions, onRetry }: { questions: SkillQuestion[] | 'failed'; onRetry: () => void }) {
  const t = useTranslations();
  if (questions !== 'failed' && questions.length === 0) return null;
  return (
    <Card as="section" aria-labelledby="skill-questions" contentClassName="flex flex-col gap-4">
      <h2 id="skill-questions" className="font-display text-section text-text">
        {t('skillQuestions.title')}
      </h2>
      {questions === 'failed' ? (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          {t('skillQuestions.failed')}
          <Button onClick={onRetry}>{t('access.retry')}</Button>
        </div>
      ) : (
        <ul className="flex flex-col gap-4">
          {questions.map((q) => (
            <li key={q.id} className="flex flex-col gap-1 border-t border-border pt-3">
              <h3 className="text-card text-text">{q.name}</h3>
              <p>
                <StatusBadge status={SKILL_STATE_TONE[q.state]} label={t(`skillAssessment.state.${q.state}`)} />
              </p>
              <p className="text-body text-text">
                {t(`skillQuestions.question.${purposeOf(q.state)}`, { skill: q.name })}
              </p>
              <p className="text-meta text-text-2">
                {t('skillQuestions.purpose', { purpose: t(`skillQuestions.why.${purposeOf(q.state)}`) })}
              </p>
              <p className="text-meta text-text-2">
                {t('skillQuestions.gap', {
                  type: q.mandatory ? 'mandatory' : 'desirable',
                  level: t('proficiency.level', { level: q.required }),
                })}
              </p>
              {q.citations.length === 0 ? (
                <p className="text-meta text-text-2">{t('skillQuestions.nothingCited')}</p>
              ) : (
                <ul className="flex flex-col gap-1 text-meta text-text-2">
                  {q.citations.map((c) => (
                    <li key={c.key}>
                      {c.source}
                      {c.quote && <q className="ms-1 break-words">{c.quote}</q>}
                      <span className="block">{c.limit}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
