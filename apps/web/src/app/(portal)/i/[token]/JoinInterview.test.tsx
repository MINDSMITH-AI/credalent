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
vi.mock('@/features/interview-join/services/confirmGuidelines.ts', () => ({ confirmGuidelines: confirm }));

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
};
let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(() => {
  cleanup();
  confirm.mockReset();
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
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
  });

  it('keeps a tick made before: checked, with the join link', () => {
    show({ read: true, meetingUrl: MEETING });
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('link', { name: 'Join the call in Teams' })).toBeTruthy();
  });

  it('a ticked box ignores another change and is announced as disabled, not removed from the tab order', () => {
    show({ read: true, meetingUrl: MEETING });
    const box = screen.getByRole('checkbox');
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
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() =>
      expect(
        screen.getByText(
          'This interview link is no longer open. Reply to your invitation email if you need a new one.',
        ),
      ).toBeTruthy(),
    );
    expect(screen.queryByText(/Senior AI Engineer/)).toBeNull();
  });
});
