/** @vitest-environment jsdom */
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MatchList } from '@/features/ranking/components/MatchList.tsx';
import type { MatchData, MatchRow } from '@/features/ranking/domain/matches.ts';
import type { MatchServices } from '@/features/ranking/hooks/useMatchesController.ts';
import { Matches } from './Matches.tsx';

// AIV-P2-153 with AIV-P2-156's UI: the match list, its switches, counts, states and "Add to job" preview, over the real
// controller with fake server actions. Synthetic cast only.
const { refresh, actions } = vi.hoisted(() => ({
  refresh: vi.fn(),
  actions: {
    previewAddToJob: vi.fn(),
    addToJob: vi.fn(),
    startMatch: vi.fn(),
    previewInvite: vi.fn(),
    sendInvite: vi.fn(),
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('@/features/ranking/services/addToJob.ts', () => ({
  previewAddToJob: actions.previewAddToJob,
  addToJob: actions.addToJob,
}));
vi.mock('@/features/invitations/services/invite.ts', () => ({
  previewInvite: actions.previewInvite,
  sendInvite: actions.sendInvite,
}));
vi.mock('@/features/ranking/services/startMatch.ts', () => ({ startMatch: actions.startMatch }));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const row = (personId: string, name: string, more: Partial<MatchRow> = {}): MatchRow => ({
  personId,
  name,
  applied: false,
  elsewhere: null,
  notAdvanced: false,
  inInterview: false,
  evidenced: 5,
  competencyCount: 6,
  score: { backed: 66, upTo: 81 },
  cited: { text: 'Wrote the release test plan.', source: 'Test plan', href: '/api/files/f1/link', claim: false },
  stale: false,
  ...more,
});

const data = (more: Partial<MatchData> = {}): MatchData => ({
  jobId: 'j1',
  jobTitle: 'QA Automation Engineer',
  open: true,
  run: { active: false, stopped: null },
  eligible: 4,
  checked: 4,
  waiting: 0,
  budgetUsedUp: 0,
  couldNotRead: 0,
  rows: [
    row('p1', 'Hala Saleh'),
    row('p2', 'Noura Al Ketbi', {
      score: { backed: 0, upTo: 40 },
      evidenced: 0,
      stale: true,
      cited: { text: 'Ran test suites.', source: 'CV', href: null, claim: true },
    }),
    row('p3', 'Imran Qureshi', { applied: true }),
    row('p4', 'Sara Al Qahtani', { inInterview: true }),
    row('p5', 'Daniel Novak', {
      notAdvanced: true,
      elsewhere: { outcome: 'not_advanced', jobTitle: 'Staff Backend Engineer' },
    }),
  ],
  leftOut: [
    { reason: 'hired', people: [{ personId: 'h1', name: 'Youssef Aziz' }] },
    { reason: 'no_related_skills', people: [{ personId: 'n1', name: 'Lukas Schmidt' }] },
  ],
  ...more,
});

const services = (more: Partial<MatchServices> = {}): MatchServices => ({
  startMatch: async () => ({ ok: true }),
  previewAddToJob: async ({ personIds }) => ({
    ok: true,
    addable: personIds.map((personId) => ({
      personId,
      displayName: personId === 'p1' ? 'Hala Saleh' : 'Noura Al Ketbi',
    })),
    refused: [],
  }),
  addToJob: async ({ personIds }) => ({ ok: true, added: personIds.length, notAdded: 0 }),
  ...more,
});

const wrap = (ui: React.ReactElement) => render(<IntlProvider {...intl}>{ui}</IntlProvider>);
const show = (value = data(), deps = services()) => {
  actions.startMatch.mockImplementation(deps.startMatch);
  actions.previewAddToJob.mockImplementation(deps.previewAddToJob);
  actions.addToJob.mockImplementation(deps.addToJob);
  return { ...wrap(<Matches data={value} />), deps: actions };
};

const openInvite = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Invite to this job: Imran Qureshi' }));
  return screen.findByRole('dialog', { name: 'Preview: invite Imran Qureshi to QA Automation Engineer' });
};

describe('Add from your candidates', () => {
  it('lists each result with its evidence, score and source, and marks old evidence', async () => {
    const { container, deps } = show();
    const table = screen.getByRole('table');
    expect(within(table).getByRole('link', { name: 'Hala Saleh' }).getAttribute('href')).toBe('/app/candidates/p1');
    expect(within(table).getAllByText('5 of 6 competencies have evidence')).not.toHaveLength(0);
    expect(table.textContent).toContain('66 of 100 backed by evidence · up to 81 if claims hold');
    expect(
      within(table)
        .getAllByRole('link', { name: /Test plan/ })[0]
        ?.getAttribute('href'),
    ).toBe('/api/files/f1/link');
    expect(screen.getByText('Older than 12 months, ask again')).toBeTruthy();
    // Thin evidence ranks lower and stays.
    expect(within(table).getByRole('link', { name: 'Noura Al Ketbi' })).toBeTruthy();
    expect(screen.getByText('Checked 4 of 4.')).toBeTruthy();
    expect(deps.startMatch).not.toHaveBeenCalled();
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('hides the two groups until their switch is on, and says how many each holds', async () => {
    show();
    expect(screen.queryByRole('link', { name: 'Sara Al Qahtani' })).toBeNull();
    expect(screen.getByText('1 person in interview elsewhere is hidden')).toBeTruthy();
    expect(screen.getByText('1 person not advanced earlier is hidden')).toBeTruthy();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show people in interview elsewhere' }));
    expect(screen.getByText('In interview elsewhere')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Daniel Novak' })).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show people not advanced on an earlier job' }));
    expect(screen.getByText('Not advanced, Staff Backend Engineer')).toBeTruthy();
  });

  it('counts who was left out by reason and opens their names', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: '2 left out: 1 hired, 1 with no related skills' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('link', { name: 'Youssef Aziz' }).getAttribute('href')).toBe('/app/candidates/h1');
    expect(within(dialog).getByRole('heading', { name: 'No related skills' })).toBeTruthy();
  });

  // AIV-P1-732. SAFETY: mutation check: removed the usePolling call -> this test failed
  it('reads the page again every 5 seconds while the check runs, not when it has stopped', () => {
    vi.useFakeTimers();
    try {
      refresh.mockClear();
      const running = show(data({ run: { active: true, stopped: null } }));
      act(() => void vi.advanceTimersByTime(10_000));
      expect(refresh).toHaveBeenCalledTimes(2);
      running.unmount();
      show();
      act(() => void vi.advanceTimersByTime(10_000));
      expect(refresh).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('starts the check once when people are waiting, and shows how far it got', async () => {
    const { deps } = show(data({ run: null, eligible: 143, checked: 50, waiting: 93 }));
    expect(screen.getByText('Checked 50 of 143. 93 not yet checked.')).toBeTruthy();
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(deps.startMatch).toHaveBeenCalledExactlyOnceWith('j1');
  });

  // SAFETY: mutation check: auto-started whenever anyone was left (`auto = due`) -> this test failed
  it('says why it stopped and checks the rest only when asked', async () => {
    const { deps } = show(data({ run: { active: false, stopped: 'budget' }, checked: 2, budgetUsedUp: 2 }));
    expect(screen.getByText('Today’s AI budget is used up, so the rest were not checked.')).toBeTruthy();
    expect(deps.startMatch).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Check the rest' }));
    expect(deps.startMatch).toHaveBeenCalledOnce();
  });

  it('adds only uploaded people, after the preview and the right-to-process tick', async () => {
    const { deps } = show();
    expect(screen.queryByRole('checkbox', { name: 'Select Imran Qureshi' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add to job: Imran Qureshi' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Invite to this job: Hala Saleh' })).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Hala Saleh' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Noura Al Ketbi' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to job' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText(
      'Add 2 people to QA Automation Engineer. They join the ranking with their evidence. Nothing is sent to them.',
    );
    const confirm = within(dialog).getByRole('button', { name: 'Add to job' });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    expect(deps.addToJob).not.toHaveBeenCalled();
    await userEvent.click(
      within(dialog).getByRole('checkbox', {
        name: 'I am responsible for having the right to process these CVs for QA Automation Engineer.',
      }),
    );
    await userEvent.click(confirm);
    expect(deps.addToJob).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ jobId: 'j1', personIds: ['p1', 'p2'], rightToProcessConfirmed: true }),
    );
    expect(await screen.findByText('2 people added to the job.')).toBeTruthy();
    // AIV-P1-734: the save revalidated the page; no second read.
    expect(refresh).not.toHaveBeenCalled();
  });

  // SAFETY: mutation check: dropped the refresh after "already added" -> this test failed
  it('reads the page again when the answer is "already added", which revalidates nothing', async () => {
    const addToJob = vi.fn(async () => ({ ok: false as const, error: 'alreadyAdded' as const }));
    show(data(), services({ addToJob }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to job: Hala Saleh' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(await within(dialog).findByRole('checkbox'));
    refresh.mockClear();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to job' }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
  });

  it('Cancel adds nobody; a failed save says nothing changed and offers "Try again"', async () => {
    const addToJob = vi.fn(async () => ({ ok: false as const, error: 'failed' as const }));
    show(data(), services({ addToJob }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to job: Hala Saleh' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(addToJob).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Add to job: Hala Saleh' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(await within(dialog).findByRole('checkbox'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to job' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe('We could not add them. Nothing changed.');
    expect(within(dialog).getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  const MESSAGE =
    'Hi Imran, a QA Automation Engineer role has opened that fits work you showed us earlier. Would you like to be considered? Your earlier evidence carries over, so there is nothing to resend.';
  const invitation = (channel: 'email' | 'link', more: object = {}) => {
    actions.previewInvite.mockResolvedValue({
      ok: true,
      name: 'Imran Qureshi',
      jobTitle: 'QA Automation Engineer',
      message: MESSAGE,
      channel,
      replaces: false,
      invitationId: 'i1',
      sources: [],
      draftFailed: false,
      ...more,
    });
  };

  // SAFETY: mutation check: called sendInvite from onOpen -> this test failed (the preview sent)
  it('invites someone who applied only after the preview; Cancel sends nothing', async () => {
    invitation('email');
    actions.sendInvite.mockResolvedValue({ ok: true, channel: 'email' });
    show();
    let dialog = await openInvite();
    expect(within(dialog).getByText('Not sent yet')).toBeTruthy();
    expect((within(dialog).getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement).value).toBe(MESSAGE);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(actions.sendInvite).not.toHaveBeenCalled();
    dialog = await openInvite();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(actions.sendInvite).toHaveBeenCalledExactlyOnceWith({
      personId: 'p3',
      jobId: 'j1',
      message: MESSAGE,
      channel: 'email',
      invitationId: 'i1',
    });
    expect(await screen.findByText('Invitation sent.')).toBeTruthy();
  });

  it('AIV-P2-157, Scenario: A cited draft in the preview: lists its source, not sent yet', async () => {
    const drafted = MESSAGE.replace('earlier. Would', 'earlier: the test harness. Would');
    invitation('email', {
      message: drafted,
      sources: [
        { id: 'e1', text: 'checkout-harness', href: 'https://code.credalent.example/imran/checkout-harness' },
        { id: 'e2', text: 'Test plan', href: null },
      ],
    });
    show();
    const dialog = await openInvite();
    expect((within(dialog).getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement).value).toBe(drafted);
    expect(within(dialog).getByText('Drafted from their evidence:')).toBeTruthy();
    expect(
      within(dialog)
        .getByRole('link', { name: /checkout-harness/ })
        .getAttribute('href'),
    ).toBe('https://code.credalent.example/imran/checkout-harness');
    expect(within(dialog).getByText('Test plan')).toBeTruthy();
    expect(within(dialog).getByText('Not sent yet')).toBeTruthy();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect((await axe.run(dialog, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([]);
  });

  it('AIV-P2-157, Scenario: a draft that failed shows the fixed message, which can be tried again or sent', async () => {
    invitation('email', { draftFailed: true });
    actions.sendInvite.mockResolvedValue({ ok: true, channel: 'email' });
    show();
    const dialog = await openInvite();
    expect(within(dialog).getByRole('alert').textContent).toBe(
      'We could not draft this message. Edit this one or try again.',
    );
    expect(within(dialog).queryByText('Drafted from their evidence:')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Draft again' }));
    expect(actions.previewInvite).toHaveBeenCalledTimes(2);
    // An edit is never dropped by drafting again: the offer is gone once there is one.
    await userEvent.type(await within(dialog).findByRole('textbox', { name: 'Message' }), ' Ayesha');
    expect(within(dialog).queryByRole('button', { name: 'Draft again' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect(actions.sendInvite).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: `${MESSAGE} Ayesha` }),
    );
  });

  // SAFETY: mutation check: left the confirm enabled while the preview is read -> this test failed
  it('AIV-P2-157, Scenario: Loading: "Drafting…", and nothing can be sent until the message is shown', async () => {
    invitation('email');
    const ready = await actions.previewInvite();
    const { promise, resolve: answer } = Promise.withResolvers();
    actions.previewInvite.mockReturnValue(promise);
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Invite to this job: Imran Qureshi' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Drafting…')).toBeTruthy();
    const send = () => within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Send invitation' });
    expect(send().disabled).toBe(true);
    await userEvent.click(send());
    expect(actions.sendInvite).not.toHaveBeenCalled();
    act(() => answer(ready));
    await within(dialog).findByRole('textbox', { name: 'Message' });
    expect(send().disabled).toBe(false);
  });

  it('with email off, creates a link shown once to copy', async () => {
    invitation('link');
    actions.sendInvite.mockResolvedValue({
      ok: true,
      channel: 'link',
      link: 'https://app.credalent.example/invited/t',
      message: MESSAGE,
    });
    show();
    await userEvent.click(within(await openInvite()).getByRole('button', { name: 'Create link' }));
    const copy = await screen.findByRole('dialog', { name: 'Copy the invitation' });
    expect((within(copy).getByRole('textbox', { name: 'Link' }) as HTMLInputElement).value).toBe(
      'https://app.credalent.example/invited/t',
    );
    await userEvent.click(within(copy).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a failed send says nothing was sent and offers "Try again"', async () => {
    invitation('email');
    actions.sendInvite.mockResolvedValue({ ok: false, error: 'failed' });
    show();
    const dialog = await openInvite();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send invitation' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'We could not send the invitation. Nothing was sent.',
    );
    expect(within(dialog).getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('says when someone changed since the preview and was not added', async () => {
    show(data(), services({ addToJob: async () => ({ ok: true, added: 1, notAdded: 1 }) }));
    await userEvent.click(screen.getByRole('button', { name: 'Add to job: Hala Saleh' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(await within(dialog).findByRole('checkbox'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to job' }));
    expect(await screen.findByText('1 person added to the job. 1 person was not added.')).toBeTruthy();
  });

  it('shows ten a page', async () => {
    show(data({ rows: Array.from({ length: 12 }, (_, i) => row(`x${i}`, `Sample Person ${i}`)) }));
    expect(screen.queryByRole('link', { name: 'Sample Person 10' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('link', { name: 'Sample Person 10' })).toBeTruthy();
  });

  it('offers nothing to add on a closed job', () => {
    show(data({ open: false, waiting: 1 }));
    expect(screen.queryByRole('button', { name: /Add/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check the rest' })).toBeNull();
  });

  it('has its empty, loading, failed and unapproved states', async () => {
    show(data({ eligible: 0, checked: 0, rows: [], leftOut: [], run: null }));
    expect(screen.getByText('None of your candidates can be added to this job.')).toBeTruthy();
    cleanup();
    wrap(<MatchList state={{ status: 'loading' }} />);
    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByText(/of 100/)).toBeNull();
    cleanup();
    const onRetry = vi.fn();
    wrap(<MatchList state={{ status: 'error', onRetry }} />);
    expect(screen.getByRole('alert').textContent).toBe('We could not load your matches. Try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
    cleanup();
    wrap(<MatchList state={{ status: 'noGuide' }} />);
    expect(screen.getByText('Matches appear after the scoring guide is approved.')).toBeTruthy();
  });
});
