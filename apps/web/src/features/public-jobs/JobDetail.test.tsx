// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { JobDetail, JobDetailFailed, type JobDetailProps } from './components/JobDetail.tsx';

import { JobDetailView } from '../../app/(candidate)/jobs/[slug]/JobDetailView.tsx';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const props: Omit<JobDetailProps, 'signedIn'> = {
  title: 'Senior AI Engineer',
  descriptor: 'A BNPL fintech',
  location: 'DIFC, Dubai',
  jobTypeLabel: 'AI and LLM engineering',
  pay: 'AED 35,000 to 48,000 a month',
  postedDays: 6,
  slug: 'senior-ai-engineer-3f9a1c0b2d4e',
  description: 'Build the assistant that answers merchant questions in English and Arabic.',
  contract: 'permanent',
  workPattern: 'hybrid',
  competencies: [
    {
      name: 'LLM systems in production',
      candidateEvidence: 'An assistant or RAG system you shipped, with real users',
      levelNeeded: 4,
    },
    { name: 'Product judgement', candidateEvidence: null, levelNeeded: 3 },
  ],
  applicationsCloseOn: null,
  closed: false,
};
const renderDetail = (signedIn = false) =>
  render(
    <IntlProvider {...intl}>
      <JobDetail {...props} signedIn={signedIn} />
    </IntlProvider>,
  );

describe('JobDetail (AIV-P3-005)', () => {
  it("shows the job's descriptor, pay and each competency with its evidence and level", () => {
    renderDetail();
    expect(screen.getByRole('heading', { level: 1, name: 'Senior AI Engineer' })).toBeDefined();
    expect(screen.getByText('A BNPL fintech · DIFC, Dubai')).toBeDefined();
    expect(screen.getByText('AED 35,000 to 48,000 a month')).toBeDefined();
    const needs = within(screen.getByRole('region', { name: 'What this job needs' }));
    const row = within(needs.getAllByRole('listitem')[0] as HTMLElement);
    expect(row.getByRole('heading', { level: 3, name: 'LLM systems in production' })).toBeDefined();
    expect(row.getByText(/An assistant or RAG system you shipped/)).toBeDefined();
    expect(row.getByText('Advanced (4 of 5)')).toBeDefined();
  });

  // AIV-P1-374, AIV-P1-802: the general line speaks to the candidate, once, above the list.
  it('says the general evidence line once; a row shows only its own text', () => {
    render(
      <IntlProvider {...intl}>
        <JobDetail
          {...props}
          competencies={[...props.competencies, { name: 'Delivery', candidateEvidence: null, levelNeeded: 3 }]}
          signedIn={false}
        />
      </IntlProvider>,
    );
    const needs = within(screen.getByRole('region', { name: 'What this job needs' }));
    expect(needs.getAllByText(/^For each skill, show work you built/)).toHaveLength(1);
    const [own, bare] = needs.getAllByRole('listitem') as HTMLElement[];
    expect(own?.textContent).toContain('Evidence expected: An assistant or RAG system you shipped');
    expect(bare?.textContent).not.toMatch(/Evidence expected|work you/i);
    expect(document.body.textContent).not.toMatch(/\bthey\b|\btheir\b/);
  });

  it('About the job: the description, job family, contract and work pattern; a job with none says so', () => {
    renderDetail();
    const about = within(screen.getByRole('region', { name: 'About the job' }));
    expect(about.getByText(/answers merchant questions/)).toBeDefined();
    for (const fact of ['AI and LLM engineering', 'Permanent', 'Hybrid']) expect(about.getByText(fact)).toBeDefined();
    cleanup();
    render(
      <IntlProvider {...intl}>
        <JobDetail {...props} description={null} contract={null} workPattern={null} signedIn={false} />
      </IntlProvider>,
    );
    const bare = within(screen.getByRole('region', { name: 'About the job' }));
    expect(bare.getByText('The employer has not added more yet.')).toBeDefined();
    expect(bare.getByText('AI and LLM engineering')).toBeDefined();
    expect(bare.queryByText('Contract')).toBeNull();
  });

  it('says nothing about a company or pay it does not hold, whatever the description states', () => {
    render(
      <IntlProvider {...intl}>
        <JobDetail {...props} pay={null} description="Northwind pays AED 25,000 a month." signedIn={false} />
      </IntlProvider>,
    );
    expect(document.body.textContent).not.toMatch(/Company not shown|not disclosed/);
  });

  it('one Apply card with one primary button', () => {
    renderDetail();
    const card = within(screen.getByRole('complementary', { name: 'Apply' }));
    expect(card.getByRole('link', { name: 'Apply for this job' })).toBeDefined();
  });

  // AIV-P3-017: the close day beside Apply; after it, the day it closed in Apply's place.
  it('says when applications close, and once closed, when they did, with no Apply', () => {
    render(
      <IntlProvider {...intl}>
        <JobDetail {...props} applicationsCloseOn="2026-12-31" signedIn={false} />
      </IntlProvider>,
    );
    expect(screen.getByText('Applications close 31 December 2026')).toBeDefined();
    expect(screen.getByRole('link', { name: 'Apply for this job' })).toBeDefined();
    cleanup();
    render(
      <IntlProvider {...intl}>
        <JobDetail {...props} applicationsCloseOn="2026-12-31" closed signedIn={false} />
      </IntlProvider>,
    );
    expect(screen.getByText('Applications closed on 31 December 2026')).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Apply for this job' })).toBeNull();
  });

  it('states how candidates are judged', () => {
    renderDetail();
    const judged = within(screen.getByRole('region', { name: 'How you will be judged' }));
    for (const line of [
      'On work you can show. There is no test.',
      'What you state without evidence is treated as a claim, and you may be asked for more.',
      'A person makes every decision. Nobody is rejected automatically.',
    ])
      expect(judged.getByText(line)).toBeDefined();
  });

  it('keeps the private check on the job page and links only to Apply and the CV readability check', () => {
    renderDetail();
    expect(screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Apply for this job', '/jobs/senior-ai-engineer-3f9a1c0b2d4e/apply'],
      ['Check my CV against this job, free', '/candidates/cv-check?job=senior-ai-engineer-3f9a1c0b2d4e'],
    ]);
  });

  it('says applying needs a free account, until I am signed in', () => {
    renderDetail();
    expect(screen.getByText('You need a free account to apply.')).toBeDefined();
    cleanup();
    renderDetail(true);
    expect(screen.queryByText('You need a free account to apply.')).toBeNull();
  });

  it('shows no weight, client name, candidate or score', () => {
    renderDetail();
    expect(document.body.textContent).not.toMatch(/weight|%|score|candidate ranking|Falcon/i);
  });

  it('failed: an alert, Try again retries, and All jobs leads back', async () => {
    const onRetry = vi.fn();
    render(
      <IntlProvider {...intl}>
        <JobDetailFailed onRetry={onRetry} />
      </IntlProvider>,
    );
    expect(screen.getByRole('alert').textContent).toBe('We could not load this job. Try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
    expect(screen.getByRole('link', { name: 'See all jobs' })).toHaveProperty('pathname', '/jobs');
    // AIV-P2-248: the way back first, "Try again" last.
    screen.getByRole('link', { name: 'See all jobs' }).focus();
    await userEvent.tab();
    expect(document.activeElement?.textContent).toBe('Try again');
  });
});

it('has no accessibility violations', async () => {
  // In a <main> as the page has, for the landmark rule.
  const { baseElement } = render(
    <IntlProvider {...intl}>
      <main>
        <JobDetail {...props} signedIn={false} />
      </main>
    </IntlProvider>,
  );
  // Contrast needs real styles: the dark-sweep e2e spec covers it in dark.
  const results = await axe.run(baseElement, { rules: { 'color-contrast': { enabled: false } } });
  expect(results.violations).toEqual([]);
});

// SAFETY: mutation check: removed field.value clearing -> checks CV text privately failed.
it('checks CV text privately, clears the input and keeps checklist choices separate', async () => {
  render(
    <IntlProvider {...intl}>
      <JobDetailView {...props} signedIn profile="LLM engineer" />
    </IntlProvider>,
  );
  const input = screen.getByLabelText('Paste your CV text');
  expect(input.closest('form')).toBeNull();
  expect(screen.getByText('LLM engineer')).toBeDefined();
  expect(screen.getByText(/Words shared with the job requirements · llm/)).toBeDefined();
  await userEvent.type(input, 'LLM systems private draft');
  await userEvent.click(screen.getByRole('button', { name: 'Check my CV' }));
  expect(input).toHaveProperty('value', '');
  expect(screen.getByText('Words found for 1 of 2 skills')).toBeDefined();
  expect(screen.getByText('No matching words found')).toBeDefined();
  expect(document.body.textContent).not.toContain('private draft');
  await userEvent.click(screen.getByRole('checkbox', { name: 'Add to my checklist · Product judgement' }));
  expect(screen.getByText('My checklist (1)')).toBeDefined();
  await userEvent.click(screen.getByRole('button', { name: 'Clear and check again' }));
  expect(screen.getByLabelText('Paste your CV text')).toHaveProperty('value', '');
});
