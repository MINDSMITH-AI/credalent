// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { stylesCss } from '../test/theme.ts';
import { ClaimHatch } from './ClaimHatch.tsx';

afterEach(cleanup);

describe('ClaimHatch (AGENTS.md 1.6: a claim is striped, never solid)', () => {
  // SAFETY: mutation check: second rect's fill-claim-b -> fill-claim-a -> this test failed
  it('is a pattern of two claim colours from theme classes, under the id a chart fills with', () => {
    const { container } = render(
      <svg>
        <ClaimHatch id="hatch" />
      </svg>,
    );
    expect(container.querySelector('pattern')?.id).toBe('hatch');
    const rects = [...container.querySelectorAll('rect')];
    expect(rects.map((r) => r.getAttribute('class'))).toEqual(['fill-claim-a', 'fill-claim-b']);
    expect(rects.some((r) => r.hasAttribute('fill'))).toBe(false);
    for (const name of ['a', 'b']) expect(stylesCss).toContain(`--color-claim-${name}: var(--claim-${name});`);
  });
});
