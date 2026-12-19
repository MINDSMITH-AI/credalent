import {
  ContentFiltered,
  InvalidCitation,
  proposeSkillsRequest,
  SchemaMismatch,
  UncitedOutput,
  type AiClient,
  type Source,
} from '@credalent/ai';
import { isOffered } from '../domain/catalogue.ts';
import type { CatalogueSkill } from '../domain/skills.ts';
import type { SkillReview } from '../contracts/index.ts';

// "Propose skills from a job description" (AIV-P1-558, ADR-006, ADR-013 amendment): runs beside "Draft competencies" under
// the same citation contract. What it finds is filed in the operator's review queue, never in the catalogue: nothing a
// description says, an injected line included, can make a skill. The queue holds the proposed name and the description
// sentence it rests on, with no workspace, job or person (modules/jobs/README.md).

export type ProposeSkillsInput = { jobType: string; title: string; description: string };

/** A skill the description may be matched to: a catalogue key, its name and the other names it is known by. */
export type ListedLibrarySkill = { key: string; name: string; aliases: readonly string[] };

/** What one description gave: the keys of catalogue skills it states, and how many new names were filed for review. */
export type SkillsFound = {
  matched: readonly string[];
  proposed: number;
  /** The description sentence each matched key rests on, and the names filed for review with theirs (AIV-P1-688). */
  quotes: Readonly<Record<string, string>>;
  proposals: readonly { name: string; quote: string }[];
  /** The answer was refused or rejected, so nothing was detected: not the same as none found. */
  failed?: true;
};

const NOTHING: SkillsFound = { matched: [], proposed: 0, quotes: {}, proposals: [] };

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
      try {
        const answer = await ai.generateStructured({
          ...proposeSkillsRequest(input, listed, sources),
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
        return {
          matched: answer.matches.map((m) => m.skill),
          proposed,
          quotes: Object.fromEntries(answer.matches.map((m) => [m.skill, m.citations[0]?.quote ?? ''])),
          proposals: answer.proposals.map((p) => ({ name: p.name, quote: p.citations[0]?.quote ?? '' })),
        };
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
