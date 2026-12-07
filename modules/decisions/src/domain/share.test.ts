import { describe, expect, it } from 'vitest';
import { carriesRawFileOrContact, hasDuplicateEmail, reminderDue, shareExpiry, shareState, undoable } from './share.ts';

// AIV-P2-013 domain rules. Synthetic cast only.
const NOW = new Date('2026-11-17T08:00:00.000Z');

describe('shareState', () => {
  const expiresAt = shareExpiry(NOW, 14);

  it('expires after the workspace setting in days', () => {
    expect(expiresAt.toISOString()).toBe('2026-12-01T08:00:00.000Z');
    expect(shareState({ expiresAt, revokedAt: null }, NOW)).toBe('active');
    expect(shareState({ expiresAt, revokedAt: null }, expiresAt)).toBe('expired');
  });

  it('a revoked link reads revoked, expired or not', () => {
    expect(shareState({ expiresAt, revokedAt: NOW }, NOW)).toBe('revoked');
    expect(shareState({ expiresAt, revokedAt: NOW }, expiresAt)).toBe('revoked');
  });
});

describe('carriesRawFileOrContact', () => {
  const view = {
    name: 'Round 2 shortlist: Senior AI Engineer',
    preparedAt: NOW,
    members: [{ candidateId: '0190d4a2-0000-7000-9000-000000000020', name: 'Sara Al Qahtani', backedScore: 68 }],
  };

  it('passes summaries, scores, ids and dates', () => {
    expect(carriesRawFileOrContact(view)).toBe(false);
  });

  it("passes a decided pack's view: each decision, who recorded it and when, never the reason (AIV-P1-218)", () => {
    const decided = {
      ...view,
      decided: { by: 'Ayesha Perera', at: NOW },
      members: view.members.map((m) => ({ ...m, decision: 'advance' })),
    };
    expect(carriesRawFileOrContact(decided)).toBe(false);
  });

  it.each([
    ['a Blob URL', 'https://stcredalentdev.blob.core.windows.net/cv/sara.pdf'],
    ['a SAS query', 'https://files.credalent.example/cv.pdf?sv=2024-11-04&sig=abc'],
    ['an email', 'sara.alqahtani@example.com'],
    ['a Google Drive file', 'See https://drive.google.com/file/d/1AbC/view'],
    ['a Dropbox file', 'www.dropbox.com/s/abc/cv.pdf'],
    ['a SharePoint file', 'https://falconpay.sharepoint.com/:b:/s/hr/cv'],
    ['an international number', '+971 50 123 4567'],
    ['dots', '+971.50.123.4567'],
    ['a space after the plus', '+ 971 50 123 4567'],
    ['brackets', '+(971) 50-123-4567'],
    ['another country', 'reach me on +44 7700 900123'],
    ['a 00 prefix', '00971 50 123 4567'],
    ['a 00 prefix, no spaces', '00971501234567'],
    ['no prefix', '971 50 123 4567'],
    ['no prefix, grouped in threes', '971 501 234 567'],
    ['a Saudi number with no prefix', '966501234567'],
    ['a local mobile', 'call 050 123 4567 after four'],
    ['a local mobile, no spaces', 'Tel:0501234567'],
    ['a local landline', '04-123-4567'],
    ['no-break spaces', '050\u00a0123\u00a04567'],
    ['narrow no-break spaces', '+971\u202f50\u202f123\u202f4567'],
    ['a line break', '050 123\n4567'],
    ['a line break with spaces', '+971 50 \r\n 1234567'],
    ['an invisible mark', '050\u200b123\u200e4567'],
    ['Arabic digits', '٠٥٠ ١٢٣ ٤٥٦٧'],
    ['a figure before it', 'ext 2 050 123 4567'],
  ])('refuses %s anywhere in the view', (_what, value) => {
    // SAFETY: mutation check: put back the one international pattern on the whole JSON -> 18 of these cases failed
    for (const field of ['name', 'label', 'roundName', 'job'])
      expect(carriesRawFileOrContact({ ...view, members: [{ deep: [{ [field]: value }] }] })).toBe(true);
  });

  it.each([
    '412 of 460 commits',
    'AED 1 200 000',
    'AED 1,200,000,000 in 2024',
    'AED 1 050 123 456 a year',
    'Served 10 000 000 requests a day',
    '75 of 100 backed by evidence · up to 100 if claims hold',
    'raised accuracy from 0.7123 - 0.8834 on 2 000 questions',
    '06.2020 - 08.2023',
    '03/2020 - 05/2021',
    '01.02.2020 - 03.04.2024',
    '01/02/24 - 05/06/24',
    '2020-01-02 2021-03-04',
    '2026-12-07T08:00:00.000Z',
    'C++ 2011 - 2014 - 2017',
    'Levels 0 1 2 3 4 5',
    '0190d4a2-0512-7345-9000-000000000020',
    '0512734590ab0512734590ab0512734590ab0512',
    'https://github.com/candidate/rag-service',
    'https://code.credalent.example/candidate/rag-service?tab=readme',
    'Moved 40 teams to SharePoint and dropbox.com',
    'Round 1 · 2 scorecards · Rami Panel',
  ])('passes %s', (value) => {
    expect(carriesRawFileOrContact({ ...view, text: value })).toBe(false);
  });

  it('tests each text on its own: two fields side by side never make a number', () => {
    expect(carriesRawFileOrContact({ levels: ['050', '123', '4567'], scores: [50, 1234567] })).toBe(false);
  });
});

describe('hasDuplicateEmail (AIV-P1-218)', () => {
  it('finds an address listed twice, ignoring case and spaces', () => {
    expect(hasDuplicateEmail(['cpo.payments@example.com', 'panel.lead@example.com'])).toBe(false);
    expect(hasDuplicateEmail(['cpo.payments@example.com', ' CPO.Payments@example.com'])).toBe(true);
  });
});

// AIV-P1-268: "Undo send" and the one automatic reminder.
describe('undoable', () => {
  const sharedAt = new Date('2026-12-05T07:20:00.000Z');
  it('for 30 seconds after the send, while not revoked', () => {
    expect(undoable({ sharedAt, revokedAt: null }, new Date('2026-12-05T07:20:10.000Z'))).toBe(true);
    expect(undoable({ sharedAt, revokedAt: null }, new Date('2026-12-05T07:20:30.000Z'))).toBe(false);
    expect(undoable({ sharedAt, revokedAt: sharedAt }, new Date('2026-12-05T07:20:10.000Z'))).toBe(false);
  });
});

describe('reminderDue', () => {
  const due = {
    remind: true,
    answerBy: '2026-12-08',
    respondedAt: null,
    revokedAt: null,
    expiresAt: new Date('2026-12-19T07:20:00.000Z'),
    reminderSentAt: null,
  };
  // Wed 9 Dec 00:10 in Asia/Dubai is still Tue 8 Dec 20:10 UTC: the day ends at the workspace's midnight.
  const wedEarly = new Date('2026-12-08T20:10:00.000Z');
  const tueLate = new Date('2026-12-08T19:50:00.000Z');

  it('once the answer-by day is over in the workspace time zone, not before', () => {
    expect(reminderDue(due, wedEarly, 'Asia/Dubai')).toBe(true);
    expect(reminderDue(due, tueLate, 'Asia/Dubai')).toBe(false);
    expect(reminderDue(due, wedEarly, 'UTC')).toBe(false);
  });

  it.each([
    ['the client answered', { respondedAt: tueLate }],
    ['the link was revoked', { revokedAt: tueLate }],
    ['the link expired', { expiresAt: tueLate }],
    ['it was reminded already', { reminderSentAt: wedEarly }],
    ['no reminder was asked for', { remind: false }],
    ['there is no answer-by day', { answerBy: null }],
  ])('never when %s', (_, change) => {
    expect(reminderDue({ ...due, ...change }, wedEarly, 'Asia/Dubai')).toBe(false);
  });
});
