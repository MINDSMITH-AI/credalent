import { InterviewError } from '@credalent/interviews';
import { ForbiddenError } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { previewTimeOffer, sendTimeOffer, withdrawTimeOffer } from './timeOffer.ts';

// AIV-P1-312: the recruiter's preview and send of interview times. The modules are replaced: the offer, its link and its
// audit are proven against PostgreSQL in tests/integration/src/time-offers.test.ts. Synthetic cast (personas.md).
const INTERVIEW = '0190d4a2-0000-7000-9000-000000000060';
const LINA = '0190d4a2-0000-7000-8000-0000000011aa';
const TUE = '2099-12-08T10:00:00.000Z';
const WED = '2099-12-09T06:00:00.000Z';
const TOKEN = 'synthetic-pick-token-for-tests-only-0000000';
const OFFER = '0190d4a2-0000-7000-9000-0000000000f1';
const times = { interviewId: INTERVIEW, interviewerUserId: LINA, times: [TUE, WED] };
const input = { ...times, offerId: OFFER };
const fake = vi.hoisted(() => ({
  outbound: true,
  replaced: null as string | null,
  emails: ['huda.almansoori@example.com'],
  check: vi.fn(),
  offer: vi.fn(),
  withdraw: vi.fn(),
  queueEmail: vi.fn(),
  cancel: vi.fn(),
  log: vi.fn(),
}));
vi.mock('@/server/workspace', () => ({
  workspaceAction:
    (
      _action: string,
      handler: (ctx: object, value: unknown) => unknown,
      { input: schema }: { input: { parse(v: unknown): unknown } },
    ) =>
    (raw: unknown) =>
      handler({ tx: {}, workspaceId: 'w1', userId: 'u-ayesha', role: 'recruiter' }, schema.parse(raw)),
}));
vi.mock('@/server/interviews', () => ({
  getInterviews: () => ({
    getInterview: async () => ({ id: INTERVIEW, jobId: 'j-ai', candidateId: 'c-huda', round: 1, roundName: null }),
    checkTimes: fake.check,
    offerTimes: fake.offer,
    withdrawTimes: fake.withdraw,
  }),
}));
vi.mock('@/server/jobs', () => ({ getJobs: () => ({ getJob: async () => ({ title: 'Senior AI Engineer' }) }) }));
vi.mock('@/server/people', () => ({
  getCandidates: () => ({
    getPerson: async () => ({ displayName: 'Huda Al Mansoori' }),
    contactEmails: async () => fake.emails,
  }),
}));
vi.mock('@/server/notifications', () => ({
  getNotifications: () =>
    fake.outbound
      ? {
          origin: 'https://credalent.example',
          notifications: {
            queueEmail: fake.queueEmail,
            cancelQueued: fake.cancel,
            deleteUrl: () => 'https://credalent.example/l/delete/tok',
          },
        }
      : null,
  senderFor: async () => ({ name: 'Ayesha Perera' }),
}));
vi.mock('@credalent/observability', () => ({ log: { info: fake.log, error: fake.log } }));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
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
  fake.outbound = true;
  fake.replaced = null;
  fake.emails = ['huda.almansoori@example.com'];
  fake.check.mockResolvedValue({ status: 'ready', expiresAt: new Date(WED) });
  fake.offer.mockImplementation(
    async (_ctx: unknown, { times: at }: { times: Date[] }, alongside?: (offered: object) => Promise<void>) => {
      const offered = { offerId: OFFER, times: at, token: TOKEN, expiresAt: new Date(WED), replacedId: fake.replaced };
      await alongside?.(offered);
      return { status: 'offered', ...offered };
    },
  );
});

describe('Scenario: Nothing is sent before I confirm', () => {
  // SAFETY: mutation check: the preview called offerTimes -> this test failed
  it('the preview checks every time, says how the link goes out, and offers and queues nothing', async () => {
    const one = await previewTimeOffer(times);
    const two = await previewTimeOffer(times);
    expect(one).toMatchObject({ status: 'ready', linkReason: null, expiresAt: WED });
    // Each preview is an offer of its own.
    expect('offerId' in one && 'offerId' in two && one.offerId !== two.offerId).toBe(true);
    expect(fake.offer).not.toHaveBeenCalled();
    expect(fake.queueEmail).not.toHaveBeenCalled();
  });

  it('names the offered time that clashes, in the preview and again in the send', async () => {
    fake.check.mockResolvedValueOnce({ status: 'clash', at: new Date(WED), clashAt: new Date(WED) });
    expect(await previewTimeOffer(times)).toEqual({ status: 'clash', at: WED, clashAt: WED });
    fake.offer.mockResolvedValueOnce({ status: 'clash', at: new Date(WED), clashAt: new Date(WED) });
    expect(await sendTimeOffer(input)).toEqual({ status: 'clash', at: WED, clashAt: WED });
  });
});

describe('withdrawTimeOffer (AIV-P1-784)', () => {
  it('stops an email that has not left, and says what happened', async () => {
    fake.withdraw.mockImplementation(async (_ctx: object, _id: string, alongside: (offerId: string) => Promise<void>) =>
      alongside(OFFER),
    );
    expect(await withdrawTimeOffer({ interviewId: INTERVIEW })).toBe('withdrawn');
    expect(fake.cancel).toHaveBeenCalledExactlyOnceWith(expect.anything(), OFFER, 'interview-times');
    expect(fake.queueEmail).not.toHaveBeenCalled();
  });

  it('a time chosen meanwhile is "changed"; an unknown failure is "failed"; a refused member gets the 403 page', async () => {
    fake.withdraw.mockRejectedValueOnce(new InterviewError('not_schedulable'));
    expect(await withdrawTimeOffer({ interviewId: INTERVIEW })).toBe('changed');
    fake.withdraw.mockRejectedValueOnce(new Error('down'));
    expect(await withdrawTimeOffer({ interviewId: INTERVIEW })).toBe('failed');
    fake.withdraw.mockRejectedValueOnce(new ForbiddenError());
    await expect(withdrawTimeOffer({ interviewId: INTERVIEW })).rejects.toThrow('403');
    await expect(withdrawTimeOffer({ interviewId: 'x' })).rejects.toThrow('404');
  });
});

describe('sendTimeOffer', () => {
  it('emails the candidate the link, and keeps the link from the browser and the log', async () => {
    expect(await sendTimeOffer(input)).toEqual({ status: 'sent' });
    expect(fake.offer.mock.calls[0]?.[1]).toEqual({
      offerId: OFFER,
      interviewId: INTERVIEW,
      interviewerUserId: LINA,
      times: [new Date(TUE), new Date(WED)],
      channel: 'email',
    });
    expect(fake.queueEmail).toHaveBeenCalledOnce();
    expect(fake.queueEmail.mock.calls[0]?.[1]).toMatchObject({
      template: 'interview-times',
      to: 'huda.almansoori@example.com',
      causedBy: OFFER,
      data: {
        jobTitle: 'Senior AI Engineer',
        firstName: 'Huda',
        times: [new Date(TUE), new Date(WED)],
        link: `https://credalent.example/pick/${TOKEN}`,
      },
    });
    expect(JSON.stringify(fake.log.mock.calls)).not.toMatch(/synthetic-pick-token|Huda/);
  });

  // SAFETY: mutation check: the channel read from the input instead of `delivery` -> this test failed
  it.each([
    ['sending is off here', 'off', () => void (fake.outbound = false)],
    ['the candidate has no email', 'noEmail', () => void (fake.emails = [])],
  ])(
    'Scenario: Email is off or missing: %s: the link is returned once and nothing is queued',
    async (_, reason, set) => {
      set();
      expect(await previewTimeOffer(times)).toMatchObject({ status: 'ready', linkReason: reason });
      expect(await sendTimeOffer(input)).toEqual({ status: 'linked', path: `/pick/${TOKEN}`, reason });
      expect(fake.offer.mock.calls[0]?.[1]).toMatchObject({ channel: 'link' });
      expect(fake.queueEmail).not.toHaveBeenCalled();
      // The browser has no say in it: a channel in the input is refused whole.
      expect(await sendTimeOffer({ ...input, channel: 'email' })).toEqual({ status: 'refused', error: 'failed' });
    },
  );

  it.each([
    ['time_in_past', 'pastTime'],
    ['interviewer_not_on_job', 'notOnJob'],
    ['interviewer_has_draft', 'hasDraft'],
    ['not_schedulable', 'changed'],
    ['not_interviewing', 'notInterviewing'],
  ] as const)('a refusal (%s) is said as %s', async (code, error) => {
    fake.offer.mockRejectedValueOnce(new InterviewError(code));
    expect(await sendTimeOffer(input)).toEqual({ status: 'refused', error });
  });

  it('confirmed twice, the email is on its way; a replaced offer takes back its own, whose link is dead', async () => {
    fake.offer.mockResolvedValueOnce({ status: 'repeated' });
    expect(await sendTimeOffer(input)).toEqual({ status: 'sent' });
    expect(fake.queueEmail).not.toHaveBeenCalled();
    fake.replaced = OFFER;
    await sendTimeOffer(input);
    expect(fake.cancel).not.toHaveBeenCalled();
    fake.replaced = 'an-older-offer';
    await sendTimeOffer(input);
    expect(fake.cancel).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'an-older-offer', 'interview-times');
  });

  it('no time, four times, the same time twice, a hiring owner and an unknown interview', async () => {
    const four = [TUE, WED, '2099-12-10T06:00:00.000Z', '2099-12-11T06:00:00.000Z'];
    for (const [wrong, error] of [
      [[], 'noTime'],
      [four, 'tooMany'],
      [[TUE, TUE], 'sameTime'],
    ] as const) {
      expect(await previewTimeOffer({ ...times, times: wrong })).toEqual({ status: 'refused', error });
      expect(await sendTimeOffer({ ...input, times: wrong })).toEqual({ status: 'refused', error });
    }
    expect(fake.offer).not.toHaveBeenCalled();
    fake.offer.mockRejectedValueOnce(new ForbiddenError());
    await expect(sendTimeOffer(input)).rejects.toThrow('403');
    fake.offer.mockRejectedValueOnce(new InterviewError('interview_not_found'));
    await expect(sendTimeOffer(input)).rejects.toThrow('404');
  });
});
