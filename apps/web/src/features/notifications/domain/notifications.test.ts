import { describe, expect, it } from 'vitest';
import { listHref, viewSchema } from './notifications.ts';

describe('the address of the page (AIV-P2-181)', () => {
  it('carries the tab and page only, and anything else reads as the first page of All', () => {
    expect(listHref('all')).toBe('/app/notifications');
    expect(listHref('needs_you', 3)).toBe('/app/notifications?tab=needs_you&page=3');
    expect(viewSchema.parse({ tab: 'needs_you', page: '3' })).toEqual({ tab: 'needs_you', page: 3 });
    expect(viewSchema.parse({ tab: 'Sara', page: '-1' })).toEqual({ tab: 'all', page: 1 });
  });
});
