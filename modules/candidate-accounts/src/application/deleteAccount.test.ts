import type { Tx } from '@credalent/db';
import { describe, expect, it } from 'vitest';
import type { WorkspaceLink } from '../domain/account.ts';
import { deleteMyAccount, type DeleteAccountPorts } from './deleteAccount.ts';

// AIV-P3-014: Sara (synthetic, docs/00-product/personas.md) applied twice in "Demo" and answered a request from "Gulf
// Talent Partners".
const SARA = '0190d4a2-0000-7000-8000-000000000c01';
const DEMO = '0190d4a2-0000-7000-8000-000000000d01';
const GULF = '0190d4a2-0000-7000-8000-000000000d02';
const P_DEMO = '0190d4a2-0000-7000-8000-000000000e01';
const P_GULF = '0190d4a2-0000-7000-8000-000000000e02';
const AT = new Date('2026-12-01T09:00:00.000Z');
const tx = {} as Tx;

const link = (workspaceId: string, workspaceCandidateId: string, id: string): WorkspaceLink => ({
  id,
  accountId: SARA,
  workspaceId,
  workspaceCandidateId,
  reason: 'applied',
  consentId: id,
  createdAt: AT,
});

function build(links: WorkspaceLink[], survivor: (id: string) => string | null = (id) => id) {
  const calls: string[] = [];
  const ports: DeleteAccountPorts = {
    accounts: {
      withAccount: (_id, work) => work({ accountId: SARA, tx }),
      linkGuestApplications: async (_ctx, email) => void calls.push(`guests ${email}`),
      listMyWorkspaceLinks: async () => links,
      eraseMyAccount: async () => void calls.push('erase account'),
    },
    inWorkspace: (workspaceId, work) => (calls.push(`in ${workspaceId}`), work(tx)),
    survivingPerson: async (_tx, _ws, id) => survivor(id),
    startErasure: async (_tx, workspaceId, personId) => void calls.push(`start ${workspaceId} ${personId}`),
  };
  return { ports, calls };
}

describe('Feature: Delete my account and data (AIV-P3-014)', () => {
  // SAFETY: mutation check: erased the account before the loop -> this test failed ('erase account' first)
  it('links guest applications first, starts an erasure in each linked workspace, then erases the account last', async () => {
    const { ports, calls } = build([link(DEMO, P_DEMO, 'l1'), link(GULF, P_GULF, 'l2')]);
    await deleteMyAccount(ports, SARA, 'sara@example.com');
    expect(calls).toEqual([
      'guests sara@example.com',
      `in ${DEMO}`,
      `start ${DEMO} ${P_DEMO}`,
      `in ${GULF}`,
      `start ${GULF} ${P_GULF}`,
      'erase account',
    ]);
  });

  it('a link to a record since merged erases the person that stands; one whose merge was undone, its own record', async () => {
    const merged = '0190d4a2-0000-7000-8000-000000000e03';
    const { ports, calls } = build([link(DEMO, merged, 'l1'), link(GULF, P_GULF, 'l2')], (id) =>
      id === merged ? P_DEMO : null,
    );
    await deleteMyAccount(ports, SARA, 'sara@example.com');
    expect(calls.filter((c) => c.startsWith('start'))).toEqual([`start ${DEMO} ${P_DEMO}`, `start ${GULF} ${P_GULF}`]);
  });

  it('no link tells no workspace, and the account is still erased', async () => {
    const { ports, calls } = build([]);
    await deleteMyAccount(ports, SARA, 'sara@example.com');
    expect(calls).toEqual(['guests sara@example.com', 'erase account']);
  });
});
