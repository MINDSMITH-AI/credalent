// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { InterviewsData } from '../domain/interviews.ts';
import { useInterviewsController } from './useInterviewsController.ts';

// AIV-P1-321 "A person with a completed round is listed in the job's Interviews": with nothing ongoing the list opens on
// Completed, so Sara's held Round 1 is on screen and the step count matches the list.
const data = (ongoing: number, completed: number) =>
  ({
    ongoing: Array.from({ length: ongoing }, () => ({})),
    completed: Array.from({ length: completed }, () => ({})),
    cancelled: [],
    people: [],
    jobs: [],
  }) as unknown as InterviewsData;
const opened = (ongoing: number, completed: number) =>
  renderHook(() => useInterviewsController(data(ongoing, completed))).result.current.view;

describe("Scenario: A person with a completed round is listed in the job's Interviews", () => {
  it('opens on Completed when nothing is ongoing and a round was held', () => {
    expect(opened(0, 1)).toBe('completed');
  });

  it('opens on Ongoing when something is ongoing, or nothing was held', () => {
    expect(opened(2, 1)).toBe('ongoing');
    expect(opened(0, 0)).toBe('ongoing');
  });
});
