'use client';

import type { ReactNode } from 'react';
import { useTranslations } from '@credalent/i18n/react';
import { Chip, ClockIcon, EvidenceHighlight } from '@credalent/ui';
import { FindingLines, LimitLine, Standing, type Finding } from '@/features/evidence-profile';
import type { ScorecardCompetency } from '../domain/scorecard.ts';

const svg = (path: ReactNode) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    className="size-3.5 flex-none"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {path}
  </svg>
);
const claimIcon = <ClockIcon className="size-3.5 flex-none" />;
const unassessedIcon = svg(<circle cx="12" cy="12" r="9" strokeDasharray="3 3" />);
const linkIcon = svg(
  <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
);

/**
 * What the round tests, as a chip with its icon and word (AIV-P1-514): "Claim to test" for a competency that rests on
 * claims only, "Unassessed" for one with no evidence at all; nothing for one with evidence behind it.
 */
export function CompetencyChip({ competency: { evidence } }: { competency: Pick<ScorecardCompetency, 'evidence'> }) {
  const t = useTranslations();
  if (evidence?.claimOnly)
    return (
      <Chip tone="warn" icon={claimIcon}>
        {t('scorecard.claimToTest')}
      </Chip>
    );
  if (!evidence || evidence.items.length === 0) return <Chip icon={unassessedIcon}>{t('scorecard.unassessed')}</Chip>;
  return null;
}

/**
 * What the latest assessment cites for a competency: its interview findings, each cited item's own words (only what the
 * proven level rests on highlighted), the limit and the sources. On the scorecard's card, and the live page's "Evidence
 * so far" (AIV-P1-514).
 */
export function CompetencyEvidence({
  competency: { evidence },
  findings: found = [],
  upTo = null,
}: {
  competency: ScorecardCompetency;
  findings?: readonly Finding[];
  upTo?: number | null;
}) {
  const t = useTranslations();
  return (
    <>
      {found.length > 0 && <FindingLines findings={found} claims={evidence?.claims ?? false} upTo={upTo} />}
      {!evidence || evidence.items.length === 0 ? (
        <p className="text-body text-text-2">{t('candidateProfile.noEvidence')}</p>
      ) : (
        <ul className="flex max-w-[72ch] flex-col gap-1.5 text-body text-text">
          {evidence.items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {/* SAFETY: the highlighter marks only what the proven level rests on; a claim stays plain (AGENTS.md 1.6). */}
              <span>
                {item.highlighted ? (
                  <EvidenceHighlight
                    text={item.excerpt}
                    citations={[{ start: 0, end: item.excerpt.length, sourceId: item.id }]}
                    markLabel={t('candidateProfile.markLabel')}
                    source={item.source ?? ''}
                  />
                ) : (
                  item.excerpt
                )}
              </span>
              {/* SAFETY: an item weaker than the row's lead says so itself; it never reads under the lead's tag. */}
              {item.own && <Standing {...item.own} under={evidence.lead} />}
            </li>
          ))}
        </ul>
      )}
      {evidence && <LimitLine card={evidence} />}
      {evidence && evidence.sources.length > 0 && (
        <ul
          aria-label={t('candidateProfile.sources')}
          className="flex flex-wrap gap-x-4.5 gap-y-1.5 text-meta text-text-2"
        >
          {evidence.sources.map((chip) => (
            <li key={chip.key} className="inline-flex items-center gap-1.5">
              {linkIcon}
              <span>
                {chip.kind === 'check' ? (
                  t('candidateProfile.checked', { method: chip.method, at: chip.at })
                ) : chip.kind === 'text' ? (
                  chip.text
                ) : (
                  <a
                    // A file opens through the route that issues its 5-minute link and audits the access; the id is opaque.
                    href={chip.kind === 'link' ? chip.url : `/api/files/${chip.fileId}/link`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline underline-offset-2 hover:text-text"
                  >
                    {chip.text}
                    <span className="sr-only"> {t('candidateProfile.newTab')}</span>
                  </a>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
