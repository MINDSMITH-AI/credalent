// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SecondPersonView, WaitingRequest } from '../domain/secondPerson.ts';
import { SecondPersonRequests } from './SecondPersonRequests.tsx';

// AIV-P2-200: the requests waiting for a second person on the console home. Synthetic names (personas.md).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const request = (over: Partial<WaitingRequest> = {}): WaitingRequest => ({
  id: '0190d4a2-0000-7000-8000-0000000000e1',
  what: 'suspend',
  subject: 'Gulf Talent Partners',
  reason: 'Unpaid invoices for 60 days',
  askedByName: 'Pia Platform',
  askedAt: new Date('2026-12-26T05:00:00Z'),
  expiresAt: new Date('2026-12-27T05:00:00Z'),
  mine: false,
  ...over,
});

function List({
  requests,
  onConfirm = async () => true,
  onRetry = () => {},
  error = null,
  preview = { changes: null, refused: false },
}: Pick<SecondPersonView, 'requests'> &
  Partial<Pick<SecondPersonView, 'onConfirm' | 'onRetry' | 'error' | 'preview'>>) {
  const [open, setOpen] = useState<SecondPersonView['open']>(null);
  return (
    <IntlProvider {...intl}>
      <SecondPersonRequests
        requests={requests}
        onRetry={onRetry}
        preview={preview}
        open={open}
        onOpen={(r, decision) => setOpen({ request: r, decision })}
        onClose={() => setOpen(null)}
        onConfirm={onConfirm}
        error={open ? error : null}
      />
    </IntlProvider>
  );
}

describe('Scenario: Nothing is waiting', () => {
  it('the list reads "Nothing is waiting for a second person."', () => {
    render(<List requests={[]} />);
    expect(screen.getByText('Nothing is waiting for a second person.')).toBeTruthy();
  });

  it('a failed load offers "Try again"', async () => {
    const onRetry = vi.fn();
    render(<List requests={null} onRetry={onRetry} />);
    expect(screen.getByRole('alert').textContent).toBe('We could not load the requests. Try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

describe('Scenario: Ask, then agree (the list and the preview)', () => {
  it('the person who asked sees "Waiting for a second person" and no button to decide', () => {
    render(<List requests={[request({ mine: true })]} />);
    const row = within(screen.getByRole('table', { name: 'Waiting for a second person' })).getAllByRole('row')[1];
    expect(row?.textContent).toContain('Suspend the workspace Gulf Talent Partners');
    expect(row?.textContent).toContain('Waiting for a second person');
    expect(screen.queryByRole('button', { name: /Agree|Refuse/ })).toBeNull();
  });

  it('a second person reads the preview first: nothing is sent until they confirm, by keyboard, with no axe violation', async () => {
    const onConfirm = vi.fn(async () => true);
    const { baseElement } = render(<List requests={[request()]} onConfirm={onConfirm} />);
    expect(
      within(screen.getByRole('table'))
        .getAllByRole('cell')
        .map((c) => c.textContent),
    ).toEqual(['Suspend the workspace Gulf Talent Partners', 'Pia Platform', '27 Dec, 09:00 Gulf time', 'AgreeRefuse']);
    screen.getByRole('button', { name: 'Agree: Suspend the workspace Gulf Talent Partners' }).focus();
    await userEvent.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'Agree: Suspend the workspace Gulf Talent Partners?' });
    expect(dialog.textContent).toContain('Pia Platform');
    expect(dialog.textContent).toContain('26 Dec, 09:00 Gulf time');
    expect(dialog.textContent).toContain('Unpaid invoices for 60 days');
    expect(dialog.textContent).toContain('This happens now, in the name of the person who asked.');
    expect(onConfirm).not.toHaveBeenCalled();
    // Focus starts on Cancel, never on the button that applies the change.
    expect(document.activeElement?.textContent).toBe('Cancel');
    expect((await axe.run(baseElement, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Agree' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('"Refuse" has its own preview, and Escape closes it with nothing sent', async () => {
    const onConfirm = vi.fn(async () => true);
    render(<List requests={[request()]} onConfirm={onConfirm} />);
    await userEvent.click(screen.getByRole('button', { name: 'Refuse: Suspend the workspace Gulf Talent Partners' }));
    const dialog = screen.getByRole('dialog', { name: 'Refuse: Suspend the workspace Gulf Talent Partners?' });
    expect(dialog.textContent).toContain('Nothing changes. The person who asked can ask again.');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('a request that can no longer be used says so in the open preview', async () => {
    render(<List requests={[request()]} onConfirm={async () => false} error="not_usable" />);
    await userEvent.click(screen.getByRole('button', { name: /^Agree/ }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Agree' }));
    expect(within(screen.getByRole('dialog')).getByRole('alert').textContent).toContain(
      'This request can no longer be used',
    );
  });

  it('a master data request shows what will change, old and new values, before Agree can be pressed', async () => {
    const edit = request({ what: 'entryState', subject: 'prompt_design', to: 'archived', reason: 'No longer used' });
    const changes = [
      {
        group: 'skills' as const,
        kind: 'edited' as const,
        id: 'prompt_design',
        name: 'Prompt design',
        fields: [{ field: 'state' as const, before: 'published', after: 'archived' }],
      },
    ];
    const { rerender } = render(<List requests={[edit]} preview="loading" />);
    const name = 'Agree: Publish master data: prompt_design moves to the state Archived';
    await userEvent.click(screen.getByRole('button', { name }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('status').textContent).toBe('Reading what will change…');
    expect((within(dialog).getByRole('button', { name: 'Agree' }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<List requests={[edit]} preview={{ changes, refused: false }} />);
    const shown = within(screen.getByRole('dialog')).getByRole('region', { name: 'What will change' });
    expect(shown.textContent).toContain('Against the live version: 0 added, 1 changed, 0 archived.');
    expect(shown.textContent).toContain('Prompt design');
    expect(shown.textContent).toContain('published');
    expect(shown.textContent).toContain('archived');
    expect(
      (within(screen.getByRole('dialog')).getByRole('button', { name: 'Agree' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('a save that would no longer go through says so, and can only be refused', async () => {
    const edit = request({ what: 'skill', subject: 'Prompt evaluation' });
    render(<List requests={[edit]} preview={{ changes: null, refused: true }} />);
    await userEvent.click(screen.getByRole('button', { name: /^Agree/ }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('alert').textContent).toContain('This can no longer be applied as it was asked');
    expect((within(dialog).getByRole('button', { name: 'Agree' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('more than ten are paged, 10 a page', async () => {
    const many = Array.from({ length: 12 }, (_, i) => request({ id: `r${i}`, subject: `Workspace ${i + 1}` }));
    render(<List requests={many} />);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(11);
    expect(screen.getByText('1–10 of 12')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
  });
});

// AIV-P2-205: a company's places and its owner. The second person reads what will happen before Agree can be pressed.
describe('Scenario: An Admin needs a second person, and Change the owner (the second person’s preview)', () => {
  const places = request({ what: 'places', subject: 'Meridian Talent', to: '12', askedByName: 'Lina H' });
  const owner = request({
    what: 'companyOwner',
    subject: 'Meridian Talent',
    reason: 'The owner left in November; nobody can hand over.',
  });
  const amounts = {
    currentNext: { amountMinor: 145_000, currency: 'AED' as const },
    next: { amountMinor: 169_000, currency: 'AED' as const },
    renewsOn: '2027-01-01',
  };

  it('more places: the places before and after and the next invoice, then Agree', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn(async () => true);
    const preview = { changes: null, refused: false, places: { used: 4, from: 10, to: 12, basedOn: 0, amounts } };
    const { container } = render(<List requests={[places]} onConfirm={onConfirm} preview={preview} />);
    expect(screen.getByRole('cell', { name: 'Give the workspace Meridian Talent 12 places' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Agree: Give the workspace Meridian Talent 12 places' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('10 now, 12 after')).toBeTruthy();
    expect(within(dialog).getByText('AED 1,690 instead of AED 1,450')).toBeTruthy();
    expect(within(dialog).getByText('Lina H')).toBeTruthy();
    expect((await axe.run(container.ownerDocument.body, { rules: { region: { enabled: false } } })).violations).toEqual(
      [],
    );
    await user.click(within(dialog).getByRole('button', { name: 'Agree' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('a change of owner: who the owner is, when they were last active, who would replace them and the 3 days', async () => {
    const user = userEvent.setup();
    const preview = {
      changes: null,
      refused: false,
      owner: {
        current: { name: 'Ayesha Perera', lastActiveAt: new Date('2026-10-02T06:00:00Z') },
        next: 'Yara R',
        waitDays: 3,
      },
    };
    render(<List requests={[owner]} preview={preview} />);
    await user.click(screen.getByRole('button', { name: 'Agree: Change the owner of the workspace Meridian Talent' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Ayesha Perera')).toBeTruthy();
    expect(within(dialog).getByText('2 Oct, 10:00 Gulf time')).toBeTruthy();
    expect(within(dialog).getByText('Yara R')).toBeTruthy();
    expect(within(dialog).getByText('The owner left in November; nobody can hand over.')).toBeTruthy();
    expect(
      within(dialog).getByText(
        'The owner gets an email and can stop it for 3 days. After that the new owner takes over and the old one becomes an admin.',
      ),
    ).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Agree' })).toHaveProperty('disabled', false);
  });

  // SAFETY: mutation check: made `mayAgree` skip the company requests (domain/secondPerson.ts) -> this test failed
  // (Agree could be pressed while the preview was loading, and for a request that would no longer go through)
  it('Agree cannot be pressed while the preview loads, when it failed, or when the change would no longer go through', async () => {
    const user = userEvent.setup();
    for (const [each, preview] of [
      [owner, 'loading'],
      [places, 'failed'],
      [owner, { changes: null, refused: true }],
    ] as const) {
      const { unmount } = render(<List requests={[each]} preview={preview} />);
      await user.click(screen.getByRole('button', { name: /^Agree:/ }));
      const dialog = screen.getByRole('dialog');
      expect(within(dialog).getByRole('button', { name: 'Agree' })).toHaveProperty('disabled', true);
      if (typeof preview === 'object')
        expect(within(dialog).getByRole('alert').textContent).toBe(
          'This can no longer be applied as it was asked: what it changes has moved on since. Refuse it, and the person can ask again.',
        );
      unmount();
    }
  });
});
