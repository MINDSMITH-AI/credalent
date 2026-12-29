import { operatorMay, type OperatorRole } from '@credalent/ops';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import WorkspacePage from './page.tsx';

// AIV-P2-036 (ADR-012 point 8): opening a workspace is recorded on the server before the page renders. Synthetic ids.
const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const GULF = '0190d4a2-0000-7000-8000-0000000000b2';
const operator = vi.fn<() => Promise<{ userId: string; role: OperatorRole }>>();
const getWorkspaceFacts = vi.fn(async (id: string) =>
  id === GULF ? { id: GULF, name: 'Gulf Talent Partners', status: 'active', ai: null } : null,
);
const recordPlatform = vi.fn(async (_entry: unknown) => undefined);
const supportAccessPanel = vi.fn(async (id: string) => ({ workspaceId: id }));

const FIRST_ADMIN = { id: 'invitation-1', email: 'omar.agency@example.com', expiresAt: new Date(0), expired: true };
const getFirstAdminInvitation = vi.fn(async (_id: string) => FIRST_ADMIN);
const statusChangeWaiting = vi.fn(async (_id: string, _change: string) => false);
vi.mock('@/server/operator', () => ({
  platformOperator: () => operator(),
  getWorkspaceFacts: (id: string) => getWorkspaceFacts(id),
  getAudit: () => ({ recordPlatform }),
  listOperatorActions: async () => [],
  getWorkspaceSubscription: async () => null,
  supportAccessPanel: (id: string) => supportAccessPanel(id),
  statusChangeWaiting: (id: string, change: string) => statusChangeWaiting(id, change),
  getFirstAdminInvitation: (id: string) => getFirstAdminInvitation(id),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  },
}));

const open = (id: string) => WorkspacePage({ params: Promise.resolve({ id }) } as PageProps<'/ops/workspaces/[id]'>);

beforeEach(() => {
  vi.clearAllMocks();
  operator.mockResolvedValue({ userId: PIA, role: 'owner' });
});

describe('the workspace detail page (server)', () => {
  // SAFETY: mutation check: removed the recordPlatform call from the detail page -> this test failed
  it('Scenario: Opening a workspace: writes "ops.workspace_viewed" with her user id and the workspace id', async () => {
    await open(GULF);
    expect(recordPlatform).toHaveBeenCalledExactlyOnceWith({
      actorId: PIA,
      action: 'ops.workspace_viewed',
      subject: { type: 'workspace', id: GULF },
    });
  });

  it.each([
    ['an id that is not a uuid', 'gulf'],
    ['an unknown workspace', '0190d4a2-0000-7000-8000-0000000000ff'],
  ])('%s is a 404 and records nothing', async (_, id) => {
    await expect(open(id)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');
    expect(recordPlatform).not.toHaveBeenCalled();
  });

  // AIV-P5-084: offered to, and the address read for, only a role that sets up workspaces.
  // SAFETY: mutation check: the page passed `invitation={null}`, then another workspace's id -> this test failed
  it.each([
    ['sales', true],
    ['support', false],
  ] as const)('%s: given the first admin’s invitation of this workspace: %s', async (role, offered) => {
    operator.mockResolvedValue({ userId: PIA, role });
    type Props = { children: [unknown, { props: { children: [ReactElement | false] } }] };
    const first = ((await open(GULF)) as ReactElement<Props>).props.children[1].props.children[0];
    expect(first && first.props).toEqual(offered && { workspaceId: GULF, invitation: FIRST_ADMIN });
    expect(getFirstAdminInvitation.mock.calls).toEqual(offered ? [[GULF]] : []);
  });

  it('passes on that the change already waits for a second person (AIV-P2-237)', async () => {
    statusChangeWaiting.mockResolvedValueOnce(true);
    type Page = ReactElement<{ children: [ReactElement<{ waiting: boolean }>] }>;
    expect(((await open(GULF)) as Page).props.children[0].props.waiting).toBe(true);
    expect(statusChangeWaiting).toHaveBeenCalledWith(GULF, 'suspend');
  });

  // AIV-P2-199: the page offers only what the role may do; the server refuses the rest whatever the page shows.
  it.each([
    ['owner', true, true],
    ['admin', true, true],
    ['support', false, false],
    ['view_only', false, false],
  ] as const)('%s: "Suspend" offered %s, the AI limit form %s', async (role, suspend, limit) => {
    operator.mockResolvedValue({ userId: PIA, role });
    type Node = ReactElement<{
      change?: string;
      waiting?: boolean;
      children?: [unknown, ReactElement<{ canChange: boolean }>, unknown];
    }>;
    const [header, detail] = ((await open(GULF)) as ReactElement<{ children: [Node, Node] }>).props.children;
    expect(header.props.change).toBe(suspend ? 'suspend' : undefined);
    expect(detail.props.children?.[1].props.canChange).toBe(limit);
    // Support access is offered to, and read for, only a role that may look inside (AIV-P5-060).
    expect(supportAccessPanel.mock.calls.length).toBe(operatorMay(role, 'workspace.look_inside') ? 1 : 0);
  });

  // SAFETY: mutation check: removed `await platformOperator()` from the detail page -> this test failed (facts read)
  it('Scenario: Non-operators are refused: a 403 before any workspace is read or recorded', async () => {
    operator.mockRejectedValue(new Error('NEXT_HTTP_ERROR_FALLBACK;403'));
    await expect(open(GULF)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;403');
    expect(getWorkspaceFacts).not.toHaveBeenCalled();
    expect(recordPlatform).not.toHaveBeenCalled();
  });
});
