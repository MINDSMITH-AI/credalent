import type { ApplicationListItem } from '@credalent/intake';
import { describe, expect, it } from 'vitest';
import { toPool } from './pool.ts';

// AIV-P1-516. Synthetic cast only (docs/00-product/personas.md).
const app = (personId: string, stage: ApplicationListItem['stage'], more: Partial<ApplicationListItem> = {}) =>
  ({
    applicationId: `a-${personId}`,
    personId,
    displayName: personId,
    stage,
    receivedAt: new Date('2026-11-01T00:00:00.000Z'),
    source: 'upload',
    cvReceived: true,
    ...more,
  }) as ApplicationListItem;

describe('toPool', () => {
  it('lists only people in the pool, once, and leaves out the archived', () => {
    const pool = toPool([
      { id: 'j1', title: 'Senior AI Engineer', applications: [app('sara', 'in_pool'), app('arjun', 'new')] },
      {
        id: 'j2',
        title: 'QA Automation Engineer',
        applications: [app('sara', 'in_pool'), app('omar', 'in_pool', { archivedAt: new Date() })],
      },
    ]);
    expect(pool).toEqual([{ personId: 'sara', name: 'sara', jobId: 'j1', jobTitle: 'Senior AI Engineer' }]);
  });
});
