// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiChannelCard } from '@/features/channels/components/ApiChannelCard.tsx';
import { NeedsReview } from '@/features/channels/components/NeedsReview.tsx';
import type { ChannelsData, ReviewRow } from '@/features/channels/domain/channels.ts';
import { useChannelsController } from '@/features/channels/hooks/useChannelsController.ts';

// AIV-P2-167, AIV-P2-168, AIV-P2-170, AIV-P2-172: the job page's channel cards with their controller; the server actions
// and the clipboard are faked. Synthetic data only.
vi.mock('@/features/channels/services/channels.ts', () => ({}));

afterEach(cleanup);

const JOB = '0190d4a2-0000-7000-8000-000000000001';
const row = (n: number, over: Partial<ReviewRow> = {}): ReviewRow => ({
  id: `item-${n}`,
  fileName: `logo-${n}.png`,
  fileType: 'png',
  channel: 'email',
  arrived: 'Wed 23 Dec, 10:00 Gulf time',
  reason: 'file_type',
  addable: false,
  blockedByOff: false,
  ...over,
});
const services = () => ({
  turnOnApiChannel: vi.fn().mockResolvedValue(undefined),
  turnOffApiChannel: vi.fn().mockResolvedValue(undefined),
  dismissArrival: vi.fn().mockResolvedValue(undefined),
  addWaitingArrivals: vi.fn().mockResolvedValue(undefined),
  copyText: vi.fn().mockResolvedValue(undefined),
});

function Cards({ data, fake, retry }: { data: ChannelsData; fake: ReturnType<typeof services>; retry: () => void }) {
  const view = useChannelsController(JOB, data, retry, fake);
  return (
    <>
      <ApiChannelCard view={view} jobTitle="Staff Backend Engineer" />
      <NeedsReview view={view} />
    </>
  );
}
async function show(data: Partial<ChannelsData> = {}) {
  const intl = await intlConfig('en', 'Asia/Dubai');
  const fake = services();
  const retry = vi.fn();
  render(
    <IntlProvider {...intl}>
      <Cards data={{ apiOn: false, capReached: false, review: [], ...data }} fake={fake} retry={retry} />
    </IntlProvider>,
  );
  return { user: userEvent.setup(), fake, retry };
}
// Colour contrast needs a real browser.
const violations = async () =>
  (await axe.run(document.body, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } }))
    .violations;
const button = (name: string | RegExp) => screen.getByRole('button', { name });

describe('the API channel card', () => {
  it('is off, with nothing to review and no notice; passes axe', async () => {
    await show();
    expect(screen.getByText('Off')).toBeTruthy();
    expect(screen.queryByText('Needs review')).toBeNull();
    expect(screen.queryByText(/Daily limit/)).toBeNull();
    expect(screen.queryByText(JOB)).toBeNull();
    expect(await violations()).toEqual([]);
  });

  // SAFETY: mutation check: drew the plain button whatever apiLocked said -> this test failed
  it('without api.access the switch is locked with its reason, and does nothing (AIV-P5-043)', async () => {
    const { user, fake } = await show({ apiLocked: true });
    const locked = screen.getByRole('button', { name: 'Turn on', description: /Not in your plan/ });
    expect(locked.getAttribute('aria-disabled')).toBe('true');
    await user.click(locked);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fake.turnOnApiChannel).not.toHaveBeenCalled();
    expect(await violations()).toEqual([]);
  });

  it('a channel left on by a plan that lost it says why and can still be turned off', async () => {
    await show({ apiOn: true, apiLocked: true });
    expect(screen.getByText(/Not in your plan/)).toBeTruthy();
    expect(button('Turn off').getAttribute('aria-disabled')).toBeNull();
  });

  // SAFETY: mutation check: dropped `!confirmed` from onTurnOn and the button's disabled -> this test failed
  it('turns on by keyboard only once the recruiter ticks the responsibility line', async () => {
    const { user, fake } = await show();
    button('Turn on').focus();
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog');
    const tick = within(dialog).getByRole('checkbox', {
      name: 'I am responsible for having the right to process the CVs that arrive through this channel for Staff Backend Engineer.',
    });
    const confirm = within(dialog).getByRole('button', { name: 'Turn on' });
    await user.click(confirm);
    expect(fake.turnOnApiChannel).not.toHaveBeenCalled();
    expect(await violations()).toEqual([]);
    tick.focus();
    await user.keyboard(' ');
    await user.click(confirm);
    expect(fake.turnOnApiChannel).toHaveBeenCalledExactlyOnceWith({ jobId: JOB, rightToProcessConfirmed: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows On with the job id to copy, and turns off only after its preview', async () => {
    const { user, fake } = await show({ apiOn: true });
    expect(screen.getByText('On')).toBeTruthy();
    await user.click(button('Copy'));
    expect(fake.copyText).toHaveBeenCalledWith(JOB);
    await user.click(button('Turn off'));
    expect(fake.turnOffApiChannel).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Turn off' }));
    expect(fake.turnOffApiChannel).toHaveBeenCalledExactlyOnceWith({ jobId: JOB });
  });
});

describe('Needs review', () => {
  it('lists ten a page with the reason and channel; dismiss is previewed; passes axe', async () => {
    const { user, fake } = await show({ review: Array.from({ length: 12 }, (_, i) => row(i + 1)) });
    expect(screen.getAllByRole('row')).toHaveLength(11);
    expect(screen.getAllByText('Not a PDF or Word file')).toHaveLength(10);
    expect(screen.queryByRole('button', { name: /^Add .* waiting/ })).toBeNull();
    expect(await violations()).toEqual([]);
    await user.click(button('Next page'));
    expect(screen.getAllByRole('row')).toHaveLength(3);
    button('Dismiss logo-11.png').focus();
    await user.keyboard('{Enter}');
    expect(fake.dismissArrival).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dismiss' }));
    expect(fake.dismissArrival).toHaveBeenCalledExactlyOnceWith({ jobId: JOB, arrivalId: 'item-11' });
  });

  it('Scenario: the daily limit notice, and Add is previewed with its count and adds those only', async () => {
    const waiting = [1, 2].map((n) => row(n, { fileName: `cv-${n}.pdf`, reason: 'daily_limit', addable: true }));
    const { user, fake } = await show({ capReached: true, review: [...waiting, row(3)] });
    expect(screen.getByText(/Daily limit of 100 automatic CVs reached/)).toBeTruthy();
    await user.click(button('Add 2 waiting CVs'));
    expect(screen.getByText(/2 CVs are added to this job and read/)).toBeTruthy();
    expect(fake.addWaitingArrivals).not.toHaveBeenCalled();
    await user.click(button('Add 2 CVs'));
    expect(fake.addWaitingArrivals).toHaveBeenCalledExactlyOnceWith({ jobId: JOB, arrivalIds: ['item-1', 'item-2'] });
  });

  it('says how to add a CV that waits for its channel to be turned on again', async () => {
    await show({ review: [row(1, { reason: 'not_filed', blockedByOff: true })] });
    expect(screen.getByText('Turn the channel on again to add the waiting CVs.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Add .* waiting/ })).toBeNull();
  });

  it('says "We could not load the list. Try again." with "Try again"', async () => {
    const { user, retry } = await show({ review: null });
    expect(screen.getByText('We could not load the list. Try again.')).toBeTruthy();
    expect(await violations()).toEqual([]);
    await user.click(button('Try again'));
    expect(retry).toHaveBeenCalledOnce();
  });
});
