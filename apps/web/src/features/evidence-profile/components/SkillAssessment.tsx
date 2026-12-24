'use client';
// AIV-P1-563 adds the independent skill score below R-Candidate's fit, with links to its evidence cards.
import { useTranslations } from '@credalent/i18n/react';
import { Card, ScoreWithUncertainty, ValueBasis } from '@credalent/ui';
import { evidenceAnchor, type ProfileData } from '../domain/profile.ts';

export function SkillAssessment({
  score,
  sources,
  cards,
  fitBacked,
}: {
  score: ProfileData['skillScore'];
  sources?: ProfileData['skillSources'];
  cards: ProfileData['competencies'];
  /** The competency score's backed part, to say why the skill score is above it (AIV-P1-563); the two are never combined. */
  fitBacked?: number;
}) {
  const t = useTranslations();
  const line = (backed: number, upTo?: number) =>
    upTo === undefined ? t('score.backed', { backed }) : t('score.backedUpToCompact', { backed, upTo });
  const shown = new Set(cards.flatMap((card) => card.items.map((i) => i.id)));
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
            {score.backedScore !== null && fitBacked !== undefined && score.backedScore > fitBacked && (
              <p>{t('skillAssessment.higher', { skill: score.backedScore, fit: fitBacked })}</p>
            )}
            {score.backedScore !== null && score.upperBound !== null && (
              <ScoreWithUncertainty
                backed={score.backedScore}
                upTo={score.upperBound}
                backedLabel={(b) => line(b)}
                captionLabel={line}
                upToLabel={(upTo) => t('score.upToCompact', { upTo })}
                unavailableLabel={t('score.unavailable')}
              />
            )}
            <p className="flex flex-wrap items-center gap-2 text-meta text-text-2">
              <ValueBasis basis="observed" label={t('ranking.observed')} />
              {t('skillAssessment.coverage', { covered: score.covered, total: score.rows.length })}
              {score.confidence && t('skillAssessment.confidence', { value: score.confidence })}
            </p>
            {score.rows.map((r) => (
              <div key={r.id} className="border-t border-border pt-3">
                <h3 className="text-card text-text">{r.name}</h3>
                <p>
                  {t('skillAssessment.needs', {
                    type: r.mandatory ? 'mandatory' : 'desirable',
                    level: t('proficiency.level', { level: r.required }),
                  })}
                </p>
                <p>
                  {r.level
                    ? t('skillAssessment.shown', { level: t('proficiency.level', { level: r.level }) })
                    : t(
                        r.unresolved
                          ? 'skillAssessment.unresolved'
                          : r.claimed
                            ? 'skillAssessment.claim'
                            : 'skillAssessment.missing',
                      )}
                  {' · '}
                  {t('skillAssessment.status', { status: r.status })}
                </p>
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
            ))}
          </>
        )}
      </section>
    </Card>
  );
}
