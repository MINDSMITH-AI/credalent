import { describe, expect, it } from 'vitest';
import { newsHref } from './bell.ts';

// AIV-P2-245: a company's news opens the tab where it is acted on.
// SAFETY: mutation check: sent every company's news to its Overview -> the first two cases failed
describe('newsHref', () => {
  it.each([
    ['subscription', 'w', '/ops/workspaces/w/subscription'],
    ['trial', 'w', '/ops/workspaces/w/subscription'],
    ['support_access', 'w', '/ops/workspaces/w'],
    ['trial', null, '/ops/workspaces'],
    ['team', null, '/ops/team'],
  ] as const)('%s of %s opens %s', (kind, workspaceId, href) => {
    expect(newsHref({ kind, workspaceId })).toBe(href);
  });
});
