import { BroadcastError } from '@credalent/notifications';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveMessage } from './messages.ts';

// AIV-P2-226: what the write page is told after a save. Synthetic words.
const ID = '0190d4a2-0000-7000-8000-0000000019b1';
const server = vi.hoisted(() => ({
  platformOperator: vi.fn(async (_action: string) => ({ userId: 'pia' })),
  createMessage: vi.fn(async (_input: unknown): Promise<void | 'waiting'> => {}),
  changeMessage: vi.fn(async (_id: string, _input: unknown): Promise<void | 'waiting'> => {}),
}));
const revalidatePath = vi.fn();
vi.mock('next/cache', () => ({ revalidatePath: (...args: unknown[]) => revalidatePath(...args) }));
vi.mock('@credalent/observability', () => ({ log: { warn: vi.fn() } }));
vi.mock('@/server/operator', () => server);

const message = {
  roles: ['admin' as const],
  scope: 'all' as const,
  problemId: null,
  workspaceIds: [],
  service: false,
  kind: 'good_to_know' as const,
  title: 'Planned maintenance on Friday',
  body: 'Synthetic.',
  button: 'Read more',
  target: 'help' as const,
  at: null,
};

beforeEach(() => vi.clearAllMocks());

describe('saveMessage (server action)', () => {
  it('a message that was sent or planned answers with no error, and the list is read again', async () => {
    expect(await saveMessage(null, message)).toEqual({});
    expect(server.createMessage).toHaveBeenCalledWith(message);
    expect(revalidatePath).toHaveBeenCalledWith('/ops/notifications', 'layout');
  });

  it('Scenario: Ask, then agree: one that only asked answers "waiting", and the console home is read again too', async () => {
    server.changeMessage.mockResolvedValueOnce('waiting');
    expect(await saveMessage(ID, message)).toEqual({ waiting: true });
    expect(server.changeMessage).toHaveBeenCalledWith(ID, message);
    expect(revalidatePath).toHaveBeenCalledWith('/ops', 'layout');
  });

  it("the module's refusal comes back as its code, and words that are too long as invalid; nothing is read again", async () => {
    server.createMessage.mockRejectedValueOnce(new BroadcastError('past_time'));
    expect(await saveMessage(null, message)).toEqual({ error: 'past_time' });
    expect(await saveMessage(null, { ...message, title: '' })).toEqual({ error: 'invalid' });
    expect(await saveMessage('not-an-id', message)).toEqual({ error: 'invalid' });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
