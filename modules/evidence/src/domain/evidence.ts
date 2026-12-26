// Everything a score can rest on (AIV-P1-024): where a piece of evidence came from, the excerpt it cites, how far it
// is confirmed (provenance), how much it can carry (strength) and what it does not show (limit). The values are the
// ones `ProvenanceTag` and `StrengthMeter` of @credalent/ui take, so a screen passes them through unchanged.

export const SOURCE_KINDS = [
  'cv',
  'repository',
  'document',
  'shipped_product',
  'reference_call',
  'portal_submission',
  'interview_note',
  // Asked for by name on an evidence request (AIV-P1-561, domain/credentials.ts).
  'assessment',
  'portfolio',
  'certification',
] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** Independently corroborated, Candidate-submitted, Claim awaiting validation, Contradictory, To check in interview. */
export const PROVENANCES = ['corroborated', 'submitted', 'claim', 'contradictory', 'awaiting-defence'] as const;
export type Provenance = (typeof PROVENANCES)[number];

/**
 * The Rubric page's scoring definitions. Strong: real work, authorship clear, checked by a second source. Medium: real
 * work, but authorship or scale is unclear. Supporting: an indirect signal (a reference, a talk, a public post).
 * Claim only: stated, with nothing to inspect; it counts zero in the backed score (scoring, AIV-P1-030).
 */
export const STRENGTHS = ['strong', 'medium', 'supporting', 'claim'] as const;
export type Strength = (typeof STRENGTHS)[number];

/** Who was called for a reference, by role only: never a name or contact (AGENTS.md 1.2). */
export const REFERENCE_ROLES = ['manager', 'peer', 'direct_report', 'client', 'other'] as const;
export type ReferenceRole = (typeof REFERENCE_ROLES)[number];

/** Provenances that are still only the candidate's word: never stronger than Supporting. */
const UNPROVEN: readonly Provenance[] = ['claim', 'awaiting-defence'];
const UNPROVEN_STRENGTHS: readonly Strength[] = ['supporting', 'claim'];

/**
 * Whether an item is only the candidate's word, so whatever cites it is labelled a claim (AGENTS.md 1.6): a CV, an
 * unproven provenance, or "Claim only", such as a note typed in the evidence portal. An interviewer's note never is: its
 * "Claim only" is how a weakening is stored, and the word is the interviewer's.
 */
export const isCandidatesWord = (item: {
  provenance: Provenance;
  strength: Strength;
  source: { kind: SourceKind };
}): boolean =>
  item.source.kind !== 'interview_note' &&
  (item.source.kind === 'cv' || UNPROVEN.includes(item.provenance) || item.strength === 'claim');

export const INTERVIEW_SUMMARY_LIMIT = "The interviewer's summary of the interview: their word, not inspected work.";
/** A scorecard's Not shown (AIV-P1-473): the interviewer's finding, never the candidate's claim. */
export const SCORECARD_FINDING_LIMIT =
  "The interviewer's finding: not shown in the interview. It adds nothing to what is backed by evidence.";
/** A scorecard's Clearly or Strongly shown (owner decision of 12 Dec 2026, AIV-P1-472): "shown in interview". */
export const SCORECARD_NOTE_LIMIT = 'One interviewer saw this in the interview. Not checked by a second source.';
// Rewording a limit below: append the old text here too, or findings already stored read as claims again.
/**
 * The limits only the interviewer's own write-up is stored with (`recordInterviewSummary`): a meeting summary's, a
 * scorecard's Not shown, and a scorecard note's before 12 Dec 2026, so dev data stored then still reads as a finding.
 */
export const INTERVIEW_FINDING_LIMITS: readonly string[] = [
  SCORECARD_FINDING_LIMIT,
  INTERVIEW_SUMMARY_LIMIT,
  "The interviewer's note on their scorecard: their word, not inspected work.",
];

/**
 * An interviewer's "Not shown" (AIV-P1-473): their write-up stored as a claim. It is the interviewer's finding, never
 * the candidate's claim: no claim label, no claim limit, never asked for as an open claim. Told apart by who wrote it
 * (its limit), never by its strength: a claim the mapping reads from an interview note is the candidate's and stays one.
 */
export const isInterviewFinding = (item: {
  provenance: Provenance;
  limit: string;
  source: { kind: SourceKind };
}): boolean =>
  item.source.kind === 'interview_note' && item.provenance === 'claim' && INTERVIEW_FINDING_LIMITS.includes(item.limit);

/** Where evidence came from: a link, a stored file, or neither (a reference call, interview notes). */
export type EvidenceSource = {
  id: string;
  workspaceId: string;
  candidateId: string;
  kind: SourceKind;
  /** How the citation names it: "llm-eval-harness", "CV", "Reference call". */
  label: string;
  url: string | null;
  blobFileId: string | null;
  capturedAt: Date;
  /** When and how it was last checked ("Commit history"); null while unchecked. */
  checkedAt: Date | null;
  checkMethod: string | null;
  synthetic: boolean;
  createdAt: Date;
  /** The SimHash of the source's text (domain/fingerprint.ts); null when there was no text or too little signal. */
  textFingerprint: string | null;
};

/**
 * What a recruiter may read of a source to name it (AIV-P1-133): never an excerpt, a file id or an address, so another
 * applicant's work is cited by its kind, label and date only.
 */
export type SourceDescription = Pick<EvidenceSource, 'id' | 'candidateId' | 'kind' | 'label' | 'capturedAt'>;

/**
 * A link from an item to a competency of a job's rubric (ids of the jobs module, opaque here), with the level 0–5 the
 * item shows for that competency (AIV-P1-030 scores it; 0 shows nothing).
 */
export type CompetencyLink = { jobId: string; competencyId: string; level: number };

export type EvidenceItem = {
  id: string;
  workspaceId: string;
  sourceId: string;
  candidateId: string;
  /** The exact text the evidence rests on: "authored 412 of 460 commits". */
  excerpt: string;
  /** Where in the source: "page 2", a commit range; null when the excerpt is the whole source. */
  excerptSpan: string | null;
  provenance: Provenance;
  strength: Strength;
  /** What this evidence does not show (AGENTS.md 1.6). */
  limit: string;
  /**
   * A CV role's dates exactly as the CV writes them, and where ("page 1"): their own cited span, part of the role's
   * claim (AIV-P1-251). Null or absent on every other item.
   */
  dateExcerpt?: string | null;
  dateExcerptSpan?: string | null;
  synthetic: boolean;
  createdAt: Date;
};

/**
 * Field names in this module's contract that hold candidate personal data (AGENTS.md 1.2), for the telemetry scrubber
 * (AIV-P0-018) to register once apps/web first builds this module (as instrumentation.ts does for candidates).
 * Never log them.
 */
export const PERSONAL_DATA_FIELDS = [
  'label',
  'url',
  'checkMethod',
  'excerpt',
  'excerptSpan',
  // A CV's whole text, kept so the same file is read once (AIV-P1-754).
  'read',
  // A CV role's dates and where they are written (AIV-P1-251).
  'dateExcerpt',
  'dateExcerptSpan',
  'limit',
  'githubLogin',
  'emails',
  // The paths of a candidate's repository chosen to read (AIV-P1-193).
  'codeSelection',
  'repository',
  'mergedBy',
  // Repository file paths and what was found in them (AIV-P1-072).
  'path',
  'detail',
  'citations',
  // "What would change this" items carry the model's words about the candidate (AIV-P1-027).
  'changes',
  // Reference call notes and a person's resolution of a contradiction (AIV-P1-029).
  'notes',
  'resolutionNote',
  'resolutionLimit',
] as const;

const MESSAGES = {
  source_kind: 'The source kind is not one of the listed kinds',
  source_label: 'Name the source',
  source_url: 'A source link must be an https address',
  repository_url: 'A repository link must be https://github.com/ followed by the owner and the repository',
  github_login: 'The GitHub login is not valid',
  excerpt: 'Quote the excerpt the evidence rests on',
  no_items: 'Record at least one item the source backs',
  provenance: 'The provenance is not one of the listed values',
  strength: 'The strength is not one of the listed values',
  claim_strength: 'A claim cannot be stronger than Supporting',
  limit: 'State what this evidence does not show',
  level: 'A level is a whole number from 0 to 5',
  not_found: 'No such evidence item',
  flag_not_found: 'No such flag',
  resolution: 'Choose a reason from the list',
  not_synthetic: 'Only a synthetic workspace holding only synthetic evidence can be purged.',
  nothing_to_request: 'Nothing rests on a claim for this job',
  not_assessed: 'Assess this candidate fully first',
  request_not_found: 'No such evidence request',
  request_status: 'This request cannot move to that status',
  open_request: 'This candidate already has an open request for this job',
  not_on_rubric: "That competency is not on the job's approved rubric",
  link_not_requestable: 'Only a CV link that could not be read can be asked about',
  skill_asked: 'This skill was already asked of this candidate',
  questions: 'Check the questions: a request holds at most 15, each within its limits',
  fact_asks: 'Choose from salary, notice period, right to work, location and shifts',
  request_item: 'No such item on this request',
  item_wording: 'Write the wording in 1 to 500 characters',
  reference_role: 'Choose the role of the person called from the list',
  overlap_order: 'The overlap must start before it ends.',
  overlap_future: 'The overlap cannot end in the future.',
  reference_claim: "Choose a claim from this candidate's evidence.",
  reference_details: 'Check the reference details.',
  called_on: 'Give the date of the call',
  resolution_note: 'Write a note on how the contradiction was resolved',
  comparison_not_found: 'No such contradiction',
  level_reason: 'Give the reason for this level',
  standing: 'Choose one of the two sources, or both',
  credential: 'Check the issuer, name, date and verification link',
  credential_confirmed: 'The issuer already confirmed this certificate',
  work_review: 'Choose a rating and quote the passage you rely on',
  work_quote: "Quote words from the candidate's answer.",
  work_reviewed: 'This work sample was reviewed already',
  cv_not_found: 'No such CV',
  not_retryable: 'Only a CV that could not be read or assessed can be tried again',
} as const;

export type EvidenceErrorCode = keyof typeof MESSAGES;

/** A refused evidence operation. The message never repeats the value that was refused (AGENTS.md 1.2). */
export class EvidenceError extends Error {
  readonly code: EvidenceErrorCode;
  constructor(code: EvidenceErrorCode) {
    super(MESSAGES[code]);
    this.name = 'EvidenceError';
    this.code = code;
  }
}

const isOneOf = <T extends string>(list: readonly T[], value: string): value is T => list.includes(value as T);

// shortcut: no rule ties the kind to its locator (a repository needs a url; not both url and blobFileId); it arrives with
// the readers that set them (AIV-P1-026, AIV-P1-028).
/** Throws `EvidenceError` unless the source can be stored. */
export function checkSource(source: Pick<EvidenceSource, 'kind' | 'label' | 'url'>): void {
  if (!isOneOf(SOURCE_KINDS, source.kind)) throw new EvidenceError('source_kind');
  if (!source.label.trim()) throw new EvidenceError('source_label');
  // https only, so a stored link can never become a javascript: or plain-http link on a screen.
  if (source.url !== null && URL.parse(source.url)?.protocol !== 'https:') throw new EvidenceError('source_url');
}

/** Throws `EvidenceError('level')` unless the link's level is a whole number from 0 to 5. */
export function checkLink(link: Pick<CompetencyLink, 'level'>): void {
  if (!Number.isInteger(link.level) || link.level < 0 || link.level > 5) throw new EvidenceError('level');
}

/** Throws `EvidenceError('no_items')` when a source backs nothing: evidence is the items, not the source alone. */
export function checkItems(items: readonly unknown[]): void {
  if (items.length === 0) throw new EvidenceError('no_items');
}

/** Throws `EvidenceError` unless the item can be stored: closed lists, a limit, and a claim at most Supporting. */
export function checkItem(item: Pick<EvidenceItem, 'excerpt' | 'provenance' | 'strength' | 'limit'>): void {
  if (!item.excerpt.trim()) throw new EvidenceError('excerpt');
  if (!isOneOf(PROVENANCES, item.provenance)) throw new EvidenceError('provenance');
  if (!isOneOf(STRENGTHS, item.strength)) throw new EvidenceError('strength');
  if (UNPROVEN.includes(item.provenance) && !UNPROVEN_STRENGTHS.includes(item.strength))
    throw new EvidenceError('claim_strength');
  if (!item.limit.trim()) throw new EvidenceError('limit');
}
