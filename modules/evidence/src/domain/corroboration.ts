// When evidence is "Independently corroborated" and when it is "Contradictory" (AIV-P1-029). Pure and deterministic.
// Nothing is called verified unless a second, independent origin supports the same competency; a contradiction is
// never averaged away: the items are withheld from the backed score until a person resolves it (AGENTS.md 1.5, 1.6).
import type { ReferenceClaim, StructuredReference } from './reference.ts';
import type { Provenance, SourceKind } from './evidence.ts';
import { precheckNumbers } from './numericCheck.ts';
import type { RepositoryVia } from './repository.ts';

/** One of the candidate's sources, with what decides whether its origin is independent of the candidate. */
export type OriginSource = {
  id: string;
  kind: SourceKind;
  /** A read repository whose measured commit history (AIV-P1-026) holds a commit that is not the candidate's. */
  sharedHistory: boolean;
  /** The measured commits or merged PRs match a proven account. Missing on older reads. */
  loginProven?: boolean;
  /** How the repository read came about: `cv_profile` when the CV's GitHub profile led to it (AIV-P1-183). */
  via: RepositoryVia | null;
  /** The read repository's owner, lower case; null for any other source. */
  owner: string | null;
  /** The merged pull requests this source holds (an upstream repository's source); empty for any other source. */
  pullRequests: readonly { repository: string; mergedBy: string | null; selfMerged: boolean }[];
};

/**
 * A pull request merged by someone else into a repository the candidate does not own: a second person judged the work.
 * `logins` are the candidate's own GitHub logins, lower case. A merger GitHub no longer names never counts.
 */
const mergedByAnotherMaintainer = (pr: OriginSource['pullRequests'][number], logins: readonly string[]): boolean =>
  !pr.selfMerged &&
  pr.mergedBy !== null &&
  !logins.includes(pr.mergedBy.toLowerCase()) &&
  !logins.includes(pr.repository.split('/')[0]?.toLowerCase() ?? '');

/**
 * Whether the source is an origin the candidate does not control: a measured commit history in a
 * repository someone else owns and someone else committed to, or an upstream repository every one of whose pull requests another maintainer merged
 * (one self-merge there means the candidate can merge their own work into it). CVs, documents, write-ups and portal
 * submissions are the candidate's own account, and so is a repository the CV's GitHub profile led to or one under a
 * login she supplied (AIV-P1-183); an interview note is not one of the ticket's independent origins (it records what
 * the candidate said), so it never corroborates either.
 */
// shortcut: published benchmarks and employer system records have no source kind yet; add them here with the kind. An
// organisation the candidate controls is not known (only her supplied logins and the CV's profile): its repository
// counts as another's once anyone else has a commit in it, and a commit's author is whatever its writer typed; treat
// them as hers once the candidate confirms her logins and organisations (AIV-P1-187).
export function isIndependent(source: OriginSource, logins: readonly string[]): boolean {
  if (source.kind !== 'repository' || !source.loginProven) return false;
  // SAFETY: her own GitHub account never confirms itself (AGENTS.md 1.6).
  if (source.via === 'cv_profile') return false;
  if (source.owner !== null && logins.includes(source.owner)) return false;
  if (source.pullRequests.length) return source.pullRequests.every((pr) => mergedByAnotherMaintainer(pr, logins));
  // SAFETY: a repository under another name where every commit is hers shows no second person: her own organisation
  // or second account never confirms her (AIV-P1-790, AGENTS.md 1.6).
  return source.sharedHistory;
}

/** A link the rules read: the competency, the source it cites and the provenance the mapping guards gave it. */
export type RuleLink = {
  competencyId: string;
  sourceId: string;
  provenance: Provenance;
  excerpt: string;
  level: number;
};

/** The origin of each source: its near-duplicate group (AIV-P1-071), or itself when it is in none. */
const originOf = (groups: readonly (readonly string[])[]) => (sourceId: string) => {
  const group = groups.findIndex((g) => g.includes(sourceId));
  return group >= 0 ? `group:${group}` : `own:${sourceId}`;
};

type ReferenceTarget = {
  origin: StructuredReference['origin'];
  sourceId: string;
  claims: readonly (Pick<ReferenceClaim, 'answer'> & { sourceId: string; competencies: string[]; excerpt: string })[];
};

/**
 * Each corroborated link, with the highest level it is confirmed at (AIV-P1-790): no bound (Infinity) for an independent
 * origin's own link and for the one item a reference confirms, else the highest level an independent origin shows on
 * the competency. A CV or any other claim always stays a claim.
 */
// shortcut: independent repository histories and upstream merges still corroborate per competency, bounded by level
// only; narrow them to the claim when claim matching supports code.
export function corroboratedItems<L extends RuleLink>(input: {
  links: readonly L[];
  sources: readonly OriginSource[];
  originGroups: readonly (readonly string[])[];
  logins: readonly string[];
  references?: readonly ReferenceTarget[];
  withheld?: ReadonlySet<string>;
}): Map<L, number> {
  const origin = originOf(input.originGroups);
  const independent = new Set(input.sources.filter((s) => isIndependent(s, input.logins)).map((s) => s.id));
  const excluded = new Set(
    input.sources.filter((s) => s.kind === 'interview_note' || s.kind === 'reference_call').map((s) => s.id),
  );
  const result = new Map<L, number>();
  const eligible = input.links.filter(
    (l) => l.provenance === 'submitted' && !excluded.has(l.sourceId) && !input.withheld?.has(l.sourceId),
  );
  for (const own of Map.groupBy(eligible, (l) => l.competencyId).values()) {
    const shown = own.filter((l) => independent.has(l.sourceId)).map((l) => l.level);
    if (new Set(own.map((l) => origin(l.sourceId))).size >= 2 && shown.length) {
      for (const l of own) result.set(l, independent.has(l.sourceId) ? Infinity : Math.max(...shown));
    }
  }
  for (const ref of input.references ?? []) {
    if (ref.origin !== 'nominated' || input.withheld?.has(ref.sourceId)) continue;
    for (const claim of ref.claims) {
      if (claim.answer !== 'confirmed' || origin(ref.sourceId) === origin(claim.sourceId)) continue;
      const matches = eligible.filter(
        (l) =>
          l.sourceId === claim.sourceId && l.excerpt === claim.excerpt && claim.competencies.includes(l.competencyId),
      );
      if (matches.length === 1 && matches[0]) result.set(matches[0], Infinity);
    }
  }
  return result;
}

export const COMPARISON_OUTCOMES = ['agreement', 'contradiction'] as const;
export type ComparisonOutcome = (typeof COMPARISON_OUTCOMES)[number];

/** How a comparison was decided: the numeric pre-check (AIV-P1-029) or the AI comparison (AIV-P1-078). */
export const COMPARISON_METHODS = ['numeric_precheck', 'ai'] as const;
export type ComparisonMethod = (typeof COMPARISON_METHODS)[number];

/**
 * Pairs of links on the same competency, from different origins, whose excerpts the numeric pre-check compared, by
 * index into `links`. A `not_settled` pair is for the AI comparison (AIV-P1-078); a settled one never reaches it.
 */
export function comparablePairs(
  links: readonly (RuleLink & { excerpt: string })[],
  originGroups: readonly (readonly string[])[],
): { a: number; b: number; outcome: ComparisonOutcome | 'not_settled' }[] {
  const origin = originOf(originGroups);
  const pairs: { a: number; b: number; outcome: ComparisonOutcome | 'not_settled' }[] = [];
  links.forEach((first, a) =>
    links.forEach((second, b) => {
      if (b <= a || first.competencyId !== second.competencyId) return;
      if (origin(first.sourceId) === origin(second.sourceId)) return;
      const outcome = precheckNumbers(first.excerpt, second.excerpt);
      if (outcome !== 'not_compared') pairs.push({ a, b, outcome });
    }),
  );
  return pairs;
}

/**
 * A comparison of two cited items' excerpts (AIV-P1-029). An unresolved contradiction shows both items as
 * "Contradictory" and keeps them out of the backed score; a person resolves it with a note, the limit the items then
 * state, and which source stands (AIV-P2-063): the other stays "Contradictory", or both count again when both stand.
 * An agreement is a recorded fact and changes nothing.
 */
export type Comparison = {
  id: string;
  workspaceId: string;
  candidateId: string;
  jobId: string;
  mappingId: string;
  competencyId: string;
  itemId: string;
  otherItemId: string;
  outcome: ComparisonOutcome;
  method: ComparisonMethod;
  resolvedBy: string | null;
  resolvedAt: Date | null;
  resolutionNote: string | null;
  resolutionLimit: string | null;
  /** The source a person's resolution let stand; null while open, or when both stand. */
  resolutionStandingSourceId: string | null;
  createdAt: Date;
};

/** A person's resolution, kept on a re-map when the same two excerpts of the same two sources contradict again. */
export type Resolution = Pick<
  Comparison,
  'resolvedBy' | 'resolvedAt' | 'resolutionNote' | 'resolutionLimit' | 'resolutionStandingSourceId'
>;

/**
 * The sources an open contradiction holds back from corroborating: both, except that when one side is the candidate's
 * answer to an evidence request (`answers`) only the answer is (AIV-P1-275): what she sent never takes away what she had.
 */
export const heldBack = (sourceIds: readonly string[], answers: ReadonlySet<string>): string[] =>
  sourceIds.some((id) => answers.has(id)) ? sourceIds.filter((id) => answers.has(id)) : [...sourceIds];

/** The source a resolution set aside: the other one when only one stands, else none. */
export const setAside = (r: Pick<Resolution, 'resolutionStandingSourceId'>, sourceIds: readonly string[]) =>
  r.resolutionStandingSourceId === null ? [] : sourceIds.filter((id) => id !== r.resolutionStandingSourceId);

/** The key of a pair of cited excerpts, the same in either order. */
export const pairKey = (a: { sourceId: string; excerpt: string }, b: { sourceId: string; excerpt: string }) =>
  [a, b]
    .map((x) => `${x.sourceId}\u0000${x.excerpt}`)
    .toSorted()
    .join('\u0001');

/**
 * A comparison as an item's provenance reads it: `withSubmission` when one of its two items comes from the candidate's
 * answer to an evidence request (a `portal_submission` source, AIV-P1-275).
 */
type ShownComparison = Comparison & { withSubmission?: boolean };

/** The item's contradictions still open: a person has not resolved them (AIV-P1-275, "Contradiction: check"). */
export const openContradictions = (itemId: string, comparisons: readonly ShownComparison[]) =>
  comparisons.filter(
    (c) => c.outcome === 'contradiction' && c.resolvedAt === null && (c.itemId === itemId || c.otherItemId === itemId),
  );

/**
 * The provenance and limit an item shows: "Contradictory" while a contradiction on it is open or a resolution let the
 * other source stand (so it counts nowhere), else its own. An open contradiction with the candidate's answer to an
 * evidence request takes nothing away (AIV-P1-275): both items keep their own provenance (the answer is a claim, so it
 * counts zero and may only widen "up to N if claims hold"), and the item reads "Contradiction: check" until a person
 * resolves it.
 */
export function shownAs(
  item: { id: string; sourceId: string; provenance: Provenance; limit: string },
  comparisons: readonly ShownComparison[],
): { provenance: Provenance; limit: string } {
  const own = comparisons.filter(
    (c) => c.outcome === 'contradiction' && (c.itemId === item.id || c.otherItemId === item.id),
  );
  // SAFETY: answering a request never makes a candidate look worse (AGENTS.md 1.6): a contradiction with what she
  // sent withholds nothing she had, until a person resolves it against her.
  if (openContradictions(item.id, own).some((c) => !c.withSubmission))
    return { provenance: 'contradictory', limit: item.limit };
  const latest = own.toSorted((x, y) => (y.resolvedAt?.getTime() ?? 0) - (x.resolvedAt?.getTime() ?? 0))[0];
  const limit = latest?.resolutionLimit ?? item.limit;
  const outvoted = own.some((c) => setAside(c, [item.sourceId]).length > 0);
  return { provenance: outvoted ? 'contradictory' : item.provenance, limit };
}
