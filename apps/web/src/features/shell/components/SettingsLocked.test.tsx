// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { SettingsLocked } from './SettingsLocked.tsx';

afterEach(cleanup);

describe('the locked settings page', () => {
  it('draws the way back before "Sign in", on screen and for Tab (AIV-P2-248)', async () => {
    render(
      <IntlProvider {...await intlConfig('en', 'Asia/Dubai')}>
        <SettingsLocked signInHref="/sign-in" />
      </IntlProvider>,
    );
    const [stay, signIn] = screen.getAllByRole('link');
    expect([stay?.getAttribute('href'), signIn?.getAttribute('href')]).toEqual(['/app', '/sign-in']);
    stay?.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(signIn);
  });
});
