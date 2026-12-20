import { LOCATION_MAX, practicalFactsSchema, type PracticalFacts } from '@credalent/intake';
import { factsDraft, factsOfDraft, type FactsDraft } from '@/features/evidence-profile/domain/practicalFacts.ts';

// AIV-P2-163: "Practical details (optional)" as the candidate gives them, on the apply page and in the request form's
// "Practical facts" block on the upload page. Pure. Every field may be left empty; nothing here is ever scored, and
// leaving a field empty never hides anyone. Never nationality, age, gender or a photo.

export type { FactsDraft };

/** Every field empty: what the section starts from. */
export const NO_DETAILS: FactsDraft = factsDraft(null);

/** Each refused field's message key (a full i18n key, `applicationFacts.…`), by field: never the value (AGENTS.md 1.2). */
export type DetailsErrors = Partial<Record<keyof FactsDraft, string>>;

/** The facts the candidate typed, by intake's schema, or the first message of each field it refuses. */
export function detailsOf(
  draft: FactsDraft,
): { facts: PracticalFacts; errors: null } | { facts: null; errors: DetailsErrors } {
  const parsed = practicalFactsSchema.safeParse(factsOfDraft(draft));
  if (parsed.success) return { facts: parsed.data, errors: null };
  const errors: DetailsErrors = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0] as keyof FactsDraft;
    errors[field] ??= issue.message;
  }
  return { facts: null, errors };
}

/**
 * The apply page asks where she is based once, in "About you": that answer is the facts' location too, unless it is
 * longer than the facts allow, when the facts' location stays not given.
 */
export const withBasedIn = (draft: FactsDraft, basedIn: string): FactsDraft => ({
  ...draft,
  location: basedIn.trim().length <= LOCATION_MAX ? basedIn.trim() : '',
});
