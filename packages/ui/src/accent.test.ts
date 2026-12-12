import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// AIV-P1-512, ADR-016 point 1: the workspace accent reaches only the primary Button and links.
const css = readFileSync(join(import.meta.dirname, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector = '', body = '']) => ({
  selector: selector.trim(),
  body,
}));
const scoped = rules.filter(({ selector }) => selector.includes('[data-accent'));
const rule = (selector: string) => scoped.find((r) => r.selector === selector)?.body ?? '';

describe('the workspace accent scope', () => {
  // SAFETY: mutation check: dropped the [data-accent='mulberry'] rule -> this test failed
  it.each(['teal', 'ink', 'mulberry', 'amber'])('names the %s accent', (accent) => {
    expect(rule(`[data-accent='${accent}']`)).toContain(`--workspace-accent: var(--accent-${accent})`);
  });

  // SAFETY: mutation check: put `--action: var(--accent-teal)` back into [data-accent='teal'] { } -> this test failed
  it('sets no action token on a bare [data-accent] selector (the whole page), whatever its form', () => {
    for (const { selector, body } of scoped) {
      const wholePage = !/\]\s+[.:a-z]/i.test(selector.replace(/:where\(|:is\(|\)/g, ' '));
      if (wholePage)
        expect(body, selector).not.toMatch(/--(action|action-text|action-hover|on-action|shadow-action)\s*:/);
    }
  });

  // SAFETY: mutation check: pointed the override at `.bg-action` alone (Tooltip and checked radios too) -> this test failed
  it('overrides the primary button only, with its text and no glow', () => {
    const body = rule('[data-accent] .bg-action.shadow-action');
    expect(body).toContain('--action: var(--workspace-accent)');
    expect(body).toContain('--action-hover: var(--workspace-accent)');
    expect(body).toContain('--on-action: var(--on-accent)');
    expect(body).toContain('--shadow-action: none');
    expect(scoped.map((r) => r.selector)).not.toContain('[data-accent] .bg-action');
  });

  it('sets link text in the accent and always underlined, so ink is not told from body text by colour', () => {
    const body = rule('[data-accent] .text-action-text');
    expect(body).toContain('--action-text: var(--workspace-accent)');
    expect(body).toContain('text-decoration: underline');
  });
});
