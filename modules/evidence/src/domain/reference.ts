import { z } from 'zod';
import { REFERENCE_ROLES } from './evidence.ts';

export const REFERENCE_SENIORITIES = ['more_senior', 'same_level', 'more_junior'] as const;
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
      seniority: z.enum(REFERENCE_SENIORITIES),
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
