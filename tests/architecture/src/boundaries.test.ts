import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLIENT_DOMAIN_ALLOWED } from './clientDomainAllowList.ts';
import { findViolations, FORBIDDEN_MODULE_IMPORTS, NOT_RANKING_MODULES } from './rules.ts';

const fixture = (name: string) => join(import.meta.dirname, '..', 'fixtures', name);
const repoRoot = join(import.meta.dirname, '..', '..', '..');
const inRepository = findViolations(repoRoot);
const allowed = new Set(CLIENT_DOMAIN_ALLOWED);

describe('architecture boundaries (ADR-002, AGENTS.md 1.8 and 9)', () => {
  // SAFETY: mutation check: AIV-P5-042: added a `@credalent/billing` import to modules/assessment/src -> this test failed
  // SAFETY: mutation check: AIV-P2-235: added a `@credalent/jobs` value import to features/shell/domain/shell.ts -> this test failed
  // SAFETY: mutation check: emptied CLIENT_DOMAIN_ALLOWED -> this test failed
  it('the repository has no violations', () => {
    expect(inRepository.filter((v) => !(v.rule === 'client-domain-type-only' && allowed.has(v.file)))).toEqual([]);
  });

  // SAFETY: mutation check: added a file that does not exist to CLIENT_DOMAIN_ALLOWED -> this test failed
  it('every allow-listed domain file still needs its exemption, so the list only shrinks', () => {
    const needed = new Set(inRepository.filter((v) => v.rule === 'client-domain-type-only').map((v) => v.file));
    expect(CLIENT_DOMAIN_ALLOWED.filter((file) => !needed.has(file))).toEqual([]);
    expect(CLIENT_DOMAIN_ALLOWED).toEqual([...allowed].toSorted());
  });

  // AIV-P2-235. The fixture's other domain files are allowed forms, or are reached only by a server file, a 'use server'
  // file, a test or an `import type`.
  // SAFETY: mutation check: made clientDomainViolations return [] -> this test failed
  // SAFETY: mutation check: reported every domain file, reached or not -> this test failed (action, server, tested, typeOnlyClient)
  // SAFETY: mutation check: stopped the import walk after one step -> this test failed (y/domain/c.ts missing)
  // SAFETY: mutation check: let an inline `import { type X }` pass -> this test failed (reported/inlineType missing)
  // SAFETY: mutation check: counted `import type` as a value -> this test failed (allowed/typeImport, typeOnlyClient)
  // SAFETY: mutation check: did not stop at 'use server' -> this test failed (action.ts listed)
  it('a module value in a domain file the browser reaches is reported, with the package and the client file', () => {
    const reports = findViolations(fixture('client-domain')).filter((v) => v.rule === 'client-domain-type-only');
    const features = 'apps/web/src/features';
    expect(reports.map((v) => v.file).toSorted()).toEqual([
      `${features}/x/domain/a.ts`,
      `${features}/x/domain/lazy.ts`,
      `${features}/x/domain/reported/inlineType.ts`,
      `${features}/x/domain/reported/mixed.ts`,
      `${features}/x/domain/reported/reexport.ts`,
      `${features}/x/domain/reported/sideEffect.ts`,
      `${features}/y/domain/c.ts`,
    ]);
    expect(reports.find((v) => v.file.endsWith('/a.ts'))?.detail).toBe(
      `@credalent/workspaces: reached by the browser from ${features}/x/hooks/useX.ts; use 'import type', or pass the value from the server (AIV-P2-235)`,
    );
  });

  // AIV-P2-069. SAFETY: mutation check: removed `decisions` from FORBIDDEN_MODULE_IMPORTS -> this test failed
  it('every module is either bound by the Plus rule or listed as not ranking, so a new one cannot slip past', () => {
    const listed = [...Object.keys(FORBIDDEN_MODULE_IMPORTS), ...NOT_RANKING_MODULES].toSorted();
    expect(listed).toEqual(readdirSync(join(repoRoot, 'modules')).toSorted());
  });

  // AIV-P4-002: the names are written out here, so taking a module or billing off the rule's list, or a module's lint entry, fails.
  // SAFETY: mutation check: removed 'billing' from the evidence entry of FORBIDDEN_MODULE_IMPORTS -> the evidence case failed
  // SAFETY: mutation check: removed the insights entry of FORBIDDEN_MODULE_IMPORTS -> the insights case failed
  // SAFETY: mutation check: pointed modules/insights/.oxlintrc.json back at base.json -> the insights case failed
  it.each([
    'assessment',
    'assistant',
    'candidates',
    'decisions',
    'evidence',
    'insights',
    'intake',
    'interviews',
    'jobs',
  ])('%s stays barred from billing and portfolio, by the rule and in the editor', (name) => {
    expect(FORBIDDEN_MODULE_IMPORTS[name]).toEqual(expect.arrayContaining(['billing', 'portfolio']));
    expect(readFileSync(join(repoRoot, 'modules', name, '.oxlintrc.json'), 'utf8')).toContain('/oxlint/ranking.json');
  });

  // AIV-P2-069: the README's structure table names every feature folder.
  it('the README lists every folder of apps/web/src/features', () => {
    const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8');
    const missing = readdirSync(join(repoRoot, 'apps/web/src/features')).filter(
      (f) => !readme.includes(`features/${f}/`),
    );
    expect(missing).toEqual([]);
  });

  it('a clean layout passes: contracts imports, composition from an app, a package using tokens', () => {
    expect(findViolations(fixture('clean'))).toEqual([]);
  });

  it('a candidate-side module may import candidate-accounts; only the recruiter-side importers are reported', () => {
    expect(findViolations(fixture('candidate-accounts')).map((v) => v.file)).toEqual([
      'modules/assessment/src/domain/x.ts',
      'modules/insights/src/domain/x.ts',
      'modules/workspaces/src/application/x.ts',
    ]);
  });

  // AIV-P2-035 (ADR-012): every /ops entry point declares the platformOperator policy.
  // SAFETY: mutation check: removed the ops-platform-operator-policy check -> this test failed
  // SAFETY: mutation check: tested the whole file for the policy instead of each exported function -> this test failed (page.tsx, x.ts missing)
  // SAFETY: mutation check: let PLATFORM_OPERATOR_POLICY match `platformOperator()` with no action -> this test failed (unnamed.ts missing)
  it('an /ops page, metadata, route handler or server action without `await platformOperator()` is reported', () => {
    expect(
      findViolations(fixture('ops-policy'))
        .filter((v) => v.rule === 'ops-platform-operator-policy')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'apps/web/src/app/(ops)/ops/page.tsx',
      'apps/web/src/app/(ops)/ops/workspaces/route.ts',
      // AIV-P2-199: awaits the policy but names no operator action.
      'apps/web/src/features/ops/services/unnamed.ts',
      'apps/web/src/features/ops/services/x.ts',
    ]);
  });

  // AIV-P2-094: every candidate-site entry point answers 404 while the recruiter pilot runs.
  // SAFETY: mutation check: removed the candidate-site-closed-in-pilot check -> this test failed
  // SAFETY: mutation check: accepted `if (pilotMode()) return` in every file, not only the layout -> this test failed (pilot-check missing)
  // SAFETY: mutation check: accepted candidateSite() anywhere in the export, not first -> this test failed (jobs/moved missing)
  it('a candidate-site page, metadata, route handler or server action without candidateSite() first is reported', () => {
    expect(
      findViolations(fixture('candidate-site-closed'))
        .filter((v) => v.rule === 'candidate-site-closed-in-pilot')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'apps/web/src/app/(candidate)/candidates/open/page.tsx',
      'apps/web/src/app/(candidate)/candidates/pilot-check/page.tsx',
      'apps/web/src/app/(candidate)/jobs/moved/page.tsx',
      'apps/web/src/app/api/candidate-auth/open/route.ts',
      'apps/web/src/app/api/public/open/route.ts',
      'apps/web/src/features/candidate-x/services/open.ts',
    ]);
  });

  // AIV-P2-037: the operator-only workspace changes are called from server/operator.ts and nowhere else in an app.
  // SAFETY: mutation check: removed the operator-only-writes check -> this test failed
  // SAFETY: mutation check: dropped markDeletionRequest from OPERATOR_ONLY_CALL -> this test failed (features/privacy missing)
  // SAFETY: mutation check: dropped approveDeletionRequest from OPERATOR_ONLY_CALL -> this test failed (privacy/services/a.ts missing)
  // SAFETY: mutation check: dropped saveDraftCompetency from OPERATOR_ONLY_CALL -> this test failed (features/job-new missing)
  // SAFETY: mutation check: dropped requestEval from OPERATOR_ONLY_CALL -> this test failed (features/ops missing)
  // SAFETY: mutation check: dropped saveDraftHint from OPERATOR_ONLY_CALL -> this test failed (job-new/services/hint.ts missing)
  // SAFETY: mutation check: dropped saveDraftJobType from OPERATOR_ONLY_CALL -> this test failed (features/job-types missing)
  // SAFETY: mutation check: dropped publishDraft from OPERATOR_ONLY_CALL -> this test failed (ops/services/publish.ts missing)
  // SAFETY: mutation check: dropped discardDraft from OPERATOR_ONLY_CALL -> this test failed (ops/services/discard.ts missing)
  // SAFETY: mutation check: dropped decideListing from OPERATOR_ONLY_CALL -> this test failed (moderation/services/m.ts missing)
  // SAFETY: mutation check: dropped saveDraftRegion from OPERATOR_ONLY_CALL -> this test failed (regions/services/r.ts missing)
  // SAFETY: mutation check: dropped addFeature|editFeature from OPERATOR_ONLY_CALL -> this test failed (features/services/f.ts missing)
  // SAFETY: mutation check: dropped createPlan|putOnSale from OPERATOR_ONLY_CALL -> this test failed (features/plans/services/p.ts missing)
  // SAFETY: mutation check: dropped createWorkspaceSubscription|grantComplimentaryPlus from OPERATOR_ONLY_CALL -> this test failed (features/subscriptions/services/s.ts missing)
  // SAFETY: mutation check: dropped setDefaultPlan from OPERATOR_ONLY_CALL -> this test failed (features/plan-default/services/d.ts missing)
  // SAFETY: mutation check: dropped editDraftPlan from OPERATOR_ONLY_CALL -> this test failed (features/plan-edit/services/e.ts missing)
  // SAFETY: mutation check: dropped listRequests|openCounts|todayFigures|workspaceFacts from OPERATOR_ONLY_CALL -> this test failed (support-a to support-d missing)
  // SAFETY: mutation check: dropped setPaused|takeBackInvitation, then handOver|heldBy, from OPERATOR_ONLY_CALL -> this test failed (team-a, then team-b missing)
  // SAFETY: mutation check: dropped listPeople from OPERATOR_ONLY_CALL -> this test failed (team-c missing)
  // SAFETY: mutation check: dropped decideAppeal from OPERATOR_ONLY_CALL -> this test failed (moderation/services/a.ts missing)
  // SAFETY: mutation check: dropped replaceOwner|ownerChangeFacts|givePlaces|previewPlaces|checkPlaces from OPERATOR_ONLY_CALL -> this test failed (team-d missing)
  // SAFETY: mutation check: dropped addCountry|addRate|retireCountry from OPERATOR_ONLY_CALL -> this test failed (countries/services/c.ts missing)
  it('a call to changeStatus, pausePublicListings, setApprovalRequired or a catalogue draft write outside server/operator.ts is reported', () => {
    expect(
      findViolations(fixture('operator-writes'))
        .filter((v) => v.rule === 'operator-only-writes')
        .map((v) => v.file),
    ).toEqual([
      'apps/web/src/features/countries/services/c.ts',
      'apps/web/src/features/features/services/f.ts',
      'apps/web/src/features/job-new/services/hint.ts',
      'apps/web/src/features/job-new/services/z.ts',
      'apps/web/src/features/job-types/services/w.ts',
      'apps/web/src/features/jobs/services/x.ts',
      'apps/web/src/features/moderation/services/a.ts',
      'apps/web/src/features/moderation/services/m.ts',
      'apps/web/src/features/ops/services/discard.ts',
      'apps/web/src/features/ops/services/publish.ts',
      'apps/web/src/features/ops/services/w.ts',
      'apps/web/src/features/plan-default/services/d.ts',
      'apps/web/src/features/plan-edit/services/e.ts',
      'apps/web/src/features/plans/services/p.ts',
      'apps/web/src/features/privacy/services/a.ts',
      'apps/web/src/features/privacy/services/m.ts',
      'apps/web/src/features/regions/services/r.ts',
      'apps/web/src/features/signup/services/y.ts',
      'apps/web/src/features/subscriptions/services/s.ts',
      'apps/web/src/features/support-a/services/a.ts',
      'apps/web/src/features/support-b/services/b.ts',
      'apps/web/src/features/support-c/services/c.ts',
      'apps/web/src/features/support-d/services/d.ts',
      'apps/web/src/features/team-a/services/a.ts',
      'apps/web/src/features/team-b/services/b.ts',
      'apps/web/src/features/team-c/services/c.ts',
      'apps/web/src/features/team-d/services/d.ts',
    ]);
  });

  // AIV-P2-202, AIV-P2-203: the operator team's contracts are built by an app in server/operatorTeam.ts and
  // server/operator.ts only; their unchecked writes and the console's team changes reach nothing else.
  // SAFETY: mutation check: removed the operator-team-built-in-server check -> this test failed
  // SAFETY: mutation check: allowed every server file (TEAM_BUILDER_FILES matched any) -> this test failed (teamElsewhere.ts missing)
  // SAFETY: mutation check: took createCompanyPeople out of TEAM_BUILDER -> this test failed (peopleElsewhere.ts missing)
  it('createOperatorTeam, createTeamConsole or createCompanyPeople outside server/operatorTeam.ts and server/operator.ts is reported', () => {
    expect(
      findViolations(fixture('operator-writes'))
        .filter((v) => v.rule === 'operator-team-built-in-server')
        .map((v) => v.file),
    ).toEqual(['apps/web/src/server/peopleElsewhere.ts', 'apps/web/src/server/teamElsewhere.ts']);
  });

  // AIV-P2-226, AIV-P2-227: the message console and the approvals contract are built where the guard is, nowhere else.
  // SAFETY: mutation check: removed the second-person-built-in-server check -> this test failed
  // SAFETY: mutation check: dropped createMessageConsole from SECOND_PERSON_BUILDERS -> this test failed (newsElsewhere.ts, features/news missing); dropped createApprovals -> failed (approvalsElsewhere.ts missing)
  // SAFETY: mutation check: allowed every file to build both (the file patterns matched anything) -> this test failed (empty list)
  // SAFETY: mutation check: dropped getApprovals from SECOND_PERSON_BUILDERS -> this test failed (approvalsUser.ts missing)
  it('createMessageConsole outside server/operator.ts, createApprovals outside server/operatorTeam.ts and the worker, or getApprovals outside those two server files, is reported', () => {
    expect(
      findViolations(fixture('operator-writes'))
        .filter((v) => v.rule === 'second-person-built-in-server')
        .map((v) => v.file),
    ).toEqual([
      'apps/web/src/features/news/services/send.ts',
      'apps/web/src/server/approvalsElsewhere.ts',
      'apps/web/src/server/approvalsUser.ts',
      'apps/web/src/server/newsElsewhere.ts',
    ]);
  });

  // AIV-P3-008: the candidate site's recruiter-role context is used by candidate-site code only.
  // SAFETY: mutation check: removed the candidate-site-context-only check -> this test failed
  // SAFETY: mutation check: allowed every apps file (dropped the CANDIDATE_SITE_CONTEXT_USERS test) -> this test failed (features/jobs missing)
  it('a use of createCandidateSite or getCandidateSite outside the candidate site is reported', () => {
    expect(
      findViolations(fixture('candidate-site-context'))
        .filter((v) => v.rule === 'candidate-site-context-only')
        .map((v) => v.file),
    ).toEqual(['apps/web/src/features/jobs/services/x.ts', 'apps/web/src/server/other.ts']);
  });

  // AIV-P2-053 (ADR-012 point 8): only console code reads the platform audit log.
  // SAFETY: mutation check: removed the platform-audit-read-console-only check -> this test failed
  // SAFETY: mutation check: allowed every apps file (dropped the OPS_READ_AREA test) -> this test failed (features/jobs missing)
  it('a call to listPlatformEntries outside app/(ops), features/ops*, server/ops*, server/operator.ts or modules/ops is reported', () => {
    expect(
      findViolations(fixture('platform-audit-read'))
        .filter((v) => v.rule === 'platform-audit-read-console-only')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'apps/backend/worker/src/main.ts',
      'apps/web/src/features/jobs/services/news.ts',
      'apps/web/src/features/jobs/services/x.ts',
      'modules/jobs/src/application/x.ts',
    ]);
  });

  // SAFETY: mutation check: removed the no-code-catalogue check -> this test failed
  it('AIV-P2-044: a file naming a code catalogue constant (JOB_TYPES, DOMAIN_KEYS, a version constant) is reported', () => {
    expect(
      findViolations(fixture('code-catalogue'))
        .filter((v) => v.rule === 'no-code-catalogue')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual(['apps/web/src/features/jobs/domain/x.ts', 'modules/jobs/src/domain/y.ts']);
  });

  // SAFETY: mutation check: removed the own-membership-read check -> this test failed
  // SAFETY: mutation check: took join_domain out of USER_SETTING and workspacesOpenTo out of RESOLVE_CALL -> this test
  // failed (join.ts and w.ts were not reported)
  it('app.user_id set, or resolveActiveWorkspace or listOwnMemberships called, outside its repository and composition is reported (AIV-P2-060, AIV-P1-055)', () => {
    expect(
      findViolations(fixture('own-membership'))
        .filter((v) => v.rule === 'own-membership-read')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'apps/web/src/server/w.ts',
      'apps/web/src/server/y.ts',
      'apps/web/src/server/z.ts',
      'modules/workspaces/src/application/join.ts',
      'modules/workspaces/src/application/x.ts',
    ]);
  });

  // SAFETY: mutation check: removed the invited-owner-from-accept check -> this test failed
  it('a call to assignInvitedOwner outside the accept action is reported (AIV-P1-297)', () => {
    expect(
      findViolations(fixture('invited-owner'))
        .filter((v) => v.rule === 'invited-owner-from-accept')
        .map((v) => v.file),
    ).toEqual(['apps/web/src/features/job-header/services/x.ts']);
  });

  // SAFETY: mutation check: removed the job-owner-from-jobs check -> this test failed
  it('a call to setJobOwner outside the jobs module is reported (AIV-P1-056)', () => {
    expect(
      findViolations(fixture('job-owner'))
        .filter((v) => v.rule === 'job-owner-from-jobs')
        .map((v) => v.file),
    ).toEqual(['apps/web/src/features/jobs/services/x.ts']);
  });

  // SAFETY: mutation check: removed the feedback-not-ranking check -> this test failed; imported aiFeedback in the
  // ranking's infrastructure/repository.ts -> 'the repository has no violations' failed
  it('a ranking or scoring file of the assessment module reading AI feedback is reported (AIV-P1-126)', () => {
    expect(
      findViolations(fixture('feedback-not-ranking'))
        .filter((v) => v.rule === 'feedback-not-ranking')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'modules/assessment/src/application/assessment.ts',
      'modules/assessment/src/infrastructure/repository.ts',
    ]);
  });

  // SAFETY: mutation check: removed the ai-ledger-not-ranking check -> this test failed
  // SAFETY: mutation check: AIV-P2-253: left createAiCallReads, AiCallReads, AiCallUse and readAiCalls out of AI_LEDGER -> this test failed
  it('a file that scores, ranks or sits outside the composition roots naming the AI ledger is reported (AIV-P2-252)', () => {
    expect(
      findViolations(fixture('ai-ledger'))
        .filter((v) => v.rule === 'ai-ledger-not-ranking')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'apps/web/src/features/jobs/services/spend.ts',
      'modules/assessment/src/application/assessment.ts',
      'modules/evidence/src/infrastructure/spend.ts',
      // AIV-P2-253: the console's read of the ledger is covered too.
      'modules/intake/src/application/spend.ts',
      'modules/jobs/src/application/draft.ts',
    ]);
  });

  // SAFETY: mutation check: removed the ai-client-ledger check -> this test failed; removed `ledger: createAiCallLedger(sideDb)`
  // from the worker's shared client -> 'the repository has no violations' failed
  it("an app's AI client on a workspace's budget without the ledger is reported (AIV-P2-252)", () => {
    expect(
      findViolations(fixture('ai-ledger'))
        .filter((v) => v.rule === 'ai-client-ledger')
        .map((v) => v.file),
    ).toEqual(['apps/backend/worker/src/main.ts']);
  });

  // SAFETY: mutation check: removed 'ops' from FORBIDDEN_MODULE_IMPORTS.assessment and .decisions -> this test failed
  it("a ranking or decision module importing the operators' settings is reported (AIV-P5-024)", () => {
    expect(
      findViolations(fixture('ops-not-in-ranking'))
        .filter((v) => v.rule === 'paying-never-changes-ranking')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual(['modules/assessment/src/application/rank.ts', 'modules/decisions/src/x.ts']);
  });

  // SAFETY: mutation check: removed the calibration-not-ranking check -> this test failed; dropped the `calibrationStore`
  // and `calibration.ts` import alternatives from CALIBRATION_VIEW -> this test failed (rank.ts not reported)
  it('a ranking or scoring file of the assessment module or the AI package naming calibration views is reported (AIV-P2-070)', () => {
    expect(
      findViolations(fixture('calibration-not-ranking'))
        .filter((v) => v.rule === 'calibration-not-ranking')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'modules/assessment/src/application/assessment.ts',
      'modules/assessment/src/application/rank.ts',
      'modules/assessment/src/infrastructure/repository.ts',
      'packages/ai/src/calibration.ts',
      'packages/ai/src/rank.ts',
    ]);
  });

  // SAFETY: mutation check: removed the guidelines-not-assessed check -> this test failed
  it('a scoring or ranking file naming the candidate guidelines tick or its link table is reported (AIV-P1-199)', () => {
    expect(
      findViolations(fixture('guidelines-not-assessed'))
        .filter((v) => v.rule === 'guidelines-not-assessed')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual(['modules/assessment/src/application/rank.ts', 'modules/assessment/src/infrastructure/repository.ts']);
  });

  // SAFETY: mutation check: removed the archive-not-ranking check -> this test failed
  it('a scoring or ranking file naming the archive state is reported (AIV-P2-140)', () => {
    expect(
      findViolations(fixture('archive-not-ranking'))
        .filter((v) => v.rule === 'archive-not-ranking')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual(['modules/assessment/src/application/rank.ts', 'packages/ai/src/x.ts']);
  });

  // SAFETY: mutation check: removed `interview-join` from the reader allow-list -> 'the repository has no violations' failed; removed the check itself -> this test failed
  it('a file outside the consent readers list naming the candidate consent answers is reported, a listed reader is not (AIV-P1-200)', () => {
    expect(
      findViolations(fixture('consent-not-assessed'))
        .filter((v) => v.rule === 'consent-not-assessed')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'modules/assessment/src/application/rank.ts',
      'modules/assessment/src/infrastructure/repository.ts',
      // SAFETY: mutation check: re-added `^modules/candidate-accounts/` to the allow-list -> this entry went missing and the test failed
      'modules/candidate-accounts/src/reads.ts',
      'modules/decisions/src/application/decide.ts',
      'modules/interviews/src/application/submit.ts',
      'packages/ai/src/x.ts',
    ]);
  });

  // SAFETY: mutation check: removed the assistant-trail-not-ranking check -> this test failed; added
  // `^modules/assessment/` to its allow-list -> this test failed
  it("a file outside the AI helper's readers naming its trail, its template or the client call is reported (AIV-P2-056)", () => {
    expect(
      findViolations(fixture('assistant-trail-not-ranking'))
        .filter((v) => v.rule === 'assistant-trail-not-ranking')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'modules/assessment/src/application/rank.ts',
      'modules/decisions/src/application/decide.ts',
      'packages/ai/src/x.ts',
    ]);
  });

  // SAFETY: mutation check: removed the notes-not-evidence check -> this test failed
  it('the assessment module, the AI package or a file calling @credalent/ai importing the notes contract is reported (AIV-P1-208)', () => {
    expect(
      findViolations(fixture('notes-not-evidence'))
        .filter((v) => v.rule === 'notes-not-evidence')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual(['apps/web/src/server/aiNotes.ts', 'modules/assessment/src/application/x.ts', 'packages/ai/src/x.ts']);
  });

  // SAFETY: mutation check: removed the facts-not-ranking check -> this test failed
  // SAFETY: mutation check: dropped `|portalSubmissions` from the question store's `home.barred` -> this test failed (the ingest missing)
  // SAFETY: mutation check: dropped `|requests|search` from the question store's `home.barred` -> this test failed (requests.ts, an AI caller, missing)
  // SAFETY: mutation check: dropped `|\brecordCandidateFacts(?:AsSystem)?\b` from the facts entry -> this test failed (assistant/application/facts.ts missing)
  // SAFETY: mutation check: put the leading \b back on `[Qq]uestionAnswers?` -> this test failed (contract.ts, the contract's getQuestionAnswers, missing)
  it("a scoring, mapping or AI file, or a file calling @credalent/ai, naming a protected facts store is reported; evidence's own portal and question store are not (AIV-P2-163)", () => {
    expect(
      findViolations(fixture('facts-not-ranking'))
        .filter((v) => v.rule === 'facts-not-ranking')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'apps/web/src/server/aiFacts.ts',
      'modules/assessment/src/application/questions.ts',
      'modules/assessment/src/application/rank.ts',
      'modules/assistant/src/application/answer.ts',
      'modules/assistant/src/application/contract.ts',
      'modules/assistant/src/application/facts.ts',
      'modules/assistant/src/band.ts',
      'modules/evidence/src/application/map.ts',
      'modules/evidence/src/application/mapping.ts',
      'modules/evidence/src/application/portalSubmissions.ts',
      'modules/evidence/src/application/requests.ts',
      'packages/ai/src/questions.ts',
      'packages/ai/src/x.ts',
    ]);
  });

  // SAFETY: mutation check: removed the recruiter-app-no-candidate-data check -> this test failed
  it('only the candidate site, its server readers and the wiring roots import candidate accounts or sessions', () => {
    expect(
      findViolations(fixture('candidate-data'))
        .filter((v) => v.rule === 'recruiter-app-no-candidate-data')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'apps/web/src/app/(recruiter)/app/page.tsx',
      'apps/web/src/features/shell/domain/y.ts',
      'apps/web/src/features/shell/proxy.ts',
      'apps/web/src/features/shell/services/x.ts',
    ]);
  });

  // SAFETY: mutation check: removed the support-reads-operator-only push -> this test failed
  it('a support read called anywhere in an app but server/operator.ts is reported (AIV-P5-083)', () => {
    expect(
      findViolations(fixture('ops-reads'))
        .filter((v) => v.rule === 'support-reads-operator-only')
        .map((v) => v.file),
    ).toEqual(['apps/web/src/server/supportReads.ts']);
  });

  // AIV-P2-036 (ADR-012 point 6): the console reads metadata through allowed contracts only, never the pool.
  // SAFETY: mutation check: removed the ops-metadata-contracts-only check -> this test failed
  // SAFETY: mutation check: added 'candidates' to OPS_CONTRACTS -> this test failed (features/ops/services/x.ts missing)
  // SAFETY: mutation check: allowed every app server file (only server/db refused) -> this test failed (@/server/workspace missing)
  // SAFETY: mutation check: removed the OPERATOR_NEVER check -> this test failed (server/operator.ts missing)
  // SAFETY: mutation check: DELETION_QUEUE_IMPORT matched any named import holding createDeletionQueue -> this test failed (the createCandidates line missing)
  // SAFETY: mutation check: imported @credalent/candidates/composition in server/operator.ts -> 'the repository has no violations' failed
  // SAFETY: mutation check: AIV-P5-023: BACKLOG_COUNTS_IMPORT matched any named import holding createEvidenceBacklog -> this test failed (the createEvidence line missing)
  // SAFETY: mutation check: AIV-P2-252: BACKLOG_COUNTS_IMPORT matched any named import holding createEvidenceBacklog or createMappingRunReads -> this test failed
  it('console code importing a candidate-bearing module, a composition root, the pool or app server code other than operator.ts is reported', () => {
    expect(
      findViolations(fixture('ops-reads'))
        .filter((v) => v.rule === 'ops-metadata-contracts-only')
        .map((v) => `${v.file} ${v.detail.split(':')[0]}`)
        .toSorted(),
    ).toEqual([
      'apps/web/src/app/(ops)/ops/workspaces/page.tsx ../../../../server/db',
      'apps/web/src/features/ops/services/x.ts @/server/db',
      'apps/web/src/features/ops/services/x.ts @/server/workspace',
      'apps/web/src/features/ops/services/x.ts @credalent/candidates',
      'apps/web/src/server/operator.ts @credalent/candidates',
      // AIV-P1-404: only the deletion queue's named import passes; the one with createCandidates beside it does not.
      'apps/web/src/server/operator.ts @credalent/candidates/composition',
      // AIV-P5-023: the work counts' named import passes; the one with createEvidence beside it does not.
      'apps/web/src/server/operator.ts @credalent/evidence/composition',
      'apps/web/src/server/opsReads.ts @credalent/db/client',
      'apps/web/src/server/opsReads.ts @credalent/workspaces/composition',
    ]);
  });

  // SAFETY: mutation check: scope pattern back to the old @aivera/ prefix -> this test failed
  it('a public API route importing a module other than jobs, or app server code, is reported for each import', () => {
    expect(
      findViolations(fixture('public-api'))
        .filter((v) => v.rule === 'public-api-jobs-only')
        .map((v) => v.detail.split(':')[0])
        .toSorted(),
    ).toEqual(['@/server/db', '@credalent/candidates/composition']);
  });

  // AIV-P5-042 (ADR-023 point 7): a direct query or a passed-in value cannot get round the import rule.
  // SAFETY: mutation check: removed the BILLING_TABLE check -> this test failed (query.ts, view.sql missing)
  // SAFETY: mutation check: removed the PAID_VALUE check -> this test failed (score.ts missing)
  // SAFETY: mutation check: AIV-P4-002: dropped `(?:is|has|on)Plus` from PAID_VALUE -> this test failed (plus.ts missing)
  // SAFETY: mutation check: removed the takesPaidNumber check -> this test failed (cap.ts missing)
  it('a scoring or ranking file naming a billing table, or taking a plan or quota value, is reported', () => {
    expect(
      findViolations(fixture('paid-ranking'))
        .filter((v) => v.rule === 'paying-never-changes-ranking')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'modules/assessment/src/application/query.ts',
      'modules/assessment/src/application/rank.ts',
      'modules/assessment/src/domain/cap.ts',
      'modules/assessment/src/domain/plus.ts',
      'modules/assessment/src/domain/score.ts',
      'modules/assessment/src/infrastructure/view.sql',
    ]);
  });

  // AIV-P4-002. SAFETY: mutation check: removed the chainThrough check -> this test failed
  it('a ranking module that reaches billing through other packages is reported with its file and the import chain', () => {
    expect(findViolations(fixture('paid-ranking-chain'))).toEqual([
      {
        rule: 'paying-never-changes-ranking',
        file: 'modules/assessment/src/application/x.ts',
        detail: expect.stringContaining('assessment -> documents -> files -> billing'),
      },
    ]);
  });

  // AIV-P4-002: no recruiter page, response or worker job can carry the plan, because no other file reads it.
  // SAFETY: mutation check: removed the candidate-plan-candidate-only check -> this test failed
  // SAFETY: mutation check: dropped the pgSchema part of CANDIDATE_PLAN -> this test failed (planTable.ts missing)
  // SAFETY: mutation check: dropped the billing.subscription half of CANDIDATE_PLAN -> this test failed (both queries missing)
  it("any code outside billing but server/candidateBilling.ts reading a candidate's plan, by contract or by query, is reported", () => {
    expect(
      findViolations(fixture('candidate-data'))
        .filter((v) => v.rule === 'candidate-plan-candidate-only')
        .map((v) => v.file)
        .toSorted(),
    ).toEqual([
      'apps/web/src/server/ranking.ts',
      'apps/web/src/server/rankingQuery.ts',
      'modules/files/src/infrastructure/plan.ts',
      'modules/files/src/infrastructure/planTable.ts',
    ]);
  });

  // AIV-P4-002: the candidate site and the operator console are the only places whose copy names Plus, with the email to a
  // candidate whose renewal failed and the privacy page's line on who takes the payment (AIV-P4-005), each by its key.
  // SAFETY: mutation check: added "Plus" to a `ranking` message, to another `emails` one, and in a new key under
  // `emails.plusPaymentFailed` (AIV-P4-029), in en.json -> this test failed each time, naming the key
  it('no recruiter copy says "Plus"', () => {
    const {
      candidate: _site,
      ops: _console,
      ...others
    } = JSON.parse(readFileSync(join(repoRoot, 'packages/i18n/messages/en.json'), 'utf8')) as Record<string, unknown>;
    const naming = (copy: unknown, key: string): string[] =>
      typeof copy === 'string'
        ? /\bplus\b/i.test(copy)
          ? [key]
          : []
        : Object.entries(copy as object).flatMap(([name, inner]) => naming(inner, key ? `${key}.${name}` : name));
    expect(naming(others, '')).toEqual([
      'legal.privacy.processors.body',
      'emails.layout.reasonPlus',
      'emails.plusPaymentFailed.subject',
      'emails.plusPaymentFailed.preheader',
      'emails.plusPaymentFailed.heading',
      'emails.plusPaymentFailed.body',
      // To operators only (AIV-P2-231).
      'emails.operatorBell.count.plus_given',
    ]);
  });

  // SAFETY: mutation check: made findViolations return [] -> every case below failed
  it.each([
    ['deep-import', 'module-contracts-only', 'modules/evidence/src/application/x.ts'],
    ['composition-from-module', 'composition-apps-only', 'modules/evidence/src/application/x.ts'],
    ['relative-cross', 'relative-crosses-unit', 'modules/evidence/src/application/x.ts'],
    // AIV-P1-024: no module reads the evidence module's infrastructure, by package path or relative path.
    ['evidence-infrastructure', 'module-contracts-only', 'modules/assessment/src/application/x.ts'],
    ['evidence-infrastructure', 'relative-crosses-unit', 'modules/assessment/src/application/y.ts'],
    ['package-imports-app', 'package-imports-app', 'packages/ui/src/x.ts'],
    // SAFETY: mutation check: listed apps one level deep only (dropped apps/backend/*) -> this case failed
    ['package-imports-app', 'package-imports-app', 'packages/ui/src/y.ts'],
    ['module-no-ui', 'module-no-ui', 'modules/jobs/src/application/x.ts'],
    // AIV-P4-001: billing is importable only through its contracts entry.
    ['billing-deep-import', 'module-contracts-only', 'modules/candidate-accounts/src/application/x.ts'],
    // SAFETY: mutation check: AIV-P5-027: added `import type { PlanContract } from '@credalent/billing'` to modules/assessment/src -> 'the repository has no violations' failed (assessment may not import billing); this case proves the same rule on a fixture
    ['paid-ranking', 'paying-never-changes-ranking', 'modules/assessment/src/application/rank.ts'],
    ['components-tsx', 'components-tsx-only', 'apps/web/src/features/jobs/components/sortJobs.ts'],
    ['raw-pool', 'scoped-tx-only', 'modules/jobs/src/infrastructure/repository.ts'],
    // SAFETY: mutation check: removed the candidate-site-no-recruiter-session check -> this case failed
    // SAFETY: mutation check: removed the public-api-jobs-only check -> this case failed
    ['public-api', 'public-api-jobs-only', 'apps/web/src/app/api/public/jobs/route.ts'],
    ['candidate-session', 'candidate-site-no-recruiter-session', 'apps/web/src/app/(candidate)/layout.tsx'],
    // SAFETY: mutation check: tested the raw spec instead of the resolved relative path -> this case failed
    ['candidate-session', 'candidate-site-no-recruiter-session', 'apps/web/src/features/candidate-shell/domain/x.ts'],
    // SAFETY: mutation check: removed the recruiter-side-no-candidate-accounts check -> these cases failed
    ['candidate-accounts', 'recruiter-side-no-candidate-accounts', 'modules/workspaces/src/application/x.ts'],
    ['candidate-accounts', 'recruiter-side-no-candidate-accounts', 'modules/insights/src/domain/x.ts'],
    // AIV-P3-011: assessment can never read the CV check's keywords, writing findings or match aid (AGENTS.md 1.8).
    // SAFETY: mutation check: removed 'assessment' from RECRUITER_SIDE_MODULES -> this case failed
    ['candidate-accounts', 'recruiter-side-no-candidate-accounts', 'modules/assessment/src/domain/x.ts'],
    ['ai-sdk-direct', 'ai-sdk-only-in-packages-ai', 'modules/jobs/src/application/x.ts'],
  ])('%s is reported as %s and names the file', (name, rule, file) => {
    expect(findViolations(fixture(name))).toContainEqual(expect.objectContaining({ rule, file }));
  });
});
