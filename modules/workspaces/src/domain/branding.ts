// Workspace branding (AIV-P2-077, ADR-016, amended by ADR-016 point 8): the name, the logo's file id, one of four accent
// tokens and, optionally, the agency's own brand colour. Pure: no I/O.
import { z } from 'zod';
import { SettingsError } from './settings.ts';

/** The accent tokens' names (`--accent-<name>` in @credalent/tokens, each tested for contrast); never a hex value. */
export const ACCENTS = ['teal', 'ink', 'mulberry', 'amber'] as const;
export type Accent = (typeof ACCENTS)[number];
/** What a workspace that saved no branding shows: ELayout's ink tile. */
export const DEFAULT_ACCENT: Accent = 'ink';

/** A brand colour as stored: `#RRGGBB`, upper case. It is only ever a background; its text colour is `brandForeground`. */
const HEX = /^#[0-9A-F]{6}$/;
export const brandColorSchema = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .pipe(z.string().regex(HEX, { error: 'Enter a colour as # followed by six hex digits.' }));

/** The preset brand colours Settings offers beside the picker: examples of an agency's identity, none is a default. */
export const BRAND_PRESETS = ['#FFDA33', '#7A2A5E', '#0B3D5C', '#0F766E', '#15803D', '#C2410C'] as const;

/** One sRGB channel (0-255) as linear light (WCAG 2.2). */
const linear = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
/** The relative luminance (WCAG 2.2) of `#RRGGBB`. */
function luminanceOf(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}
/** WCAG contrast ratio of two `#RRGGBB` colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminanceOf(a), luminanceOf(b)].toSorted((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
export const BRAND_INK = '#000000';
export const BRAND_WHITE = '#FFFFFF';
/**
 * The text colour for a brand colour: black or white, whichever reads better. The better of the two is never under
 * 4.5:1 (black, not near-black, makes that hold), so every valid colour has an accessible foreground and none is refused for its contrast.
 */
export const brandForeground = (hex: string): string =>
  contrastRatio(hex, BRAND_INK) >= contrastRatio(hex, BRAND_WHITE) ? BRAND_INK : BRAND_WHITE;

export const brandingSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, { error: 'Enter the workspace name.' })
    .max(100, { error: 'Use at most 100 characters.' }),
  accent: z.enum(ACCENTS, { error: 'Choose one of the four accents.' }),
  logoFileId: z.uuid().nullable(),
  /** The agency's own colour; null keeps the named accent. Saved workspaces without one are unchanged. */
  brandColor: brandColorSchema.nullable().default(null),
});
export type Branding = z.infer<typeof brandingSchema>;

/** The input, validated; throws `SettingsError` with the first reason. */
export function parseBranding(input: unknown): Branding {
  const result = brandingSchema.safeParse(input);
  if (!result.success) throw new SettingsError(result.error.issues[0]?.message ?? 'Invalid branding');
  return result.data;
}
