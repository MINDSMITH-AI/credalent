import { OperatorError, type OperatorErrorCode } from '@credalent/ops';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  changeRoleAction,
  inviteOperatorsAction,
  lastDayAction,
  pauseAction,
  removeAction,
  resendInvitationAction,
  signOutAction,
  takeBackInvitationAction,
} from './team.ts';

// AIV-P2-202, AIV-P2-203: the operator team's server actions, called directly ("from the page or by calling the
// action"). server/operator is replaced; the rules themselves are tests/integration/src/ops-team.test.ts.
const ID = '0190d4a2-0000-7000-8000-000000000012';
const TOM = '0190d4a2-0000-7000-8000-0000000000a6';
const operator = vi.fn(async (_action: string) => ({ userId: 'pia' }));
const server = {
  inviteOperators: vi.fn(async (_input: unknown): Promise<unknown> => []),
  resendOperatorInvitation: vi.fn(async (_id: string): Promise<unknown> => ({ ok: true, link: null })),
  takeBackOperatorInvitation: vi.fn(async (_id: string) => {}),
  changeOperatorRole: vi.fn(async (_id: string, _role: string): Promise<unknown> => undefined),
  pauseOperator: vi.fn(async (_id: string, _paused: boolean) => {}),
  signOutOperator: vi.fn(async (_id: string) => true),
  setOperatorLastDay: vi.fn(async (_id: string, _day: string | null) => {}),
  removeOperator: vi.fn(async (_id: string, _to: string | null): Promise<unknown> => undefined),
};
const revalidatePath = vi.fn();
const warn = vi.fn();

vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock('next/navigation', () => ({
  forbidden: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;403');
  },
  unstable_rethrow: (error: unknown) => {
    if (error instanceof Error && error.message.startsWith('NEXT_')) throw error;
  },
}));
vi.mock('@credalent/observability', () => ({ log: { warn: (...args: unknown[]) => warn(...args) } }));
vi.mock('@/server/operator', () => ({
  platformOperator: (action: string) => operator(action),
  inviteOperators: (input: unknown) => server.inviteOperators(input),
  resendOperatorInvitation: (id: string) => server.resendOperatorInvitation(id),
  takeBackOperatorInvitation: (id: string) => server.takeBackOperatorInvitation(id),
  changeOperatorRole: (id: string, role: string) => server.changeOperatorRole(id, role),
  pauseOperator: (id: string, paused: boolean) => server.pauseOperator(id, paused),
  signOutOperator: (id: string) => server.signOutOperator(id),
  setOperatorLastDay: (id: string, day: string | null) => server.setOperatorLastDay(id, day),
  removeOperator: (id: string, to: string | null) => server.removeOperator(id, to),
}));

const invitation = { emails: ['adam@example.com', 'priya@example.com'], role: 'sales', lastDay: null };
const ALL: [string, () => Promise<unknown>][] = [
  ['invite', () => inviteOperatorsAction(invitation)],
  ['send again', () => resendInvitationAction({ invitationId: ID })],
  ['take back', () => takeBackInvitationAction({ invitationId: ID })],
  ['change a role', () => changeRoleAction({ operatorId: ID, role: 'quality' })],
  ['pause', () => pauseAction({ operatorId: ID, paused: true })],
  ['sign out', () => signOutAction({ operatorId: ID })],
  ['set a last day', () => lastDayAction({ operatorId: ID, lastDay: '2027-01-31' })],
  ['remove', () => removeAction({ operatorId: ID, toUserId: null })],
];
const failing = (error: unknown) => {
  for (const fn of Object.values(server)) fn.mockRejectedValue(error);
};

beforeEach(() => {
  vi.resetAllMocks();
  operator.mockResolvedValue({ userId: 'pia' });
  server.inviteOperators.mockResolvedValue([]);
  server.resendOperatorInvitation.mockResolvedValue({ ok: true, link: null });
});

describe('Scenario: Who may invite whom / Refused on the server', () => {
  it.each(ALL)('%s asks for the right to manage the team before anything else', async (_name, call) => {
    await call();
    expect(operator).toHaveBeenCalledWith('team.manage');
  });

  it.each(ALL)('%s by a role that may not manage the team is a 403, and nothing is sent on', async (_name, call) => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(call()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    for (const fn of Object.values(server)) expect(fn).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: emptied FORBIDDEN in services/team.ts -> every case here failed (a value came back, not a 403)
  it.each(['role_refused', 'owner_only', 'self', 'configured_owner', 'second_person'] as const)(
    'a refusal by the team rules (%s) is a 403 from every action, and the page is not read again',
    async (code) => {
      failing(new OperatorError(code));
      for (const [, call] of ALL) await expect(call()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
      expect(revalidatePath).not.toHaveBeenCalled();
    },
  );

  it('a 403 from the server layer (an Admin inviting an Owner) passes through as a 403', async () => {
    server.inviteOperators.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(inviteOperatorsAction({ ...invitation, role: 'owner' })).rejects.toThrow('403');
  });
});

describe('inviteOperatorsAction', () => {
  it('Scenario: Invite two people: sends the validated input on and answers who was invited', async () => {
    const people = [{ email: 'adam@example.com', link: null, sent: true }];
    server.inviteOperators.mockResolvedValue(people);
    expect(await inviteOperatorsAction(invitation)).toEqual({ ok: true, waiting: false, people });
    expect(server.inviteOperators).toHaveBeenCalledWith(invitation);
    expect(revalidatePath).toHaveBeenCalledWith('/ops', 'layout');
  });

  it('Scenario: A new Owner needs a second person: answers that it is waiting', async () => {
    server.inviteOperators.mockResolvedValue('waiting');
    expect(await inviteOperatorsAction({ ...invitation, role: 'owner' })).toEqual({ ok: true, waiting: true });
  });

  it('Scenario: Bad input sends nothing: an incomplete or doubled address, an unknown role, a last day gone by', async () => {
    for (const bad of [
      { ...invitation, emails: ['adam@'] },
      { ...invitation, emails: ['adam@example.com', 'adam@example.com'] },
      { ...invitation, emails: [] },
      { ...invitation, role: 'recruiter' },
      { ...invitation, role: 'owner', lastDay: '2027-01-31' },
      null,
    ])
      expect(await inviteOperatorsAction(bad)).toEqual({ ok: false, error: 'input' });
    expect(server.inviteOperators).not.toHaveBeenCalled();
  });

  it.each([
    ['already_on_team', 'on_team'],
    ['already_invited', 'invited'],
    // The module reads "today" on its injected clock, not this action.
    ['last_day_past', 'past'],
  ] as const)('a refusal by the state of the team (%s) is named "%s", and nothing was sent', async (code, error) => {
    server.inviteOperators.mockRejectedValue(new OperatorError(code));
    expect(await inviteOperatorsAction(invitation)).toEqual({ ok: false, error });
  });

  it('any other failure answers "failed" and logs the error’s name only, never an address', async () => {
    server.inviteOperators.mockRejectedValue(new Error('duplicate key adam@example.com'));
    expect(await inviteOperatorsAction(invitation)).toEqual({ ok: false, error: 'failed' });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('example.com');
  });
});

describe('an invitation in the list', () => {
  it('"Send again" answers the new link where one is given; an id that is not one is refused first', async () => {
    server.resendOperatorInvitation.mockResolvedValue({
      ok: true,
      link: 'https://credalent.example/invite/team?token=c3lu',
    });
    expect(await resendInvitationAction({ invitationId: ID })).toEqual({
      ok: true,
      link: 'https://credalent.example/invite/team?token=c3lu',
    });
    await expect(resendInvitationAction({ invitationId: 'adam@example.com' })).rejects.toThrow();
    expect(server.resendOperatorInvitation).toHaveBeenCalledOnce();
  });

  it('an invitation already accepted or taken back answers "gone"', async () => {
    failing(new OperatorError('invitation_invalid'));
    expect(await resendInvitationAction({ invitationId: ID })).toEqual({ ok: false, error: 'gone' });
    expect(await takeBackInvitationAction({ invitationId: ID })).toEqual({ ok: false, error: 'gone' });
    // An Owner invitation that ran out is asked for again, not sent again.
    failing(new OperatorError('invitation_expired'));
    expect(await resendInvitationAction({ invitationId: ID })).toEqual({ ok: false, error: 'expired' });
    // One whose last day has passed is invited again with a new day.
    failing(new OperatorError('last_day_past'));
    expect(await resendInvitationAction({ invitationId: ID })).toEqual({ ok: false, error: 'past' });
  });
});

describe('a person', () => {
  // Review N3: after the sessions ended, a failed audit write is never reported as "nothing changed".
  it('a sign-out whose record could not be written says so, and logs the code only', async () => {
    server.signOutOperator.mockRejectedValue(new OperatorError('signed_out_unrecorded'));
    expect(await signOutAction({ operatorId: ID })).toEqual({ ok: false, error: 'signed_out_unrecorded' });
    expect(warn).toHaveBeenCalledWith({ area: 'ops', 'error.type': 'signed_out_unrecorded' }, 'sign-out not audited');
  });

  it('each change sends the row id and its value on, and says whether it waits for a second person', async () => {
    expect(await changeRoleAction({ operatorId: ID, role: 'quality' })).toEqual({ ok: true, waiting: false });
    expect(server.changeOperatorRole).toHaveBeenCalledWith(ID, 'quality');
    server.removeOperator.mockResolvedValue('waiting');
    expect(await removeAction({ operatorId: ID, toUserId: TOM })).toEqual({ ok: true, waiting: true });
    expect(server.removeOperator).toHaveBeenCalledWith(ID, TOM);
    await pauseAction({ operatorId: ID, paused: true });
    expect(server.pauseOperator).toHaveBeenCalledWith(ID, true);
    await signOutAction({ operatorId: ID });
    expect(server.signOutOperator).toHaveBeenCalledWith(ID);
    await lastDayAction({ operatorId: ID, lastDay: null });
    expect(server.setOperatorLastDay).toHaveBeenCalledWith(ID, null);
    await expect(lastDayAction({ operatorId: ID, lastDay: '31 January' })).rejects.toThrow();
  });

  it('an email in place of an id is refused before anything is sent', async () => {
    await expect(changeRoleAction({ operatorId: 'rania.k@example.com', role: 'quality' })).rejects.toThrow();
    await expect(removeAction({ operatorId: ID, toUserId: 'tom.b@example.com' })).rejects.toThrow();
    expect(server.changeOperatorRole).not.toHaveBeenCalled();
    expect(server.removeOperator).not.toHaveBeenCalled();
  });

  it.each<[OperatorErrorCode, string]>([
    ['two_owners', 'two_owners'],
    ['unchanged', 'unchanged'],
    ['not_found', 'gone'],
    ['receiver_gone', 'receiver_gone'],
    ['hand_over_first', 'hand_over_first'],
    ['owner_no_last_day', 'last_day'],
    ['last_day_past', 'past'],
    ['already_on_team', 'failed'],
  ])('a refusal by the state of the team (%s) answers "%s": nothing changed', async (code, error) => {
    failing(new OperatorError(code));
    expect(await removeAction({ operatorId: ID, toUserId: TOM })).toEqual({ ok: false, error });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
