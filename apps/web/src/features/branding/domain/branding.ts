// Workspace branding (AIV-P2-077, ADR-016). Pure: no React, no I/O (ADR-003). The accents and the stored shape are the
// workspaces module's; the logo rules here run in the browser before the upload and on the server before the save.
import {
  ACCENTS,
  BRAND_PRESETS,
  DEFAULT_ACCENT,
  brandColorSchema,
  brandForeground,
  contrastRatio,
  type Accent,
  type Branding,
} from '@credalent/workspaces';
import type { DirectUpload } from '@/features/files';

export { ACCENTS, BRAND_PRESETS, DEFAULT_ACCENT, brandForeground, contrastRatio };
export type { Accent, Branding };

/** The smallest side of a raster logo, in pixels (the Settings artboard: "Square, at least 256 px."). */
export const MIN_LOGO_PX = 256;

/** Why a logo is refused, a key under `branding.logo`: `type` "Use a PNG or SVG file.", `shape` "Use a square logo…". */
export type LogoProblem = 'type' | 'shape';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A PNG's width and height from its IHDR chunk, or null when the bytes are not a PNG. */
function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24 || PNG_SIGNATURE.some((b, i) => bytes[i] !== b)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1];
const length = (value: string | undefined) =>
  value && /^\s*[\d.]+\s*(px)?\s*$/.test(value) ? Number.parseFloat(value) : null;

/** An SVG's width and height: its `width` and `height` in px when both are given, else its `viewBox`; null if neither. */
function svgSize(bytes: Uint8Array): { width: number; height: number } | null {
  const tag = /<svg\b[^>]*>/i.exec(new TextDecoder().decode(bytes))?.[0];
  if (!tag) return null;
  const [width, height] = [length(attribute(tag, 'width')), length(attribute(tag, 'height'))];
  if (width && height) return { width, height };
  const box = attribute(tag, 'viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  return box?.length === 4 && box.every(Number.isFinite) ? { width: box[2] ?? 0, height: box[3] ?? 0 } : null;
}

/**
 * Null when the bytes are a logo Credalent takes: a square PNG of at least 256 px, or a square SVG (a vector has no
 * pixel minimum, ADR-016 point 2). `contentType` is the declared one; the bytes must agree with it.
 */
export function logoProblem(bytes: Uint8Array, contentType: string): LogoProblem | null {
  const size = contentType === 'image/png' ? pngSize(bytes) : contentType === 'image/svg+xml' ? svgSize(bytes) : null;
  if (!size) return 'type';
  const square = size.width > 0 && Math.abs(size.width - size.height) < 0.5;
  return square && (contentType !== 'image/png' || size.width >= MIN_LOGO_PX) ? null : 'shape';
}

/** One sRGB channel (0-255) as linear light. */
const linear = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
/** Relative luminance (WCAG 2.2) of an sRGB colour given as 0-255 channels. */
const luminance = (r: number, g: number, b: number) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** The share of a logo's visible pixels that must reach 3:1 against white (WCAG 2.2 non-text contrast). */
const VISIBLE_SHARE = 0.02;

/**
 * Whether a logo will be hard to see on a white page (AIV-P1-291): fewer than 2% of its visible pixels (at least half
 * opaque) reach 3:1 against white, such as a white mark on a transparent background. `rgba` is the decoded image, four
 * bytes a pixel. A warning only: the logo is still saved.
 */
export function hardToSeeOnWhite(rgba: Uint8ClampedArray): boolean {
  let visible = 0;
  let contrasting = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if ((rgba[i + 3] ?? 0) < 128) continue;
    visible += 1;
    // Against white (luminance 1): (1 + 0.05) / (L + 0.05) >= 3 when L <= 0.3.
    if (luminance(rgba[i] ?? 0, rgba[i + 1] ?? 0, rgba[i + 2] ?? 0) <= 0.3) contrasting += 1;
  }
  return contrasting < Math.max(1, visible * VISIBLE_SHARE);
}

/** The same-origin address of the workspace's logo; `v` changes with the file, so a new logo is never a cached old one. */
export const logoSrc = (logoFileId: string | null) => (logoFileId ? `/api/branding/logo?v=${logoFileId}` : null);

/**
 * Link text in the accent on a candidate page (ADR-016 point 1: each accent reaches 4.5:1 on every surface in both
 * themes). Whole class names, so Tailwind sees each one.
 */
export const ACCENT_TEXT: Record<Accent, string> = {
  teal: 'text-accent-teal',
  ink: 'text-accent-ink',
  mulberry: 'text-accent-mulberry',
  amber: 'text-accent-amber',
};

/** What the decision pack and the preview draw (ADR-016): the name, the logo's address and the accent. */
export type BrandingView = {
  name: string;
  logoSrc: string | null;
  accent: Accent;
  /** The agency's own colour and its readable text colour (ADR-016 point 6), both null when it keeps its accent. */
  brandColor: string | null;
  onBrand: string | null;
};
export const brandingView = (b: Branding): BrandingView => ({
  name: b.name,
  logoSrc: logoSrc(b.logoFileId),
  accent: b.accent,
  brandColor: b.brandColor,
  onBrand: b.brandColor && brandForeground(b.brandColor),
});

/** What was typed in the colour box as a stored colour: `#RRGGBB` upper case, null when it is not one. A leading # is optional. */
export function parseBrandColor(typed: string): string | null {
  const text = typed.trim();
  const parsed = brandColorSchema.safeParse(text.startsWith('#') ? text : `#${text}`);
  return parsed.success ? parsed.data : null;
}

export type BrandingStatus = 'idle' | 'saving' | 'saved' | 'failed';

export type BrandingSectionView = {
  name: string;
  accent: Accent;
  /** The colour box as typed, and the colour it is when valid (null: the accent is used). */
  brandColorText: string;
  brandColor: string | null;
  /** The readable text colour for `brandColor`, computed, never chosen. */
  onBrand: string | null;
  /** The contrast ratio of `onBrand` on `brandColor`, 0 without one: always at least 4.5. */
  contrast: number;
  /** Something is typed in the colour box that is not #RRGGBB. */
  brandColorInvalid: boolean;
  /** The logo to draw: the file just chosen, else the saved one; null shows the initials. */
  logoSrc: string | null;
  upload: DirectUpload;
  accept: string;
  /** The logo rules' refusal, or the server's on save. */
  logoError: LogoProblem | null;
  /** The chosen logo will be hard to see on a white page (AIV-P1-291): a warning; it is still saved. */
  logoHardToSee: boolean;
  nameMissing: boolean;
  status: BrandingStatus;
  onName(name: string): void;
  onAccent(accent: Accent): void;
  onBrandColor(typed: string): void;
  /** Back to the default look: the ink accent and no brand colour. The logo and name are kept. */
  onReset(): void;
  onLogo(file: File): void;
  onSave(): Promise<void>;
};
