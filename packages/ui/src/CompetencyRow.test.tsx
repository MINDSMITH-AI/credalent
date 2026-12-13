import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CompetencyRow, type CompetencyRowProps } from './CompetencyRow.tsx';

const base: CompetencyRowProps = {
  name: 'Retrieval and evaluation',
  weightLabel: 'Weight 20% · mandatory',
  proven: 0,
  claimed: 0,
  needed: 3,
  barLabel: 'bar',
  meetsLabel: 'Meets target',
  claimOnlyLabel: 'Claim only',
  notInspectedLabel: 'Not inspected yet',
  belowLabel: 'Below target',
  sourcesLabel: '2 sources',
  sourcesHref: '#sources',
  unavailableLabel: 'Score cannot be shown',
};
const chip = (label: string) => screen.getByText(label);

describe('CompetencyRow', () => {
  it('shows the name, the weight and a link to the sources with a chevron', () => {
    render(<CompetencyRow {...base} />);
    expect(screen.getByText('Retrieval and evaluation')).toBeTruthy();
    expect(screen.getByText('Weight 20% · mandatory')).toBeTruthy();
    const link = screen.getByRole('link', { name: '2 sources' });
    expect(link.getAttribute('href')).toBe('#sources');
    expect(link.querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'bar' })).toBeTruthy();
  });

  // SAFETY: mutation check: made "Claim only" show for proven > 0 as well -> the "Below target" case failed
  it('says Claim only (amber) only when nothing is backed and something is claimed (AGENTS.md 1.6)', () => {
    const { rerender } = render(<CompetencyRow {...base} claimed={4} />);
    expect(chip('Claim only').className).toContain('text-warn-text');
    expect(document.querySelector('[data-part="claimed"]')).toBeTruthy();
    rerender(<CompetencyRow {...base} proven={1} claimed={4} />);
    expect(screen.queryByText('Claim only')).toBeNull();
    expect(chip('Below target').className).toContain('text-text-2');
  });

  it('says Not inspected yet (neutral) with nothing backed and nothing claimed', () => {
    render(<CompetencyRow {...base} />);
    expect(chip('Not inspected yet').className).toContain('text-text-2');
    expect(document.querySelector('[data-part="claimed"]')).toBeNull();
  });

  it('says Meets target (ok) once the backed level reaches the need, and never Unassessed', () => {
    render(<CompetencyRow {...base} proven={3} claimed={3} />);
    expect(chip('Meets target').className).toContain('text-ok-text');
    expect(screen.queryByText('Unassessed')).toBeNull();
  });
});
