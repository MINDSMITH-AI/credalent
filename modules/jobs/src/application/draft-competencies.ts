import {
  draftCompetenciesRequest,
  draftWithoutProxies,
  InvalidCitation,
  type AiClient,
  type Citation,
  type GuardNote,
  britishSpelling,
  oneCompetencyPerLine,
} from '@credalent/ai';
import { log } from '@credalent/observability';
import { offeredJobTypes, offFamily, type CatalogueVersion } from '../domain/catalogue.ts';
import { onlyRequestWords, protectedLines, type ProtectedLine } from '../domain/fair-wording.ts';
import { seniorityWords, type Seniority } from '../domain/seniority.ts';
import {
  JobError,
  newSuggestions,
  unnamedLanguages,
  rebalanceWeights,
  roundWeightsToFives,
  type Competency,
} from '../domain/job.ts';

// "Draft competencies" (AIV-P1-008, ADR-006): the model drafts the competencies the job description states, and
// suggests up to two it leaves out (AIV-P1-009), each citing the description. Both are suggestions the recruiter keeps,
// edits or removes; nothing is saved here (AIV-P1-010). The prompt and schema are versioned in @credalent/ai, where the
// eval set runs them.

/** A drafted competency, as the rubric stores one, with the description spans it cites (offsets for `EvidenceHighlight`). */
export type DraftedCompetency = Omit<Competency, 'origin'> & { origin: 'from_description'; citations: Citation[] };

/** A competency the description leaves out, with "Why:" it is suggested and the description line that implies it. */
export type SuggestedCompetency = Omit<Competency, 'origin'> & {
  origin: 'suggested_by_aivera';
  why: string;
  citations: Citation[];
};

export type DraftInput = {
  jobType: string;
  title: string;
  description: string;
  /** The job's seniority (AIV-P1-556); absent or null drafts as before. */
  seniority?: Seniority | null;
};

export type CompetencyDraft = {
  competencies: DraftedCompetency[];
  /** At most two, none named like a drafted competency. */
  suggestions: SuggestedCompetency[];
  /** The description asked for something that is not a skill (a nationality, an age), and it was left out. */
  leftOutNonSkill: boolean;
  /** That line, as the description writes it (AIV-P1-289); null when the model did not give it word for word. */
  leftOut: string | null;
  /**
   * Each line the guard left out and each name it changed, with why (AIV-P1-484), then each line that asks for a
   * protected trait (AIV-P1-773), found by `protectedLines` whatever the model answered, with the names of the drafted
   * items that rested on nothing else and were dropped.
   */
  notes: (GuardNote | ({ kind: 'protected'; dropped: string[] } & Pick<ProtectedLine, 'line' | 'asks'>))[];
};

type Answered = Pick<Competency, 'name' | 'evidenceExpected' | 'type'> & {
  weight: number;
  level: number;
  citations: Citation[];
};
const fields = (c: Answered) => ({
  name: britishSpelling(c.name),
  evidenceExpected: britishSpelling(c.evidenceExpected),
  weightPercent: c.weight,
  levelNeeded: c.level,
  type: c.type,
  citations: c.citations,
});

/** The flagged line a citation rests on with nothing else behind it, or undefined when it also cites work. */
const traitLineOf = (c: Citation, flagged: ProtectedLine[]) =>
  flagged.find(
    (f) =>
      // Its place in the description: any part of a line that holds only the request ("Arab nat" from "Arab nationals
      // preferred."). Else the quote judged alone: "Female" out of "Female accountant required, with IFRS reporting."
      (f.only && c.start >= f.start && c.end <= f.end) ||
      (c.start < f.end && c.end > f.start && onlyRequestWords(c.quote)),
  );

// SAFETY: nothing rests on a request for a gender, an age, a marital status, a nationality or a photo (AIV-P1-773,
// AGENTS.md 1.5): a citation that holds nothing but the request is removed, and an item it alone backed goes with it,
// named in `dropped` under its line. A line that also asks for work ("Female accountant required, with IFRS
// reporting.") is flagged, and what cites it stays: a false match must never empty a draft.
function withoutTraitItems<I extends { name: string; citations: Citation[] }>(
  items: I[],
  flagged: ProtectedLine[],
  dropped: Map<ProtectedLine, string[]>,
): I[] {
  return items.flatMap((item) => {
    const lines = item.citations.map((c) => traitLineOf(c, flagged));
    const citations = item.citations.filter((_, i) => !lines[i]);
    const line = lines.find((l) => l !== undefined);
    if (citations.length || !line) return [{ ...item, citations }];
    dropped.set(line, [...(dropped.get(line) ?? []), britishSpelling(item.name)]);
    return [];
  });
}

/**
 * Drafts from the job type, title and description only: no candidate data and nothing else from the workspace reaches
 * the prompt. The job type must be one `catalogue` (the published version) offers, else `JobError('job_type')` before any
 * model call. Throws `@credalent/ai`'s errors: `BudgetExceeded`, `AiUnavailable`, or, when the answer fails its schema or
 * cites nothing twice, `SchemaMismatch`, `UncitedOutput` or `InvalidCitation`. The drafted competencies' weights total
 * 100, in steps of 5; the suggestions start out of the rubric (AIV-P1-289), weighed on the same scale.
 */
export function competencyDrafting(ai: Pick<AiClient, 'generateStructured'>) {
  return {
    async draftCompetencies(
      workspaceId: string,
      input: DraftInput,
      catalogue: CatalogueVersion,
    ): Promise<CompetencyDraft> {
      const jobType = offeredJobTypes(catalogue).find((t) => t.key === input.jobType);
      if (!jobType) throw new JobError('job_type');
      // Only this job type's evidence text joins the request (AIV-P1-523), so each "Evidence expected" can name its kinds.
      const request = draftCompetenciesRequest(
        {
          jobType: input.jobType,
          title: input.title,
          evidence: jobType.evidence.en,
          seniority: input.seniority ? seniorityWords(input.seniority) : null,
        },
        [{ id: 'description', kind: 'job_description', text: input.description }],
      );
      let lost = 0;
      const answer = await ai.generateStructured({
        ...request,
        catalogueVersion: catalogue.version,
        workspaceId,
        // One quote the model cannot mend loses its item, never the whole draft (AIV-P1-800). Set here, not in the shared
        // request, so the evals still fail an answer that misquotes.
        dropInvalidCitations: 'last',
        onDropped: (count) => (lost = count),
      });
      // SAFETY: a draft that lost every item failed; empty, it would say the description states no competency.
      if (lost && answer.competencies.length === 0) throw new InvalidCitation(request.task, '', 'quote not in source');
      // The prompt forbids a proxy (a kind of employer, a school, years on their own); code enforces it too
      // (AIV-P1-152), before the weights are scaled, so the kept ones still total 100.
      const { draft, dropped, notes } = draftWithoutProxies(answer, input.description);
      // SAFETY: a competency the catalogue keeps for other job families never joins this job's draft (AIV-P1-373).
      const inFamily = (c: { name: string }) => !offFamily(catalogue, input.jobType, c.name);
      const { refused, leftOut } = draft;
      const flagged = protectedLines(input.description);
      const onTrait = new Map<ProtectedLine, string[]>();
      const { items: competencies, merged } = oneCompetencyPerLine(
        withoutTraitItems(draft.competencies.filter(inFamily), flagged, onTrait),
      );
      const suggestions = withoutTraitItems(draft.suggestions.filter(inFamily), flagged, onTrait);
      // The model's own left-out line is not said twice, but only when the notes quote all of it.
      const quoted = (line: string) =>
        flagged.some((f) => f.line.includes(line)) ||
        !flagged.reduce((rest, f) => rest.replaceAll(f.line, ''), line).trim();
      if (onTrait.size)
        log.warn(
          {
            'credalent.ai.task': 'jobs.draftCompetencies',
            'credalent.ai.template_version': request.promptVersion,
            'credalent.ai.traits_dropped': [...onTrait.values()].flat().length,
          },
          'ai trait request dropped',
        );
      // The count, the task and its prompt only: never a name or a quote (AGENTS.md 1.2).
      if (dropped)
        log.warn(
          {
            'credalent.ai.task': 'jobs.draftCompetencies',
            'credalent.ai.template_version': request.promptVersion,
            'credalent.ai.proxies_dropped': dropped,
          },
          'ai proxy dropped',
        );
      if (merged)
        log.warn(
          {
            'credalent.ai.task': 'jobs.draftCompetencies',
            'credalent.ai.template_version': request.promptVersion,
            'credalent.ai.same_line_merged': merged,
          },
          'ai same line merged',
        );
      // The model weighs each competency on its own (jobs.draftCompetencies@3). AIV-P1-289: only the drafted ones start
      // in the rubric, so they alone are scaled to total 100 by the save's rule, then to steps of 5 (AIV-P1-165) so no
      // drafted weight reads more exact than the draft is. A suggestion is scaled by the same factor, so ticking it
      // weighs it as the model did beside them; with nothing drafted, the suggestions total 100.
      const drafted: DraftedCompetency[] = competencies.map((c) => ({ ...fields(c), origin: 'from_description' }));
      const suggested: SuggestedCompetency[] = newSuggestions(
        competencies,
        unnamedLanguages(input.description, suggestions),
      ).map((s) => ({
        ...fields(s),
        origin: 'suggested_by_aivera',
        why: britishSpelling(s.why),
      }));
      const raw = drafted.reduce((sum, c) => sum + c.weightPercent, 0);
      const onScale = (weight: number) => Math.min(100, Math.max(1, Math.round((weight * 100) / raw)));
      return {
        competencies: roundWeightsToFives(rebalanceWeights(drafted)),
        suggestions: raw
          ? suggested.map((s) => ({ ...s, weightPercent: onScale(s.weightPercent) }))
          : rebalanceWeights(suggested),
        leftOutNonSkill: refused || flagged.length > 0,
        leftOut: leftOut && quoted(leftOut) ? null : leftOut,
        notes: [
          // A rename is named only while its item is in the draft (an off-family or merged item is gone).
          ...notes.filter(
            (n) => n.kind === 'left_out' || [...competencies, ...suggestions].some((c) => c.name === n.to),
          ),
          ...flagged.map((f) => ({
            kind: 'protected' as const,
            line: f.line,
            asks: f.asks,
            dropped: onTrait.get(f) ?? [],
          })),
        ],
      };
    },
  };
}
