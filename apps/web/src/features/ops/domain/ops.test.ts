import { describe, expect, it } from 'vitest';
import { activeOpsSection } from './ops.ts';

describe('activeOpsSection', () => {
  it.each([
    ['/ops', 'home'],
    ['/ops/workspaces', 'workspaces'],
    ['/ops/workspaces/3f0c1d5e-0000-4000-8000-000000000000', 'workspaces'],
    ['/ops/approvals', 'approvals'],
    ['/ops/master-data', 'master-data'],
    ['/ops/master-data/industry-packs/telecom', 'master-data'],
    ['/ops/billing/plans/new', 'plans'],
    ['/ops/billing', 'billing'],
    ['/ops/billing/new', 'billing'],
    ['/ops/billing/invoices', 'invoices'],
    ['/ops/billing/transactions', 'transactions'],
    ['/ops/billing/settings', 'invoices'],
    ['/ops/billing/details/3f0c1d5e-0000-4000-8000-000000000000', 'invoices'],
    ['/ops/billing/features', 'master-data'],
    ['/ops/billing/countries', 'master-data'],
    ['/ops/workspacesx', undefined],
    ['/app', undefined],
  ])('%s -> %s', (path, section) => expect(activeOpsSection(path)).toBe(section));
});
