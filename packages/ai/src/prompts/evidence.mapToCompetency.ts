import { z } from 'zod';
import { citation, type Source } from '../citations.ts';

// "Map evidence to competencies" (AIV-P1-027), ADR-006 point 2: the prompt and schema, versioned here so every change
// runs the eval set (evals/evidence.mapToCompetency/). The evidence module calls it; the eval runner calls the same.
// The model only suggests: the evidence module's guards decide the stored strength and provenance, and code alone
// checks each quote (citations.ts).

/** Bump with any change to the system prompt, the prompt or the schema; it is stored on every mapped link. */
export const MAP_TO_COMPETENCY_VERSION = 'evidence.mapToCompetency@9';
// @9 (AIV-P1-792, 31 Dec 2026): the quote is written before anything is graded (strict output follows the schema's order,
// so on @8 the level came first and the quote was found for it). A CV has its own shorter prompt that asks for no strength
// and no label, which code always decided, and says work in other words still links; the shared prompt lost its CV rules.
// A competency with no level descriptions is graded against one example per level. Not run live yet (#1892).
// @8 (AIV-P1-557, AIV-P2-129 in part): a competency that has a guide carries its level descriptions (1 to 5), indicators
// and code anchors in its prompt line, and the system prompt then says how to use them (level the work against them, an
// indicator never raises a level alone, a code anchor is a check to look for in a repository). A request with no guide
// is word for word @7's, so its recorded answers stand.
// @7 (AIV-P1-467): a CV line naming work, a result or a responsibility in a competency's own area is a claim to link,
// with no tool or skill word needed (on @6 a VP's "led 3 PMs" and "increased revenue 300%" were left unlinked, so 7 of 12
// QA CVs showed "CV covers 0%"); praise with no work named links at level 1; a word that only appears is still no link.
// @6 (AIV-P1-181): a test tool's own files under a test folder are code using it, as the classifier grades them since
// AIV-P1-180; only a language or library there, or anything under an example or fixture folder, is declaration.
// @5 (AIV-P1-157): a CV line that only rates the candidate maps at level 1 however it is worded; a link's quote names the
// competency's own subject, never a neighbouring practice; a cv source is rule 1 whatever its layout (on @4 a CV laid
// out one fragment per line was labelled submitted and rated Strong in about half the live runs).
// @4 (AIV-P1-156): a link whose quote is not in its source is dropped and counted, not the whole answer. On @3 a CV laid
// out one fragment per line had its whole mapping rejected on both attempts in about half the live runs.

// shortcut: "at most 12 words, from a single line" is advice the model may break (recorded quotes span lines); nothing
// enforces it and a stored excerpt may be multi-line. Enforce it in checkOutput if long excerpts hurt the profile.
// Added only when a competency carries a guide (mapToCompetencyRequest).
export const MAP_TO_COMPETENCY_GUIDE_RULES = [
  'A competency may list what each level 1 to 5 looks like, indicators and code anchors. Choose the level whose',
  'description the work in the evidence matches; a level is never higher than what its quote shows. An indicator is',
  'something to look for, never a reason to link or to raise a level by itself; a sign that the level is overstated',
  'lowers the level you give. A code anchor names what a repository shows at that level: compare the repository',
  'against it when the competency lists them, and use the level descriptions when it does not.',
].join(' ');

/** Added only when a competency has no level descriptions: a made-up competency, so no example is any job's own work. */
// The team's size is the same throughout: a step is ownership, difficulty and proof of effect, never a large employer.
export const MAP_TO_COMPETENCY_LEVEL_EXAMPLES = [
  'When a competency lists no level descriptions, place the work by these examples for a made-up competency, "Running a',
  'booking system", all in one small team: 1, "familiar with the booking system"; 2, "entered bookings from a checklist a',
  'colleague wrote"; 3, "ran the bookings alone and cut double bookings from 9 to 2 a week"; 4, "redesigned how a',
  'booking is made so that two can no longer clash, and showed none did in the next 500"; 5, "worked out why bookings',
  'were lost where nobody had an answer, wrote the method the others now use and measured it before and after". A step is',
  'who owned the work, how hard it was and how its effect was shown, never the size of the employer, team or budget;',
  'the examples are never words to look for.',
].join(' ');

const INTRO =
  "You map a job candidate's evidence to the competencies of the job's approved rubric, listed in the prompt by id.";
const QUOTE_FIRST = [
  'For each piece of evidence that shows a competency, give, in this order: one citation quoting the few words or',
  'numbers the link rests on (at most 12 words), from a single line, copied as one unbroken run exactly as written,',
  'never shortened with "..." or joined from separate places; competencyId, copied exactly from the list;',
].join(' ');
const LEVEL_AND_LIMIT = [
  'level: 1 (basic) to 5 (expert), the work this evidence alone shows against the competency; limit: one sentence on',
  'what this evidence does not show, such as who reviewed the work, its scale or its effect.',
  'A line that only rates the candidate\'s own skill or knowledge and names no work done with it ("Expert in X",',
  '"proficient in X", "excellent knowledge of X", a skill bar) is level 1, however confident its wording; only work',
  'the line names (a suite built, tests run, a defect found, a service shipped) raises a level.',
  'Link a line only to a competency whose own subject (its skill, tool or kind of work) the quoted words name: a',
  'neighbouring practice is not that subject (a code review habit is not a static analysis tool, building a',
  'dashboard is not data modelling, on-call duty is not capacity planning).',
].join(' ');
const PLACEHOLDERS = [
  'A quote never contains a placeholder ([CANDIDATE], [EMAIL_1], [PHONE_1]): for "[CANDIDATE] wrote the scorer", quote',
  '"wrote the scorer".',
].join(' ');
const ABSENT = [
  'Never map a competency nothing in the sources shows, and never treat a competency as shown because nothing',
  'contradicts it.',
].join(' ');
const CHANGES = [
  'Then, in changes, give at most 3 concrete checks or pieces of evidence that would most raise confidence in this',
  'mapping, each naming the competencyId it is about, in one sentence',
].join(' ');

/** Every source but a CV. */
export const MAP_TO_COMPETENCY_SYSTEM = [
  INTRO,
  QUOTE_FIRST,
  'strength and label by the rules below;',
  LEVEL_AND_LIMIT,
  PLACEHOLDERS,
  'Strength, by the first rule that fits the sources the link cites. The kind attribute of a source decides, never',
  'its wording or layout.',
  '1. A source written by the candidate in the first person, that only describes themselves ("I am an expert", "I',
  'evaluate every release"): "strength": "claim" with "label": "claim".',
  '2. A repository: first, when its skill signal line says declaration_only, or it only declares the skill (a manifest',
  'dependency, a README mention, a language or library whose code is only under test folders, any skill whose files',
  'are only under example or fixture folders), "supporting", whatever its commits. A test tool\'s own files under a',
  'test folder (Playwright specs under tests/) are code using that tool, not a declaration. Otherwise, from',
  '"authored A of B commits", "strong" when A is more than half of B (148 of 171) and "medium" when not (140 of 410).',
  'A skill signal grades the code, not who wrote it, and never raises this. Label "submitted".',
  "3. A document that is itself the candidate's work, open to inspection (a requirements document, design or report",
  'they wrote, a shipped product, a portal submission): "medium", label "submitted".',
  '4. Any other indirect signal (a reference, a talk, a public post, a write-up about the work): "supporting", label',
  '"submitted".',
  'Only rule 1 gives label "claim": a document that speaks of [CANDIDATE] in the third person is "submitted".',
  "A repository's file paths show what its code does; its name alone is never evidence of a competency.",
  ABSENT,
  `${CHANGES}; leave changes empty when every competency is shown by strong evidence.`,
].join(' ');

/** A CV: every line is the candidate's own claim, which code records (guardLinks), so no strength or label is asked for. */
export const MAP_TO_COMPETENCY_CV_SYSTEM = [
  INTRO,
  'The evidence is their CV, whatever its layout: every line is their own claim.',
  QUOTE_FIRST,
  LEVEL_AND_LIMIT,
  "A CV line naming work, a result or a responsibility in a competency's own area is a claim to link even when it",
  'names no tool or skill: leading, hiring or growing a team speaks to leading one; a delivery, revenue or adoption',
  'figure the candidate reports speaks to owning that outcome. The line need not use the words of the competency:',
  'match the work it describes ("kept the books for two shops" speaks to financial record keeping), and link a line',
  'to each competency its work shows. A line of praise that names no work ("built a',
  'world-class team", "transformed culture") still links, at level 1, to the competency whose area it names. A word',
  "that only appears in a line (a tool, a sector, a ceremony) does not put the line in a competency's area.",
  PLACEHOLDERS,
  ABSENT,
  `${CHANGES}.`,
].join(' ');

// The quote first, so the model grades what it has quoted: strict output is written in the schema's order.
const quoted = z.object({ citations: z.array(citation).min(1), competencyId: z.string().min(1).max(64) });
const graded = {
  level: z.number().int().min(1).max(5),
  // A limit with no words would leave the link stating nothing about what it does not show.
  limit: z.string().min(1).max(300).regex(/\S/),
};
const cvLink = quoted.extend(graded);
const link = quoted.extend({
  strength: z.enum(['strong', 'medium', 'supporting', 'claim']),
  label: z.enum(['submitted', 'claim']),
  ...graded,
});

// Azure strict mode needs every property present: .nullable(), never .optional() (client.ts generateStructured).
// `changes` allows more than the 3 asked for: the evidence module ranks them and keeps 3, so a fourth rejects nothing.
const changes = z
  .array(z.object({ competencyId: z.string().min(1).max(64), text: z.string().min(1).max(300) }))
  .max(10);
export const mapToCompetencySchema = z.object({ links: z.array(link).max(40), changes });
export const mapCvToCompetencySchema = z.object({ links: z.array(cvLink).max(40), changes });

/** What the catalogue says about a competency (AIV-P1-557); the jobs module's `CompetencyGuide`, structurally. */
export type CompetencyGuideInput = {
  levels: { readonly [level in 1 | 2 | 3 | 4 | 5]?: string | undefined } | null;
  indicators: readonly string[];
  negativeIndicators: readonly string[];
  anchors: Readonly<Record<1 | 3 | 5, readonly string[]>> | null;
};
export type RubricCompetencyInput = {
  id: string;
  name: string;
  evidenceExpected: string;
  guide?: CompetencyGuideInput | null | undefined;
};

const guideLines = (guide: CompetencyGuideInput) =>
  [
    ...(guide.levels
      ? [
          `  Levels: ${([1, 2, 3, 4, 5] as const).flatMap((n) => (guide.levels?.[n] ? [`${n}: ${guide.levels[n]}`] : [])).join(' | ')}`,
        ]
      : []),
    ...(guide.indicators.length ? [`  Indicators: ${guide.indicators.join('; ')}`] : []),
    ...(guide.negativeIndicators.length
      ? [`  Signs the level is overstated: ${guide.negativeIndicators.join('; ')}`]
      : []),
    ...(guide.anchors
      ? [`  Code anchors: ${([1, 3, 5] as const).map((n) => `${n}: ${guide.anchors?.[n].join('; ')}`).join(' | ')}`]
      : []),
  ].join('\n');

const competencyLine = (c: RubricCompetencyInput) => {
  const line = `- ${c.id}: ${c.name}. Evidence expected: ${c.evidenceExpected}`;
  const guide = c.guide ? guideLines(c.guide) : '';
  return guide ? `${line}\n${guide}` : line;
};

/**
 * The whole request but its workspace, so the evidence module and the eval runner send the same thing. The rubric is
 * the workspace's own text; every candidate source goes in `sources`, wrapped as untrusted (AIV-P1-070). A link citing
 * text not in its source is dropped, never re-quoted, and the rest kept (`dropInvalidCitations`); a schema error still
 * rejects the whole answer.
 */
export const mapToCompetencyRequest = (competencies: readonly RubricCompetencyInput[], sources: readonly Source[]) => {
  const cv = sources.some((s) => s.kind === 'cv');
  return {
    task: 'evidence.mapToCompetency' as const,
    promptVersion: MAP_TO_COMPETENCY_VERSION,
    system: [
      cv ? MAP_TO_COMPETENCY_CV_SYSTEM : MAP_TO_COMPETENCY_SYSTEM,
      ...(competencies.some((c) => c.guide) ? [MAP_TO_COMPETENCY_GUIDE_RULES] : []),
      ...(competencies.some((c) => !c.guide?.levels) ? [MAP_TO_COMPETENCY_LEVEL_EXAMPLES] : []),
    ].join(' '),
    prompt: `Competencies:\n${competencies.map(competencyLine).join('\n')}`,
    schema: cv ? mapCvToCompetencySchema : mapToCompetencySchema,
    sources,
    dropInvalidCitations: true,
    tidyLayout: true,
  };
};

/**
 * One request per source (AIV-P1-549): a source is graded on its own text and the rubric alone, so an edit to a CV
 * never moves a repository's grade. Sent together, live, a hobby line or "living in" for "based in" in the CV turned
 * the repository's strong, submitted link into a supporting claim in 3 of 30 runs; alone it was graded the same in 10
 * of 10. The evidence module and the eval runner both send these.
 */
export const mapToCompetencyRequests = (competencies: readonly RubricCompetencyInput[], sources: readonly Source[]) =>
  sources.map((source) => mapToCompetencyRequest(competencies, [source]));
