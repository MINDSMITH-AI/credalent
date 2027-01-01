// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { LockedMoreProvider } from '@credalent/ui';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ClientLinks } from '@/features/decision-pack/domain/pack.ts';
import { useShareController } from '@/features/decision-pack/hooks/useShareController.ts';
import { ClientLinksList, LinkedOnce, ShareWithClient } from '@/features/decision-pack/components/ShareWithClient.tsx';
import { PlanLink } from '@/features/plan-usage/components/PlanLink.tsx';

// AIV-P1-218: "Share pack" with 1 to 10 people, the hiring owner offered first, with its controller; the server action
// and the router are faked. One link each, all or nothing, is proven in tests/integration/src/client-share.test.ts.
const fake = vi.hoisted(() => ({ share: vi.fn(), revoke: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: fake.refresh }) }));
vi.mock('@/features/decision-pack/services/clientShare.ts', () => ({
  shareWithClient: fake.share,
  revokeClientLink: fake.revoke,
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const id = (n: number) => `0190d4a2-0000-7000-9000-${String(n).padStart(12, '0')}`;
const HASSAN = { name: 'Hassan Barakat', email: 'hassan.barakat@example.com' };
const links = (over: Partial<ClientLinks> = {}): ClientLinks => ({
  links: [],
  results: [],
  days: 14,
  expiresAt: new Date('2026-12-18T08:00:00.000Z'),
  outbound: true,
  sender: 'Ayesha Perera',
  workspace: 'Meridian Talent',
  hiringOwner: HASSAN,
  ...over,
});

function Harness({
  value,
  decided = false,
  preparing = [],
}: {
  value: ClientLinks;
  decided?: boolean;
  preparing?: string[];
}) {
  const view = useShareController({ jobId: id(1), packId: id(2) }, value.hiringOwner);
  return (
    <>
      <ShareWithClient
        view={view}
        links={value}
        pack={{ job: 'Senior AI Engineer', count: 3, competencies: 4, decided, preparing }}
      />
      <LinkedOnce view={view} />
      <ClientLinksList view={view} links={value} />
    </>
  );
}

async function open(value = links(), decided = false, preparing: string[] = []) {
  render(
    <IntlProvider {...intl}>
      <Harness value={value} decided={decided} preparing={preparing} />
    </IntlProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Share pack' }));
  const dialog = screen.getByRole('dialog', { name: 'Preview: share the pack' });
  // AIV-P1-517: the share's reason, its audit note; Confirm waits for it.
  await userEvent.type(
    within(dialog).getByRole('textbox', { name: 'Reason, recorded in the audit log' }),
    'Client review',
  );
  return dialog;
}
const row = (dialog: HTMLElement, name: string) => within(dialog).getByRole('group', { name });

describe('AIV-P1-778: a decided pack asks for no decision', () => {
  it('previews the email with the decisions, not a request for one', async () => {
    const dialog = await open(links(), true);
    expect(dialog.textContent).toContain('Shortlist with decisions: Senior AI Engineer');
    expect(dialog.textContent).not.toMatch(/your decision|choose who/i);
  });
});

describe('Scenario: R31 I am warned before sharing an unfinished page (AIV-P1-801)', () => {
  it('names whose written summary is not ready, and says nothing when all are', async () => {
    const dialog = await open(links(), false, ['Sara Al Qahtani']);
    expect(dialog.textContent).toContain('The written summary is not ready for Sara Al Qahtani.');
    cleanup();
    expect((await open()).textContent).not.toContain('not ready');
  });
});

describe('Scenario: The hiring owner is offered first', () => {
  it('lists Hassan Barakat, hiring owner, first, removable', async () => {
    const dialog = await open();
    const owner = row(dialog, 'Hassan Barakat, hiring owner');
    expect(within(owner).getByRole('textbox', { name: 'Email' })).toHaveProperty('value', HASSAN.email);
    expect(dialog.textContent).toContain('1 person gets their own link by email, with replies to you.');
  });
});

describe('Scenario: Several recipients each get their own link, after a preview', () => {
  it('adds two people and sends all three in one action', async () => {
    fake.share.mockResolvedValue({ status: 'sent' });
    const dialog = await open();
    for (const [n, name, email] of [
      [2, 'CPO, Payments', 'cpo.payments@example.com'],
      [3, 'Panel lead', 'panel.lead@example.com'],
    ] as const) {
      await userEvent.click(within(dialog).getByRole('button', { name: 'Add another person' }));
      const person = row(dialog, `Person ${n}`);
      await userEvent.type(within(person).getByRole('textbox', { name: 'Name' }), name);
      await userEvent.type(within(person).getByRole('textbox', { name: 'Email' }), email);
    }
    expect(dialog.textContent).toContain('3 people get their own link by email');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send link' }));
    expect(fake.share).toHaveBeenCalledExactlyOnceWith({
      jobId: id(1),
      packId: id(2),
      recipients: [
        HASSAN,
        { name: 'CPO, Payments', email: 'cpo.payments@example.com' },
        { name: 'Panel lead', email: 'panel.lead@example.com' },
      ],
      reason: 'Client review',
    });
  });
});

describe('Scenario: One bad recipient sends nothing', () => {
  it('names the row with "Enter a valid email address." and calls nobody', async () => {
    const dialog = await open();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add another person' }));
    const person = row(dialog, 'Person 2');
    await userEvent.type(within(person).getByRole('textbox', { name: 'Name' }), 'Panel lead');
    await userEvent.type(within(person).getByRole('textbox', { name: 'Email' }), 'not-an-address');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send link' }));
    expect(within(person).getByRole('alert').textContent).toBe('Enter a valid email address.');
    expect(within(row(dialog, 'Hassan Barakat, hiring owner')).queryByRole('alert')).toBeNull();
    expect(fake.share).not.toHaveBeenCalled();
  });

  it('an address listed twice is named on its second row, and removing a row leaves the rest', async () => {
    const dialog = await open();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add another person' }));
    const person = row(dialog, 'Person 2');
    await userEvent.type(within(person).getByRole('textbox', { name: 'Name' }), 'Hassan again');
    await userEvent.type(within(person).getByRole('textbox', { name: 'Email' }), 'HASSAN.barakat@example.com');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send link' }));
    expect(within(person).getByRole('alert').textContent).toBe('This address is already listed.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove Person 2' }));
    expect(within(dialog).queryByRole('group', { name: 'Person 2' })).toBeNull();
    expect(fake.share).not.toHaveBeenCalled();
  });
});

describe('Scenario: Email off in the pilot gives one link per person to copy', () => {
  it('says how many links, then shows a "Link to send" for each, once', async () => {
    fake.share.mockResolvedValue({
      status: 'linked',
      links: [
        { client: 'Hassan Barakat', url: 'https://credalent.example/share/a' },
        { client: 'Panel lead', url: 'https://credalent.example/share/b' },
      ],
    });
    const dialog = await open(links({ outbound: false }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add another person' }));
    const person = row(dialog, 'Person 2');
    await userEvent.type(within(person).getByRole('textbox', { name: 'Name' }), 'Panel lead');
    await userEvent.type(within(person).getByRole('textbox', { name: 'Email' }), 'panel.lead@example.com');
    expect(dialog.textContent).toContain('Sending email is off here: you get 2 links to send yourself.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create link' }));
    expect(
      screen.getByText('Sending email is off here: you get 2 links to send yourself. Each is shown only now.'),
    ).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Link to send to Hassan Barakat' })).toHaveProperty(
      'value',
      'https://credalent.example/share/a',
    );
    expect(screen.getByRole('textbox', { name: 'Link to send to Panel lead' })).toBeTruthy();
  });
});

describe('Scenario: A plan without the client page shows "Share pack" locked, with its reason', () => {
  it('says why, is marked disabled, opens no dialog and leads the owner to the plan (AIV-P5-080)', async () => {
    render(
      <IntlProvider {...intl}>
        <LockedMoreProvider value={<PlanLink />}>
          <Harness value={links({ locked: true })} />
        </LockedMoreProvider>
      </IntlProvider>,
    );
    const button = screen.getByRole('button', { name: 'Share pack' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Not in your plan. Ask your workspace’s owner, or contact Credalent.',
    );
    await userEvent.click(button);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('link', { name: 'See plan and usage' }).getAttribute('href')).toBe('/app/settings/plan');
  });
});
