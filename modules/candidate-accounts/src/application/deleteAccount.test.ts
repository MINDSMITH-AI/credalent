import type { Tx } from '@credalent/db';
import { describe, expect, it } from 'vitest';
import type { WorkspaceLink } from '../domain/account.ts';
import { deleteMyAccount, type DeleteAccountPorts } from './deleteAccount.ts';

// AIV-P3-014: Sara (synthetic, docs/00-product/personas.md) applied twice in "Demo" and answered a request from "Gulf
// Talent Partners".
const GROUP = '0190d4a2-0000-7000-8000-000000000900';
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

function build(
  links: WorkspaceLink[],
  survivor: (id: string) => string | null = (id) => id,
  { emailOn = [] as string[], failIn = null as string | null } = {},
) {
  const calls: string[] = [];
  const groups: (string | undefined)[] = [];
  const ports: DeleteAccountPorts = {
    accounts: {
      withAccount: (_id, work) => work({ accountId: SARA, tx }),
      linkGuestApplications: async (_ctx, email) => (calls.push(`guests ${email}`), []),
      listMyWorkspaceLinks: async () => links,
      eraseMyAccount: async () => void calls.push('erase account'),
    },
    inWorkspace: (workspaceId, work) => (calls.push(`in ${workspaceId}`), work(tx)),
    survivingPerson: async (_tx, _ws, id) => survivor(id),
    emailOnFile: async (_tx, _ws, id) => emailOn.includes(id),
    eraseAccountData: async () => void calls.push('erase account data'),
    startErasure: async (_tx, workspaceId, personId, accountRequestId) => {
      if (workspaceId === failIn) throw new Error('database unavailable');
      calls.push(`start ${workspaceId} ${personId}`);
      groups.push(accountRequestId);
      return accountRequestId ?? GROUP;
    },
  };
  return { ports, calls, groups };
}

describe('Feature: Delete my account and data (AIV-P3-014)', () => {
  // SAFETY: mutation check: erased the account before the loop -> this test failed ('erase account' first)
  it('links guest applications first, starts an erasure in each linked workspace, then erases the account last', async () => {
    const { ports, calls, groups } = build([link(DEMO, P_DEMO, 'l1'), link(GULF, P_GULF, 'l2')]);
    await deleteMyAccount(ports, SARA, 'sara@example.com');
    // The second workspace's request joins the first's group (AIV-P5-018).
    expect(groups).toEqual([undefined, GROUP]);
    expect(calls).toEqual([
      'guests sara@example.com',
      `in ${DEMO}`,
      `start ${DEMO} ${P_DEMO}`,
      `in ${GULF}`,
      `start ${GULF} ${P_GULF}`,
      'erase account data',
      'erase account',
    ]);
  });

  it('a link to a record since merged erases the person that stands', async () => {
    const merged = '0190d4a2-0000-7000-8000-000000000e03';
    const { ports, calls } = build([link(DEMO, merged, 'l1')], () => P_DEMO);
    await deleteMyAccount(ports, SARA, 'sara@example.com');
    expect(calls.filter((c) => c.startsWith('start'))).toEqual([`start ${DEMO} ${P_DEMO}`]);
  });

  // SAFETY: mutation check: fell back to the linked record without the email check -> this test failed (Demo's record started)
  it("a link whose merge was undone erases its record only with her email on it; else it is skipped, never another's", async () => {
    const split = (id: string) => (id === P_DEMO || id === P_GULF ? null : id);
    const { ports, calls } = build([link(DEMO, P_DEMO, 'l1'), link(GULF, P_GULF, 'l2')], split, { emailOn: [P_GULF] });
    expect(await deleteMyAccount(ports, SARA, 'sara@example.com')).toEqual({
      skipped: [{ linkId: 'l1', workspaceId: DEMO }],
    });
    expect(calls.filter((c) => !c.startsWith('in '))).toEqual([
      'guests sara@example.com',
      `start ${GULF} ${P_GULF}`,
      'erase account data',
      'erase account',
    ]);
  });

  it('a failure in the second workspace keeps the account; a second run completes', async () => {
    const links = [link(DEMO, P_DEMO, 'l1'), link(GULF, P_GULF, 'l2')];
    const failing = build(links, undefined, { failIn: GULF });
    await expect(deleteMyAccount(failing.ports, SARA, 'sara@example.com')).rejects.toThrow('database unavailable');
    expect(failing.calls).not.toContain('erase account');
    const retry = build(links);
    await deleteMyAccount(retry.ports, SARA, 'sara@example.com');
    expect(retry.calls.filter((c) => !c.startsWith('in '))).toEqual([
      'guests sara@example.com',
      `start ${DEMO} ${P_DEMO}`,
      `start ${GULF} ${P_GULF}`,
      'erase account data',
      'erase account',
    ]);
  });

  it('no link tells no workspace, and the account is still erased', async () => {
    const { ports, calls } = build([]);
    await deleteMyAccount(ports, SARA, 'sara@example.com');
    expect(calls).toEqual(['guests sara@example.com', 'erase account data', 'erase account']);
  });
});
