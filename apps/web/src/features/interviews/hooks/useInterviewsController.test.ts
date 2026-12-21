// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InterviewsData } from '../domain/interviews.ts';
import { useInterviewsController } from './useInterviewsController.ts';

const row = (status: string, today = false) => ({ status, today });
const data = (ongoing: object[], completed: object[]) =>
  ({ ongoing, completed, cancelled: [], people: 0, jobs: 0 }) as unknown as InterviewsData;
const open = (scope: 'all' | 'job', ongoing: object[], completed: object[], tab: null | 'completed' = null) => {
  const onTab = vi.fn();
  const { result } = renderHook(() =>
    useInterviewsController(data(ongoing, completed), { scope, tab, defaultTab: 'completed', onTab }),
  );
  return { view: result.current, onTab };
};

// AIV-P1-713: a job's tab has no Today; the open tab is the URL's, else the default (AIV-P1-321: Completed when held).
describe('useInterviewsController', () => {
  it('opens the default tab, and the URL tab when there is one', () => {
    expect(open('all', [], [row('completed')]).view.view).toBe('completed');
    expect(open('all', [row('scheduled', true)], [], 'completed').view.view).toBe('completed');
  });
  it('draws Today on the global page only, and counts each tab', () => {
    const rows = [row('scheduled', true), row('to_schedule')];
    expect(open('all', rows, []).view.tabs).toContain('today');
    const job = open('job', rows, []).view;
    expect(job.tabs).not.toContain('today');
    expect(job.counts.upcoming).toBe(1);
    expect(job.counts['to-schedule']).toBe(1);
  });
});
