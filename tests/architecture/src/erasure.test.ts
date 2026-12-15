import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// AIV-P1-406 (ADR-002): a module that stores a person or candidate id erases it with the person, or says here why not.

const repoRoot = join(import.meta.dirname, '..', '..', '..');

/**
 * Modules whose person or candidate columns are kept on erasure, with the reason. The one place an exemption is written.
 */
export const ERASURE_EXEMPT: Record<string, string> = {
  // The candidate's own account (ADR-009): its links to workspace candidates are the candidate's, withdrawn from the
  // candidate site (AIV-P3-014, #162), which starts each workspace's erasure; a workspace's erasure never reaches it.
  'candidate-accounts': "the candidate's own account; the candidate site withdraws its links (#162)",
  // Counts for the metrics (AIV-P2-024): an opaque id, a pack, a job and a decision, no personal data; once the person
  // is erased the id leads nowhere, and the history of how many shortlisted candidates were accepted must still add up.
  insights: 'opaque ids and counts only, kept so the metrics history adds up',
};

/** A column holding a person: `person_id`, `candidate_id`, `candidate_ids` or any `*_candidate_id`. */
const PERSON_COLUMN = /\(\s*'(?:\w+_)?(?:person|candidate)_ids?'/;

/** The modules whose infrastructure declares a person column, read from their Drizzle schema files. */
export const modulesWithPersonColumns = (root: string): string[] =>
  readdirSync(join(root, 'modules')).filter((m) => {
    const dir = join(root, 'modules', m, 'src', 'infrastructure');
    let files: string[];
    try {
      files = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.includes('.test.'));
    } catch {
      return false;
    }
    return files.some((f) => PERSON_COLUMN.test(readFileSync(join(dir, f), 'utf8')));
  });

/** Every module of `withColumns` that neither registers a participant with the worker nor is exempted, by name. */
export const missingParticipants = (
  withColumns: readonly string[],
  registry: string,
  exempt: Record<string, string>,
): string[] =>
  withColumns.filter(
    (m) =>
      !exempt[m]?.trim() &&
      !new RegExp(`personErasure(?: as \\w+)?[^;]*from '@credalent/${m}/composition'`).test(registry),
  );

describe('erasure participants (AIV-P1-406)', () => {
  const registry = readFileSync(join(repoRoot, 'apps', 'backend', 'worker', 'src', 'erasure.ts'), 'utf8');

  // SAFETY: mutation check: removed `interviews` from apps/backend/worker/src/erasure.ts -> this test failed naming interviews
  it('every module with a person_id or candidate_id column has a registered participant or a written exemption', () => {
    const withColumns = modulesWithPersonColumns(repoRoot);
    expect(withColumns).toContain('intake');
    expect(missingParticipants(withColumns, registry, ERASURE_EXEMPT)).toEqual([]);
  });

  it('fails naming a module that adds a person_id table with no participant', () => {
    expect(missingParticipants(['intake', 'newmodule'], registry, ERASURE_EXEMPT)).toEqual(['newmodule']);
    expect(missingParticipants(['newmodule'], registry, { newmodule: ' ' })).toEqual(['newmodule']);
  });

  it('an exemption is for a module that holds such a column', () => {
    const withColumns = modulesWithPersonColumns(repoRoot);
    for (const m of Object.keys(ERASURE_EXEMPT)) expect(withColumns).toContain(m);
  });
});
