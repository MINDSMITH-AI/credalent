import { IntakeError } from '@credalent/intake';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setPracticalFacts } from './practicalFacts.ts';

// AIV-P2-163: the action behind "Add practical facts". Intake is replaced; its job scope, audit and row-level security
// are proven against PostgreSQL in tests/integration/src/practical-facts.test.ts. Synthetic values and ids only.
const APPLICATION = '0190d4a2-0000-7000-9000-000000000021';
const FACTS = {
  salary: { minMinor: 3_500_000, maxMinor: 4_000_000, currency: 'AED' },
  negotiable: false,
  noticeDays: 30,
  rightToWork: 'yes',
  location: 'Dubai',
  canWorkFromJobLocation: true,
  shifts: ['day'],
};
const intake = vi.hoisted(() => ({ setPracticalFacts: vi.fn() }));
const logged = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }));
vi.mock('@/server/intake', () => ({ getIntake: () => intake }));
vi.mock('@credalent/observability', () => ({ log: logged }));
vi.mock('@/server/workspace', () => ({
  inActiveWorkspace: async (fn: (c: object) => unknown) => ({ value: await fn({}) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  intake.setPracticalFacts.mockResolvedValue(undefined);
});

describe('setPracticalFacts', () => {
  it('saves the facts as the recruiter’s, through the intake contract', async () => {
    expect(await setPracticalFacts({ applicationId: APPLICATION, facts: FACTS })).toEqual({ ok: true });
    expect(intake.setPracticalFacts).toHaveBeenCalledWith({}, APPLICATION, FACTS, 'recruiter');
  });

  it.each([
    [
      { salary: { minMinor: 4_500_000, maxMinor: 3_500_000, currency: 'AED' } },
      'facts.salary.maxMinor',
      'applicationFacts.salary.range',
    ],
    [{ noticeDays: 200 }, 'facts.noticeDays', 'applicationFacts.notice.range'],
    [{ rightToWork: 'citizen' }, 'facts.rightToWork', 'applicationFacts.rightToWork.invalid'],
    [{ location: 'Dubai'.padEnd(81, 'x') }, 'facts.location', 'applicationFacts.location.max'],
  ])('Scenario Outline: refuses %o naming the field and its message, never the value', async (over, field, message) => {
    const result = await setPracticalFacts({ applicationId: APPLICATION, facts: { ...FACTS, ...over } });
    expect(result).toEqual({ ok: false, error: 'invalid', field, message });
    expect(JSON.stringify(result)).not.toMatch(/Dubai|citizen|4500000/);
    expect(intake.setPracticalFacts).not.toHaveBeenCalled();
  });

  it('a hiring owner or interviewer gets the 403 page; another workspace’s application the 404', async () => {
    intake.setPracticalFacts.mockRejectedValueOnce(new ForbiddenError());
    await expect(setPracticalFacts({ applicationId: APPLICATION, facts: FACTS })).rejects.toThrow('403');
    intake.setPracticalFacts.mockRejectedValueOnce(new IntakeError('application_not_found'));
    await expect(setPracticalFacts({ applicationId: APPLICATION, facts: FACTS })).rejects.toThrow('404');
  });

  // SAFETY: mutation check: logged `String(error)` beside error.type -> this test failed (the row's values in the log)
  it('Scenario: Values never leave the database: a database error is logged with ids and its name only', async () => {
    const failure = Object.assign(new Error('violates check constraint; Failing row contains (Dubai, 3500000)'), {
      name: 'PostgresError',
    });
    intake.setPracticalFacts.mockRejectedValueOnce(failure);
    const result = await setPracticalFacts({ applicationId: APPLICATION, facts: FACTS });
    expect(result).toEqual({ ok: false, error: 'failed' });
    expect(JSON.stringify([result, logged.error.mock.calls])).not.toMatch(/Dubai|3500000|check constraint/);
    expect(logged.error).toHaveBeenCalledWith(
      { area: 'intake', applicationId: APPLICATION, 'error.type': 'PostgresError' },
      'practical facts write failed',
    );
  });
});
