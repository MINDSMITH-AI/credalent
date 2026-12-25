import type { Tx } from '@credalent/db';
import { ForbiddenError, type WorkspaceContext } from '@credalent/workspaces';
import { describe, expect, it, vi } from 'vitest';
import { GUIDELINES_VERSION, type CandidateLink } from '../domain/candidateLink.ts';
import type { Interview } from '../domain/interview.ts';
import { joinUseCases, linkUseCases, type JoinPorts, type LinkPorts, type LinkStore } from './candidateLinks.ts';
import { CONSENT_VERSION, type ConsentRow } from '../domain/consent.ts';
import type { ConsentStore } from './consent.ts';
import type { InterviewStore } from './interviews.ts';

// AIV-P1-199 over faked ports: the open window, what the page holds before and after the tick, and the issue. The
// database scenarios (RLS, the lookup's role, audit order) are in tests/integration/src/interview-join.test.ts.
// Synthetic cast and opaque ids only.
const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const NOW = new Date('2026-12-08T09:55:00.000Z'); // 13:55 in Dubai
const AT = new Date('2026-12-08T10:00:00.000Z'); // 14:00 in Dubai
const TOKEN = 'a'.repeat(43);
const MEETING = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';
const ctx = { workspaceId: 'w1', userId: id(1), role: 'recruiter', tx: {} } as unknown as WorkspaceContext;

const interview = (over: Partial<Interview> = {}): Interview => ({
  id: id(60),
  workspaceId: 'w1',
  applicationId: id(20),
  jobId: id(10),
  candidateId: id(30),
  round: 1,
  roundName: null,
  roundFormat: null,
  interviewerUserId: id(2),
  scheduledAt: AT,
  status: 'scheduled',
  rubricVersionId: id(50),
  competencyIds: [],
  meetingUrl: MEETING,
  timesMoved: 0,
  createdBy: id(1),
  createdAt: NOW,
  ...over,
});
const link = (over: Partial<CandidateLink> = {}): CandidateLink => ({
  id: id(70),
  workspaceId: 'w1',
  interviewId: id(60),
  applicationId: id(20),
  round: 1,
  tokenHash: 'hash',
  createdAt: NOW,
  expiresAt: new Date(AT.getTime() + 2 * 3_600_000),
  revokedAt: null,
  guidelinesReadAt: null,
  guidelinesVersion: null,
  ...over,
});

function joinSetup(row: CandidateLink | null = link(), booked = interview(), at = NOW, answered: ConsentRow[] = []) {
  const order: string[] = [];
  let stored = row;
  const links: LinkStore = {
    issue: vi.fn(),
    openFor: vi.fn(async () => []),
    findByHash: vi.fn(async () => stored),
    markSeen: vi.fn(),
    seenAt: vi.fn(),
    markRead: vi.fn(async (_w, _id, readAt, version) => {
      if (!stored || stored.guidelinesReadAt) return false;
      stored = { ...stored, guidelinesReadAt: readAt, guidelinesVersion: version };
      order.push('store');
      return true;
    }),
  };
  const rows = [...answered];
  const consents: ConsentStore = {
    append: vi.fn(async (entry) => void (rows.push(entry), order.push('store'))),
    forInterviews: async () => rows,
  };
  const ports: JoinPorts = {
    storeFor: () => ({ find: async () => booked }) as unknown as InterviewStore,
    linksFor: () => links,
    consentsFor: () => consents,
    newId: () => id(80 + rows.length),
    now: () => at,
    hash: () => 'hash',
    findWorkspace: vi.fn(async () => 'w1'),
    inWorkspace: (_w, work) => work({} as Tx),
    workspaceActive: async () => true,
    timeZone: async () => 'Europe/London',
    readJob: vi.fn(async () => ({ title: 'Senior AI Engineer', resource: { jobId: id(10), clientId: null } })),
    auditGuidelinesRead: vi.fn(async () => void order.push('audit')),
    auditConsentRecorded: vi.fn(async () => void order.push('audit')),
  };
  return { join: joinUseCases(ports), ports, links, consents, rows, order };
}

describe('openJoin', () => {
  // SAFETY: mutation check: pageOf sent the meeting link before the tick -> this test failed
  it('shows the job, round, time and tool, and holds no meeting link before the tick', async () => {
    const { join, ports } = joinSetup();
    const page = await join.openJoin(TOKEN);
    expect(page).toEqual({
      jobTitle: 'Senior AI Engineer',
      round: 1,
      roundName: null,
      scheduledAt: AT,
      timeZone: 'Europe/London',
      guidelinesVersion: null,
      meetingTool: 'teams',
      meetingUrl: null,
      consent: null,
      started: false,
    });
    // The response holds no trace of the link, whatever its shape.
    expect(JSON.stringify(page)).not.toContain('microsoft');
    expect(ports.auditGuidelinesRead).not.toHaveBeenCalled();
  });

  it('holds the meeting link only once the guidelines are ticked', async () => {
    const { join } = joinSetup(link({ guidelinesReadAt: NOW, guidelinesVersion: GUIDELINES_VERSION }));
    expect(await join.openJoin(TOKEN)).toMatchObject({ guidelinesVersion: GUIDELINES_VERSION, meetingUrl: MEETING });
  });

  it('has no tool and no link when the interview has no meeting link', async () => {
    const { join } = joinSetup(link(), interview({ meetingUrl: null }));
    expect(await join.openJoin(TOKEN)).toMatchObject({ meetingTool: null, meetingUrl: null });
  });

  // SAFETY: mutation check: openLink accepted an expired link -> the 'more than 2 hours after' and 'expired' cases failed
  it.each([
    ['unknown', null, interview(), NOW],
    ['more than 2 hours after the scheduled time', link(), interview(), new Date(AT.getTime() + 2 * 3_600_000)],
    ['revoked', link({ revokedAt: NOW }), interview(), NOW],
    ['of a cancelled interview', link(), interview({ status: 'cancelled' }), NOW],
    ['of an interview whose scorecard was submitted', link(), interview({ status: 'completed' }), NOW],
    ['of an interview with no time', link(), interview({ scheduledAt: null, status: 'to_schedule' }), NOW],
  ])('answers null for a link that is %s', async (_state, row, booked, at) => {
    const { join, ports } = joinSetup(row, booked, at);
    expect(await join.openJoin(TOKEN)).toBeNull();
    expect(ports.readJob).not.toHaveBeenCalled();
  });

  it('answers null for a token that is not 43 URL-safe characters, before any lookup', async () => {
    const { join, ports } = joinSetup();
    expect(await join.openJoin('short')).toBeNull();
    expect(ports.findWorkspace).not.toHaveBeenCalled();
  });

  it('answers null for a link of a workspace that is suspended', async () => {
    const { ports } = joinSetup();
    const paused = joinUseCases({ ...ports, workspaceActive: async () => false });
    expect(await paused.openJoin(TOKEN)).toBeNull();
  });

  it('answers null for a link no workspace owns', async () => {
    const { ports } = joinSetup();
    const none = joinUseCases({ ...ports, findWorkspace: async () => null });
    expect(await none.openJoin(TOKEN)).toBeNull();
  });
});

const YES = { transcription: true, challenges: true, extraTime: true };
const answered = (minute: number, over: Partial<ConsentRow> = {}): ConsentRow => ({
  id: id(90 + minute),
  workspaceId: 'w1',
  interviewId: id(60),
  transcription: true,
  challenges: false,
  extraTime: false,
  wordingVersion: CONSENT_VERSION,
  answeredAt: new Date(AT.getTime() + minute * 60_000),
  ...over,
});

describe('recordConsent (AIV-P1-200)', () => {
  it('stores one row with the time and the wording, audits it last, and shows it on the page', async () => {
    const { join, rows, ports, order } = joinSetup();
    const { page, taken } = (await join.recordConsent(TOKEN, CONSENT_VERSION, YES)) ?? {};
    expect(taken).toBe(true);
    expect(rows).toEqual([
      { id: id(80), workspaceId: 'w1', interviewId: id(60), ...YES, wordingVersion: CONSENT_VERSION, answeredAt: NOW },
    ]);
    expect(page).toMatchObject({ consent: { ...YES, wordingVersion: CONSENT_VERSION }, started: false });
    expect(ports.auditConsentRecorded).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      interviewId: id(60),
      candidateId: id(30),
      version: CONSENT_VERSION,
    });
    // SAFETY: mutation check: put the answers back in the audit entry -> this test failed (D1: the append-only copy holds no answers)
    expect(JSON.stringify(vi.mocked(ports.auditConsentRecorded).mock.calls)).not.toContain('transcription');
    expect(order).toEqual(['store', 'audit']);
  });

  it('"No, notes only" is an answer of its own, and joining is the same with it', async () => {
    const { join, rows } = joinSetup(link({ guidelinesReadAt: NOW, guidelinesVersion: GUIDELINES_VERSION }));
    const saved = await join.recordConsent(TOKEN, CONSENT_VERSION, {
      transcription: false,
      challenges: false,
      extraTime: false,
    });
    expect(rows).toHaveLength(1);
    expect(saved?.page).toMatchObject({ consent: { transcription: false }, meetingUrl: MEETING });
  });

  it('a repeat of the answer in force stores and audits nothing', async () => {
    const { join, rows, ports } = joinSetup();
    await join.recordConsent(TOKEN, CONSENT_VERSION, YES);
    await join.recordConsent(TOKEN, CONSENT_VERSION, YES);
    expect(rows).toHaveLength(1);
    expect(ports.auditConsentRecorded).toHaveBeenCalledOnce();
  });

  it('a changed answer before the call is a new row: the latest is in force', async () => {
    const { join, rows } = joinSetup(link(), interview(), NOW, [answered(-10, { transcription: true })]);
    const saved = await join.recordConsent(TOKEN, CONSENT_VERSION, { ...YES, transcription: false });
    expect(rows).toHaveLength(2);
    expect(saved?.page.consent?.transcription).toBe(false);
  });

  it('once the call has started only "stop transcription" is taken, keeping the other answers', async () => {
    const at = new Date(AT.getTime() + 20 * 60_000);
    const agreed = answered(-5, { challenges: true, extraTime: true });
    const { join, rows } = joinSetup(link(), interview(), at, [agreed]);
    expect(await join.recordConsent(TOKEN, CONSENT_VERSION, { ...YES, challenges: false })).toMatchObject({
      page: { started: true, consent: { transcription: true, challenges: true } },
      taken: false,
    });
    expect(rows).toHaveLength(1);
    const { page, taken } =
      (await join.recordConsent(TOKEN, CONSENT_VERSION, {
        transcription: false,
        challenges: false,
        extraTime: false,
      })) ?? {};
    expect(taken).toBe(true);
    expect(rows.at(-1)).toMatchObject({ transcription: false, challenges: true, extraTime: true, answeredAt: at });
    expect(page?.consent).toMatchObject({ transcription: false, challenges: true });
  });

  it('after the start, a first "yes" is not taken: nothing was agreed at its start', async () => {
    const { join, rows } = joinSetup(link(), interview(), new Date(AT.getTime() + 60_000));
    expect(await join.recordConsent(TOKEN, CONSENT_VERSION, YES)).toMatchObject({ taken: false });
    expect(rows).toHaveLength(0);
  });

  it.each([
    ['unknown', null, interview(), NOW],
    ['expired', link(), interview(), new Date(AT.getTime() + 2 * 3_600_000)],
    ['revoked', link({ revokedAt: NOW }), interview(), NOW],
    ['of a cancelled interview', link(), interview({ status: 'cancelled' }), NOW],
  ])('a link that is %s records nothing', async (_state, row, booked, at) => {
    const { join, rows, ports } = joinSetup(row, booked, at);
    expect(await join.recordConsent(TOKEN, CONSENT_VERSION, YES)).toBeNull();
    expect(rows).toHaveLength(0);
    expect(ports.auditConsentRecorded).not.toHaveBeenCalled();
  });

  it('refuses another wording version or anything but three booleans, storing nothing', async () => {
    const { join, rows } = joinSetup();
    expect(await join.recordConsent(TOKEN, 'interview-consent@0', YES)).toBeNull();
    expect(await join.recordConsent(TOKEN, CONSENT_VERSION, { transcription: true })).toBeNull();
    expect(await join.recordConsent(TOKEN, CONSENT_VERSION, { ...YES, reason: 'x' })).toBeNull();
    expect(rows).toHaveLength(0);
  });
});

describe('confirmGuidelines', () => {
  it('stores the tick once, audits it last, and then holds the meeting link', async () => {
    const { join, links, ports, order } = joinSetup();
    const page = await join.confirmGuidelines(TOKEN, GUIDELINES_VERSION);
    expect(page).toMatchObject({ guidelinesVersion: GUIDELINES_VERSION, meetingUrl: MEETING });
    expect(links.markRead).toHaveBeenCalledExactlyOnceWith('w1', id(70), NOW, GUIDELINES_VERSION);
    expect(ports.auditGuidelinesRead).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      interviewId: id(60),
      candidateId: id(30),
      version: GUIDELINES_VERSION,
    });
    expect(order).toEqual(['store', 'audit']);
  });

  it('a repeated tick stores and audits nothing more, and answers the page as it stands', async () => {
    const { join, ports } = joinSetup();
    await join.confirmGuidelines(TOKEN, GUIDELINES_VERSION);
    const again = await join.confirmGuidelines(TOKEN, GUIDELINES_VERSION);
    expect(again).toMatchObject({ guidelinesVersion: GUIDELINES_VERSION, meetingUrl: MEETING });
    expect(ports.auditGuidelinesRead).toHaveBeenCalledOnce();
  });

  it.each([
    ['unknown', null, interview(), NOW],
    ['expired', link(), interview(), new Date(AT.getTime() + 2 * 3_600_000)],
    ['revoked', link({ revokedAt: NOW }), interview(), NOW],
    ['of a submitted interview', link(), interview({ status: 'completed' }), NOW],
  ])('a link that is %s stores and audits nothing', async (_state, row, booked, at) => {
    const { join, links, ports } = joinSetup(row, booked, at);
    expect(await join.confirmGuidelines(TOKEN, GUIDELINES_VERSION)).toBeNull();
    expect(links.markRead).not.toHaveBeenCalled();
    expect(ports.auditGuidelinesRead).not.toHaveBeenCalled();
  });

  it('refuses a wording version that is not the current one, storing nothing', async () => {
    const { join, links } = joinSetup();
    expect(await join.confirmGuidelines(TOKEN, 'interview-guidelines@0')).toBeNull();
    expect(links.markRead).not.toHaveBeenCalled();
  });
});

describe('issueCandidateLink', () => {
  function issueSetup(booked = interview(), authorize: LinkPorts['authorize'] = async () => undefined) {
    const issue = vi.fn<LinkStore['issue']>(async () => false);
    const ports: LinkPorts = {
      storeFor: () => ({ find: async () => booked }) as unknown as InterviewStore,
      linksFor: () => ({
        issue,
        openFor: vi.fn(async () => []),
        findByHash: vi.fn(),
        markRead: vi.fn(),
        markSeen: vi.fn(),
        seenAt: vi.fn(),
      }),
      authorize: vi.fn(authorize),
      jobResource: async () => ({ jobId: id(10), clientId: null }),
      jobOpen: async () => undefined,
      newId: () => id(71),
      newToken: () => ({ token: TOKEN, hash: 'f'.repeat(64) }),
      now: () => NOW,
    };
    return { issueLink: linkUseCases(ports).issueCandidateLink, ports, issue };
  }

  it('stores only the hash, opens now and closes 2 hours after the scheduled time', async () => {
    const { issueLink, ports, issue } = issueSetup();
    const issued = await issueLink(ctx, id(60));
    expect(issued).toEqual({ token: TOKEN, expiresAt: new Date('2026-12-08T12:00:00.000Z'), replaced: false });
    expect(ports.authorize).toHaveBeenCalledWith(ctx, 'interview.schedule', { jobId: id(10), clientId: null });
    const [stored] = issue.mock.calls[0] ?? [];
    expect(stored).toMatchObject({ tokenHash: 'f'.repeat(64), createdAt: NOW, interviewId: id(60) });
    expect(JSON.stringify(stored)).not.toContain(TOKEN);
  });

  // SAFETY: mutation check: ignored the null answer of the locked re-check (no throw) -> this test failed
  it('is refused as not_schedulable when the locked row is no longer scheduled at the time that was read', async () => {
    const { issueLink, issue } = issueSetup();
    issue.mockResolvedValueOnce(null);
    await expect(issueLink(ctx, id(60))).rejects.toMatchObject({ code: 'not_schedulable' });
    expect(issue.mock.calls[0]?.[2]).toEqual(new Date('2026-12-08T10:00:00.000Z'));
  });

  it('says whether it replaced a link that was still open', async () => {
    const { issueLink, issue } = issueSetup();
    issue.mockResolvedValueOnce(true);
    expect(await issueLink(ctx, id(60))).toMatchObject({ replaced: true });
  });

  it('is refused for who may not schedule it, writing nothing', async () => {
    const { issueLink, issue } = issueSetup(interview(), async () => {
      throw new ForbiddenError();
    });
    await expect(issueLink(ctx, id(60))).rejects.toBeInstanceOf(ForbiddenError);
    expect(issue).not.toHaveBeenCalled();
  });

  it.each([
    ['no time yet', interview({ scheduledAt: null, status: 'to_schedule' })],
    ['a time that has passed', interview({ scheduledAt: new Date(NOW.getTime() - 1) })],
    ['a cancelled interview', interview({ status: 'cancelled' })],
  ])('is refused for %s, writing nothing', async (_what, booked) => {
    const { issueLink, issue } = issueSetup(booked);
    await expect(issueLink(ctx, id(60))).rejects.toMatchObject({ code: 'not_schedulable' });
    expect(issue).not.toHaveBeenCalled();
  });
});

function listSetup(authorize: LinkPorts['authorize'] = async () => undefined, role = 'recruiter') {
  const openFor = vi.fn<LinkStore['openFor']>(async (_w, ids) => ids);
  const ports: LinkPorts = {
    storeFor: () =>
      ({
        find: async (_w: string, interviewId: string) =>
          interviewId === id(99) ? null : interview({ id: interviewId }),
      }) as unknown as InterviewStore,
    linksFor: () => ({
      issue: vi.fn(),
      openFor,
      findByHash: vi.fn(),
      markRead: vi.fn(),
      markSeen: vi.fn(),
      seenAt: vi.fn(),
    }),
    authorize: vi.fn(authorize),
    jobResource: async () => ({ jobId: id(10), clientId: null }),
    jobOpen: async () => undefined,
    newId: () => id(71),
    newToken: () => ({ token: TOKEN, hash: 'f'.repeat(64) }),
    now: () => NOW,
  };
  return { list: linkUseCases(ports).listOpenLinks, openFor, c: { ...ctx, role } as WorkspaceContext };
}

describe('listOpenLinks (AIV-P1-307)', () => {
  it('asks the store only about interviews the member may schedule, at the clock', async () => {
    const { list, openFor, c } = listSetup();
    expect(await list(c, [id(60), id(60), id(99)])).toEqual([id(60)]);
    expect(openFor).toHaveBeenCalledExactlyOnceWith('w1', [id(60)], NOW);
  });

  // SAFETY: mutation check: skipped the schedule check -> this test failed (a hiring owner's list held the interview)
  it('lists nothing for who may not schedule, and asks the store nothing', async () => {
    const { list, openFor, c } = listSetup(async () => {
      throw new ForbiddenError();
    }, 'hiring_owner');
    expect(await list(c, [id(60)])).toEqual([]);
    expect(openFor).toHaveBeenCalledExactlyOnceWith('w1', [], NOW);
  });
});
