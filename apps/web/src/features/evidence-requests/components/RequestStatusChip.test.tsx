// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RequestStatusChip, type RequestChipState } from './RequestStatusChip.tsx';
import { RequestStatusLine } from './RequestStatusLine.tsx';

// AIV-P2-163: the one evidence request status chip, every state an icon and a word, never colour alone.
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (props: Parameters<typeof RequestStatusChip>[0]) =>
  render(
    <IntlProvider {...intl}>
      <RequestStatusChip {...props} />
    </IntlProvider>,
  );

const WORDS: [RequestChipState, string][] = [
  ['draft', 'Draft'],
  ['notSent', 'Not sent'],
  ['sentByEmail', 'Sent by email'],
  ['sentByLink', 'Sent by link'],
  ['opened', 'Opened'],
  ['answered', 'Answered'],
  ['quiet', 'Quiet'],
  ['expired', 'Expired'],
  ['notDelivered', 'Not delivered'],
  ['closed', 'Closed'],
];

describe('RequestStatusChip', () => {
  it.each(WORDS)('%s reads "%s" with its icon, and offers no step unless given one', (state, word) => {
    const { container } = show({ state });
    expect(screen.getByText(word)).toBeTruthy();
    // The icon is decorative: the word carries the meaning.
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('Expired offers "Make a new link", which opens its flow and changes nothing itself', async () => {
    const onClick = vi.fn();
    show({ state: 'expired', action: { onClick } });
    await userEvent.click(screen.getByRole('button', { name: 'Make a new link' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('Not delivered links to where it is sent again; Not sent offers "Try again"', () => {
    show({ state: 'notDelivered', action: { href: '/app#needs-you' } });
    expect(screen.getByRole('link', { name: 'Send again' }).getAttribute('href')).toBe('/app#needs-you');
    cleanup();
    show({ state: 'notSent', action: { onClick: vi.fn() } });
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('a state with no next step shows none, even when an action is passed', () => {
    show({ state: 'answered', action: { onClick: vi.fn() } });
    expect(screen.queryByRole('button')).toBeNull();
  });

  // AIV-P2-163: a hiring owner granted the job sees where the request stands and acts on nothing.
  it('read-only, the profile line shows the chip alone: no next step, no delivery detail', () => {
    render(
      <IntlProvider {...intl}>
        <RequestStatusLine state="notDelivered" failure="bounced" readOnly onNewLink={vi.fn()} />
      </IntlProvider>,
    );
    expect(screen.getByText('Not delivered')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    render(
      <IntlProvider {...intl}>
        <RequestStatusLine state="expired" failure={null} readOnly onNewLink={vi.fn()} />
      </IntlProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Make a new link' })).toBeNull();
  });
});
