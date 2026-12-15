import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Hbar, Mix, Pipeline, ScoreKey, Vbar } from './Charts.tsx';
import { Ring } from './Ring.tsx';

afterEach(cleanup);
const keyLabels = { backed: 'Backed by evidence', claim: 'Rests on a claim', unknown: 'Unknown' };
const mix = { label: '96 backed, 54 claim, 34 unknown', unavailableLabel: 'Cannot be shown' };
const seg = (c: Element, name: string) => c.querySelector<HTMLElement>(`[data-part="${name}"]`);

describe('Scenario: The evidence mix keeps claims apart from backed scores', () => {
  // SAFETY: mutation check: claim segment score-hatch -> score-solid -> this test failed
  // SAFETY: mutation check: backed segment flex: backed -> flex: backed + claim -> this test failed
  it('96 backed, 54 claim, 34 unknown: the claim is the hatch, sized by its own count', () => {
    const { container } = render(<Mix backed={96} claim={54} unknown={34} {...mix} keyLabels={keyLabels} />);
    expect(seg(container, 'backed')?.style.flexGrow).toBe('96');
    expect(seg(container, 'claimed')?.style.flexGrow).toBe('54');
    expect(seg(container, 'claimed')?.classList.contains('score-hatch')).toBe(true);
    expect(seg(container, 'claimed')?.classList.contains('score-solid')).toBe(false);
    expect(seg(container, 'unknown')?.style.flexGrow).toBe('34');
    expect(screen.getByRole('img', { name: mix.label })).toBeTruthy();
    expect(container.textContent).toBe('Backed by evidenceRests on a claimUnknown');
  });

  it('nothing counted reads as all unknown; the legend is left out when not given', () => {
    const { container } = render(<Mix backed={0} claim={0} unknown={0} {...mix} />);
    expect(seg(container, 'backed')).toBeNull();
    expect(seg(container, 'claimed')).toBeNull();
    expect(seg(container, 'unknown')).not.toBeNull();
    expect(container.textContent).toBe('');
  });

  it('refuses a negative or fractional count', () => {
    expect(() => render(<Mix backed={-1} claim={0} unknown={0} {...mix} />)).toThrow('Mix: values out of range');
    vi.stubEnv('NODE_ENV', 'production');
    const { container } = render(<Mix backed={1.5} claim={0} unknown={0} {...mix} />);
    vi.unstubAllEnvs();
    expect(container.textContent).toBe('Cannot be shown');
  });
});

describe('ScoreKey', () => {
  it('draws the claim swatch hatched, never solid, beside its word, in a row or a column', () => {
    const { container, rerender } = render(<ScoreKey labels={keyLabels} />);
    expect(container.textContent).toBe('Backed by evidenceRests on a claimUnknown');
    const swatches = container.querySelectorAll('[aria-hidden="true"]');
    expect(swatches[1]?.classList.contains('score-hatch')).toBe(true);
    expect(swatches[1]?.classList.contains('score-solid')).toBe(false);
    rerender(<ScoreKey labels={keyLabels} column />);
    expect(container.firstElementChild?.classList.contains('flex-col')).toBe(true);
  });
});

describe('Vbar', () => {
  const bars = [
    { label: 'M', value: 52, text: '52' },
    { label: 'S', value: 88, text: '88', tone: 'on' as const },
  ];

  it('every bar prints its number and label, at its share of the height', () => {
    const { container } = render(<Vbar bars={bars} unavailableLabel="x" />);
    const items = [...container.querySelectorAll('li')];
    expect(items.map((li) => li.textContent)).toEqual(['52M', '88S']);
    const fills = items.map((li) => li.querySelector<HTMLElement>('[aria-hidden="true"]'));
    expect(fills.map((f) => f?.style.height)).toEqual(['52%', '88%']);
    expect(fills[1]?.classList.contains('score-solid')).toBe(true);
  });

  // SAFETY: mutation check: tone target border-2 -> bg-score-track -> this test failed
  it('a target is an outline, not a fill, and a fifth bar is refused', () => {
    const { container } = render(
      <Vbar bars={[{ label: 'T', value: 30, text: '30', tone: 'target' }]} unavailableLabel="x" />,
    );
    const fill = container.querySelector('[aria-hidden="true"]');
    expect(fill?.className).toContain('border-2');
    expect(fill?.className).not.toContain('bg-score-track');
    const five = Array.from({ length: 5 }, (_, i) => ({ label: `W${i}`, value: 1, text: '1' }));
    expect(() => render(<Vbar bars={five} unavailableLabel="x" />)).toThrow('Vbar: values out of range');
  });

  it('scales to max and refuses a bar over it', () => {
    const { container } = render(<Vbar bars={[{ label: 'W1', value: 5, text: '5' }]} max={20} unavailableLabel="x" />);
    expect(container.querySelector<HTMLElement>('[aria-hidden="true"]')?.style.height).toBe('25%');
    expect(() =>
      render(<Vbar bars={[{ label: 'W1', value: 21, text: '21' }]} max={20} unavailableLabel="x" />),
    ).toThrow('Vbar: values out of range');
  });
});

describe('Pipeline countLabel', () => {
  it('speaks the label for a dash and hides the dash', () => {
    render(
      <Pipeline mini stages={[{ label: 'Interview', count: '—', countLabel: 'Not yet available', href: '#i' }]} />,
    );
    expect(screen.getByRole('link').textContent).toBe('—Not yet available Interview');
    expect(screen.getByText('—').getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Pipeline', () => {
  it('links each stage with its count, and marks the current one', () => {
    render(
      <Pipeline
        current={1}
        stages={[
          { label: 'Applied', count: '184', href: '#applied' },
          { label: 'Evidence checked', count: '96', href: '#evidence' },
        ]}
      />,
    );
    expect(screen.getByRole('link', { name: '184 Applied' }).getAttribute('aria-current')).toBeNull();
    expect(screen.getByRole('link', { name: '96 Evidence checked' }).getAttribute('aria-current')).toBe('step');
  });
});

describe('Scenario: A claim counts zero in the backed number', () => {
  // SAFETY: mutation check: Ring backed arc from value -> upTo -> the ring's own backed-arc test failed; here claim as backed
  it('a competency resting only on a claim: ring backed 0, mix backed 0 and claim 1', () => {
    const { container } = render(
      <>
        <Ring value={0} upTo={40} label="0 of 100 backed, up to 40 if claims hold" unavailableLabel="x" />
        <Mix backed={0} claim={1} unknown={0} label="0 backed, 1 claim" unavailableLabel="x" />
      </>,
    );
    expect(container.querySelector('[data-part="backed"]')).toBeNull();
    expect(container.querySelector('[data-part="claimed"][style]')).toBeTruthy();
    expect(container.querySelector('b')?.textContent).toBe('0');
  });
});

describe('Hbar', () => {
  const rows = [
    { label: 'CVs received', value: 40, text: '40' },
    { label: 'Interview', value: 1, text: '1' },
    { label: 'Maybe', value: 0, text: '0' },
  ];

  // SAFETY: mutation check: the 3 % floor removed -> failed
  it('prints every number and keeps a sliver for a small non-zero value, none for zero', () => {
    const { container } = render(<Hbar rows={rows} max={40} unavailableLabel="x" />);
    expect(screen.getByText('CVs received').closest('li')?.textContent).toContain('40');
    const widths = [...container.querySelectorAll('li span[aria-hidden] > span')].map(
      (bar) => (bar as HTMLElement).style.width,
    );
    expect(widths).toEqual(['100%', '3%', '0%']);
  });

  it('refuses a value above max, loud outside production', () => {
    expect(() => render(<Hbar rows={rows} max={10} unavailableLabel="x" />)).toThrow('Hbar: values out of range');
  });
});
