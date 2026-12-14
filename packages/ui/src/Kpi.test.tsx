import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Kpi, Stat } from './Kpi.tsx';

afterEach(cleanup);
const labels = { basisLabel: 'Observed', notAvailableLabel: 'Not yet available' };

// Never called: tsc (pnpm typecheck) fails if `basis` becomes optional, because the expect-error goes unused.
// SAFETY: mutation check: KpiProps basis -> basis? -> pnpm --filter @credalent/ui typecheck failed (unused @ts-expect-error)
function withoutBasis() {
  // @ts-expect-error basis is required: a number never appears without its basis (AGENTS.md 1.7)
  return <Kpi label="Active workspaces" value="14" basisLabel="Observed" notAvailableLabel="Not yet available" />;
}
void withoutBasis;

describe('Scenario: A Kpi always states its basis', () => {
  it('shows the figure and the "Observed" marker', () => {
    render(<Kpi label="Workspaces waiting for approval" value="3" basis="observed" {...labels} />);
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('Observed')).toBeTruthy();
  });

  it('a failed read says so in words, with neither a figure nor a basis marker', () => {
    const { container } = render(
      <Kpi
        label="AI tokens today"
        value="5"
        basis="observed"
        {...labels}
        error="We could not load AI use. Try again."
      />,
    );
    expect(screen.getByText('We could not load AI use. Try again.')).toBeTruthy();
    expect(container.textContent).not.toMatch(/5|Observed|Not yet available/);
  });

  // SAFETY: mutation check: rendered `{value ?? '0'}` in place of the figure -> 'no figure reads "Not yet available"…' failed
  it('no figure reads "Not yet available" with its marker, never 0', () => {
    const { container } = render(<Kpi label="AI tokens today" value={null} basis="observed" {...labels} />);
    expect(screen.queryByText('0')).toBeNull();
    expect(container.textContent).not.toContain('Observed');
    expect(screen.getByText('Not yet available')).toBeTruthy();
  });
});

describe('Kpi and Stat', () => {
  it('draws the unit smaller after the figure, and the context line', () => {
    const { container } = render(
      <Kpi
        label="Scores backed by evidence"
        value="54"
        unit="%"
        basis="observed"
        {...labels}
        detail="Across all workspaces"
      />,
    );
    expect(container.querySelector('small')?.textContent).toBe('%');
    expect(container.textContent).toBe('Scores backed by evidence54%ObservedAcross all workspaces');
  });

  it('a Stat is the figure with the caption that finishes it', () => {
    const { container } = render(<Stat value="Up to 85" caption="if the claim holds" />);
    expect(container.textContent).toBe('Up to 85if the claim holds');
  });
});

// AIV-P1-530: fixed rows, so neighbouring cards line up whether or not one has a tile or a figure.
describe('Scenario: Every overview card lines up', () => {
  it('keeps the label row, the value row and the basis row, with the tile in the label row', () => {
    const { container } = render(
      <Kpi
        label="Open claims"
        value={null}
        basis="observed"
        detail="A claim counts 0"
        icon={<i>tile</i>}
        {...labels}
      />,
    );
    const rows = [...(container.firstElementChild?.children ?? [])];
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toBe('Open claimstile');
    expect(rows[1]?.className).toContain('min-h-13');
    expect(rows[2]?.textContent).toBe('Not yet availableA claim counts 0');
  });

  it('shows the basis as a quiet square and word, never a bordered chip', () => {
    render(<Kpi label="Open claims" value="2" basis="observed" {...labels} />);
    expect(screen.getByText('Observed').className).not.toMatch(/border|bg-/);
  });
});
