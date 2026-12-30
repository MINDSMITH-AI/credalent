/** @vitest-environment jsdom */
import { factsToValues } from '@/features/job-new/domain/jobFacts.ts';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useApplyLinkController } from './useApplyLinkController.ts';

// AIV-P1-669: the popover's dates and switch. Synthetic opaque ids only.
const JOB = '0190d4a2-0000-7000-8000-000000001669';
const forbidden = Object.assign(new Error('NEXT_HTTP_ERROR_FALLBACK;403'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;403' });
const refresh = vi.fn();
const editJobDetails = vi.fn();
const setHiddenFromCandidates = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/features/application-links', () => ({ useCopyLink: () => ({ state: null, copy: vi.fn() }) }));

const saved = {
  title: 'Data Analyst',
  description: 'Reports.',
  location: '',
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
const make = (hidden = false) =>
  renderHook(() =>
    useApplyLinkController(JOB, saved, hidden, 'https://credalent.example/x', {
      editJobDetails,
      setHiddenFromCandidates,
    }),
  ).result;

beforeEach(() => vi.resetAllMocks());

describe('Scenario: Setting the application dates', () => {
  it('saves both days with the job details unchanged and refreshes', async () => {
    editJobDetails.mockResolvedValue({ ok: true });
    const result = make();
    act(() => result.current.onDay('applicationsOpenOn', '2027-01-01'));
    act(() => result.current.onDay('applicationsCloseOn', '2027-01-31'));
    await act(() => result.current.onSaveDays());
    expect(editJobDetails).toHaveBeenCalledWith({
      jobId: JOB,
      ...saved,
      applicationsOpenOn: '2027-01-01',
      applicationsCloseOn: '2027-01-31',
    });
    expect(refresh).toHaveBeenCalled();
  });

  it('a close day before the open day is refused: the message shows and the entries stay', async () => {
    editJobDetails.mockResolvedValue({ ok: false, error: 'daysOrder' });
    const result = make();
    act(() => result.current.onDay('applicationsCloseOn', '2026-12-01'));
    await act(() => result.current.onSaveDays());
    expect(result.current.daysFailed).toBe('daysOrder');
    expect(result.current.days.applicationsCloseOn).toBe('2026-12-01');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('a refused save (403) keeps what was typed', async () => {
    editJobDetails.mockRejectedValue(forbidden);
    const result = make();
    act(() => result.current.onDay('applicationsCloseOn', '2027-02-01'));
    await act(() => result.current.onSaveDays());
    expect(result.current.daysFailed).toBe('saveForbidden');
    expect(result.current.days.applicationsCloseOn).toBe('2027-02-01');
  });
});

describe('Scenario: Hiding a job for a confidential search', () => {
  it('flips the switch at once and asks the server', async () => {
    setHiddenFromCandidates.mockResolvedValue({ ok: true });
    const result = make();
    await act(() => result.current.onHiddenChange(true));
    expect(setHiddenFromCandidates).toHaveBeenCalledWith({ jobId: JOB, hidden: true });
    expect(result.current.hidden).toBe(true);
  });

  it('returns to the stored state and says so when the server refuses', async () => {
    setHiddenFromCandidates.mockResolvedValue({ ok: false, error: 'failed' });
    const result = make(false);
    await act(() => result.current.onHiddenChange(true));
    expect(result.current.hidden).toBe(false);
    expect(result.current.hiddenFailed).toBe('failed');
  });

  it('says so when showing a client job whose text now names the client', async () => {
    setHiddenFromCandidates.mockResolvedValue({ ok: false, error: 'namesClient' });
    const result = make(true);
    await act(() => result.current.onHiddenChange(false));
    expect(result.current.hidden).toBe(true);
    expect(result.current.hiddenFailed).toBe('namesClient');
  });
});
