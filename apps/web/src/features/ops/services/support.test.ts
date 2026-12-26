import { SupportError } from '@credalent/support';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assignRequest,
  answerProblem,
  createCustomerRequest,
  fixProblem,
  groupRequest,
  listCustomerWorkspaces,
  openProblem,
  markSolved,
  removeAnswer,
  saveAnswer,
  saveNote,
  sendReply,
  takeRequest,
} from './support.ts';

// AIV-P2-187, AIV-P2-188: the support page's server actions, called directly. Synthetic opaque ids and text.
const REQUEST = '0190d4a2-0000-7000-8000-00000000c001';
const THEO = '0190d4a2-0000-7000-8000-00000000a002';
const KEY = '0190d4a2-0000-7000-8000-00000000c002';
const operator = vi.fn<() => Promise<{ userId: string }>>();
const server = vi.hoisted(() => ({
  takeSupportRequest: vi.fn(),
  assignSupportRequest: vi.fn(),
  createSupportRequestFor: vi.fn(),
  replyToSupportRequest: vi.fn(),
  noteOnSupportRequest: vi.fn(),
  solveSupportRequest: vi.fn(),
  saveSupportAnswer: vi.fn(),
  removeSupportAnswer: vi.fn(),
  supportWorkspaces: vi.fn(),
  openSupportProblem: vi.fn(),
  groupSupportRequest: vi.fn(),
  answerSupportProblem: vi.fn(),
  fixSupportProblem: vi.fn(),
}));
const revalidatePath = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());

vi.mock('next/cache', () => ({ revalidatePath }));
vi.mock('@credalent/observability', () => ({ log: { warn } }));
vi.mock('@/server/operator', () => ({ platformOperator: () => operator(), ...server }));

const message = { key: KEY, text: 'Synthetic answer.' };
const customer = {
  requestKey: KEY,
  workspaceId: REQUEST,
  memberEmail: 'layla@example.com',
  subject: 'broken' as const,
  stuck: 'stuck' as const,
  title: 'Cannot open any job',
  text: 'Synthetic: the page stays empty.',
};
const actions: [string, () => Promise<unknown>][] = [
  ['takeRequest', () => takeRequest(REQUEST)],
  ['assignRequest', () => assignRequest({ requestId: REQUEST, assigneeUserId: THEO })],
  ['createCustomerRequest', () => createCustomerRequest(customer)],
  ['sendReply', () => sendReply(REQUEST, { ...message, solve: false })],
  ['saveNote', () => saveNote(REQUEST, message)],
  ['markSolved', () => markSolved(REQUEST)],
  ['saveAnswer', () => saveAnswer({ id: KEY, title: 'Late', text: 'Synthetic.' })],
  ['removeAnswer', () => removeAnswer(KEY)],
  ['listCustomerWorkspaces', () => listCustomerWorkspaces()],
  ['openProblem', () => openProblem({ id: KEY, title: 'Emails are slow', text: 'Synthetic.', subject: 'broken' })],
  ['groupRequest', () => groupRequest({ requestId: REQUEST, problemId: KEY })],
  ['answerProblem', () => answerProblem({ problemId: KEY, text: 'Synthetic.', requestIds: [REQUEST] })],
  ['fixProblem', () => fixProblem(KEY)],
];

beforeEach(() => {
  vi.resetAllMocks();
  operator.mockResolvedValue({ userId: THEO });
  server.takeSupportRequest.mockResolvedValue({ taken: true, takenBy: null });
  server.assignSupportRequest.mockResolvedValue(true);
});

describe('Scenario: Only operators', () => {
  // SAFETY: mutation check: removed `await platformOperator()` from sendReply -> this test failed for sendReply
  // SAFETY: mutation check: removed `await platformOperator()` from answerProblem -> this test failed for answerProblem
  it.each(actions)('%s answers 403 to anyone else, and nothing is read or stored', async (_name, act) => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(act()).rejects.toThrow('403');
    for (const fn of Object.values(server)) expect(fn).not.toHaveBeenCalled();
  });
});

describe('a change', () => {
  it('passes checked input on and reads the console again', async () => {
    await expect(sendReply(REQUEST, { ...message, solve: true })).resolves.toEqual({});
    expect(server.replyToSupportRequest).toHaveBeenCalledWith(REQUEST, { ...message, solve: true });
    expect(revalidatePath).toHaveBeenCalledWith('/ops', 'layout');
  });

  it('a send refused as closed gives the reason and reads nothing again, so the typed text stays', async () => {
    server.replyToSupportRequest.mockRejectedValue(new SupportError('closed'));
    await expect(sendReply(REQUEST, { ...message, solve: false })).resolves.toEqual({ error: 'closed' });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('an assignee who is not on the team changes nothing', async () => {
    server.assignSupportRequest.mockResolvedValue(false);
    await expect(assignRequest({ requestId: REQUEST, assigneeUserId: THEO })).resolves.toEqual({
      error: 'not_operator',
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('a closed request is assigned to nobody, and the reason is given', async () => {
    server.assignSupportRequest.mockRejectedValue(new SupportError('closed'));
    await expect(assignRequest({ requestId: REQUEST, assigneeUserId: THEO })).resolves.toEqual({ error: 'closed' });
  });

  it('"Take it" that lost says who has it', async () => {
    server.takeSupportRequest.mockResolvedValue({ taken: false, takenBy: 'Theo Platform' });
    await expect(takeRequest(REQUEST)).resolves.toEqual({ takenBy: 'Theo Platform' });
  });

  it('blank or malformed input stores nothing', async () => {
    await expect(saveNote(REQUEST, { key: KEY, text: '  ' })).resolves.toEqual({ error: 'invalid_input' });
    await expect(createCustomerRequest({ ...customer, memberEmail: 'no' })).resolves.toEqual({
      error: 'invalid_input',
    });
    expect(server.noteOnSupportRequest).not.toHaveBeenCalled();
    expect(server.createSupportRequestFor).not.toHaveBeenCalled();
  });

  it('an unexpected failure is logged by its type only', async () => {
    server.noteOnSupportRequest.mockRejectedValue(new TypeError('Synthetic words somebody typed'));
    await expect(saveNote(REQUEST, message)).resolves.toEqual({ error: 'failed' });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('Synthetic');
  });
});
