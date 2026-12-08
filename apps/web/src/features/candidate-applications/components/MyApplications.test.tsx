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
  request: {
    id: '0190d4a2-0000-7000-8000-00000000e001',
    state: 'waiting',
    count: 2,
    names: ['Arabic and bilingual NLP', 'Cost and reliability'],
  },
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
  request: null,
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
      '/jobs/senior-ai-engineer-3f9a1c0b2d4e',
    );
    expect(second?.getByText('Evidence reviewed')).toBeDefined();
    expect(second?.getByText('No action needed from you yet.')).toBeDefined();
    // A job taken down has no page to open.
    expect(second?.queryByRole('link')).toBeNull();
  });

  it('Scenario: A waiting request is shown first', () => {
    show([bank, sae]);
    const card = within(screen.getByRole('region', { name: 'The recruiter asked for two pieces of evidence' }));
    expect(card.getByText('Senior AI Engineer. Arabic and bilingual NLP and Cost and reliability.')).toBeDefined();
    expect(card.getByRole('link', { name: 'Add evidence: Senior AI Engineer' }).getAttribute('href')).toBe(
      '/candidates/me/requests/0190d4a2-0000-7000-8000-00000000e001',
    );
  });

  it('once sent, the card is gone and the application shows "Evidence sent" beside its stage', () => {
    show([{ ...sae, request: { id: sae.id, state: 'sent', count: 0, names: [] } }]);
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.getByText('Evidence sent')).toBeDefined();
    expect(screen.getByText('Round 1 complete')).toBeDefined();
  });

  it('an application not taken forward asks for nothing more', () => {
    show([{ ...sae, stage: 'not_taken_forward', round: null }]);
    expect(screen.queryByRole('link', { name: /Add evidence/ })).toBeNull();
    expect(screen.getByText('Sara, you have no applications in progress.')).toBeDefined();
  });

  it('a job that was never published shows its title alone', () => {
    show([{ ...bank, descriptor: null, location: null }]);
    expect(screen.getByRole('listitem').textContent).toBe(
      'Senior Software Engineer, BankingEvidence reviewedNo action needed from you yet.',
    );
    // Scenario: No requests.
    expect(screen.queryByRole('link', { name: /Add evidence/ })).toBeNull();
  });

  it('counts only applications in progress, and says nothing of requests when none waits', () => {
    show([
      { ...sae, request: null },
      { ...bank, stage: 'withdrawn' },
    ]);
    expect(screen.getByText('Sara, you have 1 application in progress.')).toBeDefined();
    expect(screen.getByText('Withdrawn')).toBeDefined();
  });

  it('Scenario: No applications yet', () => {
    show([]);
    // AIV-P1-377: the empty page says what it will show.
    expect(screen.getByText(/You will see each application here, with its status at every stage/)).toBeDefined();
    expect(screen.queryByText('You have not applied to any job yet.')).toBeNull();
    expect(screen.getByRole('link', { name: 'Browse jobs' }).getAttribute('href')).toBe('/jobs');
  });
});
