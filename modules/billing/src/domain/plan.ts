// Plans (AIV-P5-027): what workspaces and candidates can buy. Platform data an operator drafts and puts on sale; assessment
// and ranking never read it (AGENTS.md 1.8). Money is integer minor units plus the ISO currency (AGENTS.md 3.8).

export const PLAN_AUDIENCES = ['workspace', 'candidate'] as const;
export type PlanAudience = (typeof PLAN_AUDIENCES)[number];

/** AED only (owner, 11 Dec 2026, #1387): one currency, so a plan never mixes two. */
export const CURRENCY = 'AED';
export type Money = { amountMinor: number; currency: typeof CURRENCY };

export const WORKSPACE_PERIODS = ['monthly', 'yearly', 'monthly_and_yearly'] as const;
export const CANDIDATE_PERIODS = ['monthly', 'yearly', 'three_months_once'] as const;
export const PLAN_PERIODS = ['monthly', 'yearly', 'monthly_and_yearly', 'three_months_once'] as const;
export type PlanPeriod = (typeof PLAN_PERIODS)[number];

export const PLAN_VAT = ['included', 'excluded'] as const;
export const PLAN_VISIBILITY = ['public', 'private'] as const;
export const PLAN_ELIGIBILITY = ['verified_university_email', 'anyone', 'invitation_only'] as const;
export const PLAN_STATUSES = ['draft', 'on_sale'] as const;
export const TRIAL_DAYS = [0, 7, 14] as const;

export const MIN_REASON_LENGTH = 10;
// An upper bound a typo cannot pass: AED 1,000,000 in fils. Not a price rule.
const MAX_MINOR = 100_000_000;

export type PlanField =
  | 'audience'
  | 'price'
  | 'yearlyPrice'
  | 'period'
  | 'vat'
  | 'trial'
  | 'members'
  | 'liveJobs'
  | 'extraMember'
  | 'eligibility'
  | 'endsAfter'
  | 'onSaleFrom'
  | 'visibility';
export type PlanErrorCode =
  'name_required' | 'description_required' | `${PlanField}_invalid` | 'reason_required' | 'not_found' | 'not_a_draft';

export class PlanError extends Error {
  readonly code: PlanErrorCode;
  constructor(code: PlanErrorCode) {
    super(code);
    this.name = 'PlanError';
    this.code = code;
  }
}

/** What an operator writes. The fields of the other audience are null. */
export type PlanFields = {
  audience: PlanAudience;
  name: string;
  description: string;
  price: Money;
  /** Only with the period `monthly_and_yearly`: the artboard's list draws both prices. */
  yearlyPrice: Money | null;
  period: PlanPeriod;
  vat: (typeof PLAN_VAT)[number];
  /** Workspace plans only. */
  trialDays: number | null;
  membersIncluded: number | null;
  liveJobs: number | null;
  extraMember: Money | null;
  /** Candidate plans only. */
  eligibility: (typeof PLAN_ELIGIBILITY)[number] | null;
  endsAfterMonths: number | null;
  /** A date, `YYYY-MM-DD`. */
  onSaleFrom: string | null;
  visibility: (typeof PLAN_VISIBILITY)[number];
};

export type Plan = PlanFields & { id: string; status: (typeof PLAN_STATUSES)[number] };

/** The status an operator reads: a private plan is "Private" whether or not it is yet on sale (artboard 2.4). */
export const displayStatus = (plan: Pick<Plan, 'status' | 'visibility'>) =>
  plan.visibility === 'private' ? 'private' : plan.status === 'draft' ? 'draft' : 'on_sale';

const isMoney = (m: Money | null, max = MAX_MINOR): m is Money =>
  m !== null &&
  m.currency === CURRENCY &&
  Number.isInteger(m.amountMinor) &&
  m.amountMinor >= 0 &&
  m.amountMinor <= max;
const isCount = (n: number | null): n is number => n !== null && Number.isInteger(n) && n >= 1 && n <= 10_000;
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** Trims and checks the fields; throws `PlanError`. Nothing is patched up: a field the audience does not have must be null. */
export function checkPlan(f: PlanFields): PlanFields {
  const name = f.name.trim();
  if (!name) throw new PlanError('name_required');
  const description = f.description.trim();
  if (!description) throw new PlanError('description_required');
  const fail = (field: PlanField): never => {
    throw new PlanError(`${field}_invalid`);
  };
  if (!PLAN_AUDIENCES.includes(f.audience)) fail('audience');
  if (!isMoney(f.price)) fail('price');
  const workspace = f.audience === 'workspace';
  if (!(workspace ? WORKSPACE_PERIODS : CANDIDATE_PERIODS).includes(f.period as never)) fail('period');
  if (f.period === 'monthly_and_yearly' ? !isMoney(f.yearlyPrice) : f.yearlyPrice !== null) fail('yearlyPrice');
  if (!PLAN_VAT.includes(f.vat) || (!workspace && f.vat !== 'included')) fail('vat');
  if (!PLAN_VISIBILITY.includes(f.visibility)) fail('visibility');
  if (workspace) {
    if (!TRIAL_DAYS.includes(f.trialDays as never)) fail('trial');
    if (!isCount(f.membersIncluded)) fail('members');
    if (!isCount(f.liveJobs)) fail('liveJobs');
    if (f.extraMember !== null && !isMoney(f.extraMember)) fail('extraMember');
    if (f.eligibility !== null) fail('eligibility');
    if (f.endsAfterMonths !== null) fail('endsAfter');
    if (f.onSaleFrom !== null) fail('onSaleFrom');
  } else {
    if (f.trialDays !== null) fail('trial');
    if (f.membersIncluded !== null) fail('members');
    if (f.liveJobs !== null) fail('liveJobs');
    if (f.extraMember !== null) fail('extraMember');
    if (f.eligibility === null || !PLAN_ELIGIBILITY.includes(f.eligibility)) fail('eligibility');
    if (
      f.endsAfterMonths !== null &&
      !(Number.isInteger(f.endsAfterMonths) && f.endsAfterMonths >= 1 && f.endsAfterMonths <= 60)
    )
      fail('endsAfter');
    if (f.onSaleFrom !== null && !isDay(f.onSaleFrom)) fail('onSaleFrom');
  }
  return { ...f, name, description };
}
