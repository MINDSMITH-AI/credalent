// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProblemClient } from '@/app/(ops)/ops/support/problems/[problemId]/ProblemClient.tsx';
import { RequestClient } from '@/app/(ops)/ops/support/[requestId]/RequestClient.tsx';
import { SupportClient } from '@/app/(ops)/ops/support/SupportClient.tsx';
import type {
  SupportDetail,
  SupportProblem,
  SupportProblemDetail,
  SupportQueue,
  SupportRow,
} from '../domain/support.ts';

// AIV-P2-187, AIV-P2-188: the support list and one request, with their real controllers over mocked server actions.
// Synthetic cast only (personas.md).
const actions = vi.hoisted(() => ({
  takeRequest: vi.fn(),
  assignRequest: vi.fn(),
  createCustomerRequest: vi.fn(),
  listCustomerWorkspaces: vi.fn(),
  sendReply: vi.fn(),
  saveNote: vi.fn(),
  markSolved: vi.fn(),
  saveAnswer: vi.fn(),
  removeAnswer: vi.fn(),
  openProblem: vi.fn(),
  groupRequest: vi.fn(),
  answerProblem: vi.fn(),
  fixProblem: vi.fn(),
}));
const replace = vi.hoisted(() => vi.fn());
vi.mock('../services/support.ts', () => actions);
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace, refresh: vi.fn() }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
beforeEach(() => {
  vi.resetAllMocks();
  for (const fn of Object.values(actions)) fn.mockResolvedValue({});
  // jsdom has no matchMedia; DataTable asks whether the screen is narrow.
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(cleanup);

const show = (node: ReactNode) => render(<IntlProvider {...intl}>{node}</IntlProvider>);
const card = (heading: string) => screen.getByRole('heading', { name: heading }).closest('section') as HTMLElement;
const violations = async () =>
  (await axe.run(document.body, { rules: { region: { enabled: false } } })).violations.map((v) => v.id);

const PIA = '0190d4a2-0000-7000-8000-00000000a001';
const THEO = '0190d4a2-0000-7000-8000-00000000a002';
const row = (n: number, over: Partial<SupportRow>): SupportRow => ({
  id: `0190d4a2-0000-7000-8000-00000000c00${n}`,
  number: `CR-100${n}`,
  title: `Synthetic request ${n}`,
  asker: 'Layla Haddad',
  company: 'Gulf Talent Partners',
  candidate: null,
  subject: 'broken',
  stuck: 'stuck',
  status: 'received',
  waiting: false,
  minutesLeft: 12,
  assigneeUserId: null,
  assigneeName: null,
  ...over,
});
const team = [
  { id: THEO, name: 'Theo Platform', open: 0 },
  { id: PIA, name: 'Pia Platform', open: 2 },
];
const none = { answeredOnTime: null, firstAnswerMinutes: null, solvedInOneReply: null, ratings: null };
const queue = (over: Partial<SupportQueue> = {}): SupportQueue => ({
  filter: 'all',
  page: 1,
  total: 3,
  pageSize: 10,
  counts: { all: 3, new: 2, mine: 1, waiting: 1, solved: 0 },
  rows: [
    row(1, {}),
    row(2, { stuck: 'slow', minutesLeft: 150, assigneeUserId: PIA, assigneeName: 'Pia Platform' }),
    row(3, { stuck: 'no_hurry', minutesLeft: null, waiting: true, status: 'working' }),
  ],
  team,
  me: PIA,
  figures: none,
  problems: [],
  ...over,
});

describe('the one list', () => {
  it('shows each request with its number, company, how stuck, time left and who has it, and passes axe', async () => {
    show(<SupportClient queue={queue()} answers={[]} />);
    const rows = within(screen.getByRole('table', { name: 'Support requests' }))
      .getAllByRole('row')
      .slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(
        /Synthetic request 1.*CR-1001 · Gulf Talent Partners, Layla Haddad.*Stuck.*12 min left.*Take it/,
      ),
      expect.stringMatching(/Synthetic request 2.*Slow.*2 h 30 min left.*You/),
      expect.stringMatching(/Synthetic request 3.*No hurry.*Waiting for them.*Take it/),
    ]);
    expect(screen.getByRole('link', { name: 'Synthetic request 1' }).getAttribute('href')).toBe(
      '/ops/support/0190d4a2-0000-7000-8000-00000000c001',
    );
    expect(await violations()).toEqual([]);
  });

  // AIV-P1-765: the Add is in the bottom bar; the secondary actions stay in the header.
  it('has "New request for a customer" in the bottom bar', () => {
    show(<SupportClient queue={queue()} answers={[]} />);
    const bar = document.querySelector<HTMLElement>('[data-page-bar]') as HTMLElement;
    expect(within(bar).getByRole('button', { name: 'New request for a customer' })).toBeTruthy();
    expect(within(bar).queryByRole('button', { name: 'Saved answers' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'New request for a customer' })).toHaveLength(1);
  });

  it('"Solved" lists fixed and closed requests with their status, and offers no "Take it" or "Assign"', async () => {
    const solved = queue({
      filter: 'solved',
      total: 2,
      counts: { all: 0, new: 0, mine: 0, waiting: 0, solved: 2 },
      rows: [
        row(1, { status: 'closed', minutesLeft: -30 }),
        row(2, { status: 'fixed', assigneeUserId: PIA, assigneeName: 'Pia Platform' }),
      ],
    });
    show(<SupportClient queue={solved} answers={[]} />);
    expect(screen.getByRole('radio', { name: 'Solved 2' })).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Support requests' });
    expect(within(table).getByRole('columnheader', { name: 'Status' })).toBeTruthy();
    expect(table.textContent).toMatch(/Closed.*Nobody yet/);
    expect(table.textContent).toMatch(/Fixed.*You/);
    expect(table.textContent).not.toMatch(/Late by|Take it/);
    expect(within(table).queryByRole('button')).toBeNull();
    cleanup();
    show(<SupportClient queue={{ ...solved, rows: [], total: 0 }} answers={[]} />);
    expect(screen.getByText('Nothing under this filter.')).toBeTruthy();
  });

  it('names a candidate only by how their account id ends', () => {
    show(
      <SupportClient
        queue={queue({ rows: [row(1, { candidate: '551', asker: null, company: null })] })}
        answers={[]}
      />,
    );
    expect(screen.getByText('CR-1001 · Candidate, ending …551')).toBeTruthy();
  });

  it('figures with no data read "Not yet available", with data each is marked observed', () => {
    show(<SupportClient queue={queue()} answers={[]} />);
    const today = card('Today');
    expect(within(today).getAllByText('Not yet available')).toHaveLength(4);
    expect(today.textContent).not.toMatch(/\b0\b/);
    cleanup();
    show(
      <SupportClient
        queue={queue({
          figures: {
            answeredOnTime: { met: 1, of: 2 },
            firstAnswerMinutes: 18,
            solvedInOneReply: { count: 1, of: 1 },
            ratings: { poor: 0, fine: 1, great: 2 },
          },
        })}
        answers={[]}
      />,
    );
    const counted = card('Today');
    expect(within(counted).getAllByText('Observed')).toHaveLength(4);
    expect(counted.textContent).toMatch(/50%.*18 min.*100%.*2 great · 1 fine · 0 poor/);
  });

  it('the filters show their counts and change the URL by the keyboard; an empty list says so', async () => {
    const user = userEvent.setup();
    show(<SupportClient queue={queue()} answers={[]} />);
    screen.getByRole('radio', { name: 'All 3' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(replace).toHaveBeenCalledWith('/ops/support?filter=new');
    cleanup();
    show(
      <SupportClient
        queue={queue({ rows: [], total: 0, counts: { all: 0, new: 0, mine: 0, waiting: 0, solved: 0 } })}
        answers={[]}
      />,
    );
    expect(screen.getByText('No open requests. New ones show here.')).toBeTruthy();
  });

  it('"Take it" that lost says who has it', async () => {
    actions.takeRequest.mockResolvedValue({ takenBy: 'Theo Platform' });
    show(<SupportClient queue={queue()} answers={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Take it: CR-1001' }));
    expect(await screen.findByText('Theo Platform has this one.')).toBeTruthy();
    expect(actions.takeRequest).toHaveBeenCalledWith(queue().rows[0]?.id);
  });

  it('assigns from a list of the team, the least busy first, with "Free" for someone with none', async () => {
    const user = userEvent.setup();
    show(<SupportClient queue={queue()} answers={[]} />);
    const opener = screen.getByRole('button', { name: 'Assign CR-1001' });
    opener.focus();
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'Assign CR-1001' });
    expect(
      within(dialog)
        .getAllByRole('radio')
        .map((r) => r.parentElement?.textContent),
    ).toEqual(['Theo Platform · Free', 'Pia Platform (you) · 2 open']);
    expect(await violations()).toEqual([]);
    await user.click(within(dialog).getByRole('radio', { name: 'Theo Platform · Free' }));
    await user.click(within(dialog).getByRole('button', { name: 'Assign' }));
    expect(actions.assignRequest).toHaveBeenCalledWith({ requestId: queue().rows[0]?.id, assigneeUserId: THEO });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it('writes a request for a customer from the dialog', async () => {
    const user = userEvent.setup();
    actions.listCustomerWorkspaces.mockResolvedValue([{ id: PIA, name: 'Gulf Talent Partners' }]);
    show(<SupportClient queue={queue()} answers={[]} />);
    await user.click(screen.getByRole('button', { name: 'New request for a customer' }));
    const dialog = screen.getByRole('dialog', { name: 'New request for a customer' });
    await user.click(within(dialog).getByRole('combobox', { name: 'Workspace' }));
    await user.click(await screen.findByRole('option', { name: 'Gulf Talent Partners' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Member’s email' }), 'layla@example.com');
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), 'Cannot open any job');
    await user.type(within(dialog).getByRole('textbox', { name: 'What happened' }), 'Synthetic.');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(actions.createCustomerRequest).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: PIA, memberEmail: 'layla@example.com', title: 'Cannot open any job' }),
    );
    expect(await screen.findByText('Saved. They see it in My requests.')).toBeTruthy();
  });

  it('adds, edits and removes a saved answer', async () => {
    const user = userEvent.setup();
    const answers = [{ id: PIA, title: 'Emails are late', text: 'Synthetic: on their way.' }];
    show(<SupportClient queue={queue()} answers={answers} />);
    await user.click(screen.getByRole('button', { name: 'Saved answers' }));
    await user.click(screen.getByRole('button', { name: 'Edit Emails are late' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(actions.saveAnswer).toHaveBeenCalledWith(answers[0]);
    await user.click(screen.getByRole('button', { name: 'Remove Emails are late' }));
    expect(actions.removeAnswer).toHaveBeenCalledWith(PIA);
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Sign-in');
    await user.type(screen.getByRole('textbox', { name: 'Answer' }), 'Synthetic: try again.');
    await user.click(screen.getByRole('button', { name: 'Add answer' }));
    expect(actions.saveAnswer).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), title: 'Sign-in' }),
    );
  });
});

const detail = (over: Partial<SupportDetail> = {}): SupportDetail => ({
  ...row(1, { number: 'CR-2041' }),
  askerText: 'Synthetic: the emails came back.',
  createdAt: new Date('2026-11-24T04:20:00Z'),
  context: { page: '/app/jobs', errorReference: 'ML-7731' },
  problem: null,
  access: null,
  openProblems: [],
  messages: [
    {
      id: 'm1',
      kind: 'note',
      author: 'Theo Platform',
      text: 'Synthetic note.',
      createdAt: new Date('2026-11-24T04:40:00Z'),
    },
    { id: 'm2', kind: 'member', author: 'Layla Haddad', text: null, createdAt: new Date('2026-11-24T04:41:00Z') },
  ],
  team,
  me: PIA,
  facts: {
    company: 'Gulf Talent Partners',
    plan: null,
    trialEndsOn: null,
    members: 8,
    requestsThisMonth: 3,
    lastRating: 'great',
  },
  ...over,
});
const answers = [{ id: PIA, title: 'Emails are late', text: 'Synthetic: they are on their way.' }];
const box = () => screen.getByRole('textbox', { name: 'Your message' });

describe('one request', () => {
  it('shows the conversation, the team note marked, what came with it and counts only, and passes axe', async () => {
    show(<RequestClient request={detail()} answers={answers} />);
    const conversation = screen.getByRole('list', { name: 'Conversation' });
    expect(within(conversation).getByText('Only our team sees this')).toBeTruthy();
    expect(within(conversation).getByText('Removed')).toBeTruthy();
    expect(screen.getByText('ML-7731')).toBeTruthy();
    const facts = card('Gulf Talent Partners');
    expect(facts.textContent).toBe('Gulf Talent PartnersPlanNo planMembers8Requests this month3Last answer ratedGreat');
    expect(await violations()).toEqual([]);
  });

  it('a candidate’s question takes one answer, which solves it, and shows no company facts', async () => {
    show(
      <RequestClient request={detail({ candidate: '551', asker: null, company: null, facts: null })} answers={[]} />,
    );
    expect(screen.getAllByText(/Candidate, ending …551/).length).toBeGreaterThan(0);
    expect(screen.getByRole('radio', { name: 'Reply to the candidate' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send and solve' })).toBeTruthy();
    for (const name of ['Send, wait for them', 'Mark as solved'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(document.body.textContent).not.toMatch(/No name|Company not found/);
    expect(await violations()).toEqual([]);
  });

  it('leaves the plan out, not "No plan", when it may not be shown', () => {
    const { facts } = detail();
    show(
      <RequestClient
        request={detail({ facts: facts && { ...facts, plan: undefined, trialEndsOn: '2026-12-31' } })}
        answers={answers}
      />,
    );
    expect(card('Gulf Talent Partners').textContent).toBe(
      'Gulf Talent PartnersMembers8Requests this month3Last answer ratedGreat',
    );
  });

  // SAFETY: mutation check: made onPickAnswer call onSend -> this test failed
  it('a saved answer fills the box after what was typed and sends nothing', async () => {
    const user = userEvent.setup();
    show(<RequestClient request={detail()} answers={answers} />);
    await user.type(box(), 'Hello.');
    await user.click(screen.getByRole('button', { name: 'Saved answer' }));
    await user.click(screen.getByRole('button', { name: 'Use Emails are late' }));
    expect(box()).toHaveProperty('value', 'Hello.\n\nSynthetic: they are on their way.');
    expect(actions.sendReply).not.toHaveBeenCalled();
  });

  it('a note says only the team sees it and is saved as a note, by the keyboard', async () => {
    const user = userEvent.setup();
    show(<RequestClient request={detail()} answers={[]} />);
    screen.getByRole('radio', { name: 'Reply to Layla' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getAllByText('Only our team sees this')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Send and solve' })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'Your note' }), 'Synthetic note.');
    screen.getByRole('button', { name: 'Save' }).focus();
    await user.keyboard('{Enter}');
    expect(actions.saveNote).toHaveBeenCalledWith(detail().id, expect.objectContaining({ text: 'Synthetic note.' }));
    expect(actions.sendReply).not.toHaveBeenCalled();
  });

  it('"Send, wait for them" and "Send and solve" send the text; a retry of the same text keeps its key', async () => {
    const user = userEvent.setup();
    actions.sendReply.mockResolvedValueOnce({ error: 'failed' }).mockResolvedValue({});
    show(<RequestClient request={detail()} answers={[]} />);
    await user.type(box(), 'Synthetic answer.');
    await user.click(screen.getByRole('button', { name: 'Send, wait for them' }));
    await user.click(screen.getByRole('button', { name: 'Send and solve' }));
    const [first, second] = actions.sendReply.mock.calls.map((call) => call[1]);
    expect(first).toMatchObject({ text: 'Synthetic answer.', solve: false });
    expect(second).toMatchObject({ solve: true, key: first.key });
    await waitFor(() => expect(box()).toHaveProperty('value', ''));
  });

  it.each([['Send and solve'], ['Send, wait for them']])(
    '"%s" with an empty box marks the box, focuses it and sends nothing',
    async (name) => {
      show(<RequestClient request={detail()} answers={[]} />);
      await userEvent.click(screen.getByRole('button', { name }));
      expect(screen.getByText('Write your message first.')).toBeTruthy();
      expect(box().getAttribute('aria-invalid')).toBe('true');
      await waitFor(() => expect(document.activeElement).toBe(box()));
      expect(actions.sendReply).not.toHaveBeenCalled();
      await userEvent.type(box(), 'S');
      expect(box().getAttribute('aria-invalid')).toBeNull();
    },
  );

  it('a send refused as closed gives the reason and keeps the text', async () => {
    actions.sendReply.mockResolvedValue({ error: 'closed' });
    show(<RequestClient request={detail()} answers={[]} />);
    await userEvent.type(box(), 'Synthetic answer.');
    await userEvent.click(screen.getByRole('button', { name: 'Send and solve' }));
    expect(await screen.findByText(/closed meanwhile.*still here/)).toBeTruthy();
    expect(box()).toHaveProperty('value', 'Synthetic answer.');
  });

  it('"Mark as solved" changes nothing until confirmed; a closed request takes nothing', async () => {
    const user = userEvent.setup();
    show(<RequestClient request={detail()} answers={[]} />);
    await user.click(screen.getByRole('button', { name: 'Mark as solved' }));
    expect(actions.markSolved).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark as solved' }));
    expect(actions.markSolved).toHaveBeenCalledWith(detail().id);
    cleanup();
    show(<RequestClient request={detail({ status: 'closed', minutesLeft: null })} answers={[]} />);
    expect(screen.getByText('This request is closed. It takes no new message.')).toBeTruthy();
    for (const name of ['Send and solve', 'Mark as solved', 'Pass to someone', 'Take it'])
      expect(screen.queryByRole('button', { name })).toBeNull();
  });
});

const PROBLEM = '0190d4a2-0000-7000-8000-00000000e001';
const problem: SupportProblem = {
  id: PROBLEM,
  title: 'Emails are slow',
  text: 'Emails are slow this morning. We are on it.',
  status: 'open',
  startedAt: new Date('2026-11-24T03:40:00Z'),
  openRequests: 2,
  pendingWorkspaces: 0,
};
const grouped: SupportProblemDetail = {
  ...problem,
  requests: [1, 2].map((n) => {
    const { id, number, title, company, candidate, status } = row(n, {});
    return { id, number, title, company, candidate, status };
  }),
};

// AIV-P2-189: the band, "Part of a problem", and one answer for everyone behind its preview.
describe('a known problem', () => {
  it('the band says how many and links to the problem; "New problem" warns the text is public', async () => {
    const user = userEvent.setup();
    show(<SupportClient queue={queue({ problems: [problem] })} answers={[]} />);
    const band = card('One problem, 2 requests: emails are slow');
    expect(band.textContent).toContain('Started 07:40 Gulf time. Emails are slow this morning. We are on it.');
    expect(within(band).getByRole('link', { name: 'Answer all 2' }).getAttribute('href')).toBe(
      `/ops/support/problems/${PROBLEM}#answer`,
    );
    screen.getByRole('button', { name: 'New problem' }).focus();
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'New known problem' });
    expect(within(dialog).getByText(/Do not name a customer or a candidate\./)).toBeTruthy();
    expect(await violations()).toEqual([]);
    await user.type(within(dialog).getByRole('textbox', { name: 'Name the problem' }), 'Emails are slow');
    await user.type(within(dialog).getByRole('textbox', { name: 'What members read' }), 'Synthetic.');
    await user.click(within(dialog).getByRole('button', { name: 'Open the problem' }));
    expect(actions.openProblem).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Emails are slow', text: 'Synthetic.', subject: 'broken' }),
    );
    expect(await screen.findByText('The problem is open. Members see it on Help.')).toBeTruthy();
  });

  it('a request shows its problem and can leave it; another can be added to an open one', async () => {
    const user = userEvent.setup();
    show(<RequestClient request={detail({ problem })} answers={[]} />);
    const part = card('Part of a problem');
    expect(part.textContent).toContain('Emails are slow2 requests, since 07:40 Gulf time');
    await user.click(within(part).getByRole('button', { name: 'Remove from the problem' }));
    expect(actions.groupRequest).toHaveBeenCalledWith({ requestId: detail().id, problemId: null });
    cleanup();
    show(<RequestClient request={detail({ openProblems: [problem] })} answers={[]} />);
    await user.click(screen.getByRole('combobox', { name: 'Choose a problem' }));
    await user.click(await screen.findByRole('option', { name: 'Emails are slow' }));
    await user.click(screen.getByRole('button', { name: 'Add to the problem' }));
    expect(actions.groupRequest).toHaveBeenLastCalledWith({ requestId: detail().id, problemId: PROBLEM });
  });

  it('the requests are a table, ten a page, and a candidate’s names nobody', async () => {
    const user = userEvent.setup();
    const [first, second] = grouped.requests as [
      SupportProblemDetail['requests'][number],
      SupportProblemDetail['requests'][number],
    ];
    const many = Array.from({ length: 9 }, (_, i) => ({ ...second, id: `r${i}`, number: `CR-20${i}` }));
    show(
      <ProblemClient
        problem={{
          ...grouped,
          requests: [{ ...first, title: null, company: null, candidate: '551' }, second, ...many],
        }}
      />,
    );
    const table = screen.getByRole('table', { name: 'Requests' });
    const lines = within(table).getAllByRole('row').slice(1);
    expect(lines).toHaveLength(10);
    expect(lines[0]?.textContent).toBe('CR-1001RemovedCandidate, ending …551Received');
    expect(await violations()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Next page' }));
    expect(within(screen.getByRole('table', { name: 'Requests' })).getAllByRole('row')).toHaveLength(2);
  });

  // SAFETY: mutation check: made "Answer all" call onAnswer without the preview -> this test failed
  it('"Answer all 2" previews both numbers and the text, and sends only on confirm, by keyboard', async () => {
    const user = userEvent.setup();
    actions.answerProblem.mockResolvedValue({
      answered: 1,
      refused: [{ requestId: grouped.requests[1]?.id, reason: 'closed' }],
    });
    show(<ProblemClient problem={grouped} />);
    const send = screen.getByRole('button', { name: 'Answer all 2' });
    expect(send).toHaveProperty('disabled', true);
    await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'Synthetic: they are on their way.');
    send.focus();
    await user.keyboard('{Enter}');
    const dialog = screen.getByRole('dialog', { name: 'Answer 2 requests?' });
    expect(dialog.textContent).toContain('To CR-1001, CR-1002:');
    expect(dialog.textContent).toContain('Synthetic: they are on their way.');
    expect(await violations()).toEqual([]);
    expect(actions.answerProblem).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Send to 2' }));
    expect(actions.answerProblem).toHaveBeenCalledExactlyOnceWith({
      problemId: PROBLEM,
      text: 'Synthetic: they are on their way.',
      requestIds: grouped.requests.map((r) => r.id),
    });
    expect(await screen.findByText('1 request answered. Not answered: CR-1002 (closed meanwhile).')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a send that failed keeps the text and the preview; "Mark as fixed" changes nothing until confirmed', async () => {
    const user = userEvent.setup();
    actions.answerProblem.mockResolvedValue({ error: 'failed' });
    show(<ProblemClient problem={grouped} />);
    await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'Synthetic.');
    await user.click(screen.getByRole('button', { name: 'Answer all 2' }));
    await user.click(screen.getByRole('button', { name: 'Send to 2' }));
    expect(await screen.findByText(/Nobody is answered twice/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('textbox', { name: 'Your answer' })).toHaveProperty('value', 'Synthetic.');
    await user.click(screen.getByRole('button', { name: 'Mark as fixed' }));
    expect(actions.fixProblem).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Mark as fixed' }));
    expect(actions.fixProblem).toHaveBeenCalledWith(PROBLEM);
    cleanup();
    show(<ProblemClient problem={{ ...grouped, status: 'fixed', pendingWorkspaces: 1 }} />);
    expect(screen.getByText('Fixed. 1 workspace is still to be told.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tell the rest' })).toBeTruthy();
  });
});
