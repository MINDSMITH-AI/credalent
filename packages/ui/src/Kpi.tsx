import type { ReactNode } from 'react';
import { ValueBasis, type ValueBasisKind } from './ValueBasis.tsx';

export type KpiProps = {
  /** What is counted, e.g. "Workspaces waiting for approval", from i18n. */
  label: string;
  /** The formatted figure, e.g. "3". `null` when there is no figure: the card says so in words and never shows 0. */
  value: string | null;
  /** The unit, drawn smaller after the figure: "%", from i18n. */
  unit?: string | undefined;
  /** AGENTS.md 1.7: every number states its basis, so it is required. A null value is always "not-available". */
  basis: Exclude<ValueBasisKind, 'not-available'>;
  /** The word for the basis ("Observed") and the words for no figure ("Not yet available"), from i18n. */
  basisLabel: string;
  notAvailableLabel: string;
  /** The `.cr-meta` line under the figure: what it rests on ("oldest waiting 2 days"). */
  detail?: ReactNode;
  /** A decorative 34 px tile at the label's end (Credalent Blue Kpi). */
  icon?: ReactNode;
  /** A link to act on the figure (a Next.js `<Link>` or `<a>`), shown at the foot of the card. */
  action?: ReactNode;
  /** The figure could not be read: "We could not load … Try again." in place of the figure, its marker and detail. */
  error?: string;
};

/**
 * One number on a card (Credalent Blue `.cr-card.cr-kpi`): label, figure in the metric style with its basis marker, a
 * meta line. Ink only: a card is never coloured by whether the figure is good or bad.
 */
export function Kpi({
  label,
  value,
  unit,
  basis,
  basisLabel,
  notAvailableLabel,
  detail,
  icon,
  action,
  error,
}: KpiProps) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-card border border-border bg-surface p-5 shadow-1">
      {/* Fixed rows, so the figures of neighbouring cards sit at one height with or without a tile. */}
      <p className="flex min-h-8.5 items-center justify-between gap-3 text-label text-text-2">
        {label}
        {icon}
      </p>
      {error ? (
        <p className="text-body text-text">{error}</p>
      ) : (
        <>
          <p className="flex min-h-13 flex-wrap items-baseline gap-x-1.5">
            {value !== null && (
              <>
                <span className="text-metric text-text tabular-nums">{value}</span>
                {unit && <small className="text-body text-text-2">{unit}</small>}
              </>
            )}
          </p>
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-meta text-text-2">
            {/* No figure: the marker's words alone say so, never a 0. */}
            {value === null ? (
              <ValueBasis basis="not-available" label={notAvailableLabel} />
            ) : (
              <ValueBasis basis={basis} label={basisLabel} />
            )}
            {detail && <span>{detail}</span>}
          </p>
        </>
      )}
      {action && <div className="mt-auto pt-1 text-body">{action}</div>}
    </div>
  );
}

export type StatProps = {
  /** The bold figure with its words: "Up to 85", "3 of 6", from i18n. */
  value: string;
  /** The caption that finishes the sentence: "if the claim holds", from i18n. */
  caption: string;
};

/**
 * A figure with a caption under it, lighter than a Kpi (`.cr-stat`), beside a Ring or inside a card. It carries no
 * basis marker of its own: it restates a number whose basis its card or its Ring already states (AGENTS.md 1.7).
 */
export function Stat({ value, caption }: StatProps) {
  return (
    <p className="flex flex-col gap-0.5">
      <b className="text-stat text-text tabular-nums">{value}</b>
      <span className="text-meta text-text-3">{caption}</span>
    </p>
  );
}
