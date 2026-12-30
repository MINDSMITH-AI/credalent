'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Ring, ValueBasis } from '@credalent/ui';
import type { EffectLine, EffectState } from '../domain/scorecard.ts';

// AIV-P2-005: "Effect on the assessment" (now "Score if you submit now", AIV-P1-514), the Interview artboard's card at the top of the right column
// (docs/01-design/artboards/Interview.dc.html): the empty line, a heading and a strength line per rating, the backed
// score line and "Every change is logged with your name, the time and your note."
// Deviations, each for the ticket, a rule, the data or another component:
// - the numbers are the assessment's own preview (`previewScoreChange`, AIV-P1-117), not the artboard's illustrative
//   ones. Strongly shown adds Medium evidence like Clearly shown, never Strong: one interviewer's word is not a second
//   source (AGENTS.md 1.6, AIV-P1-117), so both read "Supporting to Medium" (55 to 75 in the e2e). Not shown on a
//   claim reads "Supporting to Claim only" and the backed score stays: a claim already counts zero; under "Evidence
//   weakened" a line the artboard does not draw says what would lift it (AIV-P1-274);
// - the heading follows what moved (strength, then proven level), not the rating: a rating that moves nothing, such as
//   Clearly shown beside stronger checked work, reads "No change";
// - every rated competency gets its heading and strength line (the artboard draws one), and the backed score line is
//   one line under them all, with "Before: Observed" and "After: Observed" (AGENTS.md 1.7): the marker the result
//   carries once submitted, as a submitted scorecard's score is observed, not projected (AIV-P1-472; AIV-P1-514's
//   Gherkin asked for "Projection", which AIV-P1-472 pins against);
// AIV-P1-514 (R-Scorecard.dc.html, Credalent Blue): "Score if you submit now" heads the card, with the backed score
// "now" and "after" as two shared Rings (backed arcs only: no claim range is previewed) once the preview is ready; the
// artboard's "+8 backed. The performance testing claim becomes evidence." is the lines under them, from the preview.
// - the score line is a polite live region, asked for 400 ms after the last rating, so a run of clicks is announced
//   once; "Previewing…" (until the answer for the current ratings arrives), "Preview unavailable…" and, for an interview not
//   marked as started, that sentence with "Start interview" (AIV-P1-774) are the tickets' and X4's states, which the
//   artboard does not draw;
// - the card is not a named region: the meeting summary's preview card has the same title, and two landmarks of one
//   name fail axe's landmark-unique rule;
// - it shows only to someone who may fill in the scorecard; a read-only viewer submits nothing.

/** The previewed lines and the score line: the panel's body, and what the submit's confirm card shows (AIV-P1-387). */
// `live` is off in the confirm card: the panel beside the form already announces the score, once.
export function EffectLines({ state, live = true }: { state: EffectState; live?: boolean }) {
  const t = useTranslations();
  const strength = (value: EffectLine['to']) => (value ? t(`evidence.strength.${value}`) : t('evidence.strength.none'));
  return (
    <>
      {state.status === 'ready' &&
        state.lines.map((line) => (
          <div key={line.competencyId} className="flex flex-col gap-2">
            <span className="font-bold text-text">{t(`scorecard.effect.${line.direction}`)}</span>
            <span className="text-meta text-text-2">
              {line.from === line.to
                ? t('scorecard.effect.stays', { name: line.name, strength: strength(line.to) })
                : t('scorecard.effect.change', { name: line.name, from: strength(line.from), to: strength(line.to) })}
            </span>
            {/* What this rating adds and where it comes from: the scorecard, one person's word (AGENTS.md 1.6). */}
            <span className="text-meta text-text-2">
              <strong className="font-bold text-text">
                {t('scorecard.ratingLabel', { rating: t(`scorecard.ratings.${line.rating}`) })}
              </strong>{' '}
              {t(`scorecard.ratingEffects.${line.rating}`)}
            </span>
            <span className="text-meta text-text-2">
              <a href={`#competency-${line.competencyId}`} className="underline underline-offset-2 hover:text-text">
                {t('scorecard.effect.source')}
              </a>
              {'. '}
              {/* Its own limit, never the claim's (AIV-P1-472); a Not shown is the interviewer's finding (AIV-P1-473). */}
              {t(line.rating === 'not_shown' ? 'scorecard.effect.limitNotShown' : 'scorecard.effect.limit')}
            </span>
            {/* Only Not shown weakens evidence: say what would lift it (AIV-P1-274). */}
            {line.direction === 'weakened' && (
              <span className="text-meta text-text-2">{t('scorecard.effect.lift', { name: line.name })}</span>
            )}
          </div>
        ))}
      <div className="flex flex-wrap items-center gap-2">
        {/* Stays mounted so the new score line is announced. */}
        <p {...(live && { 'aria-live': 'polite' })} className="text-meta font-bold text-text tabular-nums">
          {state.status === 'ready'
            ? state.backedScore.from === state.backedScore.to
              ? t('scorecard.effect.scoreStays', { score: state.backedScore.to })
              : t('scorecard.effect.score', state.backedScore)
            : state.status === 'unavailable'
              ? t('scorecard.effect.unavailable')
              : state.status === 'notHeld'
                ? t('scorecard.effect.notStarted')
                : ''}
        </p>
        {state.status === 'ready' && (
          <>
            <ValueBasis basis="observed" label={t('interviewSummary.before')} />
            <ValueBasis basis="observed" label={t('interviewSummary.after')} />
          </>
        )}
      </div>
    </>
  );
}

/** `live`: the live page's "Score as you rate", the score before the interview and now (R-Live.dc.html). */
export function ScoreEffect({
  state,
  first,
  live = false,
  start,
}: {
  state: EffectState;
  first: string;
  live?: boolean;
  /** "Start interview", offered when the preview waits for it (AIV-P1-774); absent on the live page, mid-call. */
  start?: { pending: boolean; onStart: () => void };
}) {
  const t = useTranslations();
  const ring = (value: number, unit: string) => (
    <Ring
      size="summary"
      value={value}
      unit={unit}
      label={t('scorecard.effect.ring', { score: value, when: unit })}
      unavailableLabel={t('ranking.notYetAvailable')}
    />
  );
  return (
    <Card>
      <div className="flex flex-col gap-3">
        <h2 className="font-display text-section text-text">
          {t(live ? 'scorecard.live.scoreTitle' : 'scorecard.effect.title')}
        </h2>
        {state.status === 'ready' && (
          <div className="flex flex-wrap items-center justify-center gap-5">
            {ring(state.backedScore.from, t(live ? 'scorecard.effect.before' : 'scorecard.effect.now'))}
            {ring(state.backedScore.to, t(live ? 'scorecard.effect.withRatings' : 'scorecard.effect.after'))}
          </div>
        )}
        {state.status === 'empty' && (
          <p className="text-body text-text-2">{t('scorecard.effect.empty', { name: first })}</p>
        )}
        {state.status === 'pending' && <p className="text-body text-text-2">{t('scorecard.effect.pending')}</p>}
        <EffectLines state={state} />
        {state.status === 'notHeld' &&
          (start ? (
            <Button variant="secondary" className="self-start" disabled={start.pending} onClick={start.onStart}>
              {t('scorecard.effect.start')}
            </Button>
          ) : (
            <p className="text-meta text-text-2">{t('scorecard.effect.startOnScorecard')}</p>
          ))}
      </div>
    </Card>
  );
}
