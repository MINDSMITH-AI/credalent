// What a job description states beyond the job's own columns (AIV-P1-687): one JSON value on the job. For the recruiter
// only: never on the candidate site (salary and visa least of all), never read by assessment or ranking (AGENTS.md 1.8).
import { z } from 'zod';

export const SALARY_PERIODS = ['hour', 'day', 'month', 'year'] as const;
export type SalaryPeriod = (typeof SALARY_PERIODS)[number];

const CURRENCIES = new Set(Intl.supportedValuesOf('currency'));
const line = (max: number) => z.string().trim().min(1).max(max);
const amount = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

export const jobFactsSchema = z.object({
  employmentType: line(200).optional(),
  // Integer minor units and an ISO currency (AGENTS.md 3.8).
  salary: z
    .object({
      minMinor: amount,
      maxMinor: amount,
      // An ISO 4217 code exactly as written there; anything else is no salary, never a guess.
      currency: z.string().refine((code) => CURRENCIES.has(code)),
      // Absent when the description does not say: never assumed.
      period: z.enum(SALARY_PERIODS).optional(),
    })
    .refine((s) => s.minMinor <= s.maxMinor, { path: ['maxMinor'] })
    .optional(),
  bonus: line(300).optional(),
  openings: z.number().int().min(1).max(1000).optional(),
  startDate: line(200).optional(),
  officeDaysPerWeek: z.number().int().min(0).max(7).optional(),
  languages: z.array(line(80)).max(20).optional(),
  visa: line(500).optional(),
  interviewRounds: z.array(line(200)).max(12).optional(),
  other: z
    .array(z.object({ label: line(80), value: line(300) }))
    .max(12)
    .optional(),
});
export type JobFacts = z.infer<typeof jobFactsSchema>;

/** The currency's minor units per major unit: 100 for SAR, 1000 for KWD. */
export const minorPerMajor = (currency: string): number =>
  10 ** (new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2);
