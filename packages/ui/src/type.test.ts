import { describe, expect, it } from 'vitest';
import { stylesCss } from '../test/theme.ts';

/** The body of the first block that opens with `head`, up to its matching close. */
function block(css: string, head: string): string {
  const start = css.indexOf(head);
  if (start === -1) return '';
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1);
  }
  return '';
}

describe('Inter ships two weights only (credalent-blue.md "Type")', () => {
  // SAFETY: mutation check: removed --font-weight-semibold from styles.css -> this test failed
  it('maps font-medium to 400 and font-semibold to 700 in the Tailwind theme', () => {
    const theme = block(stylesCss, '@theme inline');
    expect(theme).toMatch(/--font-weight-medium: 400;/);
    expect(theme).toMatch(/--font-weight-semibold: 700;/);
  });
});

describe('The page title drops to 26px below 768px (credalent-blue/surfaces.md "Mobile")', () => {
  it('text-title reads a variable, not an inlined value, so the media query can change it', () => {
    expect(block(stylesCss, '@theme inline')).not.toContain('--text-title:');
    expect(block(stylesCss, '@theme {')).toMatch(/--text-title: 34px;/);
  });

  // SAFETY: mutation check: changed 26px to 34px in the media query -> this test failed
  it('overrides --text-title on :root under 48rem', () => {
    expect(block(stylesCss, '@media (width < 48rem)')).toMatch(/:root \{\s*--text-title: 26px;\s*\}/);
  });
});

describe('Motion reads the one token (credalent-blue.md "Space, shape, depth")', () => {
  // SAFETY: mutation check: removed --transition-duration-motion from styles.css -> this test failed
  it('duration-motion is the --motion-duration token, so no class pins its own speed', () => {
    expect(block(stylesCss, '@theme inline')).toMatch(/--transition-duration-motion: var\(--motion-duration\);/);
  });
});
