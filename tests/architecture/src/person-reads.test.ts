import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// AIV-P2-219 (ADR-029 point 11): every contract method that reads or changes a person says here which integration test
// proves its scope for a recruiter in a group, or why it needs none. A new method with no entry fails this test.

const repoRoot = join(import.meta.dirname, '..', '..', '..');
const integration = join(repoRoot, 'tests', 'integration', 'src');

/** The test file (in tests/integration/src) that calls the method as a recruiter in a group, or why none is needed. */
type Scope = { test: string } | { exempt: string } | { pending: string };

const candidates = { test: 'group-candidates.test.ts' };
const people = { test: 'group-people.test.ts' };
const groups = { test: 'groups.test.ts' };
const evidence = { test: 'group-evidence.test.ts' };
const adminOnly = { exempt: 'admins only: a recruiter is refused by role, in a group or not' };
const systemOnly = { exempt: 'no member context: the worker reads it in its own workspace transaction' };
// shortcut: these evidence reads take the candidate with a job and authorise the candidate's stored application on it
// (`candidateJob`), as `listEvidenceForCandidate` does, whose case is in group-evidence.test.ts; none has a case of its
// own yet. Give each one when it is next touched: `PENDING` below only shrinks.
const evidencePart = { pending: "authorises the candidate's application on the named job; no case of its own yet" };

/** The one place a person read's scope case, or its exemption, is written. Keyed `<module>.<method>`. */
export const PERSON_READS: Record<string, Scope> = {
  'candidates.findOrCreatePerson': people,
  'candidates.findPerson': candidates,
  'candidates.getPerson': candidates,
  'candidates.contactEmails': candidates,
  'candidates.getPeople': candidates,
  'candidates.contactEmailsOf': people,
  'candidates.listConsiderable': people,
  'candidates.listPeople': candidates,
  'candidates.searchPeople': candidates,
  'candidates.purgeSyntheticPeople': adminOnly,
  'candidates.detectDuplicates': candidates,
  'candidates.previewMerge': candidates,
  'candidates.mergePeople': candidates,
  'candidates.unmergePeople': adminOnly,
  'candidates.correctName': candidates,
  'candidates.correctEmail': candidates,
  'candidates.listNotes': people,
  'candidates.addNote': people,
  'candidates.deleteNote': people,
  'candidates.previewArchive': candidates,
  'candidates.archivePeople': candidates,
  'candidates.restorePeople': candidates,
  'candidates.approveErasure': adminOnly,
  'candidates.erasureProgress': adminOnly,
  'intake.listApplicationsOfPeople': candidates,
  'intake.release': people,
  'intake.assessFully': people,
  'intake.jobsForCandidate': systemOnly,
  'intake.submittedToClient': systemOnly,
  'evidence.listCvStatuses': groups,
  'evidence.getOpenRequest': groups,
  'evidence.getGitHubProofs': evidencePart,
  'evidence.listReferences': evidencePart,
  'evidence.listComparisons': evidence,
  'evidence.listEvidenceForCandidate': evidence,
  'evidence.listCvMentionsForJobs': evidence,
  'evidence.citedExcerpts': evidencePart,
  'evidence.listOriginGroups': evidence,
  'evidence.listDuplicateFlags': evidence,
  'evidence.listCodeReadings': evidencePart,
  'evidence.listCreditedCode': evidencePart,
  'evidence.listAuthorshipChecks': evidencePart,
  'evidence.rereadCv': evidencePart,
  'evidence.retryMapping': evidencePart,
  'evidence.reassess': evidencePart,
  'evidence.runFirstPass': evidencePart,
  'evidence.listCandidateCvs': evidence,
  'evidence.countPendingReads': evidencePart,
  'evidence.createDraftRequests': evidence,
  'evidence.listSkillAsks': evidencePart,
  'evidence.createDraftRequest': evidence,
  'evidence.getRequestState': evidencePart,
  'evidence.draftInvitation': evidence,
  'evidence.requestRepositoryRefresh': evidence,
  'evidence.listRepositorySkillGrades': evidence,
  'evidence.getEvidenceMapping': evidencePart,
  'evidence.listListedProfiles': evidencePart,
  'evidence.listUnavailableRepositoryReads': evidencePart,
  'evidence.listWorkLinks': evidencePart,
  'evidence.getRequestAnswers': evidence,
  'evidence.getQuestionAnswers': evidence,
  'evidence.reviewWorkSample': evidencePart,
  'evidence.recordCredential': evidencePart,
};

/** Each method of a contract source with its parameters, as written: a two-space-indented `name(…)` of an interface. */
export const contractMethods = (source: string): { name: string; parameters: string }[] =>
  Array.from(source.matchAll(/^ {2}(\w+)\(([^]*?)\)(?:: |;)/gm), ([, name = '', parameters = '']) => ({
    name,
    parameters,
  }));

/** A parameter that names a person: `personId`, `candidateId`, their plurals, in the list or in an inline type. */
const NAMES_A_PERSON = /\b(?:person|candidate)Ids?\b/;

/**
 * The person reads of a module's contract, as `<module>.<method>`: every method of the candidates contract, and of any
 * other the methods that take a person or candidate id.
 */
// shortcut: a method that takes the id inside a named input type (`input: InvitationTarget`) or returns people for a
// job (`listApplicationsForJob`) is not seen here; those are job-scoped and proven with their job. Resolve named types
// if a person read is ever missed that way.
export const personReads = (module: string, source: string): string[] =>
  contractMethods(source)
    .filter((m) => module === 'candidates' || NAMES_A_PERSON.test(m.parameters))
    .map((m) => `${module}.${m.name}`);

/** The listed reads with no entry, and the entries whose test file does not call the method. */
export const unproven = (
  reads: readonly string[],
  table: Record<string, Scope>,
  testSource: (file: string) => string | null,
): string[] =>
  reads.filter((read) => {
    const scope = table[read];
    if (!scope) return true;
    if ('exempt' in scope) return !scope.exempt.trim();
    if ('pending' in scope) return !scope.pending.trim();
    return !testSource(scope.test)?.includes(`.${read.split('.')[1]}(`);
  });

const MODULES = ['candidates', 'intake', 'evidence'];
const contractOf = (module: string) =>
  readFileSync(join(repoRoot, 'modules', module, 'src', 'contracts', 'index.ts'), 'utf8');
const testSource = (file: string) => {
  try {
    return readFileSync(join(integration, file), 'utf8');
  } catch {
    return null;
  }
};

describe('person reads and a recruiter in a group (AIV-P2-219)', () => {
  const reads = MODULES.flatMap((module) => personReads(module, contractOf(module)));

  // SAFETY: mutation check: removed the 'candidates.getPerson' entry -> this test failed naming candidates.getPerson
  it('every person read has an integration test for a recruiter in a group, or a written exemption', () => {
    expect(reads).toContain('candidates.getPerson');
    expect(reads).toContain('intake.listApplicationsOfPeople');
    expect(reads).toContain('evidence.listEvidenceForCandidate');
    expect(unproven(reads, PERSON_READS, testSource)).toEqual([]);
  });

  it('fails naming a new person read with no entry, and an entry whose test never calls the method', () => {
    const contract = `export interface CandidatesContract {
  getPerson(ctx: WorkspaceContext, personId: string): Promise<Person | null>;
  exportPeople(
    ctx: WorkspaceContext,
    personIds: string[],
  ): Promise<string>;
}`;
    expect(personReads('candidates', contract)).toEqual(['candidates.getPerson', 'candidates.exportPeople']);
    expect(unproven(personReads('candidates', contract), PERSON_READS, testSource)).toEqual([
      'candidates.exportPeople',
    ]);
    const table = { 'candidates.getPerson': { test: 'group-candidates.test.ts' } };
    expect(unproven(['candidates.getPerson'], table, () => 'candidates.getPeople(ctx, [id])')).toEqual([
      'candidates.getPerson',
    ]);
    expect(unproven(['candidates.getPerson'], table, () => null)).toEqual(['candidates.getPerson']);
    expect(unproven(['candidates.getPerson'], { 'candidates.getPerson': { exempt: ' ' } }, testSource)).toEqual([
      'candidates.getPerson',
    ]);
    // Another module's method counts only when it takes a person.
    expect(
      personReads(
        'intake',
        `  countApplications(ctx: WorkspaceContext, jobId: string): Promise<number>;
  release(ctx: WorkspaceContext, targets: readonly { candidateId: string; jobId: string }[]): Promise<void>;`,
      ),
    ).toEqual(['intake.release']);
  });

  it('an entry is for a method the contracts still have', () => {
    for (const read of Object.keys(PERSON_READS)) expect(reads, read).toContain(read);
  });

  // Only the evidence module's reads wait for their test, and the list only shrinks: a new one gets a test or an
  // exemption.
  it('nothing new is left pending', () => {
    const pending = Object.entries(PERSON_READS).flatMap(([read, scope]) => ('pending' in scope ? [read] : []));
    expect(pending.every((read) => read.startsWith('evidence.'))).toBe(true);
    expect(pending.length).toBeLessThanOrEqual(19);
  });
});
