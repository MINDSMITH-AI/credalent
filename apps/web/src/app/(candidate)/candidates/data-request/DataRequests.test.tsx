// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataRequests } from '@/features/candidate-account/components/DataRequests.tsx';
import { useDataRequestsController } from '@/features/candidate-account/hooks/useDataRequestsController.ts';
import { ConfirmIdentityView } from './[token]/ConfirmIdentityView.tsx';

// AIV-P5-061: the candidate's card and the emailed link's page, with their controllers. Synthetic only.

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(cleanup);

const { requestData, confirmDataRequest } = vi.hoisted(() => ({ requestData: vi.fn(), confirmDataRequest: vi.fn() }));
vi.mock('@/features/candidate-account/services/privacyRequest.ts', () => ({ requestData, confirmDataRequest }));
function Card() {
  return <DataRequests model={useDataRequestsController()} />;
}
const show = (node: React.ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const accessible = async (node: Element) =>
  expect((await axe.run(node, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);

describe('Feature: Ask for an export or a correction (AIV-P5-061)', () => {
  it('Scenario: "Export my data" says to check the email', async () => {
    requestData.mockResolvedValue('sent');
    const { container } = show(<Card />);
    await press('Export my data');
    expect(requestData.mock.calls).toEqual([[{ kind: 'export' }]]);
    expect(screen.getByRole('status').textContent).toBe('Check your email to confirm it is you.');
    await accessible(container);
  });

  it('a correction is typed in a dialog, kept when it does not go, and cleared when it does', async () => {
    requestData.mockReset().mockRejectedValueOnce(new Error('down')).mockResolvedValue('sent');
    show(<Card />);
    await press('Correct my data');
    const dialog = screen.getByRole('dialog', { name: 'Correct my data' });
    const box = within(dialog).getByRole<HTMLTextAreaElement>('textbox', { name: 'What is wrong?' });
    expect(box.maxLength).toBe(1000);
    await userEvent.type(box, 'My notice period is 30 days, not 90');
    await accessible(dialog);
    await press('Send request');
    expect(within(dialog).getByRole('status').textContent).toContain('did not go through');
    expect(box.value).toBe('My notice period is 30 days, not 90');
    await press('Send request');
    expect(requestData.mock.calls.at(-1)).toEqual([
      { kind: 'correct', description: 'My notice period is 30 days, not 90' },
    ]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Check your email to confirm it is you.');
  });
});

describe('Feature: The identity check (AIV-P5-061)', () => {
  it('Scenario: nothing is used up until the button is pressed, and it says so once', async () => {
    confirmDataRequest.mockResolvedValue('confirmed');
    const { container } = show(<ConfirmIdentityView token="token" kind="export" opened="ready" />);
    expect(confirmDataRequest).not.toHaveBeenCalled();
    await accessible(container);
    await press('Confirm');
    expect(confirmDataRequest.mock.calls).toEqual([['token']]);
    expect(screen.getByRole('status').textContent).toBe('Your identity is confirmed.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([
    ['used', 'This link has already been used.'],
    ['lapsed', 'This link has expired. Ask again from My applications.'],
  ] as const)('a %s link says so, with nothing to press', (opened, message) => {
    show(<ConfirmIdentityView token="token" kind="export" opened={opened} />);
    expect(screen.getByRole('status').textContent).toBe(message);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
