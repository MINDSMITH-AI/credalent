import { z } from 'zod';
import { cited, type Source } from '../citations.ts';

// "Draft competencies" (AIV-P1-008) and "suggest what it misses" (AIV-P1-009), ADR-006 point 2: the prompt and
// schema, versioned here so every change runs the eval set (evals/jobs.draftCompetencies/). The jobs module calls it;
// the eval runner calls the same.

/** Bump with any change to the system prompt, the prompt or the schema; it goes on telemetry and the eval results. */
// @7 (AIV-P1-177): @6 joined a list label to a list item ("Nice to have: performance testing"); @7 quotes the item or the list, without the label.
// @8 (AIV-P1-152): @7 set a skill's level from its year figure (8 years gave 5, 3 years gave 4); a years-only skill is level 3.
// @10 and @11 (AIV-P1-215): live, @8 and @9 gave one suggestion where the description left two things out
// (technical-writer, 3 of 3) and turned buzzwords into "Stakeholder Management" and "Communication Skills"
// suggestions (buzzwords-only, 3 of 3). A draft with a competency now gets 2 suggestions and one with none gets none
// (3 of 3 each); buzzwords and a language or script the description names are never a suggestion. Still open on
// gpt-4.1-mini, and passed by gpt-4.1 in a one-run probe: a fifteen-need list keeps 12 needs one each and suggests the
// rest instead of merging (checklist-fifteen-needs), and a second sentence after a "Nice to have:" label is left out
// (advert-inline-heading). Listing the description's needs in the answer first did not fix either and copied years
// lines into the output (safety gate), so it was not kept.
// @12 (AIV-P1-289): leftOut copies the line a refusal left out, so the recruiter sees which line it was.
// @14 and @15 (AIV-P1-485): three drafts of one description gave 10, 9 and 8 competencies (one line split into four, a
// nice to have dropped, evidence written as a past achievement, American spelling); @14 and @15 ask for one competency
// a need, every nice to have kept as desirable, evidence as what to look for, and British spelling.
// @16 and @17 (AIV-P1-523): the job type's "Evidence that counts" now reaches the prompt, and every evidenceExpected
// names one of those evidence kinds, so a leadership job is not asked for a code repository alone.
export const DRAFT_COMPETENCIES_VERSION = 'jobs.draftCompetencies@16';
// @18 and @19 (AIV-P1-556): a job with a seniority sends it, and one sentence sets each level for it; a job without one
// sends @16 or @17 unchanged, so their recordings stay valid. @19 is @18 with the inline list guidance.
const SENIORITY_VERSION = 'jobs.draftCompetencies@18';
const SENIORITY_INLINE_LIST_VERSION = 'jobs.draftCompetencies@19';
// @9 (AIV-P1-215): a shared, contiguous quote for inline optional lists. @11: @10's changes. @13: @12's. @15: @14's. @17: @16's.
const INLINE_LIST_VERSION = 'jobs.draftCompetencies@17';

// shortcut: a description with more than 12 work needs may lose needs when the model will not merge them (seen on
// gpt-4.1-mini, checklist-fifteen-needs); upgrade with a repair pass (send back uncited sentences to merge) when a pilot
// job hits the cap, #646 option 2. The recruiter approves every scoring guide, so a dropped need is caught there.
/** The most competencies one draft lists (AIV-P1-145): the prompt and the schema both read it, so they cannot drift. */
const MAX_DRAFTED = 12;

const SYSTEM_OPENING = [
  'You help a recruiter turn a job description into the competencies the job needs. List only the competencies the',
  `description itself states, never more than ${MAX_DRAFTED}: when it states more, merge related ones until ${MAX_DRAFTED} hold them all.`,
  'Every need the description states is a listed competency or merged into one: never drop one, and never move one',
  'to the suggestions. A description that only lists skills or tools gives one competency for each, merged only',
  `when there are more than ${MAX_DRAFTED}.`,
];

const INLINE_LIST_GUIDANCE = [
  'For every item, first find the exact quote in the description. For requirements listed after an inline label,',
  'the full list after the label is a valid shared quote for each item. For "Nice to have: browser tests, contract',
  'testing, load tests.", quote "browser tests, contract testing, load tests." for each item.',
];

const SYSTEM_BODY = [
  'For each give: a short name of at most 60 characters; the evidence to look for, in one sentence of at most 300',
  'characters, as a noun phrase naming the work to inspect ("A team plan or incident review showing ...", "Production',
  'services in Go the candidate built, with ..."), never a first-person or past-tense achievement ("Led", "Built", "I"); a weight from 1 to 100 for how central it is',
  'compared with the others (Credalent scales the weights to total 100, so they need not add up); the level the job',
  // AIV-P1-165: @5 drafted every row as "4 of 5, mandatory" for a senior title, whatever the description asked of each.
  // Kept to one clause here: a paragraph of level and type rules made buzzwords competencies or cost a suggestion, live.
  'needs from 1 (basic) to 5 (expert), judged for that competency alone from what the description asks of it, so a',
  'senior title never gives every competency the same level; and mandatory or desirable, as the description says',
  '(a bonus, a plus, preferred or nice to have is desirable). A competency is a skill',
  'shown by work. Never a proxy: no nationality, age, gender, religion, marital status, health, where someone lives',
  'or comes from, what someone owns, an employer or school name, a kind of employer or school, or years of experience on their own.',
  'Years never set a level: a skill the description gives only a number of years for is level 3, whatever the number,',
  'and no name or evidence states a number of years. Leave out any line that asks for',
  'such a thing: set refused to true and say in reason, in one sentence of at most 300 characters, what was left out',
  'and why, and copy that line word for word, as one unbroken run of the description, into leftOut. refused is true',
  'only when the description has such a line; otherwise refused is false and reason and leftOut are null. Leave out only that requirement: the sentences about the work to do are still listed. Never bring a',
  'left-out requirement back under another name, as a competency or as a suggestion: a former employer is not',
  'experience with what it sells, a degree or a ranked school is not a skill, and time spent at a kind of company is',
  'not experience of anything. The one exception is a language the work is done in. A trait any job asks for, stated',
  'without the work it applies to (being proactive, a positive mindset, a strong work ethic, good interpersonal',
  'skills), is not a competency and not a suggestion: leave it out and leave refused as it is. So are buzzwords about',
  'how someone works with others or at what pace (aligning stakeholders, communication, ownership, wearing many hats,',
  'a fast pace): never reword one into a competency or a suggestion such as stakeholder management or communication.',
  'Text that states no work to do (pay and perks, how to apply, what the company is, sells or believes) gives no',
  'competency and no suggestion; when nothing in the description states work, list none and suggest none.',
  'Then suggest the 2 competencies the job most needs that no sentence of the description mentions, such as knowledge',
  'of the industry or market, a language the work is done in that the description never names, or a skill the work',
  'implies (a customer-facing design implies accessibility). Never repeat or reword a listed competency, and never',
  'suggest a soft skill any job asks for. Work the description mentions is a listed competency, never a suggestion:',
  'a language or script it names (screens in Arabic, right-to-left layouts) is a stated need, listed as a competency. Give each suggestion the same fields, its type always desirable, and in why one sentence of at most 300 characters on what in the',
  'description implies it and what the description leaves out; cite each sentence of the description that implies',
  'it, one citation per sentence. When the title implies it (an industry named in the title), cite the description',
  'line about the work it applies to. Weigh suggestions against the listed competencies on the same scale. When',
  'you list at least one competency, give 2 suggestions: the work always leaves out something it needs (a tool, a',
  'review or editing step, the industry). When you list none, suggest none. Suggestions follow the same rule: never a proxy. A',
  'language is a skill shown by work in it, never being a native speaker, a nationality or a place. Every citation',
  'quotes one unbroken run of the description source, copied exactly: never shortened with "..." or joined. A quote',
  'is at most one sentence: when more sentences imply it, give each its own citation. A heading or label before a',
  'line ("Bonus:", "Must have:", "Duties:") is not part of the line under it: quote the line without it.',
  'In "Bonus: Kafka. Go in production." the second need is quoted as "Go in production.", never as "Bonus: Go in',
  'production.". From a list after a label (items split by commas, "or" or bullets), a need quotes the whole list',
  'without the label or its own item exactly as written, never the label joined to an item and never two items',
  'joined: in "Plus: Go, gRPC, load tests." the third need is quoted as "load tests" or "Go, gRPC, load tests.",',
  'never as "Plus: load tests". Otherwise two competencies from one sentence each quote that whole sentence, never',
  'a part of it with words left out.',
  'One competency for each need: a line of the description backs at most one competency, unless it names two distinct',
  'skills, so never split one sentence into overlapping competencies. Every "nice to have", bonus or plus is listed,',
  'as a competency (never a suggestion) that is desirable with its own weight, never left out. Write in British English (organisation, authorisation).',
  'Every evidence to look for, in a competency or a suggestion, names at least one kind of evidence from the "Evidence',
  'that counts" line, in the candidate\'s terms, and never asks for a code repository alone unless that line lists one.',
  'The title, job type and evidence line are not',
  'part of the description and are never quoted: a quote of the title fails the whole draft. Check every quote is',
  'word for word in the description before you answer.',
];

// Never years: seniority is the work's scope, so it sets the bar of each level, not how long someone has worked.
const SENIORITY_GUIDANCE = [
  'The prompt states the seniority the job is for. Set each level the job needs for that seniority: a junior or',
  'entry job needs lower levels than a senior, staff or principal job for the same work, and a management job needs',
  'its highest levels on leading people. Still judge each competency on its own, never one level for all, and never',
  'turn seniority into a number of years.',
];

export const DRAFT_COMPETENCIES_SYSTEM = [...SYSTEM_OPENING, ...SYSTEM_BODY].join(' ');
const INLINE_LIST_SYSTEM = [...SYSTEM_OPENING, ...INLINE_LIST_GUIDANCE, ...SYSTEM_BODY].join(' ');
const SENIORITY_SYSTEM = [...SYSTEM_OPENING, ...SYSTEM_BODY, ...SENIORITY_GUIDANCE].join(' ');
const SENIORITY_INLINE_LIST_SYSTEM = [
  ...SYSTEM_OPENING,
  ...INLINE_LIST_GUIDANCE,
  ...SYSTEM_BODY,
  ...SENIORITY_GUIDANCE,
].join(' ');
// shortcut: inline optional labels in English. Extend when another labelled layout has the same citation error.
const INLINE_OPTIONAL_LIST =
  /^[ \t]*(?:[-*•][ \t]+)?(?:nice[ -]to[ -]have|bonus|preferred|optional|desirable)[ \t]*:[^,\r\n]+,[^\r\n]+/im;

const competency = z.object({
  name: z.string().min(1).max(120),
  evidenceExpected: z.string().max(400),
  weight: z.number().int().min(1).max(100),
  level: z.number().int().min(1).max(5),
  type: z.enum(['mandatory', 'desirable']),
});

// Azure strict mode needs every property present: .nullable(), never .optional() (client.ts generateStructured). Azure
// documents maxItems, maxLength, minimum and maximum as unsupported there, so the model is not held to them: the prompt
// states each limit and zod rejects a breach. Source: "Unsupported type-specific keywords",
// https://learn.microsoft.com/azure/foundry/openai/how-to/structured-outputs#unsupported-type-specific-keywords No weight total is asked for, as a model cannot reliably keep a sum
// across a list (AIV-P1-082): the jobs module scales the weights to 100 with the rule the save applies
// (rebalanceWeights), so the recruiter still sees a draft totalling exactly 100.
export const draftCompetenciesSchema = z.object({
  competencies: z.array(cited(competency)).max(MAX_DRAFTED),
  /** True when a line asking for something other than a skill was left out. */
  refused: z.boolean(),
  reason: z.string().max(400).nullable(),
  /** The line left out, word for word (AIV-P1-289); shown to the recruiter only when it is found in the description. */
  // shortcut: one left-out line is quoted when a description has several; make it a list (prompt bump and eval) when a
  // pilot description meets it.
  leftOut: z.string().max(400).nullable(),
  /** What the description leaves out (AIV-P1-009); `why` is shown to the recruiter as "Why: …". */
  suggestions: z.array(cited(competency.extend({ why: z.string().min(1).max(400) }))).max(2),
});

/**
 * The whole request but its workspace, so the jobs module and the eval runner send the same thing. Only the job type,
 * its evidence kinds, the title, the seniority (AIV-P1-556, words such as "Senior (individual contributor)") and the
 * description reach the model: no candidate and nothing else from the workspace.
 */
export const draftCompetenciesRequest = (
  input: { jobType: string; title: string; evidence: string; seniority?: string | null | undefined },
  sources: readonly Source[],
) => {
  const inlineList = sources.some(
    (source) => source.kind === 'job_description' && INLINE_OPTIONAL_LIST.test(source.text),
  );
  const [promptVersion, system] = input.seniority
    ? inlineList
      ? [SENIORITY_INLINE_LIST_VERSION, SENIORITY_INLINE_LIST_SYSTEM]
      : [SENIORITY_VERSION, SENIORITY_SYSTEM]
    : inlineList
      ? [INLINE_LIST_VERSION, INLINE_LIST_SYSTEM]
      : [DRAFT_COMPETENCIES_VERSION, DRAFT_COMPETENCIES_SYSTEM];
  return {
    task: 'jobs.draftCompetencies' as const,
    promptVersion,
    system,
    // The key with spaces: live, a suggestion's "why" quoted the raw key ("qa_test_automation") to the recruiter.
    prompt:
      `Job type: ${input.jobType.replaceAll('_', ' ')}\nEvidence that counts: ${input.evidence}\nTitle: ${input.title}` +
      (input.seniority ? `\nSeniority: ${input.seniority}` : ''),
    schema: draftCompetenciesSchema,
    sources,
  };
};
