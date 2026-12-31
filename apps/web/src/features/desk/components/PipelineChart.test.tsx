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

const NOBODY = {
  toAssess: 0,
  assessing: 0,
  interview: 0,
  round2: 0,
  hired: 0,
  notAdvanced: 0,
  saved: 0,
  withdrawn: 0,
};

const job = (over: Partial<JobCard>): JobCard => ({
  jobId: 'j',
  title: 'QA Automation Engineer',
  client: null,
  cvs: 0,
  assessed: 0,
  best: null,
  counts: { interview: 0, verifyFirst: 0, maybe: 0, moreEvidence: 0 },
  stages: { ...NOBODY },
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
  it('adds every job: CVs and where the people stand, in words and counts', () => {
    show([
      job({ cvs: 21, stages: { ...NOBODY, toAssess: 3, interview: 1, hired: 1 } }),
      job({ jobId: 'k', cvs: 9, stages: { ...NOBODY, toAssess: 4, notAdvanced: 2 } }),
    ]);
    expect(count('CVs received')).toBe('30');
    expect(count('Not yet assessed')).toBe('7');
    expect(count('Interview')).toBe('1');
    expect(count('Hired')).toBe('1');
    expect(count('Not advanced')).toBe('2');
    expect(screen.queryByText('Saved for later')).toBeNull();
    expect(screen.getByText('Observed')).toBeTruthy();
  });

  it('draws nothing when no CV has arrived, so no bar stands for an invented figure', () => {
    const { container } = show([job({})]);
    expect(container.textContent).toBe('');
  });
});
