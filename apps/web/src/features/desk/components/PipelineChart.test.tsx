// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { JobCard } from '../domain/desk.ts';
import { PipelineChart } from './PipelineChart.tsx';

// Owner, 15 Dec 2026: My desk's pipeline chart. Synthetic jobs.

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
  coverage: { backed: 0, claim: 0, unknown: 0 },
  next: { kind: 'addCvs' },
  ...over,
});

const show = (jobs: JobCard[]) =>
  render(
    <IntlProvider {...intl}>
      <PipelineChart jobs={jobs} />
    </IntlProvider>,
  );

const count = (label: string) =>
  within(screen.getByText(label).closest('li') as HTMLElement).getAllByText(/^\d+$/)[0]?.textContent;

describe('Scenario: The pipeline across her jobs', () => {
  // SAFETY: mutation check: sum over jobs replaced by the first job's figure -> failed
  it('adds every job: CVs, assessed and each suggestion bucket, in words and counts', () => {
    show([
      job({ cvs: 21, assessed: 11, counts: { interview: 3, verifyFirst: 2, maybe: 6, moreEvidence: 0 } }),
      job({ jobId: 'k', cvs: 9, assessed: 4, counts: { interview: 1, verifyFirst: 0, maybe: 0, moreEvidence: 3 } }),
    ]);
    expect(count('CVs received')).toBe('30');
    expect(count('Assessed')).toBe('15');
    expect(count('Needs evidence')).toBe('3');
    expect(screen.getByText('Observed')).toBeTruthy();
  });

  it('draws nothing when no CV has arrived, so no bar stands for an invented figure', () => {
    const { container } = show([job({})]);
    expect(container.textContent).toBe('');
  });
});
