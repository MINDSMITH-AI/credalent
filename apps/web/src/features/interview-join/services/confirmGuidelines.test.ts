import type { JoinPage } from '@credalent/interviews';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { confirmGuidelines } from './confirmGuidelines.ts';
import { loadJoin } from './loadJoin.ts';

// AIV-P1-199: the candidate's interview page and its tick. The link, the open window, the tick's storage and audit are
// proven against PostgreSQL in tests/integration/src/interview-join.test.ts. Synthetic cast (personas.md).
const TOKEN = 'synthetic-join-token-for-tests-only-000000';
const MEETING = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';
const AT = new Date('2099-12-08T10:00:00.000Z');
const page: JoinPage = {
  jobTitle: 'Senior AI Engineer',
  round: 1,
  roundName: null,
  scheduledAt: AT,
  timeZone: 'Asia/Dubai',
  guidelinesVersion: null,
  meetingTool: 'teams',
  meetingUrl: null,
  consent: null,
  started: false,
};
const fake = vi.hoisted(() => ({
  address: '203.0.113.1',
  open: vi.fn(),
  confirm: vi.fn(),
  log: vi.fn(),
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': fake.address }) }));
vi.mock('@/server/interviews', () => ({
  getInterviewJoin: () => ({ openJoin: fake.open, confirmGuidelines: fake.confirm }),
}));
vi.mock('@credalent/observability', () => ({ log: { info: fake.log, error: fake.log } }));
vi.mock('next/navigation', () => ({ unstable_rethrow: () => {} }));

let caller = 0;
beforeEach(() => {
  vi.clearAllMocks();
  fake.address = `203.0.113.${++caller}`;
});

describe('loadJoin', () => {
  it('opens the page with an ISO time and the current wording, and a closed link as `gone`', async () => {
    fake.open.mockResolvedValueOnce(page).mockResolvedValueOnce(null);
    expect(await loadJoin(TOKEN)).toEqual({
      status: 'open',
      page: {
        jobTitle: 'Senior AI Engineer',
        round: 1,
        roundName: null,
        scheduledAt: AT.toISOString(),
        timeZone: 'Asia/Dubai',
        wording: 'interview-guidelines@1',
        read: false,
        meetingTool: 'teams',
        meetingUrl: null,
        consent: null,
        consentWording: 'interview-consent@1',
        started: false,
      },
    });
    expect(await loadJoin(TOKEN)).toEqual({ status: 'gone' });
    expect(fake.confirm).not.toHaveBeenCalled();
  });

  it('shows a link whose guidelines were read as read, with the call link the server sent', async () => {
    fake.open.mockResolvedValueOnce({ ...page, guidelinesVersion: 'interview-guidelines@1', meetingUrl: MEETING });
    expect(await loadJoin(TOKEN)).toMatchObject({
      status: 'open',
      page: { read: true, wording: 'interview-guidelines@1', meetingUrl: MEETING },
    });
  });

  // SAFETY: mutation check: joinAllowed always true -> this test failed (the 31st reached the database)
  it('one address gets 30 views and ticks a minute, together', async () => {
    fake.open.mockResolvedValue(null);
    for (let i = 0; i < 30; i++) await loadJoin(TOKEN);
    expect(await loadJoin(TOKEN)).toEqual({ status: 'limited' });
    expect(await confirmGuidelines({ token: TOKEN, version: 'interview-guidelines@1' })).toEqual({ status: 'limited' });
    expect(fake.open).toHaveBeenCalledTimes(30);
    expect(fake.confirm).not.toHaveBeenCalled();
  });
});

describe('confirmGuidelines', () => {
  it('answers the page with the call link once ticked, and gone for a closed link or malformed input', async () => {
    fake.confirm
      .mockResolvedValueOnce({ ...page, guidelinesVersion: 'interview-guidelines@1', meetingUrl: MEETING })
      .mockResolvedValueOnce(null);
    expect(await confirmGuidelines({ token: TOKEN, version: 'interview-guidelines@1' })).toMatchObject({
      status: 'read',
      page: { read: true, meetingUrl: MEETING },
    });
    expect(await confirmGuidelines({ token: TOKEN, version: 'interview-guidelines@1' })).toEqual({ status: 'gone' });
    for (const input of [null, {}, { token: TOKEN }, { token: TOKEN, version: 'v', interviewId: 'x' }])
      expect(await confirmGuidelines(input)).toEqual({ status: 'gone' });
    expect(fake.confirm).toHaveBeenCalledTimes(2);
  });

  // SAFETY: mutation check: logged the error message with the token in it -> this test failed
  it('a failure is logged by name only: no token and no meeting link', async () => {
    fake.confirm.mockRejectedValueOnce(new Error(`no row for ${TOKEN} at ${MEETING}`));
    expect(await confirmGuidelines({ token: TOKEN, version: 'interview-guidelines@1' })).toEqual({ status: 'failed' });
    expect(fake.log).toHaveBeenCalledOnce();
    const logged = JSON.stringify(fake.log.mock.calls);
    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toContain('microsoft');
  });

  it('logs nothing when it works: the page, the tick and the call link leave no line', async () => {
    fake.open.mockResolvedValueOnce(page);
    fake.confirm.mockResolvedValueOnce({ ...page, guidelinesVersion: 'interview-guidelines@1', meetingUrl: MEETING });
    await loadJoin(TOKEN);
    await confirmGuidelines({ token: TOKEN, version: 'interview-guidelines@1' });
    expect(fake.log).not.toHaveBeenCalled();
  });
});
