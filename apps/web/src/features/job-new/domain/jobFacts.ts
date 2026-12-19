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

/** The posted strings as the job stores them; null when they state nothing, `invalid` for one out of range. */
export function factsFromValues(values: { [K in keyof FactValues]?: string | undefined }): JobFacts | null | 'invalid' {
  const at = (field: keyof FactValues) => values[field]?.trim() || undefined;
  const min = number(values.salaryMin ?? '');
  const max = number(values.salaryMax ?? '');
  const currency = at('salaryCurrency') ?? '';
  let salary;
  if (min !== undefined || max !== undefined) {
    if (!/^[A-Z]{3}$/.test(currency)) return 'invalid';
    const per = minorPerMajor(currency);
    salary = {
      minMinor: Math.round((min ?? max ?? 0) * per),
      maxMinor: Math.round((max ?? min ?? 0) * per),
      currency,
      ...(at('salaryPeriod') && { period: at('salaryPeriod') as SalaryPeriod }),
    };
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
  if (!parsed.success) return 'invalid';
  return Object.values(parsed.data).some((v) => v !== undefined) ? parsed.data : null;
}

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
    otherFacts: facts?.other?.map((o) => `${o.label}: ${o.value.replaceAll('\n', ' ')}`).join('\n') ?? '',
  };
}
