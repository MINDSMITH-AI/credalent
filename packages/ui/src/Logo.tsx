// AIV-P1-334: the one Credalent logo (Logo artboard): ink tile, white C, highlighter tick, then the wordmark in Bricolage
// Bold. The tile is drawn with the light tokens in either theme (an ink tile on a dark page keeps its ring), so it is
// the same mark everywhere; the tick is the highlighter's one fixed exception (DESIGN.md).
// shortcut: one size (32 px tile, 18 px wordmark: the artboard sets it at 72% of the tile, 23 px, but the type scale has no 23); add sizes when a page needs the 96 or 48 px mark.

export type LogoProps = {
  /** The product name, from i18n. */
  wordmark: string;
  /** A lockup suffix after a divider: "for candidates" on the candidate site, "Operations" in the console. */
  suffix?: string;
};

/** The tile and wordmark; wrap it in the link to the page's home. Text takes the surrounding theme: ink, or white on an ink panel. */
export function Logo({ wordmark, suffix }: LogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg
        data-theme="light"
        aria-hidden="true"
        viewBox="0 0 512 512"
        className="size-8 flex-none rounded-control ring-1 ring-border-strong"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect width="512" height="512" rx="128" className="fill-text" />
        <path d="M329 162A119 119 0 1 0 329 350" strokeWidth="48" className="stroke-surface" />
        <path d="M198 256l50 48 118-97" strokeWidth="46" className="stroke-hl" />
      </svg>
      <span className="font-display text-section font-bold tracking-tight text-text">{wordmark}</span>
      {/* A space so the link's name reads "Credalent for candidates". */}
      {suffix && ' '}
      {suffix && <span className="border-s border-border-strong ps-2.5 text-meta text-text-2">{suffix}</span>}
    </span>
  );
}
