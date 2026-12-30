// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startingDraft, type ScorecardCompetency, type ScorecardData } from '@/features/scorecard/domain/scorecard.ts';
import { encodeOrigin, resolveOrigin } from '@/features/interviews/domain/origin.ts';
import { AskAssistantProvider } from '@/features/assistant';
import { LiveClient } from './LiveClient.tsx';

// AIV-P1-196: the live interview page over the scorecard's own draft, the server action and the router faked. Daniel
// Novak's Round 1 on Senior AI Engineer (synthetic cast, personas.md).
const fake = vi.hoisted(() => ({ save: vi.fn(), push: vi.fn(), refresh: vi.fn(), preview: vi.fn(), link: vi.fn() }));
vi.mock('@/features/interviews/services/setMeetingLink.ts', () => ({ setMeetingLink: fake.link }));
const follow = vi.hoisted(() => vi.fn(async (_interviewId: unknown) => {}));
vi.mock('@/features/interview-summary/services/summaryActions.ts', () => ({ followTranscript: follow }));
vi.mock('@/features/scorecard/services/saveDraft.ts', () => ({ saveScorecardDraft: fake.save }));
vi.mock('@/features/scorecard/services/submitScorecard.ts', () => ({ submitScorecard: vi.fn() }));
vi.mock('@/features/scorecard/services/previewEffect.ts', () => ({ previewScorecardRatings: fake.preview }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: fake.push, refresh: fake.refresh }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
beforeEach(() => {
  fake.save.mockResolvedValue(true);
  fake.preview.mockResolvedValue({
    previewId: 'p1',
    backedScore: { from: 55, to: 67 },
    upperBound: { from: 70, to: 70 },
    changes: [],
  });
});

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const competency = (competencyId: string, name: string): ScorecardCompetency => ({
  competencyId,
  name,
  weightPercent: 20,
  other: false,
  evidence: null,
  description: null,
  liveTask: null,
  questions: [
    { text: `How did you measure ${name}?`, strongAnswer: 'A method', weakAnswer: 'A number', citations: [] },
  ],
});
const competencies = [
  competency('0190d4a2-0000-7000-9000-000000000040', 'Retrieval and evaluation'),
  competency('0190d4a2-0000-7000-9000-000000000041', 'Cost and reliability'),
];
const data = (over: Partial<ScorecardData> = {}): ScorecardData => ({
  jobId: '33333333-3333-4333-8333-333333333333',
  candidateId: '44444444-4444-4444-8444-444444444444',
  interviewId: '0190d4a2-0000-7000-9000-000000000060',
  interviewerUserId: '0190d4a2-0000-7000-9000-0000000000a1',
  candidate: 'Daniel Novak',
  job: 'Senior AI Engineer',
  round: 1,
  roundName: null,
  plan: [null, null, null],
  scheduledAt: '2026-11-18T10:00:00.000Z',
  started: false,
  today: true,
  interviewer: null,
  profileHref: '/app/candidates/p-daniel?job=j-ai',
  rankingHref: '/app/jobs/j-ai/candidates',
  video: true,
  meetingUrl: null,
  meetingTool: null,
  submitted: false,
  assessed: null,
  competencies,
  guide: null,
  canEdit: true,
  draft: startingDraft(competencies, null),
  ...over,
});
const show = (over: Partial<ScorecardData> = {}) =>
  render(
    <IntlProvider {...intl}>
      <LiveClient data={data(over)} />
    </IntlProvider>,
  );

describe('Scenario: The live page lays out the scorecard for the call', () => {
  it('names the round, says it is live, leads back to the scorecard and keeps the call in the meeting software', () => {
    show();
    expect(screen.getByRole('heading', { level: 1, name: 'Live interview' })).toBeTruthy();
    expect(
      screen.getByText(
        'The call runs in your meeting software. This page keeps the questions and the score beside it.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Live · Round 1')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'Daniel Novak' })).toBeTruthy();
    expect(screen.getByText('Question 1 of 2 · Retrieval and evaluation')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'End interview and review' })).toBeTruthy();
    expect(screen.getByText(/No meeting link yet\./)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Open meeting/ })).toBeNull();
    // No clock is invented: the interview stores no start time or length (AGENTS.md 1.7).
    expect(screen.queryByText(/min left/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Submit scorecard' })).toBeNull();
  });

  it('opens the meeting link in its tool, in a new window, beside the page (AIV-P1-197)', () => {
    show({ meetingUrl: 'https://meet.google.com/abc-defg-hij', meetingTool: 'meet' });
    const join = screen.getByRole('link', { name: /^Open meeting/ });
    expect(join.textContent).toBe('Open meeting in Google Meet (opens in a new window)');
    expect(join.getAttribute('href')).toBe('https://meet.google.com/abc-defg-hij');
    expect(join.getAttribute('target')).toBe('_blank');
    expect(join.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getByText(/The call opens in its own window\. Keep this page beside it\./)).toBeTruthy();
    // Still one primary button: the join is secondary.
    expect(screen.getByRole('button', { name: 'End interview and review' }).className).toContain('bg-action');
    expect(join.className).not.toContain('bg-action');
  });

  it('tells a viewer who may not see the link only that one is saved', () => {
    show({ meetingUrl: null, meetingTool: 'teams', canEdit: false });
    expect(screen.getByText(/Teams meeting link saved/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Open meeting/ })).toBeNull();
  });

  // AIV-P1-784, F127.
  it('offers to add a meeting link where there is none, to who may set it, and saves what was pasted', async () => {
    fake.link.mockResolvedValue({ ok: true });
    show({ mayPlan: true });
    await userEvent.click(screen.getByRole('button', { name: 'Add meeting link' }));
    const link = 'https://meet.google.com/abc-defg-hij';
    await userEvent.type(screen.getByRole('textbox', { name: 'Meeting link' }), link);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(fake.link).toHaveBeenCalledExactlyOnceWith({ interviewId: data().interviewId, url: link });
    for (const over of [{ mayPlan: false }, { mayPlan: true, meetingUrl: link, meetingTool: 'meet' as const }]) {
      cleanup();
      show(over);
      expect(screen.queryByRole('button', { name: 'Add meeting link' })).toBeNull();
    }
  });

  it('counts a competency covered once it is rated, and saves the rating to the draft', async () => {
    show();
    expect(screen.getByText('0 of 2 competencies rated')).toBeTruthy();
    expect(screen.getByText('0 of 2 questions marked')).toBeTruthy();
    const card = screen.getByRole('region', { name: /^Retrieval and evaluation/ });
    await userEvent.click(within(card).getByRole('radio', { name: 'Clearly shown' }));
    expect(screen.getByText('1 of 2 competencies rated')).toBeTruthy();
    await waitFor(() => expect(fake.save).toHaveBeenCalled(), { timeout: 3000 });
    const saved = fake.save.mock.calls.at(-1)?.[0] as { draft: ScorecardData['draft'] };
    expect(saved.draft.competencies[0]?.rating).toBe('clearly_shown');
  });

  it('counts a question marked "Not asked" as marked, and its untested competency as not rated', async () => {
    show();
    // The next question is a row; its card opens under it.
    await userEvent.click(screen.getByRole('button', { name: 'Show the question on Cost and reliability' }));
    const card = screen.getByRole('region', { name: /^Cost and reliability/ });
    await userEvent.click(within(card).getByRole('radio', { name: 'Not asked' }));
    expect(screen.getByText('1 of 2 questions marked')).toBeTruthy();
    expect(screen.getByText('0 of 2 competencies rated')).toBeTruthy();
    expect(within(card).getByText('Not assessed in this round · stays a gap')).toBeTruthy();
  });

  it('ends the interview on the scorecard only once the last change is saved', async () => {
    show();
    const card = screen.getByRole('region', { name: /^Retrieval and evaluation/ });
    await userEvent.click(within(card).getByRole('radio', { name: 'Clearly shown' }));
    const saving = Promise.withResolvers<boolean>();
    fake.save.mockReturnValue(saving.promise);
    await userEvent.click(screen.getByRole('button', { name: 'End interview and review' }));
    // SAFETY: mutation check: pushed before awaiting the save in saveAndGo -> this test failed
    expect(fake.push).not.toHaveBeenCalled();
    const sent = fake.save.mock.calls.at(-1)?.[0] as { draft: ScorecardData['draft'] };
    expect(sent.draft.competencies[0]?.rating).toBe('clearly_shown');
    saving.resolve(true);
    await waitFor(() => expect(fake.push).toHaveBeenCalledWith(`/app/interviews/${data().interviewId}?tab=review`));
  });

  it("ending a Teams call has its transcript follow; another tool's does not (AIV-P2-100)", async () => {
    show({ meetingUrl: 'https://meet.google.com/abc-defg-hij', meetingTool: 'meet' });
    await userEvent.click(screen.getByRole('button', { name: 'End interview and review' }));
    expect(follow).not.toHaveBeenCalled();
    cleanup();
    show({ meetingUrl: 'https://teams.microsoft.com/l/meetup-join/19%3a0/0', meetingTool: 'teams' });
    // A failure never keeps the interviewer on the page.
    follow.mockRejectedValueOnce(new Error('offline'));
    await userEvent.click(screen.getByRole('button', { name: 'End interview and review' }));
    expect(follow).toHaveBeenCalledExactlyOnceWith(data().interviewId);
    await waitFor(() => expect(fake.push).toHaveBeenCalled());
  });

  it('saves a change made while the ending save ran before it leaves', async () => {
    show();
    const card = screen.getByRole('region', { name: /^Retrieval and evaluation/ });
    const first = Promise.withResolvers<boolean>();
    fake.save.mockReturnValueOnce(first.promise);
    await userEvent.click(screen.getByRole('button', { name: 'End interview and review' }));
    await userEvent.click(within(card).getByRole('radio', { name: 'Strongly shown' }));
    first.resolve(true);
    // SAFETY: mutation check: pushed after the first save whatever changed during it -> this test failed
    await waitFor(() => expect(fake.push).toHaveBeenCalled());
    const last = fake.save.mock.calls.at(-1)?.[0] as { draft: ScorecardData['draft'] };
    expect(last.draft.competencies[0]?.rating).toBe('strongly_shown');
    expect(fake.save.mock.invocationCallOrder.at(-1)).toBeLessThan(fake.push.mock.invocationCallOrder[0] ?? 0);
  });

  it('"Ask this now" makes the next question the current one, and the score as you rate shows before and now', async () => {
    show();
    expect(screen.getByText('Next: Cost and reliability')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Ask this now: Cost and reliability' }));
    expect(screen.getByText('Question 2 of 2 · Cost and reliability')).toBeTruthy();
    // The button left with its row: the focus is on the new question's heading (WCAG 2.4.3).
    // SAFETY: mutation check: removed the focus effect in LiveInterview -> this test failed
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: /^Cost and reliability/ }));
    expect(screen.getByRole('button', { name: 'Show the question on Retrieval and evaluation' })).toBeTruthy();
    await userEvent.click(
      within(screen.getByRole('region', { name: /^Cost and reliability/ })).getByRole('radio', {
        name: 'Clearly shown',
      }),
    );
    expect(
      await screen.findByRole('img', { name: '67 of 100 backed by evidence with these ratings' }, { timeout: 3000 }),
    ).toBeTruthy();
    expect(screen.getByRole('img', { name: '55 of 100 backed by evidence before' })).toBeTruthy();
    // AIV-P1-472: the marker the result carries once submitted.
    expect(screen.getByText('After: Observed')).toBeTruthy();
    // The preview writes nothing: the draft save never carries the preview's ratings payload.
    expect(fake.save.mock.calls.every(([arg]) => !('ratings' in (arg as object)))).toBe(true);
    expect(fake.preview).toHaveBeenCalledWith({
      interviewId: data().interviewId,
      ratings: [{ competencyId: competencies[1]?.competencyId, rating: 'clearly_shown' }],
    });
  });

  it("draws the assistant strip only inside the shell's AskAssistantProvider (AIV-P1-514)", () => {
    const { unmount } = show();
    expect(screen.queryByText('Ask Credalent, or let your agent do it')).toBeNull();
    unmount();
    render(
      <IntlProvider {...intl}>
        <AskAssistantProvider value={() => {}}>
          <LiveClient data={data()} />
        </AskAssistantProvider>
      </IntlProvider>,
    );
    expect(screen.getByText('Ask Credalent, or let your agent do it')).toBeTruthy();
    expect(screen.getByText('Show a job’s interviews and decision pack')).toBeTruthy();
  });

  it('shows "Unassessed" with its icon on a row, and not again inside the opened card', async () => {
    show();
    const row = screen.getByRole('region', { name: 'The other questions' });
    const chip = within(row).getByText('Unassessed');
    expect(chip.querySelector('svg')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Show the question on Cost and reliability' }));
    expect(within(row).getAllByText('Unassessed')).toHaveLength(1);
  });

  it('reads only, with a line saying why, for someone who may not fill it in', () => {
    show({ canEdit: false });
    expect(screen.getByText(/You can read this scorecard but not change it/)).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: /^Retrieval and evaluation/ }))
        .getByRole('radio', { name: 'Clearly shown' })
        // Disabled through its fieldset, so the attribute sits on the group, not the radio.
        .matches(':disabled'),
    ).toBe(true);
  });
});

describe('Scenario F: Round trip through the live interview (AIV-P1-710)', () => {
  it('the breadcrumb link and "End interview and review" both go back to the scorecard with the same origin', async () => {
    const d = data();
    const origin = { kind: 'job', jobId: d.jobId, tab: 'upcoming' } as const;
    const back = `/app/interviews/${d.interviewId}?from=${encodeOrigin(origin)}`;
    render(
      <IntlProvider {...intl}>
        <LiveClient data={d} trail={resolveOrigin(origin, d)} from={encodeOrigin(origin)} />
      </IntlProvider>,
    );
    const crumbs = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(crumbs.getByRole('link', { name: 'Round 1 scorecard' }).getAttribute('href')).toBe(back);
    expect(crumbs.getByRole('link', { name: 'Interviews' }).getAttribute('href')).toBe(
      `/app/jobs/${d.jobId}/interviews?tab=upcoming`,
    );
    await userEvent.click(screen.getByRole('button', { name: 'End interview and review' }));
    await waitFor(() => expect(fake.push).toHaveBeenCalledWith(`${back}&tab=review`));
  });
});

// AIV-P1-774: nothing on the live page leaves it mid-call; starting is offered on the scorecard.
describe('Scenario: The live page says why nothing can be previewed', () => {
  it('shows the sentence with no "Start interview", and keeps the note being typed', async () => {
    fake.preview.mockResolvedValue('notHeld');
    show();
    const card = screen.getByRole('region', { name: /^Retrieval and evaluation/ });
    await userEvent.click(within(card).getByRole('radio', { name: 'Clearly shown' }));
    await userEvent.type(within(card).getByLabelText('What you saw or heard'), 'Built the set');
    expect(await screen.findByText(/This interview has not been marked as started/)).toBeTruthy();
    expect(screen.getByText('Start it from the scorecard.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start interview' })).toBeNull();
    expect((within(card).getByLabelText('What you saw or heard') as HTMLTextAreaElement).value).toBe('Built the set');
  });
});
