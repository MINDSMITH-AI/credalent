// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import type { Choices } from '@credalent/notifications';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HowWeTellYou } from '@/features/notifications/components/HowWeTellYou.tsx';
import { choicesSchema } from '@/features/notifications/domain/choices.ts';
import { useChoices } from '@/features/notifications/hooks/useChoices.ts';

// AIV-P2-182: the table and quiet time with their real controller over a faked save. What is stored, whose it is and
// what it changes are tests/integration/src/notification-inbox.test.ts.
const save = vi.hoisted(() => vi.fn(async (_choices: unknown) => {}));
vi.mock('@/features/notifications/services/notificationActions.ts', () => ({ saveNotificationChoices: save }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

const DEFAULTS: Choices = { appOff: [], emailOff: ['candidates', 'news'], quiet: true, digest: true };
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => save.mockClear());
afterEach(cleanup);

function Form() {
  return <HowWeTellYou {...useChoices(DEFAULTS)} />;
}
const show = () =>
  render(
    <IntlProvider {...intl}>
      <Form />
    </IntlProvider>,
  );
const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });

describe('How we tell you (AIV-P2-182)', () => {
  it('Scenario: Defaults: the board’s switches, security with none, and no Phone column', async () => {
    const { container } = show();
    expect(box('Evidence and answers, in the app').checked).toBe(true);
    expect(box('Evidence and answers, email').checked).toBe(true);
    expect(box('New candidates, in the app').checked).toBe(true);
    expect(box('New candidates, email').checked).toBe(false);
    expect(box('News from Credalent, email').checked).toBe(false);
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: /^19:00 to 08:00, and weekends/ }).checked).toBe(
      true,
    );
    const security = screen.getByRole('row', { name: /Sign-in and security/ });
    expect(within(security).getByText('Always on, to protect your account')).toBeDefined();
    expect(within(security).queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Phone' })).toBeNull();
    // Six subjects by two channels, and the two quiet-time switches.
    expect(screen.getAllByRole('checkbox')).toHaveLength(14);
    expect((await axe.run(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
  });

  it('every switch works by keyboard and saves the whole choice', async () => {
    show();
    const user = userEvent.setup();
    box('Interviews, email').focus();
    await user.keyboard(' ');
    expect(box('Interviews, email').checked).toBe(false);
    await vi.waitFor(() =>
      expect(save).toHaveBeenLastCalledWith({ ...DEFAULTS, emailOff: ['candidates', 'news', 'interviews'] }),
    );
    await user.click(box('New candidates, in the app'));
    await vi.waitFor(() => expect(save.mock.lastCall?.[0]).toMatchObject({ appOff: ['candidates'] }));
    await user.tab();
    expect(document.activeElement).toBe(box('New candidates, email'));
  });

  it('Scenario: States: a failed save keeps the change on screen, says so and can be saved again', async () => {
    save.mockRejectedValueOnce(new Error('offline'));
    show();
    const user = userEvent.setup();
    await user.click(box('Interviews, email'));
    expect((await screen.findByRole('alert')).textContent).toContain('That change was not saved.');
    expect(box('Interviews, email').checked).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Save again' }));
    await vi.waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(save.mock.lastCall?.[0]).toMatchObject({ emailOff: ['candidates', 'news', 'interviews'] });
  });
});

describe('what the server takes (AIV-P2-182)', () => {
  it('accepts the six subjects only', () => {
    expect(choicesSchema.parse(DEFAULTS)).toEqual(DEFAULTS);
  });
  it('refuses turning security off', () => {
    for (const channel of ['appOff', 'emailOff'])
      expect(choicesSchema.safeParse({ ...DEFAULTS, [channel]: ['security'] }).success).toBe(false);
  });
  it('refuses another member’s id', () => {
    expect(choicesSchema.safeParse({ ...DEFAULTS, userId: '0190d4a2-0000-7000-8000-0000000017a1' }).success).toBe(
      false,
    );
  });
});
