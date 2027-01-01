import { brandForeground, type Accent } from '@credalent/workspaces';
import type { ReactNode } from 'react';

// The email components of the "Email: shared layout", "Email: components" and "Email style sheet" artboards
// (docs/01-design/artboards/ELayout, EComponents, EStyle): nested tables, 600 px at most, inline light colours with
// the dark ones in a prefers-color-scheme block, logical alignment from `dir`. Only the components a template uses
// are built; TextLink and DetailTable come with their templates.
// Workspace branding (AIV-P2-078, ADR-016): an email a workspace sends draws its accent strip, logo tile (or initials)
// and name, its accent on the button, and the "Powered by Credalent" band; Credalent's own emails keep its logo and the
// ink accent. Deviation: in dark mode the strip, tile and button take the accent's dark token (ADR-016 point 1), where
// the artboards keep the light one, so the ink and teal button stays visible on the dark card. Not built: the ERtl
// Arabic "بدعم من Credalent" (no Arabic messages ship yet; the layout already follows `dir`), and the From name
// "<recruiter> via <workspace>" (ACS sets no display name per message: ADR-016 point 4, the owner's sender decision).
// AIV-P1-551: an agency's own colour heads the email as a full-width band (never recoloured in dark mode), with an
// optional headline (the invitation's role title); a logo sits on a white tile whose alt text is the initials, so a
// blocked image still leaves an initials tile beside the name.

// The EStyle colour tokens. Mail clients need literal values, and modules may not import @credalent/tokens (AGENTS.md
// 9.4), so they are written here; each equals its Credalent Blue token (AIV-P1-515) (packages/tokens/src/tokens.json).
// branding.test.ts fails when one drifts from its token.
export const color = {
  light: {
    bg: '#F4F7FC',
    card: '#FFFFFF',
    text: '#142343',
    textMuted: '#485875',
    border: '#E1E7F1',
    logoBorder: '#D9E1EE',
    subtle: '#EFF3F9',
    onAccent: '#FFFFFF',
    highlight: '#D5F6EB',
    onHighlight: '#075F53',
    ok: '#066C5A',
    warn: '#8F530B',
  },
  dark: {
    bg: '#0B1226',
    card: '#141D36',
    text: '#F2F5FB',
    textMuted: '#B9C3D6',
    border: '#26324F',
    logoBorder: '#36456B',
    subtle: '#0F172C',
    onAccent: '#0B1226',
    highlight: '#0F4A40',
    onHighlight: '#A6F2DF',
    ok: '#7FE3CF',
    warn: '#F6C177',
  },
};
/** The four workspace accents (ADR-016 point 1), light and dark: `--accent-<name>` in tokens.json. */
export const accentColor: Record<'light' | 'dark', Record<Accent, string>> = {
  light: { teal: '#0B3D5C', ink: '#142343', mulberry: '#7A2A5E', amber: '#8A4B08' },
  dark: { teal: '#8CC8EA', ink: '#F2F5FB', mulberry: '#E7A6D3', amber: '#F2B56B' },
};
const c = color.light;
const font = "Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const mono = 'Menlo, Consolas, monospace';

/** The fill and text colour of what a workspace brands: its own `brandColor` (ADR-016 point 8) or its named accent. */
export type Fill = { bg: string; fg: string };
export const fillOf = (accent: Accent, brandColor: string | null): Fill =>
  brandColor ? { bg: brandColor, fg: brandForeground(brandColor) } : { bg: accentColor.light[accent], fg: c.onAccent };

// Classes only switch colours (dark) and the 375 px layout; every value also sits inline for clients without <style>.
const css = (accent: Accent, brandColor: string | null) => `
:root{color-scheme:light dark;supported-color-schemes:light dark}
@media (prefers-color-scheme:dark){
.e-bg{background-color:${color.dark.bg}!important}
.e-card{background-color:${color.dark.card}!important;border-color:${color.dark.border}!important}
.e-text,.e-text strong,.e-text h1{color:${color.dark.text}!important}
.e-muted,.e-muted a{color:${color.dark.textMuted}!important}
.e-muted strong{color:${color.dark.text}!important}
.e-rule{border-color:${color.dark.border}!important}
.e-subtle{background-color:${color.dark.subtle}!important;border-color:${color.dark.border}!important}
.e-icon{stroke:${color.dark.textMuted}!important}
${
  brandColor
    ? ''
    : `.e-accent,.e-button{background-color:${accentColor.dark[accent]}!important;color:${color.dark.onAccent}!important}
.e-button a{color:${color.dark.onAccent}!important}`
}
.e-hl{background-color:${color.dark.highlight}!important;color:${color.dark.onHighlight}!important}
.e-logo{border-color:${color.dark.logoBorder}!important}
.e-ok{color:${color.dark.ok}!important}
.e-ok svg{stroke:${color.dark.ok}!important}
.e-warn{color:${color.dark.warn}!important}
.e-warn svg{stroke:${color.dark.warn}!important}
.e-info{color:${color.dark.text}!important}
.e-info svg{stroke:${color.dark.text}!important}
}
@media (max-width:480px){
.e-outer{padding:12px!important}
.e-pad{padding-left:20px!important;padding-right:20px!important}
.e-header{padding-top:12px!important}
.e-footer{padding-bottom:12px!important}
.e-h1{font-size:24px!important;line-height:30px!important}
.e-full{width:100%!important}
}`;

export type Direction = 'ltr' | 'rtl';
const startOf = (dir: Direction): 'left' | 'right' => (dir === 'rtl' ? 'right' : 'left');

const body = (dir: Direction) => ({
  fontFamily: font,
  fontSize: '16px',
  lineHeight: '24px',
  color: c.text,
  fontWeight: 400,
  textAlign: startOf(dir),
});

/** One body block: 16 below, 32 at the sides (20 on mobile). */
function Block({ dir, children, top = 0 }: { dir: Direction; children: ReactNode; top?: number }) {
  return (
    <tr>
      <td className="e-pad e-text" style={{ padding: `${top}px 32px 16px`, ...body(dir) }}>
        {children}
      </td>
    </tr>
  );
}

export function Heading({ dir, children }: { dir: Direction; children: ReactNode }) {
  return (
    <Block dir={dir}>
      <h1
        className="e-h1"
        style={{
          margin: 0,
          fontFamily: font,
          fontSize: '26px',
          lineHeight: '32px',
          fontWeight: 700,
          letterSpacing: '-0.01em',
          color: c.text,
        }}
      >
        {children}
      </h1>
    </Block>
  );
}

export const Text = Block;

/**
 * The only place the highlighter appears in an email: what the recipient must do or provide (DESIGN.md). The ink
 * underline carries it without colour (WCAG 1.4.1); `requiredText` marks the same run in the plain-text version.
 */
export function Required({ children }: { children: ReactNode }) {
  return (
    <span
      className="e-hl"
      style={{
        backgroundColor: c.highlight,
        color: c.onHighlight,
        textDecoration: 'underline',
        padding: '1px 3px',
        borderRadius: '3px',
      }}
    >
      {children}
    </span>
  );
}
export const requiredText = (run: string) => `*${run}*`;

/** A person's written text as paragraphs: split at blank lines, each drawn as its own block. */
export const paragraphs = (written: string) =>
  written
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

/** One fact the reader must not miss; the info icon is decorative (aria-hidden), the words carry the meaning. */
export function Callout({ dir, children }: { dir: Direction; children: ReactNode }) {
  return (
    <tr>
      <td className="e-pad" style={{ padding: '0 32px 16px' }}>
        <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0}>
          <tbody>
            <tr>
              <td
                className="e-subtle e-text"
                style={{
                  padding: '14px 16px',
                  backgroundColor: c.subtle,
                  border: `1px solid ${c.border}`,
                  borderRadius: '8px',
                  ...body(dir),
                }}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={c.textMuted}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  className="e-icon"
                  style={{ verticalAlign: '-3px' }}
                >
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 11v6M12 7.5v.5" />
                </svg>
                {'  '}
                {children}
              </td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  );
}

/** The one primary action: the workspace accent's fill, 48 tall, full width on mobile; followed by CopyLink. */
export function Button({
  dir,
  accent: name,
  brandColor = null,
  href,
  children,
}: {
  dir: Direction;
  accent: Accent;
  /** The agency's own colour: the button takes it and its computed text colour (ADR-016 point 8). */
  brandColor?: string | null;
  href: string;
  children: ReactNode;
}) {
  const branded = Boolean(brandColor);
  const fill = fillOf(name, brandColor);
  return (
    <tr>
      <td className="e-pad" align={startOf(dir)} style={{ padding: '8px 32px 8px' }}>
        <table role="presentation" className="e-full" cellPadding={0} cellSpacing={0} border={0}>
          <tbody>
            <tr>
              <td
                className={branded ? undefined : 'e-button'}
                align="center"
                style={{ backgroundColor: fill.bg, borderRadius: '8px' }}
              >
                <a
                  href={href}
                  style={{
                    display: 'block',
                    padding: '14px 24px',
                    fontFamily: font,
                    fontSize: '16px',
                    lineHeight: '20px',
                    fontWeight: 700,
                    color: fill.fg,
                    textDecoration: 'none',
                    borderRadius: '8px',
                  }}
                >
                  {children}
                </a>
              </td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  );
}

export function CopyLink({ dir, label, href }: { dir: Direction; label: string; href: string }) {
  return (
    <tr>
      <td
        className="e-pad e-muted"
        style={{ padding: '0 32px 16px', ...body(dir), fontSize: '14px', lineHeight: '20px', color: c.textMuted }}
      >
        {label}{' '}
        <span
          dir="ltr"
          className="e-text"
          style={{ fontFamily: mono, fontSize: '13px', wordBreak: 'break-all', color: c.text }}
        >
          {href}
        </span>
      </td>
    </tr>
  );
}

const icon = (stroke: string, children: ReactNode, size = 18) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={stroke}
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ verticalAlign: '-3px' }}
  >
    {children}
  </svg>
);

const STATUS = {
  approved: { colour: c.ok, className: 'e-ok', path: <path d="m5 12.5 4.5 4.5L19 7.5" /> },
  // A plain fact in ink (EClosed: "Not taken forward"): neither good nor bad news by colour.
  info: {
    colour: c.text,
    className: 'e-info',
    path: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v6M12 7.5v.5" />
      </>
    ),
  },
  returned: {
    colour: c.warn,
    className: 'e-warn',
    path: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.5V12l3 2" />
      </>
    ),
  },
};

/** "✓ Approved  Version 2": a status always travels with its icon and its word, never colour alone (DESIGN.md). */
export function StatusLine({
  dir,
  status,
  label,
  detail,
}: {
  dir: Direction;
  status: keyof typeof STATUS;
  label: string;
  detail: string;
}) {
  const { colour, className, path } = STATUS[status];
  return (
    <Block dir={dir}>
      <span className={className} style={{ color: colour, fontWeight: 700 }}>
        {icon(colour, path)} {label}
      </span>
      <span className="e-muted" style={{ color: c.textMuted }}>
        {'  '}
        {detail}
      </span>
    </Block>
  );
}

const cell = (dir: Direction, end: boolean) => ({
  padding: '10px 0',
  borderTop: `1px solid ${c.border}`,
  fontFamily: font,
  fontSize: '16px',
  lineHeight: '22px',
  color: c.text,
  textAlign: end ? (dir === 'rtl' ? 'left' : 'right') : startOf(dir),
  whiteSpace: end ? ('nowrap' as const) : ('normal' as const),
  paddingInlineStart: end ? '12px' : '0px',
});

/** The competencies of a rubric version: name, then weight and level aligned to the end (ERubric artboard). */
export function CompetencyTable({
  dir,
  headers,
  rows,
}: {
  dir: Direction;
  headers: [string, string, string];
  rows: [string, string, string][];
}) {
  const head = (end: boolean) => ({
    padding: '0 0 8px',
    fontFamily: font,
    fontSize: '14px',
    lineHeight: '20px',
    color: c.textMuted,
    textAlign: end ? (dir === 'rtl' ? 'left' : 'right') : startOf(dir),
    fontWeight: 700,
  });
  return (
    <tr>
      <td className="e-pad" style={{ padding: '0 32px 16px' }}>
        <table
          width="100%"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          className="e-rule"
          style={{ borderBottom: `1px solid ${c.border}` }}
        >
          <thead>
            <tr>
              {headers.map((h, i) => (
                <th key={h} scope="col" className="e-muted" style={head(i > 0)}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row[0]}>
                {row.map((value, i) => (
                  <td key={i} className="e-text e-rule" style={cell(dir, i > 0)}>
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </td>
    </tr>
  );
}

/** Label and value rows, the label muted (the Message artboard's Round / With / When / Length). */
export function DetailTable({ dir, rows }: { dir: Direction; rows: [string, ReactNode][] }) {
  return (
    <tr>
      <td className="e-pad" style={{ padding: '0 32px 16px' }}>
        <table
          role="presentation"
          width="100%"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          className="e-rule"
          style={{ borderBottom: `1px solid ${c.border}` }}
        >
          <tbody>
            {rows.map(([label, value]) => (
              <tr key={label}>
                <td className="e-muted e-rule" style={{ ...cell(dir, false), color: c.textMuted, width: '96px' }}>
                  {label}
                </td>
                <td className="e-text e-rule" style={cell(dir, false)}>
                  {value}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </td>
    </tr>
  );
}

/** What changed between versions, one row each with its word ("Changed") and arrow (ERubric, ENewer artboards). */
export function ChangeList({ dir, label, items }: { dir: Direction; label: string; items: string[] }) {
  return (
    <tr>
      <td className="e-pad" style={{ padding: '0 32px 16px' }}>
        <table
          role="presentation"
          width="100%"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          className="e-rule"
          style={{ borderBottom: `1px solid ${c.border}` }}
        >
          <tbody>
            {items.map((item) => (
              <tr key={item}>
                <td
                  className="e-text e-rule"
                  style={{ padding: '12px 0', borderTop: `1px solid ${c.border}`, ...body(dir) }}
                >
                  <span className="e-info" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {icon(c.text, <path d="M5 12h14M13 6l6 6-6 6" />, 16)} {label}
                  </span>
                  {'  '}
                  {item}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </td>
    </tr>
  );
}

/** A person's own words, quoted under who wrote them (EReturned artboard). */
export function QuotedNote({ dir, label, note }: { dir: Direction; label: string; note: ReactNode }) {
  return (
    <tr>
      <td className="e-pad" style={{ padding: '0 32px 16px' }}>
        <table role="presentation" width="100%" cellPadding={0} cellSpacing={0} border={0}>
          <tbody>
            <tr>
              <td
                className="e-rule"
                style={{
                  padding: '16px',
                  border: `1px solid ${c.border}`,
                  borderRadius: '8px',
                  fontFamily: font,
                  textAlign: startOf(dir),
                }}
              >
                <div
                  className="e-muted"
                  style={{
                    fontSize: '14px',
                    lineHeight: '20px',
                    fontWeight: 700,
                    color: c.textMuted,
                    paddingBottom: '6px',
                  }}
                >
                  {label}
                </div>
                <div className="e-text" style={{ fontSize: '16px', lineHeight: '24px', color: c.text }}>
                  {note}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </td>
    </tr>
  );
}

export type LayoutCopy = {
  lang: string;
  dir: Direction;
  title: string;
  preheader: string;
  /** The header's logo image; null draws the workspace's initials tile in its accent. */
  logoUrl: string | null;
  /** "Gulf Talent Partners logo", on the image or the initials tile. */
  logoAlt: string;
  brand: string;
  sentBy: string;
  /** "Practice data: nothing here is a real person", shown only outside the pilot and production (AGENTS.md 1.1). */
  devBand: string | null;
  /** The sending workspace's accent token, for the strip, the initials tile and the button; `ink` for Credalent's own. */
  accent: Accent;
  /** The agency's own colour: a full-width branded header in it, and its button (ADR-016 point 8); null: the accent. */
  brandColor: string | null;
  /** The email's main heading, in the header under the name: the shortlist invitation's role title (AIV-P1-551). */
  headline?: string;
  /** An email a workspace sends: its initials and the "Powered by Credalent" band. Null for Credalent's own. */
  workspace: { initials: string; poweredBy: string; poweredByLogoUrl: string } | null;
  footer: {
    workspace: string;
    reason: string;
    /** A line the recipient must be told, above the footer's links (the AI disclosure, AIV-P1-241). */
    notice?: string | null;
    replies: string;
    links: { label: string; href: string }[];
  };
};

/** EmailLayout: DevBand, accent strip, Header (logo or initials, and name), SentBy, the body slot, Footer, Powered by. */
export function EmailLayout({ copy, children }: { copy: LayoutCopy; children: ReactNode }) {
  const align = startOf(copy.dir);
  const fill = fillOf(copy.accent, copy.brandColor);
  const accent = fill.bg;
  const small = { fontFamily: font, fontSize: '14px', lineHeight: '20px', color: c.textMuted, textAlign: align };
  return (
    <html lang={copy.lang} dir={copy.dir}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <meta name="supported-color-schemes" content="light dark" />
        <title>{copy.title}</title>
        <style>{css(copy.accent, copy.brandColor)}</style>
      </head>
      <body className="e-bg" style={{ margin: 0, backgroundColor: c.bg }}>
        <table
          role="presentation"
          className="e-bg"
          width="100%"
          cellPadding={0}
          cellSpacing={0}
          border={0}
          bgcolor={c.bg}
          style={{ backgroundColor: c.bg }}
        >
          <tbody>
            <tr>
              <td className="e-outer" align="center" style={{ padding: '24px' }}>
                <span style={{ display: 'none', maxHeight: 0, overflow: 'hidden' }}>{copy.preheader}</span>
                <table
                  role="presentation"
                  className="e-card"
                  width="100%"
                  cellPadding={0}
                  cellSpacing={0}
                  border={0}
                  bgcolor={c.card}
                  style={{
                    maxWidth: '600px',
                    backgroundColor: c.card,
                    border: `1px solid ${c.border}`,
                    borderRadius: '12px',
                    overflow: 'hidden',
                  }}
                >
                  <tbody>
                    {copy.devBand && (
                      <tr>
                        <td
                          align="center"
                          style={{
                            backgroundColor: c.text,
                            padding: '8px 16px',
                            fontFamily: font,
                            fontSize: '14px',
                            lineHeight: '20px',
                            fontWeight: 700,
                            color: c.card,
                          }}
                        >
                          {copy.devBand}
                        </td>
                      </tr>
                    )}
                    {copy.workspace && !copy.brandColor && (
                      <tr>
                        <td
                          className="e-accent"
                          height="4"
                          style={{ height: '4px', lineHeight: '4px', fontSize: 0, backgroundColor: accent }}
                        >
                          {' '}
                        </td>
                      </tr>
                    )}
                    <tr>
                      <td
                        className="e-pad e-header"
                        // A brand colour makes the header a full-width band in it, the text in its readable colour.
                        style={{
                          padding: copy.brandColor ? '28px 32px 28px' : '24px 32px 8px',
                          textAlign: align,
                          ...(copy.brandColor && { backgroundColor: fill.bg, color: fill.fg }),
                        }}
                      >
                        {/* No `align`: it floats the table, and the headline then starts beside the name (AIV-P1-801). */}
                        <table role="presentation" cellPadding={0} cellSpacing={0} border={0}>
                          <tbody>
                            <tr>
                              {copy.logoUrl ? (
                                // On a white tile: a blocked image shows its alt text there, the workspace's initials
                                // in ink (the name follows), and a transparent logo reads on any brand colour.
                                <td
                                  width="32"
                                  height="32"
                                  align="center"
                                  style={{
                                    width: '32px',
                                    height: '32px',
                                    backgroundColor: c.card,
                                    borderRadius: '8px',
                                  }}
                                >
                                  <img
                                    className="e-logo"
                                    src={copy.logoUrl}
                                    alt={copy.workspace?.initials ?? copy.logoAlt}
                                    width="32"
                                    height="32"
                                    style={{
                                      display: 'block',
                                      borderRadius: '8px',
                                      border: `1px solid ${c.logoBorder}`,
                                      fontFamily: font,
                                      fontSize: '13px',
                                      lineHeight: '30px',
                                      fontWeight: 700,
                                      color: c.text,
                                      textAlign: 'center',
                                    }}
                                  />
                                </td>
                              ) : (
                                <td
                                  className={copy.brandColor ? undefined : 'e-accent'}
                                  role="img"
                                  aria-label={copy.logoAlt}
                                  width="32"
                                  height="32"
                                  align="center"
                                  style={{
                                    width: '32px',
                                    height: '32px',
                                    borderRadius: '8px',
                                    backgroundColor: copy.brandColor ? fill.fg : accent,
                                    fontFamily: font,
                                    fontSize: '13px',
                                    lineHeight: '32px',
                                    fontWeight: 700,
                                    color: copy.brandColor ? fill.bg : c.onAccent,
                                  }}
                                >
                                  {copy.workspace?.initials}
                                </td>
                              )}
                              <td
                                className={copy.brandColor ? undefined : 'e-text'}
                                style={{
                                  paddingInlineStart: '10px',
                                  fontFamily: font,
                                  fontSize: '18px',
                                  fontWeight: 700,
                                  color: copy.brandColor ? fill.fg : c.text,
                                }}
                              >
                                {copy.brand}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                        {copy.headline && (
                          <h1
                            className={copy.brandColor ? 'e-h1' : 'e-h1 e-text'}
                            style={{
                              margin: copy.brandColor ? '20px 0 0' : '16px 0 0',
                              fontFamily: font,
                              fontSize: '26px',
                              lineHeight: '32px',
                              fontWeight: 700,
                              letterSpacing: '-0.01em',
                              textAlign: align,
                              color: copy.brandColor ? fill.fg : c.text,
                            }}
                          >
                            {copy.headline}
                          </h1>
                        )}
                      </td>
                    </tr>
                    <tr>
                      <td
                        className="e-pad e-muted"
                        style={{ padding: copy.brandColor ? '20px 32px 20px' : '0 32px 20px', ...small }}
                      >
                        {copy.sentBy}
                      </td>
                    </tr>
                    {children}
                    <tr>
                      <td
                        className="e-pad e-footer e-muted e-rule"
                        style={{
                          padding: '20px 32px 24px',
                          borderTop: `1px solid ${c.border}`,
                          ...small,
                          lineHeight: '21px',
                        }}
                      >
                        <strong style={{ color: c.text }}>{copy.footer.workspace}</strong>
                        <br />
                        {copy.footer.reason}
                        <br />
                        {copy.footer.replies}
                        {copy.footer.notice && (
                          <>
                            <br />
                            {copy.footer.notice}
                          </>
                        )}
                        <br />
                        <span style={{ display: 'inline-block', paddingTop: '10px' }}>
                          {copy.footer.links.map((link, i) => (
                            <span key={link.href}>
                              {i > 0 && ' ·  '}
                              <a href={link.href} style={{ color: c.textMuted, textDecoration: 'underline' }}>
                                {link.label}
                              </a>
                            </span>
                          ))}
                        </span>
                      </td>
                    </tr>
                    {copy.workspace && (
                      <tr>
                        <td
                          className="e-pad e-bg e-rule e-muted"
                          align="center"
                          style={{
                            padding: '10px 32px',
                            borderTop: `1px solid ${c.border}`,
                            backgroundColor: c.bg,
                            fontFamily: font,
                            fontSize: '12px',
                            lineHeight: '16px',
                            color: c.textMuted,
                          }}
                        >
                          <img
                            src={copy.workspace.poweredByLogoUrl}
                            alt=""
                            width="14"
                            height="14"
                            style={{ display: 'inline-block', verticalAlign: '-2px', borderRadius: '3px' }}
                          />
                          {'  '}
                          {copy.workspace.poweredBy}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      </body>
    </html>
  );
}
