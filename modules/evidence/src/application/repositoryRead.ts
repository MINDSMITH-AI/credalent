import type { AskableSkill } from '../domain/request.ts';
import { readOrKeep, type HoldPorts } from './keptReads.ts';
import { detectUnusualContent } from '@credalent/ai';
import type { Tx } from '@credalent/db';
import type { Steps } from '@credalent/db/consumer';
import { log } from '@credalent/observability';
import type { JobResource, WorkspaceContext } from '@credalent/workspaces';
import { EvidenceError, type EvidenceItem, type EvidenceSource, type Strength } from '../domain/evidence.ts';
import {
  AUTHORSHIP_LIMIT,
  authorshipCheckOf,
  authorshipExcerpt,
  authorshipShare,
  classifyAuthorship,
  COMMIT_LIST_CAP,
  commitIdentityOf,
  detectTestsAndCi,
  GENERATED_CHECK_CAP,
  heldByLoginCap,
  measuredLogin,
  provenLogin,
  isAuthoredBy,
  isGeneratedOnly,
  isGitHubLogin,
  isSelfMerged,
  loginToMeasure,
  itemStrength,
  mergedPullRequestExcerpt,
  mergedPullRequestLimit,
  NO_LOGIN_LIMIT,
  normaliseLogin,
  parseRepositoryUrl,
  strengthCapOf,
  README_LIMIT,
  TEST_FILE_LIMIT,
  canClaimReadme,
  testFileExcerpt,
  type OwnedRepository,
  type RepositoryVia,
  type AuthorshipClass,
  type Commit,
  type CommitIdentity,
  type MergedPullRequest,
  isStale,
  type RepositoryReadStatus,
  type AuthorshipCheck,
} from '../domain/repository.ts';
import {
  gradeTargets,
  COVERAGE_GAPS,
  type Citation,
  type Coverage,
  type CoverageGap,
  fileSignals,
  type GradeReason,
  isIgnoredPath,
  codeCredits,
  pathSignals,
  selectFiles,
  selectTestPlan,
  SKILL_SIGNALS_VERSION,
  type SkillGrade,
  type SkillSignal,
  targetSkills,
  fileRole,
} from '../domain/skill-signals/classify.ts';
import { AUTHORSHIP_COMMITS, ownFiles, selectCode, type CodeSelection } from '../domain/code-selection.ts';
import { LINK_LABEL, MAX_LINK_LENGTH } from '../domain/link.ts';
import { queueCvParse, type CvPorts } from './cvParse.ts';
import type { Ports } from './evidence.ts';
import { candidateAccess } from './reach.ts';
import { queueLinkRead, type LinkPorts } from './linkRead.ts';

/** GitHub answered "rate limit reached"; the job is rescheduled for `resetAt` (x-ratelimit-reset). */
export class GitHubRateLimited extends Error {
  readonly resetAt: Date;
  constructor(resetAt: Date) {
    super('GitHub rate limit reached');
    this.name = 'GitHubRateLimited';
    this.resetAt = resetAt;
  }
}

/**
 * GitHub refused the reader app's installation token (HTTP 401 or 404: app deleted, installation removed or key
 * revoked; AIV-P1-259). Not the candidate's repository, so never `not_accessible`; the read stays pending and is
 * rescheduled. Carries the status only, never a path, login or repository (AGENTS.md 1.2).
 */
export class GitHubAppUnavailable extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`GitHub reader app unavailable (HTTP ${status})`);
    this.name = 'GitHubAppUnavailable';
    this.status = status;
  }
}

export type GitHubRepository = { fork: boolean; private: boolean; defaultBranch: string; pushedAt: Date | null };

/** The public GitHub REST API, every answer zod-checked by the adapter. Throws GitHubRateLimited or GitHubAppUnavailable. */
export type GitHubPort = {
  /** Null when GitHub answers 404 (private, missing or renamed away). */
  repository(owner: string, name: string): Promise<GitHubRepository | null>;
  languages(owner: string, name: string): Promise<Record<string, number>>;
  /** Every file on `ref` with its size in bytes, and whether GitHub truncated the listing; no file contents. */
  tree(
    owner: string,
    name: string,
    ref: string,
  ): Promise<{ entries: { path: string; size?: number | undefined }[]; truncated: boolean }>;
  /** One file's text on `ref`, or null when it is gone or is not a file (a symlink, a submodule). */
  fileText(owner: string, name: string, path: string, ref: string): Promise<string | null>;
  /** The newest commits on the default branch, newest first, at most `limit`. */
  commits(owner: string, name: string, limit: number): Promise<{ commits: Commit[]; truncated: boolean }>;
  changedPaths(owner: string, name: string, sha: string): Promise<string[]>;
  /** Pull requests `login` authored that were merged, from search (`author:<login> is:pr is:merged`). */
  mergedPullRequests(login: string): Promise<{ owner: string; name: string; number: number }[]>;
  pullRequest(owner: string, name: string, number: number): Promise<{ mergedAt: Date; mergedBy: string | null } | null>;
  /** The paths a pull request changed, never their contents: the first 100 (AIV-P1-192). */
  pullRequestFiles(owner: string, name: string, number: number): Promise<string[]>;
  /** The account's type (`User`, `Organization`), or null when GitHub answers 404 (AIV-P1-112). */
  user(login: string): Promise<{ type: string } | null>;
  /** The user's first page of own repositories, newest push first, as GitHub lists them; empty on 404. */
  ownedRepositories(login: string): Promise<OwnedRepository[]>;
};

/** A repository read: what to match commits to, and what was measured. Measured fields are null until read. */
export type RepositoryRead = {
  workspaceId: string;
  sourceId: string;
  candidateId: string;
  /** `https://github.com/<owner>/<repo>`, lower case: one read per candidate and repository (unique index). */
  url: string;
  /** Null when the candidate supplied none: commits then match by their emails only. */
  githubLogin: string | null;
  loginMatched: boolean;
  emails: string[];
  /** Set when a GitHub profile in a CV led to the read, which never changes its authorship rules. */
  via: RepositoryVia | null;
  status: RepositoryReadStatus;
  totalCommits: number | null;
  authoredCommits: number | null;
  generatedOnlyCommits: number | null;
  generatedChecked: number | null;
  commitsTruncated: boolean | null;
  languages: Record<string, number> | null;
  pushedAt: Date | null;
  hasTests: boolean | null;
  hasCi: boolean | null;
  /** Files in the listing outside ignored paths (AIV-P1-072); null until read. */
  filesInspected: number | null;
  /** Why the skill-signal scan did not cover the whole listing; null when it did, or until read. */
  coverageGap: CoverageGap | null;
  /** The classifier version that found the stored signals (AIV-P1-182). */
  skillSignalsVersion: number;
  /** The candidate's own files chosen to read, at which commit (AIV-P1-193); null until read, or with nothing to choose for. */
  codeSelection: CodeSelection | null;
};

/** A source's stored grade for one target skill of one rubric version (AIV-P1-072). */
export type SkillGradeRow = {
  competencyId: string;
  skill: string;
  grade: SkillGrade;
  reason: GradeReason;
  citations: Citation[];
};

/** The recruiter copy keys are `evidence.skillGrade.*`; NO_EVIDENCE and UNABLE_TO_VERIFY are never negative signals. */
export type SkillGradeView = SkillGradeRow & {
  repositorySourceId: string;
  filesInspected: number;
  citations: (Citation & { repositorySourceId: string })[];
};

export type MergedPullRequestRow = MergedPullRequest & {
  workspaceId: string;
  itemId: string;
  candidateId: string;
  selfMerged: boolean;
  authorLogin: string | null;
};

/** Over one workspace-scoped transaction; every method filters by `workspaceId`. */
export type RepositoryReadStore = {
  /**
   * Inserts `source` and its pending `read`, unless the candidate already has a read of `read.url` (a concurrent one
   * included): then neither is kept and that read's source id is returned.
   */
  insertOrGet(source: EvidenceSource, read: RepositoryRead): Promise<string | null>;
  find(workspaceId: string, sourceId: string): Promise<{ read: RepositoryRead; source: EvidenceSource } | null>;
  /** Every repository read of the listed candidates, pending ones included, with its source label, oldest first. */
  listForCandidates(
    workspaceId: string,
    candidateIds: readonly string[],
  ): Promise<{ read: RepositoryRead; source: EvidenceSource }[]>;
  /** The candidate's repository reads that are no longer pending, with their sources, locked for this transaction. */
  lockForCandidate(
    workspaceId: string,
    candidateId: string,
  ): Promise<{ read: RepositoryRead; source: EvidenceSource }[]>;
  /**
   * Stores the outcome and its skill signals (replacing earlier ones) and marks the source checked at `checkedAt` by
   * `checkMethod`, only while the read still has status `from`; false when another delivery changed it first.
   */
  finish(
    read: RepositoryRead,
    checkedAt: Date,
    checkMethod: string | null,
    from: RepositoryReadStatus,
    signals: SkillSignal[],
    /** A proven login the commits matched, to keep on a read that had none. */
    matchedLogin?: string,
  ): Promise<boolean>;
  /** Names the author of the candidate's pull requests (`owner/name#12`) stored with none; how many it named. */
  claimPullRequests(workspaceId: string, candidateId: string, login: string, keys: readonly string[]): Promise<number>;
  /** Marks a still pending read as waiting on the unavailable reader app (AIV-P1-259); `finish` clears it. */
  markReaderAppUnavailable(workspaceId: string, sourceId: string): Promise<void>;
  /** The candidate's pending reads waiting on the unavailable reader app: source id and repository URL. */
  listReaderAppUnavailable(workspaceId: string, candidateId: string): Promise<{ sourceId: string; url: string }[]>;
  /** Every repository read of the candidate, by URL, with its status (AIV-P1-469). */
  listForCandidate(
    workspaceId: string,
    candidateId: string,
  ): Promise<{ sourceId: string; url: string; status: RepositoryReadStatus }[]>;
  /** Replaces the skill signals and coverage of a read whose file reads were cut short by the rate limit. */
  saveSkillSignals(read: RepositoryRead, signals: SkillSignal[]): Promise<void>;
  /** Each of the candidate's read sources (not pending) with its coverage, stored skill signals and their version. */
  skillInputs(
    workspaceId: string,
    candidateId: string,
  ): Promise<{ sourceId: string; coverage: Coverage; signals: SkillSignal[]; signalsVersion: number }[]>;
  /** The candidates with a read repository whose signals an older classifier version found (AIV-P1-182). */
  outdatedCandidates(workspaceId: string): Promise<string[]>;
  /** Replaces the source's grades for the rubric version. */
  replaceGrades(workspaceId: string, sourceId: string, rubricVersionId: string, grades: SkillGradeRow[]): Promise<void>;
  listGrades(workspaceId: string, candidateId: string, rubricVersionId: string): Promise<SkillGradeView[]>;
  /** Inserts `source` (unless null), then its items and merged pull requests. */
  insertItems(
    source: EvidenceSource | null,
    items: EvidenceItem[],
    pulls: MergedPullRequestRow[],
    notes?: import('../domain/cv.ts').SourceNote[],
  ): Promise<void>;
  /** "owner/name#12" for every merged pull request already recorded for the candidate. */
  knownPullRequests(workspaceId: string, candidateId: string): Promise<Set<string>>;
  /** Newest first. */
  proofs(
    workspaceId: string,
    candidateIds: readonly string[],
  ): Promise<{ candidateId: string; login: string; provenAt: Date }[]>;
  /** Her own GitHub logins (lower case: supplied, or her CV profile's) and each merged pull request with its source. */
  pullRequestOrigins(
    workspaceId: string,
    candidateId: string,
  ): Promise<{
    logins: string[];
    proofs: { login: string }[];
    pulls: {
      sourceId: string;
      authorLogin: string | null;
      repository: string;
      mergedBy: string | null;
      selfMerged: boolean;
    }[];
  }>;
};

export type RepositoryPorts = Pick<Ports, 'publishRecorded' | 'authorize' | 'candidateJob' | 'newId' | 'now'> & {
  readStoreFor(tx: Tx): RepositoryReadStore;
  /** Writes `RepositoryReadRequested.v1` to the outbox in `tx`. */
  publishReadRequested(tx: Tx, source: EvidenceSource): Promise<void>;
  /** Writes `RepositoryRefreshRequested.v1` to the outbox in `tx`; without a `dedupeKey` every request is its own. */
  publishRefreshRequested(
    tx: Tx,
    request: { workspaceId: string; candidateId: string; jobId: string; at: Date; dedupeKey?: string },
  ): Promise<void>;
};

export type RequestRepositoryReadInput = {
  candidateId: string;
  /** https://github.com/<owner>/<repository>; only public repositories are read. */
  url: string;
  /** Only the login the candidate supplied, never one derived from a name, an email or the repository owner. */
  githubLogin: string | null;
  /** Emails the candidate verified with us, zod-checked by the caller; commits by these count as theirs. */
  emails: string[];
  synthetic: boolean;
  via?: RepositoryVia;
};

export type RepositoryReadView = Omit<RepositoryRead, 'githubLogin' | 'emails' | 'url'> & {
  /** Null unless read: nothing is scored from a fork or an inaccessible repository. */
  share: { numerator: number; denominator: number } | null;
  authorship: AuthorshipClass | null;
  strengthCap: Strength | null;
};

/** One repository of a job's candidate with its authorship outcome: no commit message, file, login or email (AGENTS.md 1.9). */
export type AuthorshipCheckView = {
  candidateId: string;
  sourceId: string;
  /** The repository's name as the read stored it (the source label). */
  repository: string;
  check: AuthorshipCheck;
  provenAt?: Date;
  loginCapped?: boolean;
  proofDiffers?: boolean;
  /** The files read for competencies with code anchors (AIV-P1-193): paths of the candidate's repository, never content. */
  codeSelection?: CodeSelection;
};

const CHECK_METHOD = 'Commit history';
export const PULL_REQUEST_CHECK_METHOD = 'Merged pull request';

/** The measured authorship of a read repository; null unless read. */
export function authorshipOf(read: RepositoryRead) {
  const { totalCommits, authoredCommits, generatedOnlyCommits, generatedChecked, commitsTruncated } = read;
  if (read.status !== 'read' || totalCommits === null || authoredCommits === null) return null;
  return {
    totalCommits,
    authoredCommits,
    generatedOnlyCommits: generatedOnlyCommits ?? 0,
    generatedChecked: generatedChecked ?? 0,
    truncated: commitsTruncated ?? false,
  };
}

/**
 * Stores a pending repository source and queues its read (`RepositoryReadRequested.v1`), once per candidate and
 * normalised URL: a second request returns the first read's source id and queues nothing. No authorisation here:
 * `requestRepositoryRead` authorises a person; the system callers (the `ApplicationReceived.v1` handler, CV parsing
 * AIV-P1-025) run in the workspace of their envelope.
 */
export async function queueRepositoryRead(
  ports: Pick<RepositoryPorts, 'readStoreFor' | 'publishReadRequested' | 'newId' | 'now'>,
  tx: Tx,
  workspaceId: string,
  input: RequestRepositoryReadInput,
): Promise<{ sourceId: string; queued: boolean }> {
  const repo = parseRepositoryUrl(input.url);
  if (!repo) throw new EvidenceError('repository_url');
  const githubLogin = input.githubLogin === null ? null : normaliseLogin(input.githubLogin);
  if (githubLogin !== null && !isGitHubLogin(githubLogin)) throw new EvidenceError('github_login');
  const at = ports.now();
  const url = `https://github.com/${repo.owner}/${repo.name}`;
  const source: EvidenceSource = {
    id: ports.newId(),
    workspaceId,
    candidateId: input.candidateId,
    kind: 'repository',
    label: repo.name,
    url,
    blobFileId: null,
    capturedAt: at,
    checkedAt: null,
    checkMethod: null,
    synthetic: input.synthetic,
    createdAt: at,
    textFingerprint: null,
  };
  const existing = await ports.readStoreFor(tx).insertOrGet(source, {
    workspaceId,
    sourceId: source.id,
    candidateId: input.candidateId,
    url,
    githubLogin,
    loginMatched: false,
    emails: [...new Set(input.emails.map((e) => e.trim().toLowerCase()).filter(Boolean))],
    via: input.via ?? null,
    status: 'pending',
    totalCommits: null,
    authoredCommits: null,
    generatedOnlyCommits: null,
    generatedChecked: null,
    commitsTruncated: null,
    languages: null,
    pushedAt: null,
    hasTests: null,
    hasCi: null,
    filesInspected: null,
    coverageGap: null,
    skillSignalsVersion: SKILL_SIGNALS_VERSION,
    codeSelection: null,
  });
  if (existing) return { sourceId: existing, queued: false };
  await ports.publishReadRequested(tx, source);
  return { sourceId: source.id, queued: true };
}

/** An application's arrival as the intake module stores it. */
export type Arrival = {
  personId: string;
  links: string[];
  githubLogin: string | null;
  fileIds: string[];
  /** The confirmed batch it was added in (AIV-P1-104); null when it has none. */
  batchId: string | null;
  /** The applicant agreed on the careers page that the hiring team may read what they sent (AIV-P3-008). */
  consented: boolean;
};

export type ArrivalPorts = Pick<RepositoryPorts, 'readStoreFor' | 'publishReadRequested' | 'newId' | 'now'> &
  Pick<CvPorts, 'cvStoreFor' | 'publishParseRequested'> &
  Pick<LinkPorts, 'linkStoreFor' | 'publishLinkReadRequested'> &
  HoldPorts & {
    readArrival(tx: Tx, workspaceId: string, sourceId: string): Promise<Arrival | null>;
    // shortcut: identifier emails are what the applicant supplied, not proven to be theirs; require proof of control
    // when email verification exists.
    /**
     * The candidate's email identifiers: commits by these count as theirs. Never the record's CV contact, which anyone
     * can write into a CV (AIV-P1-087).
     */
    readPerson(
      tx: Tx,
      workspaceId: string,
      personId: string,
    ): Promise<{ identifierEmails: string[]; synthetic: boolean } | null>;
    /** A workspace file's purpose (the files module), or null when there is no such file. */
    readFilePurpose(tx: Tx, workspaceId: string, fileId: string): Promise<string | null>;
    /** An arrival with no confirmed batch was not read: the source id only (AIV-P1-104). */
    logRefused(ids: { sourceId: string }): void;
    /** Opaque ids only, never the link, login, emails, file name or content type (AGENTS.md 1.2). */
    logQueued(
      kind: 'repository' | 'cv' | 'link',
      ids: { sourceId: string; candidateId: string; queued: boolean },
    ): void;
  };

/**
 * The `ApplicationReceived.v1` handler's work: one read per GitHub repository link on the arrival (AIV-P1-076), by
 * the login the candidate supplied (dropped when it is not a valid login, never guessed) and their email identifiers
 * (never CV contact), one CV parse per file of purpose `cv` on the arrival, for the arrival's own person (AIV-P1-079), and one
 * link read per other link (AIV-P1-077), which stays on the application as a plain link too. Any other file is not a CV.
 */
export async function queueArrivalReads(ports: ArrivalPorts, tx: Tx, workspaceId: string, sourceId: string) {
  const arrival = await ports.readArrival(tx, workspaceId, sourceId);
  if (!arrival) return;
  // SAFETY: nothing of a recruiter-added CV is read, parsed or sent to the model before its batch was confirmed, or the
  // applicant themselves consented on the careers page.
  if (!arrival.batchId && !arrival.consented) return ports.logRefused({ sourceId });
  const links = arrival.links.filter((link) => parseRepositoryUrl(link));
  if (arrival.links.length === 0 && arrival.fileIds.length === 0) return;
  const person = await ports.readPerson(tx, workspaceId, arrival.personId);
  if (!person) return;
  const candidateId = arrival.personId;
  const login = arrival.githubLogin && normaliseLogin(arrival.githubLogin);
  // While the person is held, only the CV is read (AIV-P2-160): the links are kept for the release.
  for (const url of links) {
    const input = {
      candidateId,
      url,
      githubLogin: login && isGitHubLogin(login) ? login : null,
      emails: person.identifierEmails,
      synthetic: person.synthetic,
    };
    await readOrKeep(ports, tx, workspaceId, { kind: 'repository', input }, async () => {
      const read = await queueRepositoryRead(ports, tx, workspaceId, input);
      ports.logQueued('repository', { sourceId: read.sourceId, candidateId, queued: read.queued });
      return read;
    });
  }
  // A link too long to keep is left on the application only, so it cannot fail the arrival's other reads.
  const plain = arrival.links.filter(
    (link) => !parseRepositoryUrl(link) && link.trim() !== '' && link.trim().length <= MAX_LINK_LENGTH,
  );
  for (const url of new Set(plain)) {
    const input = { candidateId, url, label: LINK_LABEL, synthetic: person.synthetic };
    await readOrKeep(ports, tx, workspaceId, { kind: 'link', input }, async () => {
      const read = await queueLinkRead(ports, tx, workspaceId, input);
      ports.logQueued('link', { sourceId: read.sourceId, candidateId, queued: read.queued });
      return read;
    });
  }
  for (const fileId of new Set(arrival.fileIds)) {
    if ((await ports.readFilePurpose(tx, workspaceId, fileId)) !== 'cv') continue;
    const parse = await queueCvParse(ports, tx, workspaceId, { candidateId, fileId, synthetic: person.synthetic });
    ports.logQueued('cv', { sourceId: parse.sourceId, candidateId, queued: parse.queued });
  }
}

export function repositoryReadUseCases(ports: RepositoryPorts & Pick<Ports, 'peopleInReach' | 'storeFor'>) {
  const { readStoreFor, publishRefreshRequested, authorize, candidateJob, now } = ports;
  const access = candidateAccess(ports);
  return {
    /** Stores a pending repository source and asks the worker to read it (`evidence.repository.read`). */
    async requestRepositoryRead(
      ctx: WorkspaceContext,
      input: RequestRepositoryReadInput,
    ): Promise<{ sourceId: string }> {
      await access.onCandidate(ctx, 'candidate.create', input.candidateId);
      const { sourceId } = await queueRepositoryRead(ports, ctx.tx, ctx.workspaceId, input);
      return { sourceId };
    },

    async getRepositoryRead(ctx: WorkspaceContext, sourceId: string): Promise<RepositoryReadView | null> {
      await access.open(ctx, 'candidate.view');
      const found = await readStoreFor(ctx.tx).find(ctx.workspaceId, sourceId);
      if (!found || !(await access.sees(ctx, 'candidate.view', found.read.candidateId))) return null;
      const proofs = await readStoreFor(ctx.tx).proofs(ctx.workspaceId, [found.read.candidateId]);
      const { githubLogin: _githubLogin, emails: _emails, url: _url, ...read } = found.read;
      const authorship = authorshipOf(found.read);
      const cls = authorship && classifyAuthorship(authorship);
      return {
        ...read,
        share: authorship && authorshipShare(authorship),
        authorship: cls,
        // An unmatched read backs nothing (AIV-P1-459): it has no cap because it has no strength.
        strengthCap: cls && cls !== 'unmatched' ? strengthCapOf(cls, !!provenLogin(found.read, proofs)) : null,
      };
    },

    async listAuthorshipChecks(
      ctx: WorkspaceContext,
      jobId: string,
      candidateIds: readonly string[],
    ): Promise<AuthorshipCheckView[]> {
      // Only candidates with an application on the job count, and the first one's stored application names the job the
      // context is authorised against: an ungranted hiring owner or interviewer finds none and is refused (ADR-005 point 6).
      // shortcut: one application lookup per candidate; batch it in intake's resolver if a job's list passes ~200 people.
      // No candidates, nothing to read or leak: a granted hiring owner on a job with no one ranked yet gets an empty panel.
      if (candidateIds.length === 0) return [];
      const onJob: string[] = [];
      let resource: JobResource | undefined;
      for (const id of new Set(candidateIds)) {
        const job = await candidateJob(ctx, id, jobId);
        if (!job) continue;
        resource ??= job;
        onJob.push(id);
      }
      await authorize(ctx, 'candidate.view', resource);
      const reads = await readStoreFor(ctx.tx).listForCandidates(ctx.workspaceId, onJob);
      const proofs = Map.groupBy(await readStoreFor(ctx.tx).proofs(ctx.workspaceId, onJob), (p) => p.candidateId);
      return reads.map(({ read, source }) => {
        const own = proofs.get(read.candidateId) ?? [];
        const authorship = authorshipOf(read);
        const matched = provenLogin(read, own);
        const account = own.find((p) => p.login === measuredLogin(read));
        return {
          ...(account && { provenAt: account.provenAt }),
          ...(read.via === 'cv_profile' && own.length && !account ? { proofDiffers: true } : {}),
          ...(heldByLoginCap({ ...read, authorship }, own) && { loginCapped: true }),
          ...(read.status === 'read' && read.codeSelection && { codeSelection: read.codeSelection }),
          candidateId: read.candidateId,
          sourceId: read.sourceId,
          repository: source.label,
          check: authorshipCheckOf({
            status: read.status,
            githubLogin: matched?.login ?? null,
            authorship,
          }),
        };
      });
    },

    /** Queues `evidence.repository.refresh-stale` for the candidate on the job (`RepositoryRefreshRequested.v1`). */
    async requestRepositoryRefresh(ctx: WorkspaceContext, candidateId: string, jobId: string): Promise<void> {
      // SAFETY: a recruiter in a group refreshes only for a candidate on the job, which they work on (ADR-029 point 11).
      const job = ctx.reach ? await candidateJob(ctx, candidateId, jobId) : null;
      await authorize(ctx, 'candidate.create', job ?? undefined);
      await publishRefreshRequested(ctx.tx, { workspaceId: ctx.workspaceId, candidateId, jobId, at: now() });
    },

    async listRepositorySkillGrades(
      ctx: WorkspaceContext,
      candidateId: string,
      rubricVersionId: string,
    ): Promise<SkillGradeView[]> {
      await access.onCandidate(ctx, 'candidate.view', candidateId);
      return readStoreFor(ctx.tx).listGrades(ctx.workspaceId, candidateId, rubricVersionId);
    },
  };
}

/**
 * What the approved rubrics of the jobs a candidate applied to ask a read for: whether one has a testing competency, so
 * its test plan is read (AIV-P1-186), and per job the competencies with code anchors, with the skills each asks for,
 * whose own files are chosen (AIV-P1-193). Per job, so one job's choice never depends on the candidate's other jobs.
 */
type RubricAsks = { hasSkills?: boolean; testing: boolean; anchored: { competencyId: string; skills: string[] }[][] };

type WorkerPorts = Pick<RepositoryPorts, 'readStoreFor' | 'publishRecorded' | 'newId' | 'now'> & {
  github: GitHubPort;
  rubricsOf(tx: Tx, workspaceId: string, candidateId: string): Promise<RubricAsks>;
};

/** The approved rubric version of a job and its competencies, read in the worker's transaction (jobs module). */
export type ApprovedRubricPort = (
  tx: Tx,
  workspaceId: string,
  jobId: string,
) => Promise<{
  id: string;
  competencies: {
    skillNames?: string[];
    id: string;
    name: string;
    evidenceExpected: string;
    weightPercent: number;
    /** The level the job needs, which a work-sample review rates against (AIV-P2-114). */
    levelNeeded?: number;
    /** Mandatory competencies are asked about first (AIV-P1-466). */
    type?: 'mandatory' | 'desirable';
  }[];
  /** The skills the version requires, as approved (AIV-P1-564). */
  skills?: readonly AskableSkill[];
} | null>;

type Found = { read: RepositoryRead; source: EvidenceSource };

/**
 * The worker job `evidence.repository.read`: reads the repository, its skill signals and the candidate's merged pull
 * requests, then stores everything in `tx` at the end, so a GitHubRateLimited or failed call midway writes nothing. A
 * source no longer pending (a redelivery, or a rescheduled duplicate) is left alone, except one whose file reads the
 * rate limit cut short: only its files are read again. Returns when to try again when the rate limit cut them short.
 */
// Read first, call outside, write last (AIV-P1-422): the up to ~400 GitHub calls of a large repository run with no
// transaction open, under the message lock the Service Bus SDK renews.
export async function readRepository(
  ports: WorkerPorts,
  steps: Steps,
  workspaceId: string,
  sourceId: string,
  githubProven = false,
): Promise<{ retryAt: Date | null }> {
  const prepared = await steps.read(async (tx) => {
    const found = await ports.readStoreFor(tx).find(workspaceId, sourceId);
    if (found?.read.status === 'pending' || (githubProven && found && !found.read.loginMatched))
      return { found, inputs: await readInputs(ports, tx, found) };
    if (found?.read.status === 'read' && found.read.coverageGap === 'rate_limited') return { found, inputs: null };
    return null;
  });
  if (!prepared) return { retryAt: null };
  if (!prepared.inputs) return rereadFiles(ports, steps, prepared.found);
  const fetched = await fetchSource(ports, prepared.found, prepared.inputs);
  // A read the rate limit cut short is stored in a plain step, so the reschedule comes before the message is claimed.
  const store = fetched.measured?.retryAt ? steps.read : steps.write;
  return store((tx) => storeSource(ports, tx, prepared.found, fetched, githubProven));
}

/**
 * The worker job `evidence.repository.refresh-stale` (AIV-P1-072), run before a decision pack rests on the candidate's
 * repository evidence (the pack page, AIV-P2-011, enqueues it): re-reads each stale source (one metadata call per source
 * decides), then grades every read source against the job's approved rubric version. A rate limit stops the re-reads:
 * that source's writes roll back and the reset time is returned, so the job is rescheduled. A source still on an older
 * classifier version is then graded "Could not check" (rate_limited), never from its old signals (AIV-P1-182).
 */
export async function refreshStaleRepositorySources(
  ports: WorkerPorts & { approvedRubric: ApprovedRubricPort },
  tx: Tx,
  workspaceId: string,
  candidateId: string,
  jobId: string,
): Promise<{ retryAt: Date | null }> {
  // shortcut: (AIV-P1-422 moved the repository read out of its transaction, not this refresh) holds FOR UPDATE locks on the candidate's reads across every GitHub call of the refresh, inside the
  // consumer transaction; fetch before locking if pilot refreshes hold connections or locks too long. A copy redelivered
  // meanwhile waits on the inbox row, fails after the 10 s lock timeout (AIV-P1-088) and spends a delivery, so it can
  // dead-letter while the first copy finishes.
  const { github, now, approvedRubric } = ports;
  const store = ports.readStoreFor(tx);
  let retryAt: Date | null = null;
  for (const found of await store.lockForCandidate(workspaceId, candidateId)) {
    const repo = found.source.url ? parseRepositoryUrl(found.source.url) : null;
    if (!repo) continue;
    try {
      // A savepoint per source, so a rate limit midway rolls back that source's re-read; one whose file reads it cut
      // short is retried whole, so no grade rests on a partial scan.
      await tx.transaction(async (sp) => {
        const meta = await github.repository(repo.owner, repo.name);
        if (!isStale(found.source, now(), meta?.pushedAt ?? null, found.read.skillSignalsVersion)) return;
        const read = await readSource(ports, sp, found, meta);
        if (read.retryAt) throw new GitHubRateLimited(read.retryAt);
      });
    } catch (error) {
      if (!(error instanceof GitHubRateLimited)) throw error;
      retryAt = error.resetAt;
      break;
    }
  }
  const rubric = await approvedRubric(tx, workspaceId, jobId);
  if (rubric) await gradeSources(store, workspaceId, candidateId, rubric, retryAt !== null);
  return { retryAt };
}

/**
 * Grades every read repository source of the candidate against the rubric version from its stored skill signals; no
 * GitHub call (AIV-P1-027 grades before it maps). `rateLimited`: a refresh stopped on the rate limit, so a source still
 * on an older classifier version waits for its re-read as "Could not check", never graded from its old signals.
 */
export async function gradeSources(
  store: RepositoryReadStore,
  workspaceId: string,
  candidateId: string,
  rubric: { id: string; competencies: { id: string; name: string; evidenceExpected: string }[] },
  rateLimited = false,
): Promise<void> {
  const targets = targetSkills(rubric.competencies);
  for (const { sourceId, coverage, signals, signalsVersion } of await store.skillInputs(workspaceId, candidateId)) {
    // shortcut: a skill a competency only implies is graded only with a signal, so a waiting read shows no grade for it
    // (never NO_EVIDENCE) rather than "Could not check"; grade implied targets too if pilot recruiters miss it.
    const waiting = rateLimited && signalsVersion < SKILL_SIGNALS_VERSION;
    const covered: Coverage = waiting ? { ...coverage, gap: 'rate_limited' } : coverage;
    await store.replaceGrades(workspaceId, sourceId, rubric.id, gradeTargets(targets, signals, covered));
  }
}

/**
 * The one-off re-read after a classifier change (AIV-P1-182), in one workspace's transaction: queues
 * `RepositoryRefreshRequested.v1` once per candidate with a read on an older classifier version and each job they
 * applied to (`jobsForCandidate`, the intake module's). Returns how many it asked for; the dedupe key per candidate, job
 * and classifier version makes a second run queue nothing new.
 */
export async function queueOutdatedRefreshes(
  ports: Pick<RepositoryPorts, 'readStoreFor' | 'publishRefreshRequested' | 'now'> & {
    jobsForCandidate(tx: Tx, workspaceId: string, candidateId: string): Promise<string[]>;
  },
  tx: Tx,
  workspaceId: string,
): Promise<number> {
  let requested = 0;
  for (const candidateId of await ports.readStoreFor(tx).outdatedCandidates(workspaceId))
    for (const jobId of await ports.jobsForCandidate(tx, workspaceId, candidateId)) {
      await ports.publishRefreshRequested(tx, {
        workspaceId,
        candidateId,
        jobId,
        at: ports.now(),
        dedupeKey: `repository-reread:${candidateId}:${jobId}:v${SKILL_SIGNALS_VERSION}`,
      });
      requested++;
    }
  return requested;
}

/** Reads one repository source, pending or (on a refresh) stale; `known` is its metadata when the caller has it. */
async function readSource(
  ports: WorkerPorts,
  tx: Tx,
  found: Found,
  known?: GitHubRepository | null,
): Promise<{ retryAt: Date | null }> {
  return storeSource(ports, tx, found, await fetchSource(ports, found, await readInputs(ports, tx, found), known));
}

/** What a read needs from the database before it calls GitHub (AIV-P1-422). */
type Inputs = {
  login: string | null;
  rubrics: RubricAsks;
  knownPulls: Awaited<ReturnType<RepositoryReadStore['knownPullRequests']>>;
};

async function readInputs(ports: WorkerPorts, tx: Tx, { read }: Found): Promise<Inputs> {
  const store = ports.readStoreFor(tx);
  const login = loginToMeasure(read, await store.proofs(read.workspaceId, [read.candidateId]));
  return {
    login,
    rubrics: await ports.rubricsOf(tx, read.workspaceId, read.candidateId),
    // Pull requests are found by their author's login: with none supplied or proven there is nothing to search by.
    knownPulls: login ? await store.knownPullRequests(read.workspaceId, read.candidateId) : new Set<string>(),
  };
}

/** The GitHub half of a read: no transaction, nothing stored. */
async function fetchSource(
  ports: WorkerPorts,
  { read, source }: Found,
  inputs: Inputs,
  known?: GitHubRepository | null,
) {
  const { github } = ports;
  const repo = source.url ? parseRepositoryUrl(source.url) : null;
  const meta = known !== undefined ? known : repo && (await github.repository(repo.owner, repo.name));
  // A fork or an inaccessible repository is never measured; the candidate's work counts there only through pull
  // requests merged upstream, which are read whatever this repository turns out to be.
  // shortcut: decided when the read runs, so a read before the rubric is approved fetches no test plan or own files;
  // re-read on RubricApproved.v1 if pilot recruiters approve rubrics after applications arrive.
  const measured =
    repo && meta && !meta.private && !meta.fork
      ? await measure(
          github,
          repo,
          meta,
          commitIdentityOf({ ...read, githubLogin: inputs.login }, repo.owner),
          inputs.rubrics,
        )
      : null;
  const { login } = inputs;
  const { pulls, seen } = login ? await mergedElsewhere(github, login, inputs.knownPulls) : { pulls: [], seen: [] };
  return { meta, measured, login, pulls, seen };
}

/** The write half of a read: what `fetchSource` found, stored in `tx`. */
async function storeSource(
  ports: WorkerPorts,
  tx: Tx,
  found: Found,
  { meta, measured, login, pulls, seen }: Awaited<ReturnType<typeof fetchSource>>,
  githubProven = false,
): Promise<{ retryAt: Date | null }> {
  const { publishRecorded, newId, now } = ports;
  const store = ports.readStoreFor(tx);
  const { read, source } = found;
  const { workspaceId, sourceId } = read;

  const checkedAt = now();
  const base = { workspaceId, candidateId: read.candidateId, synthetic: source.synthetic, createdAt: checkedAt };
  const status = measured ? 'read' : meta && !meta.private ? 'fork' : 'not_accessible';
  // A login taken from a proof counts only while that proof exists: it may be deleted while GitHub answers.
  const fromProof = !read.githubLogin && login;
  const gone = fromProof && !(await store.proofs(workspaceId, [read.candidateId])).some((p) => p.login === login);
  const finished = await store.finish(
    {
      ...read,
      ...(measured?.read ?? { filesInspected: null, coverageGap: 'unreadable', codeSelection: null }),
      ...(measured && gone && { loginMatched: false }),
      status,
      skillSignalsVersion: SKILL_SIGNALS_VERSION,
    },
    checkedAt,
    measured ? CHECK_METHOD : null,
    read.status,
    measured?.signals ?? [],
    measured?.read.loginMatched && fromProof && !gone ? login : undefined,
  );
  if (!finished) return { retryAt: null };
  // Stored before authors were recorded and skipped as known since: the same search names them now (AIV-P2-112).
  const claimed = login ? await store.claimPullRequests(workspaceId, read.candidateId, login, seen) : 0;
  // A measured read publishes below; a fork's re-read has nothing else to say the evidence changed.
  if (claimed && !measured)
    await publishRecorded(tx, source, [], `authors:${sourceId}:${checkedAt.toISOString()}`, undefined, true);
  if (measured) {
    const matched = provenLogin(
      { ...read, githubLogin: login, ...measured.read },
      await store.proofs(workspaceId, [read.candidateId]),
    );
    const item: EvidenceItem = {
      ...base,
      sourceId,
      id: newId(),
      excerpt: authorshipExcerpt(measured.authorship),
      excerptSpan: null,
      provenance: 'submitted',
      strength: itemStrength(measured.authorship),
      limit: matched ? AUTHORSHIP_LIMIT : `${NO_LOGIN_LIMIT} ${AUTHORSHIP_LIMIT}`,
    };
    // AIV-P1-186, AIV-P1-193: the test plan and each of the candidate's own files read are excerpts of this source,
    // cited by path, mapped with it; never whole.
    const notes: import('../domain/cv.ts').SourceNote[] = [];
    const files = measured.files.flatMap(({ path, text }) => {
      const flagged = detectUnusualContent(text);
      for (const n of flagged)
        notes.push({
          workspaceId,
          sourceId,
          candidateId: read.candidateId,
          createdAt: checkedAt,
          id: newId(),
          excerpt: n.excerpt,
          excerptSpan: path,
          reason: n.reason,
        });
      const description = fileRole(path) === 'readme';
      if (description && !canClaimReadme(measured.hasSkills, classifyAuthorship(measured.authorship))) return [];
      const excerpt = testFileExcerpt(text, flagged);
      return excerpt === null
        ? []
        : [
            {
              ...item,
              id: newId(),
              excerpt,
              excerptSpan: path,
              strength: 'supporting' as const,
              ...(description && { provenance: 'claim' as const }),
              limit: description ? README_LIMIT : TEST_FILE_LIMIT,
            },
          ];
    });
    await store.insertItems(null, [item, ...files], [], notes);
    // A re-read is a new event for the same source, so it needs its own key; the earlier item stays as history.
    // shortcut: a re-read appends an authorship item and both list under the source, beside the mapped copies of
    // AIV-P1-027 (which maps only the newest); the evidence-profile ticket must show only the newest per source.
    const key = read.status === 'pending' ? undefined : `source:${sourceId}:${checkedAt.toISOString()}`;
    // A re-read for a newer classifier says so, so the score change it leads to is audited with why (AIV-P1-182).
    const outdated = read.status !== 'pending' && read.skillSignalsVersion < SKILL_SIGNALS_VERSION;
    await publishRecorded(
      tx,
      source,
      [item, ...files].map((i) => i.id),
      key,
      outdated ? SKILL_SIGNALS_VERSION : undefined,
      githubProven || undefined,
    );
  }

  // Each upstream repository is the source its merged pull requests cite, never the repository read above.
  for (const repository of new Set(pulls.map((pr) => pr.repository))) {
    const prSource: EvidenceSource = {
      ...base,
      id: newId(),
      kind: 'repository',
      label: repository.split('/')[1] ?? repository,
      url: `https://github.com/${repository}`,
      blobFileId: null,
      capturedAt: checkedAt,
      checkedAt,
      checkMethod: PULL_REQUEST_CHECK_METHOD,
      textFingerprint: null,
    };
    const items: EvidenceItem[] = [];
    const rows: MergedPullRequestRow[] = [];
    for (const { changedPaths, ...pr } of pulls.filter((p) => p.repository === repository)) {
      const id = newId();
      const selfMerged = isSelfMerged(pr, login ?? '');
      items.push({
        ...base,
        sourceId: prSource.id,
        id,
        excerpt: mergedPullRequestExcerpt(pr, login ?? '', changedPaths),
        excerptSpan: `${pr.repository}#${pr.number}`,
        provenance: 'submitted',
        // Corroboration by another maintainer's merge is decided in AIV-P1-029, not here.
        strength: 'supporting',
        limit: mergedPullRequestLimit(pr, login ?? '', changedPaths),
      });
      rows.push({ ...pr, workspaceId, itemId: id, candidateId: read.candidateId, authorLogin: login, selfMerged });
    }
    await store.insertItems(prSource, items, rows);
    await publishRecorded(
      tx,
      prSource,
      items.map((i) => i.id),
      undefined,
      undefined,
      githubProven || undefined,
    );
  }
  // After the last write, so a read that fails before it logs nothing.
  // shortcut: an oversized test plan, and a rate limit that cut the file reads short, are recorded in the log only,
  // never shown to a person or retried (the own files it cut short count as skipped); retry them if pilot reads hit it.
  if (measured?.planOversized)
    log.info({ 'evidence.source_id': sourceId, code: 'oversized_file' }, 'repository read: test file too large');
  if (measured?.filesRateLimited)
    log.info({ 'evidence.source_id': sourceId, code: 'rate_limited' }, 'repository read: test files cut short');
  const chosen = measured?.read.codeSelection?.competencies;
  // The source id and counts only, never a path (AGENTS.md 1.2).
  if (chosen)
    log.info(
      {
        'evidence.source_id': sourceId,
        // Both per competency, so a file read or skipped for two competencies counts twice in each.
        'credalent.evidence.files_read': chosen.reduce((n, c) => n + c.read.length, 0),
        'credalent.evidence.files_skipped': chosen.reduce((n, c) => n + c.skipped, 0),
      },
      'repository read: own files chosen',
    );
  return { retryAt: measured?.retryAt ?? null };
}

/**
 * Reads the files of a read the rate limit cut short again, keeping its commit measurements. Grades are not redone
 * here: every refresh grades every read source again.
 */
async function rereadFiles(
  ports: WorkerPorts,
  steps: Steps,
  { read, source }: Found,
): Promise<{ retryAt: Date | null }> {
  const repo = source.url ? parseRepositoryUrl(source.url) : null;
  const meta = repo && (await ports.github.repository(repo.owner, repo.name));
  if (!repo || !meta || meta.private || meta.fork) return { retryAt: null };
  const tree = await ports.github.tree(repo.owner, repo.name, meta.defaultBranch);
  // shortcut: the retry reads only the signal files, so the test plan and the candidate's own files (AIV-P1-186,
  // AIV-P1-193: no choice is stored after such a limit) wait for the next stale re-read; read them here too if pilot
  // reads hit the limit.
  const scan = await readSkillSignals(ports.github, repo, meta.defaultBranch, tree);
  await (scan.retryAt ? steps.read : steps.write)((tx) =>
    ports
      .readStoreFor(tx)
      .saveSkillSignals({ ...read, ...scan.coverage, skillSignalsVersion: SKILL_SIGNALS_VERSION }, scan.signals),
  );
  return { retryAt: scan.retryAt };
}

/**
 * Skill signals from the listing and the bounded set of files `selectFiles` picks (AIV-P1-072). File contents stay in
 * memory and are dropped here; only signals are returned. A rate limit ends the reads and is recorded as the coverage
 * gap, with when to try again.
 */
async function readSkillSignals(
  github: GitHubPort,
  repo: { owner: string; name: string },
  ref: string,
  tree: Awaited<ReturnType<GitHubPort['tree']>>,
): Promise<{
  descriptions: { path: string; text: string }[];
  signals: SkillSignal[];
  coverage: { filesInspected: number; coverageGap: CoverageGap | null };
  retryAt: Date | null;
}> {
  const descriptions: { path: string; text: string }[] = [];
  const { selected, capped, oversized } = selectFiles(tree.entries);
  const signals = pathSignals(tree.entries.map((e) => e.path));
  const gaps = new Set<CoverageGap>();
  let retryAt: Date | null = null;
  for (const path of selected) {
    try {
      const text = await github.fileText(repo.owner, repo.name, path, ref);
      if (text === null) gaps.add('unreadable');
      else if (fileRole(path) === 'readme') {
        descriptions.push({ path, text });
        signals.push(...fileSignals(path, testFileExcerpt(text, detectUnusualContent(text)) ?? ''));
      } else signals.push(...fileSignals(path, text));
    } catch (error) {
      if (!(error instanceof GitHubRateLimited)) throw error;
      gaps.add('rate_limited');
      retryAt = error.resetAt;
      break;
    }
  }
  if (tree.truncated) gaps.add('truncated_listing');
  if (capped) gaps.add('file_cap');
  if (oversized.length) gaps.add('oversized_file');
  return {
    descriptions,
    signals,
    coverage: {
      filesInspected: tree.entries.filter((e) => !isIgnoredPath(e.path)).length,
      coverageGap: COVERAGE_GAPS.find((gap) => gaps.has(gap)) ?? null,
    },
    retryAt,
  };
}

/**
 * The texts of the test plan and the candidate's own files (AIV-P1-186, AIV-P1-193), kept as excerpts. A rate limit
 * ends them and is only flagged: they grade nothing, so they never turn a skill into "Could not check".
 */
async function readFiles(github: GitHubPort, repo: { owner: string; name: string }, ref: string, paths: string[]) {
  const files: { path: string; text: string }[] = [];
  for (const path of paths) {
    try {
      const text = await github.fileText(repo.owner, repo.name, path, ref);
      if (text !== null) files.push({ path, text });
    } catch (error) {
      if (!(error instanceof GitHubRateLimited)) throw error;
      return { files, rateLimited: true };
    }
  }
  return { files, rateLimited: false };
}

async function measure(
  github: GitHubPort,
  repo: { owner: string; name: string },
  meta: GitHubRepository,
  who: CommitIdentity,
  rubrics: RubricAsks,
) {
  const [languages, tree, { commits, truncated }] = await Promise.all([
    github.languages(repo.owner, repo.name),
    github.tree(repo.owner, repo.name, meta.defaultBranch),
    github.commits(repo.owner, repo.name, COMMIT_LIST_CAP),
  ]);
  // One call per commit, shared by the generated-files check and the authorship of each file.
  const changed = new Map<string, string[]>();
  const pathsOf = async (sha: string) => {
    const known = changed.get(sha);
    if (known) return known;
    const paths = await github.changedPaths(repo.owner, repo.name, sha);
    changed.set(sha, paths);
    return paths;
  };
  const authored = commits.filter((c) => isAuthoredBy(c, who));
  const checked = authored.slice(0, GENERATED_CHECK_CAP);
  let generatedOnly = 0;
  const loginCommits = new Set(authored.filter((c) => who.login && c.authorLogin?.toLowerCase() === who.login));
  let direct = 0;
  for (const commit of checked) {
    if (isGeneratedOnly(await pathsOf(commit.sha))) {
      generatedOnly++;
      loginCommits.delete(commit);
    } else if (loginCommits.has(commit)) direct++;
  }
  // Files are read at the head commit (AIV-P1-193), so the choice and its line numbers hold for that commit.
  const head = commits[0]?.sha;
  const ref = head ?? meta.defaultBranch;
  const scan = await readSkillSignals(github, repo, ref, tree);
  let selection: CodeSelection | null = null;
  // Not after a rate limit on the signal files: nothing more is read, and a choice with every file skipped would say
  // "0 of N" until the next stale re-read.
  if (head && rubrics.anchored.length && !scan.retryAt) {
    const touched: { mine: boolean; paths: string[] }[] = [];
    // A merge commit lists the merged branch's changes, so whoever merged would count as writing them.
    for (const commit of commits.slice(0, AUTHORSHIP_COMMITS).filter((c) => !c.merge))
      touched.push({ mine: isAuthoredBy(commit, who), paths: await pathsOf(commit.sha) });
    const credits = codeCredits(
      tree.entries.map((e) => e.path),
      scan.signals,
    );
    const own = ownFiles(touched);
    // The caps hold per job, so each job's choice is the same whatever else the candidate applied to.
    const chosen = rubrics.anchored.map((asked) => selectCode(head, tree.entries, credits, own, asked));
    selection = { commitSha: head, competencies: chosen.flatMap((c) => c.competencies) };
  }
  const plan = rubrics.testing ? selectTestPlan(tree.entries) : { selected: [], oversized: [] };
  const wanted = [...new Set([...plan.selected, ...(selection?.competencies.flatMap((c) => c.read) ?? [])])];
  // A rate limit on the signal files leaves the rest unread, as before (AIV-P1-186).
  const read = scan.retryAt ? { files: [], rateLimited: false } : await readFiles(github, repo, ref, wanted);
  const got = new Set(read.files.map((f) => f.path));
  // Only a file whose text came back counts as read; one gone or cut short by a rate limit counts as skipped.
  const codeSelection = selection && {
    ...selection,
    competencies: selection.competencies.map((c) => {
      const kept = c.read.filter((path) => got.has(path));
      return { ...c, read: kept, skipped: c.skipped + c.read.length - kept.length };
    }),
  };
  const authorship = {
    totalCommits: commits.length,
    authoredCommits: authored.length,
    generatedOnlyCommits: generatedOnly,
    generatedChecked: checked.length,
    truncated,
  };
  return {
    authorship,
    signals: scan.signals,
    retryAt: scan.retryAt,
    hasSkills: rubrics.hasSkills,
    files: [...read.files, ...scan.descriptions],
    planOversized: plan.oversized.length,
    filesRateLimited: read.rateLimited,
    read: {
      ...detectTestsAndCi(tree.entries.map((e) => e.path)),
      // Never let email-only matches turn a small contribution into clear authorship.
      loginMatched:
        direct > 0 &&
        classifyAuthorship({ ...authorship, authoredCommits: loginCommits.size, generatedOnlyCommits: 0 }) ===
          classifyAuthorship(authorship),
      ...scan.coverage,
      codeSelection,
      totalCommits: authorship.totalCommits,
      authoredCommits: authorship.authoredCommits,
      generatedOnlyCommits: generatedOnly,
      generatedChecked: checked.length,
      commitsTruncated: truncated,
      languages,
      pushedAt: meta.pushedAt,
    },
  };
}

/** A pull request as the store knows it. */
const pullKey = (pr: { owner: string; name: string; number: number }) => `${pr.owner}/${pr.name}#${pr.number}`;

// shortcut: reads the first 100 merged pull requests search returns, and the first 100 files of each; page further when
// a pilot candidate has more.
async function mergedElsewhere(
  github: GitHubPort,
  login: string,
  known: Set<string>,
): Promise<{ pulls: (MergedPullRequest & { changedPaths: string[] })[]; seen: string[] }> {
  const theirs = (await github.mergedPullRequests(login)).filter((pr) => pr.owner.toLowerCase() !== login);
  const found = theirs.filter((pr) => !known.has(pullKey(pr)));
  const forks = new Map<string, boolean>();
  const pulls: (MergedPullRequest & { changedPaths: string[] })[] = [];
  for (const pr of found) {
    const repository = `${pr.owner}/${pr.name}`;
    if (!forks.has(repository)) forks.set(repository, (await github.repository(pr.owner, pr.name))?.fork ?? true);
    if (forks.get(repository)) continue;
    const detail = await github.pullRequest(pr.owner, pr.name, pr.number);
    if (!detail) continue;
    const merged = { repository, number: pr.number, ...detail };
    // Only someone else's merge is a judgement of the work, so only then are its files worth a call.
    const changedPaths = isSelfMerged(merged, login) ? [] : await github.pullRequestFiles(pr.owner, pr.name, pr.number);
    pulls.push({ ...merged, changedPaths });
  }
  return { pulls, seen: theirs.map(pullKey) };
}
