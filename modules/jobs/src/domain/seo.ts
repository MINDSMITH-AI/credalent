// What search engines may be told about a public job (AIV-P5-005). Pure: the caller passes the clock's time.
import { APPLICATIONS_TIME_ZONE, applicationsState } from './applications.ts';
import type { PublicJob } from './public-job.ts';

// A listing that asks applicants to pay is never offered to search engines until a person decides (#530). Phrasings,
// not the bare word: "Payments", "pay range" and "paid leave" must not match. A negation ("no application fee") is
// skipped. shortcut: English phrasings only; a miss shows the listing to search engines, a false match only keeps it
// out of them, never unpublishes it. Extend the list as the moderation queue (#530) shows real cases.
const NOT = String.raw`(?<!\b(?:no|zero|without|never)\s)`;
const PAYS_PATTERNS = [
  // "Applicants pay a AED 200 fee", "you must pay", but not "you pay nothing".
  new RegExp(
    String.raw`\b(?:applicants?|candidates?|you|hires?|recruits?)\s+(?:will |must |need to |have to |should |are required to |are asked to )?pay\b(?!\s+(?:nothing|no\b|zero|range|band|scale))`,
    'i',
  ),
  new RegExp(
    String.raw`${NOT}\b(?:processing|application|registration|administration|admin|joining|placement|recruitment|training|onboarding|visa|medical)\s+(?:fees?|charges?|costs?)\b`,
    'i',
  ),
  // A deposit the applicant puts down; "direct deposit" is how a salary is paid.
  /\b(?:refundable|security|upfront|up-front|returnable)\s+deposit\b|\bpay\w*\b[^.]{0,40}\bdeposit\b|(?<!direct\s)\bdeposit\b[^.]{0,20}\b(?:required|payable)\b/i,
  // Training the applicant buys: "paid training course", "pay for your own training".
  /\bpaid\s+training\s+(?:course|programme|program|fee)s?\b|\bpay(?:ing)?\s+for\s+(?:your|the|their)\s+(?:own\s+)?(?:training|course|uniform|equipment|visa|medical)\b/i,
];

export const asksApplicantsToPay = (text: string): boolean => PAYS_PATTERNS.some((p) => p.test(text));

/** Every public word of the listing the rule reads. */
export const listingAsksToPay = (job: PublicJob): boolean =>
  asksApplicantsToPay(
    [
      job.title,
      job.descriptor,
      job.description ?? '',
      ...job.competencies.flatMap((c) => [c.name, c.candidateEvidence ?? '']),
    ].join('\n'),
  );

/**
 * The jobs a sitemap may list: none while the pilot runs (the candidate site is closed), and never one held by the
 * payment rule. `jobs` is `listPublicJobs()`: published, not paused, open for applications.
 */
export const indexableJobs = (jobs: readonly PublicJob[], pilotMode: boolean): PublicJob[] =>
  pilotMode ? [] : jobs.filter((job) => !listingAsksToPay(job));

const EMPLOYMENT_TYPE = { fixed_term: 'TEMPORARY', freelance: 'CONTRACTOR' } as const;

/** shortcut: two minor digits, right for AED/SAR; use a minor-unit table when other currencies appear. */
const major = (minor: number) => minor / 100;

/**
 * schema.org JobPosting from the public read model only (no weight, no client name). `hiringOrganization.name` is
 * `employer` when the listing names one, otherwise the exact value "confidential", never the descriptor. null when
 * the job is not open for applications at `now`, or Google could not read it (no place and not remote).
 */
export function jobPosting(job: PublicJob, o: { origin: string; now: Date; employer?: string }) {
  if (applicationsState(job, APPLICATIONS_TIME_ZONE, o.now) !== 'open') return null;
  if (!job.location && job.workPattern !== 'remote') return null;
  const needs = job.competencies.map((c) => c.candidateEvidence ?? c.name);
  // A permanent job says nothing about hours, so no employmentType (it would claim full time).
  const employmentType = job.contract && job.contract !== 'permanent' ? EMPLOYMENT_TYPE[job.contract] : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    title: job.title,
    description: [job.description, ...needs].filter(Boolean).join('\n'),
    datePosted: job.postedAt.toISOString(),
    // The end of the close day in the applications' zone; shortcut: Asia/Dubai has a fixed +04:00 offset.
    ...(job.applicationsCloseOn && { validThrough: `${job.applicationsCloseOn}T23:59:59+04:00` }),
    ...(employmentType && { employmentType }),
    hiringOrganization: { '@type': 'Organization', name: o.employer ?? 'confidential' },
    ...(job.workPattern === 'remote'
      ? { jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: { '@type': 'Country', name: 'AE' } }
      : {
          // shortcut: listings are Gulf jobs, so the country is fixed to AE until a listing carries one.
          jobLocation: {
            '@type': 'Place',
            address: { '@type': 'PostalAddress', addressLocality: job.location, addressCountry: 'AE' },
          },
        }),
    ...(job.payBand && {
      baseSalary: {
        '@type': 'MonetaryAmount',
        currency: job.payBand.currency,
        value: {
          '@type': 'QuantitativeValue',
          minValue: major(job.payBand.minMinor),
          maxValue: major(job.payBand.maxMinor),
          unitText: 'MONTH',
        },
      },
    }),
    identifier: { '@type': 'PropertyValue', name: 'Credalent', value: job.slug },
    url: `${o.origin}/jobs/${job.slug}`,
  };
}
