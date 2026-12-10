import { useTranslations } from '@credalent/i18n/react';
import { CloseIcon, IconButton, SendIcon, SuccessBanner } from '@credalent/ui';
import { Fragment } from 'react';
import type { SuggestionController } from '../domain/suggestion.ts';

/**
 * "Suggested scoring guide change" (Calibrate artboard, AIV-P2-072). Deviations: "rubric" is "scoring guide" in every
 * line (the copy lint); "Propose" and "Keep" are icon-only with a tooltip and the same words as their name, and not the
 * artboard's primary button ("Calibrate with AI" is the page's one primary, owner's word of 10 Dec 2026); the cited
 * reasons' AI-drafted count follows "From your two disagreements" (same amendment); hiring owners see the suggestion
 * without the two buttons, since the scoring guide is the recruiter's to change (ADR-014).
 */
export function SuggestedChange({ controller, canPropose }: { controller: SuggestionController; canPropose: boolean }) {
  const t = useTranslations('calibrate.suggestion');
  const { view, pending, error, onPropose, onKeep } = controller;
  return (
    <section
      aria-labelledby="calibrate-suggestion"
      aria-busy={view.status === 'loading'}
      className="flex flex-col gap-3 rounded-card border border-text bg-surface p-5 shadow-1"
    >
      <h2 id="calibrate-suggestion" className="font-display text-section text-text">
        {t('title')}
      </h2>
      {view.status === 'loading' && <p className="text-meta text-text-2">{t('loading')}</p>}
      {view.status === 'none' && <p className="text-text-2">{t('none')}</p>}
      {view.status === 'suggested' && (
        <>
          <p className="text-meta text-text-2">
            {t('from', { count: view.views.length })}
            {view.drafted > 0 && ` · ${t('drafted', { count: view.drafted })}`}
          </p>
          <p>
            {view.raised.map((r, i) => (
              <Fragment key={r.name}>
                {i > 0 && t('and')}
                <strong className="font-semibold">{r.name}</strong>{' '}
                <span className="text-text-2">{t('raise', { from: r.from, to: r.to })}</span>
              </Fragment>
            ))}
            <span className="text-text-2">
              {t('taking', {
                list: view.lowered.map((l) => t('takingFrom', { points: l.points, name: l.name })).join(t('and')),
              })}
            </span>
          </p>
          <p className="text-meta text-text-2">
            {t('effect')}{' '}
            {view.moves.map((m) => {
              const name = m.name ?? t('unnamed');
              return `${m.from === m.to ? t('stays', { name, rank: m.from }) : t('move', { name, from: m.from, to: m.to })} `;
            })}
            {t(view.topThreeSame ? 'topSame' : 'topChange')}
          </p>
          {canPropose && (
            <div className="flex flex-wrap gap-2">
              <IconButton
                label={t('propose', { version: view.version + 1 })}
                icon={<SendIcon />}
                disabled={pending}
                onClick={onPropose}
              />
              <IconButton
                label={t('keep', { version: view.version })}
                icon={<CloseIcon />}
                disabled={pending}
                onClick={onKeep}
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-meta text-err-text">
              {t(error)}
            </p>
          )}
        </>
      )}
      {/* Mounted empty with the section, so the outcome is announced when it arrives. */}
      <SuccessBanner>
        {view.status === 'proposed' &&
          (view.owner
            ? t('sent', { version: view.version, owner: view.owner, inForce: view.inForce })
            : t('sentNoOwner', { version: view.version, inForce: view.inForce }))}
        {view.status === 'kept' && t('kept', { version: view.version })}
      </SuccessBanner>
    </section>
  );
}
