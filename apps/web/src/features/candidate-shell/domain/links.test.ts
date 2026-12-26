import { describe, expect, it } from 'vitest';
import { accountLink, footerLinks, headerLinks, isCurrent, myApplicationsLink, signInLink } from './links.ts';

describe('isCurrent', () => {
  it('matches the page and the pages under it, not a sibling that shares a prefix', () => {
    expect(isCurrent('/jobs', '/jobs')).toBe(true);
    expect(isCurrent('/jobs/qa-lead', '/jobs')).toBe(true);
    expect(isCurrent('/jobsearch', '/jobs')).toBe(false);
    expect(isCurrent('/candidates', '/jobs')).toBe(false);
  });
});

describe('the frame links', () => {
  it('lead only to pages that exist (AIV-P1-095)', () => {
    const hrefs = [...headerLinks, signInLink, accountLink, myApplicationsLink, ...footerLinks]
      .map(({ href }) => href)
      .toSorted();
    expect(hrefs).toEqual([
      '/',
      '/candidates/cv-check',
      '/candidates/me',
      '/candidates/plans',
      '/candidates/plans',
      '/candidates/sign-in',
      '/candidates/signup',
      '/jobs',
      '/jobs',
    ]);
  });
});
