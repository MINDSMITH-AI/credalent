// @vitest-environment jsdom
import { intlConfig } from '@credalent/i18n';
import { IntlProvider } from '@credalent/i18n/react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ResendView, YouItem } from '../domain/desk.ts';
import { ActionCards } from './ActionCards.tsx';

// AIV-P1-266: My desk’s action cards, with the items AIV-P2-017 kept (AIV-P1-084's rubrics to approve, AIV-P1-170's
// requests not delivered). Synthetic job titles and names.

afterEach(cleanup);

let intl: Awaited<ReturnType<typeof intlConfig>>;
beforeAll(async () => {
  intl = await intlConfig('en', 'Asia/Dubai');
});
const show = (items: YouItem[], extra: Partial<Parameters<typeof ActionCards>[0]> = {}) =>
  render(
    <IntlProvider {...intl}>
      <ActionCards items={items} clients={[]} answered={[]} {...extra} />
    </IntlProvider>,
  );

// A row says how long it has waited in its meta, and since when in its opened detail; the cases below read the rest.
const WAITING = /Waiting (since today|on you|\d+ days?)|Since \w+ \d+ \w+, \d\d:\d\d Gulf time/g;
const since = new Date('2026-11-15T06:00:00Z');
const ITEMS: YouItem[] = [
  {
    kind: 'interview',
    key: 'i',
    jobId: 'qa',
    job: 'QA Automation Engineer',
    applicationIds: ['a-priya', 'a-daniel', 'a-hessa'],
    since,
    age: 0,
  },
  { kind: 'proof', key: 'e', jobId: 'qa', job: 'QA Automation Engineer', count: 2, since, age: 2 },
  {
    kind: 'pack',
    key: 'p',
    jobId: 'qa',
    packId: 'p1',
    job: 'QA Automation Engineer',
    client: 'Falcon Pay',
    since,
    age: 1,
  },
  { kind: 'rubric', key: 'r', jobId: 'j5', job: 'Senior Product Designer', version: 1, returned: false, since, age: 3 },
  {
    kind: 'scorecard',
    key: 's',
    jobId: 'j1',
    interviewId: 'i1',
    job: 'Senior AI Engineer',
    candidate: 'Daniel Novak',
    round: 1,
    scheduledAt: '2026-11-18T10:00:00.000Z',
    today: true,
    since,
    age: 0,
  },
  { kind: 'triage', key: 't', job: '', count: 212, pending: 2, since, age: 0 },
  { kind: 'roundDone', key: 'd', jobId: 'j1', job: 'Senior AI Engineer', round: 1, since, age: 0 },
];

describe('Scenario: The things that need her, one card each', () => {
  // AIV-P1-333: every card a title, one line of context and a specific verb; none reads "Open".
  it('every card has a title, one context line and a specific verb', () => {
    show(ITEMS, {
      clients: [
        {
          shareId: 's1',
          jobId: 'j1',
          job: 'Senior AI Engineer',
          client: 'Dune Logistics',
          href: '/app/jobs/j1/packs/p9',
        },
      ],
      answered: [
        {
          requestId: 'q1',
          jobId: 'j1',
          candidate: 'Sara Al Qahtani',
          job: 'Senior AI Engineer',
          href: '/x',
          refused: 1,
        },
      ],
    });
    const cards = screen.getAllByRole('listitem');
    expect(cards.map((r) => r.textContent?.replace(WAITING, ''))).toEqual([
      'Ready to interviewQA Automation EngineerInvite all 3',
      'Waiting on evidenceQA Automation Engineer. Requested 2 days ago.Review 2 evidence requests',
      'Shortlist to sendFalcon Pay is waitingSend shortlist',
      'Approve the scoring guideSenior Product Designer. Assessment cannot start.Review the scoring guide',
      'Round 1 scorecard: Daniel NovakSenior AI Engineer. Interview today at 14:00 Gulf time.Complete the scorecard',
      'Not yet assessed2 people in the Inbox not assessed yet.Assess fully',
      'Round 1 completeSenior AI EngineerRecord Round 1 decision',
      'Client decisions received: Senior AI EngineerFrom Dune LogisticsReview client decisions',
      'Sara Al Qahtani answered your evidence requestSenior AI Engineer1 file was rejected by the malware scanReview the answer',
    ]);
    for (const card of screen.getAllByRole('listitem')) expect(within(card).getAllByRole('link')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: /^Open/ })).toBeNull();
    // "Invite all 3" opens the ranking’s choose preview for those three: it changes nothing by itself.
    expect(screen.getByRole('link', { name: 'Invite all 3: QA Automation Engineer' }).getAttribute('href')).toBe(
      '/app/jobs/qa/candidates?invite=a-priya,a-daniel,a-hessa',
    );
    expect(
      screen.getByRole('link', { name: 'Review 2 evidence requests: QA Automation Engineer' }).getAttribute('href'),
    ).toBe('/app/jobs/qa/evidence');
    expect(screen.getByRole('link', { name: 'Send shortlist: QA Automation Engineer' }).getAttribute('href')).toBe(
      '/app/jobs/qa/packs/p1',
    );
    expect(
      screen.getByRole('link', { name: 'Review the scoring guide: Senior Product Designer' }).getAttribute('href'),
    ).toBe('/app/jobs/j5/rubric');
    expect(
      screen.getByRole('link', { name: 'Complete the scorecard: round 1, Senior AI Engineer' }).getAttribute('href'),
    ).toBe('/app/interviews/i1');
    expect(screen.getByRole('link', { name: 'Assess fully' }).getAttribute('href')).toBe('/app/inbox');
    expect(screen.getByRole('link', { name: 'Record Round 1 decision: Senior AI Engineer' }).getAttribute('href')).toBe(
      '/app/jobs/j1/pack',
    );
    expect(screen.getByRole('link', { name: 'Review client decisions: Senior AI Engineer' }).getAttribute('href')).toBe(
      '/app/jobs/j1/packs/p9',
    );
    expect(screen.getByRole('link', { name: 'Review the answer from Sara Al Qahtani' }).getAttribute('href')).toBe(
      '/x',
    );
  });

  it('a shortlist for the team’s own job names the job; a request sent today says so', () => {
    show([
      { ...(ITEMS[2] as YouItem & { kind: 'pack' }), client: null },
      { ...(ITEMS[1] as YouItem & { kind: 'proof' }), age: 0 },
    ]);
    expect(screen.getAllByRole('listitem').map((r) => r.textContent?.replace(WAITING, ''))).toEqual([
      'Shortlist to sendQA Automation EngineerSend shortlist',
      'Waiting on evidenceQA Automation Engineer. Requested today.Review 2 evidence requests',
    ]);
  });

  it('with everyone in the Inbox assessed, the triage card asks to review the new applications', () => {
    show([{ kind: 'triage', key: 't', job: '', count: 212, pending: 0, since, age: 0 }]);
    expect(screen.getAllByRole('listitem').map((r) => r.textContent?.replace(WAITING, ''))).toEqual([
      'Triage new applications212 people with a new application across your jobs.Review 212 new applicants',
    ]);
  });

  it('a returned version says so in words, not colour alone; an unnamed applicant is "an applicant"', () => {
    show([
      { ...ITEMS[3], returned: true } as YouItem,
      { ...(ITEMS[4] as YouItem & { kind: 'scorecard' }), candidate: null, today: false, scheduledAt: null },
    ]);
    expect(screen.getByText('Returned with a note')).toBeTruthy();
    expect(screen.getByText('Round 1 scorecard: an applicant')).toBeTruthy();
    expect(screen.getByText('Senior AI Engineer. Not scheduled yet.')).toBeTruthy();
  });
});

it('a candidate who chose an interview time, and one whose offered times are gone (AIV-P1-312)', () => {
  const offer = {
    kind: 'timeOffer' as const,
    jobId: 'j1',
    undelivered: false,
    job: 'Senior AI Engineer',
    since,
    age: 0,
  };
  show([
    { ...offer, key: 'a', interviewId: 'i1', candidate: 'Huda Al Mansoori', at: '2026-12-09T06:00:00.000Z' },
    { ...offer, key: 'b', interviewId: 'i2', candidate: null, at: null },
    { ...offer, key: 'c', interviewId: 'i3', candidate: 'Daniel Novak', at: null, undelivered: true },
  ]);
  expect(screen.getAllByRole('listitem').map((r) => r.textContent?.replace(WAITING, ''))).toEqual([
    'Huda Al Mansoori chose an interview timeSenior AI Engineer. Booked for Wed 9 Dec, 10:00 Gulf time.Open interviews',
    'Offer an applicant new interview timesSenior AI Engineer. The times you offered are no longer available.Open interviews',
    'Offer Daniel Novak new interview timesSenior AI Engineer. The email with the times may not have arrived.Open interviews',
  ]);
});

// AIV-P2-229: a request that asked only questions or practical facts has no file to refuse; its card reads the same.
it('a request answered with no file has its card, with no scan line', () => {
  show([], {
    answered: [
      {
        requestId: 'q2',
        jobId: 'j2',
        candidate: 'Karim Nasser',
        job: 'Senior Product Manager, Payments',
        href: '/app/candidates/p-karim?job=j2',
        refused: 0,
      },
    ],
  });
  const card = screen.getByRole('listitem');
  expect(card.textContent?.replace(WAITING, '')).toBe(
    'Karim Nasser answered your evidence requestSenior Product Manager, PaymentsReview the answer',
  );
  expect(
    within(card)
      .getByRole('link', { name: /Review the answer/ })
      .getAttribute('href'),
  ).toBe('/app/candidates/p-karim?job=j2');
});

describe('Scenario: Nothing needs her today', () => {
  it('renders no card, and keeps the titled panel so "Your jobs" is not alone (AIV-P1-787)', () => {
    show([]);
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(screen.getByRole('heading', { name: 'What needs you today' }).closest('.sr-only')).toBeNull();
    expect(screen.getByText('New work shows here.')).toBeTruthy();
  });
});

const view = (over: Partial<ResendView> = {}): ResendView => ({
  opened: null,
  address: '',
  onAddress: vi.fn(),
  error: null,
  done: null,
  sent: [],
  onOpen: vi.fn(),
  onCancel: vi.fn(),
  onConfirm: vi.fn(async () => undefined),
  ...over,
});
const showWith = (items: YouItem[], resend: ResendView) =>
  render(
    <IntlProvider {...intl}>
      <ActionCards items={items} clients={[]} answered={[]} resend={resend} />
    </IntlProvider>,
  );

describe('An evidence request not delivered (AIV-P1-170)', () => {
  const sara: YouItem & { kind: 'undelivered' } = {
    kind: 'undelivered',
    key: 'u',
    jobId: 'j1',
    requestId: 'r1',
    job: 'Senior AI Engineer',
    candidate: 'Sara Al Qahtani',
    failure: 'bounced',
    address: 'sara.al.qahtani@example.com',
    message: 'Hi Sara,\n\nCould you share the evaluation set?',
    since,
    age: 1,
  };
  it('its card says why, and has one "Send again" button that only opens the preview', () => {
    const resend = view();
    showWith([sara, { ...sara, key: 'a', requestId: 'r2', candidate: null, failure: 'failed', age: 0 }], resend);
    expect(screen.getAllByRole('listitem').map((r) => r.textContent?.replace(WAITING, ''))).toEqual([
      'Evidence request not delivered: Sara Al QahtaniSenior AI Engineer. The email bounced.Send again',
      'Evidence request not delivered: an applicantSenior AI Engineer. The email may not have arrived.Send again',
    ]);
    // The name carries the candidate, so no two buttons read alike (AIV-P1-497).
    const [first] = screen.getAllByRole('button', {
      name: 'Send again: evidence request to Sara Al Qahtani for Senior AI Engineer',
    });
    expect(
      screen.getByRole('button', { name: 'Send again: evidence request to an applicant for Senior AI Engineer' }),
    ).toBeTruthy();
    fireEvent.click(first as HTMLElement);
    expect(resend.onOpen).toHaveBeenCalledWith(sara);
    expect(resend.onConfirm).not.toHaveBeenCalled();
  });

  it('the preview shows the message as sent; only its Send again sends', () => {
    const resend = view({ opened: sara, address: sara.address });
    showWith([sara], resend);
    const preview = screen.getByRole('region', { name: 'Send the evidence request to Sara Al Qahtani again' });
    expect(preview.textContent).toContain('For Senior AI Engineer');
    expect(preview.textContent).toContain('Could you share the evaluation set?');
    fireEvent.click(within(preview).getByRole('button', { name: 'Send again' }));
    expect(resend.onConfirm).toHaveBeenCalledOnce();
  });

  it('the preview shows the address it went to and lets it be corrected before sending', () => {
    const resend = view({ opened: sara, address: sara.address });
    showWith([sara], resend);
    const field = screen.getByLabelText('Email address') as HTMLInputElement;
    expect(field.value).toBe('sara.al.qahtani@example.com');
    fireEvent.change(field, { target: { value: 'sara@example.com' } });
    expect(resend.onAddress).toHaveBeenCalledWith('sara@example.com');
  });

  it('a request sent again leaves the list, and the success line names who it went to', () => {
    showWith([sara], view({ sent: ['r1'], done: { candidate: 'Sara Al Qahtani' } }));
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(
      'Evidence request sent to Sara Al Qahtani again. Nothing else changed.',
    );
  });
});

describe('Scenario: Waiting work is on the desk (AIV-P1-786)', () => {
  it('names the person with no interview time and the people with no decision, each with its action', () => {
    show([
      { kind: 'toSchedule', key: 'ts', jobId: 'qa', job: 'QA Automation Engineer', count: 1, since, age: 0 },
      { kind: 'undecided', key: 'u', jobId: 'qa', job: 'QA Automation Engineer', count: 6, since, age: 2 },
    ]);
    expect(screen.getByText('QA Automation Engineer. 1 person has no time yet.')).toBeTruthy();
    expect(screen.getByText('QA Automation Engineer. 6 people have no final decision.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Set 1 interview time: QA Automation Engineer' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Review 6 people: QA Automation Engineer' }).getAttribute('href')).toBe(
      '/app/jobs/qa/candidates',
    );
  });
});
