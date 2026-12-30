import { beforeEach, describe, expect, it, vi } from 'vitest';
import ActivityPage from './activity/page.tsx';
import InvoicesPage from './invoices/page.tsx';
import MessagesPage from './messages/page.tsx';
import SubscriptionPage from './subscription/page.tsx';
import SupportPage from './support/page.tsx';

// AIV-P2-245: each tab reads its own company only, and every view of it is in the log.
// Synthetic ids.
const FALCON = '0190d4a2-0000-7000-8000-0000000000b2';
const CURSOR = '0190d4a2-0000-7000-8000-0000000000c3';
const server = vi.hoisted(() => ({
  platformOperator: vi.fn(async () => ({ userId: 'op', role: 'owner' })),
  billingConsole: vi.fn(async () => ({ userId: 'op' })),
  getWorkspaceFacts: vi.fn(async () => ({ id: '0190d4a2-0000-7000-8000-0000000000b2', name: 'QA Blue Falcon' })),
  recordPlatform: vi.fn(async () => undefined),
  supportQueue: vi.fn(async () => ({})),
  listMessages: vi.fn(async () => ({ rows: [], total: 0, held: false, stopped: false, week: null, now: new Date() })),
  listPlatformAudit: vi.fn(async () => ({ rows: [], nextCursor: null })),
  listCompanyInvoices: vi.fn(async () => []),
  getWorkspaceSubscription: vi.fn(async () => ({ subscription: null, plans: [], today: '2026-12-30' })),
  getBillingDetails: vi.fn(async () => null),
  listDeletedSubscriptions: vi.fn(async () => []),
}));
vi.mock('@/server/operator', () => ({ ...server, getAudit: () => ({ recordPlatform: server.recordPlatform }) }));

type Page = (props: never) => Promise<unknown>;
const open = (page: Page, query: Record<string, string> = {}) =>
  page({ params: Promise.resolve({ id: FALCON }), searchParams: Promise.resolve(query) } as never);

beforeEach(() => vi.clearAllMocks());

// SAFETY: mutation check: dropped `workspaceId: workspace.id` from the Support and Messages pages, `target` from
// Activity and the id from the three Subscription reads -> that tab's case failed
describe.each([
  ['Support', SupportPage, () => [[server.supportQueue, { filter: 'all', page: 1, workspaceId: FALCON }]]],
  ['Messages', MessagesPage, () => [[server.listMessages, { filter: 'all', page: 1, workspaceId: FALCON }]]],
  ['Activity', ActivityPage, () => [[server.listPlatformAudit, { targetId: FALCON, pageSize: 10 }]]],
  [
    'Subscription',
    SubscriptionPage,
    () => [
      [server.getWorkspaceSubscription, FALCON],
      [server.getBillingDetails, FALCON],
      [server.listDeletedSubscriptions, FALCON],
    ],
  ],
] as const)('the %s tab', (_tab, page, reads) => {
  it('reads this company only', async () => {
    await open(page as Page);
    for (const [read, asked] of reads()) expect((read as typeof server.supportQueue).mock.calls).toEqual([[asked]]);
  });
});

// SAFETY: mutation check: gave openCompany the query and skipped its record on `page` -> "records a view whatever the
// address carries" failed for Invoices and payments
describe.each([
  ['Support', SupportPage, { filter: 'all' }],
  ['Messages', MessagesPage, { page: '1' }],
  ['Activity', ActivityPage, { cursor: CURSOR }],
  ['Invoices and payments', InvoicesPage, { page: '1' }],
  ['Subscription', SubscriptionPage, { page: '1' }],
] as const)('the log and the %s tab', (_tab, page, within) => {
  it('records a view whatever the address carries', async () => {
    await open(page as Page, within);
    expect(server.recordPlatform).toHaveBeenCalledExactlyOnceWith({
      actorId: 'op',
      action: 'ops.workspace_viewed',
      subject: { type: 'workspace', id: FALCON },
    });
  });
});

// SAFETY: mutation check: removed billingConsole from the two pages -> both cases failed (a view was recorded)
describe.each([
  ['Subscription', SubscriptionPage],
  ['Invoices and payments', InvoicesPage],
] as const)('the %s tab in the pilot', (_tab, page) => {
  it('is not found, and records no view', async () => {
    server.billingConsole.mockRejectedValueOnce(new Error('404'));
    await expect(open(page as Page)).rejects.toThrow('404');
    expect(server.recordPlatform).not.toHaveBeenCalled();
  });
});
