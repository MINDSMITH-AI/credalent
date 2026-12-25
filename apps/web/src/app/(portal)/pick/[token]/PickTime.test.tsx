// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PickView } from '@/features/pick-time/domain/pickTime.ts';
import PickTimeRoute from './page.tsx';
import { PickTime } from './PickTime.tsx';

// AIV-P1-312: the candidate's page. Keyboard, axe and both themes: tests/e2e/src/pick-time.spec.ts. Synthetic job.
const pick = vi.hoisted(() => vi.fn());
vi.mock('@/features/pick-time/services/pickTime.ts', () => ({ pickTime: pick }));
const load = vi.hoisted(() => vi.fn());
vi.mock('@/features/pick-time/services/loadPick.ts', () => ({ loadPick: load }));

const TUE = '2026-12-08T10:00:00.000Z';
const WED = '2026-12-09T06:00:00.000Z';
const THU = '2026-12-10T05:00:00.000Z';
const view = (gone: string[] = []): PickView => ({
  jobTitle: 'Senior AI Engineer',
  round: 1,
  roundName: null,
  minutes: 45,
  timeZone: 'Asia/Dubai',
  times: [TUE, WED, THU].map((at) => ({ at, gone: gone.includes(at) })),
});
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (page = view()) =>
  render(
    <IntlProvider {...intl}>
      <PickTime token="t" page={page} />
    </IntlProvider>,
  );
const radio = (name: RegExp) => screen.getByRole<HTMLInputElement>('radio', { name });
const book = () => fireEvent.click(screen.getByRole('button', { name: 'Book this time' }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('PickTime', () => {
  it('choosing a time books nothing; the button books it once, in Gulf time', async () => {
    const answer = Promise.withResolvers<object>();
    pick.mockReturnValueOnce(answer.promise);
    show();
    expect(screen.getByText(/^Round 1 for Senior AI Engineer\./)).toBeTruthy();
    fireEvent.click(radio(/Wednesday 9 December, 10:00/));
    expect(pick).not.toHaveBeenCalled();
    book();
    // A double press while the first is on its way.
    fireEvent.click(screen.getByRole('button', { name: 'Booking…' }));
    expect(pick).toHaveBeenCalledExactlyOnceWith({ token: 't', at: WED });
    answer.resolve({ status: 'booked', at: WED });
    expect(await screen.findByText('Booked: Wednesday 9 December, 10:00 Gulf time.')).toBeTruthy();
    expect(screen.queryByRole('radio')).toBeNull();
  });

  // AIV-P1-449: the portal layout sets Gulf time; the route shows the link's workspace's zone, clock and name alike.
  // SAFETY: mutation check: removed ZoneIntl from page.tsx -> this test failed (no "London time" radio)
  it('in a London workspace, the route reads 10:30 as "10:30 London time"', async () => {
    const page = { ...view(), timeZone: 'Europe/London', times: [{ at: '2026-12-08T10:30:00.000Z', gone: false }] };
    load.mockResolvedValueOnce({ status: 'open', page });
    render(
      <IntlProvider {...intl}>
        {await PickTimeRoute({ params: Promise.resolve({ token: 't' }), searchParams: Promise.resolve({}) })}
      </IntlProvider>,
    );
    expect(radio(/10:30 London time/)).toBeTruthy();
    expect(screen.queryByText(/Gulf time/)).toBeNull();
  });

  it('with no time chosen it asks for one and posts nothing', () => {
    show();
    book();
    expect(screen.getByRole('alert').textContent).toBe('Choose a time first.');
    expect(pick).not.toHaveBeenCalled();
  });

  it('Scenario: A time that is gone cannot be chosen, and one that goes meanwhile is said and cleared', async () => {
    pick.mockResolvedValueOnce({ status: 'taken', page: view([TUE, WED]) });
    show(view([TUE]));
    expect(radio(/Tuesday 8 December, 14:00 Gulf time ?No longer available/).disabled).toBe(true);
    fireEvent.click(radio(/Wednesday/));
    book();
    expect(await screen.findByText('That time has just gone. Choose another one.')).toBeTruthy();
    expect(radio(/Wednesday/).disabled).toBe(true);
    expect(radio(/Wednesday/).checked).toBe(false);
    expect(radio(/Thursday/).disabled).toBe(false);
  });

  it('Scenario: Every time is gone: the recruiter will send new ones, with nothing to press', () => {
    show(view([TUE, WED, THU]));
    expect(screen.getByText(/Your recruiter will send you new ones/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a link found closed by the press names no job', async () => {
    pick.mockResolvedValueOnce({ status: 'gone' });
    show();
    fireEvent.click(radio(/Wednesday/));
    book();
    expect(await screen.findByText(/^This link is not open\./)).toBeTruthy();
    expect(screen.queryByText(/Senior AI Engineer/)).toBeNull();
  });

  it('a lost answer claims nothing either way, and pressing again tells the booked time', async () => {
    pick.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ status: 'booked', at: WED });
    show();
    fireEvent.click(radio(/Wednesday/));
    book();
    expect(await screen.findByText(/^We could not confirm this\. Press the button again/)).toBeTruthy();
    expect(radio(/Wednesday/).checked).toBe(true);
    book();
    expect(await screen.findByText('Booked: Wednesday 9 December, 10:00 Gulf time.')).toBeTruthy();
  });
});
