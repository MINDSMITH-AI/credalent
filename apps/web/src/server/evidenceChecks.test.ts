import { describe, expect, it, vi } from 'vitest';
import { usesEvidenceCheck } from './evidenceChecks';

// AIV-P5-045: which check uses one of the month's quota. PostgreSQL: tests/integration/src/feature-guards.test.ts.
const APPLICATION = vi.hoisted(() => ({ id: 'application-1', receivedAt: new Date('2026-11-01T00:00:00.000Z') }));
const h = vi.hoisted(() => ({ applicationOf: vi.fn(), checkedSince: vi.fn(), counted: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('./entitlements', () => ({ getUsage: () => ({ counted: h.counted }) }));
vi.mock('@credalent/intake/composition', () => ({ readApplicationStageAsSystem: h.applicationOf }));
vi.mock('@credalent/evidence/composition', () => ({ readCheckedSinceAsSystem: h.checkedSince }));

const ctx = () => ({
  userId: 'u1',
  workspaceId: 'w1',
  role: 'recruiter' as const,
  status: 'active' as const,
  tx: {} as never,
});

describe('usesEvidenceCheck', () => {
  it.each([
    ['an application never checked or counted', APPLICATION, false, false, true],
    ['an application checked before the meter existed', APPLICATION, true, false, false],
    ['an application already counted', APPLICATION, false, true, false],
    ['someone who did not apply', null, false, false, false],
  ])('a check of %s uses the quota as expected', async (_, application, checked, counted, uses) => {
    h.applicationOf.mockResolvedValue(application);
    h.checkedSince.mockResolvedValue(checked);
    h.counted.mockResolvedValue(counted);
    expect(await usesEvidenceCheck(ctx(), 'candidate-1', 'job-1')).toBe(uses);
  });
});
