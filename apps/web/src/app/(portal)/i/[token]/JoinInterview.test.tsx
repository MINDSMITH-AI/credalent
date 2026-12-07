// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { JoinView } from '@/features/interview-join/domain/joinInterview.ts';
import { JoinInterview } from './JoinInterview.tsx';

// AIV-P1-199: what the page shows before and after the tick, from the view the server built. Keyboard, axe and both
// themes: tests/e2e/src/interview-join.spec.ts. Synthetic cast only.
const confirm = vi.hoisted(() => vi.fn());
const record = vi.hoisted(() => vi.fn());
vi.mock('@/features/interview-join/services/confirmGuidelines.ts', () => ({ confirmGuidelines: confirm }));
vi.mock('@/features/interview-join/services/recordConsent.ts', () => ({ recordConsent: record }));

const MEETING = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_synthetic%40thread.v2/0';
const view: JoinView = {
  jobTitle: 'Senior AI Engineer',
  round: 1,
  roundName: null,
  scheduledAt: '2026-12-08T10:00:00.000Z',
  wording: 'interview-guidelines@1',
  read: false,
  meetingTool: 'teams',
  meetingUrl: null,
  consent: null,
  consentWording: 'interview-consent@1',
  started: false,
};
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(() => {
  cleanup();
  confirm.mockReset();
  record.mockReset();
});

const show = (page: Partial<JoinView> = {}) =>
  render(
    <IntlProvider {...intl}>
      <JoinInterview token="t" page={{ ...view, ...page }} />
    </IntlProvider>,
  );

describe('JoinInterview', () => {
  it('shows the time in Gulf time, lists the guidelines and offers no join action until they are ticked', () => {
    show();
    expect(screen.getByText('Tuesday 8 December, 14:00 Gulf time')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Before you join' })).toBeTruthy();
    expect(screen.getByText('If you can, keep your camera on with your face visible.')).toBeTruthy();
    expect(
      screen.getByText('If you need an adjustment, tell your recruiter by replying to your invitation email.'),
    ).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Join the call/ })).toBeNull();
    expect((screen.getByRole('checkbox', { name: 'I have read the guidelines' }) as HTMLInputElement).checked).toBe(
      false,
    );
  });

  it('ticking posts the shown wording version, then shows the join link in a new window, safely', async () => {
    confirm.mockResolvedValueOnce({ status: 'read', page: { ...view, read: true, meetingUrl: MEETING } });
    show();
    fireEvent.click(screen.getByRole('checkbox', { name: 'I have read the guidelines' }));
    const join = await screen.findByRole('link', { name: 'Join the call in Teams' });
    expect(confirm).toHaveBeenCalledExactlyOnceWith({ token: 't', version: 'interview-guidelines@1' });
    expect(join.getAttribute('href')).toBe(MEETING);
    expect(join.getAttribute('target')).toBe('_blank');
    expect(join.getAttribute('rel')).toBe('noopener noreferrer');
    expect((screen.getByRole('checkbox', { name: 'I have read the guidelines' }) as HTMLInputElement).checked).toBe(
      true,
    );
  });

  it('keeps a tick made before: checked, with the join link', () => {
    show({ read: true, meetingUrl: MEETING });
    expect((screen.getByRole('checkbox', { name: 'I have read the guidelines' }) as HTMLInputElement).checked).toBe(
      true,
    );
    expect(screen.getByRole('link', { name: 'Join the call in Teams' })).toBeTruthy();
  });

  it('a ticked box ignores another change and is announced as disabled, not removed from the tab order', () => {
    show({ read: true, meetingUrl: MEETING });
    const box = screen.getByRole('checkbox', { name: 'I have read the guidelines' });
    fireEvent.click(box);
    expect(confirm).not.toHaveBeenCalled();
    expect((box as HTMLInputElement).checked).toBe(true);
    expect(box.getAttribute('aria-disabled')).toBe('true');
    expect((box as HTMLInputElement).disabled).toBe(false);
  });

  it('says the interviewer will send the call details when there is no meeting link', () => {
    show({ meetingTool: null });
    expect(screen.getByText('Your interviewer will send the call details.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Join the call/ })).toBeNull();
  });

  it('a link found closed by the tick shows the closed message and names no job', async () => {
    confirm.mockResolvedValueOnce({ status: 'gone' });
    show();
    fireEvent.click(screen.getByRole('checkbox', { name: 'I have read the guidelines' }));
    await waitFor(() =>
      expect(
        screen.getByText(
          'This interview link is no longer open. Reply to your invitation email if you need a new one.',
        ),
      ).toBeTruthy(),
    );
    expect(screen.queryByText(/Senior AI Engineer/)).toBeNull();
  });

  it('asks about a transcript, tasks and extra time above the join action, and says what is stored', () => {
    show({ read: true, meetingUrl: MEETING });
    expect(screen.getByRole('radio', { name: 'No, notes only' })).toBeTruthy();
    expect(screen.getByText(/Credalent stores no video or audio\./)).toBeTruthy();
    expect(screen.getByText(/The meeting tool may also show its own notice\./)).toBeTruthy();
    expect(screen.getByText('You have not answered yet. No answer counts as no.')).toBeTruthy();
    const join = screen.getByRole('link', { name: 'Join the call in Teams' });
    const heading = screen.getByRole('heading', { name: 'Your answers about the call' });
    expect(heading.compareDocumentPosition(join) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('saves the three answers together with the shown wording, then says they are saved', async () => {
    record.mockResolvedValueOnce({
      status: 'saved',
      taken: true,
      page: { ...view, consent: { transcription: true, challenges: true, extraTime: true }, started: false },
    });
    show();
    fireEvent.click(screen.getByRole('radio', { name: 'Yes, transcribe' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'I would like extra time on timed tasks.' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save my answers' }));
    await waitFor(() =>
      expect(screen.getByText('Your answers are saved. You can change them until the call starts.')).toBeTruthy(),
    );
    expect(record).toHaveBeenCalledExactlyOnceWith({
      token: 't',
      version: 'interview-consent@1',
      transcription: true,
      challenges: true,
      extraTime: true,
    });
  });

  it('"No, notes only" saves a no, and the join link is there all the same', async () => {
    record.mockResolvedValueOnce({
      status: 'saved',
      taken: true,
      page: {
        ...view,
        read: true,
        meetingUrl: MEETING,
        consent: { transcription: false, challenges: false, extraTime: false },
      },
    });
    show({ read: true, meetingUrl: MEETING });
    fireEvent.click(screen.getByRole('button', { name: 'Save my answers' }));
    await waitFor(() => expect(record).toHaveBeenCalled());
    expect(record.mock.calls[0]?.[0]).toMatchObject({ transcription: false, challenges: false, extraTime: false });
    expect(screen.getByRole('link', { name: 'Join the call in Teams' })).toBeTruthy();
  });

  it('once the call has started, only "Stop transcription" is offered, and it posts a withdrawal', async () => {
    const agreed = { transcription: true, challenges: true, extraTime: false };
    record.mockResolvedValueOnce({
      status: 'saved',
      taken: true,
      page: { ...view, started: true, consent: { ...agreed, transcription: false } },
    });
    show({ started: true, consent: agreed });
    expect(screen.queryByRole('button', { name: 'Save my answers' })).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stop transcription' }));
    await waitFor(() => expect(screen.getByText(/Transcription stopped\./)).toBeTruthy());
    expect(record.mock.calls[0]?.[0]).toMatchObject({ transcription: false, challenges: true });
    expect(screen.queryByRole('button', { name: 'Stop transcription' })).toBeNull();
  });

  it('says so when the answers were not saved', async () => {
    record.mockResolvedValueOnce({ status: 'failed' });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Save my answers' }));
    await waitFor(() => expect(screen.getByText('We could not save your answers. Try again.')).toBeTruthy());
  });

  // SAFETY: mutation check: showed "stopped" for any saved result -> this test failed (S1)
  it('an answer the server did not take (saved after the start, no withdrawal) says so, never "stopped"', async () => {
    const agreed = { transcription: true, challenges: true, extraTime: false };
    record.mockResolvedValueOnce({
      status: 'saved',
      taken: false,
      page: { ...view, started: true, consent: agreed },
    });
    show();
    fireEvent.click(screen.getByRole('radio', { name: 'Yes, transcribe' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save my answers' }));
    await waitFor(() =>
      expect(screen.getByText('The call has started. You can only stop the transcript.')).toBeTruthy(),
    );
    expect(screen.queryByText(/Transcription stopped\./)).toBeNull();
  });

  // SAFETY: mutation check: showed "saved" whenever an answer exists, whatever is on screen -> this test failed (S2)
  it('a change not yet saved says "Not saved yet. Save to apply." instead of "saved", and "saved" returns after saving', async () => {
    const saved = { transcription: true, challenges: false, extraTime: false };
    record.mockResolvedValueOnce({
      status: 'saved',
      taken: true,
      page: { ...view, consent: { ...saved, challenges: true } },
    });
    show({ consent: saved });
    expect(screen.getByText(/Your answers are saved\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
    expect(screen.getByText('Not saved yet. Save to apply.')).toBeTruthy();
    expect(screen.queryByText(/Your answers are saved\./)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save my answers' }));
    await waitFor(() => expect(screen.getByText(/Your answers are saved\./)).toBeTruthy());
  });

  it('a link found closed by an answer shows the same closed page as the tick, naming no job', async () => {
    record.mockResolvedValueOnce({ status: 'gone' });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Save my answers' }));
    await waitFor(() =>
      expect(
        screen.getByText(
          'This interview link is no longer open. Reply to your invitation email if you need a new one.',
        ),
      ).toBeTruthy(),
    );
    expect(screen.queryByText(/Senior AI Engineer/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save my answers' })).toBeNull();
  });

  it('after "Stop transcription" the focus moves to the result line, and the pressed button stays focusable while it waits', async () => {
    const agreed = { transcription: true, challenges: true, extraTime: false };
    const held = Promise.withResolvers<unknown>();
    record.mockReturnValueOnce(held.promise);
    show({ started: true, consent: agreed });
    const stop = screen.getByRole('button', { name: 'Stop transcription' });
    stop.focus();
    fireEvent.click(stop);
    await waitFor(() => expect(stop.getAttribute('aria-disabled')).toBe('true'));
    expect((stop as HTMLButtonElement).disabled).toBe(false);
    held.resolve({
      status: 'saved',
      taken: true,
      page: { ...view, started: true, consent: { ...agreed, transcription: false } },
    });
    await waitFor(() => expect(screen.getByText(/Transcription stopped\./)).toBeTruthy());
    await waitFor(() => expect(document.activeElement?.tagName).toBe('OUTPUT'));
  });
});
