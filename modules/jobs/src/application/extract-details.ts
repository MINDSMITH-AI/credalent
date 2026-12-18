import { extractDetailsRequest, type AiClient, type Source } from '@credalent/ai';
import { WORK_PATTERNS, type WorkPattern } from '../domain/job.ts';

// "Read the job's details" (AIV-P1-670, ADR-006): the title, company, location and work mode a pasted or uploaded job
// description states, each with the quote it rests on. Saves nothing and reads nothing from the database: the recruiter
// edits every field before the job is saved.

/** One fact and the unbroken text of the description that states it. */
export type ExtractedField<T> = { value: T; quote: string };

export type ExtractedDetails = {
  title: ExtractedField<string> | null;
  company: ExtractedField<string> | null;
  location: ExtractedField<string> | null;
  workMode: ExtractedField<WorkPattern> | null;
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

export function detailsExtraction(ai: Pick<AiClient, 'generateStructured'>) {
  return {
    async extractDetails(workspaceId: string, description: string): Promise<ExtractedDetails> {
      const sources: Source[] = [{ id: 'description', kind: 'job_description', text: description }];
      const answer = await ai.generateStructured({ ...extractDetailsRequest(sources), workspaceId });
      return {
        title: keepCited(answer.title, text),
        company: keepCited(answer.company, text),
        location: keepCited(answer.location, text),
        workMode: keepCited(answer.workMode, (mode) => (WORK_PATTERNS as readonly string[]).includes(mode)),
      };
    },
  };
}
