// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import userEvent from '@testing-library/user-event';
import { CandidateHome, type CandidateHomeProps } from './CandidateHome.tsx';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const three: NonNullable<CandidateHomeProps['newJobs']> = [
  {
    slug: 'senior-ai-engineer-3f9a1c0b2d4e',
    title: 'Senior AI Engineer',
    descriptor: 'A BNPL fintech',
    location: 'DIFC, Dubai',
    pay: 'AED 30,000 to 40,000 a month',
    competencies: ['LLM systems', 'Retrieval', 'Python'],
    jobTypeLabel: 'AI and LLM engineering',
    postedDays: 6,
    applicationsCloseOn: null,
  },
  {
    slug: 'qa-automation-engineer-0a1b2c3d4e5f',
    title: 'QA Automation Engineer',
    descriptor: 'A logistics platform',
    location: 'Dubai, hybrid',
    pay: null,
    competencies: [],
    jobTypeLabel: 'QA and test automation',
    postedDays: 9,
    applicationsCloseOn: null,
  },
  {
    slug: 'senior-product-manager-payments-1a2b3c4d5e6f',
    title: 'Senior Product Manager, Payments',
    descriptor: 'A payments scale-up',
    location: 'Dubai Internet City',
    pay: null,
    competencies: ['Discovery'],
    jobTypeLabel: 'Product management',
    postedDays: 9,
    applicationsCloseOn: null,
  },
];
const renderHome = (newJobs: CandidateHomeProps['newJobs'] = three) =>
  render(
    <IntlProvider {...intl}>
      <CandidateHome newJobs={newJobs} signedIn={false} selected={0} select={() => {}} />
    </IntlProvider>,
  );
const newSection = () => within(screen.getByRole('region', { name: 'New this week' }));

describe('CandidateHome (AIV-P3-003)', () => {
  it('the hero explains the promise, and Search opens the jobs list', () => {
    renderHome();
    expect(screen.getByRole('heading', { level: 1, name: 'Get hired for the work you’ve done.' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 1 }).querySelector('mark')).toBeNull();
    expect(screen.getByText(/See what each job needs before you apply/)).toBeDefined();
    expect(screen.getByText('Free to browse and apply.')).toBeDefined();
    const search = screen.getByRole('searchbox', { name: 'Search jobs' });
    expect(search.closest('form')?.getAttribute('action')).toBe('/jobs');
    expect(search.getAttribute('name')).toBe('q');
    expect(screen.getByRole('button', { name: 'Find jobs' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Check my CV, free' })).toHaveProperty('pathname', '/candidates/cv-check');
  });

  it('the sample job shows what will be judged', async () => {
    renderHome();
    const card = screen.getByRole('region', { name: 'Sample job Senior AI Engineer' });
    // Sighted users see it is a sample, not only screen readers.
    expect(within(card).getByText('Sample job').className).not.toContain('sr-only');
    expect(within(card).getByText('What this job needs')).toBeDefined();
    expect(within(card).getAllByRole('listitem')).toHaveLength(3);
    await userEvent.click(within(card).getByRole('button', { name: 'Explore the job' }));
    const dialog = screen.getByRole('dialog');
    const rows = within(dialog)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(rows).toEqual([
      'LLM systems in productionAdvanced (4 of 5)',
      'Retrieval and evaluationAdvanced (4 of 5)',
      'Python service engineeringProficient (3 of 5)',
      'Product judgementProficient (3 of 5)',
    ]);
    expect(within(dialog).getByText('You see this before you apply, so you know what will be judged.')).toBeDefined();
  });

  it('the principles are stated', () => {
    renderHome();
    const principle = screen.getByRole('heading', { level: 3, name: 'Get a human decision' });
    expect(principle.nextElementSibling?.textContent).toBe(
      'A person reviews your application. Credalent never rejects you automatically.',
    );
  });

  it('New this week shows the shared job cards, one link each, and links All jobs', () => {
    renderHome();
    expect(
      newSection()
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(three.map((j) => j.title));
    expect(newSection().getByText('A BNPL fintech · DIFC, Dubai · AED 30,000 to 40,000 a month')).toBeDefined();
    expect(newSection().getByText('Needs: LLM systems · Retrieval · Python')).toBeDefined();
    expect(newSection().getByRole('link', { name: 'Senior AI Engineer' })).toBeDefined();
    expect(newSection().getAllByRole('link')).toHaveLength(three.length + 1); // one per card, plus All jobs
    expect(newSection().getByRole('link', { name: 'All jobs' })).toHaveProperty('pathname', '/jobs');
  });

  it('no jobs published yet: the message, and All jobs stays', () => {
    renderHome([]);
    expect(newSection().getByText('No new jobs this week. Check back soon.')).toBeDefined();
    expect(newSection().getByRole('link', { name: 'All jobs' })).toBeDefined();
  });

  it('the jobs feed fails: the rest renders and New this week says so', () => {
    renderHome(null);
    expect(newSection().getByRole('alert').textContent).toBe('We could not load jobs. Try again.');
    expect(screen.getByRole('heading', { level: 1 })).toBeDefined();
    expect(screen.getByText(/You never need it to apply\./)).toBeDefined();
  });

  it('the Plus teaser shows no price, links to Plans, and promises no rank', () => {
    renderHome();
    expect(
      screen.getByText(/You never need it to apply\. Paying never changes how recruiters rank you\.$/),
    ).toBeDefined();
    expect(screen.getByText(/You never need it to apply\./).textContent).not.toMatch(/AED/);
    expect(screen.getByRole('link', { name: 'Compare Free and Plus' })).toHaveProperty('pathname', '/candidates/plans');
    expect(document.body.textContent).not.toMatch(/rank higher|top of the list|boost/i);
  });
});
