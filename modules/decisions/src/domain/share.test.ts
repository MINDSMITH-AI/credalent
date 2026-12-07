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

  // One table for every form (AIV-P1-306): the patterns interact, so a change to one is checked against all of them.
  // SAFETY: mutation check: put back the first international pattern alone -> 45 of these cases failed
  // SAFETY: mutation check: let GROUPED start inside a number -> 7 of these cases failed
  // SAFETY: mutation check: masked no DATES -> 10 of these cases failed
  it.each([
    // Files and emails.
    'https://stcredalentdev.blob.core.windows.net/cv/sara.pdf',
    'https://files.credalent.example/cv.pdf?sv=2024-11-04&sig=abc',
    'See https://drive.google.com/file/d/1AbC/view',
    'link:drive.google.com/x',
    '"docs.google.com/document/d/1"',
    'https://drive.google.com:443/x',
    'www.dropbox.com/s/abc/cv.pdf',
    'https://falconpay.sharepoint.com/:b:/s/hr/cv',
    'sara.alqahtani@example.com',
    'mail:sara.alqahtani@example.com.',
    // International.
    '+971 50 123 4567',
    '+971.50.123.4567',
    '+ 971 50 123 4567',
    '+(971) 50-123-4567',
    '+971 (0)50 123 4567',
    '+971 501 234 567',
    'reach me on +44 7700 900123',
    '00971 50 123 4567',
    '00971501234567',
    '00 971 50 123 4567',
    '971 50 123 4567',
    '971 501 234 567',
    '971-050-123-4567',
    '966501234567',
    // Local.
    'call 050 123 4567 after four',
    'Tel:0501234567',
    '04-123-4567',
    '(050) 123 4567',
    '(050) 1 234 567',
    '050-1 234 567',
    '050 - 1234567',
    '050/1234567',
    '04 - 2012 345',
    '0501 234 567',
    '0500 123 456',
    '055 12 34 567',
    '055 5 123 456',
    '07700 900 123',
    '05.01.23.45.67',
    '05-01-23-04-05',
    'ext 2 050 123 4567',
    'ext 2 050-123-4567',
    'ext 2 050.123.4567',
    // Odd characters.
    '050\u00a0123\u00a04567',
    '+971\u202f50\u202f123\u202f4567',
    '050 123\n4567',
    '+971 50 \r\n 1234567',
    '050\u200b123\u200e4567',
    '050\u2011123\u20114567',
    '\u0660\u0665\u0660 \u0661\u0662\u0663 \u0664\u0665\u0666\u0667',
    '\uff10\uff15\uff10\uff11\uff12\uff13\uff14\uff15\uff16\uff17',
    // Beside a date or a figure, which must not hide it.
    '03/2019 - 2021 050 123 4567',
    '050 123 4567 03/2019 - 2021',
    '09.2019 - 2023, 0501234567',
    '0501234567 09.2019 - 2023',
    '09-2019 - 2021 04 123 4567',
    '01.02.2020 050 123 4567',
    'AED 1 200 000 050 123 4567',
    '16/08/2017 - 08/13 052-57-54881',
  ])('refuses %j anywhere in the view', (value) => {
    for (const field of ['name', 'label', 'roundName', 'job'])
      expect(carriesRawFileOrContact({ ...view, members: [{ deep: [{ [field]: value }] }] })).toBe(true);
  });

  it.each([
    // Dates and ranges.
    '03/2019 - 2021',
    '06/2020-2021',
    '09.2019 - 2023',
    '09.2019-2021',
    '09-2019 - 2021',
    '05 2019 - 2021',
    '04/2018 \u2013 2020',
    '04.2018\u20132020',
    '01/2020 - 03/21',
    '07/19 - 09/2021',
    '09.19 - 09.2021',
    '03/2019 - present',
    '09.2019 - present',
    '2019 - 03/2021',
    '2019 - 03.2021',
    '03/2019 - 2021 2 roles',
    '06.2020 - 08.2023',
    '03/2020 - 05/2021',
    '01.02.2020 - 03.04.2024',
    '01.02.2020 03.04.2024',
    '01/02/24 - 05/06/24',
    '01.02.24 - 05.06.24',
    '2020-01-02 2021-03-04',
    '2026-12-07T08:00:00.000Z',
    'C++ 2011 - 2014 - 2017',
    // Figures.
    '412 of 460 commits',
    'AED 1 200 000',
    'AED 1,200,000,000 in 2024',
    'AED 1 050 123 456 a year',
    'AED 1 001 234 567 890',
    'AED 1 050 000 - 1 200 000',
    'Served 10 000 000 requests a day',
    '75 of 100 backed by evidence · up to 100 if claims hold',
    'raised accuracy from 0.7123 - 0.8834 on 2 000 questions',
    'Levels 0 1 2 3 4 5',
    'Round 1 · 2 scorecards · Rami Panel',
    // Ids and links.
    '0190d4a2-0512-7345-9000-000000000020',
    '0512734590ab0512734590ab0512734590ab0512',
    'https://github.com/candidate/rag-service',
    'https://code.credalent.example/candidate/rag-service?tab=readme',
    'https://mydrive.example/portfolio',
    'Moved 40 teams to SharePoint and dropbox.com',
  ])('passes %j', (value) => {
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
