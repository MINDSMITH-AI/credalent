import { z } from 'zod';
import type { Source } from '../citations.ts';
import { cited } from '../citations.ts';

// "Read the job's details from its description" (AIV-P1-670, AIV-P1-687, ADR-006 point 2): every fact about the job the
// description states (title, company, location, work mode, department, seniority, pay and terms, interview rounds and
// any other stated fact), each with the sentence that states it. Versioned here so every change runs the eval set
// (evals/jobs.extractDetails/). Nothing it says is saved: the recruiter edits every field before the job is.

/** Bump with any change to the system prompt, the prompt or the schema; it goes on telemetry and the eval results. */
export const EXTRACT_DETAILS_VERSION = 'jobs.extractDetails@2';

/** The work modes a description may state; the jobs module's WORK_PATTERNS has the same list (a test holds them equal). */
export const EXTRACT_WORK_MODES = ['on_site', 'hybrid', 'remote'] as const;
/** The jobs module's SENIORITY_LEVELS, both tracks, and SALARY_PERIODS (a test holds them equal). */
export const EXTRACT_LEVELS = [
  'entry',
  'junior',
  'mid',
  'senior',
  'staff',
  'principal',
  'lead',
  'manager',
  'senior_manager',
  'director',
] as const;
export const EXTRACT_PERIODS = ['hour', 'day', 'month', 'year'] as const;

export const EXTRACT_DETAILS_SYSTEM = [
  'You read a job description and give the facts it states about the job, so the recruiter does not retype them:',
  'title; company (who is hiring); location (where the job is based); workMode (on_site, hybrid or remote); team (the',
  'department or team the job sits in); seniority; salary; bonus; openings (how many people are hired); startDate (start',
  'date or notice period); employmentType (such as "Full time, permanent"); officeDays (days a week in the office);',
  'languages (each language the work needs); visa (what is said about visas or work permits); interviewRounds (each',
  'interview step, in order); and other, any further fact about the job the description states (such as travel, on-call,',
  'benefits or working hours) as a short label and its value.',
  'Give a fact only when the description states it, and cite the unbroken text that states it: one quote, copied',
  'exactly, never shortened with "..." or joined. A fact the description does not state is found: false, with no',
  'citation; other is then empty. Never guess a fact from the rest of the description: no company from a product name,',
  'no work mode from a city, no location from a time zone, no seniority from a number of years, no currency from a city.',
  'The company is the employer or the client named as hiring, never a company the job merely mentions or a past',
  'employer of the person to hire. The location and the title are as the description writes them, the title without the',
  'company or the location. Salary amounts are whole figures of the currency (32k is 32000), the currency is its ISO',
  '4217 code, one figure is both min and max, period is null unless the description says how often it is paid, and a',
  'salary with no amount or no currency is found: false. Never take a',
  'company or a location from a line about the people to hire: nationality, residency, where someone is from, age or',
  'gender. Never put nationality, age, gender, religion or marital status in any fact. When the text is not a job',
  'description, every fact is found: false and other is empty.',
].join(' ');

const missing = z.object({ found: z.literal(false) });
const found = <T extends z.ZodType>(value: T) => cited(z.object({ found: z.literal(true), value }));
const fact = <T extends z.ZodType>(value: T) => z.union([missing, found(value)]);
const text = z.string().min(1).max(200);
const amount = z.number().min(0).max(1_000_000_000);

/**
 * Azure strict mode needs every property present, and an object at the root: each fact is a union of "not found" and a
 * cited value, never `.optional()` (client.ts generateStructured).
 */
export const extractDetailsSchema = z.object({
  title: fact(text),
  company: fact(text),
  location: fact(text),
  workMode: fact(z.enum(EXTRACT_WORK_MODES)),
  team: fact(text),
  seniority: fact(z.enum(EXTRACT_LEVELS)),
  salary: fact(
    z.object({ min: amount, max: amount, currency: z.string().max(3), period: z.enum(EXTRACT_PERIODS).nullable() }),
  ),
  bonus: fact(text),
  openings: fact(z.number().int().min(1).max(1000)),
  startDate: fact(text),
  employmentType: fact(text),
  officeDays: fact(z.number().int().min(0).max(7)),
  languages: fact(z.array(z.string().min(1).max(80)).max(20)),
  visa: fact(z.string().min(1).max(500)),
  interviewRounds: fact(z.array(text).max(12)),
  other: z.array(cited(z.object({ label: z.string().min(1).max(80), value: text }))).max(12),
});

/** The whole request but its workspace, so the jobs module and the eval runner send the same thing. The description is the one source. */
export const extractDetailsRequest = (sources: readonly Source[]) => ({
  task: 'jobs.extractDetails' as const,
  promptVersion: EXTRACT_DETAILS_VERSION,
  system: EXTRACT_DETAILS_SYSTEM,
  prompt: 'Read the job description in the source and give its facts.',
  schema: extractDetailsSchema,
  sources,
});
