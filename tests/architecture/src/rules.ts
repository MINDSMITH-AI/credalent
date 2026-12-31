import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

export type Violation = { rule: string; file: string; detail: string };

/** Pairs a module may never import: paying never changes ranking (AGENTS.md 1.8). */
export const FORBIDDEN_MODULE_IMPORTS: Record<string, string[]> = {
  // ops holds platform settings (ADR-012 point 9): nothing that ranks may read them either.
  assessment: ['billing', 'portfolio', 'ops'],
  jobs: ['billing', 'portfolio', 'ops'],
  evidence: ['billing', 'portfolio', 'ops'],
  intake: ['billing', 'portfolio', 'ops'],
  // Scorecards feed the backed score (AIV-P2-004).
  interviews: ['billing', 'portfolio', 'ops'],
  // A hiring decision never depends on what a candidate pays for (AIV-P2-009).
  decisions: ['billing', 'portfolio', 'ops'],
  // The assistant reads rankings and proposes stage moves (AIV-P2-028): what a candidate pays for never reaches it.
  assistant: ['billing', 'portfolio', 'ops'],
  // What a recruiter reads about candidates (AIV-P4-002): the People list, which the talent pool grows from, and the value page.
  candidates: ['billing', 'portfolio', 'ops'],
  insights: ['billing', 'portfolio', 'ops'],
};

/**
 * Modules that neither score nor rank, so the pairs above do not bind them (AIV-P2-069). A new module goes in one list or
 * the other, or boundaries.test.ts fails. `portfolio` is reserved: the name of the candidate Plus module not built yet.
 */
export const NOT_RANKING_MODULES = [
  'audit',
  'billing',
  'candidate-accounts',
  'files',
  'identity',
  'notifications',
  'ops',
  'support',
  'workspaces',
];

// AIV-P5-042 (ADR-023 point 7): the modules that score, rank or feed them (the keys above; add a module split out later
// there) never name the billing schema or its tables, so a direct query cannot get round the import rule, and never name
// a paid value, so no scoring or ranking function can take one as an argument.
const BILLING_TABLE =
  /\bbilling"?\."?[a-z_]+|pgSchema\(\s*['"]billing['"]|\b(?:plan_feature|workspace_subscription|subscription_addon|subscription_override|planFeature|workspaceSubscription|subscriptionAddon|subscriptionOverride|usage_meter|usage_item|usageMeter|usageItem|plus_member|plusMember)\b/;
// shortcut: a text check, both ways. A value renamed before it is passed in (`max` for a quota) slips past, which review
// catches; and it reads words, not meaning, so a module's own "entitlement" or "quota" (leave entitlement, say) is
// flagged: rename it, or narrow this pattern. Words these modules use for other things are not banned: "quotable",
// Azure's `insufficient_quota` error, an interview plan's `planId`, a `liveJobs` list.
const PAID_VALUE =
  /[Ee]ntitlement|(?<![Ii]nsufficient_?)[Qq]uota(?!tion|ble)|\b(?:FeatureKey|PlanFeatures|PlanFields|SubscriptionExtras|membersIncluded|PlusFeature|(?:is|has|on)Plus)\b/;
// The words left out of PAID_VALUE (a module's own `planId` or `liveJobs` list is fine) may still never be a numeric
// parameter: that is a plan or limit value handed to a function (ADR-023 point 7). `limit` alone is paging.
// shortcut: a parameter, or a property of its inline type, annotated with `number`; `planId` (an id, as an interview
// plan's is), a named type or an inferred type slips past.
const PAID_PARAMETER = /^(?:planLimit|membersIncluded|memberLimit|seatLimit|liveJobs|jobLimit)$/;
const takesPaidNumber = (file: string, text: string) => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const visit = (node: ts.Node, inParameter: boolean): boolean =>
    ((ts.isParameter(node) || (inParameter && ts.isPropertySignature(node))) &&
      PAID_PARAMETER.test(node.name.getText(source)) &&
      /\bnumber\b(?!\[)/.test(node.type?.getText(source) ?? '')) ||
    !!ts.forEachChild(node, (child) => visit(child, inParameter || ts.isParameter(node)) || undefined);
  return visit(source, false);
};
const RANKING_SOURCE = /\.(?:ts|tsx|mts|js|mjs|sql)$/;

/** Recruiter-side modules never import candidate-accounts, so none can tell a recruiter is also a candidate (ADR-009). */
export const RECRUITER_SIDE_MODULES = new Set([
  'workspaces',
  'candidates',
  'jobs',
  'intake',
  'evidence',
  'assessment',
  'interviews',
  'decisions',
  'assistant',
  'insights',
  'support',
]);

// shortcut: catches named imports of Db or createDb only, not `import * as` or a direct postgres/drizzle client; widen it
// if a module ever needs another way to reach the database.
const RAW_POOL_IMPORT = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]@credalent\/db(?:\/client)?['"]/g;
const CANDIDATE_SITE = /[/\\]src[/\\](?:app[/\\]\(candidate(?:-auth)?\)|features[/\\]candidate-[^/\\]+)[/\\]/;
// `@/…` or a relative path resolved to src/: the session readers (server/auth, server/workspace) and the recruiter shell.
const RECRUITER_SESSION =
  /^(?:next-auth|@auth\/)|(?:^@|[/\\]src)[/\\](?:server[/\\](?:auth|workspace)\b|features[/\\]shell(?:[/\\]|$))/;
// AIV-P3-007, ADR-009: the candidate account and session reach only the candidate site, its server readers
// (src/server/candidate*), and the roots that wire them (the proxy, instrumentation, the candidate Auth.js route).
const CANDIDATE_DATA = /^@credalent\/candidate-accounts(?:\/|$)|(?:^@|[/\\]src)[/\\]server[/\\]candidate[^/\\.]*/;
const CANDIDATE_DATA_READERS =
  /[/\\]src[/\\](?:app[/\\]\(candidate(?:-auth)?\)[/\\]|features[/\\]candidate-[^/\\]+[/\\]|server[/\\]candidate[^/\\]*$|app[/\\]api[/\\]candidate-auth[/\\]|proxy\.ts$|instrumentation\.ts$)/;
// AIV-P4-002: outside billing, one file reads a candidate's Free or Plus, on the candidate's own session: no other names
// the contract or queries the table. The rule above keeps recruiter code from importing that file.
// shortcut: a text check; a table name built from parts slips past, where row-level security still returns no row.
const CANDIDATE_PLAN =
  /\b(?:createBilling|BillingContract)\b|\bbilling"?\."?subscription\b|pgSchema\(\s*['"]billing['"]/;
const CANDIDATE_PLAN_READER = /[/\\]src[/\\]server[/\\]candidateBilling\.ts$/;
// AIV-P3-002: the public API reaches the jobs contract and the public reads, nothing else of the app or the modules.
const PUBLIC_API = /[/\\]src[/\\]app[/\\]api[/\\]public[/\\]/;
const PUBLIC_API_ALLOWED = new Set([
  '@credalent/jobs',
  '@/server/publicJobs',
  '@/server/publicEntry',
  '@/server/flags',
]);
// AIV-P2-094: the candidate site, its Auth.js endpoints, the public API and the candidate server actions answer 404
// while the recruiter pilot runs; each exported entry point calls candidateSite() (server/flags.ts).
const CANDIDATE_ENTRY_AREA =
  /[/\\]src[/\\](?:app[/\\](?:\(candidate(?:-auth)?\)|api[/\\]candidate-auth|api[/\\]public)[/\\]|features[/\\]candidate-[^/\\]+[/\\]services[/\\])/;
// shortcut: a text check per export (a commented-out call or `export { x as GET }` slips past), like the ops rule; parse
// the file if a candidate entry point is ever exported another way.
// First: before anything is awaited or redirected (AIV-P3-016), so a closed page never answers with an address. An earlier
// `return`, or input read without awaiting (`form.get`), is not caught here: the pilot specs and the actions' tests catch it.
const CANDIDATE_SITE_GUARD = /^(?:(?!\bawait\b|\b(?:r|permanentR)edirect\()[\s\S])*?\bcandidateSite\(\);/;
// Only the (candidate) layout's metadata returns the 404 title on `if (pilotMode())` instead: a throw there untitles the
// page. Anywhere else that form could guard nothing, so it does not count.
const CANDIDATE_LAYOUT = /[/\\]src[/\\]app[/\\]\(candidate\)[/\\]layout\.tsx$/;
const CANDIDATE_LAYOUT_GUARD = /\bcandidateSite\(\);|\bif \(pilotMode\(\)\) return\b/;
// Route handlers and the candidate actions are `export const X = publicEntry(…)`, so consts count as entry points too.
const EXPORTED_ENTRY = /\bexport\s+(?:(?:default\s+)?(?:async\s+)?function|const)\b/;
// AIV-P2-035 (ADR-012): the operator console's pages, layouts and route handlers, and its server action files.
const OPS_AREA = /[/\\]src[/\\](?:app[/\\]\(ops\)|features[/\\]ops(?:-[^/\\]+)?)[/\\]/;
// template and default render children like a layout; loading, error and not-found render no console data.
const ROUTE_FILE = /[/\\](?:page|layout|template|default|route)\.tsx?$/;
const USE_SERVER = /^\s*['"]use server['"]/;
// AIV-P2-199 (ADR-029 point 6): the call names the operator action the entry needs, as a literal.
const PLATFORM_OPERATOR_POLICY = /\bawait platformOperator\('[a-z_.]+'\)/;
// shortcut: sees `export [default] [async] function` only, not `export const x = async () =>`; widen it if the console
// ever exports an entry point that way.
const EXPORTED_FUNCTION = /\bexport\s+(?:default\s+)?(?:async\s+)?function\b/;
/** Every exported function of the file (each page, metadata, action or handler) awaits the policy; at least one. */
const everyExportChecked = (text: string, policy = PLATFORM_OPERATOR_POLICY, entry = EXPORTED_FUNCTION) => {
  const exported = text.split(entry).slice(1);
  return exported.length > 0 && exported.every((body) => policy.test(body));
};
// AIV-P2-036 (ADR-012 point 6): console code (the /ops area, features/ops*, server/ops*, modules/ops) reads platform
// metadata only through these modules' contracts, and never holds the pool; server/operator.ts wires the reads.
const OPS_READ_AREA = /[/\\]src[/\\](?:app[/\\]\(ops\)[/\\]|features[/\\]ops(?:-[^/\\]+)?[/\\]|server[/\\]ops[^/\\]*$)/;
const OPS_CONTRACTS = new Set(['workspaces', 'jobs', 'audit', 'billing', 'support', 'notifications']);
// AIV-P2-188: operator.ts holds the console's reads, the support facts among them, so it takes no candidate data.
// AIV-P5-083: the reads support may make of a workspace's setup; only server/operator.ts, which checks the grant.
const SUPPORT_READ = /\bsupport[A-Z]\w*AsSystem\b/;
const OPERATOR_NEVER =
  /^(?:@credalent\/|\.\/|@\/server\/)(?:candidates|candidate-accounts|candidateAccounts|evidence|intake)(?:\/.*)?$/;
// AIV-P1-404: the one exception, a named import of the deletion request queue, which returns opaque ids and times only.
// Anything else from candidates in operator.ts, an alias or a second name included, is still reported.
const DELETION_QUEUE_IMPORT =
  /\bimport\s*\{(?:\s*(?:type\s+)?(?:createDeletionQueue|DeletionQueue)\b\s*,?)+\s*\}\s*from\s*['"]@credalent\/candidates\/composition['"];?/g;
// AIV-P5-023: the other exception, a named import of the evidence module's work counts, which returns numbers only;
// and, AIV-P2-252, of its mapping runs, which returns opaque ids, versions and times only.
const BACKLOG_COUNTS_IMPORT =
  /\bimport\s*\{(?:\s*(?:createEvidenceBacklog|createMappingRunReads)\b\s*,?)+\s*\}\s*from\s*['"]@credalent\/evidence\/composition['"];?/g;
const RAW_DATABASE = /^(?:@credalent\/db(?:\/.*)?|drizzle-orm(?:\/.*)?|postgres|pg)$/;
// `@/server/…` or a relative path resolved to src/server/: of the app's server code (the pool, the full workspaces and
// jobs contracts), console code imports only operator.ts, which holds the policy and the metadata reads.
const APP_SERVER = /(?:^@|[/\\]src)[/\\]server[/\\]([^/\\]+?)(?:\.tsx?)?$/;
const SOURCE = /\.(?:ts|tsx|mts|js|mjs)$/;
// AIV-P2-037, AIV-P2-039 (ADR-012 points 7 and 9), AIV-P2-045, AIV-P2-046 and AIV-P2-059 (ADR-013 point 15), AIV-P5-039, AIV-P5-027: the contract methods that change a
// workspace, a platform setting, the feature master, a plan or the catalogue draft for an operator take no member context and check no role, so only
// server/operator.ts, behind platformOperator(), may call them.
const OPERATOR_ONLY_CALL =
  /\.(?:changeStatus|pausePublicListings|setApprovalRequired|setAlertLines|openDraft|publishDraft|discardDraft|saveDraftPack|saveDraftCompetency|saveDraftJobType|saveDraftHint|saveDraftRegion|saveDraftSkill|addSkillAlias|importCatalogue|previewCatalogueImport|rejectProposal|retireDraftEntry|requestEval|decideListing|decideAppeal|addFeature|editFeature|createPlan|editDraftPlan|putOnSale|setDefaultPlan|createWorkspaceSubscription|changePlan|endSubscription|extendTrial|grantComplimentaryPlus|takeRequest|assignRequest|getRequestAsTeam|listRequests|openCounts|todayFigures|workspaceFacts|createForCustomer|replyAsTeam|noteAsTeam|solveAsTeam|removeAnswer|listSavedAnswers|listProblems|getProblem|openProblem|groupRequest|answerProblem|fixProblem|requestsSince|saveMonth|setDecisionOn|askAccess|takeBackAccess|currentAccess|resendInvitation|takeBackInvitation|setPaused|setLastDay|handOver|heldBy|markDeletionRequest|approveDeletionRequest|closeDeletionRequest|rerunErasure|sendPrivacyRequest|closePrivacyRequest|workspaceNameTaken|helpToSignIn|listPeople|replaceOwner|ownerChangeFacts|givePlaces|previewPlaces|checkPlaces|addCountry|addRate|retireCountry)\(/;
const OPERATOR_SERVER = /[/\\]src[/\\]server[/\\]operator\.ts$/;
// AIV-P2-202, AIV-P2-203: the operator team's contracts hold writes that check no caller (`add`, `change`, `remove`) and
// the console's team changes, so an app builds them in two files only: server/operatorTeam.ts, which hands out the reads,
// the sign-in write and an invitation's two uses, and server/operator.ts, behind platformOperator(). Seeds and tests
// build them too; they are not apps. AIV-P2-204: a company's people (createCompanyPeople) check no caller either.
// `listPeople` is also a candidates contract method, which no app calls: an app that needs it renames one of the two.
const TEAM_BUILDER = /\b(?:createOperatorTeam|createTeamConsole|createCompanyPeople)\b/;
const TEAM_BUILDER_FILES = /[/\\]src[/\\]server[/\\](?:operator|operatorTeam)\.ts$/;
// AIV-P2-226, AIV-P2-227: the hand-written messages' console takes the second person's agreement as a hook it cannot
// tell from an empty one, and the approvals contract takes whoever its caller names. So an app builds the first only in
// server/operator.ts (behind `guarded`) and the second only in server/operatorTeam.ts, which hands it to operator.ts,
// and in the worker, which reads what waits for the operator emails.
const SECOND_PERSON_BUILDERS: [RegExp, RegExp][] = [
  [/\bcreateMessageConsole\b/, /[/\\]apps[/\\]web[/\\]src[/\\]server[/\\]operator\.ts$/],
  [
    /\bcreateApprovals\b/,
    /[/\\]apps[/\\](?:web[/\\]src[/\\]server[/\\]operatorTeam|backend[/\\]worker[/\\]src[/\\]main)\.ts$/,
  ],
  // The web app's handle on that contract: operatorTeam.ts makes it and only operator.ts, behind `platformOperator`
  // and with the rights each request needs, uses it.
  [/\bgetApprovals\b/, /[/\\]apps[/\\]web[/\\]src[/\\]server[/\\](?:operator|operatorTeam)\.ts$/],
];
const WORKER_MAIN = /[/\\]worker[/\\]src[/\\]main\.ts$/;
// AIV-P3-008: the candidate site's workspace context runs as a fixed recruiter-role actor with no member, so only the
// candidate site (its server wiring, features and pages) may get or build it.
const CANDIDATE_SITE_CONTEXT = /\b(?:createCandidateSite|getCandidateSite)\b/;
const CANDIDATE_SITE_CONTEXT_USERS =
  /[/\\]src[/\\](?:server[/\\]apply\.ts$|app[/\\]\(candidate(?:-auth)?\)[/\\]|features[/\\]candidate-[^/\\]+[/\\])/;
// AIV-P2-053 (ADR-012 point 8): the platform audit log is read only by console code (and server/operator.ts, which
// wires the console's reads).
const PLATFORM_AUDIT_READ = /\.(?:listPlatformEntries|listPlatformNews)\(/;
// AIV-P2-231: the worker's operator emails count the same news as the bell, without a note.
const PLATFORM_AUDIT_LOG = /\.listPlatformEntries\(/;
// AIV-P1-056: setJobOwner trusts the job id and the previous owner it is given, so only the jobs module, which passes
// the job it is saving, calls it.
const JOB_OWNER_CALL = /\.setJobOwner\(/;
// AIV-P1-297: assignInvitedOwner trusts the invitation it is given (its inviter becomes the audit actor), so only the
// accept action, which passes the invitation the workspaces module just accepted, calls it.
const INVITED_OWNER_CALL = /\.assignInvitedOwner\(/;
const INVITED_OWNER_CALLER = /apps[/\\]web[/\\]src[/\\]features[/\\]members[/\\]services[/\\]acceptInvitation\.ts$/;
// AIV-P2-044 (ADR-013 point 15): the catalogue is read from the database; its old code constants must not come back.
const CODE_CATALOGUE =
  /\b(?:JOB_TYPES|JOB_TYPE_CATALOGUE|JOB_TYPE_CATALOGUE_VERSION|DOMAIN_KEYS|DOMAIN_PACK_CATALOGUE_VERSION|listDomainPacks|getDomainPack)\b/;
// AIV-P2-060 (ADR-005 point 4): `app.user_id` opens member_own_read, a person's memberships in every workspace. A
// tripwire, not the guarantee: listOwnMemberships' own SQL refuses the setting while a workspace is open and clears it
// after its read; this rule flags anyone else naming the setting, or calling it or resolveActiveWorkspace outside
// composition.ts.
// AIV-P2-218: `app.join_domain` and workspacesOpenTo (infrastructure/join.ts) are the same kind of named read.
const USER_SETTING = /app\.(?:user_id|join_domain)/;
// AIV-P1-208: team notes are not evidence. What scores (modules/assessment) and the AI package never import the candidates
// contract that holds them; no file importing @credalent/ai calls a notes method (the worker's main wires both modules).
const AI_IMPORT = /['"]@credalent\/ai(?:\/[^'"]*)?['"]/;
const CANDIDATES_IMPORT = /['"]@credalent\/candidates(?:\/[^'"]*)?['"]/;
const NOTES_CALL = /\.(?:listNotes|addNote|deleteNote)\(/;
const RESOLVE_CALL = /\b(?:resolveActiveWorkspace|listOwnMemberships|workspacesOpenTo)\(/;
// AIV-P2-163: what a person is told about a hire beside the evidence is never a signal. Nothing that scores, ranks, maps
// evidence or calls the AI names one of these stores, its reads or its table; a file that calls @credalent/ai never
// reads them either. One entry per store, so the request form's question answers join here as one more pattern.
// An entry with `home` is a store that lives in one of those units: there only the `barred` files may not name it.
const FACTS_NOT_RANKING: { names: RegExp; home?: { unit: string; barred: RegExp } }[] = [
  // An application's practical facts (intake.practical_facts), and the candidate's own write of them (layer c).
  {
    names:
      /\b(?:get|list|set)PracticalFacts\b|practical_facts|\bpracticalFacts(?:Store|UseCases|Schema)?\b|\bStoredPracticalFacts\b|\bsalaryAgainstBand\b|\brecordCandidateFacts(?:AsSystem)?\b/,
  },
  // A request's question answers (evidence.request_question_answer, infrastructure/requestQuestionStore.ts). In the
  // evidence module only its mapping, readers, the ingest of an answered request and its AI callers (the request
  // drafting in requests.ts, search.ts) are barred: the portal, the store and the composition hold them.
  // `[Qq]uestionAnswers?` with no leading boundary also catches the contract's getQuestionAnswers and the portal view's
  // questionAnswers, the paths a reader outside the module would take.
  {
    names:
      /\brequestQuestionStore(?:For)?\b|\bRequestQuestionStore\b|[Qq]uestionAnswers?\b|\brequestQuestionAnswer\b|request_question_answer/,
    home: {
      unit: 'modules/evidence',
      barred:
        /^modules\/evidence\/src\/(?:application|domain|infrastructure)\/(?:mapping|mappingStore|documentRead|documentReadStore|documentIntelligence|linkRead|linkReadStore|linkFetch|cvParse|cvParseStore|repositoryRead|repositoryReadStore|portalSubmissions|portalSubmissionStore|requests|search)\.ts$/,
    },
  },
];
const FACTS_NOT_RANKING_UNITS = new Set(['modules/assessment', 'modules/assistant', 'modules/evidence', 'packages/ai']);
// AIV-P2-252 (AGENTS.md 1.5, 1.8): the AI ledger is the operator console's. Only the AI package's port, the workspaces
// module that stores it, the apps' composition roots and the operator console (AIV-P2-253) name it; nothing that assesses
// or ranks can read it.
const AI_LEDGER =
  /\baiCallDay\b|\bai_call_day\b|\bAiCallLedger\b|\bcreateAiCallLedger\b|\bAiLedger(?:Entry)?\b|\bAiCallEntry\b|\baddAiCalls\b|\bcreateAiCallReads\b|\bAiCallReads\b|\bAiCallUse\b|\breadAiCalls\b/;
const AI_LEDGER_FILE =
  /^(?:packages[/\\]ai[/\\]src[/\\](?:client|index)\.ts|modules[/\\]workspaces[/\\].*|apps[/\\]web[/\\]src[/\\]server[/\\](?:ai|operator)\.ts|apps[/\\]web[/\\]src[/\\](?:features[/\\]ops|app[/\\]\(ops\))[/\\].*|apps[/\\]backend[/\\]worker[/\\]src[/\\](?:main|reassess)\.ts)$/;
// A client built in an app that charges a workspace's budget; the catalogue eval's, on its own budget, is not one.
// shortcut: sees a budget written inside the call only; a budget held in a variable first passes. Parse the call when one is.
const AI_CLIENT_CALL = /\bcreateAiClient\(\{[\s\S]*?\}\)/g;
// AIV-P1-126: AI feedback never feeds a score or rank. In the assessment module (which owns the ranking and every
// assessment event) only its schema, its feedback files and the operators' quality read (AIV-P1-127) name the table; no other module can read
// another's tables (tables-boundary).
const AI_FEEDBACK = /\baiFeedback\b|assessment"?\."?ai_feedback\b/;
const FEEDBACK_FILE = /[/\\]src[/\\](?:infrastructure[/\\](?:schema|feedback|quality)|application[/\\]feedback)\.ts$/;
// AIV-P2-070: a calibration view is a person's judgement for tuning the rubric, never a signal. In the assessment module
// and the AI package only the assessment module's calibration files (calibration.ts and, for the suggested rubric
// change of AIV-P2-072, calibrationChange.ts), its schema, composition and contracts name the
// views table, their store, use cases, summary or the calibration files. A text check: composition handing the store to a
// ranking port under another name is caught by the "A view changes no score" integration test instead.
const CALIBRATION_VIEW =
  /\bcalibrationView\b|calibration_view\b|\bcalibrationStore\b|\bcalibrationFor\b|\bcalibrationUseCases\b|\bcalibrationSummary\b|\bCalibrationSummary\b|\bRecordedView\b|calibration(?:Change)?\.ts['"]/;
const CALIBRATION_FILE =
  /[/\\]modules[/\\]assessment[/\\]src[/\\](?:(?:domain|application|infrastructure)[/\\]calibration(?:Change)?(?:\.test)?|infrastructure[/\\](?:schema|erasure)|composition|contracts[/\\]index)\.ts$/;
// AIV-P1-199: the candidate's "I have read the guidelines" tick is a request, never a signal. Nothing that scores or ranks
// (modules/assessment, the AI package) names the interview page's link table, its tick or its wording version.
const GUIDELINES_TICK =
  /\bcandidateLinks?\b|candidate_links|\bguidelinesRead|guidelines_read|\bGUIDELINES_VERSION\b|\bguidelinesVersion\b|guidelines_version/;
// AIV-P2-140: archiving is tidying, never a signal: nothing that scores or ranks names a person's archive state.
const ARCHIVE_STATE = /\barchivedAt\b|archived_at|\barchiveReason\b|archive_reason|\bwasArchivedAt\b|was_archived_at/;
// AIV-P1-200: the candidate's consent answers (a transcript, live tasks, extra time) are a request, never a signal, so
// they are read only by the files listed here (an allow-list, not a deny-list: a new reader must be added by name, in a
// reviewed change). Anything else naming the table, its reads or their types is a violation. The bare type name
// "Consent" is also the candidate-account consent (AIV-P3-849), so that module alone may use that one word.
const CONSENT_ANSWERS =
  /\bcandidateConsents?\b|candidate_consents|\b(?:getConsent|listConsents|consentInForce)\b|\bCONSENT_VERSION\b|\bextraTime\b|extra_time|\bconsentAnswers\b|\btranscriptionWindow\b/;
const CONSENT_TYPE = /\bConsent(?:View|Answers)?\b/;
const CONSENT_SOURCE = /\.(?:ts|tsx|mts|js|mjs|sql)$/;
const CONSENT_READERS = [
  /^modules\/interviews\/src\/(?:domain\/(?:consent|transcript)|application\/(?:consent|candidateLinks|liveTasks|transcripts|teamsTranscripts)|contracts\/index|composition)\.ts$/,
  /^modules\/interviews\/src\/infrastructure\/(?:(?:consentRepository|transcriptRepository|schema)\.ts|migrations\/)/,
  /^apps\/web\/src\/features\/(?:interview-consent|interview-join)\//,
  /^apps\/web\/src\/features\/interviews\/(?:services\/loadInterviews|domain\/interviews)\.ts$/,
  /^apps\/web\/src\/features\/scorecard\/(?:services\/loadScorecard|domain\/scorecard)\.ts$/,
];
// AIV-P2-056: the live task's AI helper is the candidate's own tool, ADR-006 point 4's one named exception (a reply with
// no citations). Its trail table, its template and the client call are named only by the files listed here (an
// allow-list): the AI package that owns the call, the interviews module that stores the trail and shows it to the
// interviewer, the web app's wiring and the candidate's page. Nothing that scores or ranks reads the trail or calls the
// helper; the interviewer reads it in the interview note's evidence text, which the rating alone weighs.
const ASSIST_TRAIL = /\bliveTaskPrompt\b|live_task_prompt|\bassistLiveTask\b|liveTaskAssist/;
const ASSIST_READERS = [
  /^packages\/ai\/src\/(?:client|config|index|assist\.test)\.ts$/,
  /^packages\/ai\/src\/prompts\/interviews\.liveTaskAssist\.ts$/,
  /^packages\/ai\/evals\/(?:config|run)\.ts$/,
  /^modules\/interviews\/src\/(?:application\/liveTasks|contracts\/index|composition)\.ts$/,
  /^modules\/interviews\/src\/infrastructure\/(?:(?:liveTaskRepository|schema)\.ts|migrations\/)/,
  /^apps\/web\/src\/server\/(?:ai|interviews)\.ts$/,
];
// SAFETY: a comment that names the concept is not a reader.
const noComments = (text: string) => text.replace(/^\s*(?:\/\/|\/?\*).*$/gm, '');
const WORKSPACES_FILE = (file: string, name: string) =>
  new RegExp(
    `modules[/\\\\]workspaces[/\\\\]src[/\\\\]${name.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('/', '[/\\\\]')}\\.ts$`,
  ).test(file);
const SKIP = new Set(['node_modules', '.next', 'dist', 'coverage', '.turbo', 'fixtures', '.venv']);
const IMPORT =
  /(?:import|export)\s+(?:type\s+)?[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;

export function* walk(dir: string): Generator<string> {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith('.next')) continue; // .next and NEXT_DIST_DIR builds such as .next-e2e-*
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

const dirsIn = (dir: string) =>
  existsSync(dir) ? readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory()) : [];

/** apps/backend groups the back-end apps (ADR-015); its folders are apps too. */
const APP_GROUP = 'backend';

/** The unit a path belongs to, e.g. "modules/jobs", "packages/ui", "apps/web". */
function unitOf(root: string, path: string): string | undefined {
  const [top, name] = relative(root, path).split(sep);
  return top && name && ['apps', 'modules', 'packages'].includes(top) ? `${top}/${name}` : undefined;
}

/** For each module and package, the units its code imports, each with the first file that does (AIV-P4-002). */
function importGraph(root: string): Map<string, Map<string, string>> {
  const graph = new Map<string, Map<string, string>>();
  for (const top of ['modules', 'packages']) {
    for (const name of dirsIn(join(root, top))) {
      const targets = new Map<string, string>();
      for (const file of walk(join(root, top, name))) {
        if (!SOURCE.test(file) || /\.test\.tsx?$/.test(file)) continue;
        for (const match of readFileSync(file, 'utf8').matchAll(IMPORT)) {
          const target = /^@credalent\/([^/]+)/.exec(match[1] ?? match[2] ?? match[3] ?? '')?.[1];
          if (target && target !== name && !targets.has(target)) targets.set(target, relative(root, file));
        }
      }
      graph.set(name, targets);
    }
  }
  return graph;
}

/** The shortest import chain from `from` to `to` through at least one other unit, or undefined. */
function chainThrough(graph: Map<string, Map<string, string>>, from: string, to: string): string[] | undefined {
  const seen = new Set([from, to]);
  const queue = [[from]];
  for (const chain of queue) {
    for (const next of graph.get(chain.at(-1) ?? '')?.keys() ?? []) {
      if (next === to && chain.length > 1) return [...chain, to];
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push([...chain, next]);
    }
  }
  return undefined;
}

// AIV-P2-235: a value imported from a module by a domain file the browser reaches brings the module's whole contracts entry
// into the bundle. Reached: by value imports from a 'use client' file; a 'use server' file is only a reference there.
// shortcut: per file, not per name (a barrel reaches everything it re-exports), and only the app's own files (relative and
// `@/`) are followed; use the bundler's graph if either ever reports a file the browser never gets. The allow-list
// exempts a file, so a listed one can take another module unnoticed; list file and package if a script budget fails so.
const DOMAIN_FILE = /[/\\]src[/\\]features[/\\][^/\\]+[/\\]domain[/\\]/;

/** Whether the statements open with the directive (the prologue, after any comments). */
export function opensWith(statements: readonly ts.Statement[], directive: string): boolean {
  for (const s of statements) {
    if (!ts.isExpressionStatement(s) || !ts.isStringLiteral(s.expression)) return false;
    if (s.expression.text === directive) return true;
  }
  return false;
}

/**
 * What a file imports or re-exports as a value, `import()` included: everything but `import type` and `export type`. An
 * inline `import { type X }` counts: under `verbatimModuleSyntax` it stays as `import '…'`, and Next's build ships the
 * module (tried on a one-page app, 29 Dec 2026).
 */
function valueImports(source: ts.SourceFile): string[] {
  const specs: string[] = [];
  const visit = (node: ts.Node): void => {
    const spec =
      ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly
        ? node.moduleSpecifier
        : ts.isExportDeclaration(node) && !node.isTypeOnly
          ? node.moduleSpecifier
          : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
            ? node.arguments[0]
            : undefined;
    if (spec && ts.isStringLiteralLike(spec)) specs.push(spec.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return specs;
}

function clientDomainViolations(root: string, modules: Set<string>): Violation[] {
  const parsed = new Map<string, ts.SourceFile>();
  const parse = (file: string) => {
    let source = parsed.get(file);
    if (!source)
      parsed.set(file, (source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)));
    return source;
  };
  const resolveOwn = (from: string, spec: string) => {
    const path = spec.startsWith('@/')
      ? join(root, unitOf(root, from) ?? '', 'src', spec.slice(2))
      : spec.startsWith('.')
        ? resolve(dirname(from), spec)
        : undefined;
    return (
      path &&
      ['', '.ts', '.tsx', '/index.ts', '/index.tsx']
        .map((end) => path + end)
        .find((candidate) => SOURCE.test(candidate) && existsSync(candidate))
    );
  };

  // Each file once, with the first client file that reaches it; the list grows while it is read.
  const reached = new Map<string, string>();
  for (const file of walk(join(root, 'apps'))) {
    if (SOURCE.test(file) && opensWith(parse(file).statements, 'use client')) reached.set(file, file);
  }
  const violations: Violation[] = [];
  for (const [file, client] of reached) {
    const source = parse(file);
    if (opensWith(source.statements, 'use server')) continue;
    for (const spec of valueImports(source)) {
      const own = resolveOwn(file, spec);
      if (own && !reached.has(own)) reached.set(own, client);
      if (DOMAIN_FILE.test(file) && modules.has(/^@credalent\/([^/]+)/.exec(spec)?.[1] ?? ''))
        violations.push({
          rule: 'client-domain-type-only',
          file: relative(root, file),
          detail: `${spec}: reached by the browser from ${relative(root, client)}; use 'import type', or pass the value from the server (AIV-P2-235)`,
        });
    }
  }
  return violations;
}

export function findViolations(root: string): Violation[] {
  const modules = new Set(dirsIn(join(root, 'modules')));
  const apps = [
    ...dirsIn(join(root, 'apps')).filter((app) => app !== APP_GROUP),
    ...dirsIn(join(root, 'apps', APP_GROUP)).map((app) => `${APP_GROUP}/${app}`),
  ];
  const appPackages = new Set(
    apps.flatMap((app) => {
      const pkg = join(root, 'apps', app, 'package.json');
      return existsSync(pkg) ? [(JSON.parse(readFileSync(pkg, 'utf8')) as { name: string }).name] : [];
    }),
  );
  const violations: Violation[] = clientDomainViolations(root, modules);

  // AIV-P4-002: through another module or package is as good as directly; the direct import is reported with its file below.
  const graph = importGraph(root);
  for (const [name, forbidden] of Object.entries(FORBIDDEN_MODULE_IMPORTS)) {
    for (const target of forbidden) {
      const chain = chainThrough(graph, name, target);
      if (chain)
        violations.push({
          rule: 'paying-never-changes-ranking',
          file: graph.get(name)?.get(chain[1] ?? '') ?? '',
          detail: `${chain.join(' -> ')}: ${name} may not reach ${target} through another package (AGENTS.md 1.8)`,
        });
    }
  }

  for (const top of ['apps', 'modules', 'packages']) {
    for (const file of walk(join(root, top))) {
      const rel = relative(root, file);
      const unit = unitOf(root, file);
      if (!unit) continue;
      const [kind, name] = unit.split('/') as [string, string];

      if (
        kind === 'apps' &&
        /[/\\]src[/\\]features[/\\][^/\\]+[/\\]components[/\\]/.test(file) &&
        !file.endsWith('.tsx')
      ) {
        violations.push({
          rule: 'components-tsx-only',
          file: rel,
          detail: 'components/ holds .tsx only; move logic to domain/ (ADR-003)',
        });
      }
      if (
        kind === 'modules' &&
        name in FORBIDDEN_MODULE_IMPORTS &&
        RANKING_SOURCE.test(file) &&
        !/\.test\.tsx?$/.test(file)
      ) {
        const text = readFileSync(file, 'utf8');
        if (BILLING_TABLE.test(text))
          violations.push({
            rule: 'paying-never-changes-ranking',
            file: rel,
            detail: `${name} may not name the billing schema or its tables (AGENTS.md 1.8, ADR-023 point 7)`,
          });
        // SQL holds seeded catalogue prose ("deployments, quotas"), never a function's argument.
        if (!file.endsWith('.sql') && (PAID_VALUE.test(text) || takesPaidNumber(file, text)))
          violations.push({
            rule: 'paying-never-changes-ranking',
            file: rel,
            detail: `${name} may not take an entitlement, plan or quota value (AGENTS.md 1.8, ADR-023 point 7)`,
          });
      }
      if (
        unit !== 'modules/billing' &&
        RANKING_SOURCE.test(file) &&
        !CANDIDATE_PLAN_READER.test(file) &&
        !/\.test\.tsx?$/.test(file) &&
        CANDIDATE_PLAN.test(readFileSync(file, 'utf8'))
      )
        violations.push({
          rule: 'candidate-plan-candidate-only',
          file: rel,
          detail:
            "outside billing, a candidate's plan is read only by server/candidateBilling.ts, never by recruiter code or the worker (AGENTS.md 1.8)",
        });
      if (!SOURCE.test(file)) continue;

      if (kind === 'apps' && OPS_AREA.test(file) && !/\.test\.tsx?$/.test(file)) {
        const text = readFileSync(file, 'utf8');
        if ((ROUTE_FILE.test(file) || USE_SERVER.test(text)) && !everyExportChecked(text))
          violations.push({
            rule: 'ops-platform-operator-policy',
            file: rel,
            detail:
              "every exported /ops page, layout, metadata, route handler and server action awaits platformOperator('<action>'), naming the operator action it needs (ADR-012, ADR-029)",
          });
      }

      if (kind === 'apps' && CANDIDATE_ENTRY_AREA.test(file) && !/\.test\.tsx?$/.test(file)) {
        const text = readFileSync(file, 'utf8');
        if (
          (ROUTE_FILE.test(file) || USE_SERVER.test(text)) &&
          !everyExportChecked(
            text,
            CANDIDATE_LAYOUT.test(file) ? CANDIDATE_LAYOUT_GUARD : CANDIDATE_SITE_GUARD,
            EXPORTED_ENTRY,
          )
        )
          violations.push({
            rule: 'candidate-site-closed-in-pilot',
            file: rel,
            detail:
              'every exported candidate-site page, layout, metadata, route handler and server action calls candidateSite() first (AIV-P2-094)',
          });
      }

      if (
        kind === 'apps' &&
        !CANDIDATE_SITE_CONTEXT_USERS.test(file) &&
        !/\.test\.tsx?$/.test(file) &&
        CANDIDATE_SITE_CONTEXT.test(readFileSync(file, 'utf8'))
      )
        violations.push({
          rule: 'candidate-site-context-only',
          file: rel,
          detail:
            'createCandidateSite and getCandidateSite (a recruiter-role context with no member) are used only by the candidate site (AIV-P3-008)',
        });

      if (
        kind === 'apps' &&
        !/\.test\.tsx?$/.test(file) &&
        TEAM_BUILDER.test(readFileSync(file, 'utf8')) &&
        !TEAM_BUILDER_FILES.test(file)
      )
        violations.push({
          rule: 'operator-team-built-in-server',
          file: rel,
          detail:
            "an app builds the operator team's contracts (createOperatorTeam, createTeamConsole, createCompanyPeople) only in server/operatorTeam.ts and server/operator.ts: their writes check no caller (ADR-029)",
        });

      if (
        kind === 'apps' &&
        !/\.test\.tsx?$/.test(file) &&
        SECOND_PERSON_BUILDERS.some(([builder, files]) => builder.test(readFileSync(file, 'utf8')) && !files.test(file))
      )
        violations.push({
          rule: 'second-person-built-in-server',
          file: rel,
          detail:
            'an app builds the message console (createMessageConsole) only in server/operator.ts and the approvals contract (createApprovals) only in server/operatorTeam.ts and the worker, and only server/operator.ts uses the web handle on it (getApprovals): nothing else may hand a message its agreement, or decide a request (ADR-029 point 8)',
        });

      if (
        kind === 'apps' &&
        !OPERATOR_SERVER.test(file) &&
        !/\.test\.tsx?$/.test(file) &&
        OPERATOR_ONLY_CALL.test(readFileSync(file, 'utf8'))
      )
        violations.push({
          rule: 'operator-only-writes',
          file: rel,
          detail:
            'changeStatus, pausePublicListings, setApprovalRequired, setAlertLines, the catalogue draft writes, requestEval, publishDraft, discardDraft, decideListing, decideAppeal, the subscription writes (changePlan and endSubscription among them), the countries and VAT writes, extendTrial, the support console writes and the changes to the operator team (resendInvitation, takeBackInvitation, setPaused, setLastDay, handOver, heldBy) and a company’s people (listPeople, helpToSignIn and its resendInvitation) are called only from server/operator.ts (ADR-012, ADR-013, ADR-029)',
        });

      if (
        !(kind === 'apps' && (OPS_READ_AREA.test(file) || OPERATOR_SERVER.test(file))) &&
        unit !== 'modules/ops' &&
        !/\.test\.tsx?$/.test(file) &&
        (WORKER_MAIN.test(file) ? PLATFORM_AUDIT_LOG : PLATFORM_AUDIT_READ).test(readFileSync(file, 'utf8'))
      )
        violations.push({
          rule: 'platform-audit-read-console-only',
          file: rel,
          detail:
            'listPlatformEntries and listPlatformNews are called only from app/(ops), features/ops*, server/ops*, server/operator.ts or modules/ops, and listPlatformNews from the worker for the operator emails (ADR-012)',
        });

      if (
        unit !== 'modules/jobs' &&
        !INVITED_OWNER_CALLER.test(file) &&
        !/\.test\.tsx?$/.test(file) &&
        INVITED_OWNER_CALL.test(readFileSync(file, 'utf8'))
      )
        violations.push({
          rule: 'invited-owner-from-accept',
          file: rel,
          detail:
            'assignInvitedOwner is called only by the accept action, for the invitation just accepted (AIV-P1-297)',
        });

      if (
        unit !== 'modules/jobs' &&
        unit !== 'modules/workspaces' &&
        !/\.test\.tsx?$/.test(file) &&
        JOB_OWNER_CALL.test(readFileSync(file, 'utf8'))
      )
        violations.push({
          rule: 'job-owner-from-jobs',
          file: rel,
          detail: 'setJobOwner is called only by the jobs module, for the job it is saving (AIV-P1-056)',
        });

      if (!/\.test\.tsx?$/.test(file)) {
        const text = readFileSync(file, 'utf8');
        const repository =
          WORKSPACES_FILE(file, 'infrastructure/repository') || WORKSPACES_FILE(file, 'infrastructure/join');
        if (
          (USER_SETTING.test(text) && !repository && !WORKSPACES_FILE(file, 'infrastructure/schema')) ||
          (RESOLVE_CALL.test(text) && !repository && !WORKSPACES_FILE(file, 'composition'))
        )
          violations.push({
            rule: 'own-membership-read',
            file: rel,
            detail:
              'app.user_id is set only by listOwnMemberships and app.join_domain only by workspacesOpenTo, which (with resolveActiveWorkspace) only composition.ts calls, each in its own transaction (ADR-005 point 4)',
          });
        if (AI_LEDGER.test(text) && !AI_LEDGER_FILE.test(rel))
          violations.push({
            rule: 'ai-ledger-not-ranking',
            file: rel,
            detail:
              'the AI ledger is named only by @credalent/ai, the workspaces module, the apps that wire it and server/operator.ts; nothing that assesses or ranks reads it (AIV-P2-252)',
          });
        if (kind === 'apps')
          for (const [call] of text.matchAll(AI_CLIENT_CALL))
            if (call.includes('createAiTokenBudget(') && !call.includes('createAiCallLedger('))
              violations.push({
                rule: 'ai-client-ledger',
                file: rel,
                detail:
                  "an AI client on a workspace's budget passes the ledger too: ledger: createAiCallLedger(db) (AIV-P2-252)",
              });
        if (unit === 'modules/assessment' && !FEEDBACK_FILE.test(file) && AI_FEEDBACK.test(text))
          violations.push({
            rule: 'feedback-not-ranking',
            file: rel,
            detail:
              'only the feedback files and the quality read of the assessment module read AI feedback; nothing that scores or ranks does (AIV-P1-126)',
          });
        if (
          (unit === 'modules/assessment' || unit === 'packages/ai') &&
          !CALIBRATION_FILE.test(file) &&
          CALIBRATION_VIEW.test(text)
        )
          violations.push({
            rule: 'calibration-not-ranking',
            file: rel,
            detail:
              "only the assessment module's calibration files (calibration.ts, and calibrationChange.ts for the suggested rubric change), schema, erasure (which deletes a person's, AIV-P1-406), composition and contracts name calibration views, their store or their summary; nothing that scores or ranks reads them (AIV-P2-070, AIV-P2-072)",
          });
        if ((unit === 'modules/assessment' || unit === 'packages/ai') && GUIDELINES_TICK.test(text))
          violations.push({
            rule: 'guidelines-not-assessed',
            file: rel,
            detail: 'assessment, ranking and the AI package never read the candidate guidelines tick (AIV-P1-199)',
          });
        if ((unit === 'modules/assessment' || unit === 'packages/ai') && ARCHIVE_STATE.test(text))
          violations.push({
            rule: 'archive-not-ranking',
            file: rel,
            detail: 'assessment, ranking and the AI package never read whether a person is archived (AIV-P2-140)',
          });
        if (
          CONSENT_SOURCE.test(file) &&
          !ASSIST_READERS.some((reader) => reader.test(rel.split(sep).join('/'))) &&
          ASSIST_TRAIL.test(noComments(text))
        )
          violations.push({
            rule: 'assistant-trail-not-ranking',
            file: rel,
            detail:
              "only the AI package's client, the interviews module's live task files and the web app's wiring name the AI helper's trail or template; nothing that scores or ranks reads them (AIV-P2-056)",
          });
        if (
          CONSENT_SOURCE.test(file) &&
          !CONSENT_READERS.some((reader) => reader.test(rel.split(sep).join('/'))) &&
          (CONSENT_ANSWERS.test(noComments(text)) ||
            (!rel.split(sep).join('/').startsWith('modules/candidate-accounts/') &&
              CONSENT_TYPE.test(noComments(text))))
        )
          violations.push({
            rule: 'consent-not-assessed',
            file: rel,
            detail:
              'only the interviews module, the interview-consent, interview-join, interviews and scorecard features read the candidate consent answers; nothing that scores, ranks or decides does (AIV-P1-200)',
          });
        if (
          ((unit === 'modules/assessment' || unit === 'packages/ai') &&
            (CANDIDATES_IMPORT.test(text) || NOTES_CALL.test(text))) ||
          (AI_IMPORT.test(text) && NOTES_CALL.test(text))
        )
          violations.push({
            rule: 'notes-not-evidence',
            file: rel,
            detail:
              'the assessment module and AI callers never import the candidates contract or read team notes (AIV-P1-208)',
          });
        const slashed = rel.split(sep).join('/');
        const namesFacts = FACTS_NOT_RANKING.some(
          ({ names, home }) =>
            names.test(noComments(text)) && !(home && unit === home.unit && !home.barred.test(slashed)),
        );
        if (namesFacts && (FACTS_NOT_RANKING_UNITS.has(unit) || AI_IMPORT.test(text)))
          violations.push({
            rule: 'facts-not-ranking',
            file: rel,
            detail:
              "assessment, the assistant, evidence's mapping and readers, the AI package and AI callers never read practical facts or request question answers (AIV-P2-163)",
          });
      }

      if (CODE_CATALOGUE.test(readFileSync(file, 'utf8')))
        violations.push({
          rule: 'no-code-catalogue',
          file: rel,
          detail: 'job types and domain packs come from the published catalogue in the database (ADR-013 point 15)',
        });

      // AIV-P0-010: module code takes the workspace-scoped `tx` from the request context; only composition holds the pool.
      if (kind === 'modules' && !/[/\\]src[/\\]composition\.ts$/.test(file)) {
        for (const [, names = ''] of readFileSync(file, 'utf8').matchAll(RAW_POOL_IMPORT)) {
          if (names.split(',').some((n) => /^\s*(?:type\s+)?(?:Db|createDb)\b/.test(n)))
            violations.push({
              rule: 'scoped-tx-only',
              file: rel,
              detail: 'module code takes the scoped tx, never the raw pool (Db); only composition.ts holds it',
            });
        }
      }

      if (kind === 'apps' && !OPERATOR_SERVER.test(file) && !/\.test\.tsx?$/.test(file)) {
        if (SUPPORT_READ.test(readFileSync(file, 'utf8')))
          violations.push({
            rule: 'support-reads-operator-only',
            file: rel,
            detail: 'a support read is called only from server/operator.ts, under the grant (ADR-030)',
          });
      }

      const opsCode =
        ((kind === 'apps' && OPS_READ_AREA.test(file)) || unit === 'modules/ops') && !/\.test\.tsx?$/.test(file);

      const text = readFileSync(file, 'utf8');
      const imports = OPERATOR_SERVER.test(file)
        ? text.replace(DELETION_QUEUE_IMPORT, '').replace(BACKLOG_COUNTS_IMPORT, '')
        : text;
      for (const match of imports.matchAll(IMPORT)) {
        const spec = match[1] ?? match[2] ?? match[3] ?? '';
        const add = (rule: string, detail: string) =>
          violations.push({ rule, file: rel, detail: `${spec}: ${detail}` });

        const scoped = /^@credalent\/([^/]+)(?:\/(.+))?$/.exec(spec);
        if (scoped) {
          const [, target = '', subpath] = scoped;
          if (modules.has(target) && target !== name) {
            if (subpath === 'composition' && kind !== 'apps')
              add('composition-apps-only', "only apps import a module's composition (ADR-002)");
            else if (subpath && subpath !== 'composition')
              add('module-contracts-only', 'import a module only as @credalent/<m> (ADR-002)');
            if (kind === 'modules' && FORBIDDEN_MODULE_IMPORTS[name]?.includes(target))
              add('paying-never-changes-ranking', `${name} may not import ${target} (AGENTS.md 1.8)`);
            if (kind === 'modules' && target === 'candidate-accounts' && RECRUITER_SIDE_MODULES.has(name))
              add('recruiter-side-no-candidate-accounts', `${name} may not import candidate-accounts (ADR-009)`);
          }
          if (kind === 'modules' && (target === 'ui' || target === 'tokens'))
            add('module-no-ui', 'modules hold no UI (AGENTS.md 9.4)');
        }
        if (opsCode) {
          const resolved = spec.startsWith('.') ? resolve(dirname(file), spec) : spec;
          const target = scoped?.[1] ?? '';
          if (
            (modules.has(target) && target !== 'ops' && (!OPS_CONTRACTS.has(target) || scoped?.[2])) ||
            (kind === 'apps' &&
              (RAW_DATABASE.test(resolved) || (APP_SERVER.exec(resolved)?.[1] ?? 'operator') !== 'operator'))
          )
            add(
              'ops-metadata-contracts-only',
              'console code imports only the workspaces, jobs and audit contracts and server/operator, never the pool (ADR-012)',
            );
        }
        if (kind === 'apps' && OPERATOR_SERVER.test(file) && OPERATOR_NEVER.test(spec))
          add('ops-metadata-contracts-only', 'server/operator.ts reads no candidate data (ADR-012)');
        // ADR-009: the candidate site reads only its own session, never the recruiter one or the recruiter shell.
        if (
          kind === 'apps' &&
          CANDIDATE_SITE.test(file) &&
          RECRUITER_SESSION.test(spec.startsWith('.') ? resolve(dirname(file), spec) : spec)
        )
          add('candidate-site-no-recruiter-session', 'the candidate site never reads the recruiter session (ADR-009)');
        if (
          kind === 'apps' &&
          /[/\\]src[/\\]/.test(file) &&
          !CANDIDATE_DATA_READERS.test(file) &&
          CANDIDATE_DATA.test(spec.startsWith('.') ? resolve(dirname(file), spec) : spec)
        )
          add(
            'recruiter-app-no-candidate-data',
            'only the candidate site reads candidate accounts and sessions (ADR-009)',
          );
        if (
          kind === 'apps' &&
          PUBLIC_API.test(file) &&
          !/\.test\.tsx?$/.test(file) &&
          (spec.startsWith('.') || /^@(?:credalent\/|\/)/.test(spec)) &&
          !PUBLIC_API_ALLOWED.has(spec)
        )
          add(
            'public-api-jobs-only',
            'the public API imports only @credalent/jobs and @/server/publicJobs (AIV-P3-002)',
          );
        if (unit !== 'packages/ai' && (spec === 'ai' || spec.startsWith('ai/') || spec.startsWith('@ai-sdk/')))
          add('ai-sdk-only-in-packages-ai', 'call a model through @credalent/ai only (ADR-006)');
        if (kind === 'packages' && appPackages.has(spec.split('/')[0] ?? ''))
          add('package-imports-app', 'no package imports an app (AGENTS.md 9.4)');

        if (spec.startsWith('.')) {
          const target = resolve(dirname(file), spec);
          const targetUnit = unitOf(root, target);
          if (targetUnit !== unit) {
            add(
              kind === 'packages' && targetUnit?.startsWith('apps/') ? 'package-imports-app' : 'relative-crosses-unit',
              `relative import leaves ${unit} (ADR-002)`,
            );
          }
        }
      }
    }
  }
  return violations;
}
