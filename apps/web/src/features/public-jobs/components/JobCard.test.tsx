// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { JobCardData } from '../domain/jobs-list.ts';
import { JobCard } from './JobCard.tsx';

afterEach(cleanup); // Vitest globals are off, so Testing Library cannot register its own cleanup.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const job: JobCardData = {
  slug: 'senior-ai-engineer-3f9a1c0b2d4e',
  title: 'Senior AI Engineer',
  descriptor: 'A BNPL fintech',
  location: 'DIFC, Dubai',
  pay: 'AED 30,000 to 40,000 a month',
  competencies: ['LLM systems', 'Retrieval', 'Python'],
  jobTypeLabel: 'AI and LLM engineering',
  postedDays: 6,
  applicationsCloseOn: null,
};
const show = (more: Partial<JobCardData> = {}, headingLevel?: 2 | 3) =>
  render(
    <IntlProvider {...intl}>
      <JobCard job={{ ...job, ...more }} {...(headingLevel ? { headingLevel } : {})} />
    </IntlProvider>,
  );

describe('JobCard (AIV-P1-375)', () => {
  it('Scenario: Card content: title, location, pay, top competencies, joined by middle dots', () => {
    show();
    expect(screen.getByRole('heading', { level: 2, name: 'Senior AI Engineer' })).toBeDefined();
    expect(screen.getByText('A BNPL fintech · DIFC, Dubai · AED 30,000 to 40,000 a month')).toBeDefined();
    expect(screen.getByText('Needs: LLM systems · Retrieval · Python')).toBeDefined();
    expect(screen.getByText('AI and LLM engineering · Posted 6 days ago')).toBeDefined();
  });

  it('Scenario: Whole card is one link: exactly one link, to the job', () => {
    show();
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveProperty('pathname', '/jobs/senior-ai-engineer-3f9a1c0b2d4e');
    expect(links[0]?.className).toContain('after:absolute'); // its ::after covers the card
  });

  it('Scenario: Undisclosed pay: no pay line and no "Pay band not disclosed"', () => {
    show({ pay: null });
    expect(screen.getByText('A BNPL fintech · DIFC, Dubai')).toBeDefined();
    expect(document.body.textContent).not.toMatch(/Pay band|AED/);
  });

  it('a job with no approved rubric shows no competency line; a job with one skill shows one', () => {
    show({ competencies: [] });
    expect(screen.queryByText(/Needs:/)).toBeNull();
    cleanup();
    show({ competencies: ['Closing sales'] });
    expect(screen.getByText('Needs: Closing sales')).toBeDefined();
  });

  it('AIV-P3-017: a job with a close day ends its last line with it', () => {
    show({ applicationsCloseOn: new Date('2026-12-31T12:00:00Z') });
    expect(
      screen.getByText('AI and LLM engineering · Posted 6 days ago · Applications close 31 December 2026'),
    ).toBeDefined();
  });

  it('a job with no location leaves no stray separator, and the heading level follows the page', () => {
    show({ location: null, pay: null }, 3);
    expect(screen.getByText('A BNPL fintech')).toBeDefined();
    expect(screen.getByRole('heading', { level: 3, name: 'Senior AI Engineer' })).toBeDefined();
  });
});
