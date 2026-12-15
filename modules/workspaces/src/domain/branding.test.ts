import { describe, expect, it } from 'vitest';
import {
  ACCENTS,
  BRAND_PRESETS,
  BRAND_WHITE,
  DEFAULT_ACCENT,
  brandForeground,
  contrastRatio,
  parseBranding,
} from './branding.ts';
import { SettingsError } from './settings.ts';

const logo = '0190d4a2-0000-7000-8000-000000000001';

describe('Workspace branding (AIV-P2-077)', () => {
  it('the accents are the four ADR-016 token names, ink by default', () => {
    expect(ACCENTS).toEqual(['teal', 'ink', 'mulberry', 'amber']);
    expect(DEFAULT_ACCENT).toBe('ink');
  });

  it('keeps a valid branding and trims the name', () => {
    expect(parseBranding({ name: '  Gulf Talent Partners ', accent: 'teal', logoFileId: logo })).toEqual({
      name: 'Gulf Talent Partners',
      accent: 'teal',
      logoFileId: logo,
      brandColor: null,
    });
  });

  it('keeps a brand colour in upper case and refuses anything that is not #RRGGBB', () => {
    const base = { name: 'Harbour Talent', accent: 'ink', logoFileId: null };
    expect(parseBranding({ ...base, brandColor: ' #ffda33 ' }).brandColor).toBe('#FFDA33');
    for (const bad of ['red', '#fff', '#12345G', 'ffda33', 'url(x)', '#FFDA33;color:red', 'javascript:1'])
      expect(() => parseBranding({ ...base, brandColor: bad })).toThrow(
        'Enter a colour as # followed by six hex digits.',
      );
  });

  it('gives every colour a foreground that reaches 4.5:1, dark on yellow and light on burgundy', () => {
    expect(brandForeground('#FFDA33')).not.toBe(BRAND_WHITE);
    expect(brandForeground('#7A2A5E')).toBe(BRAND_WHITE);
    // The two foregrounds cross at luminance 0.179; the better one never falls under 4.5:1, for any colour.
    for (let r = 0; r < 256; r += 15)
      for (let g = 0; g < 256; g += 15)
        for (let b = 0; b < 256; b += 15) {
          const hex = `#${[r, g, b]
            .map((v) => v.toString(16).padStart(2, '0'))
            .join('')
            .toUpperCase()}`;
          expect(contrastRatio(hex, brandForeground(hex))).toBeGreaterThanOrEqual(4.5);
        }
    for (const preset of BRAND_PRESETS) expect(contrastRatio(preset, brandForeground(preset))).toBeGreaterThan(4.5);
  });

  it.each([
    [{ name: 'Gulf Talent Partners', accent: '#0B3D5C', logoFileId: null }, 'Choose one of the four accents.'],
    [{ name: '   ', accent: 'teal', logoFileId: null }, 'Enter the workspace name.'],
    [{ name: 'x'.repeat(101), accent: 'teal', logoFileId: null }, 'Use at most 100 characters.'],
    [{ name: 'Gulf Talent Partners', accent: 'teal', logoFileId: 'logo.png' }, undefined],
    [{ name: 'Gulf Talent Partners', accent: 'teal', logoFileId: null, colour: 'red' }, undefined],
  ])('refuses %j', (input, message) => {
    expect(() => parseBranding(input)).toThrow(SettingsError);
    if (message) expect(() => parseBranding(input)).toThrow(message);
  });
});
