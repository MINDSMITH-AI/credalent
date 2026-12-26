import { ForbiddenError, type InWorkspace, type WorkspaceContext } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TeamsConnection } from '../domain/teams.ts';
import { createTeamsVault } from '../infrastructure/teamsVault.ts';
import { teamsUseCases, type Microsoft } from './teams.ts';

// AIV-P1-198: who may finish a connect that someone started. The store and Microsoft are fakes; the stored row, the audit
// order and row-level security are proven on PostgreSQL (tests/integration/src/teams-connection.test.ts).
const W1 = '0190d4a2-0000-7000-8000-000000000001';
const W2 = '0190d4a2-0000-7000-8000-000000000002';
const AYESHA = '0190d4a2-0000-7000-8000-0000000000a1';
const ZAID = '0190d4a2-0000-7000-8000-0000000000a2';
let now = new Date('2026-12-26T08:00:00.000Z');
const saved: TeamsConnection[] = [];
const allowed: string[] = [];
const vault = createTeamsVault(Buffer.alloc(32, 7).toString('base64'));
const notUsed = async (): Promise<never> => {
  throw new Error('not used');
};
const exchange = vi.fn<Microsoft['exchange']>(async () => ({
  tenantId: W1,
  objectId: W2,
  accessToken: 'a',
  refreshToken: 'refresh-token-value',
}));
const api: Microsoft = {
  adminConsentUrl: (state) => `https://login.microsoftonline.example/adminconsent?state=${state}`,
  authorizeUrl: ({ state }) => `https://login.microsoftonline.example/?state=${state}`,
  exchange,
  organisation: async () => 'Meridian Talent',
  refresh: notUsed,
  createEvent: notUsed,
};
const build = (microsoft?: { api: Microsoft; vault: typeof vault }) =>
  teamsUseCases({
    authorize: async (ctx, action) => {
      const roles = action === 'workspace.settings' ? ['admin'] : ['admin', 'recruiter'];
      if (!roles.includes(ctx.role)) throw new ForbiddenError();
    },
    now: () => now,
    teamsFor: () => ({
      find: async () => null,
      inTenant: notUsed,
      save: async (row) => void saved.push(row),
      renew: notUsed,
      remove: notUsed,
    }),
    microsoft,
    checkSchedule: notUsed,
    getInterview: notUsed,
    jobTitle: notUsed,
    subject: notUsed,
    minutes: 45,
    allowTranscripts: async (_ctx, tenantId) => void allowed.push(tenantId),
    audit: async () => {},
  });
const teams = build({ api, vault });
const as = (userId: string, workspaceId = W1, role = 'recruiter') => {
  const ctx = { userId, workspaceId, role, tx: {} } as WorkspaceContext;
  const inWorkspace: InWorkspace = (work) => work(ctx);
  return { ctx, inWorkspace };
};
const begin = async () => {
  const started = await teams.startTeamsConnect(as(AYESHA).ctx);
  if (!started) throw new Error('not started');
  return { state: new URL(started.url).searchParams.get('state') ?? '', verifier: started.verifier };
};

beforeEach(() => {
  now = new Date('2026-12-26T08:00:00.000Z');
  saved.length = 0;
  allowed.length = 0;
  vi.clearAllMocks();
});

describe('Scenario: Connect Microsoft Teams: only who started it finishes it', () => {
  it('the same member, workspace and browser: connected, and the token stored sealed', async () => {
    expect(await teams.finishTeamsConnect(as(AYESHA).inWorkspace, { ...(await begin()), code: 'c' })).toBe('connected');
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ workspaceId: W1, userId: AYESHA, organisation: 'Meridian Talent' });
    expect(vault.open(saved[0]?.sealedRefreshToken ?? '')).toBe('refresh-token-value');
  });

  // SAFETY: mutation check: dropped `state.userId === ctx.userId` -> "another member" failed (Zaid was connected)
  it.each([
    ['another member', as(ZAID), {}],
    ['another workspace', as(AYESHA, W2), {}],
    ['another browser, or the same one a second time', as(AYESHA), { verifier: 'other' }],
    ['a state this app did not sign', as(AYESHA), { state: 'x.y' }],
  ])('%s: expired, Microsoft is not asked and nothing is stored', async (_who, { inWorkspace }, over) => {
    expect(await teams.finishTeamsConnect(inWorkspace, { ...(await begin()), code: 'c', ...over })).toBe('expired');
    expect(exchange).not.toHaveBeenCalled();
    expect(saved).toEqual([]);
  });

  it('after ten minutes it starts over', async () => {
    const started = await begin();
    now = new Date(now.getTime() + 10 * 60_000);
    expect(await teams.finishTeamsConnect(as(AYESHA).inWorkspace, { ...started, code: 'c' })).toBe('expired');
  });

  it("Scenario: The customer's admin has not consented: said so, and nothing is stored", async () => {
    const { inWorkspace } = as(AYESHA);
    const refused = { error: 'access_denied', description: 'AADSTS90094: Admin consent is required.' };
    expect(await teams.finishTeamsConnect(inWorkspace, { ...(await begin()), ...refused })).toBe('admin_consent');
    exchange.mockResolvedValueOnce('admin_consent');
    expect(await teams.finishTeamsConnect(inWorkspace, { ...(await begin()), code: 'c' })).toBe('admin_consent');
    expect(saved).toEqual([]);
  });

  it('an interviewer can neither start nor finish (403)', async () => {
    const rami = as(ZAID, W1, 'interviewer');
    await expect(teams.startTeamsConnect(rami.ctx)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(teams.finishTeamsConnect(rami.inWorkspace, { ...(await begin()), code: 'c' })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });
});

const askAdmin = async (of = as(AYESHA, W1, 'admin')) => {
  const started = await teams.startTranscriptConsent(of.ctx);
  if (!started) throw new Error('not started');
  return { state: new URL(started.url).searchParams.get('state') ?? '', verifier: started.verifier };
};

describe('Scenario: Allow Teams transcripts once (AIV-P2-100)', () => {
  it('the admin who asked comes back with the tenant, which is stored', async () => {
    const answer = { ...(await askAdmin()), tenantId: W2 };
    expect(await teams.finishTranscriptConsent(as(AYESHA, W1, 'admin').ctx, answer)).toBe('allowed');
    expect(allowed).toEqual([W2]);
  });

  it('a refusal at Microsoft, another admin, or a state for a connection stores nothing', async () => {
    const { ctx } = as(AYESHA, W1, 'admin');
    expect(await teams.finishTranscriptConsent(ctx, { ...(await askAdmin()), error: 'access_denied' })).toBe('refused');
    expect(
      await teams.finishTranscriptConsent(as(ZAID, W1, 'admin').ctx, { ...(await askAdmin()), tenantId: W2 }),
    ).toBe('expired');
    expect(await teams.finishTranscriptConsent(ctx, { ...(await begin()), tenantId: W2 })).toBe('expired');
    expect(allowed).toEqual([]);
  });

  it('Zaid Recruiter, who is not an admin, can neither start nor finish (403)', async () => {
    const zaid = as(ZAID).ctx;
    await expect(teams.startTranscriptConsent(zaid)).rejects.toBeInstanceOf(ForbiddenError);
    const answer = { ...(await askAdmin()), tenantId: W2 };
    await expect(teams.finishTranscriptConsent(zaid, answer)).rejects.toBeInstanceOf(ForbiddenError);
    expect(allowed).toEqual([]);
  });
});

describe('without the app registration', () => {
  it('nothing is available, started or created, and Microsoft is never asked', async () => {
    const off = build();
    const { ctx, inWorkspace } = as(AYESHA);
    expect(off.available).toBe(false);
    expect(await off.startTeamsConnect(ctx)).toBeNull();
    expect(await off.startTranscriptConsent(as(AYESHA, W1, 'admin').ctx)).toBeNull();
    expect(await off.getTeamsConnection(ctx)).toBeNull();
    const slot = { interviewId: W2, scheduledAt: now, interviewerUserId: AYESHA };
    expect(await off.createTeamsMeeting(inWorkspace, slot)).toEqual({});
  });
});
