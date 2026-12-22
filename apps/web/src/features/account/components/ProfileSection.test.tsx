// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProfileView } from '../domain/profile.ts';
import { ProfileSection } from './ProfileSection.tsx';

afterEach(cleanup);

describe('Profile form', () => {
  it('reports leaving the name, counts its characters, and shows the rest as text', async () => {
    const intl = await intlConfig('en', 'Asia/Dubai');
    const onBlur = vi.fn();
    const view = { value: 'Ayesha', onChange: vi.fn(), onBlur, invalid: true } as unknown as ProfileView;
    render(
      <IntlProvider {...intl}>
        <ProfileSection view={view} profile={{ email: 'ayesha@example.com', timeZone: 'Asia/Dubai' }} />
      </IntlProvider>,
    );
    expect(screen.getByText('6 of 120 characters')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toMatch(/^Enter a display name/);
    screen.getByLabelText('Display name').focus();
    await userEvent.tab();
    expect(onBlur).toHaveBeenCalled();
    expect(screen.getByText('ayesha@example.com').tagName).toBe('DD');
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
  });
});
