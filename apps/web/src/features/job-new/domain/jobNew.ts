import {
  FALLBACK_JOB_TYPE,
  offeredJobTypes,
  senioritySchema,
  WORK_PATTERNS,
  type CatalogueContent,
  type ExtractedDetails,
} from '@credalent/jobs';
import { z } from 'zod';
import type { FeatureLock } from '../../shell/domain/featureLock.ts';
import { FACT_FIELDS, factsFromValues, factsToValues, type FactValues } from './jobFacts.ts';
import type { SaveFailure } from '@/features/shell/domain/saveFailure.ts';

// Add a job, step 1 (AIV-P1-007, RoleNew "1. The job"). Pure: no React, no I/O (ADR-003).

const FIELDS = [
  'jobType',
  'seniorityTrack',
  'seniorityLevel',
  'title',
  'description',
  'team',
  'clientId',
  'location',
  'hiringOwnerUserId',
  // AIV-P1-670: the work mode (on_site, hybrid, remote; '' is not stated) and the recruiter's own notes.
  'workMode',
  'notes',
  // AIV-P1-775: the day public applications close; '' is no limit.
  'applicationsCloseOn',
  // AIV-P1-687: the other details the description states, saved as one value on the job.
  ...FACT_FIELDS,
] as const;
type Field = (typeof FIELDS)[number];
export type NewJobValues = Record<Field, string>;

// An empty optional field is null, as the job stores it; ids are opaque uuids the page offered, checked again on the server.
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);
const optionalId = z.union([z.literal('').transform(() => null), z.uuid()]);

export const TEXT_MAX = 200;
/** The ids the page's controller reaches by: the form and its description box. */
export const FORM_ID = 'job-new-form';
export const DESCRIPTION_ID = 'job-new-description';
export const DESCRIPTION_MAX = 20_000;
// Call notes, a transcript or client emails: as long as a description, kept with the job (AIV-P1-670).
export const NOTES_MAX = 20_000;

/** The job's own fields, the same rules when it is added and when it is edited (AIV-P1-207). */
export const jobDetailsFields = {
  title: z.string().trim().min(1, { error: 'title' }).max(TEXT_MAX),
  // Any description is accepted, however thin: drafting works from the job type's starters too.
  description: z.string().trim().max(DESCRIPTION_MAX),
  location: optional(TEXT_MAX),
};

/**
 * The seniority's two selects as one value (AIV-P1-556): no track is "not set"; a track needs one of its own levels.
 * The jobs module checks it again.
 */
const seniorityFields = {
  seniorityTrack: z.string(),
  seniorityLevel: z.string(),
};
const toSeniority = (
  { seniorityTrack: track, seniorityLevel: level }: { seniorityTrack: string; seniorityLevel: string },
  ctx: z.RefinementCtx,
) => {
  if (!track) return null;
  const parsed = senioritySchema.safeParse({ track, level });
  if (parsed.success) return parsed.data;
  ctx.addIssue({ code: 'custom', message: 'seniority' });
  return z.NEVER;
};

/** The form's schema: the job type must be one the published catalogue offers (ADR-013 point 7). */
const newJobForm = (catalogue: CatalogueContent) =>
  z
    .object({
      jobType: z.string().refine((key) => offeredJobTypes(catalogue).some((t) => t.key === key), { error: 'jobType' }),
      ...seniorityFields,
      ...jobDetailsFields,
      team: optional(TEXT_MAX),
      clientId: optionalId,
      hiringOwnerUserId: optionalId,
      workMode: z.union([z.literal('').transform(() => null), z.enum(WORK_PATTERNS)]),
      notes: optional(NOTES_MAX),
      applicationsCloseOn: z.union([z.literal('').transform(() => null), z.iso.date()]),
      ...(Object.fromEntries(FACT_FIELDS.map((f) => [f, z.string().default('')])) as Record<
        keyof FactValues,
        z.ZodDefault<z.ZodString>
      >),
    })
    .transform(({ seniorityTrack, seniorityLevel, workMode, ...rest }, ctx) => {
      const job = Object.fromEntries(
        Object.entries(rest).filter(([key]) => !(FACT_FIELDS as readonly string[]).includes(key)),
      ) as Omit<typeof rest, keyof FactValues>;
      const facts = factsFromValues(rest);
      if (facts === 'invalid') ctx.addIssue({ code: 'custom', message: 'facts' });
      return {
        ...job,
        ...(facts && facts !== 'invalid' && { facts }),
        workPattern: workMode,
        seniority: toSeniority({ seniorityTrack, seniorityLevel }, ctx),
      };
    });
export type NewJobInput = z.infer<ReturnType<typeof newJobForm>>;

/**
 * The job types Add a job offers, as roles in catalogue order, with their label, family (AIV-P1-556, null when an
 * operator has not placed it), "Evidence that counts" and starters.
 */
export const jobTypeOptions = (catalogue: CatalogueContent) =>
  offeredJobTypes(catalogue).map((t) => ({
    value: t.key,
    label: t.label.en,
    family: catalogue.families.find((f) => f.key === t.family)?.label.en ?? null,
    evidence: t.evidence.en,
    starters: t.starterCompetencies,
    // AIV-P1-555: still valid, but the recruiter is told to choose its replacement.
    deprecated: t.state === 'deprecated',
  }));
export type JobTypeOption = ReturnType<typeof jobTypeOptions>[number];

/** The roles by family, families in the order their first role comes; roles with no family last, as one ungrouped list. */
export function byFamily<T extends Pick<JobTypeOption, 'family'>>(options: readonly T[]) {
  const groups = new Map<string | null, T[]>();
  for (const option of options) groups.set(option.family, [...(groups.get(option.family) ?? []), option]);
  const unplaced = groups.get(null) ?? [];
  groups.delete(null);
  return { groups: [...groups].map(([family, roles]) => ({ family: family ?? '', roles })), unplaced };
}

/** The fields as posted, as strings, so a refused submit shows them again. */
export const formValues = (form: FormData): NewJobValues =>
  Object.fromEntries(FIELDS.map((f) => [f, String(form.get(f) ?? '')])) as NewJobValues;

/** The required fields the recruiter must fix; anything else refused (forged ids, over-long text) is `failed`. */
export type NewJobState = {
  errors: { title?: true; jobType?: true; seniority?: true; facts?: true };
  /** `saveFailed`, `saveForbidden`: the save threw in the browser; the form keeps what was typed (AIV-P2-064). */
  /** The job and rubric version 1 were saved (AIV-P1-010): the page shows what happens next. */
  saved: boolean;
  /** The job, whose rubric page the saved state links to (AIV-P1-165); set once saved. */
  jobId?: string;
  /** Version 1, which "Send rubric for approval" sends (AIV-P1-014); set once saved. */
  rubricVersionId?: string;
  values: NewJobValues;
} & (
  | { error: 'failed' | SaveFailure | null; feature?: undefined }
  /** A lock: the plan's live jobs limit is reached (AIV-P5-070); nothing was saved. */
  | FeatureLock
);
export const initialNewJobState = (jobType: string): NewJobState => ({
  errors: {},
  error: null,
  saved: false,
  values: { ...Object.fromEntries(FIELDS.map((f) => [f, ''])), jobType } as NewJobValues,
});

/** The validated form, against the published catalogue, or the state to show again (AGENTS.md 3.7). */
export function parseNewJobForm(
  form: FormData,
  catalogue: CatalogueContent,
): { input: NewJobInput } | { state: NewJobState } {
  const values = formValues(form);
  const parsed = newJobForm(catalogue).safeParse(values);
  if (parsed.success) return { input: parsed.data };
  const errors: NewJobState['errors'] = {};
  for (const issue of parsed.error.issues)
    if (
      issue.message === 'title' ||
      issue.message === 'jobType' ||
      issue.message === 'seniority' ||
      issue.message === 'facts'
    )
      errors[issue.message] = true;
  return { state: { errors, error: Object.keys(errors).length ? null : 'failed', saved: false, values } };
}

/**
 * The required fields' errors as the recruiter fixes them (AIV-P1-482): shown from a submit on, each re-checked as its
 * field changes, so it clears once the field is filled and comes back if it is emptied again.
 */
export const liveErrors = (
  errors: NewJobState['errors'],
  fields: { title: string; jobType: string; seniorityTrack: string; seniorityLevel: string },
): NewJobState['errors'] => ({
  ...(errors.title && !fields.title.trim() && { title: true }),
  ...(errors.jobType && !fields.jobType && { jobType: true }),
  ...(errors.seniority && fields.seniorityTrack && !fields.seniorityLevel && { seniority: true }),
  // Checked again on the next save.
  ...(errors.facts && { facts: true }),
});

/** "What this person must be able to do:" then the chosen job type's four starter competencies as a list. */
export const descriptionPlaceholder = (intro: string, starters: readonly string[]): string =>
  [intro, ...starters.map((c) => `- ${c}`)].join('\n');

/** The workspace's hiring focus preselects the job type when the catalogue offers it. */
export const defaultJobType = (hiringFocus: string, catalogue: CatalogueContent): string =>
  offeredJobTypes(catalogue).some((t) => t.key === hiringFocus) ? hiringFocus : '';

// shortcut: title keywords for the job types of catalogue version 1, the leadership job types (AIV-P1-483) and the base
// catalogue (AIV-P1-720), by key; a job type an operator adds later is never guessed. Move the keywords into the
// catalogue when an operator's job type needs them (ADR-013).
const TITLE_KEYWORDS: readonly (readonly [string, RegExp])[] = [
  // Leadership first: "Engineering Manager, Platform" leads people before it runs a platform.
  [
    'product_technology_leadership',
    /\b(cpo|cto|chief (product|technology) officer|(vp|svp|vice president) of (product|technology|engineering))\b/,
  ],
  [
    'engineering_management',
    /\b(engineering manager|head of engineering|director of engineering|engineering director)\b/,
  ],
  ['product_owner', /\bproduct owner\b/],
  // The base catalogue's job types (AIV-P1-720), each before the wider type its words would otherwise reach, and each
  // tied to a role so "Product Manager, Growth" or "Mobile Sales Executive" stay what they were. Where the catalogue
  // does not offer one, the title falls through to the wider type below.
  [
    'security_engineering',
    /\b((application |product |cloud |information |cyber ?)?security (engineer|architect|analyst|researcher|specialist)|appsec|devsecops|penetration tester)\b/,
  ],
  ['qa_test_automation', /\b(qa|sdet|tester|testing|test|quality assurance)\b/],
  ['ai_architecture', /\b(ai|ml|llm|genai) (solutions? )?architect\b/],
  ['ai_product_management', /\bai product (manager|owner|lead)\b|\bproduct (manager|owner|lead)\b.*\bai\b/],
  ['ai_agent_engineering', /\b(ai agents?|agentic|agent engineer)\b/],
  ['ml_engineering_mlops', /\b(mlops|ml ops|machine learning engineer|ml engineer|ml platform)\b/],
  ['solution_architecture', /\b(solutions?|software|enterprise|cloud|systems?|technical|integration) architect\b/],
  ['data_engineering', /\b(data engineer|analytics engineer|data platform|etl)\b/],
  ['data_analytics', /\b(data analyst|(business intelligence|bi) (analyst|developer|engineer)|insights? analyst)\b/],
  ['ux_research', /\b(ux|user|design) research(er)?\b/],
  ['technical_program_management', /\b(tpm|program(me)? manager)\b/],
  ['project_delivery_management', /\b(project manager|delivery (manager|lead)|scrum master|agile coach)\b/],
  ['business_analysis', /\bbusiness (systems )?analyst\b/],
  ['solutions_engineering', /\b(solutions? (engineer|consultant)|sales engineer|pre[- ]?sales)\b/],
  ['customer_success', /\bcustomer success\b/],
  [
    'customer_support',
    /\b((customer|technical|product) support (engineer|specialist|agent|representative|analyst|lead|manager)|head of customer support|customer (service|care) (agent|representative|specialist|lead|manager)|help ?desk (agent|analyst|technician|specialist))\b/,
  ],
  ['product_marketing', /\b(product marketing|pmm)\b/],
  [
    'growth_marketing',
    /\b(growth (marketer|marketing|hacker)|head of growth|performance marketing|demand generation|digital marketing|seo (specialist|manager|lead|analyst)|paid (media|social|search) (specialist|manager|lead))\b/,
  ],
  ['talent_acquisition', /\b(recruiter|recruiting|recruitment|talent acquisition|sourcer)\b/],
  ['financial_planning_analysis', /\b(fp&a|financial (planning|analyst)|finance (manager|analyst|business partner))\b/],
  ['mobile_engineering', /\b((mobile|ios|android) (engineer|developer)|flutter|react native)\b/],
  ['cloud_platform_engineering', /\b((cloud|platform) engineer(ing)?|cloud platform|developer platform)\b/],
  ['backend_engineering', /\b(back[- ]?end|api engineer)\b/],
  ['frontend_engineering', /\b(front[- ]?end|ui engineer|web developer)\b/],
  ['full_stack_engineering', /\bfull[- ]?stack\b/],
  ['ai_llm_engineering', /\b(ai|llm|genai|nlp|prompt)\b/],
  ['forward_deployed_engineering', /\b(forward[- ]deployed|solutions? engineer)\b/],
  // Reliability work before data: a "Data Reliability Engineer" runs services, not models (AIV-P1-687).
  ['devops_sre', /\b(devops|sre|reliability)\b/],
  ['data_ml', /\b(data|machine learning|ml|analytics|scientist)\b/],
  ['devops_sre', /\b(platform|infrastructure|cloud)\b/],
  // "Product Owner" still falls back here where the catalogue offers no product owner type.
  ['product_management', /\b(product (manager|owner|lead)|head of product)\b/],
  ['product_design', /\b(designer|ux)\b/],
  ['sales', /\b(sales|account (executive|manager)|business development)\b/],
  ['technical_writing_support', /\b(technical writer|documentation|support)\b/],
  ['software_engineering', /\b(software|developer|engineer|backend|frontend|full[- ]stack|programmer)\b/],
];

/**
 * The job type a title points to (AIV-P1-165), from its words alone and only when the catalogue offers it; null when
 * none does. The first match wins, the narrower job types first: "Senior AI Engineer" is AI, not software. A rule, not
 * a model call; the recruiter can change the job type.
 */
export const guessJobType = (title: string, catalogue: CatalogueContent): string | null => {
  const words = title.toLowerCase();
  const offered = offeredJobTypes(catalogue);
  return (
    TITLE_KEYWORDS.find(([key, pattern]) => pattern.test(words) && offered.some((t) => t.key === key))?.[0] ?? null
  );
};

/** What "Draft competencies" drafts against when neither the recruiter, the title nor the focus names a job type. */
export const fallbackJobType = (catalogue: CatalogueContent): string =>
  offeredJobTypes(catalogue).some((t) => t.key === FALLBACK_JOB_TYPE) ? FALLBACK_JOB_TYPE : '';

/** What a description's details fill in on the job card: only a field the recruiter has not typed is filled. */
export type DetailsValues = Partial<
  Pick<
    NewJobValues,
    | 'title'
    | 'location'
    | 'workMode'
    | 'clientId'
    | 'team'
    | 'applicationsCloseOn'
    | 'seniorityTrack'
    | 'seniorityLevel'
    | (typeof FACT_FIELDS)[number]
  >
>;

/**
 * The extracted details as form values (AIV-P1-670, AIV-P1-687). The company is a client of an agency when its name is one
 * of the workspace's clients, else left out; a team's company is its own team name when no department is stated. Nothing
 * is guessed: a missing detail stays empty.
 */
export function detailsToValues(
  details: Pick<ExtractedDetails, 'title' | 'company' | 'location' | 'workMode' | 'team' | 'seniority' | 'facts'>,
  clients: readonly { value: string; label: string }[] | null,
): DetailsValues {
  const company = details.company?.value.trim().toLowerCase();
  const client = company ? clients?.find((c) => c.label.trim().toLowerCase() === company) : undefined;
  const team = details.team?.value ?? (clients ? undefined : details.company?.value);
  // Some days in the office, not all five, is hybrid; anything else stays as stated.
  const days = details.facts?.officeDaysPerWeek;
  const workMode = details.workMode?.value ?? (days && days < 5 ? ('hybrid' as const) : undefined);
  return {
    ...(details.title && { title: details.title.value }),
    ...(details.location && { location: details.location.value }),
    ...(workMode && { workMode }),
    ...(client && { clientId: client.value }),
    ...(team && { team }),
    ...(details.seniority && {
      seniorityTrack: details.seniority.value.track,
      seniorityLevel: details.seniority.value.level,
    }),
    ...Object.fromEntries(Object.entries(factsToValues(details.facts)).filter(([, value]) => value)),
  };
}
