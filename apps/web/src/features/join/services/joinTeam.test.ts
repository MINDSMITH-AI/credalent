import { OperatorError } from '@credalent/ops';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { joinTeam } from './joinTeam.ts';

// AIV-P2-202: "Join the team" on an operator invitation link, called directly. The ops module is replaced; its rules are
// tests/integration/src/ops-team.test.ts. Synthetic cast (personas.md): Adam W was invited as Sales.
const ADAM = '0190d4a2-0000-7000-8000-000000000015';
const fake = vi.hoisted(() => ({
  userId: null as string | null,
  user: null as { email: string } | null,
  proof: null as { mfaAt: number | null } | null,
  accept: vi.fn(async (_user: unknown, _token: string) => {}),
  error: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT;${to}`);
  },
}));
vi.mock('@credalent/observability', () => ({ log: { error: fake.error } }));
vi.mock('@/server/auth', () => ({
  getSessionUserId: async () => fake.userId,
  getIdentity: () => ({ getUser: async () => fake.user }),
  sessionProof: async () => fake.proof,
}));
vi.mock('@/server/operatorTeam', () => ({ getTeamInvitations: () => ({ acceptInvitation: fake.accept }) }));

const form = (token: string | null = 'c3ludGhldGlj') => {
  const data = new FormData();
  if (token !== null) data.set('token', token);
  return data;
};
const join = (data = form()) => joinTeam({ error: null }, data);

beforeEach(() => {
  vi.clearAllMocks();
  fake.accept.mockResolvedValue(undefined);
  fake.userId = ADAM;
  fake.user = { email: 'adam@example.com' };
  fake.proof = { mfaAt: 1_798_275_600 };
});

describe('Scenario: Only the invited person can accept, once', () => {
  it('joins with the session’s user, their stored email and the second factor’s time, never anything from the form', async () => {
    const data = form();
    data.set('email', 'someone.else@example.com');
    data.set('mfaAt', '1');
    await expect(join(data)).rejects.toThrow('NEXT_REDIRECT;/ops');
    expect(fake.accept).toHaveBeenCalledWith(
      { userId: ADAM, email: 'adam@example.com', mfaAt: new Date(1_798_275_600_000) },
      'c3ludGhldGlj',
    );
  });

  // SAFETY: mutation check: joinTeam passed `new Date()` as mfaAt whatever the session proved -> this test failed
  it('a session that proved no second factor passes none on, and the refusal says to sign in with two steps', async () => {
    fake.proof = { mfaAt: null };
    fake.accept.mockRejectedValue(new OperatorError('second_factor'));
    expect(await join()).toEqual({ error: 'secondFactor' });
    expect(fake.accept).toHaveBeenCalledWith(expect.objectContaining({ mfaAt: null }), 'c3ludGhldGlj');
  });

  it.each(['invitation_invalid', 'invitation_email', 'already_on_team'] as const)(
    'another email, a used, expired or taken-back link (%s) all read "no longer valid": nothing tells them apart',
    async (code) => {
      fake.accept.mockRejectedValue(new OperatorError(code));
      expect(await join()).toEqual({ error: 'invalid' });
    },
  );

  it('with no session it goes to sign-in and back to the link; with no token it is not valid', async () => {
    fake.userId = null;
    await expect(join()).rejects.toThrow(
      `NEXT_REDIRECT;/sign-in?next=${encodeURIComponent('/invite/team?token=c3ludGhldGlj')}`,
    );
    expect(await join(form(null))).toEqual({ error: 'invalid' });
    expect(fake.accept).not.toHaveBeenCalled();
  });

  it('any other failure answers "failed" and logs the error’s name only, never the address', async () => {
    fake.accept.mockRejectedValue(new Error('duplicate key adam@example.com'));
    expect(await join()).toEqual({ error: 'failed' });
    expect(JSON.stringify(fake.error.mock.calls)).not.toContain('example.com');
  });
});
