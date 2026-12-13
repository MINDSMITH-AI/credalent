import { describe, expect, it } from 'vitest';
import tokens from './tokens.json' with { type: 'json' };

// AIV-P1-356: every foreground and background pair the product uses for text or a control edge meets WCAG 2.2 AA in
// both themes (4.5:1 for text, 3:1 for the focus ring and field edges).
const luminance = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

const GROUNDS = ['bg', 'surface', 'surface-subtle', 'surface-raised', 'brand-subtle'] as const;
const TEXT = ['text', 'text-2', 'text-3', 'brand-text', 'action-text'] as const;
const STATUS = ['ok', 'warn', 'err', 'info'] as const;
const UI = ['focus', 'field-border'] as const;

describe.each(['light', 'dark'] as const)('%s theme contrast (WCAG 2.2 AA)', (theme) => {
  const c: Record<string, string> = tokens.color[theme];
  const ratio = (fg: string, bg: string) => contrast(c[fg] ?? '', c[bg] ?? '');

  it.each(TEXT.flatMap((fg) => GROUNDS.map((bg) => [fg, bg] as const)))('%s on %s reaches 4.5:1', (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(STATUS)('%s text on its own background reaches 4.5:1', (s) => {
    expect(ratio(`${s}-text`, `${s}-bg`)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['action', 'action-hover'])('on-action on %s reaches 4.5:1', (bg) => {
    expect(ratio('on-action', bg)).toBeGreaterThanOrEqual(4.5);
  });
  it('the highlight text on the highlight reaches 4.5:1', () => {
    expect(ratio('hl-text', 'hl')).toBeGreaterThanOrEqual(4.5);
  });
  // Credalent Blue: the assistant's violet, the ink panel and white on the cobalt brand.
  it.each([
    ['ai-text', 'ai-bg'],
    ['on-panel', 'panel'],
    ['on-panel-2', 'panel'],
    ['on-brand', 'brand'],
    ['action-text', 'action-subtle'],
  ] as const)('%s on %s reaches 4.5:1', (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });
  // SAFETY: mutation check: dark field-border #7184AD -> #4A5A80 -> "field-border on surface reaches 3:1" (dark) failed
  // SAFETY: mutation check: dark ai-text #C7B4FF -> #6740BD -> "ai-text on ai-bg reaches 4.5:1" (dark) failed
  it.each(UI.flatMap((fg) => ['bg', 'surface'].map((bg) => [fg, bg] as const)))('%s on %s reaches 3:1', (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(3);
  });
});

// AIV-P1-501: Credalent Blue keeps every Case file token name and adds these, in both themes.
const NAMES = [
  // Case file names, kept.
  'bg',
  'surface',
  'surface-subtle',
  'surface-raised',
  'border',
  'border-strong',
  'field-border',
  'text',
  'text-2',
  'text-3',
  'action',
  'action-hover',
  'on-action',
  'brand',
  'brand-hover',
  'brand-subtle',
  'brand-text',
  'hl',
  'hl-text',
  'focus',
  'ok-bg',
  'ok-text',
  'ok-border',
  'warn-bg',
  'warn-text',
  'warn-border',
  'err-bg',
  'err-text',
  'err-border',
  'info-bg',
  'info-text',
  'info-border',
  'accent-teal',
  'accent-ink',
  'accent-mulberry',
  'accent-amber',
  'on-accent',
  // The 19 Credalent Blue additions.
  'action-subtle',
  'action-text',
  'on-brand',
  'brand-mint',
  'panel',
  'on-panel',
  'on-panel-2',
  'score-fill',
  'score-track',
  'claim-a',
  'claim-b',
  'ai-bg',
  'ai-text',
  'ai-border',
  'data-blue',
  'data-teal',
  'data-violet',
  'data-amber',
  'data-muted',
];
describe.each(['light', 'dark'] as const)('%s theme token names', (theme) => {
  it('keeps every Case file name and has the 19 Credalent Blue additions', () => {
    expect(Object.keys(tokens.color[theme]).toSorted()).toEqual(NAMES.toSorted());
  });
});

// The profile's ink band forces the dark tokens, so the Ring's backed and claim arcs must reach 3:1 on the dark panel.
// SAFETY: mutation check: score-fill set to the light #315AEB -> this test failed (2.81:1 on the panel).
describe('the Ring on the dark panel', () => {
  it.each(['score-fill', 'claim-b'] as const)('%s on panel reaches 3:1', (fg) => {
    const c: Record<string, string> = tokens.color.dark;
    expect(contrast(c[fg] ?? '', c['panel'] ?? '')).toBeGreaterThanOrEqual(3);
  });
});
