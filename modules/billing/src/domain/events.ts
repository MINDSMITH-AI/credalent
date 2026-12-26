import type { EventDefinition } from '@credalent/db/outbox';
import { z } from 'zod';

/**
 * A candidate's Plus started, renewed, was set to end, failed to renew or ended (AIV-P4-005, the ticket's
 * `billing.plan_changed`): the opaque account id only. For candidate-side modules, which read the plan through
 * `BillingContract`.
 */
export const PlanChangedV1 = {
  type: 'PlanChanged.v1',
  payload: z.strictObject({ candidateAccountId: z.uuid() }),
} satisfies EventDefinition<{ candidateAccountId: string }>;
