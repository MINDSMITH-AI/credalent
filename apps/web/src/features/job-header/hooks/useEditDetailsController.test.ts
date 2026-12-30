/** @vitest-environment jsdom */
import { factsToValues } from '@/features/job-new/domain/jobFacts.ts';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditDetailsController } from './useEditDetailsController.ts';

// AIV-P1-207: "Save details" from the job header. Synthetic opaque ids only.
const JOB = '0190d4a2-0000-7000-8000-000000002207';
const forbidden = Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
const refresh = vi.fn();
const editJobDetails = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const saved = {
  title: 'Senior AI Engineer',
  description: 'Builds LLM features.',
  location: 'DIFC, Dubai',
  deadlineOn: '',
  deadlineKind: 'shortlist' as const,
  applicationsOpenOn: '',
  applicationsCloseOn: '',
  seniorityTrack: '',
  seniorityLevel: '',
  team: '',
  workPattern: '',
  ...factsToValues(null),
};
const open = () => {
  const hook = renderHook(() => useEditDetailsController(JOB, saved, { editJobDetails }));
  act(() => hook.result.current.onOpenChange(true));
  act(() => hook.result.current.onChange('title', 'Senior AI Engineer, Applied ML'));
  return hook.result;
};

beforeEach(() => vi.resetAllMocks());

describe('Edit job details: saving', () => {
  it('Scenario: The title is required: nothing is sent', async () => {
    const result = open();
    act(() => result.current.onChange('title', '  '));
    await act(() => result.current.onSave());
    expect(result.current.titleError).toBe(true);
    expect(editJobDetails).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the try/catch in onSave -> this test failed (unhandled rejection, no message)
  it.each([
    [new TypeError('Failed to fetch'), 'failed'],
    [forbidden, 'saveForbidden'],
  ] as const)('a rejected save (%s) says %s, keeps the edits and refreshes nothing', async (error, failed) => {
    editJobDetails.mockRejectedValueOnce(error);
    const result = open();
    await act(() => result.current.onSave());
    expect([result.current.failed, result.current.pending, result.current.open]).toEqual([failed, false, true]);
    expect(result.current.values.title).toBe('Senior AI Engineer, Applied ML');
    expect(refresh).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: removed the busy ref guard -> this test failed (sent twice)
  it('two saves in one tick send once, then the form closes and the page is read again', async () => {
    editJobDetails.mockResolvedValue({ ok: true });
    const result = open();
    await act(() => Promise.all([result.current.onSave(), result.current.onSave()]));
    expect(editJobDetails).toHaveBeenCalledExactlyOnceWith({
      jobId: JOB,
      ...saved,
      title: 'Senior AI Engineer, Applied ML',
    });
    expect(result.current.open).toBe(false);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('AIV-P3-017: a close day before the open day is refused with its own words; the dialog and the days stay', async () => {
    editJobDetails.mockResolvedValueOnce({ ok: false, error: 'daysOrder' });
    const result = open();
    act(() => result.current.onChange('applicationsOpenOn', '2026-12-31'));
    act(() => result.current.onChange('applicationsCloseOn', '2026-12-14'));
    await act(() => result.current.onSave());
    expect([result.current.failed, result.current.open]).toEqual(['daysOrder', true]);
    expect(result.current.values.applicationsCloseOn).toBe('2026-12-14');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('AIV-P1-556: a new track clears the level, and a refused level says so and keeps the form open', async () => {
    editJobDetails.mockResolvedValue({ ok: false, error: 'seniority' });
    const result = open();
    act(() => result.current.onChange('seniorityTrack', 'individual'));
    act(() => result.current.onChange('seniorityLevel', 'staff'));
    act(() => result.current.onChange('seniorityTrack', 'management'));
    expect(result.current.values.seniorityLevel).toBe('');
    await act(() => result.current.onSave());
    expect([result.current.failed, result.current.open]).toEqual(['seniority', true]);
  });
});
