import { z } from 'zod';
import type { CardSummary, SourcedRow } from './pack.ts';

// AIV-P1-785: a member's card as a client link stored it, whatever shape it was stored in: links live on for weeks after
// the shape changes, and one must still open. What cannot be read is left out, never guessed. Pure.

/** The entries of a list that read as `entry`; anything else in it is left out, and no list is an empty one. */
const listOf = <T>(entry: z.ZodType<T>) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((items) =>
      items.flatMap((item) => {
        const read = entry.safeParse(item);
        return read.success ? [read.data] : [];
      }),
    );

const citation = z.object({
  // SAFETY: an id that is not one names no item, so nothing vouches for its quote (`bySource`).
  itemId: z.uuid().nullable().catch(null),
  label: z.string(),
  quote: z.string().catch(''),
  // SAFETY: unknown reads as a claim, never as inspected (AGENTS.md 1.6).
  claim: z.boolean().catch(true),
});
const statement = z.object({ text: z.string().min(1), citations: listOf(citation) });
const row = z.object({
  competencyId: z.string(),
  name: z.string(),
  proven: z.number(),
  claimed: z.number(),
  upTo: z.number().optional().catch(undefined),
  needed: z.number(),
  interview: z.string().optional().catch(undefined),
});

const card = z.discriminatedUnion('status', [
  z.object({ status: z.literal('preparing') }),
  z.object({
    status: z.literal('ready'),
    summary: z.object({
      strengths: listOf(statement),
      risks: listOf(statement),
      round1: statement.nullable().catch(null),
      recommendation: z.object({
        action: z.enum(['advance', 'hold']),
        focus: z.string().min(1).nullable().catch(null),
        citations: listOf(citation),
      }),
    }),
  }),
  z.object({ status: z.literal('unavailable'), strengths: z.array(row), risks: z.array(row) }),
]);

/** The stored card, or undefined for none or one of an unknown shape: the page then shows no summary for the person. */
export function storedCard(stored: unknown): CardSummary | undefined {
  const { data } = card.safeParse(stored);
  if (data?.status !== 'unavailable') return data;
  // An absent optional is left out, as it was stored.
  const rows = (list: typeof data.strengths): SourcedRow[] =>
    list.map(({ upTo, interview, ...rest }) => ({
      ...rest,
      ...(upTo !== undefined && { upTo }),
      ...(interview !== undefined && { interview }),
    }));
  return { status: 'unavailable', strengths: rows(data.strengths), risks: rows(data.risks) };
}
