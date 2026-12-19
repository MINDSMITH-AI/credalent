import {
  ContentFiltered,
  InvalidCitation,
  proposeSkillsRequest,
  SchemaMismatch,
  UncitedOutput,
  type AiClient,
  type ListedCompetency,
  type Source,
} from '@credalent/ai';
import { isOffered, nameKey } from '../domain/catalogue.ts';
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
  competencies: readonly ListedCompetency[];
};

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
      const byName = (name: string) =>
        listed.find((s) => [s.name, ...s.aliases].some((n) => nameKey(n) === nameKey(name)));
      try {
        const answer = await ai.generateStructured({
          ...proposeSkillsRequest(input, listed, sources, input.competencies),
          catalogueVersion: catalogue.version,
          workspaceId,
        });
        const proposed = await review.proposeSkills(
          answer.proposals.map((p) => ({
            name: p.name,
            categoryGuess: p.category,
            // The sentence the proposal rests on, checked to be in the description: the queue's excerpt.
            excerpt: p.citations[0]?.quote ?? '',
          })),
        );
        const stated: FoundSkill[] = [
          ...answer.matches.map((m) => ({
            key: m.skill,
            name: listed.find((s) => s.key === m.skill)?.name ?? m.skill,
            competencies: m.competencies.map(nameOf),
            quote: m.citations[0]?.quote ?? '',
          })),
          ...answer.proposals.map((p) => ({
            key: null,
            name: p.name,
            competencies: p.competencies.map(nameOf),
            quote: p.citations[0]?.quote ?? '',
          })),
        ];
        // A suggestion the library knows by any of its names is that skill; one already stated for its competency adds nothing.
        const suggested = answer.suggestions.flatMap((s): FoundSkill[] => {
          const known = byName(s.skill);
          const name = known?.name ?? s.skill;
          const competency = nameOf(s.competency);
          const already = stated.some(
            (f) =>
              f.competencies.includes(competency) && (known ? f.key === known.key : nameKey(f.name) === nameKey(name)),
          );
          return already ? [] : [{ key: known?.key ?? null, name, competencies: [competency], suggested: true }];
        });
        return { skills: [...stated, ...suggested], proposed };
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
