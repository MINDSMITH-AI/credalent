// A job and its own versioned rubric (AIV-P1-005). Assessment reads only the approved version; editing an approved
// rubric starts a new version, and the approved one stays in force until the new one is approved.
import { ForbiddenError } from '@credalent/workspaces';
import type { ApplicationDays, ApplicationDaysInput } from './applications.ts';
import { isOffered, isRegionalHint, nameKey, type CatalogueVersion } from './catalogue.ts';
import { LANGUAGE_NAMES } from './languages.ts';
import { jobFactsSchema, type JobFacts } from './job-facts.ts';
import { senioritySchema, type Seniority } from './seniority.ts';

/** Must list exactly the `job_stage_check` values (infrastructure/schema.ts); changing it needs a new migration. */
export const JOB_STAGES = ['defining_rubric', 'collecting_evidence', 'round_1', 'decision', 'closed'] as const;
export type JobStage = (typeof JOB_STAGES)[number];

/** Must list exactly the `rubric_version_status_check` values (infrastructure/schema.ts). */
export const RUBRIC_STATUSES = ['draft', 'awaiting_approval', 'approved', 'superseded', 'returned'] as const;
export type RubricStatus = (typeof RUBRIC_STATUSES)[number];

export const COMPETENCY_TYPES = ['mandatory', 'desirable'] as const;
/** Must list exactly the `competency_origin_check` values (infrastructure/schema.ts); a new one needs a migration. */
export const COMPETENCY_ORIGINS = [
  'from_description',
  'suggested_by_aivera',
  'added_by_recruiter',
  'domain_pack',
] as const;

/** What a job's next deadline is for (AIV-P2-018). Must list exactly the `job_next_deadline_check` values. */
export const DEADLINE_KINDS = ['shortlist', 'decision'] as const;
export type DeadlineKind = (typeof DEADLINE_KINDS)[number];
/** A job's next deadline: a calendar day (`YYYY-MM-DD`, in the workspace's time zone) and what is due on it. */
export type NextDeadline = { on: string; kind: DeadlineKind };

/** A job's contract and work pattern, shown to candidates (AIV-P1-374). Must list exactly the `job_*_check` values. */
export const CONTRACTS = ['permanent', 'fixed_term', 'freelance'] as const;
export type Contract = (typeof CONTRACTS)[number];
export const WORK_PATTERNS = ['on_site', 'hybrid', 'remote'] as const;
export type WorkPattern = (typeof WORK_PATTERNS)[number];

/** Integer minor units and an ISO currency (AGENTS.md 3.8). Stored as int4, so at most 2,147,483,647. */
export type PayBand = { minMinor: number; maxMinor: number; currency: string };

export type Job = {
  id: string;
  workspaceId: string;
  title: string;
  /** A job type key of the catalogue (ADR-013); a retired one stays valid on the job. */
  jobType: string;
  description: string;
  team: string | null;
  /** Opaque id of a `workspaces.client`; null is the team's own job (ADR-009). */
  clientId: string | null;
  location: string | null;
  /** Opaque user id of the workspace member who owns the hiring decision. */
  hiringOwnerUserId: string | null;
  stage: JobStage;
  /** The stage a closed job was closed from, which reopening returns it to (AIV-P1-206); null unless closed. */
  stageBeforeClose: JobStage | null;
  published: boolean;
  /** How the candidate site names the employer, e.g. "A BNPL fintech"; never the client's name. Set on publishing. */
  publicDescriptor: string | null;
  /** When the job was last published; null until it first is. */
  publishedAt: Date | null;
  /** Stated on publishing for candidates (AIV-P1-374); null when not stated. */
  contract: Contract | null;
  workPattern: WorkPattern | null;
  payBand: PayBand | null;
  /** Demo and test jobs (AGENTS.md 1.1). */
  synthetic: boolean;
  createdBy: string;
  createdAt: Date;
  /** When the job entered its current stage (AIV-P2-018): its creation until the stage first changes. */
  stageChangedAt: Date;
  /** When it was closed (AIV-P2-016); null while open, and for a job closed before this was recorded. */
  closedAt: Date | null;
  /** Set from the job page (AIV-P2-018); null when none is set. */
  nextDeadline: NextDeadline | null;
  /** When public applications open and close (AIV-P3-017): calendar days, null for no limit (`applicationsState`). */
  applicationsOpenOn: string | null;
  applicationsCloseOn: string | null;
  /** The seniority it is for (AIV-P1-556); null is "Seniority: not set". Shapes the draft's levels, never the ranking. */
  seniority: Seniority | null;
  /** The workspace library revision the job was created under (AIV-P1-559); null when there was none (or before it). */
  libraryRevision?: number | null;
  /** The public address from creation (AIV-P1-668); null for a job made before it, until the backfill. */
  publicSlug: string | null;
  /** A recruiter hid the job from the candidate site (AIV-P1-668); it is never listed while true. */
  hiddenFromCandidates: boolean;
  /** The recruiter asked for the candidate's own code to be read (AIV-P1-194); off unless a person turned it on. */
  codeReading?: boolean;
  /** The recruiter's own notes on the job (AIV-P1-670); never shown to candidates, never read by ranking. Absent or null: none. */
  notes?: string | null;
  /** What the description states beyond these columns (AIV-P1-687): recruiter-only, never published or ranked. */
  facts?: JobFacts | null;
};

export type Competency = {
  name: string;
  /** The recruiter's words, about the candidate: the candidate site never reads this field (AIV-P1-374). */
  evidenceExpected: string;
  /**
   * What candidates read ("A search system you built"); absent or null shows a fallback. Set from `evidenceExpected`
   * only when an approver confirmed the preview that shows it to them, never for a client's job (AIV-P1-781).
   */
  candidateEvidence?: string | null;
  weightPercent: number;
  levelNeeded: number;
  type: (typeof COMPETENCY_TYPES)[number];
  origin: (typeof COMPETENCY_ORIGINS)[number];
  /** The domain pack (AIV-P1-064) and catalogue version that seeded it: set exactly when `origin` is `domain_pack`. */
  packKey?: string | null;
  packVersion?: number | null;
};

export type RubricVersion = {
  id: string;
  workspaceId: string;
  jobId: string;
  version: number;
  status: RubricStatus;
  successStatement: string;
  changeNote: string | null;
  createdBy: string;
  createdAt: Date;
  approvedBy: string | null;
  approvedAt: Date | null;
  /** Who last sent it for approval (AIV-P1-014); the approval or return is reported to them. */
  submittedBy: string | null;
  /** The hiring owner's note when they returned it; cleared when it is sent again. */
  returnNote: string | null;
  /** Bumped on every save of a version not yet approved; a save from an older copy is refused (AIV-P1-013). */
  revision: number;
  /** The published catalogue version it was seeded from, for its code anchors (AIV-P1-190); null before then. */
  // shortcut: versions saved before AIV-P1-190 stay null and show no anchors until a recruiter saves the rubric again
  // (a migration backfill runs under FORCE RLS with no workspace set, so it would update nothing); backfill per
  // workspace if a pilot job needs anchors on an older rubric.
  catalogueVersion: number | null;
  /** The workspace library revision its skill snapshot was taken at, set on approval (AIV-P1-560); null without skills. */
  libraryRevision?: number | null;
};

/** A version with its competencies in position order. */
export type Rubric = RubricVersion & { competencies: Competency[] };

const MESSAGES = {
  title: 'Enter the job title.',
  job_type: 'Unknown job type.',
  pay_band: 'The pay band needs a minimum no higher than its maximum and a three-letter currency.',
  client_not_found: 'That client is not in this workspace.',
  no_competencies: 'A rubric needs at least one competency.',
  competency_name: 'Every competency needs a name.',
  weight: 'Each weight is a whole percentage from 1 to 100.',
  weights_total: 'Weights must total 100%.',
  level: 'The level needed is a whole number from 1 to 5.',
  domain_pack: 'A competency from a domain pack names its pack and version, and no other competency does.',
  regional_desirable: 'Regional knowledge is shown through evidence, so it can only be desirable.',
  not_found: 'That job or rubric version was not found.',
  version_status: 'This rubric version cannot move to that status.',
  stale: 'This rubric changed since you opened it. Reload to see the latest.',
  return_note: 'Write a note of up to 1,000 characters saying what to change.',
  approve_reason: 'Write why you are approving this scoring guide, in up to 500 characters.',
  rubric_not_approved: 'Publish after the rubric is approved.',
  stage_needs_rubric: 'Approve the rubric before moving the job on.',
  not_synthetic: 'Only a synthetic workspace holding only synthetic jobs can be purged.',
  public_descriptor: 'Describe the employer for candidates, without its name, in up to 80 characters.',
  names_client: "The job's title, place or competencies name its client. Change them before candidates can see it.",
  reason: 'Say why, in up to 500 characters.',
  deadline: 'A deadline is a real calendar day with what is due on it: a shortlist or a decision.',
  application_day: 'An application day is a real calendar day.',
  application_days_order: 'The closing day cannot be before the opening day.',
  application_close_past: 'Choose a closing day that is today or later.',
  not_in_queue: 'This listing is no longer waiting for a decision. Reload to see the queue.',
  already_appealed: 'This decision has already been appealed.',
  appeal_window: 'The time to appeal this decision has passed.',
  appeal_own: 'Another operator decides this appeal, because you made the first decision.',
  seniority: 'Choose a seniority level from its own track.',
  facts: 'Check the job details: a number, currency or length is out of range.',
  skill_unknown: 'That skill is not in the catalogue or this workspace library.',
  skill_duplicate: 'A skill can be required once.',
  skill_competency: 'A skill sits under at least one competency of this scoring guide.',
  skill_level: 'A skill needs a level from 1 to 5, mandatory or desirable.',
  skill_weight: 'Each skill weight is a whole percentage from 1 to 100.',
  skill_weights_mixed: 'Set a weight on every skill, or on none.',
  skill_weights_total: 'Skill weights must total 100',
  skill_upgrade: 'There is nothing to upgrade to.',
  skill_upgrade_open: 'Approve or discard the open version before upgrading.',
  skill_upgrade_stale: 'The catalogue has a newer version than the one you reviewed. Review the new preview.',
  skill_limit: 'A scoring guide can require up to 50 skills.',
} as const;

export type JobErrorCode = keyof typeof MESSAGES;

/**
 * Refused because the job is closed (AIV-P1-478): nothing is added to it or sent from it until a person reopens it.
 * A `ForbiddenError`, so every caller that maps a refusal to HTTP 403 maps this one too; `jobId` (opaque) lets the web
 * app send a stale tab to the job's page, which says the job is closed (AIV-P1-517).
 */
export class JobClosedError extends ForbiddenError {
  readonly jobId: string | null;
  constructor(jobId: string | null = null) {
    super();
    this.name = 'JobClosedError';
    this.message = 'This job is closed. Reopen it to make changes.';
    this.jobId = jobId;
  }
}

/**
 * Throws `JobClosedError` for a closed job (AIV-P1-478). Every command that adds to a job or contacts someone about it
 * calls it with the stored job; viewing, exporting, recording a decision and revoking a link do not.
 */
export function assertJobOpen(job: { stage?: string; id?: string; jobId?: string } | null | undefined): void {
  if (job?.stage === 'closed') throw new JobClosedError(job.id ?? job.jobId ?? null);
}

/** A refused jobs operation. */
export class JobError extends Error {
  readonly code: JobErrorCode;
  constructor(code: JobErrorCode) {
    super(MESSAGES[code]);
    this.name = 'JobError';
    this.code = code;
  }
}

/**
 * Throws unless the competencies form a valid rubric: named, weights 1–100 totalling 100, levels 1–5, a pack and its
 * version exactly on `domain_pack` competencies, and a regional hint only ever desirable (AGENTS.md 1.5). A pack is one
 * the published catalogue offers, at a version no newer than the published one; a retired pack only on a competency
 * `kept` (the rubric's latest stored version) already holds with it (ADR-013 point 7).
 */
export function assertValidCompetencies(
  competencies: Competency[],
  catalogue: CatalogueVersion,
  kept: readonly Competency[] = [],
): void {
  if (competencies.length === 0) throw new JobError('no_competencies');
  for (const c of competencies) {
    if (!c.name.trim()) throw new JobError('competency_name');
    if (!Number.isInteger(c.weightPercent) || c.weightPercent < 1 || c.weightPercent > 100)
      throw new JobError('weight');
    if (!Number.isInteger(c.levelNeeded) || c.levelNeeded < 1 || c.levelNeeded > 5) throw new JobError('level');
    const packed = Boolean(
      c.packKey &&
      c.packVersion &&
      c.packVersion <= catalogue.version &&
      catalogue.packs.some(
        (p) => p.key === c.packKey && (isOffered(p) || kept.some((k) => k.packKey === c.packKey && k.name === c.name)),
      ),
    );
    if ((c.origin === 'domain_pack') !== packed) throw new JobError('domain_pack');
    // Knowing a market's rules is evidence of a skill, never a residency requirement, so it can never be mandatory.
    if (c.type !== 'desirable' && isRegionalHint(catalogue, c.name)) throw new JobError('regional_desirable');
  }
  if (competencies.reduce((sum, c) => sum + c.weightPercent, 0) !== 100) throw new JobError('weights_total');
}

/**
 * Weights scaled proportionally to total `total`, 100 unless given (AIV-P1-010, AIV-P1-082; Add a job holds the typed
 * weights and shares the rest, AIV-P1-289), by largest remainder: a weight whose share is under 1% gets 1%, the rest
 * share what is left, each rounded down, and the points still missing go one each to the largest remainders (earlier
 * first on a tie). So the total is exactly `total`, a heavier weight never ends lighter, and equal weights end within 1
 * of each other. Weights that already total it are kept as they are. Needs at most `total` weights.
 */
export function rebalanceWeights<C extends Pick<Competency, 'weightPercent'>>(competencies: C[], total = 100): C[] {
  let free = competencies.reduce((sum, c) => sum + c.weightPercent, 0);
  if (free === total) return competencies;
  // Pinning a weight to 1% lowers the others' shares, which can pin more: repeat until none changes.
  const pinned = new Set<number>();
  let left = total;
  for (let changed = true; changed;) {
    changed = false;
    for (const [i, c] of competencies.entries())
      if (!pinned.has(i) && c.weightPercent * left < free) {
        pinned.add(i);
        free -= c.weightPercent;
        left -= 1;
        changed = true;
      }
  }
  // Integer arithmetic only: a free weight's share, weight * left / free, as a whole part and a remainder.
  const parts = competencies.map((c, i) => {
    const scaled = c.weightPercent * left;
    return pinned.has(i) ? { c, whole: 1, rest: -1 } : { c, whole: Math.floor(scaled / free), rest: scaled % free };
  });
  const missing = total - parts.reduce((sum, p) => sum + p.whole, 0);
  // toSorted is stable, so on equal remainders the earlier competency gets the point.
  const extra = new Set(parts.toSorted((a, b) => b.rest - a.rest).slice(0, missing));
  return parts.map((p) => ({ ...p.c, weightPercent: p.whole + (extra.has(p) ? 1 : 0) }));
}

/**
 * A draft's weights in steps of 5 that still total 100 (AIV-P1-165): a drafted "13%" states a precision the draft does
 * not have. Each weight goes down to its multiple of 5, never under 5, and the steps still missing go one each to the
 * largest remainders (or come off the smallest), earlier first on a tie. Kept as they are when they do not total 100
 * or more than 20 competencies leave no room for 5 each. For a draft only: a save keeps the recruiter's own weights.
 */
export function roundWeightsToFives<C extends Pick<Competency, 'weightPercent'>>(competencies: C[]): C[] {
  const total = competencies.reduce((sum, c) => sum + c.weightPercent, 0);
  if (total !== 100 || competencies.length > 20) return competencies;
  const parts = competencies.map((c) => ({ c, steps: Math.max(1, Math.floor(c.weightPercent / 5)) }));
  const rest = (p: (typeof parts)[number]) => p.c.weightPercent - 5 * p.steps;
  let missing = 20 - parts.reduce((sum, p) => sum + p.steps, 0);
  for (; missing !== 0; missing -= Math.sign(missing)) {
    const up = missing > 0;
    // Strict comparison, so the earlier competency wins a tie. Taking a step off never empties one: some hold two.
    const pick = parts
      .filter((p) => up || p.steps > 1)
      .reduce((best, p) => ((up ? rest(p) > rest(best) : rest(p) < rest(best)) ? p : best));
    pick.steps += up ? 1 : -1;
  }
  return parts.map((p) => ({ ...p.c, weightPercent: p.steps * 5 }));
}

/**
 * The suggestions that repeat no drafted competency and no earlier suggestion, comparing names without case or extra
 * spaces (AIV-P1-009). The prompt asks for this too; code makes sure.
 */
export function newSuggestions<T extends { name: string }>(
  drafted: readonly { name: string }[],
  suggestions: T[],
): T[] {
  const seen = new Set(drafted.map((c) => nameKey(c.name)));
  // `seen.add` returns the set (truthy), so a kept name also blocks a later suggestion with the same name.
  return suggestions.filter((s) => !seen.has(nameKey(s.name)) && seen.add(nameKey(s.name)));
}

// shortcut: the languages in LANGUAGE_NAMES, and a name that is only about speaking one; give suggestions a
// kind in the draft prompt (with an eval run) when one slips through.
// A suggestion that is only about speaking a language: "Arabic and bilingual NLP" is a skill and stays.
const LANGUAGE_ONLY = new RegExp(
  `^(?:(?:fluent|professional|business|spoken|written) )?(${LANGUAGE_NAMES})(?: (?:language|communication|proficiency|fluency|skills?|spoken|written|and|verbal))*$`,
  'i',
);

/**
 * Drops a suggestion for a language the description already names (AIV-P1-688): "Missing from your description" must not
 * list "English language proficiency" when it says "English required". The model is asked this; code makes sure.
 */
export function unnamedLanguages<T extends { name: string }>(description: string, suggestions: T[]): T[] {
  const words = description.toLowerCase();
  return suggestions.filter((s) => {
    const language = LANGUAGE_ONLY.exec(s.name.trim())?.[1]?.toLowerCase();
    return !language || !words.includes(language);
  });
}

const INT4_MAX = 2_147_483_647;

export function assertValidPayBand(band: PayBand | null): void {
  if (!band) return;
  const { minMinor, maxMinor, currency } = band;
  if (!Number.isInteger(minMinor) || !Number.isInteger(maxMinor) || minMinor < 0 || minMinor > maxMinor)
    throw new JobError('pay_band');
  if (maxMinor > INT4_MAX) throw new JobError('pay_band');
  if (!/^[A-Z]{3}$/.test(currency)) throw new JobError('pay_band');
}

/** A version not yet approved is edited in place; once approved (or with none yet), an edit starts the next version. */
export const editsInPlace = (latest: Pick<RubricVersion, 'status'> | null) =>
  latest?.status === 'draft' || latest?.status === 'returned' || latest?.status === 'awaiting_approval';

/**
 * The change note for a new version (AIV-P1-013), from the approved competencies to the edited ones, matched by name:
 * "Cost and reliability raised from 15% to 20%; Product judgement lowered from 15% to 10%." Null when nothing changed.
 * shortcut: written in English and stored; store the change list and word it per locale when Arabic ships (AIV-P5-007).
 */
export function describeChanges(before: readonly Competency[], after: readonly Competency[]): string | null {
  const old = new Map(before.map((c) => [nameKey(c.name), c]));
  const changes = after.flatMap((c) => {
    const was = old.get(nameKey(c.name));
    if (!was) return [`${c.name} added`];
    return [
      was.weightPercent !== c.weightPercent &&
        `${c.name} ${c.weightPercent > was.weightPercent ? 'raised' : 'lowered'} from ${was.weightPercent}% to ${c.weightPercent}%`,
      was.levelNeeded !== c.levelNeeded &&
        `${c.name} level changed from ${was.levelNeeded} of 5 to ${c.levelNeeded} of 5`,
      was.type !== c.type && `${c.name} changed to ${c.type}`,
    ].filter((change) => change !== false);
  });
  const kept = new Set(after.map((c) => nameKey(c.name)));
  const removed = before.filter((c) => !kept.has(nameKey(c.name))).map((c) => `${c.name} removed`);
  const all = [...changes, ...removed];
  return all.length > 0 ? `${all.join('; ')}.` : null;
}

const TRANSITIONS: Partial<Record<RubricStatus, RubricStatus[]>> = {
  // A recruiter approves a draft or returned version directly (ADR-014); sending it to the hiring owner is optional.
  draft: ['awaiting_approval', 'approved'],
  returned: ['awaiting_approval', 'approved'],
  awaiting_approval: ['approved', 'returned'],
  approved: ['superseded'],
};

export function assertTransition(from: RubricStatus, to: RubricStatus): void {
  if (!TRANSITIONS[from]?.includes(to)) throw new JobError('version_status');
}

/** The longest note a hiring owner returns a version with; rubric_version_return_note_check repeats it. */
export const RETURN_NOTE_MAX = 1000;

/** Throws unless the note is 1 to 1,000 characters after trimming; returns it trimmed. */
export function validReturnNote(value: string): string {
  const note = value.trim();
  if (!note || note.length > RETURN_NOTE_MAX) throw new JobError('return_note');
  return note;
}

/** The longest reason an approver gives; the web form repeats it. */
export const APPROVAL_REASON_MAX = 500;

/** Throws unless the reason is 1 to 500 characters after trimming; returns it trimmed. */
export function validApprovalReason(value: string): string {
  const reason = value.trim();
  if (!reason || reason.length > APPROVAL_REASON_MAX) throw new JobError('approve_reason');
  return reason;
}

/** The fields a recruiter corrects after adding the job (AIV-P1-207). */
/**
 * The details a job page edits; `nextDeadline` (AIV-P2-018) and the application days (AIV-P3-017) left out keep the
 * job's.
 */
export type JobDetails = Pick<Job, 'title' | 'description' | 'location'> & {
  nextDeadline?: NextDeadline | null;
  /** Left out keeps the job's (AIV-P1-556). */
  seniority?: Seniority | null;
  /** Each left out keeps the job's (AIV-P1-687). */
  team?: string | null;
  facts?: JobFacts | null;
  /** Left out keeps the job's (AIV-P1-775). */
  workPattern?: WorkPattern | null;
} & ApplicationDaysInput;

/** The facts as given, or null when it states nothing; throws `JobError('facts')` for a value out of range. */
export function validFacts(value: unknown): JobFacts | null {
  if (value === null || value === undefined) return null;
  const parsed = jobFactsSchema.safeParse(value);
  if (!parsed.success) throw new JobError('facts');
  return Object.keys(parsed.data).length ? parsed.data : null;
}

// jsonb does not keep key order, so both sides are read through the schema, which does.
const factsKey = (facts: JobFacts | null | undefined) => JSON.stringify(facts ? jobFactsSchema.parse(facts) : null);

const same = (a: NextDeadline | null | undefined, b: NextDeadline | null | undefined) =>
  (a ?? null) === (b ?? null) || (!!a && !!b && a.on === b.on && a.kind === b.kind);

/** The seniority as given, or null; throws `JobError('seniority')` for a level of another track (AIV-P1-556). */
export function validSeniority(value: unknown): Seniority | null {
  if (value === null) return null;
  const parsed = senioritySchema.safeParse(value);
  if (!parsed.success) throw new JobError('seniority');
  return parsed.data;
}

const seniorityKey = (s: Seniority | null | undefined) => (s ? `${s.track}/${s.level}` : null);

/** The names of the details that differ, in field order; the audit records these, never the text. */
export const changedDetails = (job: JobDetails, next: JobDetails) =>
  (['title', 'description', 'location', 'nextDeadline', 'seniority', 'team', 'facts', 'workPattern'] as const).filter(
    (field) =>
      field === 'workPattern'
        ? next.workPattern !== undefined && (job.workPattern ?? null) !== next.workPattern
        : field === 'team'
          ? next.team !== undefined && (job.team ?? null) !== next.team
          : field === 'facts'
            ? next.facts !== undefined && factsKey(job.facts) !== factsKey(next.facts)
            : field === 'nextDeadline'
              ? next.nextDeadline !== undefined && !same(job.nextDeadline, next.nextDeadline)
              : field === 'seniority'
                ? next.seniority !== undefined && seniorityKey(job.seniority) !== seniorityKey(next.seniority)
                : job[field] !== next[field],
  );

/** A real `YYYY-MM-DD` calendar day ("2026-02-30" is not). */
const isDay = (value: string) => {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(`${value}T00:00:00Z`) : Number.NaN;
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === value;
};

/**
 * The application days as given; throws `JobError('application_day')` for one that is not a real day and
 * `JobError('application_days_order')` for a close day before the open day (job_application_days_check repeats it).
 */
export function validApplicationDays(days: ApplicationDays): ApplicationDays {
  const { applicationsOpenOn: open, applicationsCloseOn: close } = days;
  if ((open !== null && !isDay(open)) || (close !== null && !isDay(close))) throw new JobError('application_day');
  if (open !== null && close !== null && close < open) throw new JobError('application_days_order');
  return { applicationsOpenOn: open, applicationsCloseOn: close };
}

/** The deadline as given, or null; throws `JobError('deadline')` for a day that is not a real `YYYY-MM-DD` or an unknown kind. */
export function validDeadline(value: NextDeadline | null): NextDeadline | null {
  if (value === null) return null;
  if (!isDay(value.on) || !DEADLINE_KINDS.includes(value.kind)) throw new JobError('deadline');
  return { on: value.on, kind: value.kind };
}

export const REASON_MAX = 500;

/** A job's close or reopen reason, trimmed: 1 to REASON_MAX characters (AIV-P1-206). */
export function validReason(value: string): string {
  const reason = value.trim();
  if (!reason || reason.length > REASON_MAX) throw new JobError('reason');
  return reason;
}

/**
 * Who may approve or return a job's rubric (AIV-P1-014, ADR-014): the job's own hiring owner ('owner'), or an admin or
 * recruiter, who owns the job's rubric ('recruiter'). A hiring owner granted the job through its client, but not its
 * owner, may not. The role and job grant are checked by `rubric.approve` first; this narrows hiring owners to the one
 * named on the job. Audit entries from before ADR-014 may say 'admin_as_owner'.
 */
export const approvesAs = (
  role: string,
  userId: string,
  job: Pick<Job, 'hiringOwnerUserId'>,
): 'owner' | 'recruiter' | null =>
  job.hiringOwnerUserId === userId && (role === 'owner' || role === 'admin' || role === 'hiring_owner')
    ? 'owner'
    : role === 'owner' || role === 'admin' || role === 'recruiter'
      ? 'recruiter'
      : null;

/** The longest public descriptor ("A BNPL fintech", "A retail bank"); job_publication_check repeats it. */
export const PUBLIC_DESCRIPTOR_MAX = 80;

/**
 * What the candidate site shows of a job (AIV-P1-015). Built field by field from an allow-list: no weight, no client
 * name or id, no candidate, no score and no workspace id. The job description is left out: it is free text that can
 * name the client, and the publish preview does not list it as shown.
 */
export type PublicListing = {
  title: string;
  jobType: string;
  descriptor: string | null;
  location: string | null;
  // shortcut: a pay band has no period; the candidate site reads it as monthly (UAE norm), until a job states one.
  payBand: PayBand | null;
  /** "About the job" (AIV-P1-374): the job description; null for a client's job, whose description may name it. */
  description: string | null;
  contract: Contract | null;
  workPattern: WorkPattern | null;
  /**
   * `candidateEvidence` only: `evidenceExpected` that no approver confirmed for candidates never leaves (AIV-P1-374).
   * Null for every competency of a client's job, which shows the general sentence (owner, 31 Dec 2026, AIV-P1-781).
   */
  competencies: { name: string; candidateEvidence: string | null; levelNeeded: number }[];
} & ApplicationDays;

export const toPublicListing = (job: Job, competencies: readonly Competency[]): PublicListing => ({
  title: job.title,
  jobType: job.jobType,
  descriptor: job.publicDescriptor,
  location: job.location,
  payBand: job.payBand && {
    minMinor: job.payBand.minMinor,
    maxMinor: job.payBand.maxMinor,
    currency: job.payBand.currency,
  },
  // shortcut: a client's job publishes no description, which an agency's often names the client in (AGENTS.md 1.9);
  // publish it once a recruiter can write a candidate-facing description for a client's job.
  description: job.clientId ? null : job.description.trim() || null,
  contract: job.contract,
  workPattern: job.workPattern,
  applicationsOpenOn: job.applicationsOpenOn,
  applicationsCloseOn: job.applicationsCloseOn,
  competencies: competencies.map(({ name, candidateEvidence, levelNeeded }) => ({
    name,
    // SAFETY: an agency's evidence often names the client or its systems, so a client's job shows none (AGENTS.md 1.9).
    candidateEvidence: job.clientId ? null : candidateEvidence?.trim() || null,
    levelNeeded,
  })),
});

/**
 * The employer the candidate site shows for a job listed automatically (AIV-P1-668), or null when it is not listed: the
 * job is closed, past its close day (a hidden job is still written, unlisted, so its link works), the workspace has no name, or any text candidates would read names the
 * client of a client's job (AGENTS.md 1.9). A client's job shows the agency's name, never the client's.
 * shortcut: catches the client's literal name only, ignoring case (not "FalconPay" or an Arabic form); upgrade when
 * clients get aliases or Arabic names.
 */
export function autoListDescriptor(
  job: Pick<Job, 'stage' | 'applicationsCloseOn'>,
  o: { workspaceName: string; today: string; clientName: string | null; shown: PublicListing },
): { descriptor: string | null; namesClient: boolean } {
  const descriptor = o.workspaceName.trim().slice(0, PUBLIC_DESCRIPTOR_MAX).trim();
  if (job.stage === 'closed' || !descriptor) return { descriptor: null, namesClient: false };
  if (job.applicationsCloseOn !== null && job.applicationsCloseOn < o.today)
    return { descriptor: null, namesClient: false };
  const client = o.clientName?.trim().toLowerCase();
  const text = [
    o.shown.title,
    o.shown.location,
    descriptor,
    ...o.shown.competencies.flatMap((c) => [c.name, c.candidateEvidence]),
  ];
  if (client && text.some((t) => t?.toLowerCase().includes(client))) return { descriptor: null, namesClient: true };
  return { descriptor, namesClient: false };
}

/**
 * What approving a job's guide does to its place on the public Jobs page; null when it is not on it afterwards. `from`: the
 * later day its applications open, when it first shows there; null for at once.
 */
export type ApprovalListing = { place: 'goesPublic' | 'staysPublic'; from: string | null } | null;

/** What the approval preview says about the Jobs page (AIV-P1-781), by the rules the approval itself then applies. */
export function approvalListing(
  job: Job,
  competencies: readonly Competency[],
  o: { autoListing: boolean; workspaceName: string; clientName: string | null; today: string },
): ApprovalListing {
  if (job.hiddenFromCandidates) return null;
  // A job already listed keeps its own descriptor, and is hidden if its text now names the client.
  const workspaceName = job.published ? (job.publicDescriptor ?? '') : o.workspaceName;
  const shown = toPublicListing(job, competencies);
  const { descriptor } = autoListDescriptor(job, { ...o, workspaceName, shown });
  if (!descriptor) return null;
  const opens = job.applicationsOpenOn;
  const from = opens !== null && opens > o.today ? opens : null;
  return job.published ? { place: 'staysPublic', from } : o.autoListing ? { place: 'goesPublic', from } : null;
}

/** Throws unless the descriptor is 1 to 80 characters after trimming; returns it trimmed. */
export function validPublicDescriptor(value: string): string {
  const descriptor = value.trim();
  if (!descriptor || descriptor.length > PUBLIC_DESCRIPTOR_MAX) throw new JobError('public_descriptor');
  return descriptor;
}

/**
 * A rubric approval on the recruiter's desk (AIV-P1-014): waiting while the version awaits its hiring owner, done once
 * approved.
 */
export type RubricApproval = {
  jobId: string;
  title: string;
  hiringOwnerUserId: string | null;
  versionId: string;
  version: number;
  status: Extract<RubricStatus, 'awaiting_approval' | 'approved'>;
  approvedAt: Date | null;
  /** When it was last sent for approval, else created: how long it has waited (AIV-P2-017). */
  sentAt: Date;
};

/**
 * A rubric waiting for its recruiter's approval on My desk (AIV-P1-084, ADR-014): the job's open draft or returned
 * version, which an admin or recruiter approves directly.
 */
export type RubricToApprove = {
  jobId: string;
  title: string;
  version: number;
  status: Extract<RubricStatus, 'draft' | 'returned'>;
  /** When the version was created: how long it has waited (AIV-P2-017). */
  since: Date;
};

/** A job's rubric as the Jobs list shows it: whether a version is in force, and the latest version's status. */
export type RubricState = { approved: boolean; latest: RubricStatus | null };

/** What the job needs next (AIV-P1-006). */
export type NextAction =
  | { kind: 'approve_rubric' | 'rubric_approval_pending' | 'decide_shortlist' }
  | { kind: 'chase_evidence'; count: number };

/** Progress other modules report; null means not yet available, never a guessed "nothing to do" (AGENTS.md 1.7). */
export type JobProgress = { packReady: boolean | null; openEvidenceRequests: number | null };

/** The rubric comes first: nothing is assessed before it is approved (ADR-014). Null when nothing is known to do. */
export function nextAction(rubric: RubricState, progress: JobProgress): NextAction | null {
  if (rubric.latest === null || rubric.latest === 'draft' || rubric.latest === 'returned')
    return { kind: 'approve_rubric' };
  if (rubric.latest === 'awaiting_approval') return { kind: 'rubric_approval_pending' };
  if (progress.packReady) return { kind: 'decide_shortlist' };
  if (progress.openEvidenceRequests) return { kind: 'chase_evidence', count: progress.openEvidenceRequests };
  return null;
}

/** A row of the recruiter's Jobs list. */
export type DeskJob = Job & {
  rubric: RubricState;
  /** Evidence coverage in whole percent; null is not yet available. */
  coveragePercent: number | null;
  nextAction: NextAction | null;
};

/**
 * What every job page's header shows (AIV-P1-011): the job, its approved version and its latest version (the same one
 * when nothing newer is open). The assessed count is the assessment module's; the web app composes it (AIV-P1-099).
 */
export type JobHeader = {
  job: Job;
  approved: RubricVersion | null;
  latest: RubricVersion | null;
  /** The candidate site's slug while the job is published (AIV-P1-015, "View public listing"); null otherwise. */
  publicSlug: string | null;
};
