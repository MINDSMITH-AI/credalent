import type { JobRanking, RankingRow } from '@credalent/assessment';
import { getTranslations } from '@credalent/i18n';
import { describe, expect, it } from 'vitest';
import {
  approvalItems,
  byAge,
  coverageOf,
  dayPart,
  distinctTitles,
  demoWorkspace,
  jobCard,
  needsYou,
  needsYouFor,
  nextAction,
  nextStepHref,
  notYetAssessedCount,
  proofItem,
  toApproveItems,
  undeliveredItems,
  unsentPacks,
  type JobFacts,
  type YouItem,
} from './desk.ts';

const TZ = 'Asia/Dubai';
const now = new Date('2026-11-18T08:00:00Z'); // 18 November, 12:00 in Dubai
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

const row = (title: string, status: 'awaiting_approval' | 'approved', owner: string | null, sentAt = daysAgo(1)) => ({
  jobId: title,
  title,
  hiringOwnerUserId: owner,
  versionId: `${title}-v`,
  version: 2,
  status,
  approvedAt: null,
  sentAt,
});

describe('My desk rubric approvals (AIV-P1-014, AIV-P2-017)', () => {
  it('waiting items come first, oldest first, with the owner named by title; an approved one is done', () => {
    const items = approvalItems(
      [
        row('Senior AI Engineer', 'approved', 'head'),
        row('Staff Backend Engineer', 'awaiting_approval', 'vp', daysAgo(1)),
        row('QA Automation Engineer', 'awaiting_approval', 'vp', daysAgo(3)),
      ],
      new Map([
        ['head', { name: 'Head of Engineering', titled: true }],
        ['vp', { name: 'VP Engineering', titled: true }],
      ]),
      now,
      TZ,
    );
    expect(items.map((i) => [i.job, i.kind === 'approval' && i.done, i.age])).toEqual([
      ['QA Automation Engineer', false, 3],
      ['Staff Backend Engineer', false, 1],
      ['Senior AI Engineer', true, 1],
    ]);
    expect(items[1]).toMatchObject({ owner: { name: 'VP Engineering', titled: true } });
  });

  it('a job with no hiring owner, or one whose name cannot be read, names no one', () => {
    expect(approvalItems([row('QA', 'awaiting_approval', null)], new Map(), now, TZ)[0]).toMatchObject({ owner: null });
    expect(
      approvalItems([row('QA', 'awaiting_approval', 'x')], new Map([['x', { name: '', titled: false }]]), now, TZ)[0],
    ).toMatchObject({
      owner: null,
    });
  });
});

describe('toApproveItems (AIV-P1-084)', () => {
  it('marks a returned version and keeps when the version was made', () => {
    const since = daysAgo(3);
    expect(
      toApproveItems([
        { jobId: 'a', title: 'Senior Backend Engineer', version: 1, status: 'draft', since },
        { jobId: 'b', title: 'Platform Engineer', version: 2, status: 'returned', since },
      ]),
    ).toEqual([
      {
        kind: 'rubric',
        key: 'rubric-a-1',
        jobId: 'a',
        job: 'Senior Backend Engineer',
        version: 1,
        returned: false,
        since,
      },
      { kind: 'rubric', key: 'rubric-b-2', jobId: 'b', job: 'Platform Engineer', version: 2, returned: true, since },
    ]);
  });
});

describe('Waiting on you is ordered oldest first (AIV-P2-017)', () => {
  it('rubric 3 days, pack 1 day, scorecard and triage today', () => {
    const items = byAge(
      [
        { key: 'triage', job: '', since: daysAgo(0) },
        { key: 'scorecard', job: 'Senior AI Engineer', since: new Date('2026-11-18T10:00:00Z') },
        { key: 'pack', job: 'Senior AI Engineer', since: daysAgo(1) },
        { key: 'rubric', job: 'Senior Product Designer', since: daysAgo(3) },
      ],
      now,
      TZ,
    );
    expect(items.map((i) => [i.key, i.age])).toEqual([
      ['rubric', 3],
      ['pack', 1],
      ['triage', 0],
      ['scorecard', 0],
    ]);
  });
});

describe('proofItem: the job’s evidence waiting on evidence (AIV-P1-266)', () => {
  const job = { id: 'j', title: 'QA Automation Engineer' };
  it('counts the requests still with candidates, since the first was sent; drafts and answers are not waiting', () => {
    const requests = [
      { status: 'opened', sentAt: daysAgo(2) },
      { status: 'sent', sentAt: daysAgo(1) },
      { status: 'quiet', sentAt: daysAgo(3) },
      { status: 'draft', sentAt: null },
      { status: 'answered', sentAt: daysAgo(4) },
    ];
    expect(proofItem(job, requests)).toEqual({
      kind: 'proof',
      key: 'proof-j',
      jobId: 'j',
      job: 'QA Automation Engineer',
      count: 3,
      since: daysAgo(3),
    });
    expect(proofItem(job, requests.slice(3))).toBeNull();
  });
});

describe('Scenario Outline: The next action per job (AIV-P1-266)', () => {
  const none: JobFacts = { shortlistToSend: null, round2: null, toInterview: 0, verifyFirst: 0, acts: true };
  it.each([
    ['a shortlist is ready and not shared', { shortlistToSend: 'pk1', round2: 'pk2', toInterview: 3 }, 'sendShortlist'],
    ['a pack waits on a Round 2 decision', { round2: 'pk2', toInterview: 3, verifyFirst: 2 }, 'decideRound2'],
    ['3 Interview candidates are not yet chosen', { toInterview: 3, verifyFirst: 2 }, 'reviewTop'],
    ['no Interview candidates, 3 Verify first', { verifyFirst: 3 }, 'askProof'],
    ['nobody is assessed yet', {}, 'addCvs'],
    // A hiring owner neither sends, invites, requests nor adds CVs: only Round 2 is theirs to decide.
    ['a hiring owner, a shortlist ready', { acts: false, shortlistToSend: 'pk1', toInterview: 3 }, 'openCandidates'],
    ['a hiring owner, a pack waits on Round 2', { acts: false, round2: 'pk2', verifyFirst: 3 }, 'decideRound2'],
    ['a hiring owner, nobody assessed yet', { acts: false }, 'openCandidates'],
  ] as const)('%s: %s', (_situation, facts, kind) => {
    expect(nextAction({ ...none, ...facts }).kind).toBe(kind);
  });

  it('reads as the card says it', async () => {
    const t = await getTranslations('en', TZ);
    expect(t('desk.simple.askProof', { count: 3 })).toBe('Request evidence from 3');
    expect(nextAction({ ...none, verifyFirst: 3 })).toEqual({ kind: 'askProof', count: 3 });
    expect(nextAction({ ...none, shortlistToSend: 'pk1' })).toEqual({ kind: 'sendShortlist', packId: 'pk1' });
    expect(nextAction({ ...none, toInterview: 5 })).toEqual({ kind: 'reviewTop', count: 3 });
    expect(nextAction({ ...none, toInterview: 2 })).toEqual({ kind: 'reviewTop', count: 2 });
    expect(t('desk.simple.reviewTop', { count: 2 })).toBe('Review top 2');
    expect(
      ['sendShortlist', 'decideRound2', 'addCvs', 'openCandidates'].map((k) => t(`desk.simple.${k}` as never)),
    ).toEqual(['Send shortlist', 'Decide Round 2', 'Add CVs', 'Open candidates']);
  });
});

describe('The greeting by the hour in the workspace time zone (AIV-P1-266)', () => {
  // Dubai is UTC+4.
  it.each([
    ['2026-12-05T03:59:00Z', 'morning'],
    ['2026-12-05T07:59:00Z', 'morning'],
    ['2026-12-05T08:00:00Z', 'afternoon'],
    ['2026-12-05T13:59:00Z', 'afternoon'],
    ['2026-12-05T14:00:00Z', 'evening'],
    ['2026-12-05T19:59:00Z', 'evening'],
    ['2026-12-05T20:00:00Z', 'morning'],
  ])('%s is %s', (at, part) => {
    expect(dayPart(new Date(at), TZ)).toBe(part);
  });

  it('"Good morning", the day, and how many things need her, singular, plural and zero', async () => {
    const t = await getTranslations('en', TZ);
    const today = new Date('2026-12-05T04:30:00Z'); // Saturday 5 December, 08:30 in Dubai
    const part = dayPart(today, TZ);
    expect(t('desk.simple.title', { part, named: 'yes', name: 'Ayesha' })).toBe('Good morning, Ayesha');
    expect(t('desk.simple.title', { part, named: 'no', name: '' })).toBe('Good morning');
    expect(t('desk.simple.lead', { today, count: 3 })).toBe('Saturday 5 December. 3 things need you today.');
    expect(t('desk.simple.lead', { today, count: 1 })).toBe('Saturday 5 December. 1 thing needs you today.');
    expect(t('desk.simple.lead', { today, count: 0 })).toBe('Saturday 5 December. Nothing needs you today.');
  });
});

const item = (kind: YouItem['kind']) => ({ kind, key: kind, job: 'j', since: now, age: 0 }) as YouItem;

describe('"Things need you today" counts every action card, the kept items too (AIV-P1-266)', () => {
  it('the new cards, a rubric to approve, an undelivered request, a client answer and an answered request', () => {
    expect(
      needsYou({
        you: [item('interview'), item('proof'), item('pack'), item('rubric'), item('undelivered')],
        clientsReceived: [{ shareId: 's', jobId: 'j1', job: 'j', client: 'Falcon Pay', href: '/app' }],
        answered: [{ requestId: 'r', jobId: 'j1', candidate: null, job: 'j', href: '/app', refused: 0 }],
      }),
    ).toBe(7);
    expect(needsYou({ you: [], clientsReceived: [], answered: [] })).toBe(0);
  });

  // AIV-P1-283 "Needs your action matches My desk": the Jobs list counts the same cards, per job, by the job's id.
  // AIV-P1-527: namesake jobs (an open and a closed one, two open ones) share a title and never share cards; the
  // function takes no title any more, so a title match cannot come back without changing this test's calls.
  it('one job’s cards by id, so jobs with one title never share them, and never the Inbox’s triage card', () => {
    const ofJob = (kind: YouItem['kind'], jobId: string) => ({ ...item(kind), jobId }) as YouItem;
    const desk = {
      you: [
        ofJob('interview', 'j1'),
        ofJob('proof', 'j1'),
        ofJob('scorecard', 'j1'),
        ofJob('undelivered', 'j1'),
        // An open namesake and a closed one: all four share the title "j" and are told apart by id.
        ofJob('pack', 'j9'),
        ofJob('scorecard', 'closed-j'),
        { ...item('triage'), job: '' },
      ],
      clientsReceived: [{ shareId: 's', jobId: 'j1', job: 'j', client: 'Falcon Pay', href: '/app' }],
      answered: [{ requestId: 'r', jobId: 'j9', candidate: null, job: 'j', href: '/app', refused: 0 }],
    };
    expect(needsYouFor(desk, { id: 'j1' })).toBe(5);
    expect(needsYouFor(desk, { id: 'j9' })).toBe(2);
    expect(needsYouFor(desk, { id: 'closed-j' })).toBe(1);
    expect(needsYouFor(desk, { id: 'j2' })).toBe(0);
  });
});

/** A ranking row whose verified score is `verified`; the rest is what the desk does not read. */
const rankingRow = (candidateId: string, backedScore: number, verified: number | null, assessedAt = daysAgo(0)) =>
  ({
    candidateId,
    backedScore,
    verifiedScore: verified,
    upperBound: backedScore,
    skills: [],
    assessedAt,
  }) as unknown as RankingRow;

const app = (personId: string, stage: 'new' | 'interview' = 'new') => ({
  applicationId: `a-${personId}`,
  personId,
  stage,
});
const pack = (id: string, active: number) => ({
  id,
  status: 'ready',
  links: { active, expired: 0, revoked: 0 },
});

describe('A job’s card: best match, buckets and the people to invite (AIV-P1-266)', () => {
  const job = { id: 'qa', title: 'QA Automation Engineer', client: 'Falcon Pay' };
  // Priya, Daniel and Hessa: Interview. Ali and Mona: Verify first. Rami was merged away. Noor is chosen already.
  const ranking: JobRanking = {
    status: 'ranked',
    rubricVersionId: 'v1',
    rows: [
      rankingRow('rami', 90, 80),
      rankingRow('priya', 82, 60),
      rankingRow('noor', 80, 60),
      rankingRow('daniel', 78, 50),
      rankingRow('hessa', 74, 40),
      rankingRow('ali', 70, 10),
      rankingRow('mona', 64, 0),
      rankingRow('omar', 52, 0),
      rankingRow('maria', 30, null),
    ],
  };
  const applications = [
    app('priya'),
    app('noor', 'interview'),
    app('daniel'),
    app('hessa'),
    app('ali'),
    app('mona'),
    app('omar'),
    app('maria'),
    app('youssef'),
  ];

  it('the best backed match of current applicants, the bucket counts, and the Interview ones not yet chosen', () => {
    const { card, toInvite } = jobCard(job, applications, ranking, [pack('pk1', 0)], true);
    expect(card).toEqual({
      jobId: 'qa',
      stages: { toAssess: 8, assessing: 0, interview: 1, round2: 0, hired: 0, notAdvanced: 0, saved: 0, withdrawn: 0 },
      title: 'QA Automation Engineer',
      client: 'Falcon Pay',
      cvs: 9,
      // The ranking’s rows of current applicants (noor has none), as the Jobs list counts "Assessed" (AIV-P1-321).
      assessed: 8,
      best: { backed: 82, upTo: 82 },
      // Hessa is 74 with 40 verified: 54% of the match, so Interview.
      counts: { interview: 4, verifyFirst: 2, maybe: 1, moreEvidence: 1 },
      coverage: { backed: 0, claim: 0, unknown: 0 },
      next: { kind: 'sendShortlist', packId: 'pk1' },
    });
    expect(toInvite).toEqual(['a-priya', 'a-daniel', 'a-hessa']);
  });

  // SAFETY: mutation check: dropped the notYetScored filter from bestOf -> this test failed ("0 of 100" as the highest)
  it('a row with no evidence to score is never the highest score (AIV-P1-325)', () => {
    const unscored: JobRanking = {
      ...ranking,
      rows: [{ ...rankingRow('priya', 0, null), notYetScored: true }],
    };
    expect(jobCard(job, applications, unscored, [], true).card.best).toBeNull();
  });

  it('a shared ready pack waits on the Round 2 decision; a decided one asks nothing', () => {
    expect(jobCard(job, applications, ranking, [pack('pk2', 1)], true).card.next).toEqual({
      kind: 'decideRound2',
      packId: 'pk2',
    });
    expect(jobCard(job, applications, ranking, [{ ...pack('pk3', 0), status: 'decided' }], true).card.next).toEqual({
      kind: 'reviewTop',
      count: 3,
    });
  });

  it('nobody assessed yet, or a rubric not approved: no best match, and "Add CVs"', () => {
    const { card, toInvite } = jobCard(job, [], { status: 'awaiting_rubric' }, [], true);
    expect([card.best, card.cvs, card.next, toInvite]).toEqual([null, 0, { kind: 'addCvs' }, []]);
  });

  it('the wait runs from the first person to invite who was assessed, not from anyone else’s (AIV-P1-771)', () => {
    const rows = [
      rankingRow('priya', 82, 82),
      rankingRow('daniel', 80, 80, daysAgo(3)),
      // Chosen already, and one only to verify first: neither waits on an invitation.
      rankingRow('noor', 90, 90, daysAgo(9)),
      rankingRow('ali', 70, 10, daysAgo(8)),
    ];
    const ranked = { status: 'ranked', rubricVersionId: 'v1' } as const;
    expect(jobCard(job, applications, { ...ranked, rows }, [], true).readySince).toEqual(daysAgo(3));
    expect(jobCard(job, applications, { ...ranked, rows: rows.slice(2) }, [], true).readySince).toBeNull();
  });
});

describe('Scenario: My desk lists the request to send again, oldest first (AIV-P1-170)', () => {
  it('Sara’s request, not delivered yesterday, comes before Arjun’s of today; one with no job title is left out', () => {
    const rows = [
      { requestId: 'r-arjun', jobId: 'j1', failure: 'failed' as const, failedAt: daysAgo(0), message: 'Hi Arjun,' },
      { requestId: 'r-sara', jobId: 'j1', failure: 'bounced' as const, failedAt: daysAgo(1), message: 'Hi Sara,' },
      { requestId: 'r-gone', jobId: 'j-gone', failure: 'failed' as const, failedAt: daysAgo(2), message: 'Hi,' },
    ];
    const items = byAge(
      undeliveredItems(
        rows,
        new Map([['j1', 'Senior AI Engineer']]),
        new Map([
          ['r-sara', 'Sara Al Qahtani'],
          ['r-arjun', 'Arjun Menon'],
        ]),
        new Map([['r-sara', 'sara.al.qahtani@example.com']]),
      ),
      now,
      TZ,
    );
    expect(items.map((i) => [i.kind === 'undelivered' && i.candidate, i.age])).toEqual([
      ['Sara Al Qahtani', 1],
      ['Arjun Menon', 0],
    ]);
    expect(items[0]).toMatchObject({
      requestId: 'r-sara',
      job: 'Senior AI Engineer',
      failure: 'bounced',
      address: 'sara.al.qahtani@example.com',
      message: 'Hi Sara,',
    });
  });
});

// AIV-P1-295: which of the member’s own workspaces an empty desk points to.
describe('demoWorkspace', () => {
  const own = { id: 'own', name: 'Pilot Hiring Co', synthetic: false, status: 'active' } as const;
  const meridian = { id: 'meridian', name: 'Meridian Talent', synthetic: true, status: 'active' } as const;
  const gulf = { id: 'gulf', name: 'Gulf Talent Partners', synthetic: true, status: 'active' } as const;

  it('the oldest synthetic membership, when the open workspace is not synthetic', () => {
    expect(demoWorkspace(false, [own, meridian, gulf])).toEqual({ workspaceId: 'meridian', name: 'Meridian Talent' });
  });

  it.each([
    ['no synthetic membership (or the demo membership was removed, so it is not listed)', false, [own]],
    ['the open workspace is itself synthetic', true, [{ ...own, synthetic: true }, meridian]],
    ['the demo workspace is suspended', false, [own, { ...meridian, status: 'suspended' }]],
  ] as const)('none when %s', (_label, openSynthetic, mine) => {
    expect(demoWorkspace(openSynthetic, mine)).toBeNull();
  });
});

// AIV-P1-333: "Not yet assessed": the Inbox's people with no first pass, counted as the Inbox counts them.
describe('notYetAssessedCount: the people the Inbox would run the first pass on', () => {
  it('counts a person once, not one ranked on any of their jobs, nor one whose job awaits its scoring guide', () => {
    expect(
      notYetAssessedCount(
        [
          { personId: 'p-omar', ranked: false },
          { personId: 'p-omar', ranked: false },
          { personId: 'p-tarek', ranked: false },
          { personId: 'p-tarek', ranked: true },
          { personId: 'p-huda', ranked: null },
          { personId: 'p-sara', ranked: true },
        ].map((a) => ({ ...a, needsLook: false })),
      ),
    ).toBe(1);
  });

  it('leaves out a person whose CV needs a look on any of their jobs, as the Inbox does', () => {
    expect(
      notYetAssessedCount([
        { personId: 'p-omar', ranked: false, needsLook: false },
        { personId: 'p-sneha', ranked: false, needsLook: false },
        { personId: 'p-sneha', ranked: false, needsLook: true },
      ]),
    ).toBe(1);
  });
});

const skill = (proven: number, claimed: number) => ({ proven, claimed });

describe('Evidence coverage counts a claim as zero', () => {
  // SAFETY: mutation check: a claim-only competency (proven 0, claimed above 0) counted as backed -> this test failed
  it('counts a competency as backed only when something was proven; a claim alone is a claim; neither is unknown', () => {
    const rows = [{ skills: [skill(2, 0), skill(1, 3), skill(0, 2), skill(0, 0)] }, { skills: [skill(0, 4)] }];
    expect(coverageOf(rows as never)).toEqual({ backed: 2, claim: 2, unknown: 1 });
  });
});

const linksOf = (active: number) => ({ active, expired: 0, revoked: 0 });

// AIV-P1-477: a ready pack whose people already went out in a shared pack of the job is not "to send".
describe('unsentPacks', () => {
  const packs = [
    { id: 'built', status: 'ready', links: linksOf(0) },
    { id: 'sent', status: 'ready', links: linksOf(1) },
    { id: 'other', status: 'ready', links: linksOf(0) },
  ];
  it('drops the never-shared pack of the same people, and keeps one with new people', () => {
    const members = new Map([
      ['built', ['fatima', 'youssef']],
      ['sent', ['fatima', 'youssef']],
      ['other', ['priya']],
    ]);
    expect(unsentPacks(packs, members).map((p) => p.id)).toEqual(['sent', 'other']);
  });
  it('keeps every pack when nothing was shared', () => {
    expect(
      unsentPacks(
        packs.filter((p) => p.id !== 'sent'),
        new Map([['built', ['fatima']]]),
      ).map((p) => p.id),
    ).toEqual(['built', 'other']);
  });
});

const job = (id: string, title: string, team: string | null, createdAt = '2026-12-01T10:00:00Z') => ({
  id,
  title,
  team,
  createdAt: new Date(createdAt),
});

describe('distinctTitles (AIV-P1-489)', () => {
  it('keeps a title of its own and names same-titled jobs by team', () => {
    const titles = distinctTitles(
      [
        job('a', 'QA Automation Engineer', 'Payments platform'),
        job('b', 'qa automation engineer', 'Growth'),
        job('c', 'Data Engineer', null),
      ],
      'Asia/Dubai',
    );
    expect(titles.get('a')).toBe('QA Automation Engineer · Payments platform');
    expect(titles.get('b')).toBe('qa automation engineer · Growth');
    expect(titles.get('c')).toBe('Data Engineer');
  });
  it('falls back to the creation date when a team is missing or repeated', () => {
    const titles = distinctTitles(
      [
        job('a', 'QA Engineer', null, '2026-12-01T10:00:00Z'),
        job('b', 'QA Engineer', 'Growth', '2026-12-09T10:00:00Z'),
      ],
      'Asia/Dubai',
    );
    expect(titles.get('a')).toBe('QA Engineer · 1 Dec 2026');
    expect(titles.get('b')).toBe('QA Engineer · 9 Dec 2026');
  });
});

describe('nextStepHref (AIV-P1-489: the same link on My desk and the Jobs list)', () => {
  it('opens the pack, the Add CVs page or the ranking', () => {
    expect(nextStepHref('j1', { kind: 'addCvs' })).toBe('/app/jobs/j1/import');
    expect(nextStepHref('j1', { kind: 'openCandidates' })).toBe('/app/jobs/j1/candidates');
    expect(nextStepHref('j1', { kind: 'sendShortlist', packId: 'pk1' })).toContain('pk1');
  });
});
