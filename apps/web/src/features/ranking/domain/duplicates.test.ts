import { describe, expect, it } from 'vitest';
import { basisKey, differences, flagBasisKey, type MergeSide, type PossibleDuplicate } from './duplicates.ts';

// AIV-P1-475: what the flag and the merge preview say about why two records match. Synthetic cast only.
const side = (name: string, emails: string[], phones: string[]): MergeSide => ({
  name,
  emails,
  phones,
  files: [],
  applications: [],
  evidenceSources: 0,
  score: null,
});
const pair = (reasons: PossibleDuplicate['reasons'], survivor: MergeSide, merged: MergeSide): PossibleDuplicate => ({
  personId: 'p0',
  name: survivor.name,
  reasons,
  from: null,
  survivor,
  merged,
});

describe('the basis', () => {
  it.each([
    [['same_email', 'same_phone', 'same_name'], 'email_phone_name', 'email_phone'],
    [['same_email', 'same_name'], 'email_name', 'email'],
    [['same_phone'], 'phone', 'phone'],
    [['same_name'], 'name', 'name'],
  ] as const)('%j: the preview line is %s, the flag says %s', (reasons, line, flag) => {
    expect(basisKey(reasons)).toBe(line);
    expect(flagBasisKey(reasons)).toBe(flag);
  });
});

describe('Scenario: Differences are marked', () => {
  it('Arjun Menon against Kristine Dela Cruz on a shared phone only: the names and emails differ, the phones do not', () => {
    expect(
      differences(
        pair(
          ['same_phone'],
          side('Kristine Dela Cruz', ['kristine.delacruz@example.com'], ['+447700900202']),
          side('Arjun Menon', ['arjun.menon@example.com'], ['+447700900202']),
        ),
      ),
    ).toEqual({ name: true, emails: true, phones: false });
  });

  it('a record with no phone is not "Different": it has none on file', () => {
    expect(
      differences(
        pair(
          ['same_email', 'same_name'],
          side('Rana Khoury', ['rana.khoury@example.com'], ['+447700900102']),
          side('Rana Khoury', ['rana.khoury@example.com'], []),
        ),
      ),
    ).toEqual({ name: false, emails: false, phones: false });
  });
});
