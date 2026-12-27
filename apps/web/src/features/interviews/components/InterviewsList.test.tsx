// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { InterviewRow, PanelView } from '../domain/interviews.ts';
import { InterviewsList, PanelActions, RowActions, type InterviewsListView } from './InterviewsList.tsx';

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});

const show = (view: InterviewsListView, empty?: ReactNode) =>
  render(
    <IntlProvider {...intl}>
      <InterviewsList view={view} empty={empty} />
    </IntlProvider>,
  );

// The Interviews artboard’s rows on 18 Nov 2026 (synthetic cast, personas.md). Times are Gulf time.
const row = (over: Partial<InterviewRow>): InterviewRow => ({
  id: 'i1',
  candidate: 'Daniel Novak',
  job: 'Senior AI Engineer',
  round: 1,
  roundName: null,
  interviewer: null,
  interviewerUserId: '0190d4a2-0000-7000-8000-0000000a1e5a',
  scheduledAt: '2026-11-18T10:00:00.000Z',
  today: true,
  status: 'in_progress',
  dueDays: null,
  competencies: ['Retrieval and evaluation', 'Cost and reliability'],
  nextRound: null,
  guide: null,
  meetingUrl: null,
  meetingTool: null,
  applicationId: 'a1',
  jobId: 'j1',
  panel: null,
  ownerJoin: null,
  candidateId: 'c1',
  moved: false,
  withdrawn: false,
  plannedAt: '2026-11-10T08:00:00.000Z',
  match: null,
  client: null,
  ...over,
});
const daniel = row({});
const karim = row({
  id: 'i2',
  candidate: 'Karim Nasser',
  job: 'Senior Product Manager, Payments',
  round: 2,
  roundName: null,
  interviewer: 'CPO, Payments',
  scheduledAt: '2026-11-21T07:00:00.000Z',
  today: false,
  status: 'scheduled',
  competencies: ['Prioritisation'],
});
const anjali = row({
  id: 'i3',
  candidate: 'Anjali Iyer',
  job: 'Senior Product Manager, Payments',
  scheduledAt: '2026-11-16T07:00:00.000Z',
  today: false,
  status: 'scorecard_due',
  dueDays: 2,
  competencies: ['Working with engineering and design'],
});

const ready = (over: Partial<Extract<InterviewsListView, { status: 'ready' }>> = {}): InterviewsListView => ({
  status: 'ready',
  view: 'ongoing',
  onViewChange: () => {},
  rows: [daniel, karim, anjali],
  counts: { ongoing: 3, completed: 0, cancelled: 0 },
  people: 0,
  jobs: 0,
  schedule: null,
  meetingLink: null,
  start: { pending: false, onStart: () => {} },
  planNext: { pending: false, outcome: null, interviewId: null, onPlan: () => {} },
  panel: null,
  ...over,
});

const cellsOf = (name: string) =>
  within(screen.getByText(name).closest('tr') as HTMLElement)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);

const actions = (name: string) =>
  within(screen.getByText(name).closest('tr') as HTMLElement)
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label'));

describe('Scenario: Ongoing interviews', () => {
  it('Daniel Novak’s row reads as the artboard does, with the signed-in member as "You"', () => {
    show(ready());
    expect(cellsOf('Daniel Novak')).toEqual([
      'Daniel Novak',
      // AIV-P1-713: the job is its own column, a link to the job.
      'Senior AI Engineer',
      // AIV-P1-165 §12: "Round 1", never "structured screen".
      'Round 1',
      'You',
      'Today, 14:00 Gulf time',
      'In progress',
      'Retrieval and evaluation, Cost and reliability',
      // Icon-only in the table: its name is on the link (AIV-P1-530).
      '',
    ]);
  });

  it('Karim Nasser’s Round 2 names its interviewer and its time in the workspace time zone', () => {
    show(ready());
    expect(cellsOf('Karim Nasser').slice(2, 6)).toEqual([
      'Round 2',
      'CPO, Payments',
      'Sat 21 Nov, 11:00 Gulf time',
      // The guide's state is a word of the status (AIV-P1-694).
      'ScheduledNo guide yet',
    ]);
  });

  it('the tabs carry each count', () => {
    show(ready({ counts: { ongoing: 5, completed: 14, cancelled: 0 } }));
    expect(screen.getByRole('radio', { name: 'Ongoing 5' })).toHaveProperty('checked', true);
    expect(screen.getByRole('radio', { name: 'Completed 14' })).toHaveProperty('checked', false);
  });
});

describe('Row action by status', () => {
  it('in progress: "Open scorecard" links to the interview', () => {
    show(ready());
    const daniels = screen.getByText('Daniel Novak').closest('tr') as HTMLElement;
    expect(within(daniels).getByRole('link', { name: 'Open scorecard for Daniel Novak' }).getAttribute('href')).toBe(
      '/app/interviews/i1',
    );
    // The in-progress and the overdue rows link; a scheduled row does not.
    expect(screen.getAllByRole('link', { name: /Open scorecard/ })).toHaveLength(2);
  });

  it('Scenario: Overdue scorecard: status "Scorecard due", the day alone and "Scorecard due, 2 days"', () => {
    show(ready());
    expect(cellsOf('Anjali Iyer').slice(4)).toEqual([
      'Mon 16 Nov',
      'Scorecard dueOverdue by 2 days',
      'Working with engineering and design',
      '',
    ]);
    // Nothing moves an interview to in progress yet, so the overdue row is how its scorecard is reached.
    const due = within(screen.getByText('Anjali Iyer').closest('tr') as HTMLElement).getByRole('link', {
      name: 'Open scorecard for Anjali Iyer',
    });
    expect(due.getAttribute('href')).toMatch(/^\/app\/interviews\/./);
  });

  // SAFETY: mutation check: returned "Guide ready" for a scheduled row -> this test failed
  it('scheduled: never "Guide ready" while no guide exists (AIV-P2-003); it says "No guide yet"', () => {
    show(ready());
    expect(cellsOf('Karim Nasser')[5]).toBe('ScheduledNo guide yet');
    expect(screen.queryByText('Guide ready')).toBeNull();
  });

  it('Scenario: the Interviews list shows "Guide ready" once the guide is stored (AIV-P2-003)', () => {
    show(ready({ rows: [daniel, { ...karim, guide: 'ready' }, anjali] }));
    const link = screen.getByRole('link', { name: 'Guide ready: open the interview guide for Karim Nasser' });
    expect(link.textContent).toBe('');
    expect(cellsOf('Karim Nasser')[5]).toBe('ScheduledGuide ready');
    expect(link.getAttribute('href')).toBe('/app/interviews/i2');
  });

  it('a guide that could not be generated says so and opens the scorecard', () => {
    show(ready({ rows: [{ ...karim, guide: 'failed' }] }));
    expect(screen.getByRole('link', { name: /Guide could not be generated for Karim Nasser/ })).toBeTruthy();
    expect(cellsOf('Karim Nasser')[5]).toBe('ScheduledGuide could not be generated');
  });

  it('no time yet on another member’s interview, and completed: no action', () => {
    const unscheduled = row({
      id: 'i4',
      candidate: 'Omar Al Suwaidi',
      interviewer: 'Lina Haddad',
      scheduledAt: null,
      today: false,
      status: 'to_schedule',
    });
    const done = row({ id: 'i5', candidate: 'Sara Al Qahtani', today: false, status: 'completed' });
    show(ready({ rows: [unscheduled, done] }));
    expect(cellsOf('Omar Al Suwaidi').slice(4)).toEqual([
      'No time yet',
      'Not scheduled yet',
      'Retrieval and evaluation, Cost and reliability',
      '',
    ]);
    expect(cellsOf('Sara Al Qahtani').slice(5)).toEqual([
      'Completed',
      'Retrieval and evaluation, Cost and reliability',
      '',
    ]);
  });

  // AIV-P1-E19: a guest who has not accepted can be taken off the round from the row.
  it('a waiting guest has a row action that asks to remove them from that round', async () => {
    const onOpen = vi.fn();
    const waiting = { invitationId: 'inv-1', name: 'Daniel Reyes' };
    const panel = { onOpen } as unknown as PanelView;
    show(ready({ rows: [row({ guestsWaiting: [waiting] })], panel }));
    await userEvent.click(screen.getByRole('button', { name: /^More actions for the interview with/ }));
    await userEvent.click(
      screen.getByRole('menuitem', { name: /Remove Daniel Reyes \(not accepted yet\) from the round/ }),
    );
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1' }), 'removeGuest', waiting);
  });

  // AIV-P1-E19: the selected interview's panel actions offer the same removal as an icon button.
  it('the interview panel has a Remove icon button for a waiting guest', async () => {
    const onPanel = vi.fn();
    const waiting = { invitationId: 'inv-1', name: 'Daniel Reyes' };
    const value = { onSchedule: null, start: null, planNext: null, onMeetingLink: null, onPanel, onLink: null };
    render(
      <IntlProvider {...intl}>
        <RowActions value={value}>
          <PanelActions row={row({ guestsWaiting: [waiting] })} />
        </RowActions>
      </IntlProvider>,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove Daniel Reyes (not accepted yet) from the round' }),
    );
    expect(onPanel).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1' }), 'removeGuest', waiting);
  });

  // AIV-P1-165 §12: a scheduled interview’s scorecard can be opened.
  it('"Start interview" on an interview that has not started, for its interviewer, starts that interview', async () => {
    const onStart = vi.fn();
    const mine = row({ id: 'i6', candidate: 'Maria Santos', today: false, status: 'scheduled' });
    const unscheduled = row({ id: 'i7', candidate: 'Omar Al Suwaidi', scheduledAt: null, status: 'to_schedule' });
    show(ready({ rows: [mine, unscheduled, karim], start: { pending: false, onStart } }));
    await userEvent.click(screen.getByRole('button', { name: 'Start interview with Maria Santos' }));
    expect(onStart).toHaveBeenCalledWith('i6', undefined);
    expect(screen.getByRole('button', { name: 'Start interview with Omar Al Suwaidi' })).toBeTruthy();
    // SAFETY: mutation check: `startable` offered it to any member -> this assertion failed (Karim’s interview is
    // another interviewer’s, and this member does not plan interviews).
    expect(screen.queryByRole('button', { name: 'Start interview with Karim Nasser' })).toBeNull();
  });

  it('a member who plans interviews may start any, beside "Schedule" while it has no time', () => {
    const schedule = {
      onOpen: vi.fn(),
      done: false,
      row: null,
      people: null,
      interviewers: [],
    } as unknown as NonNullable<Extract<InterviewsListView, { status: 'ready' }>['schedule']>;
    const unscheduled = row({
      id: 'i7',
      candidate: 'Omar Al Suwaidi',
      interviewer: 'Lina Haddad',
      scheduledAt: null,
      status: 'to_schedule',
    });
    show(ready({ rows: [unscheduled, karim], schedule }));
    // The row's first action, then its "More actions" menu (AIV-P1-694).
    expect(actions('Omar Al Suwaidi')).toEqual([
      'Schedule Omar Al Suwaidi',
      'More actions for the interview with Omar Al Suwaidi',
    ]);
    expect(actions('Karim Nasser')).toEqual([
      'Start interview with Karim Nasser',
      'More actions for the interview with Karim Nasser',
    ]);
  });

  // AIV-P1-220, WCAG 2.5.3 Label in Name: voice control reaches a control by the words it shows.
  // SAFETY: mutation check: restored "Open the interview guide for {name}" -> this test failed on "Guide ready"
  it('every action’s accessible name starts with its visible text or its icon’s tooltip, a ready guide included', async () => {
    const schedule = {
      onOpen: vi.fn(),
      done: false,
      row: null,
      people: null,
      interviewers: [],
    } as unknown as NonNullable<Extract<InterviewsListView, { status: 'ready' }>['schedule']>;
    const meetingLink = { onOpen: vi.fn(), done: null, row: null } as unknown as NonNullable<
      Extract<InterviewsListView, { status: 'ready' }>['meetingLink']
    >;
    const unscheduled = row({ id: 'i7', candidate: 'Omar Al Suwaidi', scheduledAt: null, status: 'to_schedule' });
    const linked = { ...karim, guide: 'ready' as const, meetingUrl: 'https://meet.credalent.example/k' };
    show(ready({ rows: [daniel, linked, unscheduled, anjali], schedule, meetingLink }));
    const seen = new Set<string>();
    for (const tr of screen.getAllByRole('row').slice(1)) {
      const action = within(tr).getAllByRole('cell').at(-1) as HTMLElement;
      for (const control of [...within(action).queryAllByRole('button'), ...within(action).queryAllByRole('link')]) {
        // The menu's own actions: open it, read them, close it.
        if (control.getAttribute('aria-label')?.startsWith('More actions')) {
          await userEvent.click(control);
          for (const item of screen.getAllByRole('menuitem')) {
            const words = item.textContent ?? '';
            seen.add(words);
            expect((item.getAttribute('aria-label') ?? words).startsWith(words), words).toBe(true);
          }
          await userEvent.keyboard('{Escape}');
          continue;
        }
        // An icon button’s words are its tooltip, shown on focus.
        if (!control.textContent) act(() => control.focus());
        const visible = control.textContent || ((await screen.findByRole('tooltip')).textContent ?? '');
        act(() => control.blur());
        seen.add(visible);
        expect((control.getAttribute('aria-label') ?? visible).startsWith(visible), visible).toBe(true);
      }
    }
    expect([...seen]).toEqual(
      expect.arrayContaining(['Start interview', 'Schedule', 'Guide ready', 'Add meeting link', 'Change meeting link']),
    );
  });

  it('every status badge has an icon beside its word, never colour alone', () => {
    show(ready());
    for (const word of ['In progress', 'Scheduled', 'Scorecard due'])
      expect(screen.getByText(word, { selector: 'span' }).querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });
});

describe('Scenario: Completed tab and summary', () => {
  it('choosing "Completed" reports the view', async () => {
    const onViewChange = vi.fn();
    show(ready({ onViewChange, counts: { ongoing: 3, completed: 14, cancelled: 0 } }));
    await userEvent.click(screen.getByRole('radio', { name: 'Completed 14' }));
    expect(onViewChange).toHaveBeenCalledWith('completed');
  });

  it('the summary counts interviews, people and jobs, and states its basis (AGENTS.md 1.7)', () => {
    show(ready({ counts: { ongoing: 5, completed: 14, cancelled: 0 }, people: 9, jobs: 2 }));
    const summary = screen.getByText('14 interviews completed with 9 people across 2 jobs so far.');
    expect(within(summary).getByText('Observed')).toBeTruthy();
  });

  it('one of each is singular, and nothing completed shows no summary', () => {
    show(ready({ counts: { ongoing: 0, completed: 1, cancelled: 0 }, people: 1, jobs: 1 }));
    expect(screen.getByText('1 interview completed with 1 person across 1 job so far.')).toBeTruthy();
    cleanup();
    show(ready());
    expect(screen.queryByText(/so far\.$/)).toBeNull();
  });
});

describe('Scenario: Plan the next round (AIV-P2-096)', () => {
  it('a completed interview with a next round on the plan offers it by name, and reports which', async () => {
    const onPlan = vi.fn();
    const held = row({ status: 'completed', nextRound: { round: 2, name: 'Technical' } });
    show(
      ready({
        view: 'completed',
        rows: [held, { ...anjali, status: 'completed' }],
        planNext: { pending: false, outcome: null, interviewId: null, onPlan },
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Plan Technical for Daniel Novak' }));
    expect(onPlan).toHaveBeenCalledWith('i1');
    // None on the plan, or already planned: nothing is offered.
    expect(screen.getAllByRole('button', { name: /^Plan / })).toHaveLength(1);
  });
});

describe('Scenario: Empty state', () => {
  it('a workspace with no interviews says how to choose candidates', () => {
    show(ready({ rows: [], counts: { ongoing: 0, completed: 0, cancelled: 0 } }));
    expect(screen.getByText('No interviews yet.')).toBeTruthy();
  });

  // AIV-P1-165 §12: a job’s Interviews tab teaches the next step in place of an empty table.
  it('with no interview at all, a job’s tab shows its own empty state, and the table once there is one', () => {
    const teach = <p>Choose candidates from the ranking</p>;
    show(ready({ rows: [], counts: { ongoing: 0, completed: 0, cancelled: 0 } }), teach);
    expect(screen.getByText('Choose candidates from the ranking')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    cleanup();
    show(ready(), teach);
    expect(screen.queryByText('Choose candidates from the ranking')).toBeNull();
    expect(screen.getByRole('table', { name: 'Interviews' })).toBeTruthy();
  });

  it('an empty tab beside a full one says only that', () => {
    show(ready({ view: 'completed', rows: [], counts: { ongoing: 3, completed: 0, cancelled: 0 } }));
    expect(screen.getByText('No completed interviews yet.')).toBeTruthy();
  });
});

describe('Scenario: Loading and error', () => {
  it('skeleton rows with an accessible "Loading interviews…" status', () => {
    show({ status: 'loading' });
    expect(screen.getByRole('table', { name: 'Interviews' }).getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('status').textContent).toBe('Loading interviews…');
  });

  it('a failed request says so and retries', async () => {
    const onRetry = vi.fn();
    show({ status: 'error', onRetry });
    expect(screen.getByRole('alert').textContent).toBe('We could not load the interviews. Try again.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});

const showJob = (showJobProp: boolean) =>
  render(
    <IntlProvider {...intl}>
      <InterviewsList view={ready()} showJob={showJobProp} />
    </IntlProvider>,
  );

// AIV-P1-380: a job’s own tab leaves its title off each row; the all-jobs page keeps it.
describe('Scenario: A job tab does not repeat the job title', () => {
  // SAFETY: mutation check: the title shown whatever `showJob` says -> this test failed (the job was listed).
  it('shows the job under each name by default, and not with showJob off', () => {
    showJob(true);
    expect(screen.getAllByText('Senior Product Manager, Payments').length).toBeGreaterThan(0);
    cleanup();
    showJob(false);
    expect(screen.queryByText('Senior Product Manager, Payments')).toBeNull();
    expect(screen.getByText('Daniel Novak')).toBeTruthy();
  });
});

// AIV-P1-713: the Job column is a link to the job's workspace on the global list, and absent on a job's own tab.
describe('Scenario: Job names link to the job', () => {
  it('links each job title to its workspace', () => {
    showJob(true);
    const link = screen.getAllByRole('link', { name: 'Senior Product Manager, Payments' })[0];
    expect(link?.getAttribute('href')).toMatch(/^\/app\/jobs\/[^/]+\/interviews$/);
    expect(screen.getByRole('columnheader', { name: 'Job' })).toBeTruthy();
    cleanup();
    showJob(false);
    expect(screen.queryByRole('columnheader', { name: 'Job' })).toBeNull();
  });

  it('draws the global tabs and the filters it is given', () => {
    render(
      <IntlProvider {...intl}>
        <InterviewsList
          view={ready({
            view: 'scorecards-due',
            tabs: ['today', 'upcoming', 'to-schedule', 'scorecards-due', 'completed'],
            counts: {
              ongoing: 5,
              completed: 1,
              cancelled: 0,
              today: 1,
              upcoming: 2,
              'to-schedule': 1,
              'scorecards-due': 1,
            },
          })}
          filters={<p>filter bar</p>}
        />
      </IntlProvider>,
    );
    expect(screen.getByText('filter bar')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Scorecards due 1' })).toHaveProperty('checked', true);
    expect(screen.getByRole('radio', { name: 'To schedule 1' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /Cancelled/ })).toBeNull();
  });
});

// AIV-P1-760: the list sits beside the calendar's cards and, on a job, above the round plan: it never holds the page in
// place (DataTable `fill`), the page scrolls as a whole.
describe('the page frame', () => {
  it('does not hold the page in place', () => {
    show(ready());
    expect(screen.getAllByRole('table').length).toBeGreaterThan(0);
    expect(document.querySelector('[data-fill]')).toBeNull();
  });
});
