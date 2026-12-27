import { describe, expect, it } from 'vitest';
import { companyFromEmail } from './company.ts';

describe('companyFromEmail (AIV-P1-165: pre-filled only from a work email)', () => {
  it.each([
    ['ap@meridian.ae', 'Meridian'],
    ['Omar@Gulf-Talent.COM', 'Gulf-talent'],
    ['ap@example.com', ''],
    ['nadia@gmail.com', ''],
    ['huda@outlook.com', ''],
    ['x@jobs.credalent.example', ''],
    ['not-an-email', ''],
  ])('%s -> "%s"', (email, company) => {
    expect(companyFromEmail(email)).toBe(company);
  });
});
