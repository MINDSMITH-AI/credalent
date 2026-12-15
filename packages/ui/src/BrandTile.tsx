import type { CSSProperties, ReactNode } from 'react';

// AIV-P2-077: a workspace's logo tile (Settings artboard, Branding: 40 px tile, 10 px radius, the initials in the
// display font on the accent; ELayout: the same tile in the email and pack header). ADR-016: the accent is one of four
// tokens and appears on the tile and the brand strip only, never on scores, evidence or status. Deviation: the 40 px
// tile takes the 12 px card radius where the artboard draws 10 px, as the tokens have no 10 px radius.

/** The four accents a workspace may store (ADR-016 point 1); `ink` is the default. */
export type BrandAccent = 'teal' | 'ink' | 'mulberry' | 'amber';

// Whole class names, so Tailwind sees each one.
const GROUND: Record<BrandAccent, string> = {
  teal: 'bg-accent-teal',
  ink: 'bg-accent-ink',
  mulberry: 'bg-accent-mulberry',
  amber: 'bg-accent-amber',
};

const TILE = 'grid flex-none place-items-center font-display font-bold';
const SIZE = { sm: 'size-8 rounded-control text-meta', md: 'size-10 rounded-card text-card' } as const;

const HEX = /^#[0-9A-F]{6}$/;

/**
 * Scopes an agency's own brand colour (ADR-016 point 8) to everything inside: `--brand` and `--on-brand` (its readable
 * text colour, computed by the app). Both must be `#RRGGBB`; anything else sets nothing, so a stored value can never
 * carry CSS. Components inside opt in with `brand`; the internal app, scores and status never read these variables.
 */
export function BrandScope({
  color,
  onColor,
  className,
  children,
}: {
  color: string | null;
  onColor: string | null;
  className?: string;
  children: ReactNode;
}) {
  const valid = color && onColor && HEX.test(color) && HEX.test(onColor);
  return (
    <div
      className={className}
      style={valid ? ({ '--brand': color, '--on-brand': onColor } as CSSProperties) : undefined}
    >
      {children}
    </div>
  );
}

type BrandTileProps = {
  /** The image's text alternative, e.g. "Gulf Talent Partners logo", from i18n. */
  label: string;
  /** Shown on the accent when there is no logo, e.g. "GT". */
  initials: string;
  /** A same-origin URL of the stored logo; null or absent shows the initials. */
  logoSrc?: string | null;
  accent: BrandAccent;
  /**
   * Draw in the surrounding `BrandScope`'s colour instead of the accent; `inverse` for a tile that sits on a band in
   * that colour (the initials in the band's colour on its text colour, a logo on white).
   */
  brand?: boolean | 'inverse';
  size?: keyof typeof SIZE;
};

/** The logo, or the initials on the accent: one image with one name either way. */
export function BrandTile({ label, initials, logoSrc, accent, brand = false, size = 'md' }: BrandTileProps) {
  if (logoSrc)
    return (
      // oxlint-disable-next-line next/no-img-element -- the app's own logo route serves it; next/image would re-encode an SVG
      <img
        src={logoSrc}
        alt={label}
        className={`${SIZE[size]} flex-none object-contain ${brand === 'inverse' ? 'bg-white p-0.5' : ''}`}
      />
    );
  return (
    <span
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- CSS-drawn initials, not an image file; ARIA img names it
      role="img"
      aria-label={label}
      className={`${SIZE[size]} ${brand === 'inverse' ? 'bg-(--on-brand) text-(--brand)' : brand ? 'bg-(--brand) text-(--on-brand)' : `${GROUND[accent]} text-on-accent`} ${TILE}`}
    >
      {initials}
    </span>
  );
}

/**
 * The accent as a strip across the top of a branded header (ELayout's 4 px rule), decorative; with `children`, a band
 * in the accent whose text takes `--on-accent`, 4.5:1 on every accent in both themes (accents.test.ts; AIV-P1-175).
 */
export function BrandStrip({
  accent,
  brand = false,
  children,
}: {
  accent: BrandAccent;
  /** Use the surrounding `BrandScope`'s colour and its readable text colour. */
  brand?: boolean;
  children?: ReactNode;
}) {
  const ground = brand ? 'bg-(--brand)' : GROUND[accent];
  if (children === undefined) return <div aria-hidden="true" className={`h-1 ${ground}`} />;
  return <div className={`${ground} ${brand ? 'text-(--on-brand)' : 'text-on-accent'}`}>{children}</div>;
}
