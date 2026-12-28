// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '@credalent/ui/testing';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompanyOwnerCard as OwnerData, CompanyPlaces, PlacesPreview } from '@/features/ops/domain/company.ts';
import { useCompanyOwnerController } from '@/features/ops/hooks/useCompanyOwnerController.ts';
import { useCompanyPlacesController } from '@/features/ops/hooks/useCompanyPlacesController.ts';
import { CompanyOwnerCard } from '@/features/ops/components/CompanyOwnerCard.tsx';
import { CompanyPlacesCard } from '@/features/ops/components/CompanyPlacesCard.tsx';

// AIV-P2-205: the "Places" and "Change the owner" cards as A-WorkspacePeople.dc.html draws them, with the states the
// ticket adds, each with its real controller. The server actions are replaced: what they do is features/ops/services/company.test.ts
// and server/operator.test.ts. Synthetic cast: "Meridian Talent" uses 4 of 10 places; Yara R is one of its admins.
afterEach(cleanup);
const actions = vi.hoisted(() => ({
  preview: vi.fn(async (_input: unknown): Promise<unknown> => null),
  give: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true, value: 'given' })),
  ask: vi.fn(async (_input: unknown): Promise<unknown> => ({ ok: true })),
}));
vi.mock('@/features/ops/services/company.ts', () => ({
  previewPlacesAction: actions.preview,
  givePlacesAction: actions.give,
  askOwnerChangeAction: actions.ask,
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const WORKSPACE = '0190d4a2-0000-7000-8000-00000000c001';
const YARA = '0190d4a2-0000-7000-8000-00000000c002';
const OMAR = '0190d4a2-0000-7000-8000-00000000c003';
const reason = 'Two recruiters join in January';
const has: CompanyPlaces = { used: 4, places: 10, alone: true, tells: true, waiting: null };
const preview: PlacesPreview = {
  used: 4,
  from: 10,
  to: 12,
  basedOn: 0,
  amounts: {
    currentNext: { amountMinor: 145_000, currency: 'AED' },
    next: { amountMinor: 169_000, currency: 'AED' },
    renewsOn: '2027-01-01',
  },
};
beforeEach(() => {
  vi.clearAllMocks();
  actions.preview.mockResolvedValue({ ok: true, value: preview });
});

function Places({ places }: { places: CompanyPlaces | null }) {
  return <CompanyPlacesCard {...useCompanyPlacesController(WORKSPACE, places)} />;
}
function Owner({ card }: { card: OwnerData }) {
  return <CompanyOwnerCard {...useCompanyOwnerController(WORKSPACE, card)} />;
}
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const clean = async (container: Element) =>
  expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
/** "One place more" twice and a reason: 12 places, ready to save. */
const chooseTwelve = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: 'One place more' }));
  await user.click(screen.getByRole('button', { name: 'One place more' }));
  await user.type(screen.getByRole('textbox', { name: 'Reason' }), reason);
};

describe('Scenario: An operator Owner adds places', () => {
  it('reads "4 of 10 used"; nothing can be saved until the number changes, and never below what the company has', async () => {
    const user = userEvent.setup();
    const { container } = show(<Places places={has} />);
    expect(screen.getByRole('heading', { name: 'Places' })).toBeTruthy();
    expect(screen.getByText(/of 10 used/).textContent).toBe('4 of 10 used');
    expect(screen.getByRole('status').textContent).toBe('10');
    expect(screen.getByRole('button', { name: 'One place less' })).toHaveProperty('disabled', true);
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'One place more' }));
    expect(screen.getByRole('button', { name: 'Save 11 places' })).toBeTruthy();
    await clean(container);
    await user.click(screen.getByRole('button', { name: 'One place less' }));
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
  });

  it('Pia chooses 12, reads the preview with the new amounts and confirms: saved, and the owner is told', async () => {
    const user = userEvent.setup();
    const { container } = show(<Places places={has} />);
    await chooseTwelve(user);
    await user.click(screen.getByRole('button', { name: 'Save 12 places' }));
    expect(actions.preview).toHaveBeenCalledExactlyOnceWith({ workspaceId: WORKSPACE, members: 12 });
    const dialog = await screen.findByRole('dialog', { name: 'Preview: give this workspace 12 places' });
    expect(within(dialog).getByText('10 now, 12 after')).toBeTruthy();
    expect(within(dialog).getByText('Next invoice before VAT, 1 January 2027')).toBeTruthy();
    expect(within(dialog).getByText('AED 1,690 instead of AED 1,450')).toBeTruthy();
    expect(within(dialog).getByText(reason)).toBeTruthy();
    expect(
      within(dialog).getByText('The workspace has these places from today. Its owner is told by email.'),
    ).toBeTruthy();
    // Nothing is given by opening the preview.
    expect(actions.give).not.toHaveBeenCalled();
    await clean(container.ownerDocument.body);
    await user.click(within(dialog).getByRole('button', { name: 'Give 12 places' }));
    expect(actions.give).toHaveBeenCalledExactlyOnceWith({
      workspaceId: WORKSPACE,
      members: 12,
      requestKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
      basedOn: 0,
      reason,
    });
    expect(await screen.findByText('Saved.')).toBeTruthy();
    expect(screen.getByText('Its owner is told by email.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Cancel in the preview gives nothing', async () => {
    const user = userEvent.setup();
    show(<Places places={has} />);
    await chooseTwelve(user);
    await user.click(screen.getByRole('button', { name: 'Save 12 places' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(actions.give).not.toHaveBeenCalled();
    expect(screen.queryByText('Saved.')).toBeNull();
  });

  it('works from the keyboard alone', async () => {
    const user = userEvent.setup();
    show(<Places places={has} />);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'One place more' }));
    await user.keyboard('{Enter}');
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Reason' }));
    await user.keyboard(reason);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Save 11 places' }));
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(actions.preview).toHaveBeenCalledExactlyOnceWith({ workspaceId: WORKSPACE, members: 11 });
  });

  it('a missing reason is said on the field and nothing is read; a refusal is said in words', async () => {
    const user = userEvent.setup();
    show(<Places places={has} />);
    await user.click(screen.getByRole('button', { name: 'One place more' }));
    await user.click(screen.getByRole('button', { name: 'Save 11 places' }));
    expect(screen.getByRole('textbox', { name: 'Reason' }).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Give a reason of at least 10 characters.')).toBeTruthy();
    expect(actions.preview).not.toHaveBeenCalled();
    await user.type(screen.getByRole('textbox', { name: 'Reason' }), reason);
    for (const [error, words] of [
      ['change_pending', 'A change of plan is still to come. Change the subscription on the workspace’s page instead.'],
      ['seats_in_use', 'Choose at least as many places as are in use.'],
      ['plan_not_on_sale', 'That did not go through. Nothing was changed. Try again.'],
    ] as const) {
      actions.preview.mockResolvedValueOnce({ ok: false, error });
      await user.click(screen.getByRole('button', { name: 'Save 11 places' }));
      expect((await screen.findByRole('alert')).textContent).toBe(words);
      expect(screen.queryByRole('dialog')).toBeNull();
    }
  });

  it('"Not available for this workspace." where there is no subscription or the pilot runs: no number, no button', () => {
    show(<Places places={null} />);
    expect(screen.getByRole('heading', { name: 'Places' })).toBeTruthy();
    expect(screen.getByText('Not available for this workspace.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText(/used/)).toBeNull();
  });

  it('where no email leaves, the preview and the note do not say the owner is told', async () => {
    const user = userEvent.setup();
    show(<Places places={{ ...has, tells: false }} />);
    await chooseTwelve(user);
    await user.click(screen.getByRole('button', { name: 'Save 12 places' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('The workspace has these places from today.')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Give 12 places' }));
    expect(await screen.findByText('Nobody is told by email here.')).toBeTruthy();
  });
});

describe('Scenario: An Admin needs a second person', () => {
  it('Lina reads the places without amounts, asks, and the card says a second person must agree', async () => {
    const user = userEvent.setup();
    actions.preview.mockResolvedValue({ ok: true, value: { ...preview, amounts: null } });
    actions.give.mockResolvedValueOnce({ ok: true, value: 'waiting' });
    show(<Places places={{ ...has, alone: false }} />);
    await chooseTwelve(user);
    await user.click(screen.getByRole('button', { name: 'Save 12 places' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('10 now, 12 after')).toBeTruthy();
    expect(within(dialog).queryByText(/invoice/)).toBeNull();
    expect(
      within(dialog).getByText('A second person must agree first. Until then the places stay as they are.'),
    ).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Ask a second person' }));
    expect(await screen.findByText('A second person must agree.')).toBeTruthy();
    expect(screen.queryByText('Saved.')).toBeNull();
    // It stays at 10.
    expect(screen.getByRole('status', { name: 'They can have' }).textContent).toBe('10');
  });
});

describe('one request per company at a time', () => {
  it('while an Admin’s request waits, the Places card shows it in place of the number to choose', async () => {
    const { container } = show(<Places places={{ ...has, alone: false, waiting: 12 }} />);
    expect(screen.getByText(/of 10 used/).textContent).toBe('4 of 10 used');
    expect(screen.getByRole('status').textContent).toContain(
      'A request for 12 places is on the console home. The places stay as they are until then.',
    );
    expect(screen.queryByRole('button')).toBeNull();
    await clean(container);
  });

  it('an operator Owner, who needs nobody, still gives places while an Admin’s request waits', () => {
    show(<Places places={{ ...has, waiting: 12 }} />);
    expect(screen.getByRole('button', { name: 'One place more' })).toBeTruthy();
  });

  it('a request to change the owner that waits is shown when the page is opened again, with nothing to press', () => {
    show(<Owner card={card({ asked: true, askedFor: 'Yara R' })} />);
    expect(screen.getByText('A second person must agree.')).toBeTruthy();
    // Whoever asks for someone else while it waits reads whose request it is.
    expect(screen.getByText(/The request that waits would make Yara R the owner\./)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});

const card = (over: Partial<OwnerData> = {}): OwnerData => ({
  admins: [
    { id: YARA, name: 'Yara R' },
    { id: OMAR, name: 'Omar Agency' },
  ],
  waiting: null,
  unavailable: null,
  waitDays: 3,
  asked: false,
  askedFor: null,
  ...over,
});
const ownerReason = 'The owner left in November; nobody can hand over.';

describe('Scenario: Change the owner', () => {
  it('Pia chooses an admin, gives a reason and asks a second person; nothing else is offered', async () => {
    const user = userEvent.setup();
    const { container } = show(<Owner card={card()} />);
    expect(screen.getByRole('heading', { name: 'Change the owner' })).toBeTruthy();
    expect(screen.getByText('Only when the owner has left and nobody can hand over.')).toBeTruthy();
    expect(
      screen.getByText(
        'At least 10 characters. The second person reads it, and it is kept in the audit log. Leave contact details out.',
      ),
    ).toBeTruthy();
    await chooseOption(user, screen.getByRole('combobox', { name: 'New owner' }), 'Omar Agency, admin');
    await clean(container);
    await user.click(screen.getByRole('button', { name: 'Ask a second person' }));
    expect(screen.getByText('Give a reason of at least 10 characters.')).toBeTruthy();
    expect(actions.ask).not.toHaveBeenCalled();
    await user.type(screen.getByRole('textbox', { name: 'Reason' }), ownerReason);
    await user.click(screen.getByRole('button', { name: 'Ask a second person' }));
    expect(actions.ask).toHaveBeenCalledExactlyOnceWith({
      workspaceId: WORKSPACE,
      toUserId: OMAR,
      reason: ownerReason,
    });
    expect(await screen.findByText('A second person must agree.')).toBeTruthy();
    expect(
      screen.getByText(
        'Once they do, the owner gets an email and can stop it for 3 days. The request is on the console home.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('works from the keyboard alone', async () => {
    const user = userEvent.setup();
    show(<Owner card={card({ admins: [{ id: YARA, name: 'Yara R' }] })} />);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'New owner' }));
    await user.tab();
    await user.keyboard(ownerReason);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Ask a second person' }));
    await user.keyboard('{Enter}');
    expect(actions.ask).toHaveBeenCalledExactlyOnceWith({
      workspaceId: WORKSPACE,
      toUserId: YARA,
      reason: ownerReason,
    });
  });

  it('a change two people agreed to is shown with its day, and no second one can be asked for', () => {
    show(
      <Owner
        card={card({
          waiting: { to: 'Yara R', applyAt: new Date('2026-12-31T09:00:00Z') },
          unavailable: 'owner_change_waiting',
        })}
      />,
    );
    expect(screen.getByText('A change is waiting.')).toBeTruthy();
    expect(
      screen.getByText('Yara R becomes the owner on 31 December 2026, unless the owner stops it before then.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('Not available.')).toBeNull();
  });

  it('the server’s refusal is said in words and nothing reads as asked', async () => {
    const user = userEvent.setup();
    actions.ask.mockResolvedValueOnce({ ok: false, error: 'not_admin' });
    show(<Owner card={card()} />);
    await user.type(screen.getByRole('textbox', { name: 'Reason' }), ownerReason);
    await user.click(screen.getByRole('button', { name: 'Ask a second person' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'That person is no longer an active admin of this workspace. Nothing was asked.',
    );
    expect(screen.queryByText('A second person must agree.')).toBeNull();
  });
});

describe('Scenario: No email, no change of owner', () => {
  it.each([
    ['owner_not_told', 'No email is sent from here, so the owner could not be told. The owner cannot be changed.'],
    ['not_admin', 'There is no active admin who could become the owner.'],
    ['no_owner', 'This workspace has no owner to replace.'],
    ['status_conflict', 'This workspace is not active.'],
    ['undo_open', 'The last owner handed over less than 7 days ago and can still undo it.'],
  ] as const)('%s: "Change owner" is unavailable and says why, with nothing to press', async (unavailable, words) => {
    const { container } = show(<Owner card={card({ unavailable })} />);
    expect(screen.getByText('Not available.')).toBeTruthy();
    expect(screen.getByText(words)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    await clean(container);
  });
});
