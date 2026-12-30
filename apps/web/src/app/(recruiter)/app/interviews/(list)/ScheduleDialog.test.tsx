// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { chooseOption } from '@credalent/ui/testing';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { InterviewRow } from '@/features/interviews/domain/interviews.ts';
import type { CreateLinkResult, SendInvitationResult } from '@/features/interviews/domain/invitation.ts';
import type { ScheduleResult } from '@/features/interviews/domain/schedule.ts';
import { useScheduleController } from '@/features/interviews/hooks/useScheduleController.ts';
import { TimeOfferActions } from '@/features/interviews/components/TimeOffer.tsx';
import type { TimeOfferView } from '@/features/interviews/domain/timeOffer.ts';
import { InterviewsList } from '@/features/interviews/components/InterviewsList.tsx';

// AIV-P2-007: the Schedule dialog with its controller, the action faked. Synthetic cast only (personas.md).
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const LINA = '0190d4a2-0000-7000-8000-0000000011aa';
const GUEST = '0190d4a2-0000-7000-8000-0000000011bb';
const OTHER_JOB = '0190d4a2-0000-7000-8000-0000000011cc';
const daniel: InterviewRow = {
  id: '0190d4a2-0000-7000-9000-000000000060',
  candidate: 'Daniel Novak',
  job: 'Senior AI Engineer',
  round: 1,
  roundName: null,
  interviewer: null,
  interviewerUserId: '',
  scheduledAt: null,
  today: false,
  status: 'to_schedule',
  dueDays: null,
  competencies: ['Retrieval and evaluation'],
  nextRound: null,
  guide: null,
  meetingUrl: null,
  meetingTool: null,
  applicationId: 'a-daniel',
  jobId: 'j-ai',
  panel: null,
  ownerJoin: null,
  candidateId: 'c1',
  moved: false,
  withdrawn: false,
  plannedAt: '2026-11-10T08:00:00.000Z',
  match: null,
  client: null,
};

type Send = (input: unknown) => Promise<SendInvitationResult>;
type MakeLink = (input: unknown) => Promise<CreateLinkResult>;
type Copy = (text: string) => Promise<void>;
type Stored = { email: string | null; meetingTool: 'teams' | 'meet' | 'zoom' | null };
type Read = () => Promise<Stored | 'changed' | 'pastTime' | null>;

function Harness({
  schedule,
  send,
  row = daniel,
  makeLink,
  copy,
  canCopy = true,
  createsTeams = false,
  read,
}: {
  schedule: (input: unknown) => Promise<ScheduleResult>;
  send?: Send | undefined;
  row?: InterviewRow | undefined;
  makeLink?: MakeLink | undefined;
  copy?: Copy | undefined;
  canCopy?: boolean;
  createsTeams?: boolean;
  read?: Read | undefined;
}) {
  const view = useScheduleController(
    [
      { value: LINA, label: 'Lina Haddad', jobIds: ['j-ai'] },
      { value: GUEST, label: 'Daniel Reyes', jobIds: ['j-ai'], pending: true },
      { value: OTHER_JOB, label: 'Omar Other', jobIds: ['j-other'] },
    ],
    {
      scheduleInterview: schedule,
      rescheduleInterview: schedule,
      ...(send && { sendInterviewInvitation: send }),
      invitationRecipient: read ?? (async () => ({ email: 'daniel.novak@example.com', meetingTool: null })),
      ...(makeLink && { createInterviewLink: makeLink }),
      ...(copy && { copyText: copy }),
    },
    !!send,
    undefined,
    canCopy,
    createsTeams,
  );
  return (
    <InterviewsList
      view={{
        status: 'ready',
        view: 'ongoing',
        onViewChange: () => {},
        rows: [row],
        counts: { ongoing: 1, completed: 0, cancelled: 0 },
        people: 0,
        jobs: 0,
        schedule: view,
        meetingLink: null,
        start: { pending: false, onStart: () => {} },
        planNext: { pending: false, outcome: null, interviewId: null, onPlan: () => {} },
        panel: null,
      }}
    />
  );
}

const show = (
  schedule: (input: unknown) => Promise<ScheduleResult>,
  send?: Send,
  row?: InterviewRow,
  link?: { makeLink?: MakeLink; copy?: Copy; canCopy?: boolean; createsTeams?: boolean; read?: Read },
) =>
  render(
    <IntlProvider {...intl}>
      <Harness
        schedule={schedule}
        send={send}
        row={row}
        makeLink={link?.makeLink}
        copy={link?.copy}
        canCopy={link?.canCopy ?? true}
        createsTeams={link?.createsTeams ?? false}
        read={link?.read}
      />
    </IntlProvider>,
  );

describe('Schedule dialog', () => {
  // AIV-P1-784, F108 and F109.
  it('says an offer of times is still open, and why an invited guest is not in the list', async () => {
    const offers = { [daniel.id]: { state: 'waiting', until: '2099-12-09T06:00:00.000Z' } };
    render(
      <IntlProvider {...intl}>
        <TimeOfferActions value={{ offer: { offers } as unknown as TimeOfferView, reminder: null }}>
          <Harness schedule={vi.fn()} />
        </TimeOfferActions>
      </IntlProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Schedule Daniel Novak' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Schedule Round 1' }));
    expect(
      dialog.getByText('Daniel Novak still has times to choose from. Booking a time here closes that offer.'),
    ).toBeTruthy();
    expect(dialog.getByText('Daniel Reyes cannot be chosen until they accept their invitation.')).toBeTruthy();
    cleanup();
    show(vi.fn());
    await userEvent.click(screen.getByRole('button', { name: 'Schedule Daniel Novak' }));
    expect(screen.queryByText(/still has times to choose from/)).toBeNull();
  });

  it('asks for an interviewer, then a future time, before posting anything', async () => {
    const schedule = vi.fn(async (): Promise<ScheduleResult> => ({ ok: true }));
    show(schedule);
    await userEvent.click(screen.getByRole('button', { name: 'Schedule Daniel Novak' }));
    const dialog = screen.getByRole('dialog', { name: 'Schedule Round 1' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    expect(within(dialog).getByRole('alert').textContent).toBe('Choose an interviewer');
    await chooseOption(userEvent, within(dialog).getByLabelText('Interviewer'), LINA);
    await userEvent.type(within(dialog).getByLabelText('Date'), '2020-01-01');
    await userEvent.type(within(dialog).getByLabelText('Time (Gulf time)'), '11:00');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    expect(within(dialog).getByRole('alert').textContent).toBe('Choose a future time');
    expect(schedule).not.toHaveBeenCalled();
  });

  // AIV-P1-486
  it("Scenario: the picker lists this job's people and its guests not accepted yet, and posts the guest by invitation", async () => {
    const schedule = vi.fn(async (): Promise<ScheduleResult> => ({ ok: true }));
    show(schedule);
    await userEvent.click(screen.getByRole('button', { name: 'Schedule Daniel Novak' }));
    const dialog = screen.getByRole('dialog', { name: 'Schedule Round 1' });
    // The first interviewer is a person who can sign in; a person of another job is never offered.
    expect(within(dialog).queryByRole('option', { name: 'Daniel Reyes' })).toBeNull();
    expect(within(dialog).queryByRole('option', { name: 'Omar Other' })).toBeNull();
    await chooseOption(userEvent, within(dialog).getByLabelText('Interviewer'), LINA);
    expect(within(dialog).queryByRole('checkbox', { name: /Omar Other/ })).toBeNull();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Daniel Reyes (Invited · not accepted yet)' }));
    await userEvent.type(within(dialog).getByLabelText('Date'), '2099-11-21');
    await userEvent.type(within(dialog).getByLabelText('Time (Gulf time)'), '11:30');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    expect(schedule).toHaveBeenCalledWith(
      expect.objectContaining({ interviewerUserId: LINA, panel: [], pendingGuests: [GUEST] }),
    );
  });

  it('warns of a clash and keeps the time when asked, then says it is scheduled', async () => {
    const schedule = vi
      .fn<(input: unknown) => Promise<ScheduleResult>>()
      .mockResolvedValueOnce({
        ok: false,
        error: 'clash',
        clashes: [{ interviewerUserId: LINA, at: '2099-11-21T07:00:00.000Z' }],
      })
      .mockResolvedValueOnce({ ok: true });
    show(schedule);
    await userEvent.click(screen.getByRole('button', { name: 'Schedule Daniel Novak' }));
    const dialog = screen.getByRole('dialog');
    await chooseOption(userEvent, within(dialog).getByLabelText('Interviewer'), LINA);
    await userEvent.type(within(dialog).getByLabelText('Date'), '2099-11-21');
    await userEvent.type(within(dialog).getByLabelText('Time (Gulf time)'), '11:30');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    expect(within(dialog).getByRole('alert').textContent).toContain(
      'Lina Haddad already has an interview at this time (Sat 21 Nov, 11:00 Gulf time)',
    );
    expect(schedule).toHaveBeenLastCalledWith({
      interviewId: daniel.id,
      scheduledAt: '2099-11-21T07:30:00.000Z',
      interviewerUserId: LINA,
      panel: [],
      pendingGuests: [],
      keepClashes: [],
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep this time' }));
    expect(schedule).toHaveBeenLastCalledWith(
      expect.objectContaining({ keepClashes: [{ interviewerUserId: LINA, at: '2099-11-21T07:00:00.000Z' }] }),
    );
    // Where email is off the saved time opens the link preview (AIV-P1-307); "Not now" creates nothing.
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Scheduled.')).toBeTruthy();
  });
});

/** Fills the dialog for a future time with `link` and saves (AIV-P1-197). */
const fill = async (dialog: HTMLElement, link: string) => {
  await chooseOption(userEvent, within(dialog).getByLabelText('Interviewer'), LINA);
  await userEvent.type(within(dialog).getByLabelText('Date'), '2099-11-21');
  await userEvent.type(within(dialog).getByLabelText('Time (Gulf time)'), '11:00');
  await userEvent.type(within(dialog).getByLabelText('Meeting link (optional)'), link);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
};

describe('Schedule dialog: meeting link (AIV-P1-197)', () => {
  it('posts the link with the time', async () => {
    const schedule = vi.fn(async (): Promise<ScheduleResult> => ({ ok: true }));
    show(schedule);
    await userEvent.click(screen.getByRole('button', { name: 'Schedule Daniel Novak' }));
    await fill(screen.getByRole('dialog'), 'https://us02web.zoom.us/j/81000000000');
    expect(schedule).toHaveBeenCalledWith(
      expect.objectContaining({ meetingUrl: 'https://us02web.zoom.us/j/81000000000' }),
    );
  });

  it('refuses another host before posting, without repeating the link', async () => {
    const schedule = vi.fn(async (): Promise<ScheduleResult> => ({ ok: true }));
    show(schedule);
    await userEvent.click(screen.getByRole('button', { name: 'Schedule Daniel Novak' }));
    const dialog = screen.getByRole('dialog');
    await fill(dialog, 'http://teams.microsoft.com/l/meetup-join/19%3a0/0');
    const alert = within(dialog).getByRole('alert');
    expect(alert.textContent).toBe(
      'This is not a Teams, Google Meet or Zoom meeting link. Paste the join link from your invitation, starting https://',
    );
    expect(alert.textContent).not.toContain('meetup-join');
    expect(schedule).not.toHaveBeenCalled();
  });
});

const video: InterviewRow = { ...daniel, roundFormat: 'video_call' };
const TEAMS_BOX = 'Create a Teams meeting';
/** Opens the dialog on `row`, for a member whose Teams is connected or not. */
const openOn = async (
  row: InterviewRow,
  options: { createsTeams?: boolean; canCopy?: boolean },
  schedule = vi.fn(async (_input: unknown): Promise<ScheduleResult> => ({ ok: true })),
) => {
  show(schedule, undefined, row, options);
  await userEvent.click(screen.getByRole('button', { name: 'Schedule Daniel Novak' }));
  return { dialog: screen.getByRole('dialog'), schedule };
};
const saveAt14 = async (dialog: HTMLElement) => {
  await chooseOption(userEvent, within(dialog).getByLabelText('Interviewer'), LINA);
  await userEvent.type(within(dialog).getByLabelText('Date'), '2099-11-21');
  await userEvent.type(within(dialog).getByLabelText('Time (Gulf time)'), '14:00');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
};

describe('Schedule dialog: Create a Teams meeting (AIV-P1-198)', () => {
  it('Scenario: Scheduling creates the Teams meeting: ticked for a video round, and posted', async () => {
    const { dialog, schedule } = await openOn(video, { createsTeams: true });
    const box = within(dialog).getByRole('checkbox', { name: TEAMS_BOX });
    expect((box as HTMLInputElement).checked).toBe(true);
    expect(dialog.textContent).toContain(
      'Credalent adds a Teams meeting to your calendar with you as organiser. Nobody is invited.',
    );
    await saveAt14(dialog);
    expect(schedule).toHaveBeenCalledWith(expect.objectContaining({ createMeeting: true }));
  });

  it('a pasted link takes its place, and an unticked box posts nothing', async () => {
    const { dialog, schedule } = await openOn(video, { createsTeams: true });
    const link = within(dialog).getByLabelText('Meeting link (optional)');
    await userEvent.type(link, 'https://us02web.zoom.us/j/81000000000');
    expect(within(dialog).queryByRole('checkbox', { name: TEAMS_BOX })).toBeNull();
    await userEvent.clear(link);
    await userEvent.click(within(dialog).getByRole('checkbox', { name: TEAMS_BOX }));
    await saveAt14(dialog);
    expect(schedule.mock.calls[0]?.[0]).not.toHaveProperty('createMeeting');
  });

  it.each([
    ['a member whose Teams is not connected', video, false],
    ['a phone round', { ...daniel, roundFormat: 'phone' as const }, true],
  ])('%s sees only "Meeting link"', async (_who, row, createsTeams) => {
    const { dialog } = await openOn(row, { createsTeams });
    expect(within(dialog).queryByRole('checkbox', { name: TEAMS_BOX })).toBeNull();
    expect(within(dialog).getByLabelText('Meeting link (optional)')).toBeTruthy();
  });

  it.each([
    ['not_created', 'Teams could not create the meeting. Paste the link from your Teams invitation.'],
    ['reconnect', 'Reconnect Microsoft Teams in your account to create meetings.'],
  ] as const)('Scenario: Creating the meeting falls back to pasting a link: %s', async (teams, message) => {
    const { dialog } = await openOn(
      video,
      { createsTeams: true },
      vi.fn(async () => ({ ok: true as const, teams })),
    );
    await saveAt14(dialog);
    expect(within(dialog).getByRole('alert').textContent).toContain(message);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Not now' }));
    // The dialog is gone; the list still says it.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Scheduled.')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain(message);
  });
});

/** Saves next 3 Dec at 11:00 with email on, and returns the invitation preview that follows. */
const saved = async (send: Send, row?: InterviewRow) => {
  show(async () => ({ ok: true }), send, row);
  await userEvent.click(screen.getByRole('button', { name: 'Schedule Daniel Novak' }));
  const dialog = screen.getByRole('dialog');
  await chooseOption(userEvent, within(dialog).getByLabelText('Interviewer'), LINA);
  await userEvent.type(within(dialog).getByLabelText('Date'), '2099-12-03');
  await userEvent.type(within(dialog).getByLabelText('Time (Gulf time)'), '11:00');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
  return within(dialog).getByRole('region', { name: 'Preview: invitation to Daniel Novak' });
};

// The dialog's row is as it was before the save: the preview draws the call from the interview as stored.
const previewAfter = async (
  link: string,
  read: Read,
  schedule: () => Promise<ScheduleResult> = async (): Promise<ScheduleResult> => ({ ok: true }),
) => {
  show(schedule, vi.fn(), { ...daniel, roundFormat: 'video_call' }, { read, createsTeams: true });
  await userEvent.click(screen.getByRole('button', { name: 'Schedule Daniel Novak' }));
  const dialog = screen.getByRole('dialog');
  await chooseOption(userEvent, within(dialog).getByLabelText('Interviewer'), LINA);
  await userEvent.type(within(dialog).getByLabelText('Date'), '2099-12-03');
  await userEvent.type(within(dialog).getByLabelText('Time (Gulf time)'), '11:00');
  if (link) await userEvent.type(within(dialog).getByLabelText('Meeting link (optional)'), link);
  await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
  return within(dialog).getByRole('region', { name: 'Preview: invitation to Daniel Novak' });
};
const stored = (meetingTool: 'zoom' | null) => async () => ({ email: 'daniel.novak@example.com', meetingTool });

const sendButton = (card: HTMLElement) =>
  within(card).getByRole('button', { name: 'Send invitation' }) as HTMLButtonElement;

// AIV-P2-090: where email can be sent, a saved time turns the dialog into the candidate's invitation preview.
describe('Schedule dialog: the invitation preview (AIV-P2-090)', () => {
  it('Scenario: The invitation is drafted as a preview', async () => {
    const card = await saved(vi.fn());
    const text = card.textContent ?? '';
    expect(text).toContain('Not sent yet');
    expect(text).toContain('An update on your application: Senior AI Engineer');
    expect(text).toContain('WithLina Haddad');
    expect(text).toContain('WhenThursday 3 December 2099, 11:00 Gulf time');
    expect(text).toContain('LengthAbout 45 minutes');
    expect(text).toContain('Reply to this email if this time does not suit you.');
    expect(text).not.toMatch(/choose a time/i);
    expect(within(card).getByRole('button', { name: 'Send invitation' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Not now' })).toBeTruthy();
  });

  // Nothing is sent before the person has seen who gets it.
  it('AIV-P1-774: "Send invitation" waits until the address is on screen', async () => {
    const answers: ((stored: Stored) => void)[] = [];
    const card = await previewAfter('', () => new Promise((resolve) => answers.push(resolve)));
    expect(card.textContent).toContain('ToReading…');
    expect(sendButton(card).disabled).toBe(true);
    answers[0]?.({ email: 'daniel.novak@example.com', meetingTool: null });
    await waitFor(() => expect(sendButton(card).disabled).toBe(false));
    expect(card.textContent).toContain('Todaniel.novak@example.com');
  });

  it.each([
    ['changed', 'This interview has changed. Reload the page to see it.'],
    ['pastTime', 'This time has passed. Choose a new time first.'],
  ] as const)('AIV-P1-774: says why nothing can be sent when the slot reads %s', async (why, message) => {
    const card = await previewAfter('', async () => why);
    expect((await within(card).findByRole('alert')).textContent).toBe(message);
    expect(sendButton(card).disabled).toBe(true);
  });

  it('AIV-P1-774: a link pasted in the same dialog is in the preview, with who gets it', async () => {
    const card = await previewAfter('https://us02web.zoom.us/j/81000000000', stored('zoom'));
    await waitFor(() => expect(card.textContent).toContain('Todaniel.novak@example.com'));
    expect(card.textContent).toContain('Your interview is a Zoom call.');
    expect(card.textContent).toContain('the link to join the call');
  });

  it('AIV-P1-774: a Teams meeting that could not be created promises no call', async () => {
    const card = await previewAfter('', stored(null), async (): Promise<ScheduleResult> => ({
      ok: true,
      teams: 'not_created',
    }));
    await waitFor(() => expect(card.textContent).toContain('Your interview page shows the time and a few guidelines.'));
    expect(card.textContent).not.toContain('join the call');
    expect(card.textContent).not.toContain('Your interview is a');
  });

  it.each([
    [
      'no address is on record',
      async (): ReturnType<Read> => ({ email: null, meetingTool: null }),
      'ToNo email address on record',
    ],
    ['the read fails', async () => Promise.reject(new Error('offline')), 'ToCould not be read'],
    ['the slot is not answered for', async (): ReturnType<Read> => null, 'ToCould not be read'],
  ] as const)('AIV-P1-774: says so in the "To" row when %s', async (_why, read, row) => {
    const card = await previewAfter('', read);
    await waitFor(() => expect(card.textContent).toContain(row));
    // Unread, nothing is said of the call: either line could contradict the email.
    if (row.endsWith('read')) expect(card.textContent).not.toContain('Your interview page shows');
  });

  it('Scenario: Not now contacts nobody', async () => {
    const send = vi.fn<Send>();
    const card = await saved(send);
    // SAFETY: mutation check: called onSendInvitation from onNotNow -> this test failed (send was called)
    await userEvent.click(within(card).getByRole('button', { name: 'Not now' }));
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Scheduled. The interviewer has the scorecard link and a calendar file.')).toBeTruthy();
  });

  it('Scenario: Send invitation sends the slot shown, then says it is sent; a refusal stays in the card', async () => {
    const send = vi
      .fn<Send>()
      .mockResolvedValueOnce({ ok: false, error: 'noEmail' })
      .mockResolvedValueOnce({ ok: true });
    const card = await saved(send);
    await userEvent.click(within(card).getByRole('button', { name: 'Send invitation' }));
    expect(within(card).getByRole('alert').textContent).toBe('There is no email address for this candidate.');
    await userEvent.click(within(card).getByRole('button', { name: 'Send invitation' }));
    expect(send).toHaveBeenLastCalledWith({ interviewId: daniel.id, scheduledAt: '2099-12-03T07:00:00.000Z' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Sent.')).toBeTruthy();
  });
});

/** Picks 23 Nov at 11:00 in the Reschedule dialog and saves. */
const save = async (dialog: HTMLElement) => {
  fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2099-11-23' } });
  fireEvent.change(within(dialog).getByLabelText('Time (Gulf time)'), { target: { value: '11:00' } });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Reschedule' }));
};

// AIV-P1-310: the same dialog on an interview that has a time.
// A booked row's actions after the first are in its "More actions" menu (AIV-P1-694).
const openMenu = () =>
  userEvent.click(screen.getByRole('button', { name: 'More actions for the interview with Daniel Novak' }));
const choose = async (name: string) => {
  await openMenu();
  await userEvent.click(screen.getByRole('menuitem', { name }));
};

describe('Reschedule', () => {
  const booked: InterviewRow = {
    ...daniel,
    status: 'scheduled',
    interviewer: 'Rami Panel',
    interviewerUserId: LINA,
    scheduledAt: '2099-11-20T10:00:00.000Z',
    panel: { submitted: 0, of: 2 },
  };
  const open = async (move: (input: unknown) => Promise<ScheduleResult>, send?: Send) => {
    show(move, send, booked);
    await choose('Reschedule Daniel Novak');
    return screen.getByRole('dialog', { name: 'Reschedule Round 1' });
  };

  it('opens on the booked time with no interviewer or link to change, and posts the old and the new time', async () => {
    const move = vi.fn(async (): Promise<ScheduleResult> => ({ ok: true }));
    const dialog = await open(move);
    expect(dialog.textContent).toContain('Booked for Fri 20 Nov, 14:00 Gulf time with Rami Panel.');
    expect(dialog.textContent).toContain('All 2 interviewers in this round move together.');
    expect(within(dialog).queryByLabelText('Interviewer')).toBeNull();
    expect(within(dialog).queryByLabelText('Meeting link (optional)')).toBeNull();
    await save(dialog);
    expect(move).toHaveBeenCalledWith({
      interviewId: daniel.id,
      from: '2099-11-20T10:00:00.000Z',
      scheduledAt: '2099-11-23T07:00:00.000Z',
      keepClashes: [],
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Not now' }));
    expect(screen.getByText('Rescheduled.')).toBeTruthy();
  });

  it('says someone else moved it, and stays open', async () => {
    const dialog = await open(async () => ({ ok: false, error: 'movedMeanwhile' }));
    await save(dialog);
    expect(within(dialog).getByRole('alert').textContent).toContain(
      'Someone changed this interview after you opened it. Reload the page to see it.',
    );
  });

  it('names every interviewer with a clash, and the one who is not on the job with what to do', async () => {
    const other = '0190d4a2-0000-7000-8000-0000000022bb'; // no longer an active member, so not in the dialog's options
    const dialog = await open(
      vi
        .fn<(input: unknown) => Promise<ScheduleResult>>()
        .mockResolvedValueOnce({
          ok: false,
          error: 'clash',
          clashes: [
            { interviewerUserId: LINA, at: '2099-11-23T07:00:00.000Z' },
            { interviewerUserId: other, at: '2099-11-23T07:30:00.000Z' },
          ],
        })
        .mockResolvedValueOnce({ ok: false, error: 'notOnJob', interviewerUserId: LINA }),
    );
    await save(dialog);
    const warning = within(dialog).getByRole('alert').textContent;
    expect(warning).toContain('Lina Haddad already has an interview at this time (Mon 23 Nov, 11:00 Gulf time).');
    expect(warning).toContain('An interviewer already has an interview at this time (Mon 23 Nov, 11:30 Gulf time).');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep this time' }));
    // Scenario: One message at a time (AIV-P1-313): the refusal takes the place of the clash warning.
    expect(within(dialog).getAllByRole('alert')).toHaveLength(1);
    expect(within(dialog).getByRole('alert').textContent).toBe(
      'Lina Haddad can no longer see this job. Give them the job in Team, or, if others interview in this round, mark them Not taking part.',
    );
  });

  it('a clash that appears before the answer is warned of too, and the next "Keep this time" keeps both (AIV-P1-313)', async () => {
    const linas = { interviewerUserId: LINA, at: '2099-11-23T07:00:00.000Z' };
    const others = { interviewerUserId: '0190d4a2-0000-7000-8000-0000000022bb', at: '2099-11-23T07:30:00.000Z' };
    const move = vi
      .fn<(input: unknown) => Promise<ScheduleResult>>()
      .mockResolvedValueOnce({ ok: false, error: 'clash', clashes: [linas] })
      .mockResolvedValueOnce({ ok: false, error: 'clash', clashes: [linas, others] })
      .mockResolvedValueOnce({ ok: true });
    const dialog = await open(move);
    await save(dialog);
    const keep = () => userEvent.click(within(dialog).getByRole('button', { name: 'Keep this time' }));
    await keep();
    expect(within(dialog).getByRole('alert').textContent).toMatch(/Lina Haddad .*An interviewer /);
    await keep();
    expect(move.mock.calls.map(([posted]) => (posted as { keepClashes: unknown }).keepClashes)).toEqual([
      [],
      [linas],
      [linas, others],
    ]);
  });

  it('then offers the invitation, saying one already sent shows the old time; "Not now" sends nothing', async () => {
    const send = vi.fn<Send>();
    const dialog = await open(async () => ({ ok: true }), send);
    await save(dialog);
    const card = within(dialog).getByRole('region', { name: 'Preview: invitation to Daniel Novak' });
    expect(card.textContent).toContain('An invitation you already sent shows the old time.');
    await userEvent.click(within(card).getByRole('button', { name: 'Not now' }));
    expect(send).not.toHaveBeenCalled();
    expect(screen.getByText('Rescheduled. Each interviewer has an updated calendar file.')).toBeTruthy();
  });

  it('where email is off, the link preview says the old link no longer opens, not that an invitation shows the old time', async () => {
    const dialog = await open(async () => ({ ok: true }));
    await save(dialog);
    const card = within(dialog).getByRole('region', { name: 'Preview: invitation to Daniel Novak' });
    expect(card.textContent).toContain('The old link no longer opens.');
    expect(card.textContent).not.toContain('An invitation you already sent');
  });

  it('is not offered once the interview has started', () => {
    show(async () => ({ ok: true }), undefined, { ...booked, status: 'in_progress' });
    expect(screen.queryByRole('menuitem', { name: 'Reschedule Daniel Novak' })).toBeNull();
  });
});

// AIV-P1-307: where Credalent's email is off, the same preview creates the link, and the recruiter copies it.
describe('Schedule dialog: copy the interview link when email is off (AIV-P1-307)', () => {
  const URL = 'https://credalent.example/i/c3ludGhldGljLWxpbmstdG9rZW4';
  const TEXT = 'Dear Daniel,\n\nOpen your interview page:\nhttps://credalent.example/i/c3ludGhldGljLWxpbmstdG9rZW4';
  const booked: InterviewRow = {
    ...daniel,
    status: 'scheduled',
    interviewer: 'Rami Panel',
    interviewerUserId: LINA,
    scheduledAt: '2099-12-03T07:00:00.000Z',
  };
  const draft = async (link: { makeLink: MakeLink; copy?: Copy }) => {
    show(async () => ({ ok: true }), undefined, undefined, link);
    await userEvent.click(screen.getByRole('button', { name: 'Schedule Daniel Novak' }));
    const dialog = screen.getByRole('dialog');
    await chooseOption(userEvent, within(dialog).getByLabelText('Interviewer'), LINA);
    await userEvent.type(within(dialog).getByLabelText('Date'), '2099-12-03');
    await userEvent.type(within(dialog).getByLabelText('Time (Gulf time)'), '11:00');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    return within(dialog).getByRole('region', { name: 'Preview: invitation to Daniel Novak' });
  };

  it('Scenario: the same preview, with "Create link" and no "Send invitation"; "Not now" creates nothing', async () => {
    const makeLink = vi.fn<MakeLink>();
    const card = await draft({ makeLink });
    expect(within(card).getByRole('button', { name: 'Create link' })).toBeTruthy();
    expect(within(card).queryByRole('button', { name: 'Send invitation' })).toBeNull();
    expect(card.textContent).not.toContain('Subject:');
    await userEvent.click(within(card).getByRole('button', { name: 'Not now' }));
    expect(makeLink).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Scenario: the link and the text are shown once, each with Copy, and gone when the panel closes', async () => {
    const makeLink = vi.fn<MakeLink>(async () => ({ ok: true, url: URL, text: TEXT }));
    const copy = vi.fn<Copy>(async () => undefined);
    const card = await draft({ makeLink, copy });
    await userEvent.click(within(card).getByRole('button', { name: 'Create link' }));
    expect(makeLink).toHaveBeenCalledExactlyOnceWith({
      interviewId: daniel.id,
      scheduledAt: '2099-12-03T07:00:00.000Z',
    });
    const dialog = screen.getByRole('dialog');
    expect((within(dialog).getByLabelText('Link to the interview page') as HTMLInputElement).value).toBe(URL);
    expect((within(dialog).getByLabelText('Invitation text to send with it') as HTMLTextAreaElement).value).toBe(TEXT);
    expect(
      within(dialog).getByText('Shown once. Send it to Daniel Novak yourself. Credalent has not emailed it.'),
    ).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Copy the link' }));
    expect(copy).toHaveBeenLastCalledWith(URL);
    expect(within(dialog).getByText('Link copied.')).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Copy the invitation text' }));
    expect(copy).toHaveBeenLastCalledWith(TEXT);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Link created. Send it to the candidate yourself.')).toBeTruthy();
    // Shown once: nothing of it stays on the page, or in storage.
    expect(document.body.textContent).not.toContain(URL);
    expect(localStorage.length + sessionStorage.length).toBe(0);
  });

  it('says so when it cannot copy, with the text still there to select', async () => {
    const copy = vi.fn<Copy>(async () => {
      throw new Error('denied');
    });
    const card = await draft({ makeLink: async () => ({ ok: true, url: URL, text: TEXT }), copy });
    await userEvent.click(within(card).getByRole('button', { name: 'Create link' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Copy the link' }));
    expect(screen.getByText('That could not be copied. Select the text and copy it yourself.')).toBeTruthy();
  });

  it.each([
    ['pastTime', 'This time has passed. Choose a new time first.'],
    ['changed', 'This interview has changed. Reload the page to see it.'],
    ['failed', 'The link was not created. Try again.'],
  ] as const)('Scenario Outline: %s shows "%s" and creates no link', async (error, message) => {
    const card = await draft({ makeLink: async () => ({ ok: false, error }) });
    await userEvent.click(within(card).getByRole('button', { name: 'Create link' }));
    expect(within(card).getByRole('alert').textContent).toBe(message);
    expect(screen.queryByLabelText('Link to the interview page')).toBeNull();
  });

  it('Scenario: "Create interview link" on a booked row opens the same preview, and "Make a new link" once one exists', async () => {
    const makeLink = vi.fn<MakeLink>(async () => ({ ok: true, url: URL, text: TEXT }));
    show(async () => ({ ok: true }), undefined, booked, { makeLink });
    await choose('Create interview link for Daniel Novak');
    const card = within(screen.getByRole('dialog')).getByRole('region', {
      name: 'Preview: invitation to Daniel Novak',
    });
    await userEvent.click(within(card).getByRole('button', { name: 'Create link' }));
    expect(makeLink).toHaveBeenCalledExactlyOnceWith({
      interviewId: daniel.id,
      scheduledAt: '2099-12-03T07:00:00.000Z',
    });
    cleanup();
    show(async () => ({ ok: true }), undefined, { ...booked, linkOpen: true });
    expect(screen.getByText('Link created, not emailed')).toBeTruthy();
    await openMenu();
    expect(screen.getByRole('menuitem', { name: 'Make a new link for Daniel Novak' })).toBeTruthy();
  });

  // SAFETY: mutation check: ignored canCopy (offered "Create link" with no email key or origin) -> this test failed
  it('where email is off and no link can be made (no key or origin), the row offers none and a saved time just closes', async () => {
    show(async () => ({ ok: true }), undefined, booked, { canCopy: false });
    expect(screen.queryByRole('button', { name: /interview link/i })).toBeNull();
    cleanup();
    show(async () => ({ ok: true }), undefined, undefined, { canCopy: false });
    await userEvent.click(screen.getByRole('button', { name: 'Schedule Daniel Novak' }));
    const dialog = screen.getByRole('dialog');
    await chooseOption(userEvent, within(dialog).getByLabelText('Interviewer'), LINA);
    await userEvent.type(within(dialog).getByLabelText('Date'), '2099-12-03');
    await userEvent.type(within(dialog).getByLabelText('Time (Gulf time)'), '11:00');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Scheduled.')).toBeTruthy();
  });

  it('where email is on, the row offers no link: the invitation is sent instead', () => {
    show(async () => ({ ok: true }), vi.fn<Send>(), booked);
    expect(screen.queryByRole('button', { name: /interview link/i })).toBeNull();
  });
});

// AIV-P1-717: from global Interviews the job is chosen first; candidates appear only after that.
function Picker({ rows }: { rows: InterviewRow[] }) {
  const view = useScheduleController([{ value: LINA, label: 'Lina Haddad', jobIds: ['j-ai', 'j-qa'] }]);
  return (
    <>
      <button type="button" onClick={() => view.onPick(rows)}>
        open
      </button>
      <InterviewsList
        view={{
          status: 'ready',
          view: 'ongoing',
          onViewChange: () => {},
          rows: [],
          counts: { ongoing: 0, completed: 0, cancelled: 0 },
          people: 0,
          jobs: 0,
          schedule: view,
          meetingLink: null,
          start: { pending: false, onStart: () => {} },
          planNext: { pending: false, outcome: null, interviewId: null, onPlan: () => {} },
          panel: null,
        }}
      />
    </>
  );
}

describe('Scenario: From global Interviews, choose a job first', () => {
  const qa: InterviewRow = {
    ...daniel,
    id: 'i-qa',
    candidate: 'Sara Al Qahtani',
    job: 'QA Automation Engineer',
    jobId: 'j-qa',
  };
  it('offers no candidate before a job, then only that job’s', async () => {
    const user = userEvent.setup();
    render(
      <IntlProvider {...intl}>
        <Picker rows={[daniel, qa]} />
      </IntlProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'open' }));
    expect(screen.getByLabelText('Job')).toBeTruthy();
    expect(screen.queryByLabelText('Candidate')).toBeNull();
    await chooseOption(user, screen.getByLabelText('Job'), 'QA Automation Engineer');
    await user.click(screen.getByLabelText('Candidate'));
    expect(screen.getByRole('option', { name: /Sara Al Qahtani/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Daniel Novak/ })).toBeNull();
  });

  it('shows one job as fixed text', async () => {
    const user = userEvent.setup();
    render(
      <IntlProvider {...intl}>
        <Picker rows={[daniel]} />
      </IntlProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'open' }));
    expect(screen.queryByLabelText('Job')).toBeNull();
    expect(screen.getByText('Senior AI Engineer')).toBeTruthy();
    expect(screen.getByLabelText('Candidate')).toBeTruthy();
  });

  it('says nobody is chosen for interview yet when nobody is left', async () => {
    const user = userEvent.setup();
    render(
      <IntlProvider {...intl}>
        <Picker rows={[]} />
      </IntlProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'open' }));
    expect(
      screen.getByText('Nobody is chosen for interview yet. Choose candidates on a job’s Ranking first.'),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to jobs' }).getAttribute('href')).toBe('/app/jobs');
  });
});
