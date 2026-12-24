import { describe, expect, it, vi } from 'vitest';
import { draftViews } from './draftViews.ts';

const assessment = vi.hoisted(() => ({
  startCalibration: vi.fn(),
  draftCalibration: vi.fn(async () => ({ status: 'drafted', calibrationId: 'c1', drafts: [] })),
}));
vi.mock('@/server/assessment', () => ({ getAssessment: () => assessment }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (work: (ctx: unknown) => unknown) => ({ value: await work({}) }),
  workspaceSteps: () => ({}),
}));

// AIV-P1-682: Ranking offers "Calibrate with AI" before anyone opened Calibrate, so asking starts the calibration.
describe('draftViews', () => {
  it('starts the calibration before drafting', async () => {
    const job = '0190d4a2-0000-7000-9000-000000001031';
    expect(await draftViews(job)).toEqual({ status: 'drafted', calibrationId: 'c1', drafts: [] });
    expect(assessment.startCalibration).toHaveBeenCalledExactlyOnceWith({}, job);
    expect(assessment.startCalibration.mock.invocationCallOrder[0]).toBeLessThan(
      assessment.draftCalibration.mock.invocationCallOrder[0] ?? 0,
    );
  });
});
