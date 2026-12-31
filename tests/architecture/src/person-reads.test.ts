import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// AIV-P2-219 (ADR-029 point 11): every contract method that reads or changes a person, or a record of theirs, says here
// which integration test proves its scope for a recruiter in a group, or why it needs none. A new method with no entry
// fails this test.

const repoRoot = join(import.meta.dirname, '..', '..', '..');
const integration = join(repoRoot, 'tests', 'integration', 'src');

/**
 * The test (its file in tests/integration/src and its exact title) that asks the method as a recruiter in a group, or
 * why none is needed, or why one is still owed.
 */
type Scope = { test: string; title: string } | { exempt: string } | { pending: string };

const adminOnly = { exempt: 'admins only: a recruiter is refused by role, in a group or not' };
// shortcut: these authorise the stored record's job (the candidate's application to the job named, or the application
// or upload itself), as the reads with a case beside them do; none has one of its own yet. Give each one when it is
// next touched:
// `PENDING_AT_MOST` below only goes down.
const storedJob = { pending: "authorises the stored record's job; no case of its own yet" };
const PENDING_AT_MOST = 29;

/** The one place a person read's scope case, or its exemption, is written. Keyed `<module>.<method>`. */
export const PERSON_READS: Record<string, Scope> = {
  'candidates.findOrCreatePerson': {
    test: 'group-people.test.ts',
    title:
      "Scenario Outline: Refused by id. Finding, contact, the pool, notes and release name nobody who is only on another group's job",
  },
  'candidates.findPerson': {
    test: 'group-candidates.test.ts',
    title: 'Scenario: On no visible job. She does not find them by list, search or exact email',
  },
  'candidates.findPeopleByEmail': {
    test: 'group-people.test.ts',
    title: 'Scenario: a CV known by its address. Only someone she reaches; anyone else reads as nobody',
  },
  'candidates.holdersOf': {
    test: 'group-people.test.ts',
    title:
      'Scenario Outline: two people a row matches, one she does not reach. The row looks like any other, and only an admin sees the possible duplicate',
  },
  'candidates.getPerson': {
    test: 'group-candidates.test.ts',
    title: 'Scenario: One candidate, one record. The other job is not named, counted or listed on it',
  },
  'candidates.contactEmails': {
    test: 'group-candidates.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job',
  },
  'candidates.getPeople': {
    test: 'group-candidates.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job',
  },
  'candidates.contactEmailsOf': {
    test: 'group-people.test.ts',
    title:
      "Scenario Outline: Refused by id. Finding, contact, the pool, notes and release name nobody who is only on another group's job",
  },
  'candidates.listConsiderable': {
    test: 'group-people.test.ts',
    title:
      "Scenario Outline: Refused by id. Finding, contact, the pool, notes and release name nobody who is only on another group's job",
  },
  'candidates.listPeople': {
    test: 'group-candidates.test.ts',
    title: 'Scenario: The list holds visible people only, and a recruiter in no group sees everyone',
  },
  'candidates.searchPeople': {
    test: 'group-candidates.test.ts',
    title: 'Scenario: The list holds visible people only, and a recruiter in no group sees everyone',
  },
  'candidates.purgeSyntheticPeople': adminOnly,
  'candidates.detectDuplicates': {
    test: 'group-candidates.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job',
  },
  'candidates.previewMerge': {
    test: 'group-candidates.test.ts',
    title: 'Scenario: A merge that reaches a hidden job is refused with "Ask an admin", and names no job',
  },
  'candidates.mergePeople': {
    test: 'group-candidates.test.ts',
    title: 'Scenario: A merge that reaches a hidden job is refused with "Ask an admin", and names no job',
  },
  'candidates.unmergePeople': adminOnly,
  'candidates.correctName': {
    test: 'group-candidates.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job',
  },
  'candidates.correctEmail': {
    test: 'group-candidates.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job',
  },
  'candidates.listNotes': {
    test: 'group-people.test.ts',
    title:
      "Scenario Outline: Refused by id. Finding, contact, the pool, notes and release name nobody who is only on another group's job",
  },
  'candidates.addNote': {
    test: 'group-people.test.ts',
    title:
      "Scenario Outline: Refused by id. Finding, contact, the pool, notes and release name nobody who is only on another group's job",
  },
  'candidates.deleteNote': {
    test: 'group-people.test.ts',
    title:
      "Scenario Outline: Refused by id. Finding, contact, the pool, notes and release name nobody who is only on another group's job",
  },
  'candidates.previewArchive': {
    test: 'group-candidates.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job',
  },
  'candidates.archivePeople': {
    test: 'group-candidates.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job',
  },
  'candidates.restorePeople': {
    test: 'group-candidates.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job',
  },
  'candidates.approveErasure': adminOnly,
  'candidates.erasureProgress': adminOnly,
  'intake.attachedFiles': {
    test: 'group-people.test.ts',
    title: 'Scenario: files on an application are read for a job she works on',
  },
  'intake.addLink': storedJob,
  'intake.filesOfPerson': {
    test: 'group-evidence.test.ts',
    title: 'the files a person on both groups’ jobs applied with are hers only for the job she sees',
  },
  'intake.listAddedLinks': storedJob,
  'intake.listApplicationsOfPeople': {
    test: 'group-candidates.test.ts',
    title: 'Scenario: One candidate, one record. The other job is not named, counted or listed on it',
  },
  'intake.release': {
    test: 'group-people.test.ts',
    title:
      "Scenario Outline: Refused by id. Finding, contact, the pool, notes and release name nobody who is only on another group's job",
  },
  'intake.assessFully': {
    test: 'group-people.test.ts',
    title:
      "Scenario Outline: Refused by id. Finding, contact, the pool, notes and release name nobody who is only on another group's job",
  },
  'intake.startSheetImport': {
    test: 'group-people.test.ts',
    title: 'Scenario: sheet import. Started on her job only, and one on a job since lost is not found',
  },
  'intake.setPracticalFacts': storedJob,
  'intake.getPracticalFacts': storedJob,
  'evidence.getGitHubProofs': storedJob,
  'evidence.listReferences': storedJob,
  'evidence.listComparisons': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.linkToCompetency': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.listEvidenceForCandidate': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.listCvMentionsForJobs': {
    test: 'group-evidence.test.ts',
    title: 'no list names a person outside her reach: "also submitted by another applicant" stays with an admin',
  },
  'evidence.citedExcerpts': storedJob,
  'evidence.listOriginGroups': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.listDuplicateFlags': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.describeSources': {
    test: 'group-evidence.test.ts',
    title: 'no list names a person outside her reach: "also submitted by another applicant" stays with an admin',
  },
  'evidence.resolveDuplicateFlag': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.getRepositoryRead': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.listCodeReadings': storedJob,
  'evidence.listCreditedCode': storedJob,
  'evidence.listAuthorshipChecks': storedJob,
  'evidence.getCvParse': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.planReread': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.rereadCv': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.retryCvParse': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.retryMapping': storedJob,
  'evidence.reassess': storedJob,
  'evidence.runFirstPass': storedJob,
  'evidence.listCvStatuses': {
    test: 'groups.test.ts',
    title: 'evidence requests and CV statuses follow the jobs she sees, so she can close her own job',
  },
  'evidence.listCandidateCvs': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.handOverRequest': adminOnly,
  'evidence.draftRequestMessage': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.draftInvitation': {
    test: 'group-evidence.test.ts',
    title:
      'inviting someone from one of her jobs to another drafts from their work; a person she does not see is refused',
  },
  'assessment.explainRanking': {
    test: 'group-connector.test.ts',
    title: 'what the model writes about a candidate is refused for a person or a job she does not see',
  },
  'assessment.suggestInterviewQuestions': {
    test: 'group-connector.test.ts',
    title: 'what the model writes about a candidate is refused for a person or a job she does not see',
  },
  'evidence.countPendingReads': {
    test: 'group-evidence.test.ts',
    title: "One candidate, one record: what entered through the other job's request or interview is not on hers",
  },
  'evidence.getDocumentRead': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.getLinkRead': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.createDraftRequests': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.listSkillAsks': storedJob,
  'evidence.createDraftRequest': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.sendRequest': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.prepareLink': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.reissuePortalLink': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.resendRequest': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.closeRequest': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.getRequest': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.getOpenRequest': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.getRequestState': storedJob,
  'evidence.saveRequestMessage': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.requestRepositoryRefresh': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.listRepositorySkillGrades': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.getEvidenceMapping': storedJob,
  'evidence.listListedProfiles': storedJob,
  'evidence.listUnavailableRepositoryReads': storedJob,
  'evidence.listWorkLinks': {
    test: 'group-evidence.test.ts',
    title: "One candidate, one record: what entered through the other job's request or interview is not on hers",
  },
  'evidence.listDeclined': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.getRequestAnswers': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.listRequestQuestions': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.saveRequestQuestions': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.saveRequestFacts': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.saveRequestItemWording': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.getQuestionAnswers': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. A person who is only on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.reviewWorkSample': storedJob,
  'evidence.saveRequestItemAsk': {
    test: 'group-evidence.test.ts',
    title: 'Scenario Outline: Refused by id. An evidence request on a Dune Logistics job, and an unknown id alike',
  },
  'evidence.recordCredential': storedJob,
  'assessment.getLatestAssessment': storedJob,
  'assessment.scoreHistory': storedJob,
  'assessment.interviewGaps': storedJob,
  'assessment.getFirstPass': storedJob,
  'assessment.getSuggestedQuestions': storedJob,
  'assessment.compareTradeoffs': storedJob,
  'interviews.guideProbes': storedJob,
  'decisions.setMemberFacts': storedJob,
  'files.discardUploads': {
    test: 'group-evidence.test.ts',
    title: 'her own uploads name the job they are for: refused with none, and for a job outside her reach',
  },
  'files.fileNames': {
    test: 'group-evidence.test.ts',
    title: 'Scenario: a CV or evidence file link. A Dune-only file reads as a missing one, a Falcon one is issued',
  },
  'files.getStatus': {
    test: 'group-evidence.test.ts',
    title: 'her own uploads name the job they are for: refused with none, and for a job outside her reach',
  },
  'files.findCleanUpload': {
    test: 'group-evidence.test.ts',
    title: 'her own uploads name the job they are for: refused with none, and for a job outside her reach',
  },
  'files.markCleanWithoutScan': storedJob,
  'files.issueReadLink': {
    test: 'group-evidence.test.ts',
    title: '"Can look": she reads the job\'s evidence, requests and files, and changes nothing',
  },
  'files.downloadStates': {
    test: 'group-evidence.test.ts',
    title: 'Scenario: a CV or evidence file link. A Dune-only file reads as a missing one, a Falcon one is issued',
  },
};

/** Each method of a contract source with its parameters, as written: a two-space-indented `name(…)` of an interface. */
export const contractMethods = (source: string): { name: string; parameters: string }[] =>
  Array.from(source.matchAll(/^ {2}(\w+)\(([^]*?)\)(?:: |;)/gm), ([, name = '', parameters = '']) => ({
    name,
    parameters,
  }));

/** A parameter that names a person or a record of theirs, in the list or in an inline type. */
const NAMES_A_RECORD = /\b(?:person|candidate|application|item|source|flag|request|file|survivor|merged)Ids?\b/;

/**
 * The person reads of a module's contract, as `<module>.<method>`: every method of the candidates contract, and of any
 * other the methods a member calls (`ctx: WorkspaceContext`) with the id of a person, application, evidence item,
 * source, flag, request or file. A read the system makes in its own transaction (`tx: Tx`) has no member to narrow.
 */
// shortcut: a method that takes the id inside a named input type (`input: InvitationTarget`) or by another name
// (`comparisonId`, `noteId`) is not seen here. Resolve named types if a person read is ever missed that way.
export const personReads = (module: string, source: string): string[] =>
  contractMethods(source)
    .filter(
      (m) =>
        module === 'candidates' ||
        (NAMES_A_RECORD.test(m.parameters) &&
          /\b(ctx: WorkspaceContext|inWorkspace: InWorkspace)\b/.test(m.parameters)),
    )
    .map((m) => `${module}.${m.name}`);

/** The titles of a test file's cases, as written. */
export const testTitles = (source: string): string[] =>
  Array.from(source.matchAll(/\b(?:it|test)(?:\.each\([^)]*\))?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g), (m) =>
    (m[2] ?? '').replace(/\\(['"`])/g, '$1'),
  );

/**
 * The listed reads with no entry, and the entries whose proof does not hold: the named file has no test of that exact
 * title, or never calls the method (a test may walk a table of calls, so the call is looked for in the whole file).
 */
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
    const source = testSource(scope.test);
    return !source || !testTitles(source).includes(scope.title) || !source.includes(`.${read.split('.')[1]}(`);
  });

const MODULES = ['candidates', 'intake', 'evidence', 'assessment', 'interviews', 'decisions', 'files'];
const contractOf = (module: string) =>
  readFileSync(join(repoRoot, 'modules', module, 'src', 'contracts', 'index.ts'), 'utf8');
const testSource = (file: string) => {
  try {
    return readFileSync(join(integration, file), 'utf8');
  } catch {
    return null;
  }
};

/** A test file of one case, for the checks of the check itself. */
const file = (title: string, call: string) => () => `it('${title}', async () => { await ${call}; });`;

describe('person reads and a recruiter in a group (AIV-P2-219)', () => {
  const reads = MODULES.flatMap((module) => personReads(module, contractOf(module)));

  // SAFETY: mutation check: removed the 'candidates.getPerson' entry -> this test failed naming candidates.getPerson
  // SAFETY: mutation check: changed one word of the title of 'files.issueReadLink' -> this test failed naming it
  it('every person read names an integration test for a recruiter in a group, or a written exemption', () => {
    for (const read of [
      'candidates.getPerson',
      'intake.listApplicationsOfPeople',
      'evidence.describeSources',
      'assessment.getLatestAssessment',
      'decisions.setMemberFacts',
      'files.issueReadLink',
    ])
      expect(reads, read).toContain(read);
    expect(unproven(reads, PERSON_READS, testSource)).toEqual([]);
  });

  it('fails naming a new person read with no entry, and an entry whose title or call is not in its test file', () => {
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
    const table = { 'candidates.getPerson': { test: 'group-candidates.test.ts', title: 'Refused by id' } };
    const one = ['candidates.getPerson'];
    expect(unproven(one, table, file('Refused by id', 'candidates.getPerson(ctx, id)'))).toEqual([]);
    // The call alone is no proof: the named test must be there.
    expect(unproven(one, table, file('An admin reads everyone', 'candidates.getPerson(ctx, id)'))).toEqual(one);
    expect(unproven(one, table, file('Refused by id', 'candidates.getPeople(ctx, [id])'))).toEqual(one);
    expect(unproven(one, table, () => null)).toEqual(one);
    expect(unproven(one, { 'candidates.getPerson': { exempt: ' ' } }, testSource)).toEqual(one);
    expect(
      testTitles(`it("a job's people", f); it.each(rows)('row %s', g); test(\n  'on its own line',\n  h);`),
    ).toEqual(["a job's people", 'row %s', 'on its own line']);
    // Another module's method counts only when a member calls it with a person or a record of theirs.
    expect(
      personReads(
        'intake',
        `  countApplications(ctx: WorkspaceContext, jobId: string): Promise<number>;
  jobsForCandidate(tx: Tx, workspaceId: string, personId: string): Promise<string[]>;
  getEvidenceItem(ctx: WorkspaceContext, itemId: string): Promise<Item | null>;
  release(ctx: WorkspaceContext, targets: readonly { candidateId: string; jobId: string }[]): Promise<void>;`,
      ),
    ).toEqual(['intake.getEvidenceItem', 'intake.release']);
  });

  it('an entry is for a method the contracts still have', () => {
    for (const read of Object.keys(PERSON_READS)) expect(reads, read).toContain(read);
  });

  it('the reads still owed a case only go down', () => {
    const pending = Object.values(PERSON_READS).filter((scope) => 'pending' in scope);
    expect(pending.length).toBeLessThanOrEqual(PENDING_AT_MOST);
  });
});
