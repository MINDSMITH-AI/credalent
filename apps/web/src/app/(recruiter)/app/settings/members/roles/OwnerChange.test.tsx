// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { OwnerChangeNotice } from '@/features/members/domain/members.ts';
import { useOwnerChangeController } from '@/features/members/hooks/useOwnerChangeController.ts';
import { OwnerChangeCard } from '@/features/members/components/OwnerChangeCard.tsx';

// AIV-P2-205: "Stop this change" for the owner two people at Credalent agreed to replace, with its real controller.
// Who may stop is the module's rule (tests/integration/src/company-owner-change.test.ts). Synthetic cast.
afterEach(cleanup);
vi.mock('@/features/members/services/memberActions.ts', () => ({ stopOwnerChange: vi.fn() }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const waiting: OwnerChangeNotice = { to: 'Yara R', applyAt: '2026-12-31T09:00:00Z' };
function Held({ change, stop }: { change: OwnerChangeNotice | null; stop: () => Promise<{ ok: boolean }> }) {
  return <OwnerChangeCard {...useOwnerChangeController(change, stop)} />;
}
const show = (change: OwnerChangeNotice | null, stop = vi.fn(async () => ({ ok: true }))) => ({
  ...render(
    <IntlProvider {...intl}>
      <Held change={change} stop={stop} />
    </IntlProvider>,
  ),
  stop,
});

describe('Scenario: The owner stops it', () => {
  it('Ayesha reads who would become the owner and the date, and stops it from the keyboard', async () => {
    const user = userEvent.setup();
    const { stop, container, rerender } = show(waiting);
    expect(screen.getByRole('heading', { name: 'Credalent is about to change the owner' })).toBeTruthy();
    expect(screen.getByText(/Two people at Credalent agreed to make Yara R the owner\./)).toBeTruthy();
    expect(
      screen.getByText('Still here? Stop it before 31 December 2026. Nothing changes before that day.'),
    ).toBeTruthy();
    expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Stop this change' }));
    await user.keyboard('{Enter}');
    expect(stop).toHaveBeenCalledOnce();
    // The page is read again and no change is left: the confirmation stays.
    rerender(
      <IntlProvider {...intl}>
        <Held change={null} stop={stop} />
      </IntlProvider>,
    );
    expect(screen.getByRole('status').textContent).toContain('You stopped the change.');
    expect(screen.getByText('You stay the owner. Nothing changes.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    // A second change that names her is shown at once, not hidden behind the first one's confirmation.
    rerender(
      <IntlProvider {...intl}>
        <Held change={{ to: 'Omar Agency', applyAt: '2027-01-09T09:00:00Z' }} stop={stop} />
      </IntlProvider>,
    );
    expect(screen.getByText(/agreed to make Omar Agency the owner\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stop this change' })).toBeTruthy();
  });

  it('a stop that did not go through says the change still waits, and can be pressed again', async () => {
    const user = userEvent.setup();
    const stop = vi.fn(async () => ({ ok: false }));
    show(waiting, stop);
    await user.click(screen.getByRole('button', { name: 'Stop this change' }));
    expect(screen.getByRole('alert').textContent).toBe('That did not go through. The change still waits. Try again.');
    stop.mockRejectedValueOnce(new Error('offline'));
    await user.click(screen.getByRole('button', { name: 'Stop this change' }));
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('with no change waiting nothing is drawn', () => {
    const { container } = show(null);
    expect(container.textContent).toBe('');
  });

  it('a second press while the first is still sent is ignored', async () => {
    const sent = Promise.withResolvers<{ ok: boolean }>();
    const stop = vi.fn(() => sent.promise);
    const { result } = renderHook(() => useOwnerChangeController(waiting, stop));
    act(() => result.current.onStop());
    act(() => result.current.onStop());
    expect(result.current.pending).toBe(true);
    await act(async () => sent.resolve({ ok: true }));
    expect(stop).toHaveBeenCalledOnce();
    expect(result.current).toMatchObject({ stopped: true, failed: false, pending: false });
  });
});
