import { verification, type CompetencyResult } from '@credalent/assessment';
import {
  CODE_READING_SPAN,
  isInterviewFinding,
  STRENGTHS,
  type Comparison,
  type EvidenceItemView,
  type EvidenceSource,
  type Provenance,
  type ReferenceView,
  type SourceKind,
  type Strength,
} from '@credalent/evidence';
import type { ContradictionPair, ContradictionSide } from './contradictions.ts';
import { referenceAnswers } from './references.ts';
import type { DuplicateNote } from './duplicates.ts';

// "Competency by competency" (AIV-P1-045): what each competency's score rests on, built from the stored assessment's
// cited items. Pure: the service reads, this shapes. The browser takes only this file's types: its one value import
// (STRENGTHS) stays on the server.

/**
 * One source chip of a card: an outside link, an uploaded file the viewer may open, plain text, or how it was checked.
 * A link's `via` says how Credalent came to read it ("from the GitHub profile in the CV", AIV-P1-118); absent when the
 * candidate linked it themselves.
 */
export type SourceChip = { key: string } & (
  | { kind: 'link'; text: string; url: string; via?: NonNullable<EvidenceItemView['source']['via']> }
  | { kind: 'file'; text: string; fileId: string }
  | { kind: 'text'; text: string }
  | { kind: 'check'; method: string; at: Date }
);

/**
 * A provenance as shown: `interviewer` for an interviewer's summary or note counted as submitted (AIV-P1-115), "Shown in
 * interview" (owner decision of 12 Dec 2026, AIV-P1-472): one interviewer's word, never inspected, proven or verified;
 * `referee` for a reference call counted as submitted (AIV-P2-116), "A referee's account": one referee's word.
 */
export type ShownProvenance = Provenance | 'interviewer' | 'referee';

export type EvidenceCard = {
  competencyId: string;
  name: string;
  weightPercent: number;
  /** The strongest cited item's strength and provenance; null when the assessment cites nothing for the competency. */
  lead: { strength: Strength; provenance: ShownProvenance } | null;
  /**
   * The cited items, those behind the proven level first. Only an item behind the proven level is highlighted; one
   * that counts toward the claimed level only never is. `own` is the item's strength and provenance when either
   * differs from the lead's, so no item reads under a stronger label than its own (AGENTS.md 1.6). `date` is a CV
   * role's dates as the CV writes them, their own cited excerpt (AIV-P1-251); null on any other item.
   */
  items: {
    id: string;
    excerpt: string;
    /** Where this item was read, as a citation ("CV, page 2"): the Source step of its Chain. */
    source?: string;
    date?: string | null;
    highlighted: boolean;
    own: EvidenceCard['lead'];
    /** The competency this CV line counts for instead (AIV-P1-285): "Same CV line as {competency}: counted once". */
    countedFor?: string;
    answers?: ReturnType<typeof referenceAnswers>;
  }[];
  sources: SourceChip[];
  /**
   * Nothing behind the proven level, only claims: the competency is backed at zero, whatever strength a claim is
   * stored with, and the card says so (AGENTS.md 1.6).
   */
  claimOnly: boolean;
  /** What the cited evidence does not show. A claim states none here: it is labelled a claim and counts zero. */
  limits: string[];
  /**
   * The card cites a claim beside an interviewer's Not shown finding: the finding took it out of "up to N" (AIV-P1-473).
   */
  claims: boolean;
  /** "Also submitted by another applicant" on a cited source (AIV-P1-133); absent when none is flagged. */
  duplicates?: DuplicateNote[];
  /**
   * A cited item is in a contradiction no person has resolved (AIV-P1-275): "Contradiction: check", both sides still
   * cited and linked. Absent when none is.
   */
  contradiction?: true;
  /** The competency's flagged pairs, open or resolved, both sources each, cited or not (AIV-P2-063). */
  pairs?: ContradictionPair[];
};

/**
 * "Unusual content in this source": the quoted excerpt with its citation ("CV, page 1"). It changes no score. Text hidden
 * in the file is one line per source, without excerpts: `hidden` counts the places (0 for any other note), AIV-P1-165.
 */
export type SourceNoteView = { key: string; citation: string; excerpt: string; hidden: number };

/** "github.com/…/llm-eval-harness": the host and the last path segment. */
function shortUrl(url: string): string | null {
  const parsed = URL.parse(url);
  if (!parsed) return null;
  const parts = parsed.pathname.split('/').filter(Boolean);
  return parts.length > 1 ? `${parsed.host}/…/${parts.at(-1)}` : [parsed.host, ...parts].join('/');
}

/** How a source is cited: a repository by its address, anything else by its label, then the span ("CV, page 2"). */
export function citation(source: Pick<EvidenceSource, 'kind' | 'label' | 'url'>, span: string | null): string {
  const name = (source.kind === 'repository' && source.url && shortUrl(source.url)) || source.label;
  return span ? `${name}, ${span}` : name;
}

/** A source's notes, keyed from `offset`: each note as it is, then its hidden-text notes folded into one line. */
export function sourceNotes(
  source: Pick<EvidenceSource, 'id' | 'kind' | 'label' | 'url'>,
  notes: readonly { reason: string; excerpt: string; excerptSpan?: string | null }[],
  offset: number,
): SourceNoteView[] {
  const views = notes
    .filter((note) => note.reason !== 'hidden_text')
    .map((note, index) => ({
      key: `${source.id}:${offset + index}`,
      citation: citation(source, note.excerptSpan ?? null),
      excerpt: note.excerpt,
      hidden: 0,
    }));
  const hidden = notes.length - views.length;
  return hidden
    ? [
        ...views,
        { key: `${source.id}:${offset + views.length}`, citation: citation(source, null), excerpt: '', hidden },
      ]
    : views;
}

const stronger = (a: EvidenceItemView, b: EvidenceItemView) =>
  STRENGTHS.indexOf(a.strength) - STRENGTHS.indexOf(b.strength);

/** The provenance to show for a stored one, by who gave it: the profile, the scorecard, the connector and the search. */
// SAFETY: an interviewer's or a referee's word is stored as submitted work but is not the candidate's: it never reads
// "Sent by the candidate", nor an interviewer's "Confirmed by a second source" (AGENTS.md 1.6).
export const shownProvenance = (kind: SourceKind, provenance: Provenance): ShownProvenance => {
  if (kind === 'interview_note' && (provenance === 'submitted' || provenance === 'corroborated')) return 'interviewer';
  return kind === 'reference_call' && provenance === 'submitted' ? 'referee' : provenance;
};

// SAFETY: "Confirmed by a second source" is shown only when the competency's `verification` says verified, the field
// the verified figure counts (AIV-P1-323); an item the proven level does not rest on shows as a claim, never confirmed.
const shown = (i: EvidenceItemView, verified: boolean, backs: boolean): ShownProvenance => {
  const own = shownProvenance(i.source.kind, i.provenance);
  if (own !== 'corroborated') return own;
  if (!backs) return 'claim';
  return verified ? own : shownProvenance(i.source.kind, 'submitted');
};

function chips(items: readonly EvidenceItemView[], canOpenFiles: boolean): SourceChip[] {
  const found = new Map<string, SourceChip>();
  // A CV role's dates are cited where they are written (AIV-P1-251), which can be another page than the role's.
  const spans = items.flatMap(({ source, excerptSpan, dateExcerpt, dateExcerptSpan }) => [
    { source, span: excerptSpan },
    ...(dateExcerpt ? [{ source, span: dateExcerptSpan ?? null }] : []),
  ]);
  for (const { source, span } of spans) {
    const key = `${source.id}:${span ?? ''}`;
    const text = citation(source, span);
    // https only is checked when a source is stored (evidence `checkSource`), so the link is never a script.
    // SAFETY: only a read that came by the GitHub profile in the CV says so; every other link keeps the plain chip.
    if (source.url)
      found.set(key, { key, kind: 'link', text, url: source.url, ...(source.via && { via: source.via }) });
    // SAFETY: a file id reaches the browser only for a viewer who may open raw candidate files (AGENTS.md 1.9).
    else if (source.blobFileId && canOpenFiles) found.set(key, { key, kind: 'file', text, fileId: source.blobFileId });
    else found.set(key, { key, kind: 'text', text });
    if (source.checkedAt && source.checkMethod)
      found.set(`${source.id}:checked`, {
        key: `${source.id}:checked`,
        kind: 'check',
        method: source.checkMethod,
        at: source.checkedAt,
      });
  }
  return [...found.values()];
}

/**
 * One card per competency of the stored assessment, heaviest first (the rubric's order between equal weights). A card
 * shows only the items the assessment cites: those behind the proven level, then those that count toward the claimed
 * level only. `names` are the approved rubric's competency names by id; a competency it does not name gets no card.
 * `comparisons` adds each contradiction's two sources beside them: an open one is cited by no assessment.
 */
export function evidenceCards(
  results: readonly CompetencyResult[],
  names: ReadonlyMap<string, string>,
  evidence: readonly EvidenceItemView[],
  canOpenFiles: boolean,
  /** The notes by the candidate's flagged source id; empty for a member who may not see them. */
  duplicates: ReadonlyMap<string, DuplicateNote[]> = new Map(),
  references: readonly ReferenceView[] = [],
  comparisons: readonly Comparison[] = [],
  /**
   * The profile draws each code reading as its own block (AIV-P1-195), with its lines, files and limit: not as an item
   * too. Every other caller has no block, so the reading stays a cited item there (AGENTS.md 1.6).
   */
  readingsApart = false,
): EvidenceCard[] {
  const byId = new Map(evidence.map((item) => [item.id, item]));
  const asItem = (i: EvidenceItemView) => !readingsApart || i.excerptSpan !== CODE_READING_SPAN;
  // SAFETY: a finding never reads as a claim or under the claim limit (AIV-P1-473).
  // An interviewer's Not shown (`isInterviewFinding`) shows from the score history as "Interview finding · Not shown in
  // Round N", never as an item of the card.
  const pick = (ids: readonly string[]) =>
    ids.flatMap((id) => byId.get(id) ?? []).filter((i) => !isInterviewFinding(i));
  // Both sources of each contradiction, whether or not the assessment cites them: a flag withholds them from the score,
  // never from the page (AIV-P2-063).
  const pairsOf = (competencyId: string, provenance: (item: EvidenceItemView) => ShownProvenance) => {
    const pairs = comparisons.flatMap((c): ContradictionPair[] => {
      const first = byId.get(c.itemId);
      const second = byId.get(c.otherItemId);
      if (c.outcome !== 'contradiction' || c.competencyId !== competencyId || !first || !second) return [];
      const side = (i: EvidenceItemView): ContradictionSide => ({
        itemId: i.id,
        excerpt: i.excerpt,
        strength: i.strength,
        provenance: provenance(i),
        sources: chips([i], canOpenFiles),
        stands:
          c.resolvedAt !== null &&
          (c.resolutionStandingSourceId === null || c.resolutionStandingSourceId === i.source.id),
      });
      const answered = [first, second].some((i) => i.source.kind === 'portal_submission');
      const neither = [first, second].every((i) => i.provenance === 'contradictory');
      return [
        {
          comparisonId: c.id,
          sides: [side(first), side(second)],
          resolved: c.resolvedAt === null ? null : c.resolutionStandingSourceId === null ? 'both' : 'one',
          effect: answered && !neither ? 'answer' : 'neither',
        },
      ];
    });
    return pairs.length > 0 ? { pairs } : {};
  };
  return results
    .toSorted((a, b) => b.weightPercent - a.weightPercent)
    .flatMap((result) => {
      const name = names.get(result.competencyId);
      if (name === undefined) return [];
      const proven = pick(result.proven.itemIds);
      const claims = pick(result.claimItemIds);
      // AIV-P1-285: a CV line that widens "up to" on another competency is still cited here, labelled counted once.
      const countedFor = new Map((result.sameLine ?? []).map((s) => [s.itemId, names.get(s.countedFor)]));
      const items = [...proven, ...claims];
      const verified = verification(result) === 'verified';
      const flagged = [...new Set(items.map((i) => i.source.id))].flatMap((id) => duplicates.get(id) ?? []);
      const [lead] = (proven.length ? proven : claims).toSorted(stronger);
      const view = (i: EvidenceItemView, backs: boolean) => ({
        id: i.id,
        excerpt: i.excerpt,
        source: citation(i.source, i.excerptSpan ?? null),
        date: i.dateExcerpt ?? null,
        ...(references.length > 0 && { answers: referenceAnswers(references, i.id) }),
        // SAFETY: the highlighter marks only what the proven level rests on; a claim is never highlighted, whatever
        // its strength (a CV line is stored as Supporting, "Claim, not yet shown in work").
        highlighted: backs && i.provenance !== 'claim',
        own:
          lead &&
          (i.strength !== lead.strength || shown(i, verified, backs) !== shown(lead, verified, proven.length > 0))
            ? { strength: i.strength, provenance: shown(i, verified, backs) }
            : null,
      });
      return {
        competencyId: result.competencyId,
        name,
        weightPercent: result.weightPercent,
        lead: lead ? { strength: lead.strength, provenance: shown(lead, verified, proven.length > 0) } : null,
        items: [
          ...proven.filter(asItem).map((i) => view(i, true)),
          ...claims.filter(asItem).map((i) => {
            const elsewhere = countedFor.get(i.id);
            return { ...view(i, false), ...(elsewhere && { countedFor: elsewhere }) };
          }),
        ],
        sources: chips(items, canOpenFiles),
        claimOnly: proven.length === 0 && claims.length > 0,
        // A claim's own limit ("A claim until…") never joins another source's: its tag says it is a claim (AIV-P1-472).
        limits: [
          ...new Set(
            items.filter((i) => asItem(i) && i.strength !== 'claim' && i.provenance !== 'claim').map((i) => i.limit),
          ),
        ],
        claims: claims.length > 0,
        ...(flagged.length > 0 && { duplicates: flagged }),
        ...(items.some((i) => i.openContradiction) && { contradiction: true as const }),
        ...pairsOf(result.competencyId, (i) => shown(i, verified, proven.includes(i))),
      };
    });
}
