// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { rowFixture } from '../domain/invoices.fixture.ts';
import type { MessageRowView } from '../domain/messages.ts';
import type { SupportQueue } from '../domain/support.ts';
import { AuditLog } from './AuditLog.tsx';
import { CompanyInvoices } from './CompanyInvoices.tsx';
import { CompanyTabs } from './CompanyTabs.tsx';
import { MessagesList } from './MessagesList.tsx';
import { NewRequestDialog } from './SupportDialogs.tsx';
import { SupportList } from './SupportList.tsx';

// AIV-P2-245: what a company's tabs draw. Synthetic company names.
const FALCON = '0190d4a2-0000-7000-8000-0000000000b2';
const COMPANY = '/ops/workspaces/0190d4a2-0000-7000-8000-0000000000b2';
vi.mock('next/navigation', () => ({
  usePathname: () => '/ops/workspaces/0190d4a2-0000-7000-8000-0000000000b2/invoices',
}));
afterEach(cleanup);
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const violations = async (element: Element) =>
  (await axe.run(element, { rules: { 'color-contrast': { enabled: false } } })).violations.map((v) => v.id);

it('marks the tab of the address shown', () => {
  show(
    <CompanyTabs
      label="Company pages"
      tabs={[
        { href: COMPANY, label: 'Overview' },
        { href: `${COMPANY}/invoices`, label: 'Invoices and payments' },
      ]}
    />,
  );
  expect(screen.getByRole('link', { current: 'page' }).textContent).toBe('Invoices and payments');
});

it('lists invoices and credit notes with the day paid and the reference, 10 a page', async () => {
  const { container } = show(
    <CompanyInvoices
      rows={[
        rowFixture({ status: 'paid', paidOn: '2026-12-20', paidReference: 'TT-88' }),
        rowFixture({ id: 'credit', kind: 'credit_note', number: 'CR-CN-2026-0002', totalMinor: -21_000 }),
      ]}
      page={1}
      pages={2}
      total={12}
      pageSize={10}
      base={`${COMPANY}/invoices`}
    />,
  );
  const table = screen.getByRole('table', { name: 'Invoices and credit notes of this company' });
  expect(
    within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent),
  ).toEqual(['Invoice', 'Issued', 'Total incl. VAT', 'Status', 'Paid on', 'Reference', 'Actions']);
  expect(table.textContent).toContain('TT-88');
  expect(table.textContent).toContain('20 December 2026');
  expect(screen.getByText('Page 1 of 2')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Next page' }).getAttribute('href')).toBe(`${COMPANY}/invoices?page=2`);
  expect(screen.getByRole('link', { name: 'CR-CN-2026-0002' })).toBeTruthy();
  expect(await violations(container)).toEqual([]);
});

it('says so when the company has no invoices', () => {
  show(<CompanyInvoices rows={[]} page={1} pages={1} total={0} pageSize={10} base={`${COMPANY}/invoices`} />);
  expect(screen.getByText('No invoices for this company yet.')).toBeTruthy();
});

const message = (id: string, over: Partial<MessageRowView>): MessageRowView => ({
  id,
  title: `Message ${id}`,
  body: 'Synthetic.',
  kind: 'good_to_know',
  roles: ['admin'],
  scope: 'all',
  status: 'sent',
  live: false,
  sendAt: new Date('2026-11-16T06:00:00Z'),
  expected: 3,
  sent: 3,
  seen: null,
  pressed: null,
  ...over,
});
const actions = {
  ending: null,
  error: null,
  busy: false,
  onFilterChange: vi.fn(),
  onEnd: vi.fn(),
  onCancelEnd: vi.fn(),
  onConfirmEnd: vi.fn(),
};

it('says for each message whether it went to all companies or to this one, without the week’s figures', async () => {
  const { container } = show(
    <MessagesList
      view={{
        rows: [
          message('1', {}),
          message('2', { scope: 'chosen', companies: { names: ['QA Blue Falcon'], more: 0 } }),
          message('3', { scope: 'chosen', companies: { names: ['QA Blue Falcon', 'QA Palm Tech'], more: 0 } }),
        ],
        filter: 'all',
        page: 1,
        total: 3,
        held: false,
        stopped: false,
      }}
      actions={actions}
      company={`${COMPANY}/messages`}
    />,
  );
  expect(screen.getByRole('columnheader', { name: 'Sent to' })).toBeTruthy();
  for (const text of ['All companies', 'This company', 'This company and 1 other'])
    expect(screen.getByText(text)).toBeTruthy();
  expect(screen.queryByText('Turned off')).toBeNull();
  expect(await violations(container)).toEqual([]);
});

const noRequests: SupportQueue = {
  filter: 'all',
  page: 1,
  total: 0,
  pageSize: 10,
  counts: { all: 0, new: 0, mine: 0, waiting: 0, solved: 0 },
  rows: [],
  team: [{ id: 'op', name: 'Pia Platform', open: 4 }],
  me: 'op',
  figures: { answeredOnTime: null, firstAnswerMinutes: null, solvedInOneReply: null, ratings: null },
  problems: [],
};
it('shows a company’s requests without the team or today’s figures, and says when there are none', async () => {
  const { container } = show(
    <SupportList
      queue={noRequests}
      taking={false}
      notice={null}
      onTake={vi.fn()}
      onAssign={vi.fn()}
      onFilterChange={vi.fn()}
      company={`${COMPANY}/support`}
    />,
  );
  expect(screen.getByText('No requests from this company yet.')).toBeTruthy();
  expect(screen.queryByText('Pia Platform')).toBeNull();
  expect(await violations(container)).toEqual([]);
});

// SAFETY: mutation check: chose the text from `counts.all` alone -> this test failed
it('says only that none is open when the company has solved requests', () => {
  show(
    <SupportList
      queue={{ ...noRequests, counts: { ...noRequests.counts, solved: 3 } }}
      taking={false}
      notice={null}
      onTake={vi.fn()}
      onAssign={vi.fn()}
      onFilterChange={vi.fn()}
      company={`${COMPANY}/support`}
    />,
  );
  expect(screen.getByText('No open requests from this company.')).toBeTruthy();
  expect(screen.queryByText('No requests from this company yet.')).toBeNull();
});

it('leads back to the first page of a company’s activity from a later one', () => {
  show(
    <AuditLog
      table={{ status: 'ready', rows: [], filtered: false, nextHref: null, firstHref: `${COMPANY}/activity` }}
    />,
  );
  expect(screen.getByRole('link', { name: 'Previous page' }).getAttribute('href')).toBe(`${COMPANY}/activity`);
});

// SAFETY: mutation check: left the dialog's select enabled -> this test failed
it('the dialog’s company select is locked when the company is fixed', () => {
  show(
    <NewRequestDialog
      view={{
        open: true,
        fixed: true,
        form: {
          requestKey: 'k',
          workspaceId: FALCON,
          memberEmail: '',
          subject: 'broken',
          stuck: 'slow',
          title: '',
          text: '',
        },
        workspaces: [{ id: FALCON, name: 'QA Blue Falcon' }],
        error: null,
        pending: false,
        onOpenChange: vi.fn(),
        onChange: vi.fn(),
        onSubmit: vi.fn(),
      }}
    />,
  );
  const select = screen.getByRole('combobox', { name: 'Workspace' });
  expect(select.hasAttribute('disabled') || select.getAttribute('aria-disabled') === 'true').toBe(true);
  expect(select.textContent).toContain('QA Blue Falcon');
});
