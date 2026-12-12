import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// AIV-P1-512, ADR-016 point 1: the workspace accent reaches only the primary Button and links.
const css = readFileSync(join(import.meta.dirname, 'styles.css'), 'utf8');

describe('the workspace accent scope', () => {
  // SAFETY: mutation check: dropped the [data-accent='mulberry'] rule -> this test failed
  it.each(['teal', 'ink', 'mulberry', 'amber'])('names the %s accent', (accent) => {
    expect(css).toContain(`[data-accent='${accent}'] {\n    --workspace-accent: var(--accent-${accent});`);
  });

  // SAFETY: mutation check: widened the override to `[data-accent] {` (the whole page) -> this test failed
  it('overrides --action only on the primary button, never on the whole page', () => {
    expect(css).toMatch(/\[data-accent\] \.bg-action\.shadow-action \{[^}]*--action: var\(--workspace-accent\)/);
    expect(css).not.toMatch(/\[data-accent\] \{[^}]*--action:/);
  });
});
