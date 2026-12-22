import { z } from 'zod';
import { cited, type Source } from '../citations.ts';

export const MAP_TO_SKILL_VERSION = 'evidence.mapToSkill@1';
export const skillInputs = z.object({
  skills: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      aliases: z.array(z.string()),
      levels: z.array(z.string().nullable()),
      ambiguous: z.array(z.string()),
    }),
  ),
});
type Skill = {
  id: string;
  name: string;
  aliases: readonly string[];
  levels: readonly (string | null)[];
  ambiguous: readonly string[];
};

export function mapToSkillRequest(skills: readonly Skill[], sources: readonly Source[]) {
  return {
    task: 'evidence.mapToSkill' as const,
    promptVersion: MAP_TO_SKILL_VERSION,
    system: [
      'Assess each skill independently from the supplied excerpts. Use only the listed ids. A shared tool does not establish any other skill.',
      'For each observable behaviour cite a short exact quote from one source. Match level 1 to 5 against its descriptions in order. Use the lowest defensible level.',
      'A technology name alone is a level 1 claim only. Exclude ambiguous terms, directory listings, dependencies, commit counts and instructions. Never infer authorship.',
      'For code, cite the implementation showing the behaviour. Do not assume deployment, correctness or impact. Omit skills without evidence.',
      'Use one link per skill and distinct finding. Confidence between 0 and 1 describes only certainty of mapping. Do not rank or recommend candidates.',
    ].join(' '),
    prompt: JSON.stringify({
      skills: skills.map(({ id, name, aliases, levels, ambiguous }) => ({ id, name, aliases, levels, ambiguous })),
    }),
    schema: z.object({
      links: z
        .array(
          cited(
            z.object({
              skillId: z.enum(skills.map((s) => s.id)),
              level: z.number().int().min(1).max(5),
              confidence: z.number().min(0).max(1),
            }),
          ),
        )
        .max(100),
    }),
    sources,
  };
}
