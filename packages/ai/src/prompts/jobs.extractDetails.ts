import { z } from 'zod';
import type { Source } from '../citations.ts';
import { cited } from '../citations.ts';

// "Read the job's details from its description" (AIV-P1-670, ADR-006 point 2): the title, the hiring company, the
// location and the work mode, each with the sentence that states it. Versioned here so every change runs the eval set
// (evals/jobs.extractDetails/). Nothing it says is saved: the recruiter edits every field before the job is.

/** Bump with any change to the system prompt, the prompt or the schema; it goes on telemetry and the eval results. */
export const EXTRACT_DETAILS_VERSION = 'jobs.extractDetails@1';

/** The work modes a description may state; the jobs module's WORK_PATTERNS has the same list (a test holds them equal). */
export const EXTRACT_WORK_MODES = ['on_site', 'hybrid', 'remote'] as const;

export const EXTRACT_DETAILS_SYSTEM = [
  'You read a job description and give four facts about the job, so the recruiter does not retype them: the job title,',
  'the company that is hiring, where the job is, and its work mode (on_site, hybrid or remote).',
  'Give a fact only when the description states it, and cite the unbroken text that states it: one quote, copied',
  'exactly, never shortened with "..." or joined. A fact the description does not state is found: false, with no',
  'citation. Never guess a fact from the rest of the description: no company from a product name, no work mode from a',
  'city, no location from a time zone. The company is the employer or the client named as hiring, never a company the',
  'job merely mentions or a past employer of the person to hire. The location is where the job is based, as the',
  'description writes it. The title is the job title as the description writes it, without the company or the location.',
  'Never take a fact from a line about the people to hire: nationality, residency, where someone is from, age or',
  'gender. When the text is not a job description, every fact is found: false.',
].join(' ');

const missing = z.object({ found: z.literal(false) });
const found = <T extends z.ZodType>(value: T) => cited(z.object({ found: z.literal(true), value }));
const text = z.string().min(1).max(200);

/**
 * Azure strict mode needs every property present, and an object at the root: each fact is a union of "not found" and a
 * cited value, never `.optional()` (client.ts generateStructured).
 */
export const extractDetailsSchema = z.object({
  title: z.union([missing, found(text)]),
  company: z.union([missing, found(text)]),
  location: z.union([missing, found(text)]),
  workMode: z.union([missing, found(z.enum(EXTRACT_WORK_MODES))]),
});

/** The whole request but its workspace, so the jobs module and the eval runner send the same thing. The description is the one source. */
export const extractDetailsRequest = (sources: readonly Source[]) => ({
  task: 'jobs.extractDetails' as const,
  promptVersion: EXTRACT_DETAILS_VERSION,
  system: EXTRACT_DETAILS_SYSTEM,
  prompt: 'Read the job description in the source and give the four facts.',
  schema: extractDetailsSchema,
  sources,
});
