import { describe, expect, it } from 'vitest';
import { findJobs, inSwitchOrder, lockedStep, switchHref, switchTarget, type SwitchJob } from './switcher.ts';

const job = (title: string, more: Partial<SwitchJob> = {}): SwitchJob => ({
  id: title,
  title,
  approved: true,
  closed: false,
  ...more,
});

describe('AIV-P1-712: the switcher keeps the step', () => {
  it('Interviews stays Interviews on another job', () => {
    expect(switchTarget('interviews', { approved: true })).toEqual({ page: 'interviews', lockedFrom: null });
    expect(switchHref('j2', switchTarget('interviews', { approved: true }))).toBe('/app/jobs/j2/interviews');
  });

  it('a locked step falls back to the Scoring guide and says which step it stood for', () => {
    const target = switchTarget('evidence', { approved: false });
    expect(target).toEqual({ page: 'rubric', lockedFrom: 'evidence' });
    expect(switchHref('j2', target)).toBe('/app/jobs/j2/rubric?locked=evidence');
  });

  it('a step open before approval (Add CVs, Interviews, Scoring guide) is kept on an unapproved job', () => {
    for (const page of ['import', 'interviews', 'rubric'] as const)
      expect(switchTarget(page, { approved: false })).toEqual({ page, lockedFrom: null });
  });

  it('with no step it opens where the Jobs list would', () => {
    expect(switchTarget(null, { approved: true }).page).toBe('candidates');
    expect(switchTarget(null, { approved: false }).page).toBe('rubric');
  });

  it('only a step name is accepted as the reason, never free text', () => {
    expect(lockedStep('evidence')).toBe('evidence');
    expect(lockedStep('<script>')).toBeNull();
    expect(lockedStep('rubric')).toBeNull();
    expect(lockedStep(null)).toBeNull();
  });
});

describe('AIV-P1-712: finding a job', () => {
  const jobs = [job('Senior AI Engineer'), job('QA Automation Engineer')];
  it('matches any part of the title without regard to case, and finds nothing for a job not listed', () => {
    expect(findJobs(jobs, ' qa ').map((j) => j.title)).toEqual(['QA Automation Engineer']);
    expect(findJobs(jobs, '')).toHaveLength(2);
    expect(findJobs(jobs, 'Staff Backend')).toEqual([]);
  });

  it('lists open jobs before closed ones, each by title', () => {
    const sorted = inSwitchOrder([job('B', { closed: true }), job('Z'), job('A')]);
    expect(sorted.map((j) => j.title)).toEqual(['A', 'Z', 'B']);
  });
});
