import { FEATURE_KEYS } from '@credalent/billing';
import { z } from 'zod';

/**
 * The body of a refused call (AIV-P5-043, ADR-023 point 5): the reason and the feature key, never workspace or
 * candidate data.
 */
export const featureLockSchema = z.strictObject({
  error: z.enum(['feature_not_in_plan', 'quota_reached']),
  feature: z.enum(FEATURE_KEYS),
});
export type FeatureLock = z.infer<typeof featureLockSchema>;

export const lockStatus = ({ error }: FeatureLock) => (error === 'quota_reached' ? 429 : 403);
