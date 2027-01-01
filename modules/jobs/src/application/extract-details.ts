import {
  extractDetailsRequest,
  type AiClient,
  type EXTRACT_LEVELS,
  type extractDetailsSchema,
  type Source,
} from '@credalent/ai';
import type { z } from 'zod';
import { nameKey } from '../domain/catalogue.ts';
import { WORK_PATTERNS, type WorkPattern } from '../domain/job.ts';
import { jobFactsSchema, minorPerMajor, type JobFacts } from '../domain/job-facts.ts';
import { askedOfPerson } from '../domain/languages.ts';
import { SENIORITY_LEVELS, SENIORITY_TRACKS, type Seniority } from '../domain/seniority.ts';

// "Read the job's details" (AIV-P1-670, AIV-P1-687, ADR-006): every fact about the job a pasted or uploaded description
// states, each with the quote it rests on. Saves nothing and reads nothing from the database: the recruiter
// edits every field before the job is saved.

/** One fact and the unbroken text of the description that states it. */
export type ExtractedField<T> = { value: T; quote: string };

export type ExtractedDetails = {
  title: ExtractedField<string> | null;
  company: ExtractedField<string> | null;
  location: ExtractedField<string> | null;
  workMode: ExtractedField<WorkPattern> | null;
  team: ExtractedField<string> | null;
  seniority: ExtractedField<Seniority> | null;
  /** The other stated facts that passed their checks (AIV-P1-687); one that does not is dropped, never patched. */
  facts: JobFacts;
  /** The description states pay the answer could not give in full (no currency, a range the wrong way round). */
  salaryUnreadable?: true;
};

type Answered<T> = { found: false } | { found: true; value: T; citations: { quote: string }[] };

/**
 * A fact is kept only with a quote to inspect; one found with no citation, an empty value or a work mode outside the three is
 * dropped, never guessed (AGENTS.md 1.6, 3.12).
 */
export function keepCited<T>(answer: Answered<T>, valid: (value: T) => boolean = () => true): ExtractedField<T> | null {
  if (!answer.found) return null;
  const quote = answer.citations[0]?.quote;
  return quote && valid(answer.value) ? { value: answer.value, quote } : null;
}

const text = (value: string) => value.trim() !== '';

/** What a quote must say for each level: never a number of years (AIV-P1-800). */
// shortcut: English level words; add Arabic ones when Arabic descriptions name a level in Arabic only.
const LEVEL_WORDS: Record<(typeof EXTRACT_LEVELS)[number], RegExp> = {
  entry: /\b(?:entry[ -]level|graduate|trainee|intern(?:ship)?|fresher)\b/i,
  junior: /\b(?:junior|jr|associate)\b/i,
  mid: /\b(?:mid|middle|intermediate)\b/i,
  senior: /\b(?:senior|sr)\b/i,
  staff: /\bstaff\b/i,
  principal: /\bprincipal\b/i,
  lead: /\b(?:lead|leader)\b/i,
  manager: /\b(?:manager|head)\b/i,
  senior_manager: /\b(?:senior|sr)\b.*\bmanager\b/i,
  director: /\b(?:director|head|vp|vice president|chief)\b/i,
};

const wordsOf = (value: string) => value.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** "Full time, permanent" without the words its own quote lacks: the model adds a usual one the description does not say. */
function statedWords(field: ExtractedField<string> | null): string | undefined {
  if (!field) return undefined;
  const quote = wordsOf(field.quote);
  // "month" is stated by "months", and the other way round.
  const states = (word: string) => quote.some((q) => q === word || q === `${word}s` || `${q}s` === word);
  const parts = field.value.split(/[,;/]/).map((part) =>
    part
      .split(/\s+/)
      .filter((token) => wordsOf(token).length > 0 && wordsOf(token).every(states))
      .join(' '),
  );
  return parts.filter(text).join(', ') || undefined;
}

type Answer = z.infer<typeof extractDetailsSchema>;

const trackOf = (level: string) =>
  SENIORITY_TRACKS.find((track) => (SENIORITY_LEVELS[track] as readonly string[]).includes(level));

const value = <T>(field: Answered<T>) => keepCited(field)?.value;

function factsOf(answer: Answer, description: string): JobFacts {
  const salary = value(answer.salary);
  // The schema drops a currency that is not ISO 4217, and the salary with it.
  const currency = salary?.currency ?? '';
  const per = /^[A-Z]{3}$/.test(currency) ? minorPerMajor(currency) : 0;
  const stated: Record<keyof JobFacts, unknown> = {
    employmentType: statedWords(keepCited(answer.employmentType)),
    salary: salary &&
      per > 0 && {
        minMinor: Math.round(salary.min * per),
        maxMinor: Math.round(salary.max * per),
        currency,
        ...(salary.period && { period: salary.period }),
      },
    bonus: value(answer.bonus),
    openings: value(answer.openings),
    startDate: value(answer.startDate),
    officeDaysPerWeek: value(answer.officeDays),
    languages: askedOfPerson(value(answer.languages) ?? [], description),
    visa: value(answer.visa),
    interviewRounds: value(answer.interviewRounds),
    other: answer.other.filter((o) => o.citations[0]?.quote).map((o) => ({ label: o.label, value: o.value })),
  };
  // Field by field, so one value out of range never loses the rest.
  return Object.fromEntries(
    Object.entries(jobFactsSchema.shape).flatMap(([key, schema]) => {
      const parsed = schema.safeParse(stated[key as keyof JobFacts]);
      const empty = Array.isArray(parsed.data) && parsed.data.length === 0;
      return parsed.success && parsed.data !== undefined && !empty ? [[key, parsed.data]] : [];
    }),
  ) as JobFacts;
}

export function detailsExtraction(ai: Pick<AiClient, 'generateStructured'>) {
  return {
    async extractDetails(workspaceId: string, description: string): Promise<ExtractedDetails> {
      const sources: Source[] = [{ id: 'description', kind: 'job_description', text: description }];
      const answer = await ai.generateStructured({ ...extractDetailsRequest(sources), workspaceId });
      const named = keepCited(answer.seniority);
      const level = named && LEVEL_WORDS[named.value].test(named.quote) ? named : null;
      const company = keepCited(answer.company, text);
      const track = level && trackOf(level.value);
      const facts = factsOf(answer, description);
      return {
        title: keepCited(answer.title, text),
        company,
        location: keepCited(answer.location, text),
        workMode: keepCited(answer.workMode, (mode) => (WORK_PATTERNS as readonly string[]).includes(mode)),
        // The employer is not a team (AIV-P1-781).
        team: keepCited(answer.team, (team) => text(team) && nameKey(team) !== nameKey(company?.value ?? '')),
        seniority: level && track ? { value: { track, level: level.value } as Seniority, quote: level.quote } : null,
        facts,
        ...(keepCited(answer.salary) && !facts.salary && { salaryUnreadable: true as const }),
      };
    },
  };
}
