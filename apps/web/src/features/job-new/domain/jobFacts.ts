import { jobFactsSchema, minorPerMajor, type JobFacts, type SalaryPeriod } from '@credalent/jobs';

// What the description states about the job beyond its own fields, as the form holds it (AIV-P1-687): all strings, lists
// by comma (languages) or by line (interview steps, other facts as "Label: value"). Pure: no React, no I/O (ADR-003).

export const FACT_FIELDS = [
  'employmentType',
  'salaryMin',
  'salaryMax',
  'salaryCurrency',
  'salaryPeriod',
  'bonus',
  'openings',
  'startDate',
  'officeDays',
  'languages',
  'visa',
  'interviewRounds',
  'otherFacts',
] as const;
export type FactValues = Record<(typeof FACT_FIELDS)[number], string>;

const list = (value: string, by: RegExp) =>
  value
    .split(by)
    .map((v) => v.trim())
    .filter(Boolean);

const number = (value: string) => (value.trim() ? Number(value.replaceAll(/[,\s]/g, '')) : undefined);

export type FactError = 'amount' | 'order' | 'currency' | 'openings' | 'officeDays' | 'lines' | 'other';
export type FactErrors = Partial<Record<keyof FactValues, FactError>>;
type Posted = { [K in keyof FactValues]?: string | undefined };

/** The stored field each schema path is, and what to say when it is refused. */
const ISSUES: Record<string, readonly [keyof FactValues, FactError]> = {
  'salary.minMinor': ['salaryMin', 'amount'],
  'salary.maxMinor': ['salaryMax', 'amount'],
  'salary.currency': ['salaryCurrency', 'currency'],
  openings: ['openings', 'openings'],
  officeDaysPerWeek: ['officeDays', 'officeDays'],
  languages: ['languages', 'lines'],
  interviewRounds: ['interviewRounds', 'lines'],
  other: ['otherFacts', 'other'],
};

const badAmount = (amount: number | undefined) => amount !== undefined && !(Number.isFinite(amount) && amount >= 0);

function read(values: Posted): { facts: JobFacts | null } | { errors: FactErrors } {
  const at = (field: keyof FactValues) => values[field]?.trim() || undefined;
  const errors: FactErrors = {};
  const min = number(values.salaryMin ?? '');
  const max = number(values.salaryMax ?? '');
  const currency = at('salaryCurrency') ?? '';
  if (badAmount(min)) errors.salaryMin = 'amount';
  if (badAmount(max)) errors.salaryMax = 'amount';
  let salary;
  if (min !== undefined || max !== undefined) {
    if (!/^[A-Z]{3}$/.test(currency)) errors.salaryCurrency = 'currency';
    else {
      const per = minorPerMajor(currency);
      salary = {
        minMinor: Math.round((min ?? max ?? 0) * per),
        maxMinor: Math.round((max ?? min ?? 0) * per),
        currency,
        ...(at('salaryPeriod') && { period: at('salaryPeriod') as SalaryPeriod }),
      };
      if (min !== undefined && max !== undefined && min > max) errors.salaryMax ??= 'order';
    }
  }
  const languages = list(values.languages ?? '', /[,\n]/);
  const interviewRounds = list(values.interviewRounds ?? '', /\n/);
  const other = list(values.otherFacts ?? '', /\n/).map((entry) => {
    const colon = entry.indexOf(':');
    return { label: entry.slice(0, Math.max(colon, 0)).trim(), value: entry.slice(colon + 1).trim() };
  });
  const parsed = jobFactsSchema.safeParse({
    employmentType: at('employmentType'),
    salary,
    bonus: at('bonus'),
    openings: number(values.openings ?? ''),
    startDate: at('startDate'),
    officeDaysPerWeek: number(values.officeDays ?? ''),
    languages: languages.length ? languages : undefined,
    visa: at('visa'),
    interviewRounds: interviewRounds.length ? interviewRounds : undefined,
    other: other.length ? other : undefined,
  });
  for (const { path } of parsed.success ? [] : parsed.error.issues) {
    const issue = ISSUES[path.slice(0, path[0] === 'salary' ? 2 : 1).join('.')];
    // The other fields are single lines the inputs cap, so only these can be refused.
    // One salary figure fills both ends: only the box that was typed in is marked.
    if (issue && values[issue[0]]?.trim()) errors[issue[0]] ??= issue[1];
  }
  if (Object.keys(errors).length || !parsed.success) return { errors };
  return { facts: Object.values(parsed.data).some((v) => v !== undefined) ? parsed.data : null };
}

/** The fields to fix, each with why; empty when the values can be saved. */
export function factErrors(values: Posted): FactErrors {
  const result = read(values);
  return 'errors' in result ? result.errors : {};
}

/** The posted strings as the job stores them; null when they state nothing, `invalid` for one out of range. */
export function factsFromValues(values: Posted): JobFacts | null | 'invalid' {
  const result = read(values);
  return 'errors' in result ? 'invalid' : result.facts;
}

// The model may label a fact with a key ("on_call"): shown, and then saved, in words (AIV-P1-775).
const inWords = (label: string) =>
  label.includes('_') ? label.replaceAll('_', ' ').replace(/^./, (first) => first.toUpperCase()) : label;

export function factsToValues(facts: JobFacts | null | undefined): FactValues {
  const salary = facts?.salary;
  const major = (minor: number) => String(minor / minorPerMajor(salary?.currency ?? 'XXX'));
  return {
    employmentType: facts?.employmentType ?? '',
    salaryMin: salary ? major(salary.minMinor) : '',
    salaryMax: salary ? major(salary.maxMinor) : '',
    salaryCurrency: salary?.currency ?? '',
    salaryPeriod: salary?.period ?? '',
    bonus: facts?.bonus ?? '',
    openings: facts?.openings?.toString() ?? '',
    startDate: facts?.startDate ?? '',
    officeDays: facts?.officeDaysPerWeek?.toString() ?? '',
    languages: facts?.languages?.join(', ') ?? '',
    visa: facts?.visa ?? '',
    interviewRounds: facts?.interviewRounds?.join('\n') ?? '',
    otherFacts: facts?.other?.map((o) => `${inWords(o.label)}: ${o.value.replaceAll('\n', ' ')}`).join('\n') ?? '',
  };
}
