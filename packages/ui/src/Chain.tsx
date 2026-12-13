import { cx } from './cx.ts';

export type ChainNode = {
  /** The node's kind in small text: "Claim", "Source", "Verified". */
  caption: string;
  /** One bold line; quote a claim in the candidate's own words. */
  line: string;
};

export type ChainProps = {
  /** Claim, source, and (only when a second independent source confirms it) verified. */
  nodes: readonly ChainNode[];
  /**
   * Whether the last node is a verified one; nothing is called verified without it (AGENTS.md 1.6). It applies only to a
   * third node after the claim and its source, so a source alone is never drawn as verified.
   */
  verified?: boolean;
  label: string;
  className?: string;
};

/** Credalent Blue `.cr-chain`: how a claim became evidence. The first node is the claim (dashed edge). Stacks on phones. */
export function Chain({ nodes: all, verified = false, label, className }: ChainProps) {
  // The third (verified) node is drawn only when the caller says a second independent source confirms it (AGENTS.md 1.6).
  const nodes = verified ? all : all.slice(0, 2);
  return (
    <ol aria-label={label} className={cx('flex items-stretch max-sm:flex-col', className)}>
      {nodes.map((n, i) => {
        const last = i === nodes.length - 1;
        const isVerified = verified && last && i >= 2;
        return (
          <li key={n.caption} className="flex flex-1 items-stretch max-sm:flex-col">
            <div
              className={cx(
                'flex flex-1 flex-col gap-1 rounded-control border px-4 py-3 text-meta',
                i === 0 && 'border-dashed border-claim-b bg-surface',
                i > 0 && !isVerified && 'border-border bg-surface',
                isVerified && 'border-ok-border bg-ok-bg text-ok-text',
              )}
            >
              {/* Status colour travels with an icon and a word (DESIGN.md): the check and the caption. */}
              <span className="inline-flex items-center gap-1.5">
                {isVerified && (
                  <svg
                    data-part="verified-icon"
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="size-3.5 flex-none"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m5 12.5 4.5 4.5L19 7.5" />
                  </svg>
                )}
                {n.caption}
              </span>
              <b className="text-label">{n.line}</b>
            </div>
            {!last && (
              <span
                aria-hidden="true"
                className="h-0.5 w-7 flex-none self-center bg-border-strong max-sm:h-3 max-sm:w-0.5"
              />
            )}
          </li>
        );
      })}
    </ol>
  );
}
