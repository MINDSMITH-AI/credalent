import { createAudit } from '@credalent/audit/composition';
import type { PlanFeatures } from '@credalent/billing';
import { createFeatureMaster, createPlans, createSubscriptions } from '@credalent/billing/composition';
import { createDb } from '@credalent/db/client';
import { createJobs } from '@credalent/jobs/composition';
import { createWorkspaces } from '@credalent/workspaces/composition';
import { gulfDay } from '@credalent/i18n/gulf-day';
import { databaseUrl } from '../playwright.config.ts';
import { PIA, syntheticUser } from './workspaces.ts';

/**
 * Puts one workspace on a plan of 1 member and 1 live job with every switch off (AIV-P5-043), through the contracts.
 * A subscription, never the default mark, so no other spec's workspace changes.
 */
export async function onSmallPlan(workspaceId: string): Promise<void> {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const audit = createAudit(db);
    const operatorId = await syntheticUser(db, PIA);
    const features: PlanFeatures = Object.fromEntries(
      (await createFeatureMaster(db, audit).list())
        .filter((f) => f.key !== 'core.members' && f.key !== 'core.jobs')
        .map((f) => [
          f.key,
          f.type === 'limit' || f.type === 'monthly_quota' ? { kind: 'number', value: 100 } : { kind: 'off' },
        ]),
    );
    const plans = createPlans(db, audit);
    const planId = await plans.createPlan({
      operatorId,
      fields: {
        audience: 'workspace',
        name: `Small ${Date.now()}`,
        description: 'Synthetic.',
        pricing: 'list',
        price: { amountMinor: 100, currency: 'AED' },
        yearlyPrice: null,
        period: 'monthly',
        vat: 'excluded',
        trialDays: 0,
        membersIncluded: 1,
        liveJobs: 1,
        extraMember: null,
        eligibility: null,
        endsAfterMonths: null,
        onSaleFrom: null,
        visibility: 'private',
        features,
      },
    });
    await plans.putOnSale({ operatorId, planId, reason: 'Synthetic plan for the test' });
    await createSubscriptions(db, audit, {
      workspaceExists: async () => true,
      accountExists: async () => true,
      seatsInUse: async () => 0,
      onSubscribed: async () => {},
    }).createWorkspaceSubscription({
      operatorId,
      requestKey: crypto.randomUUID(),
      fields: {
        workspaceId,
        planId,
        members: 1,
        period: 'monthly',
        startsOn: gulfDay(new Date()),
        payment: 'invoice',
        addOns: [],
        overrides: [],
        reason: 'Synthetic agreement',
      },
    });
  } finally {
    await db.$client.end();
  }
}

/** One open job in a workspace `approvedWorkspace` made, through the jobs contract. */
export async function jobFor(
  { workspaceId, creatorUserId }: { workspaceId: string; creatorUserId: string },
  title: string,
): Promise<string> {
  const db = createDb(databaseUrl, { max: 1 });
  try {
    const workspaces = createWorkspaces(db, createAudit(db));
    const jobs = createJobs(workspaces, createAudit(db));
    return await workspaces.withWorkspace(
      { userId: creatorUserId },
      workspaceId,
      async (ctx) =>
        (
          await jobs.createJob(ctx, {
            title,
            jobType: 'ai_llm_engineering',
            description: `${title}, synthetic e2e job.`,
            synthetic: true,
          })
        ).id,
    );
  } finally {
    await db.$client.end();
  }
}
