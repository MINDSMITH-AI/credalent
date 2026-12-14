/** @vitest-environment jsdom */
import { offeredJobTypes } from '@credalent/jobs';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CATALOGUE_V1 } from '@/test/catalogue-v1.ts';
import { FamilyGuide } from '@/app/(marketing)/Guides.tsx';
import userEvent from '@testing-library/user-event';

vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

vi.stubGlobal('matchMedia', () => ({ matches: false }));

describe('Feature: Role families', () => {
  it('keeps the catalogue order and switches the evidence and question together', async () => {
    const rows = offeredJobTypes(CATALOGUE_V1).map((j) => ({
      key: j.key,
      family: j.label.en,
      evidence: j.evidence.en,
      question: 'Question for ' + j.label.en,
    }));
    const labels = { title: 'Evidence', eyebrow: 'Jobs', ask: 'Ask', unavailable: 'Unavailable' };
    const { rerender } = render(<FamilyGuide {...labels} rows={rows} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(10);
    expect(buttons.map((b) => b.textContent)).toEqual(CATALOGUE_V1.jobTypes.map((j) => j.label.en));
    expect(screen.getByRole('button', { name: 'QA and test automation' }).getAttribute('aria-pressed')).toBe('true');
    const user = userEvent.setup();
    screen.getByRole('button', { name: 'Sales' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Sales' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Closed deals, client references, pipeline records, market write-ups')).toBeTruthy();
    expect(screen.getByText('Question for Sales')).toBeTruthy();
    rerender(<FamilyGuide {...labels} rows={[]} />);
    expect(screen.getByText('Unavailable')).toBeTruthy();
    expect(screen.queryByText('Question for Sales')).toBeNull();
  });
});
