import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import tokens from './tokens.json' with { type: 'json' };
import { toCss } from './toCss.ts';

describe('Credalent Blue tokens', () => {
  it('the committed tokens.css matches tokens.json (run pnpm --filter @credalent/tokens build)', () => {
    expect(readFileSync(new URL('../tokens.css', import.meta.url), 'utf8')).toBe(toCss());
  });

  it('light and dark define exactly the same colour tokens', () => {
    expect(Object.keys(tokens.color.dark)).toEqual(Object.keys(tokens.color.light));
  });

  it('dark tokens apply under data-theme="dark"', () => {
    const dark = toCss().split('[data-theme="dark"] {')[1] ?? '';
    expect(dark).toContain('--bg: #0B1226;');
    expect(dark).toContain('--hl: #0F4A40;');
    expect(dark).toContain('--focus: #A9BEFF;');
  });

  // SAFETY: mutation check: removed the :root:not([data-theme]) block -> this test failed
  it('with no data-theme the dark tokens apply when the system prefers dark (AIV-P1-355)', () => {
    const system = toCss().split('@media screen and (prefers-color-scheme: dark) {')[1] ?? '';
    expect(system).toContain(':root:not([data-theme]) {');
    expect(system).toContain('--bg: #0B1226;');
  });

  it('matches the Credalent Blue values that carry meaning', () => {
    expect(tokens.color.light.hl).toBe('#D5F6EB'); // the highlight, cited facts only
    expect(tokens.color.light.brand).toBe('#315AEB'); // fixed cobalt, never rethemed per workspace
    expect(tokens.color.light['score-fill']).toBe(tokens.color.light.brand); // backed by evidence
    expect(tokens.color.light.text).toBe('#142343');
    expect(tokens.radius).toEqual({ tag: '7px', control: '10px', card: '17px', dialog: '20px', full: '999px' });
    expect(tokens.control).toEqual({ compact: '36px', standard: '44px', touch: '44px', large: '52px' });
  });
});
