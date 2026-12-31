// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '@credalent/ui/testing';
import axe from 'axe-core';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LetPickButton,
  OfferStatus,
  RemindMe,
  TimeOfferActions,
  TimeOfferDialog,
  WithdrawTimesButton,
  WithdrawTimesDialog,
} from '@/features/interviews/components/TimeOffer.tsx';
import type { InterviewRow } from '@/features/interviews/domain/interviews.ts';
import type { OfferState } from '@/features/interviews/domain/timeOffer.ts';
import { useReminderController } from '@/features/interviews/hooks/useReminderController.ts';
import { useTimeOfferController } from '@/features/interviews/hooks/useTimeOfferController.ts';

// AIV-P1-312: the recruiter's dialog and the reminder button with their controllers, the server actions faked. The whole
// journey: tests/e2e/src/pick-time.spec.ts. Synthetic cast (personas.md).
const services = {
  previewTimeOffer: vi.fn(),
  sendTimeOffer: vi.fn(),
  withdrawTimeOffer: vi.fn(),
  copyText: vi.fn(async () => {}),
  remindAboutScorecard: vi.fn(),
};
const LINA = '0190d4a2-0000-7000-8000-0000000011aa';
const TUE = '2099-12-08T10:00:00.000Z';
const WED = '2099-12-09T06:00:00.000Z';
const row: InterviewRow = {
  id: '0190d4a2-0000-7000-9000-000000000060',
  candidate: 'Huda Al Mansoori',
  job: 'Senior AI Engineer',
  round: 1,
  roundName: null,
  interviewer: null,
  interviewerUserId: LINA,
  scheduledAt: null,
  today: false,
  status: 'to_schedule',
  dueDays: null,
  competencies: [],
  nextRound: null,
  guide: null,
  meetingUrl: null,
  meetingTool: null,
  applicationId: 'a-huda',
  jobId: 'j-ai',
  panel: null,
  ownerJoin: null,
  candidateId: 'c-huda',
  moved: false,
  plannedAt: '2026-11-10T08:00:00.000Z',
  match: null,
  client: null,
  withdrawn: false,
};
const daniel: InterviewRow = { ...row, id: '0190d4a2-0000-7000-9000-000000000061', candidate: 'Daniel Novak' };
const due: InterviewRow = { ...row, scheduledAt: '2026-12-07T04:30:00.000Z', status: 'scorecard_due' };

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  services.previewTimeOffer.mockResolvedValue({
    status: 'ready',
    offerId: 'offer-1',
    linkReason: null,
    expiresAt: WED,
  });
  services.sendTimeOffer.mockResolvedValue({ status: 'sent' });
  services.remindAboutScorecard.mockResolvedValue({ ok: true });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

type Props = {
  of?: InterviewRow;
  offers?: Record<string, OfferState>;
  now?: string;
  outbound?: boolean;
  reminded?: Record<string, 'set' | 'used'>;
};
function Harness({ of = row, offers = {}, now = '2026-12-07T05:00:00.000Z', outbound = true, reminded = {} }: Props) {
  const offer = useTimeOfferController(
    [
      { value: LINA, label: 'Lina Interviewer', jobIds: ['j-ai'] },
      { value: 'inv-1', label: 'Daniel Reyes', jobIds: ['j-ai'], pending: true },
    ],
    offers,
    services,
  );
  const reminder = useReminderController({ canInvite: outbound, reminded }, new Date(now), services);
  return (
    <TimeOfferActions value={{ offer, reminder }}>
      <OfferStatus row={of} />
      <LetPickButton row={of} times={[TUE, WED]} />
      <LetPickButton row={daniel} times={[TUE]} />
      <WithdrawTimesButton row={of} />
      <WithdrawTimesDialog view={offer.withdraw} />
      <RemindMe row={of} />
      <TimeOfferDialog view={offer} />
    </TimeOfferActions>
  );
}
const show = (props: Props = {}) =>
  render(
    <IntlProvider {...intl}>
      <Harness {...props} />
    </IntlProvider>,
  );
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

describe('Scenario: Nothing is sent before I confirm', () => {
  // SAFETY: mutation check: "Preview" called sendTimeOffer -> this test failed
  it('opens with the suggested times, checks them for the preview, and sends only on "Send times"', async () => {
    show();
    // AIV-P1-787, F102: a main action shows its icon and its words.
    const open = screen.getByRole('button', { name: 'Let Huda pick a time instead' });
    expect(open.textContent).toBe('Let Huda pick a time instead');
    expect(open.querySelector('svg')).not.toBeNull();
    await press('Let Huda pick a time instead');
    expect(screen.getAllByLabelText<HTMLInputElement>('Date').map((f) => f.value)).toEqual([
      '2099-12-08',
      '2099-12-09',
      '',
    ]);
    expect(screen.getAllByLabelText<HTMLInputElement>(/^Time \(/).map((f) => f.value)).toEqual(['14:00', '10:00', '']);
    expect(services.previewTimeOffer).not.toHaveBeenCalled();
    await press('Preview');
    const input = { interviewId: row.id, interviewerUserId: LINA, times: [TUE, WED] };
    expect(services.previewTimeOffer).toHaveBeenCalledExactlyOnceWith(input);
    const card = screen.getByRole('region', { name: 'Preview: times for Huda Al Mansoori' });
    expect(card.textContent).toContain('Not sent yet');
    expect(card.textContent).toContain('Choose your interview time: Senior AI Engineer');
    expect(card.textContent).toContain('14:00 Gulf time');
    expect(services.sendTimeOffer).not.toHaveBeenCalled();
    await press('Send times');
    expect(services.sendTimeOffer).toHaveBeenCalledExactlyOnceWith({ ...input, offerId: 'offer-1' });
    expect(await screen.findByText(/^Sent\. Huda Al Mansoori can now choose a time\./)).toBeTruthy();
  });

  it('"Change the times" goes back with what was entered, and closing sends nothing', async () => {
    show();
    await press('Let Huda pick a time instead');
    await press('Preview');
    await press('Change the times');
    expect(screen.getAllByLabelText<HTMLInputElement>('Date')[0]?.value).toBe('2099-12-08');
    await press('Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(services.sendTimeOffer).not.toHaveBeenCalled();
  });

  it('half a time is said at once; the rules of the times are the server action’s own reasons', async () => {
    show();
    await press('Let Huda pick a time instead');
    await userEvent.clear(screen.getAllByLabelText('Date')[1] as HTMLElement);
    await press('Preview');
    expect(screen.getByRole('alert').textContent).toBe('Choose a future time');
    expect(services.previewTimeOffer).not.toHaveBeenCalled();
    await userEvent.type(screen.getAllByLabelText('Date')[1] as HTMLElement, '2099-12-09');
    for (const [error, says] of [
      ['noTime', 'Choose at least one time.'],
      ['sameTime', 'Two of these times are the same. Change one.'],
      ['notInterviewing', 'The job is closed, or this candidate is no longer in it.'],
    ] as const) {
      services.previewTimeOffer.mockResolvedValueOnce({ status: 'refused', error });
      await press('Preview');
      expect(screen.getByRole('alert').textContent).toBe(says);
    }
  });

  it('a lost answer stays on the preview, and the second press is the same offer', async () => {
    services.sendTimeOffer.mockRejectedValueOnce(new Error('network'));
    show();
    await press('Let Huda pick a time instead');
    await press('Preview');
    await press('Send times');
    expect(await screen.findByText('We could not confirm this. Try again: the times are not sent twice.')).toBeTruthy();
    await press('Send times');
    expect(await screen.findByText(/^Sent\./)).toBeTruthy();
    expect(services.sendTimeOffer.mock.calls.map(([sent]) => sent.offerId)).toEqual(['offer-1', 'offer-1']);
  });
});

const inDialog = () => screen.getByRole('dialog').textContent;
/** Every way to close: Escape, the X and a press outside. */
const tryToClose = async () => {
  await userEvent.keyboard('{Escape}');
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.pointerDown(document.body);
  fireEvent.click(document.body);
};

describe('Every answer belongs to the dialog it was asked in', () => {
  it.each([
    ['preview', 'Preview', 'previewTimeOffer', { status: 'ready', offerId: 'o', linkReason: 'off', expiresAt: WED }],
    ['send', 'Make the link', 'sendTimeOffer', { status: 'linked', path: '/pick/hudas-link', reason: 'off' }],
  ] as const)(
    'the dialog does not close while the %s waits, and shows its answer',
    async (_, button, action, answer) => {
      services.previewTimeOffer.mockResolvedValue({ status: 'ready', offerId: 'o', linkReason: 'off', expiresAt: WED });
      const late = Promise.withResolvers<unknown>();
      show();
      await press('Let Huda pick a time instead');
      if (action === 'sendTimeOffer') await press('Preview');
      services[action].mockReturnValueOnce(late.promise);
      await press(button);
      if (action === 'previewTimeOffer') expect(document.activeElement?.textContent).toBe('Checking…');
      // SAFETY: mutation check: onClose closed while waiting -> this test failed
      await tryToClose();
      expect(inDialog()).toContain('Huda Al Mansoori');
      await act(async () => late.resolve(answer));
      if (action === 'sendTimeOffer') expect(screen.getByLabelText('Link to choose a time')).toBeTruthy();
      else expect(screen.getByRole('region', { name: 'Preview: times for Huda Al Mansoori' })).toBeTruthy();
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  // SAFETY: mutation check: `ask` returned the answer whatever the opening -> these tests failed (Huda's link, and her
  // preview, under Daniel's name)
  it.each([
    ['answers', 'resolve'],
    ['fails', 'reject'],
  ] as const)("Huda's late send %s after Daniel's dialog opened: nothing of it is shown", async (_, how) => {
    services.previewTimeOffer.mockResolvedValue({ status: 'ready', offerId: 'o', linkReason: 'off', expiresAt: WED });
    const late = Promise.withResolvers<unknown>();
    show();
    await press('Let Huda pick a time instead');
    await press('Preview');
    services.sendTimeOffer.mockReturnValueOnce(late.promise);
    await press('Make the link');
    fireEvent.click(screen.getByRole('button', { name: 'Let Daniel pick a time instead', hidden: true }));
    await act(async () =>
      how === 'resolve'
        ? late.resolve({ status: 'linked', path: '/pick/hudas-link', reason: 'off' })
        : late.reject(new Error('network')),
    );
    expect(inDialog()).toContain('Daniel Novak');
    expect(screen.queryByLabelText('Link to choose a time')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByLabelText('Date')).toHaveLength(3);
  });

  it.each([
    ['answers', 'resolve'],
    ['fails', 'reject'],
  ] as const)("Huda's late preview %s after Daniel's dialog opened: nothing of it is shown", async (_, how) => {
    const late = Promise.withResolvers<unknown>();
    services.previewTimeOffer.mockReturnValueOnce(late.promise);
    show();
    await press('Let Huda pick a time instead');
    await press('Preview');
    fireEvent.click(screen.getByRole('button', { name: 'Let Daniel pick a time instead', hidden: true }));
    await act(async () =>
      how === 'resolve'
        ? late.resolve({ status: 'ready', offerId: 'o', linkReason: null, expiresAt: WED })
        : late.reject(new Error('network')),
    );
    expect(screen.queryByRole('region', { name: /^Preview/ })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(inDialog()).toContain('Daniel Novak');
  });

  it('an interviewer changed while the preview loads is not the one it sends', async () => {
    const late = Promise.withResolvers<unknown>();
    services.previewTimeOffer.mockReturnValueOnce(late.promise);
    show();
    await press('Let Huda pick a time instead');
    await press('Preview');
    await chooseOption(userEvent, screen.getByLabelText('Interviewer'), '');
    await act(async () => late.resolve({ status: 'ready', offerId: 'o', linkReason: null, expiresAt: WED }));
    await press('Send times');
    expect(services.sendTimeOffer.mock.calls[0]?.[0].interviewerUserId).toBe(LINA);
  });
});

it('a time that went since the preview: back to the times, with who is busy and when', async () => {
  services.sendTimeOffer.mockResolvedValueOnce({ status: 'clash', at: WED, clashAt: WED });
  show();
  await press('Let Huda pick a time instead');
  await press('Preview');
  await press('Send times');
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Lina Interviewer already has an interview at Wed 9 Dec, 10:00 Gulf time, so Wed 9 Dec, 10:00 Gulf time cannot be offered. Choose another time.',
  );
  expect(screen.getAllByLabelText('Date')).toHaveLength(3);
});

it('Scenario: Email is off: the preview says so, and the link is shown once to copy', async () => {
  services.previewTimeOffer.mockResolvedValue({
    status: 'ready',
    offerId: 'offer-1',
    linkReason: 'off',
    expiresAt: WED,
  });
  services.sendTimeOffer.mockResolvedValue({ status: 'linked', path: '/pick/synthetic', reason: 'off' });
  show();
  await press('Let Huda pick a time instead');
  await press('Preview');
  expect(screen.getByText(/^Credalent does not send email here\./)).toBeTruthy();
  expect(screen.queryByText('Subject:')).toBeNull();
  await press('Make the link');
  const link = await screen.findByLabelText<HTMLInputElement>('Link to choose a time');
  expect(link.value).toBe(`${window.location.origin}/pick/synthetic`);
  expect(document.activeElement).toBe(link);
  await press('Copy');
  expect(services.copyText).toHaveBeenCalledExactlyOnceWith(link.value);
  expect(await screen.findByText('Copied.')).toBeTruthy();
  // Closed, it is gone.
  await userEvent.click(screen.getAllByRole('button', { name: 'Close' })[0] as HTMLElement);
  await press('Let Huda pick a time instead');
  expect(screen.queryByLabelText('Link to choose a time')).toBeNull();
});

it('a waiting offer and one with no times left are said in words', () => {
  show({ offers: { [row.id]: { state: 'waiting', until: WED } } });
  expect(screen.getByText('Waiting for a choice')).toBeTruthy();
  expect(screen.getByText('Open until Wed 9 Dec, 10:00 Gulf time')).toBeTruthy();
  cleanup();
  show({ offers: { [row.id]: { state: 'closed' } } });
  expect(screen.getByText('No times left')).toBeTruthy();
  cleanup();
  show({ offers: { [row.id]: { state: 'undelivered' } } });
  expect(screen.getByText('Email not delivered')).toBeTruthy();
  expect(screen.getByText('Offer new times.')).toBeTruthy();
});

const dialog = () => within(screen.getByRole('dialog'));

// AIV-P1-784, F108 and F109.
describe('Scenario: An open offer of times is known, and can be withdrawn after a preview', () => {
  const waiting = { [row.id]: { state: 'waiting', until: WED } } as const;

  // SAFETY: mutation check: "Withdraw the times" withdrew without its preview -> this test failed
  it('previews first, "Keep the offer" changes nothing, and the confirm withdraws and says so', async () => {
    services.withdrawTimeOffer.mockResolvedValue('withdrawn');
    show({ offers: waiting });
    await press('Withdraw the times');
    expect(
      dialog().getByText(/The link Huda Al Mansoori has stops working\. Credalent does not tell them\./),
    ).toBeTruthy();
    expect((await axe.run(screen.getByRole('dialog'))).violations).toEqual([]);
    await userEvent.click(dialog().getByRole('button', { name: 'Keep the offer' }));
    expect(services.withdrawTimeOffer).not.toHaveBeenCalled();
    await press('Withdraw the times');
    await userEvent.click(dialog().getByRole('button', { name: 'Withdraw the times' }));
    expect(services.withdrawTimeOffer).toHaveBeenCalledExactlyOnceWith({ interviewId: row.id });
    // SAFETY: mutation check: the message took no focus -> this test failed (it stayed on the button that goes)
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe('The times offered to Huda Al Mansoori are withdrawn.'),
    );
  });

  it('a time chosen meanwhile stands, and the preview says nothing was withdrawn', async () => {
    services.withdrawTimeOffer.mockResolvedValue('changed');
    show({ offers: waiting });
    await press('Withdraw the times');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Withdraw the times' }));
    expect(await screen.findByText(/^Nothing was withdrawn: a time was chosen or booked meanwhile\./)).toBeTruthy();
    expect(screen.queryByText(/are withdrawn\./)).toBeNull();
  });

  it('is offered while no time is left, as the link still opens', () => {
    show({ offers: { [row.id]: { state: 'allGone' } } });
    expect(screen.getByText('No times left')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Withdraw the times' })).toBeTruthy();
  });

  it('is not offered with no open offer', () => {
    show();
    expect(screen.queryByRole('button', { name: 'Withdraw the times' })).toBeNull();
    cleanup();
    show({ offers: { [row.id]: { state: 'closed' } } });
    expect(screen.queryByRole('button', { name: 'Withdraw the times' })).toBeNull();
  });

  it('the interviewer list says why an invited guest cannot be chosen', async () => {
    show();
    await press('Let Huda pick a time instead');
    expect(screen.queryByRole('option', { name: /Daniel Reyes/ })).toBeNull();
    expect(screen.getByText('Daniel Reyes cannot be chosen until they accept their invitation.')).toBeTruthy();
  });
});

const remindButton = () => screen.queryByRole('button', { name: 'Remind me at 17:00' });

describe('Scenario: Remind me about a scorecard', () => {
  it('asks once, then says it is set, also after a reload', async () => {
    show({ of: due });
    await press('Remind me at 17:00');
    expect(services.remindAboutScorecard).toHaveBeenCalledExactlyOnceWith({ interviewId: due.id });
    // SAFETY: mutation check: the text took no focus -> this test failed (it fell to the page)
    expect(document.activeElement).toBe(await screen.findByText('Reminder set for 17:00'));
    expect(remindButton()).toBeNull();
    cleanup();
    show({ of: due, reminded: { [due.id]: 'set' } });
    expect(screen.getByText('Reminder set for 17:00')).toBeTruthy();
    // Read again later, it takes no focus.
    expect(document.activeElement).toBe(document.body);
    expect(remindButton()).toBeNull();
  });

  it.each<[string, Props]>([
    ['it is 17:00', { of: due, now: '2026-12-07T13:00:00.000Z' }],
    ['email is off', { of: due, outbound: false }],
    ["the scorecard is somebody else's", { of: { ...due, interviewer: 'Lina Interviewer' } }],
    ['the scorecard is not due', { of: { ...due, status: 'scheduled' } }],
    ['its one reminder was sent', { of: due, reminded: { [due.id]: 'used' } }],
  ])('is not offered: %s', (_why, props) => {
    show(props);
    expect(remindButton()).toBeNull();
  });

  it('a refusal is said, and can be tried again', async () => {
    services.remindAboutScorecard.mockRejectedValueOnce(new Error('network'));
    show({ of: due });
    await press('Remind me at 17:00');
    expect(await screen.findByText('The reminder was not set. Try again.')).toBeTruthy();
    expect(document.activeElement).toBe(remindButton());
  });
});
