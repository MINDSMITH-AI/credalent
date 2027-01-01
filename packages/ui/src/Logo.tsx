// AIV-P1-334, AIV-P1-501: the one Credalent logo (Credalent Blue credalent-mark.svg): cobalt tile, white C, mint tick,
// then the wordmark in Inter Bold. Brand, on-brand and brand-mint are the same in both themes, so the mark is fixed in
// every theme and workspace (docs/01-design/credalent-blue.md, Logo).
// The wordmark is Inter Bold 24px tracked -1.15px, 10px from the mark (credalent-blue Logo).
// shortcut: one size (32 px tile, 24 px wordmark); add sizes when a page needs the 96 or 48 px mark.

export type LogoProps = {
  /** The product name, from i18n. */
  wordmark: string;
  /** A lockup suffix after a divider: "for candidates" on the candidate site, "Operations" in the console. */
  suffix?: string;
  /** The suffix under the wordmark, for a narrow column (the console's sidebar). */
  stacked?: boolean;
};

/** The tile and wordmark; wrap it in the link to the page's home. Text takes the surrounding theme: ink, or white on an ink panel. */
export function Logo({ wordmark, suffix, stacked }: LogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <svg
        aria-hidden="true"
        viewBox="0 0 40 40"
        className="size-8 flex-none"
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
      >
        <rect width="40" height="40" rx="12" className="fill-brand" />
        <path d="M25 10a11.3 11.3 0 1 0 3.4 17.8" className="stroke-on-brand" />
        <path d="m16 19 4.6 4.6L32 12" strokeLinejoin="round" className="stroke-brand-mint" />
      </svg>
      {/* Under the wordmark on a phone, so the header keeps one row with its Menu button (AIV-P1-802). */}
      <span className={stacked ? 'flex flex-col' : 'flex flex-col sm:contents'}>
        <span className="font-display text-wordmark text-text">{wordmark}</span>
        {/* A space so the link's name reads "Credalent for candidates". */}
        {suffix && ' '}
        {suffix && (
          <span
            className={
              stacked ? 'text-meta text-text-2' : 'text-meta text-text-2 sm:border-s sm:border-border-strong sm:ps-2.5'
            }
          >
            {suffix}
          </span>
        )}
      </span>
    </span>
  );
}
