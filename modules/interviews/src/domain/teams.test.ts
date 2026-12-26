import { describe, expect, it } from 'vitest';
import { EVENT_MARK, needsAdmin, teamsEvent } from './teams.ts';

// AIV-P1-198: the calendar event sent to Microsoft Graph, and when Microsoft asks for the customer's admin.
describe('Scenario: Scheduling creates the Teams meeting: what Graph is sent', () => {
  // SAFETY: mutation check: put "Daniel Novak" in the event's subject -> this test failed
  // SAFETY: mutation check: added daniel.novak@example.com as an attendee -> this test failed
  it('one Teams event with the round and job, nobody invited, an empty body and no recording setting', () => {
    expect(
      teamsEvent({
        interviewId: '0190d4a2-0000-7000-8000-00000000c1a0',
        subject: 'Interview · Round 1 · Senior AI Engineer',
        start: new Date('2026-12-14T10:00:00.000Z'), // 14:00 Gulf time
        minutes: 45,
      }),
      // The whole body: another field (`recordAutomatically`, a transcript setting, a name) fails here.
    ).toEqual({
      subject: 'Interview · Round 1 · Senior AI Engineer',
      body: { contentType: 'text', content: '' },
      start: { dateTime: '2026-12-14T10:00:00', timeZone: 'UTC' },
      end: { dateTime: '2026-12-14T10:45:00', timeZone: 'UTC' },
      attendees: [],
      isOnlineMeeting: true,
      onlineMeetingProvider: 'teamsForBusiness',
      transactionId: '0190d4a2-0000-7000-8000-00000000c1a0',
      singleValueExtendedProperties: [{ id: EVENT_MARK, value: '0190d4a2-0000-7000-8000-00000000c1a0' }],
    });
  });
});

describe("Scenario: The customer's admin has not consented: which answers say so", () => {
  it.each([
    ['consent_required', undefined, true],
    ['access_denied', 'AADSTS65001: The user or administrator has not consented.', true],
    ['invalid_grant', 'AADSTS90094: The grant requires admin permission.', true],
    ['access_denied', 'AADSTS65004: User declined to consent.', false],
    ['server_error', undefined, false],
    ['access_denied', 'AADSTS650011: another code that only starts the same', false],
  ])('%s, %s -> %s', (error, description, expected) => {
    expect(needsAdmin(error, description)).toBe(expected);
  });
});
