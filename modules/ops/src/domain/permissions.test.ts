import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { activeRole } from './operators.ts';
import { needsSecondPerson, OPERATOR_ACTIONS, OPERATOR_ROLES, operatorMay } from './permissions.ts';

// AIV-P2-198: the permission map is the ADR's table, cell by cell, so neither can change without the other.
const adr = readFileSync(join(import.meta.dirname, '../../../../docs/adr/ADR-029-team-model.md'), 'utf8');
const table = adr.slice(adr.indexOf('| Action '), adr.indexOf('Rows the artboard does not draw'));
const rows = table
  .split('\n')
  .filter((line) => line.trim().startsWith('|'))
  .slice(2)
  .map((line) =>
    line
      .split('|')
      .slice(2, -1)
      .map((c) => c.trim()),
  );

describe('the operator permission map', () => {
  it('has one action per row of the ADR table, in its order', () => {
    expect(rows).toHaveLength(OPERATOR_ACTIONS.length);
  });

  // SAFETY: mutation check: gave support 'master_data.edit' in OPERATOR_PERMISSIONS -> this test failed
  it.each(OPERATOR_ACTIONS.map((action, i) => [action, i] as const))('%s matches the ADR, every role', (action, i) => {
    const cells = OPERATOR_ROLES.map((role) =>
      !operatorMay(role, action) ? '–' : needsSecondPerson(role, action) ? '2' : 'Yes',
    );
    expect(cells).toEqual(rows[i]);
  });
});

describe('activeRole', () => {
  const rania = { role: 'support', paused: false, lastDay: '2027-01-31' } as const;

  // SAFETY: mutation check: removed the last-day comparison in activeRole -> this test failed
  it('works through the last day and stops the next (UTC)', () => {
    expect(activeRole(rania, new Date('2027-01-31T23:59:59Z'))).toBe('support');
    expect(activeRole(rania, new Date('2027-02-01T00:00:00Z'))).toBeNull();
  });

  // SAFETY: mutation check: removed `operator.paused ||` in activeRole -> this test failed
  it('is null while paused, and the same role again when resumed', () => {
    expect(activeRole({ ...rania, lastDay: null, paused: true }, new Date('2027-01-01T00:00:00Z'))).toBeNull();
    expect(activeRole({ ...rania, lastDay: null }, new Date('2027-01-01T00:00:00Z'))).toBe('support');
  });
});
