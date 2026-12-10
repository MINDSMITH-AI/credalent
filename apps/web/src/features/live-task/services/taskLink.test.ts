import type { TaskPage } from '@credalent/interviews';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { taskLinkAction } from './taskLink.ts';

// AIV-P2-055: the candidate's live task actions as the public action takes them. The storage, the time box, the closed
// links and the RLS are proven in tests/integration/src/live-task.test.ts. Synthetic values only.
const TOKEN = 'synthetic_task_token_for_tests_only_0000000';
const ANSWER = "select decline_code, count(*) from auths where issuer = 'synthetic' group by 1";
const DISCLOSURE = 'Asked an assistant for the SQL syntax.';
const page: TaskPage = {
  jobTitle: 'Senior Product Manager, Payments',
  title: 'Fix the decline mix',
  scenario: 'Synthetic scenario.',
  aiPolicy: 'allowed_with_disclosure',
  minutes: 10,
  extraMinutes: 0,
  remainingMs: 600_000,
  opened: true,
  timeRequested: false,
  answer: ANSWER,
  answerFormat: 'code',
  disclosure: DISCLOSURE,
};
const fake = vi.hoisted(() => ({
  address: '203.0.113.1',
  start: vi.fn(),
  save: vi.fn(),
  ask: vi.fn(),
  log: vi.fn(),
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-forwarded-for': fake.address }) }));
vi.mock('@/server/interviews', () => ({
  getTaskLinks: () => ({ startTask: fake.start, saveAnswer: fake.save, askForTime: fake.ask }),
}));
vi.mock('@credalent/observability', () => ({
  log: { info: fake.log, warn: fake.log, error: fake.log, debug: fake.log },
}));
vi.mock('next/navigation', () => ({ unstable_rethrow: () => {} }));

let caller = 100;
beforeEach(() => {
  vi.clearAllMocks();
  fake.address = `203.0.113.${++caller}`;
});

const save = (op: 'save' | 'submit') => ({ token: TOKEN, op, answer: ANSWER, format: 'code', disclosure: DISCLOSURE });

describe('taskLinkAction', () => {
  it('hands the token and only the answer text, its format and the disclosure to the module', async () => {
    fake.save.mockResolvedValueOnce(page);
    expect(await taskLinkAction(save('save'))).toEqual({ status: 'open', page });
    expect(fake.save).toHaveBeenCalledExactlyOnceWith(
      TOKEN,
      { answer: ANSWER, format: 'code', disclosure: DISCLOSURE },
      false,
    );
    fake.save.mockResolvedValueOnce('sent');
    expect(await taskLinkAction(save('submit'))).toEqual({ status: 'sent' });
    expect(fake.save).toHaveBeenLastCalledWith(TOKEN, expect.anything(), true);
  });

  it('starts the time box and asks for time by the token alone', async () => {
    fake.start.mockResolvedValueOnce(page);
    fake.ask.mockResolvedValueOnce({ ...page, timeRequested: true });
    expect(await taskLinkAction({ token: TOKEN, op: 'start' })).toMatchObject({ status: 'open' });
    expect(await taskLinkAction({ token: TOKEN, op: 'ask' })).toMatchObject({ page: { timeRequested: true } });
    expect(fake.start).toHaveBeenCalledExactlyOnceWith(TOKEN);
    expect(fake.ask).toHaveBeenCalledExactlyOnceWith(TOKEN);
  });

  it('a closed link or a malformed input is `gone`; nothing but the answer fields is accepted', async () => {
    fake.save.mockResolvedValueOnce(null);
    expect(await taskLinkAction(save('save'))).toEqual({ status: 'gone' });
    for (const input of [
      null,
      {},
      { token: TOKEN, op: 'save' },
      // No focus, tab, paste or keystroke signal is ever taken.
      { ...save('save'), focusLost: 3 },
      { ...save('save'), pasted: true },
      { token: TOKEN, op: 'start', keystrokes: [1] },
    ])
      expect(await taskLinkAction(input)).toEqual({ status: 'gone' });
    expect(fake.save).toHaveBeenCalledOnce();
    expect(fake.start).not.toHaveBeenCalled();
  });

  it('has a budget per address: the 61st call in a minute is refused before the database', async () => {
    fake.start.mockResolvedValue(null);
    for (let i = 0; i < 60; i++) await taskLinkAction({ token: TOKEN, op: 'start' });
    expect(await taskLinkAction({ token: TOKEN, op: 'start' })).toEqual({ status: 'limited' });
    expect(fake.start).toHaveBeenCalledTimes(60);
  });
});

describe('Scenario: No personal data in logs (telemetry)', () => {
  it('logs nothing when it works', async () => {
    fake.save.mockResolvedValueOnce('sent');
    await taskLinkAction(save('submit'));
    expect(fake.log).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: logged the error's message (which repeated the token and the answer) -> this test failed
  it('a failure is logged by its error name only: no token, answer or disclosure', async () => {
    fake.save.mockRejectedValueOnce(new Error(`no row for ${TOKEN}: ${ANSWER} (${DISCLOSURE})`));
    expect(await taskLinkAction(save('submit'))).toEqual({ status: 'failed' });
    expect(fake.log).toHaveBeenCalledOnce();
    const logged = JSON.stringify(fake.log.mock.calls);
    for (const secret of [TOKEN, ANSWER, DISCLOSURE, 'decline_code', 'assistant']) expect(logged).not.toContain(secret);
  });
});
