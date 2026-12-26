import type { Tx } from '@credalent/db/client';
import type { SupportAccess } from '@credalent/workspaces';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isOperator, supportAccessHooks } from './supportAccess';

// AIV-P5-060: what the admins are told when support asks. Synthetic opaque ids and reason.
const access: SupportAccess = {
  id: '0190d4a2-0000-7000-8000-00000000c001',
  workspaceId: '0190d4a2-0000-7000-8000-00000000c002',
  operatorId: '0190d4a2-0000-7000-8000-00000000c003',
  reason: 'Ticket 4418: email not delivered',
  supportRequestId: null,
  status: 'requested',
  requestedAt: new Date('2026-11-21T05:12:00Z'),
  expiresAt: new Date('2026-11-22T05:12:00Z'),
  answeredBy: null,
  answeredAt: null,
  endedBy: null,
  endedAt: null,
};
const OMAR = '0190d4a2-0000-7000-8000-00000000c004';
const queueMemberEmail = vi.hoisted(() => vi.fn(async () => true));
const outbound = vi.hoisted(() => ({ on: true }));
const storeNotification = vi.hoisted(() => vi.fn());

vi.mock('@credalent/notifications/composition', () => ({ storeNotification, closeNotifications: vi.fn() }));
vi.mock('@credalent/workspaces/composition', () => ({
  createSupportAccess: vi.fn(),
  workspaceNameAsSystem: async () => 'Gulf Talent Partners',
}));
const getUser = vi.hoisted(() => vi.fn(async () => ({ email: 'omar@example.com' })));
const createOperatorTeam = vi.hoisted(() => vi.fn(() => ({ roleOf: async () => 'support' })));
vi.mock('./auth', () => ({ getIdentity: () => ({ getUser }) }));
vi.mock('@credalent/ops/composition', () => ({ createOperatorTeam }));
vi.mock('@credalent/audit/composition', () => ({ createAudit: () => ({}) }));
vi.mock('./notifications', () => ({
  getNotifications: () =>
    outbound.on ? { notifications: { queueMemberEmail }, origin: 'https://credalent.example' } : null,
}));
vi.mock('./db', () => ({ getDb: vi.fn() }));
vi.mock('./env', () => ({ env: () => ({ platformOperators: new Set(['pia.platform@example.com']) }) }));
vi.mock('./clock', () => ({ clock: () => new Date(0) }));

const tx = {} as Tx;
const asked = () => supportAccessHooks.asked?.(tx, access, [OMAR]);

beforeEach(() => {
  vi.clearAllMocks();
  outbound.on = true;
});

describe('the admin is told', () => {
  it('one email with the reason and the link to the page, and a "Needs you" row that knows it was emailed', async () => {
    await asked();
    expect(queueMemberEmail).toHaveBeenCalledExactlyOnceWith(
      { tx, workspaceId: access.workspaceId },
      OMAR,
      expect.objectContaining({
        template: 'support-access-request',
        to: 'omar@example.com',
        causedBy: access.id,
        data: { reason: access.reason, link: 'https://credalent.example/app/settings/support-access' },
        latest: access.expiresAt,
      }),
    );
    expect(storeNotification).toHaveBeenCalledExactlyOnceWith(
      { tx, workspaceId: access.workspaceId },
      expect.objectContaining({ userIds: [OMAR], subject: 'support_access', ownEmailed: new Set([OMAR]) }),
    );
    // The row holds ids only (ADR-028 point 5).
    expect(JSON.stringify(storeNotification.mock.calls)).not.toContain('4418');
  });

  it('where Credalent sends no email (the pilot), the row alone', async () => {
    outbound.on = false;
    await asked();
    expect(queueMemberEmail).not.toHaveBeenCalled();
    expect(storeNotification).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ ownEmailed: new Set() }),
    );
  });
});

// SAFETY: mutation check: read the user without `tx` -> this test failed
it('asks whether someone is an operator on the answer’s own transaction, never a second connection (AIV-P2-061)', async () => {
  await expect(isOperator(OMAR, tx)).resolves.toBe(true);
  expect(getUser).toHaveBeenCalledWith(OMAR, { tx });
  expect(createOperatorTeam).toHaveBeenCalledWith(tx, expect.anything(), expect.anything());
});
