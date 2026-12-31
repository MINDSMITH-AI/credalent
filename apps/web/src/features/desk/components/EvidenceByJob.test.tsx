// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { JobCard } from '../domain/desk.ts';
import { EvidenceByJob } from './EvidenceByJob.tsx';

// Owner, 15 Dec 2026: how well each open job's scores are backed. Synthetic jobs.

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const job = (over: Partial<JobCard>): JobCard => ({
  jobId: 'j',
  title: 'QA Automation Engineer',
  client: null,
  cvs: 0,
  assessed: 0,
  best: null,
  counts: { interview: 0, verifyFirst: 0, maybe: 0, moreEvidence: 0 },
  stages: { toAssess: 0, assessing: 0, interview: 0, round2: 0, hired: 0, notAdvanced: 0, saved: 0, withdrawn: 0 },
  coverage: { backed: 0, claim: 0, unknown: 0 },
  next: { kind: 'addCvs' },
  ...over,
});

const show = (jobs: JobCard[]) =>
  render(
    <IntlProvider {...intl}>
      <EvidenceByJob jobs={jobs} />
    </IntlProvider>,
  );

describe('Scenario: Competencies backed, by job', () => {
  // SAFETY: mutation check: the scored-jobs filter removed -> failed
  it('draws a bar for each job with something scored, links its title and says observed', () => {
    show([
      job({ jobId: 'qa', coverage: { backed: 6, claim: 3, unknown: 1 } }),
      job({ jobId: 'new', title: 'Data Analyst' }),
    ]);
    expect(screen.getByRole('link', { name: 'QA Automation Engineer' }).getAttribute('href')).toBe(
      '/app/jobs/qa/candidates',
    );
    expect(screen.queryByText('Data Analyst')).toBeNull();
    expect(screen.getByRole('img', { name: '6 backed, 3 claim, 1 unknown' })).toBeTruthy();
    expect(screen.getByText('Observed')).toBeTruthy();
  });

  it('is not drawn when no job has a scored competency', () => {
    expect(show([job({})]).container.textContent).toBe('');
  });
});
