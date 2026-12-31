'use client';

import { useTranslations } from '@credalent/i18n/react';
import { ProvenanceTag, StrengthMeter } from '@credalent/ui';
import type { EvidenceCard } from '../domain/evidenceCards.ts';
import type { Finding } from '../domain/history.ts';

// AIV-P1-165 §11, "Calm evidence cards": how a competency's cited evidence states its strength and its limit, on the
// profile and on the scorecard. Both use the shared StrengthMeter and ProvenanceTag; deviations are listed in
// EvidenceCards.tsx.

type Lead = NonNullable<EvidenceCard['lead']>;

/**
 * A strength with its provenance. A claim shows the strength it is stored with, the same label Compare shows for the
 * same line (#677 §10, decided 28 Nov 2026), and is named a claim in neutral ink beside it: no warning-coloured pill.
 * `under` is the row's lead when this is one item of the row: a second claim under a claim says nothing new.
 */
export function Standing({ strength, provenance, under }: Lead & { under?: Lead | null }) {
  const t = useTranslations();
  if (provenance === 'claim') {
    if (under?.provenance === 'claim') return null;
    // SAFETY: a claim is called a claim (AGENTS.md 1.6); its zero is stated once by LimitLine.
    return (
      <>
        <StrengthMeter strength={strength} label={t(`evidence.strength.${strength}`)} />
        <span className="text-meta text-text-2">{t('evidence.provenance.claim')}</span>
      </>
    );
  }
  return (
    <>
      <StrengthMeter strength={strength} label={t(`evidence.strength.${strength}`)} />
      {/* A referee's word wears the interviewer's look: someone's word, neither the candidate's nor checked work. */}
      <ProvenanceTag
        provenance={provenance === 'referee' ? 'interviewer' : provenance}
        label={t(`evidence.provenance.${provenance}`)}
      />
    </>
  );
}

/**
 * A row's limit, stated once: a row resting only on claims says it counts zero in the backed score, whatever strength
 * the claim is stored with (AGENTS.md 1.6); any other row gives its cited items' limits on one line.
 */
export function LimitLine({ card }: { card: Pick<EvidenceCard, 'claimOnly' | 'limits'> }) {
  const t = useTranslations('candidateProfile');
  if (!card.claimOnly && card.limits.length === 0) return null;
  return (
    <p className="max-w-[72ch] text-meta text-text-2">
      <strong className="font-bold text-text">{t('limit')}</strong>{' '}
      {/* SAFETY: claim-only is decided by what backs the proven level, never by the lead's stored strength. */}
      {card.claimOnly ? t('claimLimit') : card.limits.join(' ')}
    </p>
  );
}

/**
 * An interviewer's Not shown on the competency (AIV-P1-473): "Interview finding · Not shown in Round 1", the note quoted
 * and attributed to the interviewer, never the claim label or the claim limit. Beside a claim (`claims`) it says the
 * claim no longer counts towards "up to N" (`upTo`, the current figure). Neutral ink: a finding is not a verdict.
 */
// shortcut: "no longer counts" is said of every claim on the card; a claim recorded after the interview still counts.
// Name the items a finding weakened when the assessment offers that read.
export function FindingLines({
  findings,
  claims,
  upTo,
}: {
  findings: readonly Finding[];
  claims: boolean;
  upTo: number | null;
}) {
  const t = useTranslations('candidateProfile.finding');
  return findings.map((f, i) => {
    const round = f.round === null ? null : f.round.round;
    const by =
      f.actor.kind === 'you'
        ? t('byYou')
        : f.actor.kind === 'member' && f.actor.name
          ? t('byMember', { name: f.actor.name })
          : t('byInterviewer');
    return (
      <figure key={i} className="flex max-w-[72ch] flex-col gap-1 text-body text-text">
        <span className="text-meta font-bold">{round === null ? t('titleNoRound') : t('title', { round })}</span>
        {f.note && (
          <blockquote className="border-s-2 border-border-strong ps-3">{t('quote', { note: f.note })}</blockquote>
        )}
        <figcaption className="text-meta text-text-2">{by}</figcaption>
        {claims && upTo !== null && (
          <p className="text-meta text-text-2">
            {round === null ? t('narrowedNoRound', { upTo }) : t('narrowed', { round, upTo })}
          </p>
        )}
      </figure>
    );
  });
}
