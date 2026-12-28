import 'server-only';
import { createAudit } from '@credalent/audit/composition';
import type { ModelChangesContract } from '@credalent/ops';
import { createModelChanges } from '@credalent/ops/composition';
import { clock } from './clock';
import { getDb } from './db';

let changes: ModelChangesContract | undefined;
/** The scoring model change log (AIV-P5-073). The contract checks no role: callers check the policy first. */
export const getModelChanges = (): ModelChangesContract =>
  (changes ??= createModelChanges(getDb(), createAudit(getDb()), clock));
