import type { JoinPage } from '@credalent/interviews';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordConsent } from './recordConsent.ts';

// AIV-P1-200: the candidate's answers as the public action takes them. The storage, the started-call rule, the audit and
// the RLS are proven in modules/interviews (candidateLinks.test.ts) and tests/integration/src/interview-join.test.ts.
const TOKEN = 'synthetic-join-token-for-tests-only-000000';
const AT = new Date('2099-12-08T10:00:00.000Z');
const ANSWERS = { transcription: true, challenges: false, extraTime: true };
const page: JoinPage = {
  jobTitle: 'Senior AI Engineer',
  round: 1,
  roundName: null,
  scheduledAt: AT,
  timeZone: 'Asia/Dubai',
  guidelinesVersion: null,
  meetingTool: 'teams',
  meetingUrl: null,
  consent: { ...ANSWERS, wordingVersion: 'interview-consent@1' },
  started: false,
};
const fake = vi.hoisted(() => ({ address: '203.0.113.1', record: vi.fn(), log: vi.fn() }));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': fake.address }) }));
vi.mock('@/server/interviews', () => ({ getInterviewJoin: () => ({ recordConsent: fake.record }) }));
vi.mock('@credalent/observability', () => ({ log: { info: fake.log, error: fake.log } }));
vi.mock('next/navigation', () => ({ unstable_rethrow: () => {} }));

let caller = 100;
beforeEach(() => {
  vi.clearAllMocks();
  fake.address = `203.0.113.${++caller}`;
});

describe('recordConsent', () => {
  it('hands the token, the shown wording and only the three answers to the module, and answers the page', async () => {
    fake.record.mockResolvedValueOnce({ page, taken: true });
    const outcome = await recordConsent({ token: TOKEN, version: 'interview-consent@1', ...ANSWERS });
    expect(fake.record).toHaveBeenCalledExactlyOnceWith(TOKEN, 'interview-consent@1', ANSWERS);
    expect(outcome).toMatchObject({
      status: 'saved',
      taken: true,
      page: { consent: ANSWERS, consentWording: 'interview-consent@1' },
    });
  });

  it('a closed link or malformed input is `gone`, and malformed input reaches no module', async () => {
    fake.record.mockResolvedValueOnce(null);
    expect(await recordConsent({ token: TOKEN, version: 'interview-consent@1', ...ANSWERS })).toEqual({
      status: 'gone',
    });
    for (const input of [
      null,
      {},
      { token: TOKEN, version: 'v' },
      { token: TOKEN, version: 'v', ...ANSWERS, why: 'x' },
    ])
      expect(await recordConsent(input)).toEqual({ status: 'gone' });
    expect(fake.record).toHaveBeenCalledOnce();
  });

  it('shares the page budget: the 31st view or answer from one address is refused before the database', async () => {
    fake.record.mockResolvedValue(null);
    for (let i = 0; i < 30; i++) await recordConsent({ token: TOKEN, version: 'interview-consent@1', ...ANSWERS });
    expect(await recordConsent({ token: TOKEN, version: 'interview-consent@1', ...ANSWERS })).toEqual({
      status: 'limited',
    });
    expect(fake.record).toHaveBeenCalledTimes(30);
  });

  // SAFETY: mutation check: logged the error message with the token and the answers in it -> this test failed
  it('a failure is logged by name only: no token and no answer', async () => {
    fake.record.mockRejectedValueOnce(new Error(`no row for ${TOKEN} with ${JSON.stringify(ANSWERS)}`));
    expect(await recordConsent({ token: TOKEN, version: 'interview-consent@1', ...ANSWERS })).toEqual({
      status: 'failed',
    });
    expect(fake.log).toHaveBeenCalledOnce();
    const logged = JSON.stringify(fake.log.mock.calls);
    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toContain('transcription');
  });

  it('logs nothing when it works', async () => {
    fake.record.mockResolvedValueOnce({ page, taken: true });
    await recordConsent({ token: TOKEN, version: 'interview-consent@1', ...ANSWERS });
    expect(fake.log).not.toHaveBeenCalled();
  });

  it('passes on whether the module took the answer', async () => {
    fake.record.mockResolvedValueOnce({ page, taken: false });
    expect(await recordConsent({ token: TOKEN, version: 'interview-consent@1', ...ANSWERS })).toMatchObject({
      status: 'saved',
      taken: false,
    });
  });
});
