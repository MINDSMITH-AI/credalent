import type { OperatorRole } from '@credalent/ops';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CompanyLayout from './layout.tsx';
import ActivityLayout from './activity/layout.tsx';
import InvoicesLayout from './invoices/layout.tsx';
import MessagesLayout from './messages/layout.tsx';
import SubscriptionLayout from './subscription/layout.tsx';
import SupportLayout from './support/layout.tsx';
import PeopleLayout from './people/layout.tsx';

// AIV-P2-245 (ADR-029 point 6): one page per company. Which tabs a role is offered, that each address refuses on the
// server, and that the status change is offered only to who may make it. Synthetic ids.
const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const GULF = '0190d4a2-0000-7000-8000-0000000000b2';
const session = vi.hoisted(() => ({ role: 'owner' as OperatorRole, pilot: false }));
const statusChangeWaiting = vi.fn(async (_id: string, _change: string) => false);
const recordPlatform = vi.fn();
const getWorkspaceFacts = vi.fn(async (id: string) =>
  id === GULF ? { id: GULF, name: 'QA Blue Falcon', status: 'active', type: 'agency' } : null,
);

vi.mock('@/server/operator', async () => {
  const { operatorMay } = await import('@credalent/ops');
  const platformOperator = async (action: Parameters<typeof operatorMay>[1]) => {
    if (!operatorMay(session.role, action)) throw new Error('403');
    return { userId: PIA, role: session.role };
  };
  return {
    platformOperator,
    billingConsole: async (action: Parameters<typeof operatorMay>[1]) => {
      const operator = await platformOperator(action);
      if (session.pilot) throw new Error('404');
      return operator;
    },
    billingScreens: () => !session.pilot,
    getWorkspaceFacts: (id: string) => getWorkspaceFacts(id),
    getAudit: () => ({ recordPlatform }),
    statusChangeWaiting: (id: string, change: string) => statusChangeWaiting(id, change),
  };
});
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('404');
  },
}));

type Header = {
  change?: string;
  waiting?: boolean;
  header?: { tabs: ReactElement<{ tabs: { href: string }[] }> };
  tabs?: ReactElement<{ tabs: { href: string }[] }>;
};
const frame = async (id = GULF) => {
  const page = (await CompanyLayout({
    children: null,
    params: Promise.resolve({ id }),
  } as unknown as LayoutProps<'/ops/workspaces/[id]'>)) as ReactElement<{ children: [ReactElement<Header>, null] }>;
  const { props } = page.props.children[0];
  const tabs = (props.header ?? props).tabs?.props.tabs.map((tab) => tab.href.slice(`/ops/workspaces/${GULF}`.length));
  return { tabs, change: props.change, waiting: props.waiting };
};

const EVERY = ['', '/people', '/subscription', '/invoices', '/support', '/messages', '/activity'];

beforeEach(() => {
  vi.clearAllMocks();
  session.role = 'owner';
  session.pilot = false;
});

describe('the company page frame', () => {
  // SAFETY: mutation check: showed every tab to every role -> these cases failed
  it.each([
    ['owner', EVERY],
    ['admin', ['', '/people', '/support', '/messages', '/activity']],
    ['sales', ['', '/people']],
    ['support', ['', '/people', '/support']],
    ['quality', ['', '/activity']],
    ['view_only', ['', '/activity']],
  ] as const)('%s is offered its own tabs, in order', async (role, tabs) => {
    session.role = role;
    expect((await frame()).tabs).toEqual(tabs);
  });

  it('draws no Subscription or Invoices tab while the pilot runs', async () => {
    session.pilot = true;
    expect((await frame()).tabs).toEqual(['', '/people', '/support', '/messages', '/activity']);
  });

  it.each([
    ['owner', 'suspend'],
    ['admin', 'suspend'],
    ['support', undefined],
    ['view_only', undefined],
  ] as const)('%s: the status change offered is %s', async (role, change) => {
    session.role = role;
    expect((await frame()).change).toBe(change);
  });

  it('passes on that the change already waits for a second person (AIV-P2-237)', async () => {
    statusChangeWaiting.mockResolvedValueOnce(true);
    expect((await frame()).waiting).toBe(true);
    expect(statusChangeWaiting).toHaveBeenCalledWith(GULF, 'suspend');
  });

  it.each(['gulf', '0190d4a2-0000-7000-8000-0000000000ff'])('%s is not a company: a 404', async (id) => {
    await expect(frame(id)).rejects.toThrow('404');
  });

  it('records no view: it is run when a link is fetched ahead, the pages record', async () => {
    await frame();
    expect(recordPlatform).not.toHaveBeenCalled();
  });
});

// SAFETY: mutation check: each tab layout's platformOperator call removed in turn -> its cases failed
describe.each([
  ['People', PeopleLayout, ['owner', 'admin', 'sales', 'support']],
  ['Subscription', SubscriptionLayout, ['owner']],
  ['Invoices and payments', InvoicesLayout, ['owner']],
  ['Support', SupportLayout, ['owner', 'admin', 'support']],
  ['Messages', MessagesLayout, ['owner', 'admin', 'marketing']],
  ['Activity', ActivityLayout, ['owner', 'admin', 'quality', 'view_only']],
] as const)('the address of %s', (_tab, Layout, may) => {
  it.each(['owner', 'admin', 'sales', 'marketing', 'support', 'quality', 'view_only'] as const)(
    '%s: opened or refused',
    async (role) => {
      session.role = role;
      const opened = Layout({ children: null });
      if ((may as readonly string[]).includes(role)) await expect(opened).resolves.toBeNull();
      else await expect(opened).rejects.toThrow('403');
    },
  );
});

describe('the pilot', () => {
  it.each([SubscriptionLayout, InvoicesLayout])('the address is not found', async (Layout) => {
    session.pilot = true;
    await expect(Layout({ children: null })).rejects.toThrow('404');
  });
});
