import { Chip } from './Chip.tsx';
import { check, clock, gap, isLevel, open, refuse, Track } from './ScoreBar.tsx';

export type CompetencyRowProps = {
  /** "Retrieval and evaluation". */
  name: string;
  /** "Weight 20% · mandatory", from i18n. */
  weightLabel?: string;
  /** Level backed by evidence, 0 to 5. A claim never counts here (AGENTS.md 1.6). */
  proven: number;
  /** Level the candidate claims, proven to 5. */
  claimed: number;
  /** Level the job needs, from the rubric. */
  needed: number;
  /** Text equivalent of the bar: "Backed 1 of 5, claimed 4, the job needs 3", from i18n. */
  barLabel: string;
  /** The four states in words, from i18n: "Meets target", "Claim only", "Not inspected yet", "Below target". */
  meetsLabel: string;
  claimOnlyLabel: string;
  notInspectedLabel: string;
  belowLabel: string;
  /** "2 sources", from i18n. */
  sourcesLabel: string;
  /** Where the sources are listed. */
  sourcesHref: string;
  unavailableLabel: string;
};

/**
 * Credalent Design System CompetencyRow: a hairline row, the level bar, one chip in words and a link to the evidence.
 * Order rows by rubric weight, not score: that is the caller's job.
 */
export function CompetencyRow(p: CompetencyRowProps) {
  const { proven, claimed, needed } = p;
  if (!(isLevel(proven) && isLevel(claimed) && isLevel(needed) && proven <= claimed)) {
    return refuse('CompetencyRow', p.unavailableLabel);
  }
  // Claim only exists at proven 0: with any backed level the row is Meets or Below target (AGENTS.md 1.6).
  const state =
    proven >= needed
      ? { tone: 'ok' as const, icon: check, label: p.meetsLabel }
      : proven > 0
        ? { tone: 'neutral' as const, icon: gap, label: p.belowLabel }
        : claimed > 0
          ? { tone: 'warn' as const, icon: clock, label: p.claimOnlyLabel }
          : { tone: 'neutral' as const, icon: open, label: p.notInspectedLabel };
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border py-3 text-body first:border-t-0">
      <div className="min-w-0 flex-1 basis-40">
        <div className="font-semibold text-text">{p.name}</div>
        {p.weightLabel && <div className="text-meta text-text-2">{p.weightLabel}</div>}
      </div>
      <span
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a CSS-drawn bar, not an image file; ARIA img names it
        role="img"
        aria-label={p.barLabel}
        className="flex min-w-22 flex-1 basis-22"
      >
        <Track solid={(proven / 5) * 100} upTo={(claimed / 5) * 100} mark={(needed / 5) * 100} />
      </span>
      <Chip
        tone={state.tone}
        icon={
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {state.icon}
          </svg>
        }
      >
        {state.label}
      </Chip>
      <a
        href={p.sourcesHref}
        className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-action-text hover:underline"
      >
        {p.sourcesLabel}
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="size-4 rtl:-scale-x-100"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <path d="m6 4 4 4-4 4" />
        </svg>
      </a>
    </div>
  );
}
