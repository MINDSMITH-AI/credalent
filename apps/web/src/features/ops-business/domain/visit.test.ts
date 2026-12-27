import { describe, expect, it } from 'vitest';
import { audienceOf, isBot, sourceOf, visitSchema } from './visit.ts';

const host = 'app.credalent.example';

describe('the source of a visit', () => {
  it('maps the referrer host or utm_source to the closed list', () => {
    expect(sourceOf(null, 'https://www.linkedin.com/feed/', host)).toBe('linkedin');
    expect(sourceOf(null, 'https://lnkd.in/x', host)).toBe('linkedin');
    expect(sourceOf(null, 'https://www.google.ae/', host)).toBe('search');
    expect(sourceOf('recruiter_share', 'https://www.google.com/', host)).toBe('recruiter_share');
    expect(sourceOf('LinkedIn', null, host)).toBe('linkedin');
  });

  // SAFETY: mutation check: returned the utm value itself instead of the mapped word -> this test failed
  it('counts anything outside the list as "other", never the value that came in', () => {
    expect(sourceOf('sara@example.com', null, host)).toBe('other');
    expect(sourceOf('constructor', null, host)).toBe('other');
    expect(sourceOf(null, 'https://linkedin.com.attacker.example/', host)).toBe('other');
    expect(sourceOf(null, 'https://someones-blog.credalent.example/', host)).toBe('other');
    expect(visitSchema.safeParse({ audience: 'company', source: 'sara@example.com' }).success).toBe(false);
  });

  it('is unknown with nothing to go on; our own pages give their utm_source alone', () => {
    expect(sourceOf(null, null, host)).toBeNull();
    expect(sourceOf(null, `https://${host}/candidates`, host)).toBeNull();
    expect(sourceOf(null, `https://${host}/candidates/signup?utm_source=partner`, host)).toBe('partner');
    expect(sourceOf(null, 'not a url', host)).toBeNull();
  });
});

it('names the audience of a public page, and no page of a signed-in person', () => {
  for (const path of ['/', '/privacy', '/terms', '/contact', '/developers/api'])
    expect(audienceOf(path)).toBe('company');
  for (const path of ['/candidates', '/candidates/signup', '/jobs', '/jobs/qa-lead', '/jobs/qa-lead/apply'])
    expect(audienceOf(path)).toBe('candidate');
  for (const path of ['/app', '/ops/business', '/candidates/me', '/candidates/deleted', '/invite', '/sign-in', '/r/x'])
    expect(audienceOf(path), path).toBeNull();
});

it('knows the common bots, and a request with no user agent', () => {
  expect(isBot(null)).toBe(true);
  for (const agent of ['Googlebot/2.1', 'curl/8.1', 'Mozilla/5.0 HeadlessChrome/140', 'LinkedInBot/1.0'])
    expect(isBot(agent), agent).toBe(true);
  expect(isBot('Mozilla/5.0 (Macintosh) AppleWebKit/605.1 Safari/605.1')).toBe(false);
});
