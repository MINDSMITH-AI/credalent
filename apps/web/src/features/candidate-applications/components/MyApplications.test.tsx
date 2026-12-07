// @vitest-environment jsdom
import type { MyApplication } from '@credalent/candidate-accounts';
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MyApplications } from './MyApplications.tsx';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const sae: MyApplication = {
  id: '0190d4a2-0000-7000-8000-00000000d001',
  title: 'Senior AI Engineer',
  descriptor: 'A BNPL fintech',
  location: 'DIFC, Dubai',
  slug: 'senior-ai-engineer-3f9a1c0b2d4e',
  stage: 'round_complete',
  round: 1,
  requestWaiting: true,
};
const bank: MyApplication = {
  ...sae,
  id: '0190d4a2-0000-7000-8000-00000000d002',
  title: 'Senior Software Engineer, Banking',
  descriptor: 'A retail bank',
  location: 'Dubai',
  slug: null,
  stage: 'evidence_reviewed',
  round: null,
  requestWaiting: false,
};
const show = (applications: MyApplication[]) =>
  render(
    <IntlProvider {...intl}>
      <MyApplications firstName="Sara" applications={applications} />
    </IntlProvider>,
  );

describe('MyApplications (AIV-P3-012)', () => {
  it('Scenario: Sara sees her two applications', () => {
    show([sae, bank]);
    expect(screen.getByText('Sara, you have 2 applications in progress and 1 request waiting on you.')).toBeDefined();
    const [first, second] = screen.getAllByRole('listitem').map((row) => within(row));
    expect(first?.getByRole('heading', { name: 'Senior AI Engineer' })).toBeDefined();
    expect(first?.getByText('A BNPL fintech · DIFC, Dubai')).toBeDefined();
    expect(first?.getByText('Round 1 complete')).toBeDefined();
    expect(first?.getByText('The recruiter is deciding who goes to Round 2.')).toBeDefined();
    expect(first?.getByRole('link', { name: 'View job: Senior AI Engineer' }).getAttribute('href')).toBe(
      '/candidates/jobs/senior-ai-engineer-3f9a1c0b2d4e',
    );
    expect(second?.getByText('Evidence reviewed')).toBeDefined();
    expect(second?.getByText('No action needed from you yet.')).toBeDefined();
    // A job taken down has no page to open.
    expect(second?.queryByRole('link')).toBeNull();
  });

  it('counts only applications in progress, and says nothing of requests when none waits', () => {
    show([
      { ...sae, requestWaiting: false },
      { ...bank, stage: 'withdrawn' },
    ]);
    expect(screen.getByText('Sara, you have 1 application in progress.')).toBeDefined();
    expect(screen.getByText('Withdrawn')).toBeDefined();
  });

  it('Scenario: No applications yet', () => {
    show([]);
    expect(screen.getByText('You have not applied to any job yet.')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Browse jobs' }).getAttribute('href')).toBe('/candidates/jobs');
  });
});
