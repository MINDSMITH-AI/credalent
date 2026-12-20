// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcceptView } from '@/features/invitations/domain/invitation.ts';
import { acceptInvite, declineInvite } from '@/features/invitations/services/answer.ts';
import { Accept } from './Accept.tsx';

// AIV-P2-023: the accept page with the server actions faked (they are proven against PostgreSQL in
// tests/integration/src/invitations.test.ts).
vi.mock('@/features/invitations/services/answer.ts', () => ({ acceptInvite: vi.fn(), declineInvite: vi.fn() }));
afterEach(cleanup);

const open: AcceptView = { status: 'open', jobTitle: 'QA Automation Engineer', workspaceName: 'Meridian Talent' };
const intl = await intlConfig('en', 'UTC');

const show = (view: AcceptView = open) => {
  const services = {
    acceptInvite: vi.mocked(acceptInvite).mockReset().mockResolvedValue({ status: 'accepted' }),
    declineInvite: vi.mocked(declineInvite).mockReset().mockResolvedValue({ status: 'declined' }),
  };
  const page = render(
    <IntlProvider {...intl}>
      <Accept token="synthetic-token" view={view} />
    </IntlProvider>,
  );
  return { ...page, services };
};
const yes = () => fireEvent.click(screen.getByRole('button', { name: 'Yes, consider me' }));

describe('Accept page', () => {
  it('asks for the tick before anything is sent, then accepts', async () => {
    const { services, container } = show();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
    yes();
    expect(screen.getByRole('alert').textContent).toBe('Tick the box to be considered.');
    expect(services.acceptInvite).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: /I agree that Meridian Talent/ }));
    yes();
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('You are now being considered'));
    expect(services.acceptInvite).toHaveBeenCalledExactlyOnceWith({ token: 'synthetic-token', consent: true });
  });

  it('declines without the tick', async () => {
    const { services } = show();
    fireEvent.click(screen.getByRole('button', { name: 'No, thank you' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Thank you. You have not been added.'));
    expect(services.acceptInvite).not.toHaveBeenCalled();
  });

  it('says it failed and keeps the page', async () => {
    const { services } = show();
    services.declineInvite.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'No, thank you' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Nothing changed'));
    expect(screen.getByRole('button', { name: 'Yes, consider me' })).toBeDefined();
  });

  it.each([
    ['expired', 'This invitation has expired.'],
    ['closed', 'This role is no longer open.'],
    ['used', 'This invitation has been used.'],
  ] as const)('a %s link says so and offers nothing', (status, copy) => {
    show({ status });
    expect(screen.getByRole('status').textContent).toBe(copy);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
