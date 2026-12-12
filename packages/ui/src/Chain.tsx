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
  /** Whether the last node is a verified one; nothing is called verified without it (AGENTS.md 1.6). */
  verified?: boolean;
  label: string;
  className?: string;
};

/** Credalent Blue `.cr-chain`: how a claim became evidence. The first node is the claim (dashed edge). Stacks on phones. */
export function Chain({ nodes, verified = false, label, className }: ChainProps) {
  return (
    <ol aria-label={label} className={cx('flex items-stretch max-sm:flex-col', className)}>
      {nodes.map((n, i) => {
        const last = i === nodes.length - 1;
        return (
          <li key={n.caption} className="flex flex-1 items-stretch max-sm:flex-col">
            <div
              className={cx(
                'flex flex-1 flex-col gap-1 rounded-control border px-4 py-3 text-meta',
                i === 0 && 'border-dashed border-claim-b bg-surface',
                i > 0 && !(verified && last) && 'border-border bg-surface',
                verified && last && 'border-ok-border bg-ok-bg text-ok-text',
              )}
            >
              <span>{n.caption}</span>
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
