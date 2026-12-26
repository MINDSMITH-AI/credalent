// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, expect, it, vi } from 'vitest';
import type { BannerView } from '../domain/notifications.ts';
import { Banner } from './Banner.tsx';

afterEach(cleanup);

// AIV-P2-190: the "act now" banner.
it('shows the message, and can be opened or put away', async () => {
  const intl = await intlConfig('en', 'Asia/Dubai');
  const banner = { id: 'n', title: 'Sign in again', body: 'Before Sunday.', action: { label: 'Open', href: '/app' } };
  const onDismiss = vi.fn();
  const { container } = render(
    <IntlProvider {...intl}>
      <Banner banner={banner as BannerView} onOpen={vi.fn()} onDismiss={onDismiss} />
    </IntlProvider>,
  );
  expect(screen.getByText('Before Sunday.')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/app');
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss this message' }));
  expect(onDismiss).toHaveBeenCalled();
  const found = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  expect(found.violations.map((v) => v.id)).toEqual([]);
});
