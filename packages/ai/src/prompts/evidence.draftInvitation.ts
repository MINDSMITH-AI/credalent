import { z } from 'zod';
import { cited, sourceLabel, type Source } from '../citations.ts';
import { namedWords, namesOne, short, THING, words } from './evidence.draftRequest.ts';

// "Draft the job invitation from cited work" (AIV-P2-157), ADR-006 point 2: one or two short noun phrases naming work a
// person already showed, each citing the source it names. The model is shown only that person's inspected evidence for
// the job: never their name, a score, a note or another candidate. Code writes the rest of the message from
// packages/i18n, so the model can state nothing else. Versioned here so every change runs the eval set
// (evals/evidence.draftInvitation/). A person reads, edits and sends it (AGENTS.md 1.5).

/** Bump with any change to the system prompt, the prompt or the schema. */
export const DRAFT_INVITATION_VERSION = 'evidence.draftInvitation@1';

const MAX_PHRASE_WORDS = 12;
const MAX_WORKS = 2;
// The only words a phrase may hold that its sources do not.
const GLUE = ['a', 'an', 'the', 'of', 'for', 'and', 'in', 'on', 'to', 'your'];

export const DRAFT_INVITATION_SYSTEM = [
  'You help a recruiter invite a person to a new job by naming work that person already showed. Each source is one piece',
  `of that work, the most relevant first. Give works: one or, when two sources show different work, ${MAX_WORKS}, each with`,
  `phrase, a noun phrase of at most ${MAX_PHRASE_WORDS} words that starts with "a", "an", "the" or "your" and names the work`,
  '("the Playwright test harness for checkout"), and citations, quoting the few words of the source the phrase names,',
  'copied exactly.',
  "Build each phrase only from words one of its cited sources holds, never joining two sources; the only other words allowed are 'a', 'an', 'the', 'of',",
  "'for', 'and', 'in', 'on', 'to' and 'your'. Name the thing made, never how good it is, who made it or how much of it.",
  'If the sources name no piece of work, give an empty list.',
  "Never write a person's name, even one a source gives, or a placeholder such as [CANDIDATE] or [EMAIL_1]. Never",
  'mention a score, a level, a decision, another candidate, or age, nationality, religion, family, health, gender or any',
  'other personal trait.',
].join(' ');

/** Words as they are compared: no case, and a plural reads as its singular. */
const tokens = (text: string) =>
  (text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).map((w) => w.replace(/s$/, ''));
const glue = new Set(GLUE.flatMap(tokens));

/**
 * An answer with a word that no single cited source holds (`not_in_source`) or a person joined to the work
 * (`names_person`) is rejected whole, never trimmed (AGENTS.md 3.7), and the caller shows its template: a real quote
 * cannot carry an invented phrase, nor two quotes one made of both.
 * shortcut: words are checked, not sense, so work a source denies ("I did not build the fraud model") passes, and so does
 * a name `namedWords` misses ("Omar reviewed it"); the recruiter reads it before sending. Widen both if a pilot draft shows one.
 */
export const draftInvitationSchema = (sources: readonly Pick<Source, 'text'>[]) => {
  const names = namedWords(sources.map((s) => s.text));
  const held = new Map(sources.map((s, i) => [sourceLabel(i), new Set(tokens(s.text))]));
  return z.object({
    works: z
      .array(
        cited(z.object({ phrase: short(MAX_PHRASE_WORDS) })).superRefine(({ phrase, citations }, ctx) => {
          const refuse = (reason: string) =>
            ctx.addIssue({ code: 'custom', path: ['phrase'], message: reason, params: { reason } });
          if (!THING.test(phrase) || words(phrase) < 2) refuse('not_a_thing');
          if (namesOne(phrase, names)) refuse('names_person');
          // No citation, or one of an unknown source, is refused by the citation check, which names it.
          const cites = citations.map((c) => held.get(c.sourceId));
          if (cites.length === 0 || cites.includes(undefined)) return;
          if (!cites.some((source) => tokens(phrase).every((w) => glue.has(w) || source?.has(w))))
            refuse('not_in_source');
        }),
      )
      .max(MAX_WORKS),
  });
};

/** The whole request but its workspace and identifiers, so the evidence module and the eval runner send the same thing. */
export const draftInvitationRequest = (sources: readonly Source[]) => ({
  task: 'evidence.draftInvitation' as const,
  promptVersion: DRAFT_INVITATION_VERSION,
  system: DRAFT_INVITATION_SYSTEM,
  prompt: 'Name the work to mention in the invitation, from the sources below.',
  schema: draftInvitationSchema(sources),
  sources,
});
