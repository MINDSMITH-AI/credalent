import { randomUUID } from 'node:crypto';
import { createAudit } from '@credalent/audit/composition';
import { createBilling, createSubscriptions } from '@credalent/billing/composition';
import { createCandidateAccounts } from '@credalent/candidate-accounts/composition';
import type { Db } from '@credalent/db';

/**
 * Puts a workspace's candidate on Plus the way the product does (AIV-P4-002): their own candidate account, linked by
 * consent to the candidate record the recruiter sees, then a complimentary Plus. Returns the plan billing now gives.
 */
export async function putOnPlus(
  db: Db,
  now: Date,
  { workspaceId, candidateId, jobId }: { workspaceId: string; candidateId: string; jobId: string },
) {
  const accountId = randomUUID();
  const accounts = createCandidateAccounts(db, () => now);
  await accounts.withAccount(accountId, async (ctx) => {
    const consent = await accounts.recordConsent(ctx, {
      purpose: 'apply_to_job',
      workspaceId,
      jobId,
      textVersion: 'apply-v1',
    });
    await accounts.linkToWorkspace(ctx, {
      consentId: consent.id,
      workspaceId,
      workspaceCandidateId: candidateId,
      reason: 'applied',
    });
  });
  await createSubscriptions(
    db,
    createAudit(db),
    {
      workspaceExists: async () => true,
      accountExists: async () => true,
      seatsInUse: async () => 0,
      onSubscribed: async () => {},
    },
    () => now,
  ).grantComplimentaryPlus({
    operatorId: randomUUID(),
    fields: { accountId, endsOn: '2027-11-30', reason: 'Synthetic: ranking independence test' },
  });
  return (await createBilling(db, () => now).getEntitlements(accountId, accountId))?.plan;
}

/** Any field or word that would tell a recruiter what a candidate pays for. A bare `plan` is only refused as a field. */
export const PLAN_MARKER = /\bplus\b|billing|subscription|entitle|"plan"/i;
