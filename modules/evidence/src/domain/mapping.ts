// Evidence mapped to a job's competencies (AIV-P1-027): the deterministic guards after the model. Pure. The model only
// suggests a strength; these rules decide what is stored, and the lowest applicable cap wins. A gap is never negative
// evidence: it lowers nothing and is never a reason to reject (AGENTS.md 1.6).
import {
  NO_LOGIN_LIMIT,
  AUTHORSHIP_LIMIT,
  SHORT_HISTORY_LIMIT,
  strengthCapOf,
  type AuthorshipClass,
} from './repository.ts';
import type { Provenance, SourceKind, Strength } from './evidence.ts';
import { isTestPlan, type Citation, type GradeReason, type SkillGrade } from './skill-signals/classify.ts';

const RANK: Record<Strength, number> = { claim: 0, supporting: 1, medium: 2, strong: 3 };
const lowest = (...strengths: Strength[]) =>
  strengths.reduce((a, b) => (RANK[b] < RANK[a] ? b : a), 'strong' as Strength);

export const CLAIM_LIMIT = 'A claim until a document or a second source supports it.';
export const OWN_ACCOUNT_LIMIT = "The candidate's own account: a claim until a second, independent source supports it.";
/** The limit of a link the candidate sent for an evidence request (AIV-P1-500): nothing shows who made the page. */
export const ANSWER_LINK_LIMIT =
  'Authorship unclear: a link the candidate sent is a claim until a second, independent source supports it.';
/** The limit of real work no second source has checked (AIV-P1-273), and the check that would make it Strong. */
export const SECOND_SOURCE_LIMIT =
  'Real work with clear authorship, not yet checked by a second source: Medium until an independent source confirms it.';
/** The limit of the candidate's own account where an independent source shows less than it claims (AIV-P1-790). */
export const CONFIRMED_LEVEL_LIMIT =
  "The candidate's own account: a claim above the level an independent source shows for this competency.";
export const SECOND_SOURCE_CHANGE =
  'A second, independent source would make this Strong: a reference call from someone who saw the work, or a pull request another maintainer merged.';

/**
 * Each source kind other than a repository or a CV (AIV-P1-087), so a new kind cannot be added without a decision:
 * `cap`, the strongest it can back: nobody else can inspect how a document, a submission or a page the candidate
 * published was made, and a reference call or an interview note is an indirect signal (the Rubric page's Supporting);
 * `ownAccount`, written by the candidate, so alone it is a claim. Neither these nor an interview note is independent
 * of the candidate; only nominated references confirm specific claims. A CV is a claim by the claim rule.
 */
const KINDS: Record<Exclude<SourceKind, 'repository' | 'cv'>, { cap: Strength; ownAccount: boolean }> = {
  document: { cap: 'medium', ownAccount: true },
  shipped_product: { cap: 'medium', ownAccount: true },
  portal_submission: { cap: 'medium', ownAccount: true },
  reference_call: { cap: 'supporting', ownAccount: false },
  interview_note: { cap: 'supporting', ownAccount: false },
  // AIV-P1-561: a provider's result or a take-home is at most Medium (who did it is not observed); a certificate alone
  // is Low. Each is the candidate's own upload, so a claim until a second source, or the issuer, confirms it.
  assessment: { cap: 'medium', ownAccount: true },
  portfolio: { cap: 'medium', ownAccount: true },
  certification: { cap: 'supporting', ownAccount: true },
};

// shortcut: assumes the web and worker hosts' clocks agree within 2 s, and that a request stamped inside its own
// transaction (a contradiction resolved, a CV parsed, a portal answer) commits within 2 s of the stamp; stamp requests
// from the database clock at enqueue if pilot telemetry shows a coalesced request whose evidence its run missed.
/**
 * Clock skew allowed between worker replicas (AIV-P1-184): a run whose start is stamped this soon after a request may
 * have read the evidence before the request's was written.
 */
export const COALESCE_MARGIN_MS = 2_000;

/**
 * Whether a mapping request is already served (AIV-P1-184): the newest run for the same workspace, candidate and job
 * (the caller's query) started after the request was made, so it read every source the request was for.
 */
export const servedBy = (requestedAt: Date, newestRunAt: Date | null) =>
  newestRunAt !== null && newestRunAt.getTime() > requestedAt.getTime() + COALESCE_MARGIN_MS;

/** The highest level 0–5 a link can show under each ceiling: expert needs Strong; an indirect signal shows 2 at most. */
// shortcut: a first calibration of level against strength; revisit it with the pilot's rubric reviews.
export const LEVEL_CAP: Record<Strength, number> = { strong: 5, medium: 4, supporting: 2, claim: 1 };

/** One of the candidate's sources as the model saw it. */
export type MapSource = {
  id: string;
  kind: SourceKind;
  /** The repository read's authorship class; null when nothing was measured (or not a repository). */
  authorship: AuthorshipClass | null;
  /** Whether the repository read matched commits by a GitHub login the candidate proved; false for other kinds. */
  hasLogin: boolean;
  /** A repository whose whole history is SHORT_HISTORY_COMMITS commits or fewer (AIV-P1-790); false for other kinds. */
  shortHistory: boolean;
  /**
   * A note the candidate wrote on the upload page (AIV-P1-286): their own words with nothing to inspect, so every link
   * from it is a claim whatever the model labels it, and never an origin that corroborates (AGENTS.md 1.6).
   */
  claimOnly: boolean;
  /** A link the candidate sent for an evidence request, not a file or a note: its claim says "Authorship unclear". */
  answerLink: boolean;
  /** The limit its kind keeps whatever the model says (AIV-P1-561); absent for every other source. */
  limit?: string;
  /** A certificate a person confirmed on the issuer's verification page: no longer only the candidate's word. */
  issuerConfirmed?: boolean;
  /** Spans of the text the model saw that are declaration-level skill signals only (a manifest, a README, tests/). */
  declarationSpans: { start: number; end: number }[];
  /** Spans of a repository's text that are a document the candidate wrote (a test plan, AIV-P1-186): Medium at most. */
  documentSpans: { start: number; end: number }[];
  /** Spans of the grade lines that say the scan found nothing or could not tell: quoting one is no evidence at all. */
  noEvidenceSpans: { start: number; end: number }[];
  /** Spans of the comment lines in a repository's test files (AIV-P1-790): the candidate's own words, not code. */
  commentSpans: { start: number; end: number }[];
  /** Spans of a repository's test files (AIV-P1-186): code, and comments in the candidate's own words. */
  fileSpans: { start: number; end: number; path?: string; competencyIds?: readonly string[] }[];
  /** Each skill-grade line by skill (`blockEnd`: the end of its file citations): for the skill's competencies only. */
  gradeLines: { skill: string; quote: string; start: number; end: number; blockEnd: number }[];
};

/** A repository source's skill grade for one competency of the rubric version (AIV-P1-072). */
export type MapGrade = {
  sourceId: string;
  competencyId: string;
  skill: string;
  grade: SkillGrade;
  reason: GradeReason;
  filesInspected: number;
};

/** One link the model suggested, after the citation contract checked its quotes. */
export type ModelLink = {
  competencyId: string;
  strength: Strength;
  label: 'submitted' | 'claim';
  level: number;
  limit: string;
  citations: { sourceId: string; quote: string; start: number; end: number }[];
};

/** One citation of a model link, its span indexing the text the model saw for its source (AIV-P1-260). */
export type SourceLink = Omit<ModelLink, 'citations'> & { start: number; end: number };

/**
 * One source a mapping run sent to the model (AIV-P1-260): a hash of exactly what the model saw for it and what it was
 * mapped against, and the links the model gave for it. The quote is not stored again: it is cut from the same text.
 */
export type RunSource = { sourceId: string; fingerprint: string; links: SourceLink[] };

/**
 * A source's fingerprint: its text as `sourceText` built it (label, excerpts, grade lines, citation lines, test files),
 * the rubric version and the mapping prompt version. Any change to one maps the source again.
 * SAFETY: `REQUEST_SHAPE` is in it too (AIV-P1-549): links given when every source went in one request, where a
 * repository beside a CV was mostly labelled a claim, are never reused, so each candidate is mapped once more.
 */
const REQUEST_SHAPE = 'one source a request';
/** How links are asked for (AIV-P1-744): when it changes, everyone in play is mapped again (`createMappingRemapSweep`). */
// Raised when a guard changes what a stored link counts (AIV-P1-790): not in the fingerprint, so the sweep's runs reuse
// every unchanged source's links, with no mapping call, and only judge them again. A candidate whose links the guards
// change gets new items, so a job with skills maps theirs to its skills once more (assessment's skill fingerprint).
// 3: the code readings stored before the anchor rule are held to it (`holdReadings`, AIV-P1-796).
// 4: the run's event has assessment score again the skills that counted a comment (`quotesComment`, AIV-P1-797).
const GUARDS = 'guards 4';
export const mappingMethod = (promptVersion: string) => `${promptVersion}, ${REQUEST_SHAPE}, ${GUARDS}`;
export const sourceFingerprint = (
  hash: (input: string) => string,
  text: string,
  rubricVersionId: string,
  promptVersion: string,
) => hash(JSON.stringify([rubricVersionId, promptVersion, REQUEST_SHAPE, text]));

/** The model's links one per citation, by the source each cites, in the answer's order. */
export function linksBySource(links: readonly ModelLink[]): Map<string, SourceLink[]> {
  const by = new Map<string, SourceLink[]>();
  for (const { citations, ...link } of links)
    for (const { sourceId, start, end } of citations)
      by.set(sourceId, [...(by.get(sourceId) ?? []), { ...link, start, end }]);
  return by;
}

/** A run's stored links as the guards take them, source by source, each quote cut again from its source's text. */
export const modelLinksOf = (sources: readonly RunSource[], textOf: (sourceId: string) => string): ModelLink[] =>
  sources.flatMap(({ sourceId, links }) =>
    links.map(({ start, end, ...link }) => ({
      ...link,
      citations: [{ sourceId, quote: textOf(sourceId).slice(start, end), start, end }],
    })),
  );

export type MappedLink = {
  competencyId: string;
  sourceId: string;
  excerpt: string;
  start: number;
  end: number;
  strength: Strength;
  provenance: Provenance;
  level: number;
  limit: string;
  /** The lowest cap the guards found; below Strong, the link has headroom "What would change this" can name. */
  ceiling: Strength;
};

/** Why a suggested link was not stored. `unknown_competency` is a guard failure. */
export type DiscardReason =
  'unknown_competency' | 'unknown_source' | 'no_evidence_grade' | 'outside_request' | 'unmatched_authorship';

/** A skill grade's ceiling (the ticket's table); null for NO_EVIDENCE and UNABLE_TO_VERIFY: no link, a gap. */
export function gradeCap(grade: SkillGrade, reason: GradeReason): Strength | null {
  if (grade === 'STRONG') return 'strong';
  if (grade === 'PARTIAL') return reason === 'single_code_file' ? 'medium' : 'supporting';
  return null;
}

export const GRADE_LIMIT =
  "Measured from the repository's code by the skill scan: it shows use of the skill, not how well it was applied.";

// Before policy 3 a scan injected its own link. Corroboration could replace the original limit.
export const legacyScanCredit = (limit: string, excerpt: string) =>
  limit === GRADE_LIMIT ||
  (limit === SECOND_SOURCE_LIMIT && /^Skill signal [^\n]+: STRONG \(code_(?:files|corroborated)\)$/.test(excerpt));

const overlaps = (spans: readonly { start: number; end: number }[], start: number, end: number) =>
  spans.some((s) => start < s.end && s.start < end);

/**
 * The guards, per cited span (a link citing two sources is two links, each judged by its own source): competency
 * membership; a CV-sourced link above Supporting stored at Supporting as a claim and counted (`capped`); a quote of a "found nothing" scan line
 * rejected for any competency; a claim capped at Supporting (on a repository, a declaration is a claim and the model's
 * label counts only inside a test file); authorship, login, skill-signal, grade-line and declaration caps on
 * repositories; a cap per other kind (KINDS); the level capped by the source's caps (LEVEL_CAP); and never
 * "Independently corroborated", which only AIV-P1-029 sets. A link may leave here Strong and Candidate-submitted:
 * `settleProvenance` keeps it Strong only once it is corroborated.
 */
export function guardLinks(input: {
  competencyIds: readonly string[];
  sources: readonly MapSource[];
  grades: readonly MapGrade[];
  links: readonly ModelLink[];
  implementationRequired?: ReadonlySet<string>;
  /** A portal submission's source id → the competencies its evidence request asked about (AIV-P1-042). */
  requested?: ReadonlyMap<string, ReadonlySet<string>>;
}): { links: MappedLink[]; discarded: { competencyId: string; reason: DiscardReason }[]; capped: number } {
  const sources = new Map(input.sources.map((s) => [s.id, s]));
  const kept: MappedLink[] = [];
  const discarded: { competencyId: string; reason: DiscardReason }[] = [];
  // Counted once per link, however many CV lines it quotes.
  const cappedLinks = new Set<ModelLink>();
  // AIV-P1-562: repository-wide scan grades select work to inspect, never proficiency.
  for (const link of input.links)
    for (const citation of link.citations) {
      const discard = (reason: DiscardReason) => discarded.push({ competencyId: link.competencyId, reason });
      if (!input.competencyIds.includes(link.competencyId)) {
        discard('unknown_competency');
        continue;
      }
      const source = sources.get(citation.sourceId);
      if (!source) {
        discard('unknown_source');
        continue;
      }
      // SAFETY: a repository with no commit matched to the candidate (AIV-P1-459) shows nothing that is theirs: no link
      // from it is stored, not even a claim that would widen "up to N if claims hold", nor a STRONG grade's (AGENTS.md
      // 1.6). Links reused from an earlier run (AIV-P1-260) pass here again, so one stored before is dropped next run.
      if (source.authorship === 'unmatched') {
        discard('unmatched_authorship');
        continue;
      }
      // What the candidate sent for one ask backs only the competencies that ask named (AIV-P1-042).
      const asked = input.requested?.get(source.id);
      if (asked && !asked.has(link.competencyId)) {
        discard('outside_request');
        continue;
      }
      const cv = source.kind === 'cv';
      // SAFETY: a CV line is the candidate's own word (AIV-P1-467): one the model rates above Supporting is still a claim,
      // stored at Supporting by the claim ceiling below (so it counts zero, AGENTS.md 1.6), never dropped, and counted. The
      // model broke the prompt's CV rule on it, maybe obeying the CV, so its level is held to Supporting's too: an
      // instruction in a CV never widens "up to N if claims hold" past what a Supporting line can.
      const overRated = cv && RANK[link.strength] > RANK.supporting;
      // SAFETY: a scan line saying a skill was not found (or could not be checked) is not evidence of anything: quoted
      // for any competency, even one with no grade of its own, it is dropped, never stored as a claim that widens
      // "up to N if claims hold" (AGENTS.md 1.6).
      if (overlaps(source.noEvidenceSpans, citation.start, citation.end)) {
        discard('no_evidence_grade');
        continue;
      }
      // SAFETY: a repository's declaration (its name, a README or manifest line, a grade line below STRONG) shows no use:
      // a claim whatever the model labels it, so it is never an origin that corroborates and counts (AGENTS.md 1.6).
      // Inside a test file a comment is the candidate's own prose: a quote touching a comment line is a claim whatever
      // the model labels it (AIV-P1-790), and the model's claim label stands for the rest. Any other repository line was
      // read from the work: Candidate-submitted whatever the label (the prompt's rule 3). Touching a declaration or a
      // comment at all is enough: a quote across two such lines is no more than either.
      const claim =
        cv ||
        source.claimOnly ||
        (source.kind === 'repository'
          ? (source.authorship !== null &&
              input.implementationRequired?.has(link.competencyId) &&
              !source.fileSpans.some(
                (f) =>
                  f.competencyIds?.includes(link.competencyId) &&
                  f.start + (f.path ? f.path.length + 2 : 0) <= citation.start &&
                  citation.end <= f.end,
              )) ||
            source.gradeLines.some((l) => citation.start < l.blockEnd && l.start < citation.end) ||
            overlaps(source.declarationSpans, citation.start, citation.end) ||
            overlaps(source.commentSpans, citation.start, citation.end) ||
            (link.label === 'claim' && overlaps(source.fileSpans, citation.start, citation.end))
          : link.label === 'claim');
      const caps: Strength[] = [];
      if (source.kind === 'repository') {
        // Unmeasured authorship (a merged pull request's upstream), or no GitHub login, is "authorship unclear".
        caps.push(source.authorship ? strengthCapOf(source.authorship, source.hasLogin) : 'medium');
        const grades = input.grades.filter((g) => g.sourceId === source.id && g.competencyId === link.competencyId);
        if (grades.length) {
          const best = grades.map((g) => gradeCap(g.grade, g.reason)).filter((c): c is Strength => c !== null);
          if (!best.length) {
            discard('no_evidence_grade');
            continue;
          }
          caps.push(best.reduce((a, b) => (RANK[b] > RANK[a] ? b : a)));
        }
        if (overlaps(source.declarationSpans, citation.start, citation.end)) caps.push('supporting');
        // SAFETY: a grade line and its file citations are measured for its skill: quoted for a competency not graded on
        // that skill, they show the skill exists, Supporting at most, never the competency at Strong.
        const lines = source.gradeLines.filter((l) => citation.start < l.blockEnd && l.start < citation.end);
        const graded = (skill: string) =>
          input.grades.some(
            (g) => g.sourceId === source.id && g.competencyId === link.competencyId && g.skill === skill,
          );
        if (lines.some((l) => !graded(l.skill))) caps.push('supporting');
        // SAFETY: a test plan is the candidate's own description of their work: never Strong, whatever else it quotes.
        if (overlaps(source.documentSpans, citation.start, citation.end)) caps.push('medium');
      } else if (source.kind !== 'cv') caps.push(KINDS[source.kind].cap);
      // SAFETY: commit counts cannot show who wrote code that arrived in one or two commits: never Strong (AIV-P1-790).
      // Outside `caps`: it bounds work that counts, never the level a claim may still widen "up to N" by.
      const ceiling = lowest(
        ...caps,
        ...(claim ? (['supporting'] as const) : []),
        ...(source.shortHistory ? (['medium'] as const) : []),
      );
      // A model quote of a grade line already backed, in whole or in part, is the same evidence: one link.
      const duplicate = kept.some(
        (k) => k.competencyId === link.competencyId && k.sourceId === source.id && k.start === citation.start,
      );
      if (duplicate) continue;
      const stored: MappedLink = {
        competencyId: link.competencyId,
        sourceId: source.id,
        excerpt: citation.quote,
        start: citation.start,
        end: citation.end,
        strength: lowest(link.strength, ceiling),
        provenance: claim ? 'claim' : 'submitted',
        // A claim's level is what it claims and counts only toward "up to N if claims hold": source caps bound it, not
        // the claim cap. Any other link's level is bounded by the strength it is stored at.
        level: Math.min(
          link.level,
          LEVEL_CAP[
            claim ? lowest(...caps, ...(overRated ? (['supporting'] as const) : [])) : lowest(link.strength, ceiling)
          ],
        ),
        limit: source.limit
          ? source.limit
          : claim
            ? source.answerLink
              ? ANSWER_LINK_LIMIT
              : CLAIM_LIMIT
            : source.shortHistory
              ? SHORT_HISTORY_LIMIT
              : source.kind === 'repository' && source.authorship && citation.quote.startsWith('authored ')
                ? source.hasLogin
                  ? AUTHORSHIP_LIMIT
                  : NO_LOGIN_LIMIT
                : link.limit,
        ceiling,
      };
      kept.push(stored);
      if (overRated) cappedLinks.add(link);
    }
  return { links: kept, discarded, capped: cappedLinks.size };
}

/**
 * Provenance and strength once corroboration is known (AIV-P1-029, AIV-P1-087): a corroborated Candidate-submitted link becomes "Independently corroborated" (the candidate's own account only where the level confirmed reaches its own, AIV-P1-790); otherwise one from the candidate's own account is a
 * claim, at most Supporting, so it counts zero in the backed score and only widens "up to N if claims hold" (AGENTS.md
 * 1.6). Then Strong is kept only by a corroborated link (AIV-P1-273, owner decision of 5 Dec 2026): the Rubric page's
 * Strong is "checked by a second source".
 */
export function settleProvenance<
  L extends Pick<MappedLink, 'competencyId' | 'sourceId' | 'provenance' | 'strength' | 'limit' | 'level' | 'ceiling'>,
>(
  links: readonly L[],
  sources: readonly Pick<MapSource, 'id' | 'kind' | 'answerLink' | 'limit' | 'issuerConfirmed'>[],
  /** `corroboratedItems`' answer: each corroborated link and the level it is confirmed at (Infinity: no bound). */
  corroborated: ReadonlyMap<L, number>,
): L[] {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const settle = (l: L): L => {
    if (l.provenance !== 'submitted') return l;
    const source = byId.get(l.sourceId);
    const kind = source?.kind;
    // SAFETY: an interviewer's note or summary is one person's word about the candidate: other sources on the
    // competency never make it "Independently corroborated" (AGENTS.md 1.6, AIV-P1-115). A backstop: the mapping run
    // already keeps linked interview notes out.
    const own = !!kind && kind !== 'repository' && kind !== 'cv' && KINDS[kind].ownAccount && !source?.issuerConfirmed;
    // SAFETY: what the candidate wrote about their own work is confirmed only when the independent source shows at
    // least its level (AIV-P1-790, AGENTS.md 1.6). Above that it stays a claim: the independent source's own link
    // already counts what it shows, and the account still widens "up to N", so a weak confirmation lowers nothing.
    const above = own && (corroborated.get(l) ?? Infinity) < l.level;
    if (corroborated.has(l) && kind !== 'interview_note' && !above) return { ...l, provenance: 'corroborated' };
    if (!own) return l;
    const limit = above ? CONFIRMED_LEVEL_LIMIT : source?.answerLink ? ANSWER_LINK_LIMIT : OWN_ACCOUNT_LIMIT;
    return {
      ...l,
      provenance: 'claim',
      strength: lowest(l.strength, 'supporting'),
      // Beside the limit its kind keeps (AIV-P1-561), never in place of it.
      limit: source?.limit ? (above ? `${source.limit} ${limit}` : source.limit) : limit,
    };
  };
  return links.map(settle).map((l) =>
    // SAFETY: nothing is Strong on one source (AGENTS.md 1.6). The work still counts, as Medium at a level Medium can
    // show, so nobody loses a proven competency by it; the limit and the Medium ceiling ("What would change this", which
    // lists links capped below Strong) say that a second source lifts it.
    l.strength === 'strong' && l.provenance !== 'corroborated'
      ? {
          ...l,
          strength: 'medium',
          level: Math.min(l.level, LEVEL_CAP.medium),
          limit: SECOND_SOURCE_LIMIT,
          ceiling: 'medium',
        }
      : l,
  );
}

/**
 * "I cannot share this" on an evidence request (AIV-P1-042): the claims on those competencies wait for the interview,
 * "To check in interview" at Claim only, so they count zero in the backed score and still widen "up to N if claims
 * hold". Only a claim moves: real work on the same competency, from another source, stays as it was.
 */
export function awaitDefence<L extends Pick<MappedLink, 'competencyId' | 'provenance' | 'strength'>>(
  links: readonly L[],
  competencyIds: ReadonlySet<string>,
): L[] {
  return links.map((l) =>
    l.provenance === 'claim' && competencyIds.has(l.competencyId)
      ? { ...l, provenance: 'awaiting-defence', strength: 'claim' }
      : l,
  );
}

export const GAP_KINDS = ['not_found', 'unable_to_verify', 'no_evidence'] as const;
export type GapKind = (typeof GAP_KINDS)[number];

/**
 * Why a mapping failed for good (AIV-P1-167): `refused` when Azure's content filter declined the text, so a retry would
 * be refused the same way and none is offered; `failed` for anything else, which a person may retry.
 */
export const MAPPING_FAILURE_REASONS = ['failed', 'refused', 'budget'] as const;
export type MappingFailureReason = (typeof MAPPING_FAILURE_REASONS)[number];

/** A competency nothing backs for the rubric version: evidence to request, never negative evidence. */
export type EvidenceGap = {
  competencyId: string;
  kind: GapKind;
  /** The repository scan's coverage behind the kind; null for `no_evidence`. */
  coverage: { filesInspected: number; reason: GradeReason } | null;
};

/**
 * Every rubric competency with no stored link is a gap: `unable_to_verify` when a repository could not check it,
 * `not_found` when a complete scan found nothing, otherwise `no_evidence`.
 */
export function findGaps(
  competencyIds: readonly string[],
  links: readonly Pick<MappedLink, 'competencyId'>[],
  grades: readonly MapGrade[],
): EvidenceGap[] {
  return competencyIds
    .filter((id) => !links.some((l) => l.competencyId === id))
    .map((competencyId) => {
      const own = grades.filter((g) => g.competencyId === competencyId);
      const grade =
        own.find((g) => g.grade === 'UNABLE_TO_VERIFY') ?? own.find((g) => g.grade === 'NO_EVIDENCE') ?? null;
      if (!grade) return { competencyId, kind: 'no_evidence', coverage: null };
      return {
        competencyId,
        kind: grade.grade === 'UNABLE_TO_VERIFY' ? 'unable_to_verify' : 'not_found',
        coverage: { filesInspected: grade.filesInspected, reason: grade.reason },
      };
    });
}

export const MAX_CHANGES = 3;

/** What one "What would change this" item closes: a gap or a capped link, by its index in the stored lists. */
export type ChangeTarget = { gap: number } | { link: number };

/** A stored "What would change this" item: the gap or the capped item it closes, by id. */
export type StoredChange = {
  competencyId: string;
  closes: { gapId: string } | { itemId: string };
  text: string | null;
};

/**
 * "What would change this": up to 3 checks, plus every second-source check below, each closing a gap or a capped link
 * (ceiling below Strong) of a rubric competency. The model's items that close nothing are discarded (counted as citation failures). Ordered by
 * competency weight times headroom (how far the cap sits below Strong), ties in rubric order. Empty only when nothing
 * is left to close: a target the model named no check for is kept with `text: null`, for AIV-P1-038 to word. A link
 * Medium only for want of a second source (AIV-P1-273) is its competency's target and always names that source
 * (`SECOND_SOURCE_CHANGE`), kept past the 3 so each such competency names it (AIV-P1-273 Confidence scenario).
 */
export function rankChanges(input: {
  competencies: readonly { id: string; weight: number }[];
  gaps: readonly Pick<EvidenceGap, 'competencyId'>[];
  links: readonly (Pick<MappedLink, 'competencyId' | 'ceiling'> & Partial<Pick<MappedLink, 'limit'>>)[];
  suggested: readonly { competencyId: string; text: string }[];
  /** Checks of the run whose links were reused (AIV-P1-260): a target's text when the model named none; never counted. */
  earlier?: readonly { competencyId: string; text: string | null }[];
}): { changes: { competencyId: string; closes: ChangeTarget; text: string | null }[]; uncited: number } {
  const order = (id: string) => input.competencies.findIndex((c) => c.id === id);
  const weight = (id: string) => input.competencies[order(id)]?.weight ?? 0;
  const targets = input.competencies.flatMap(({ id }) => {
    const gap = input.gaps.findIndex((g) => g.competencyId === id);
    if (gap >= 0)
      return [
        { competencyId: id, closes: { gap } as ChangeTarget, score: weight(id) * RANK.strong, secondSource: false },
      ];
    const own = input.links
      .map((l, i) => ({ ...l, i }))
      .filter((l) => l.competencyId === id && RANK[l.ceiling] < RANK.strong);
    // Work that is Medium only for want of a second source comes before a weaker link beside it (a CV line): the
    // second source is the one check that lifts work already inspected.
    const capped =
      own.find((l) => l.limit === SECOND_SOURCE_LIMIT) ?? own.toSorted((a, b) => RANK[a.ceiling] - RANK[b.ceiling])[0];
    return capped
      ? [
          {
            competencyId: id,
            closes: { link: capped.i } as ChangeTarget,
            score: weight(id) * (3 - RANK[capped.ceiling]),
            secondSource: capped.limit === SECOND_SOURCE_LIMIT,
          },
        ]
      : [];
  });
  const texts = new Map<string, string>();
  let uncited = 0;
  for (const s of input.suggested)
    if (!targets.some((t) => t.competencyId === s.competencyId)) uncited++;
    else if (!texts.has(s.competencyId)) texts.set(s.competencyId, s.text);
  // The second-source wording is this function's own, decided again below from the links.
  for (const s of input.earlier ?? [])
    if (s.text && s.text !== SECOND_SOURCE_CHANGE && !texts.has(s.competencyId)) texts.set(s.competencyId, s.text);
  const changes = targets
    .toSorted((a, b) => b.score - a.score || order(a.competencyId) - order(b.competencyId))
    .filter((t, i) => i < MAX_CHANGES || t.secondSource)
    // The second-source check is worded here, never by the model, whose check may name no independent source.
    .map(({ competencyId, closes, secondSource }) => ({
      competencyId,
      closes,
      text: secondSource ? SECOND_SOURCE_CHANGE : (texts.get(competencyId) ?? null),
    }));
  return { changes, uncited };
}

const COMMENT_LINE = /^(?:\/\/|#(?:\s|$)|--\s)/;
const COMMENT_BLOCKS = [
  ['/*', '*/'],
  ['<!--', '-->'],
] as const;

/**
 * The spans of a code file's comment lines, `offset` on: a line that opens with a line-comment mark, and every line of
 * a block comment that opens a line.
 */
// shortcut: by the commonest marks, whatever the language, and whole lines only. Not found, so the model's label still
// decides them: a comment after code on its line or inside JSX braces, `#comment` with no space (a private field's `#`
// and a C directive open a line the same way), and a docstring (`"""` also opens and closes a string of data, and
// taking the code after one for prose would cost a candidate real work). A `# ` or `-- ` line inside a multi-line string
// is taken for a comment, and so is live code quoted where a commented-out copy of it comes first (a quote resolves to
// its first place); so is code after a block comment closed on its own line (`/* a */ code()`), and every line after
// a `/*` that opens a line of a multi-line string and never closes. Read comments per language if pilot repositories
// show prose passing as code, or code as prose.
export function commentLines(text: string, offset = 0): { start: number; end: number }[] {
  const spans: { start: number; end: number }[] = [];
  let close: string | null = null;
  let at = offset;
  for (const line of text.split('\n')) {
    const code = line.trim();
    const open: readonly [string, string] | undefined = close
      ? undefined
      : COMMENT_BLOCKS.find(([mark]) => code.startsWith(mark));
    if (close || open || COMMENT_LINE.test(code)) spans.push({ start: at, end: at + line.length });
    if (open) close = code.includes(open[1], open[0].length) ? null : open[1];
    else if (close && code.includes(close)) close = null;
    at += line.length + 1;
  }
  return spans;
}

/** Whether a quote of a repository's file touches a comment line (AIV-P1-790); a test plan is prose, never code. */
export const quotesComment = (path: string, text: string, start: number, end: number) =>
  !isTestPlan(path) && overlaps(commentLines(text), start, end);

/**
 * The text the model sees for one source: its label, its items' excerpts, then a repository's skill grades and their
 * file citations as measured facts, one per line, then a repository's test files as "<path>:" and their text (AIV-P1-186),
 * test plans first, so a sentence a candidate copied from her plan into a spec resolves to the plan (a quote is found at
 * its first occurrence). Returns the spans that show no use on their own (the label, grade lines below STRONG and
 * declaration-level citation lines), each file's span with its path, the comment lines of the code files (`commentSpans`), the spans of the documents among them, and the
 * spans of the grade lines with no ceiling (NO_EVIDENCE, UNABLE_TO_VERIFY), which are evidence of nothing.
 */
export function sourceText(
  label: string,
  excerpts: readonly string[],
  grades: readonly { skill: string; grade: SkillGrade; reason: GradeReason; citations: readonly Citation[] }[],
  files: readonly { path: string; text: string; document: boolean }[] = [],
): {
  text: string;
  declarationSpans: { start: number; end: number }[];
  fileSpans: { start: number; end: number; path: string }[];
  commentSpans: { start: number; end: number }[];
  documentSpans: { start: number; end: number }[];
  noEvidenceSpans: { start: number; end: number }[];
  gradeLines: { skill: string; quote: string; start: number; end: number; blockEnd: number }[];
} {
  // The label (a repository name the candidate chose) shows nothing by itself: quoting it caps like a declaration.
  let text = [label, ...excerpts].join('\n');
  const declarationSpans: { start: number; end: number }[] = [{ start: 0, end: label.length }];
  const fileSpans: { start: number; end: number; path: string }[] = [];
  const commentSpans: { start: number; end: number }[] = [];
  const documentSpans: { start: number; end: number }[] = [];
  const noEvidenceSpans: { start: number; end: number }[] = [];
  const gradeLines: { skill: string; quote: string; start: number; end: number; blockEnd: number }[] = [];
  const line = (value: string, declaration: boolean) => {
    text += '\n';
    if (declaration) declarationSpans.push({ start: text.length, end: text.length + value.length });
    text += value;
  };
  // One grade per skill: a skill two competencies share is graded the same against the same signals.
  for (const g of new Map(grades.map((one) => [one.skill, one])).values()) {
    // A grade line below STRONG says the skill was declared or not found: never more than Supporting when quoted.
    const value = `Skill signal ${g.skill}: ${g.grade} (${g.reason})`;
    const span = { start: text.length + 1, end: text.length + 1 + value.length };
    if (gradeCap(g.grade, g.reason) === null) noEvidenceSpans.push(span);
    const graded = { skill: g.skill, quote: value, ...span, blockEnd: span.end };
    gradeLines.push(graded);
    line(value, g.grade !== 'STRONG');
    for (const c of g.citations)
      line(`${g.skill} in ${c.path} (${c.kind}, ${c.weight}): ${c.detail}`, c.weight === 'declaration');
    graded.blockEnd = text.length;
  }
  for (const f of files.toSorted((a, b) => Number(b.document) - Number(a.document))) {
    text += '\n';
    const span = { start: text.length, end: text.length + f.path.length + 2 + f.text.length };
    fileSpans.push({ ...span, path: f.path });
    if (f.document) documentSpans.push(span);
    // A plan is prose throughout, held to Medium above; in code, a comment is the only prose.
    else commentSpans.push(...commentLines(f.text, span.start + f.path.length + 2));
    text += `${f.path}:\n${f.text}`;
  }
  return { text, declarationSpans, fileSpans, commentSpans, documentSpans, noEvidenceSpans, gradeLines };
}
