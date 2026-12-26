import { describe, expect, it } from 'vitest';
import {
  adminSubject,
  parseAdminEmails,
  parseReviewerEmail,
  SeedAdminEmailInvalid,
  SeedReviewerEmailInvalid,
} from './admins.ts';

describe('parseAdminEmails', () => {
  it('trims, drops empty entries and lower-cases', () => {
    expect(parseAdminEmails(' Owner@Example.com, ,second@example.com,')).toEqual([
      'owner@example.com',
      'second@example.com',
    ]);
  });

  it('counts a repeated address once', () => {
    expect(parseAdminEmails('a@example.com,A@example.com')).toEqual(['a@example.com']);
  });

  it('is empty when unset or blank', () => {
    expect(parseAdminEmails(undefined)).toEqual([]);
    expect(parseAdminEmails(' , ')).toEqual([]);
  });

  it.each([
    ['not-an-email', 1],
    ['owner@example.com,not-an-email', 2],
    ['owner@example.com, ,not-an-email', 2],
  ])('names the position of the invalid entry in %s, never its value', (raw, position) => {
    const error = (() => {
      try {
        parseAdminEmails(raw);
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(SeedAdminEmailInvalid);
    expect((error as Error).message).toContain(`entry ${position}`);
    expect((error as Error).message).not.toContain('not-an-email');
  });
});

describe('adminSubject', () => {
  it('is stable and does not contain the email', () => {
    expect(adminSubject('owner@example.com')).toBe(adminSubject('owner@example.com'));
    expect(adminSubject('owner@example.com')).not.toContain('owner');
    expect(adminSubject('owner@example.com')).not.toBe(adminSubject('second@example.com'));
  });
});

describe('parseReviewerEmail (AIV-P1-241)', () => {
  it('is null when unset or blank, else the lower-cased address', () => {
    expect([undefined, ' ', ' Riley.Reviewer@Example.com '].map(parseReviewerEmail)).toEqual([
      null,
      null,
      'riley.reviewer@example.com',
    ]);
  });

  // SAFETY: mutation check: removed the @example.com check in parseReviewerEmail -> the credalent.example row failed
  it.each(['not-an-email', 'someone@credalent.example', 'a@example.com,b@example.com'])(
    'refuses %s without echoing it',
    (raw) => {
      expect(() => parseReviewerEmail(raw)).toThrow(SeedReviewerEmailInvalid);
      expect(() => parseReviewerEmail(raw)).not.toThrow(raw);
    },
  );
});
