'use client';
// AIV-P1-563 adds the independent skill score below R-Candidate's fit, with links to its evidence cards. AIV-P1-564
// adds each skill's gap state and its ask. Deviation: the button names the skill ("Ask for: show work with X"), not
// its expected evidence, whose level description is a sentence too long for a button; the preview's message has it.
import { useFormatter, useTranslations } from '@credalent/i18n/react';
import { Button, Card, ScoreWithUncertainty, StatusBadge, ValueBasis } from '@credalent/ui';
import { evidenceAnchor, type ProfileData } from '../domain/profile.ts';
import { SKILL_STATE_TONE, skillAnchor } from '../domain/skillGaps.ts';

export function SkillAssessment({
  score,
  sources,
  cards,
  fit,
  gaps,
  onAsk,
}: {
  score: ProfileData['skillScore'];
  sources?: ProfileData['skillSources'];
  cards: ProfileData['competencies'];
  /** The competency score, shown beside the skill score (AIV-P1-564), each with its basis; the two are never combined. */
  fit?: { backed: number; upTo: number };
  /** Each skill's gap state and what was asked of it (AIV-P1-564), by skill id. */
  gaps?: ProfileData['skillGaps'];
  /** Opens a request preview asking to be shown one skill; absent for members who may not ask. */
  onAsk?: ((skillId: string) => void) | null | undefined;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const line = (backed: number, upTo?: number) =>
    upTo === undefined ? t('score.backed', { backed }) : t('score.backedUpToCompact', { backed, upTo });
  const shown = new Set(cards.flatMap((card) => card.items.map((i) => i.id)));
  const scored = (label: string, backed: number, upTo: number) => (
    <div className="flex min-w-0 flex-col gap-1">
      <h3 className="text-card text-text">{label}</h3>
      <ScoreWithUncertainty
        backed={backed}
        upTo={upTo}
        backedLabel={(b) => line(b)}
        captionLabel={line}
        upToLabel={(u) => t('score.upToCompact', { upTo: u })}
        unavailableLabel={t('score.unavailable')}
      />
      <ValueBasis basis="observed" label={t('ranking.observed')} />
    </div>
  );
  return (
    <Card>
      <section aria-labelledby="skill-title" className="flex flex-col gap-3">
        <h2 id="skill-title" className="font-display text-section text-text">
          {t('skillAssessment.title')}
        </h2>
        {!score ? (
          <p>{t(score === null ? 'skillAssessment.none' : 'skillAssessment.pending')}</p>
        ) : (
          <>
            <p>{t('skillAssessment.explanation')}</p>
            {score.backedScore !== null && fit && score.backedScore > fit.backed && (
              <p>{t('skillAssessment.higher', { skill: score.backedScore, fit: fit.backed })}</p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              {fit && scored(t('skillAssessment.competencyScore'), fit.backed, fit.upTo)}
              {score.backedScore !== null &&
                score.upperBound !== null &&
                scored(t('skillAssessment.title'), score.backedScore, score.upperBound)}
            </div>
            <p className="flex flex-wrap items-center gap-2 text-meta text-text-2">
              {t('skillAssessment.coverage', { covered: score.covered, total: score.rows.length })}
              {score.confidence && t('skillAssessment.confidence', { value: score.confidence })}
            </p>
            {score.rows.map((r) => {
              const gap = gaps?.[r.id];
              return (
                <div key={r.id} id={skillAnchor(r.id)} className="flex flex-col gap-1 border-t border-border pt-3">
                  <h3 className="text-card text-text">{r.name}</h3>
                  <p>
                    {t('skillAssessment.needs', {
                      type: r.mandatory ? 'mandatory' : 'desirable',
                      level: t('proficiency.level', { level: r.required }),
                    })}
                  </p>
                  {gap && (
                    <p>
                      <StatusBadge
                        status={SKILL_STATE_TONE[gap.state]}
                        label={t(`skillAssessment.state.${gap.state}`)}
                      />
                    </p>
                  )}
                  <p>
                    {r.level &&
                      `${t('skillAssessment.shown', { level: t('proficiency.level', { level: r.level }) })} · `}
                    {t('skillAssessment.status', {
                      status: r.level && r.level > r.required ? 'exceeds' : r.status,
                    })}
                  </p>
                  {r.unresolved && <p>{t('skillAssessment.unresolved')}</p>}
                  {gap?.asked && (
                    <p className="text-meta text-text-2">
                      {t('skillAssessment.asked', {
                        state: gap.asked.state,
                        day: format.dateTime(new Date(gap.asked.at), 'weekdayLong'),
                        date: format.dateTime(new Date(gap.asked.at), 'dayMonth'),
                      })}
                    </p>
                  )}
                  {onAsk && gap && !gap.asked && (r.contradicted || r.level === null || r.level < r.required) && (
                    <div>
                      <Button onClick={() => onAsk(r.id)}>{t('skillAssessment.ask', { name: r.name })}</Button>
                    </div>
                  )}
                  {(r.requiredText || r.levelText || r.citations.length > 0) && (
                    <details>
                      <summary className="min-h-11 cursor-pointer py-2 text-action">
                        {t('skillAssessment.details')}
                      </summary>
                      <p>{r.requiredText}</p>
                      {r.required !== r.level && <p>{r.levelText}</p>}
                      {r.citations.map((c, i) => {
                        const source = sources?.[c.itemId + ':' + c.start];
                        const label = t('skillAssessment.mapping', {
                          certainty: Math.round(100 * c.confidence),
                          source: source?.name ?? t('skillAssessment.citation', { number: i + 1 }),
                        });
                        return (
                          <p key={c.itemId + ':' + c.start}>
                            {shown.has(c.itemId) ? (
                              <a
                                className="inline-flex min-h-11 items-center text-action underline"
                                href={'#' + evidenceAnchor(c.itemId)}
                              >
                                {label}
                              </a>
                            ) : (
                              label
                            )}{' '}
                            {source?.quote && <q className="break-words">{source.quote}</q>}
                            {source && <span className="block text-meta text-text-2">{source.limit}</span>}
                            {c.commit && <code className="break-all">{c.commit}</code>}
                          </p>
                        );
                      })}
                    </details>
                  )}
                </div>
              );
            })}
          </>
        )}
      </section>
    </Card>
  );
}
