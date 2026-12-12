/** @vitest-environment jsdom */
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AddWorkLinkView } from '../domain/addLink.ts';
import { AddWorkLink } from './AddWorkLink.tsx';

// AIV-P1-469: the dialog in its states. Synthetic cast only (Tarek Mansour).
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const view = (over: Partial<AddWorkLinkView> = {}): AddWorkLinkView => ({
  open: true,
  onOpenChange: vi.fn(),
  url: '',
  onUrlChange: vi.fn(),
  origin: 'candidate',
  onOriginChange: vi.fn(),
  pending: false,
  error: null,
  onConfirm: vi.fn(),
  ...over,
});

const draw = (v: AddWorkLinkView) =>
  render(
    <IntlProvider {...intl}>
      <AddWorkLink view={v} name="Tarek Mansour" />
    </IntlProvider>,
  );

describe('AddWorkLink', () => {
  it('asks for the link and where it came from, and says adding it proves nothing about authorship', async () => {
    const v = view();
    draw(v);
    const dialog = screen.getByRole('dialog', { name: 'Add a work link' });
    expect(screen.getByLabelText('Work link')).toBeTruthy();
    screen.getByRole('radiogroup', { name: 'Where did this link come from?' });
    await userEvent.click(screen.getByRole('radio', { name: 'Found by me' }));
    expect(v.onOriginChange).toHaveBeenCalledWith('found');
    expect(dialog.textContent).toContain('not who wrote it');
    await userEvent.click(screen.getByRole('button', { name: 'Add link' }));
    expect(v.onConfirm).toHaveBeenCalledOnce();
  });

  it.each([
    ['invalidUrl', 'Enter a link that starts with https://'],
    ['exists', 'This link is already on Tarek Mansour’s evidence.'],
    ['notReadable', 'Add Tarek Mansour’s CV again to confirm it before adding a link.'],
    ['failed', 'That did not go through. Try again.'],
  ] as const)('%s shows "%s" as an alert', (error, message) => {
    draw(view({ error }));
    expect(screen.getByRole('alert').textContent).toBe(message);
  });
});
