import { z } from 'zod';
import { cited, type Source } from '../citations.ts';
import { asksProtectedTrait } from './assessment.suggestQuestions.ts';
import { MAX_TASK_WORDS } from './interviews.generateGuide.ts';

// "Make a variant for this candidate" (AIV-P2-056): one live task rewritten on its surface (numbers, made-up names,
// setting) so a task passed around before an interview does not carry its answer. What it tests stays: the competency
// is named in the prompt, and the AI-use policy, the suggested time and the competency are copied by the interviews
// module, never asked of the model. The variant cites the original task (S1, the one source); the evidence the original
// task probes is carried over by the interviews module from the guide's own citations, never re-quoted by the model
// (live, gpt-main left a second source uncited in 3 of 6 attempts). The interviewer sees both side by side before
// anything is revealed.
/** Bump with any change to the system prompt, the prompt or the schema; it is on telemetry. */
export const LIVE_TASK_VARIANT_VERSION = 'interviews.liveTaskVariant@1';

export const LIVE_TASK_VARIANT_SYSTEM = [
  'You rewrite one live interview task into a variant for one candidate, so that a task passed around before an',
  'interview does not give away its answer. The prompt names the competency the task tests; source S1 is the task.',
  'Keep what the task tests: the same competency, the same kind of problem, the same steps, the same difficulty and',
  'about the same length. Change its surface: every number, every made-up company, product, team or person name, and',
  "the setting (the market, product line or time period), so that the original's answer does not answer the variant.",
  'Use made-up names and data only, never a real company, product or person, and never real or unpaid production work.',
  `The scenario speaks to the candidate as "you", in at most ${MAX_TASK_WORDS} words. It holds no title, no time limit, nothing`,
  'about AI use and no hint of the answer.',
  'citations quote S1: the part of the task the variant keeps, a few words copied as one unbroken run exactly as written.',
  'Never mention age, nationality, religion, family, health, gender or any other personal trait.',
].join(' ');

const words = (text: string) => text.trim().split(/\s+/).length;
const issue = (reason: string) => ({ code: 'custom' as const, path: ['variant'], message: reason, params: { reason } });

/**
 * The rules a variant's text breaks: too long (`task_too_long`) or naming a personal trait (`protected_trait`). The
 * schema applies them to the model's answer, and the interviews module again to the text revealed as a variant.
 */
export const variantRules = (scenario: string): string[] => [
  ...(words(scenario) > MAX_TASK_WORDS ? ['task_too_long'] : []),
  ...(asksProtectedTrait(scenario) ? ['protected_trait'] : []),
];

/**
 * One variant, rejected (so the client asks once more) when it breaks `variantRules`. Its citations must quote the task
 * (the citation contract). Azure strict mode needs every property present.
 */
export const liveTaskVariantSchema = z
  .object({ variant: cited(z.object({ scenario: z.string().min(1) })) })
  .superRefine(({ variant }, ctx) => {
    for (const rule of variantRules(variant.scenario)) ctx.addIssue(issue(rule));
  });

/**
 * The whole request but its workspace and identifiers, so the interviews module and the eval runner send the same
 * thing: the competency in the prompt, the original task as the one source.
 */
export const liveTaskVariantRequest = (competency: string, task: Source) => ({
  task: 'interviews.liveTaskVariant' as const,
  promptVersion: LIVE_TASK_VARIANT_VERSION,
  system: LIVE_TASK_VARIANT_SYSTEM,
  prompt: `Write one variant of the task in S1.\nCompetency it tests: ${competency}`,
  schema: liveTaskVariantSchema,
  sources: [task],
});
