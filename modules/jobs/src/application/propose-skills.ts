import {
  ContentFiltered,
  InvalidCitation,
  isProxyLine,
  proposeSkillsRequest,
  SchemaMismatch,
  UncitedOutput,
  type AiClient,
  type Citation,
  type ListedCompetency,
  type Source,
} from '@credalent/ai';
import { isOffered, nameKey } from '../domain/catalogue.ts';
import { namesSkill } from '../domain/rubric-skills.ts';
import type { CatalogueSkill } from '../domain/skills.ts';
import type { SkillReview } from '../contracts/index.ts';

// "Propose skills from a job description" (AIV-P1-558, ADR-006, ADR-013 amendment): runs after "Draft competencies", on its
// competencies (AIV-P1-696), under the same citation contract. What it finds is filed in the operator's review queue, never in the catalogue: nothing a
// description says, an injected line included, can make a skill. The queue holds the proposed name and the description
// sentence it rests on, with no workspace, job or person (modules/jobs/README.md).

export type ProposeSkillsInput = {
  jobType: string;
  title: string;
  description: string;
  /** The drafted competencies, in order: each gets its group of skills (AIV-P1-696). */
  competencies: readonly DraftedNeed[];
};

/** A drafted competency with the description spans it cites; without them, the model's placing of skills stands. */
type DraftedNeed = ListedCompetency & { citations?: readonly Pick<Citation, 'quote' | 'start' | 'end'>[] };

/** A skill the description may be matched to: a catalogue key, its name and the other names it is known by. */
export type ListedLibrarySkill = { key: string; name: string; aliases: readonly string[] };

/**
 * One skill of a competency's group (AIV-P1-696): a library key (null for a name the library lacks), its name and every
 * competency it serves. A stated skill carries the description sentence that names it; a suggested one has no quote and is
 * only a pick for the recruiter, never kept unless they pick it.
 */
export type FoundSkill = {
  key: string | null;
  name: string;
  competencies: readonly string[];
  quote?: string;
  suggested?: true;
};

/** What one description gave: each competency's skills, and how many stated names were filed for review. */
export type SkillsFound = {
  skills: readonly FoundSkill[];
  proposed: number;
  /** The answer was refused or rejected, so nothing was detected: not the same as none found. */
  failed?: true;
};

const NOTHING: SkillsFound = { skills: [], proposed: 0 };

/** A name the model wrote as an id ("api_testing") as words ("Api testing"); any other name stays as written. */
const asWords = (name: string) =>
  /^[a-z0-9]+(_[a-z0-9]+)+$/.test(name) ? name[0]?.toUpperCase() + name.slice(1).replaceAll('_', ' ') : name;

/**
 * The sentence a skill rests on: its first citation that is not a years, degree, school or employer line (AIV-P1-696), so a
 * left-out line never shows as a skill's source; none when every citation is one.
 */
const quoteOf = (citations: readonly { quote: string }[]) => citations.find((c) => !isProxyLine(c.quote))?.quote ?? '';

type Span = Pick<Citation, 'start' | 'end'>;
const overlap = (a: Span, b: Span) => a.start < b.end && b.start < a.end;

/**
 * SAFETY: a stated skill is required only of the competencies whose work needs it (AIV-P1-781, F71): the model put Python
 * under all eleven, "Explaining results to product managers" included. Of those it names, kept are the ones whose own
 * words name the skill, else whose cited text names it, else that cite the skill's own line. Text two of them share says
 * nothing about which needs it ("Python for building models and for explaining results"), so only one with text of its own
 * is `clear`; with none, or nothing tying it to any, the recruiter picks. One competency alone is a placing the model
 * chose, and stands.
 */
function needing(
  names: readonly string[],
  citations: readonly Span[],
  served: readonly DraftedNeed[],
): { needs: readonly DraftedNeed[]; clear: boolean } {
  if (served.length < 2 || served.some((c) => !c.citations)) return { needs: served, clear: true };
  const own = served.filter((c) => namesSkill(`${c.name}. ${c.evidenceExpected}`, names));
  if (own.length) return { needs: own, clear: true };
  for (const ties of [
    (q: Span & { quote: string }) => namesSkill(q.quote, names),
    (q: Span) => citations.some((s) => overlap(s, q)),
  ]) {
    const tied = served.flatMap((c) => {
      const spans = (c.citations ?? []).filter(ties);
      return spans.length ? [{ c, spans }] : [];
    });
    if (!tied.length) continue;
    const alone = tied.filter((t) =>
      t.spans.some((q) => tied.every((o) => o === t || !o.spans.some((s) => overlap(s, q)))),
    );
    return { needs: (alone.length ? alone : tied).map((t) => t.c), clear: alone.length > 0 };
  }
  return { needs: served, clear: false };
}

export function skillProposing(ai: Pick<AiClient, 'generateStructured'>, review: Pick<SkillReview, 'proposeSkills'>) {
  return {
    /**
     * Reads the description against `catalogue`'s offered skills and files each skill it states that the catalogue lacks.
     * An answer the contract rejects twice (an invented key or quote), or a description the content filter refuses, finds
     * nothing; outages still throw.
     */
    async proposeFromDescription(
      workspaceId: string,
      input: ProposeSkillsInput,
      catalogue: { version: number; skills: readonly CatalogueSkill[] },
      /**
       * The skills to match against instead of the catalogue's (AIV-P1-560): the caller's resolved library, the
       * platform's offered skills with the workspace's alias additions and its own private skills. Only ever this
       * workspace's; a key outside it fails the answer's schema, so a match is always one of these.
       */
      library?: readonly ListedLibrarySkill[],
    ): Promise<SkillsFound> {
      const sources: Source[] = [{ id: 'description', kind: 'job_description', text: input.description }];
      const listed =
        library ??
        catalogue.skills
          .filter(isOffered)
          .map((s) => ({ key: s.key, name: s.name, aliases: s.aliases.map((a) => a.alias) }));
      // Nothing drafted is nothing to give skills to.
      if (!input.competencies.length) return NOTHING;
      const nameOf = (n: number) => input.competencies[n - 1]?.name ?? '';
      /** Where a stated skill goes: required of the competencies that need it, or offered under each when none is clear. */
      const placed = (names: readonly string[], numbers: readonly number[], citations: readonly Citation[]) => {
        const served = numbers.flatMap((n) => input.competencies[n - 1] ?? []);
        const { needs, clear } = needing(names, citations, served);
        return {
          competencies: needs.map((c) => c.name),
          ...(clear ? { quote: quoteOf(citations) } : { suggested: true as const }),
        };
      };
      // By key too: the model sometimes answers a catalogue skill's id where a name belongs.
      const byName = (name: string) =>
        listed.find((s) => s.key === name || [s.name, ...s.aliases].some((n) => nameKey(n) === nameKey(name)));
      try {
        const answer = await ai.generateStructured({
          ...proposeSkillsRequest(input, listed, sources, input.competencies),
          catalogueVersion: catalogue.version,
          workspaceId,
        });
        const proposed = await review.proposeSkills(
          answer.proposals
            .filter((p) => !byName(p.name))
            .map((p) => ({
              name: asWords(p.name),
              categoryGuess: p.category,
              // The sentence the proposal rests on, checked to be in the description: the queue's excerpt.
              excerpt: quoteOf(p.citations),
            })),
        );
        const stated: FoundSkill[] = answer.matches.map((m) => {
          const skill = listed.find((s) => s.key === m.skill);
          const name = skill?.name ?? m.skill;
          return { key: m.skill, name, ...placed([name, ...(skill?.aliases ?? [])], m.competencies, m.citations) };
        });
        // A proposal that is a listed skill already matched under a competency is not tagged there twice.
        for (const p of answer.proposals) {
          const known = byName(p.name);
          const place = placed([p.name, ...(known ? [known.name, ...known.aliases] : [])], p.competencies, p.citations);
          const competencies = place.competencies.filter(
            (c) => !known || !stated.some((f) => f.key === known.key && f.competencies.includes(c)),
          );
          if (competencies.length)
            stated.push({
              key: known?.key ?? null,
              name: known?.name ?? asWords(p.name),
              ...place,
              competencies,
            });
        }
        // A suggestion the library knows by any of its names is that skill; one already in its competency's group adds
        // nothing, and a proxy (years, a degree, a school, an employer) is never offered.
        const found: FoundSkill[] = [...stated];
        for (const s of answer.suggestions) {
          const known = byName(s.skill);
          const name = known?.name ?? asWords(s.skill);
          const competency = nameOf(s.competency);
          const already = found.some(
            (f) =>
              f.competencies.includes(competency) && (known ? f.key === known.key : nameKey(f.name) === nameKey(name)),
          );
          if (!already && !isProxyLine(name))
            found.push({ key: known?.key ?? null, name, competencies: [competency], suggested: true });
        }
        return { skills: found, proposed };
      } catch (error) {
        if (
          error instanceof ContentFiltered ||
          error instanceof SchemaMismatch ||
          error instanceof UncitedOutput ||
          error instanceof InvalidCitation
        )
          return { ...NOTHING, failed: true };
        throw error;
      }
    },
  };
}
