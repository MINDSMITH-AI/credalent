import { describe, expect, it } from 'vitest';
import { robotsFor } from './robots.ts';

describe('Scenario: Private areas are not indexed', () => {
  const { rules, sitemap } = robotsFor('https://credalent.example');
  // SAFETY: mutation check: removed '/app' from the list -> the recruiter app case failed
  it.each([
    ['recruiter app', '/app'],
    ['portal', '/r/'],
    ['client view', '/share/'],
    ['My applications and the portfolio editor', '/candidates/me'],
    ['the apply form', '/jobs/*/apply'],
  ])('disallows the %s', (_name, path) => expect(rules.disallow).toContain(path));

  it('allows marketing and the public jobs, and points at the sitemap', () => {
    expect(rules.allow).toBe('/');
    expect(rules.disallow).not.toContain('/jobs');
    expect(rules.disallow).not.toContain('/');
    expect(sitemap).toBe('https://credalent.example/sitemap.xml');
  });
});
