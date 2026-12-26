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
}: Pick<SecondPersonView, 'requests'> & Partial<Pick<SecondPersonView, 'onConfirm' | 'onRetry' | 'error'>>) {
  const [open, setOpen] = useState<SecondPersonView['open']>(null);
  return (
    <IntlProvider {...intl}>
      <SecondPersonRequests
        requests={requests}
        onRetry={onRetry}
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

  it('more than ten are paged, 10 a page', async () => {
    const many = Array.from({ length: 12 }, (_, i) => request({ id: `r${i}`, subject: `Workspace ${i + 1}` }));
    render(<List requests={many} />);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(11);
    expect(screen.getByText('1–10 of 12')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
  });
});
