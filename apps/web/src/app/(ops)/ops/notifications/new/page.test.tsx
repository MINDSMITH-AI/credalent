import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ComposeForm } from '@/features/ops/domain/messages.ts';
import NewMessagePage from './page.tsx';

const ID = '0190d4a2-0000-7000-8000-0000000019a1';
const server = vi.hoisted(() => ({
  platformOperator: vi.fn(async () => {}),
  composeFacts: vi.fn(async () => ({ workspaces: [], problems: [], names: [], mayActNow: true, testOn: true })),
  getMessage: vi.fn(async () => ({
    roles: ['admin'],
    scope: 'all',
    problemId: null,
    workspaceIds: [],
    service: false,
    kind: 'needs_you',
    title: 'Interviews move',
    body: 'Synthetic.',
    button: 'Open',
    target: 'interviews',
    sendAt: new Date('2026-11-16T06:00:00Z'),
    status: 'sent',
  })),
}));
vi.mock('@/server/operator', () => server);

describe('"Send again" (AIV-P2-191)', () => {
  it('opens the write page filled in, as a new message that goes now', async () => {
    const page = (await NewMessagePage({
      params: Promise.resolve({}),
      searchParams: Promise.resolve({ from: ID }),
    })) as ReactElement<{ initial: ComposeForm; editing: string | null }>;
    expect(server.getMessage).toHaveBeenCalledWith(ID);
    expect(page.props.editing).toBeNull();
    expect(page.props.initial).toMatchObject({ title: 'Interviews move', body: 'Synthetic.', when: 'now' });
  });
});

// AIV-P2-245: "Write a message" on a company's Messages tab.
const COMPANY = '0190d4a2-0000-7000-8000-0000000019b2';
const named = [{ id: COMPANY, name: 'QA Blue Falcon' }];
const written = async (workspace: string, names: typeof named | null) => {
  server.composeFacts.mockResolvedValueOnce({
    workspaces: [],
    problems: [],
    names,
    mayActNow: true,
    testOn: true,
  } as never);
  const page = (await NewMessagePage({
    params: Promise.resolve({}),
    searchParams: Promise.resolve({ workspace }),
  })) as ReactElement<{ initial: ComposeForm }>;
  return page.props.initial;
};

describe('a company chosen already', () => {
  it('starts with that company chosen, and nothing else filled in', async () => {
    expect(await written(COMPANY, named)).toMatchObject({ scope: 'chosen', workspaceIds: [COMPANY], title: '' });
  });

  // SAFETY: mutation check: took the id without looking it up in `names` -> the last two failed
  it.each([
    ['not an id', 'falcon', named],
    ['no such company', '0190d4a2-0000-7000-8000-0000000019b3', named],
    ['a role that may not choose companies', COMPANY, null],
  ])('%s: the form starts empty', async (_case, workspace, names) => {
    expect(await written(workspace, names)).toMatchObject({ scope: 'all', workspaceIds: [] });
  });
});
