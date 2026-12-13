import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Ring } from './Ring.tsx';

afterEach(cleanup);
const words = {
  label: '72 of 100 backed by evidence · up to 85 if claims hold',
  unit: 'backed',
  unavailableLabel: 'Score cannot be shown',
};
const part = (c: Element, name: string) => c.querySelector(`circle[data-part="${name}"]`);
const lengthOf = (dasharray: string | null | undefined) => Number(dasharray?.split(' ')[0]);
// 128 px ring, 10 px stroke: r = 59.
const C = 2 * Math.PI * 59;

describe('Scenario: The ring shows the backed score solid and the claim range dotted', () => {
  // SAFETY: mutation check: backed arc (value / 100) * c -> (upTo / 100) * c -> this test failed
  it('backed 72, up to 85: the solid arc stops at 72 and only the dotted arc reaches toward 85', () => {
    const { container } = render(<Ring value={72} upTo={85} {...words} />);
    expect(lengthOf(part(container, 'backed')?.getAttribute('stroke-dasharray'))).toBeCloseTo(0.72 * C, 5);
    const claim = part(container, 'claimed');
    expect(claim?.getAttribute('class')).toBe('ring-claim');
    // The dotted arc starts past the solid one.
    expect(-Number(claim?.getAttribute('stroke-dashoffset'))).toBeGreaterThan(0.72 * C);
    expect(container.textContent).toBe('72backed');
  });

  // SAFETY: mutation check: claimDashes back to Math.max(1, …) from backed + CAP_CLEARANCE -> this test failed
  it('a claim range shorter than the cap gap is never drawn past its top (72 up to 73, inline)', () => {
    const { container } = render(<Ring value={72} upTo={73} size="inline" {...words} />);
    const claim = part(container, 'claimed');
    const c = 2 * Math.PI * Number(claim?.getAttribute('r'));
    const steps = (claim?.getAttribute('stroke-dasharray') ?? '').split(' ').map(Number).slice(0, -2);
    // Dashes and the gaps between them; the gap after the last dash draws nothing.
    const drawn = steps.length > 2 ? steps.slice(0, -1).reduce((a, b) => a + b, 0) : (steps[0] ?? 0);
    const end = -Number(claim?.getAttribute('stroke-dashoffset')) + drawn;
    expect(end).toBeLessThanOrEqual(0.73 * c + 1e-9);
    expect(-Number(claim?.getAttribute('stroke-dashoffset'))).toBeGreaterThanOrEqual(0.72 * c - 1e-9);
  });

  it('has one accessible name with both numbers', () => {
    render(<Ring value={72} upTo={85} {...words} />);
    expect(screen.getByRole('img', { name: words.label })).toBeTruthy();
  });

  it('no open claims: no dotted arc', () => {
    const { container } = render(<Ring value={72} {...words} />);
    expect(part(container, 'claimed')).toBeNull();
  });

  it('compact (88 px) keeps the number and its unit', () => {
    const { container } = render(<Ring value={72} upTo={85} size="compact" {...words} />);
    expect(container.querySelector('svg')?.getAttribute('width')).toBe('88');
    expect(screen.getByText('72')).toBeTruthy();
    expect(screen.getByText(words.unit)).toBeTruthy();
  });

  it('inline (64 px) shows the number alone', () => {
    const { container } = render(<Ring value={51} size="inline" {...words} />);
    expect(container.textContent).toBe('51');
  });
});

describe('Scenario: The ring refuses inconsistent values', () => {
  // SAFETY: mutation check: dropped `value <= upTo` from the guard -> the upTo-below-value row failed
  it.each([
    [80, 70],
    [-1, 10],
    [50.5, 60],
    [90, 101],
  ])('value %d, upTo %d: throws in development', (value, upTo) => {
    expect(() => render(<Ring value={value} upTo={upTo} {...words} />)).toThrow('Ring: values out of range');
  });

  it('says "Score cannot be shown" in production, with no number', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const { container } = render(<Ring value={80} upTo={70} {...words} />);
    vi.unstubAllEnvs();
    expect(container.textContent).toBe('Score cannot be shown');
  });
});

describe('Ring ok tone', () => {
  it('a completed verified set draws the solid arc in teal, not the brand fill', () => {
    const { container } = render(<Ring value={100} tone="ok" {...words} />);
    expect(part(container, 'backed')?.getAttribute('class')).toBe('ring-ok');
    cleanup();
    const plain = render(<Ring value={100} {...words} />);
    expect(part(plain.container, 'backed')?.getAttribute('class')).toBe('ring-backed');
  });
});
