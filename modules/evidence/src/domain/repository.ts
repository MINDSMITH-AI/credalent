// How much of a public GitHub repository is the candidate's (AIV-P1-026). Pure rules over numbers the reader measured:
// a README's claims, repository ownership and admin rights never enter them.
import type { UnusualContent } from '@credalent/ai';
import { maskNotes } from './document.ts';
import type { Strength } from './evidence.ts';
import { canonicalize, changedFileKinds, SKILL_SIGNALS_VERSION } from './skill-signals/classify.ts';
import { extractSkills } from './skill-signals/vocabulary.ts';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** pending until read; `not_accessible` for a private or missing repository; `fork` when GitHub reports a fork. */
export const REPOSITORY_READ_STATUSES = ['pending', 'read', 'not_accessible', 'fork'] as const;
export type RepositoryReadStatus = (typeof REPOSITORY_READ_STATUSES)[number];

/**
 * Who the commits are matched to: the login and the emails the candidate supplied, lower case. Never derived from a
 * name or an email (AIV-P1-076); the repository owner only for a read the CV's own GitHub profile led to (AIV-P1-180).
 */
export type CommitIdentity = { login: string | null; emails: readonly string[] };

/**
 * The identity a read's commits are measured against. A repository found through the GitHub profile the CV links is
 * that profile's own, so its owner's commits count as the candidate's (AIV-P1-180). The login stays unsupplied: the
 * strength cap (`strengthCapOf`, `hasLogin` false) keeps such a read at Medium at most, as the CV is the candidate's
 * own unverified statement.
 */
export const commitIdentityOf = (
  read: { githubLogin: string | null; emails: readonly string[]; via: RepositoryVia | null },
  owner: string | null,
): CommitIdentity => ({
  login: read.githubLogin ?? (read.via === 'cv_profile' && owner ? normaliseLogin(owner) : null),
  emails: read.emails,
});

/** One commit on the default branch as the reader sees it. The message is read for trailers only, never stored. */
export type Commit = {
  sha: string;
  authorLogin: string | null;
  authorEmail: string | null;
  message: string;
  /** Set on a merge commit (two or more parents): its changed paths are another branch's work (AIV-P1-193). */
  merge?: true;
};

/** How a repository read came about: from a GitHub profile the CV links (AIV-P1-112). Null: a link to the repository. */
export const REPOSITORY_VIAS = ['cv_profile'] as const;
export type RepositoryVia = (typeof REPOSITORY_VIAS)[number];

const GITHUB_LOGIN = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/;

export const normaliseLogin = (login: string) => login.trim().replace(/^@/, '').toLowerCase();
export const isGitHubLogin = (login: string) => GITHUB_LOGIN.test(login);

/**
 * `https://github.com/<owner>/<repo>` (optionally `.git`, a trailing slash, a query or a fragment), lower-cased as
 * GitHub treats both case-insensitively, or null for anything else (a profile, a gist, a file, another host).
 */
export function parseRepositoryUrl(url: string): { owner: string; name: string } | null {
  const parsed = URL.parse(url);
  if (parsed?.protocol !== 'https:' || parsed.hostname !== 'github.com') return null;
  const match = /^\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(parsed.pathname);
  return match?.[1] && match[2] ? { owner: match[1].toLowerCase(), name: match[2].toLowerCase() } : null;
}

/** GitHub sign-in and matching commits are both required before a repository can reach Strong. */
export const NO_LOGIN_LIMIT = 'Authorship unclear: GitHub account not proven.';

// `12345+login@users.noreply.github.com` and `login@users.noreply.github.com` are GitHub's private addresses for a login.
const NOREPLY = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/;
const CO_AUTHOR = /^co-authored-by:[^<\n]*<([^>\n]+)>\s*$/gim;

function isCandidateEmail(email: string, who: CommitIdentity): boolean {
  const value = email.trim().toLowerCase();
  return who.emails.includes(value) || (who.login !== null && NOREPLY.exec(value)?.[1] === who.login);
}

/** Matched by the commit's GitHub login, its author email, or a Co-authored-by trailer; nothing else counts. */
export function isAuthoredBy(commit: Commit, who: CommitIdentity): boolean {
  if (who.login !== null && commit.authorLogin?.toLowerCase() === who.login) return true;
  if (commit.authorEmail && isCandidateEmail(commit.authorEmail, who)) return true;
  return [...commit.message.matchAll(CO_AUTHOR)].some(
    ([, email]) => email !== undefined && isCandidateEmail(email, who),
  );
}

const LOCKFILES = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'poetry.lock', 'Cargo.lock', 'go.sum']);
const GENERATED_DIRS = new Set(['node_modules', 'vendor', 'third_party', 'dist', 'build', 'target']);

function isGeneratedPath(path: string): boolean {
  const parts = path.split('/');
  const file = parts.pop() ?? '';
  return LOCKFILES.has(file) || /\.min\.(?:js|css)$/.test(file) || parts.some((dir) => GENERATED_DIRS.has(dir));
}

/** A commit that changes only lockfiles, vendored or built files. A commit with no listed file is not one. */
export const isGeneratedOnly = (paths: readonly string[]) => paths.length > 0 && paths.every(isGeneratedPath);

// shortcut: generated-only check covers the newest 300 authored commits, and the source states "checked 300 of 412"
// when capped; raise the cap if pilot repositories exceed it.
export const GENERATED_CHECK_CAP = 300;
// shortcut: the commit list reads the newest 5,000 commits on the default branch, and the source says "of the newest
// 5000 commits" when it stops there; raise it if pilot repositories exceed it.
export const COMMIT_LIST_CAP = 5000;

export type Authorship = {
  totalCommits: number;
  authoredCommits: number;
  /** Of the `generatedChecked` newest authored commits, those that only touch generated files. */
  generatedOnlyCommits: number;
  generatedChecked: number;
  /** True when the commit list stopped at COMMIT_LIST_CAP. */
  truncated: boolean;
};

/**
 * The share evidence mapping (AIV-P1-027) caps strength by: generated-only commits leave the numerator, so bulk
 * lockfile commits cannot inflate it. Commit counts only; merged pull requests are never added in.
 */
export const authorshipShare = (a: Authorship) => ({
  numerator: a.authoredCommits - a.generatedOnlyCommits,
  denominator: a.totalCommits,
});

/** Whether anyone else has a commit in the measured history: only then does the repository show a second person. */
// shortcut: a count, so a bot's commit (a dependency update) reads as someone else's; leave bot authors out of it if
// pilot repositories show a candidate's own organisation passing on bot commits alone.
export const othersCommitted = (a: Pick<Authorship, 'totalCommits' | 'authoredCommits'>) =>
  a.totalCommits > a.authoredCommits;

/**
 * clear: at least three quarters of the commits are the candidate's; shared: at least a quarter; minor: some, but less;
 * unmatched: no commit of the candidate's own work (none matched, only generated-only ones, or no commits at all). An
 * unmatched read is an unknown, not a small share: nothing in it is shown to be theirs, so it backs nothing (AIV-P1-459).
 */
export type AuthorshipClass = 'clear' | 'shared' | 'minor' | 'unmatched';

export function classifyAuthorship(a: Authorship): AuthorshipClass {
  const { numerator, denominator } = authorshipShare(a);
  if (numerator <= 0 || denominator === 0) return 'unmatched';
  const share = numerator / denominator;
  return share >= 0.75 ? 'clear' : share >= 0.25 ? 'shared' : 'minor';
}

/**
 * The strongest evidence a repository can back (the Rubric page: Strong needs authorship clear). An unmatched read backs
 * nothing, so it has no strength level (the mapping guards drop its links).
 */
export const STRENGTH_CAP: Record<Exclude<AuthorshipClass, 'unmatched'>, Strength> = {
  clear: 'strong',
  shared: 'medium',
  minor: 'supporting',
};

/** A typed login can locate commits but never proves control of the account (AIV-P2-112). */
type LoginRead = { via: string | null; githubLogin: string | null; url: string; loginMatched: boolean };

export const measuredLogin = (read: LoginRead) =>
  read.githubLogin?.toLowerCase() ?? (read.via === 'cv_profile' ? parseRepositoryUrl(read.url)?.owner : undefined);

export function provenLogin<T extends { login: string }>(read: LoginRead, proofs: readonly T[]): T | undefined {
  const login = measuredLogin(read);
  return read.loginMatched ? proofs.find((p) => p.login.toLowerCase() === login) : undefined;
}

/**
 * The login to measure a read by: the one supplied, else the newest proven one (`proofs` newest first), and for a CV
 * profile only its owner. A proven one is stored on the read only once commits match it, so a wrong one never pins it.
 */
export const loginToMeasure = (read: LoginRead, proofs: readonly { login: string }[]): string | null => {
  if (read.githubLogin) return read.githubLogin;
  const owner = measuredLogin(read);
  return (owner ? proofs.find((p) => p.login === owner) : proofs[0])?.login ?? null;
};

/** Ask only when signing in could lift the cap. A proved account with email-only matches needs different evidence. */
export const heldByLoginCap = (
  read: LoginRead & {
    status: string;
    authorship: Authorship | null;
  },
  proofs: readonly { login: string }[],
): boolean =>
  read.status === 'read' &&
  read.authorship !== null &&
  classifyAuthorship(read.authorship) === 'clear' &&
  !proofs.some((p) => p.login.toLowerCase() === measuredLogin(read));

/** A login as the candidate typed it, lower-cased as GitHub treats it, or null when GitHub would refuse it. */
export const confirmedLoginOf = (input: string): string | null => {
  const login = input.trim().toLowerCase();
  return isGitHubLogin(login) ? login : null;
};

/** How the Evidence page's "Authorship checks" line reads a stored repository read (AIV-P1-106). */
export type AuthorshipOutcome =
  'own' | 'unclear' | 'unmatched' | 'shared' | 'small' | 'fork' | 'check_live' | 'checking';

/** Every class but clear, whose outcome also depends on the login. */
const CLASS_OUTCOME = { shared: 'shared', minor: 'small', unmatched: 'unmatched' } as const;

/** The outcome and the stored numbers its reason quotes; `counts` is null unless the repository was read. */
export type AuthorshipCheck = {
  outcome: AuthorshipOutcome;
  counts: Pick<Authorship, 'totalCommits' | 'authoredCommits' | 'generatedOnlyCommits' | 'truncated'> | null;
};

/**
 * One outcome per stored status and measure band, from stored numbers only (AIV-P1-106). A fork or an inaccessible
 * repository carries no numbers, so nothing of it can count as the candidate's work (AGENTS.md 1.6).
 */
export function authorshipCheckOf(read: {
  status: RepositoryReadStatus;
  githubLogin: string | null;
  authorship: Authorship | null;
}): AuthorshipCheck {
  if (read.status === 'fork') return { outcome: 'fork', counts: null };
  if (read.status === 'not_accessible') return { outcome: 'check_live', counts: null };
  const a = read.status === 'read' ? read.authorship : null;
  if (!a) return { outcome: 'checking', counts: null };
  const cls = classifyAuthorship(a);
  const outcome = cls === 'clear' ? (read.githubLogin === null ? 'unclear' : 'own') : CLASS_OUTCOME[cls];
  const { totalCommits, authoredCommits, generatedOnlyCommits, truncated } = a;
  return { outcome, counts: { totalCommits, authoredCommits, generatedOnlyCommits, truncated } };
}

/** Without proof of the account matching the work, authorship stays unclear (AIV-P2-112). */
export const strengthCapOf = (cls: Exclude<AuthorshipClass, 'unmatched'>, hasLogin: boolean): Strength =>
  hasLogin || cls !== 'clear' ? STRENGTH_CAP[cls] : 'medium';

/**
 * The repository item's own strength: never Strong, which also needs a second source (AIV-P1-029 corroborates);
 * Supporting when the candidate wrote little or none of it. The item is what mapping reads, linked to no competency; an
 * unmatched read's links are dropped by the mapping guards (AIV-P1-459), so it backs nothing.
 */
export const itemStrength = (a: Authorship): Strength => {
  const cls = classifyAuthorship(a);
  return cls === 'minor' || cls === 'unmatched' ? 'supporting' : 'medium';
};

/** "authored 412 of 460 commits, 38 only touch generated files": measured numbers only, never the README. */
export function authorshipExcerpt(a: Authorship): string {
  const of = a.truncated ? `of the newest ${a.totalCommits} commits` : `of ${a.totalCommits} commits`;
  const generated = a.generatedOnlyCommits ? `, ${a.generatedOnlyCommits} only touch generated files` : '';
  const capped =
    a.generatedChecked < a.authoredCommits ? ` (checked ${a.generatedChecked} of ${a.authoredCommits})` : '';
  return `authored ${a.authoredCommits} ${of}${generated}${capped}`;
}

export const AUTHORSHIP_LIMIT =
  'Measured from the commit history of the default branch; does not show code quality or who reviewed the work.';

/**
 * Authorship is a share of commit counts, so a repository pushed in one or two commits reads "clear" whoever wrote the
 * code (AIV-P1-790). Such a history shows the code, not it being written: every link from it says so and is Medium at most.
 */
// shortcut: a count, so the same code split over three commits passes; compare the files with public code if pilot
// repositories show copied work.
export const SHORT_HISTORY_COMMITS = 2;
export const SHORT_HISTORY_LIMIT =
  'The whole history is one or two commits: it shows the code, not how or by whom it was written.';

/** How much of a test plan or spec file an excerpt keeps (AIV-P1-186). */
export const TEST_FILE_EXCERPT_CHARS = 4000;
export const canClaimReadme = (hasSkills: boolean | undefined, authorship: AuthorshipClass) =>
  hasSkills === true && authorship !== 'unmatched';
export const README_LIMIT = 'A project description alone cannot demonstrate implementation or authorship.';
export const TEST_FILE_LIMIT =
  "An excerpt of one file in the candidate's repository: shows what it says, not that the tests run or pass.";

/**
 * A test plan's or spec file's excerpt (AIV-P1-186): text aimed at the AI cut out, so it is never quoted, then the
 * first TEST_FILE_EXCERPT_CHARS characters; null when nothing is left.
 */
export function testFileExcerpt(text: string, notes: readonly UnusualContent[]): string | null {
  const kept = [...maskNotes(text, notes).replaceAll('\0', '').trim()];
  return kept.length ? kept.slice(0, TEST_FILE_EXCERPT_CHARS).join('').trimEnd() : null;
}

/**
 * A code reading's cited lines as stored (AIV-P1-191): as `testFileExcerpt`, but never trimmed, because a question cites
 * these lines by number and a blank or cut first line must stay a line. Empty when nothing is left.
 */
export function citedLinesExcerpt(text: string, notes: readonly UnusualContent[]): string {
  const kept = [...maskNotes(text, notes).replaceAll('\0', '')].slice(0, TEST_FILE_EXCERPT_CHARS).join('');
  return kept.trim() ? kept : '';
}

/** Presence of tests and CI from the repository's file list; file contents are never read. */
export function detectTestsAndCi(paths: readonly string[]): { hasTests: boolean; hasCi: boolean } {
  return {
    hasTests: paths.some(
      (p) =>
        /(?:^|\/)(?:tests?|__tests__|spec)\//.test(p) ||
        /[._](?:test|spec)\.[a-z]+$/.test(p) ||
        /(?:^|\/)test_[^/]+\.py$/.test(p),
    ),
    hasCi: paths.some(
      (p) =>
        p.startsWith('.github/workflows/') ||
        p.startsWith('.circleci/') ||
        ['.gitlab-ci.yml', 'azure-pipelines.yml', 'Jenkinsfile'].includes(p),
    ),
  };
}

/** A pull request the candidate authored, merged into a repository they do not own (not a fork). */
export type MergedPullRequest = { repository: string; number: number; mergedAt: Date; mergedBy: string | null };

export const isSelfMerged = (pr: MergedPullRequest, login: string) => pr.mergedBy?.toLowerCase() === login;

/**
 * "Pull request #212 to acme-ui/forms, merged on 2026-10-03 by forms-maintainer · changes Playwright test files (3
 * files)": measured facts only (AIV-P1-192), never the pull request's title or description.
 */
export function mergedPullRequestExcerpt(pr: MergedPullRequest, login: string, changedPaths: readonly string[] = []) {
  const by = isSelfMerged(pr, login) ? 'the candidate (self-merged)' : (pr.mergedBy ?? 'an unknown account');
  const changes = changedFileKinds(changedPaths)
    .map((k) => `${[k.skill, k.test ? 'test files' : 'files'].filter(Boolean).join(' ')} (${plural(k.files, 'file')})`)
    .join(', ');
  const base = `Pull request #${pr.number} to ${pr.repository}, merged on ${pr.mergedAt.toISOString().slice(0, 10)} by ${by}`;
  return changes ? `${base} · changes ${changes}` : base;
}

export const MERGED_PULL_REQUEST_LIMIT =
  'Shows that a pull request was merged; does not show what the change contained or how closely it was reviewed.';
/** A pull request a named maintainer merged, whose changed files were counted (AIV-P1-192). */
export const MAINTAINER_MERGED_LIMIT =
  'Shows that a maintainer accepted the change and which kinds of files it touched; does not show how closely it was reviewed.';

/** The maintainer limit only when a named someone else merged it and some file kind was counted; else the plain one. */
export const mergedPullRequestLimit = (pr: MergedPullRequest, login: string, changedPaths: readonly string[]) =>
  pr.mergedBy !== null && !isSelfMerged(pr, login) && changedFileKinds(changedPaths).length > 0
    ? MAINTAINER_MERGED_LIMIT
    : MERGED_PULL_REQUEST_LIMIT;

// Adapted from MIT-licensed code, © 2026 Santiago Fernández de Valderrama. Licence text: THIRD_PARTY_NOTICES.md.
const STALE_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Whether a repository source must be re-read before a decision pack rests on it (AIV-P1-072): never checked, checked
 * more than 30 days before `now`, pushed to since it was checked, or its signals found by an older classifier
 * (AIV-P1-182).
 */
export const isStale = (
  source: { checkedAt: Date | null },
  now: Date,
  latestPushedAt: Date | null,
  signalsVersion: number,
) =>
  source.checkedAt === null ||
  signalsVersion < SKILL_SIGNALS_VERSION ||
  now.getTime() - source.checkedAt.getTime() > STALE_AFTER_MS ||
  (latestPushedAt !== null && latestPushedAt > source.checkedAt);

/**
 * pending until the worker has run the expansion; `not_expandable` for an organisation or a profile GitHub does not have;
 * `expanded` with 0 queued also means the candidate's 2 repositories were already used (or none qualified).
 */
export const PROFILE_EXPANSION_STATUSES = ['pending', 'expanded', 'not_expandable'] as const;
export type ProfileExpansionStatus = (typeof PROFILE_EXPANSION_STATUSES)[number];

/** The most repositories read from the profiles of one candidate, all together. */
export const PROFILE_REPOSITORY_CAP = 2;

/** A repository GitHub lists for a user, as the reader sees it. */
export type OwnedRepository = {
  name: string;
  fork: boolean;
  archived: boolean;
  private: boolean;
  /** In KB, 0 for an empty repository. */
  size: number;
  pushedAt: Date | null;
  /** What the owner says it is, for choosing only (AIV-P2): never stored, logged or read as evidence. */
  language: string | null;
  description: string | null;
  topics: readonly string[];
};

const REPOSITORY_NAME = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;

/** How many of the job's skills (canonical names) the repository's own description of itself names (AIV-P2-158). */
const relevance = (r: OwnedRepository, wanted: ReadonlySet<string>) => {
  // Names and topics cannot hold spaces, so "github-actions" is read hyphenated and as two words.
  const labels = [r.name, ...r.topics].join(' ');
  const named = [
    ...extractSkills([labels, r.description, r.language].join(' ')),
    ...extractSkills(labels.replace(/[-_]/g, ' ')),
  ];
  return new Set(named.map(canonicalize).filter((s) => wanted.has(s))).size;
};

/**
 * A profile's own public work (no fork, no archived, no empty or private repository): the ones naming more of the
 * wanted skills first, then newest push.
 */
export const chooseProfileRepositories = (
  repositories: readonly OwnedRepository[],
  wanted: ReadonlySet<string>,
): string[] =>
  repositories
    .filter(
      (r) =>
        !r.fork &&
        !r.archived &&
        !r.private &&
        r.size > 0 &&
        r.pushedAt !== null &&
        REPOSITORY_NAME.test(r.name) &&
        !r.name.endsWith('.git'),
    )
    .map((r) => ({ r, matched: relevance(r, wanted) }))
    .toSorted((a, b) => b.matched - a.matched || (b.r.pushedAt?.getTime() ?? 0) - (a.r.pushedAt?.getTime() ?? 0))
    .map(({ r }) => r.name);
