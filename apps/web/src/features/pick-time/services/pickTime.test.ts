import type { PickPage } from '@credalent/interviews';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPick } from './loadPick.ts';
import { pickTime } from './pickTime.ts';

// AIV-P1-312: the candidate's page and its button. The link, the checks and the booking are proven against PostgreSQL in
// tests/integration/src/time-offers.test.ts. Synthetic cast (personas.md).
const TOKEN = 'synthetic-pick-token-for-tests-only-0000000';
const WED = '2099-12-09T06:00:00.000Z';
const page: PickPage = {
  jobTitle: 'Senior AI Engineer',
  round: 1,
  roundName: null,
  timeZone: 'Europe/London',
  times: [{ at: new Date(WED), gone: true }],
};
const picked = {
  offerId: '0190d4a2-0000-7000-9000-0000000000f1',
  interview: {
    id: '0190d4a2-0000-7000-9000-000000000060',
    interviewerUserId: 'u-lina',
    round: 1,
    roundName: null,
    scheduledAt: new Date(WED),
    timesMoved: 0,
  },
  at: new Date(WED),
  offeredBy: 'u-ayesha',
  jobTitle: 'Senior AI Engineer',
};
const fake = vi.hoisted(() => ({
  outbound: true,
  recruits: true,
  address: '203.0.113.1',
  open: vi.fn(),
  pick: vi.fn(),
  queueMemberEmail: vi.fn(async (..._call: unknown[]) => true),
  calendarFile: vi.fn(),
  log: vi.fn(),
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': fake.address }) }));
vi.mock('@/server/interviews', () => ({ getTimePicks: () => ({ openPick: fake.open, pickTime: fake.pick }) }));
vi.mock('@/features/interviews', () => ({ queueCalendarFile: fake.calendarFile }));
vi.mock('@/server/auth', () => ({
  getIdentity: () => ({
    getUser: async (id: string) =>
      id === 'u-ayesha'
        ? { displayName: 'Ayesha Perera', email: 'ayesha.perera@example.com' }
        : { displayName: 'Lina Interviewer', email: 'lina.interviewer@example.com' },
  }),
}));
vi.mock('@/server/notifications', () => ({
  getNotifications: () =>
    fake.outbound
      ? { origin: 'https://credalent.example', notifications: { queueMemberEmail: fake.queueMemberEmail } }
      : null,
}));
vi.mock('@credalent/workspaces/composition', () => ({
  workspaceNameAsSystem: async () => 'Meridian Talent',
  recruitsAsSystem: async () => fake.recruits,
}));
vi.mock('@credalent/observability', () => ({ log: { info: fake.log, error: fake.log } }));
vi.mock('next/navigation', () => ({ unstable_rethrow: () => {} }));

let caller = 0;
beforeEach(() => {
  vi.clearAllMocks();
  fake.outbound = true;
  fake.recruits = true;
  fake.address = `203.0.113.${++caller}`;
});

describe('loadPick', () => {
  it('opens the page with ISO times, and a closed link as `gone`', async () => {
    fake.open.mockResolvedValueOnce(page).mockResolvedValueOnce(null);
    expect(await loadPick(TOKEN)).toEqual({
      status: 'open',
      page: { ...page, minutes: 45, times: [{ at: WED, gone: true }] },
    });
    expect(await loadPick(TOKEN)).toEqual({ status: 'gone' });
    expect(fake.pick).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: pickAllowed always true -> this test failed (the 31st reached the database)
  it('one address gets 30 views and bookings a minute, together', async () => {
    fake.open.mockResolvedValue(null);
    for (let i = 0; i < 30; i++) await loadPick(TOKEN);
    expect(await loadPick(TOKEN)).toEqual({ status: 'limited' });
    expect(await pickTime({ token: TOKEN, at: WED })).toEqual({ status: 'limited' });
    expect(fake.open).toHaveBeenCalledTimes(30);
    expect(fake.pick).not.toHaveBeenCalled();
  });
});

describe('pickTime', () => {
  it('answers booked, taken with the page as it is now, and gone for any closed link or malformed input', async () => {
    fake.pick
      .mockResolvedValueOnce({ status: 'booked', at: new Date(WED) })
      .mockResolvedValueOnce({ status: 'taken', page })
      .mockResolvedValueOnce(null);
    expect(await pickTime({ token: TOKEN, at: WED })).toEqual({ status: 'booked', at: WED });
    expect(await pickTime({ token: TOKEN, at: WED })).toMatchObject({
      status: 'taken',
      page: { times: [{ gone: true }] },
    });
    expect(await pickTime({ token: TOKEN, at: WED })).toEqual({ status: 'gone' });
    for (const input of [null, {}, { token: TOKEN, at: 'soon' }, { token: TOKEN, at: WED, interviewId: 'x' }])
      expect(await pickTime(input)).toEqual({ status: 'gone' });
    expect(fake.pick).toHaveBeenCalledTimes(3);
  });

  it('a booking sends the interviewer the calendar file and tells the recruiter who offered, never the candidate', async () => {
    fake.pick.mockImplementationOnce(
      async (_token: string, at: Date, alongside: (scope: object, p: typeof picked) => Promise<void>) => {
        await alongside({ tx: {}, workspaceId: 'w1' }, picked);
        return { status: 'booked', at };
      },
    );
    expect((await pickTime({ token: TOKEN, at: WED })).status).toBe('booked');
    expect(fake.calendarFile).toHaveBeenCalledExactlyOnceWith(
      { tx: {}, workspaceId: 'w1' },
      {
        interview: picked.interview,
        jobTitle: 'Senior AI Engineer',
        sender: {
          name: 'Ayesha Perera',
          shortName: 'Ayesha',
          email: 'ayesha.perera@example.com',
          workspace: 'Meridian Talent',
        },
      },
    );
    expect(fake.queueMemberEmail).toHaveBeenCalledOnce();
    expect(fake.queueMemberEmail.mock.calls[0]?.[2]).toMatchObject({
      template: 'interview-time-picked',
      to: 'ayesha.perera@example.com',
      causedBy: picked.offerId,
      data: { jobTitle: 'Senior AI Engineer', round: 1, scheduledAt: new Date(WED) },
    });
    fake.outbound = false;
    fake.queueMemberEmail.mockClear();
    fake.pick.mockImplementationOnce(
      async (_token: string, at: Date, alongside: (scope: object, p: typeof picked) => Promise<void>) => {
        await alongside({ tx: {}, workspaceId: 'w1' }, picked);
        return { status: 'booked', at };
      },
    );
    expect((await pickTime({ token: TOKEN, at: WED })).status).toBe('booked');
    expect(fake.queueMemberEmail).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped recruitsAsSystem from tellTheTeam -> this test failed (who left was emailed and named)
  it('whoever offered has left or no longer recruits: the booking stands, and they are neither told nor named', async () => {
    fake.recruits = false;
    fake.pick.mockImplementationOnce(
      async (_token: string, at: Date, alongside: (scope: object, p: typeof picked) => Promise<void>) => {
        await alongside({ tx: {}, workspaceId: 'w1' }, picked);
        return { status: 'booked', at };
      },
    );
    expect((await pickTime({ token: TOKEN, at: WED })).status).toBe('booked');
    expect(fake.calendarFile.mock.calls[0]?.[1].sender).toEqual({
      name: 'Credalent',
      shortName: 'Credalent',
      email: null,
      workspace: 'Meridian Talent',
    });
    expect(fake.queueMemberEmail).not.toHaveBeenCalled();
  });

  it('a failure is logged by name only', async () => {
    fake.pick.mockRejectedValueOnce(new Error(`no row for ${TOKEN}`));
    expect(await pickTime({ token: TOKEN, at: WED })).toEqual({ status: 'failed' });
    expect(JSON.stringify(fake.log.mock.calls)).not.toContain(TOKEN);
  });
});
