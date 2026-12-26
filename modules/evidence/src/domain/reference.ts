import { z } from 'zod';
import { REFERENCE_ROLES, type CompetencyLink, type SourceKind } from './evidence.ts';
import { LEVEL_CAP } from './mapping.ts';

export const REFERENCE_LIMIT = "One person's account, noted by the recruiter; it does not show the work itself.";

export const REFERENCE_LEVELS = ['more_senior', 'same_level', 'more_junior'] as const;
export const REFERENCE_ORIGINS = ['nominated', 'back_channel'] as const;
export const REFERENCE_ANSWERS = ['confirmed', 'did_not_confirm', 'could_not_say'] as const;

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const claim = z.strictObject({
  itemId: z.uuid(),
  answer: z.enum(REFERENCE_ANSWERS),
  notes: z.string().trim().min(1).max(2000),
});

export const referenceSchema = (today: string) =>
  z
    .strictObject({
      candidateId: z.uuid(),
      jobId: z.uuid(),
      calledOn: z.iso.date().refine((day) => day <= today, 'called_on'),
      calledRole: z.enum(REFERENCE_ROLES),
      relativeLevel: z.enum(REFERENCE_LEVELS),
      overlapFrom: month,
      overlapTo: month,
      origin: z.enum(REFERENCE_ORIGINS),
      claims: z.array(claim).min(1).max(100),
    })
    .refine((r) => r.overlapFrom <= r.overlapTo, { path: ['overlapFrom'], error: 'overlap_order' })
    .refine((r) => r.overlapTo <= today.slice(0, 7), { path: ['overlapTo'], error: 'overlap_future' })
    .refine((r) => new Set(r.claims.map((c) => c.itemId)).size === r.claims.length, {
      path: ['claims'],
      error: 'reference_claim',
    });

export type ReferenceClaim = z.infer<typeof claim>;
export type StructuredReference = z.infer<ReturnType<typeof referenceSchema>>;
export type ReferenceView = Omit<StructuredReference, 'claims'> & {
  sourceId: string;
  claims: (Omit<ReferenceClaim, 'notes'> & { excerpt: string })[];
};

/**
 * What a reference's own item backs (AIV-P2-116): the competencies of the claims a nominated referee confirmed, at
 * Supporting's level at most. A confirmed CV line adds none: it stays that one claim, widening "up to" once (AIV-P1-285).
 */
export function referenceLinks(
  origin: StructuredReference['origin'],
  claims: readonly Pick<ReferenceClaim, 'itemId' | 'answer'>[],
  items: readonly {
    id: string;
    kind: SourceKind;
    competencies: readonly Pick<CompetencyLink, 'competencyId' | 'level'>[];
  }[],
): { competencyId: string; level: number }[] {
  const confirmed = new Set(claims.filter((c) => c.answer === 'confirmed').map((c) => c.itemId));
  const levels = new Map<string, number>();
  for (const item of origin === 'nominated' ? items : [])
    if (item.kind !== 'cv' && confirmed.has(item.id))
      for (const { competencyId, level } of item.competencies)
        levels.set(competencyId, Math.min(LEVEL_CAP.supporting, Math.max(level, levels.get(competencyId) ?? 0)));
  return [...levels].map(([competencyId, level]) => ({ competencyId, level }));
}
