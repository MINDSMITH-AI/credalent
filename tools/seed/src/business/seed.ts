// pnpm db:seed --business (AIV-P2-225): a year of invented business history for the operator console's Business pages.
// Written through each module's contract, or its narrow example-only write where the contract has no way in. It adds
// and never changes: a rerun, or a run after one stopped halfway, fills only what is missing. It queues no email.
import { createAudit } from '@credalent/audit/composition';
import { gulfDay } from '@credalent/ops';
import type { Plan, PlanFields } from '@credalent/billing';
import {
  createFeatureMaster,
  createPlans,
  createSubscriptions,
  seedExamplePlusMembers,
} from '@credalent/billing/composition';
import type { Db } from '@credalent/db/client';
import { createIdentity } from '@credalent/identity/composition';
import { createBusinessRecords, exampleOpsRecords } from '@credalent/ops/composition';
import { seedExampleRequest } from '@credalent/support/composition';
import {
  createAiTokenBudget,
  createWorkspaceDirectory,
  createWorkspaces,
  endTrialAsSystem,
  seedExampleSignUp,
} from '@credalent/workspaces/composition';
import { assertSyntheticEnv, SEED_ISSUER } from '../seed.ts';
import { ANSWER, companyEmail, TEAM } from './cast.ts';
import { businessStory, exampleId, noon, type StoryCompany, type Tier } from './story.ts';

const PLAN_DESCRIPTION = 'Example plan written by the seed.';
const REASON = 'Example history written by the seed.';
/** Who the audit entries name: not a person. */
export const SEED_OPERATOR = exampleId('operator');

const aed = (amountMinor: number) => ({ amountMinor, currency: 'AED' as const });
const PLANS = [
  { name: 'Team', price: 145_000, members: 5, liveJobs: 10, extra: 15_000, visibility: 'public' },
  { name: 'Business', price: 395_000, members: 15, liveJobs: 50, extra: 15_000, visibility: 'public' },
  { name: 'Enterprise', price: 950_000, members: 40, liveJobs: 200, extra: 15_000, visibility: 'private' },
] as const;

export class SeedPlanUnusable extends Error {
  constructor(name: string) {
    super(`The plan "${name}" exists but is not a monthly list-price workspace plan on sale. Nothing was written.`);
    this.name = 'SeedPlanUnusable';
  }
}

const monthly = (plan: Plan) =>
  plan.pricing === 'list' && (plan.period === 'monthly' || plan.period === 'monthly_and_yearly');

/** The three plans by name, reusing what exists and never changing it (the default mark included). */
async function examplePlans(db: Db): Promise<Plan[]> {
  const audit = createAudit(db);
  const plans = createPlans(db, audit);
  const existing = (await plans.list()).filter((p) => p.audience === 'workspace');
  const found = PLANS.map((wanted) => {
    const same = existing.filter((p) => p.name === wanted.name);
    const usable = same.find((p) => p.status === 'on_sale' && monthly(p));
    // A draft of our own is what a run stopped halfway left behind.
    const ours = same.find((p) => p.status === 'draft' && p.description === PLAN_DESCRIPTION && monthly(p));
    if (same.length > 0 && !usable && !ours) throw new SeedPlanUnusable(wanted.name);
    return usable ?? ours ?? null;
  });
  const master = await createFeatureMaster(db, audit).list();
  const features: PlanFields['features'] = Object.fromEntries(
    master
      .filter((f) => f.key !== 'core.members' && f.key !== 'core.jobs')
      .map((f) => [
        f.key,
        f.type === 'limit' || f.type === 'monthly_quota' ? { kind: 'number', value: 1_000 } : { kind: 'on' },
      ]),
  );
  for (const [i, wanted] of PLANS.entries()) {
    let plan = found[i];
    if (plan?.status === 'on_sale') continue;
    const planId =
      plan?.id ??
      (await plans.createPlan({
        operatorId: SEED_OPERATOR,
        fields: {
          audience: 'workspace',
          name: wanted.name,
          description: PLAN_DESCRIPTION,
          pricing: 'list',
          price: aed(wanted.price),
          yearlyPrice: null,
          period: 'monthly',
          vat: 'excluded',
          trialDays: 0,
          membersIncluded: wanted.members,
          liveJobs: wanted.liveJobs,
          extraMember: aed(wanted.extra),
          eligibility: null,
          endsAfterMonths: null,
          onSaleFrom: null,
          visibility: wanted.visibility,
          features,
        },
      }));
    await plans.putOnSale({ operatorId: SEED_OPERATOR, planId, reason: REASON });
  }
  const after = await plans.list();
  return PLANS.map((wanted, i) => {
    const plan = after.find((p) =>
      found[i] ? p.id === found[i].id : p.name === wanted.name && p.audience === 'workspace',
    );
    if (!plan) throw new SeedPlanUnusable(wanted.name);
    return plan;
  });
}

const tierOf = (plan: Plan): Tier => {
  const price = plan.price?.amountMinor ?? 0;
  const extra = plan.extraMember?.amountMinor ?? null;
  const net = (minor: number) => (plan.vat === 'included' ? Math.round((minor * 100) / 105) : minor);
  return {
    netMinor: net(price),
    included: plan.membersIncluded === 'unlimited' ? Number.MAX_SAFE_INTEGER : (plan.membersIncluded ?? 1),
    extraMinor: extra === null ? null : net(extra),
  };
};

async function seedIdentity(db: Db, email: string, displayName: string | null = null) {
  const identity = createIdentity(db, { trustedIssuer: SEED_ISSUER });
  const user = await identity.upsertUserFromIdToken({
    issuer: SEED_ISSUER,
    subject: `business:${email}`,
    email,
    emailVerified: true,
    displayName,
  });
  return user.id;
}

/** One company with its members, subscription history, source and recent use; null when the name is taken by another. */
const at = (day: string) => () => noon(day);

async function seedCompany(db: Db, company: StoryCompany, plans: readonly Plan[]) {
  const clock = at(company.startsOn);
  const workspaces = createWorkspaces(db, createAudit(db, clock), clock);
  const admin = await seedIdentity(db, companyEmail(company.name, 0));
  let workspaceId = await workspaces.activeWorkspace(admin);
  let joinedOn: string | null = null;
  if (workspaceId) {
    const found = await createWorkspaceDirectory(db).getSummary(workspaceId);
    // Never add anything to a workspace that is not this example.
    if (!found?.synthetic || found.name !== company.name) return null;
    joinedOn = gulfDay(found.createdAt);
  }
  workspaceId ??= (
    await workspaces.createWorkspace({
      name: company.name,
      company: company.name,
      hiringFocus: 'several',
      synthetic: true,
      creatorUserId: admin,
    })
  ).id;
  // Once: a later run never puts back a trial an operator ended or extended.
  if (joinedOn !== company.startsOn)
    await seedExampleSignUp(db, workspaceId, { createdAt: clock(), trialEndsOn: company.trialEndsOn });
  const recruiters: string[] = [];
  for (let seat = 1; seat <= company.recruiters; seat++)
    recruiters.push(await seedIdentity(db, companyEmail(company.name, seat)));
  await workspaces.withWorkspace({ userId: admin }, workspaceId, async (ctx) => {
    for (const userId of recruiters) await workspaces.addSyntheticMember(ctx, userId, 'recruiter');
  });

  const subscriptions = (now: () => Date) =>
    createSubscriptions(
      db,
      createAudit(db, now),
      {
        workspaceExists: async () => true,
        accountExists: async () => false,
        seatsInUse: async () => 1 + company.recruiters,
        onSubscribed: endTrialAsSystem,
      },
      now,
    );
  const planId = (tier: number) => (plans[tier] as Plan).id;
  if (!company.trialEndsOn)
    await subscriptions(clock).createWorkspaceSubscription({
      operatorId: SEED_OPERATOR,
      requestKey: exampleId(`subscription.${company.name}`),
      fields: {
        workspaceId,
        planId: planId(company.tier),
        members: company.seats,
        period: 'monthly',
        startsOn: company.startsOn,
        payment: 'invoice',
        addOns: [],
        overrides: [],
        reason: REASON,
      },
    });
  let changes = 0;
  for (const event of company.events) {
    const billing = subscriptions(at(event.on));
    if ('ends' in event) {
      if (!(await billing.subscriptionOf(workspaceId))?.endsOn)
        await billing.endSubscription({
          operatorId: SEED_OPERATOR,
          reason: REASON,
          fields: { workspaceId, endsOn: event.on },
        });
    } else
      await billing.changePlan({
        operatorId: SEED_OPERATOR,
        requestKey: exampleId(`change.${company.name}.${changes}`),
        basedOn: changes++,
        effectiveOn: event.on,
        reason: REASON,
        fields: { workspaceId, planId: planId(event.tier), members: event.seats, when: 'now' },
      });
  }
  // The first source stands, so a rerun changes nothing.
  await createBusinessRecords(db, createAudit(db), () => new Date()).setCompanySource(workspaceId, company.source);
  const budget = createAiTokenBudget(db);
  for (const day of company.activeOn)
    if ((await budget.spentToday(workspaceId, day)).spent === 0) await budget.add(workspaceId, day, 20_000);
  return { workspaceId, admin };
}

/**
 * Adds the examples, ending on the day of the first run (a later run fills what is missing up to that day). Refused
 * unless `appEnv` is local, dev or test. `onStep` hears each part as it is done.
 */
export async function seedBusiness(
  db: Db,
  { appEnv, now = new Date(), onStep }: { appEnv: string | undefined; now?: Date; onStep?: (step: string) => void },
) {
  assertSyntheticEnv(appEnv);
  // First, and it refuses before anything is written when a plan of these names cannot be used.
  const plans = await examplePlans(db);
  const audit = createAudit(db);
  const records = exampleOpsRecords(db, audit);
  const last = (await records.lastVisitDay()) ?? gulfDay(now);
  const story = businessStory(last, plans.map(tierOf));
  await records.visits(story.visits);
  onStep?.('visits');

  const companies: Awaited<ReturnType<typeof seedCompany>>[] = [];
  for (const company of story.companies) {
    companies.push(await seedCompany(db, company, plans));
    onStep?.('company');
  }
  await seedExamplePlusMembers(db, story.plus);
  onStep?.('plus');
  await records.months(story.months.map((m) => ({ ...m, updatedBy: SEED_OPERATOR, updatedAt: noon(last) })));
  onStep?.('months');

  const support: string[] = [];
  for (const member of TEAM) {
    const userId = await seedIdentity(db, member.email, member.name);
    await records.teamMember({ email: member.email, userId, role: member.role, actorId: SEED_OPERATOR });
    if (member.role === 'support') support.push(userId);
  }
  onStep?.('team');

  const directory = createWorkspaceDirectory(db);
  const synthetic = async (id: string) => (await directory.getSummary(id))?.synthetic === true;
  for (const { company, answeredAt, replies, closedAt, rating, answerer, ...request } of story.requests) {
    const of = companies[company];
    if (!of) continue;
    await seedExampleRequest(db, synthetic, {
      ...request,
      workspaceId: of.workspaceId,
      askerUserId: of.admin,
      assigneeUserId: answeredAt ? (support[answerer] ?? null) : null,
      ...(answeredAt && { answer: { id: exampleId(`answer.${request.id}`), text: ANSWER, at: answeredAt, replies } }),
      ...(closedAt && { closed: { at: closedAt, rating } }),
    });
  }
  onStep?.('support');
  return {
    lastDay: last,
    companies: companies.filter(Boolean).length,
    plusMembers: story.plus.length,
    requests: story.requests.length,
  };
}
