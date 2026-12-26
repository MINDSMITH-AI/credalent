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
