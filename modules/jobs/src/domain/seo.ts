// What search engines may be told about a public job (AIV-P5-005). Pure: the caller passes the clock's time.
import { APPLICATIONS_TIME_ZONE, applicationsState } from './applications.ts';
import type { PublicJob } from './public-job.ts';

// A listing that asks applicants to pay is never offered to search engines until a person decides (#530). Phrasings,
// not the bare word: "Payments", "pay range", "paid leave" and "pay attention" must not match, nor a fee the employer
// covers ("visa costs covered"). A negation within 30 characters before a match ("no application fee") skips it.
// shortcut: English phrasings only; a miss shows the listing to search engines, a false match only keeps it out of
// them, never unpublishes it. Extend the list as the moderation queue (#530) shows real cases.
const MONEY = String.raw`(?:aed|usd|sar|dirhams?|\d|fees?|deposit|charges?|costs?|money|up-?front)`;
const PAYS_PATTERNS = [
  // "Applicants pay a AED 200 fee", "The candidate pays AED 300", "Candidates will be required to pay a fee".
  new RegExp(
    String.raw`\b(?:applicants?|candidates?|you|hires?|recruits?)\b(?:\s+[\w']+){0,5}?\s+pays?\b[^.]{0,40}?\b${MONEY}`,
    'gi',
  ),
  // "processing fee", "interview fee"; visa, medical and onboarding costs are the employer's to cover, so not here.
  /\b(?:processing|application|registration|administration|admin|joining|placement|recruitment|interview|assessment|security|training)\s+(?:fees?|charges?)\b/gi,
  /\bfees?\s+of\s+(?:aed|usd|sar|\d)|\bfees?\b[^.]{0,30}\b(?:payable|applies)\b|\bcharged?\b[^.]{0,20}\b(?:aed|usd|sar|\d)/gi,
  /\bpayment\s+of\b[^.]{0,20}\d[^.]{0,30}\brequired\b|\bpay\s+(?:aed|usd|sar)\s*[\d,]+\s+to\b/gi,
  // A deposit the applicant puts down; "direct deposit" is how a salary is paid.
  /\b(?:refundable|security|upfront|up-front|returnable)\s+deposit\b|(?<!direct\s)\bdeposit\b[^.]{0,20}\b(?:required|payable)\b/gi,
  // Training the applicant buys: "paid training course", "pay for your own training".
  /\bpaid\s+training\s+(?:course|programme|program|fee)s?\b|\bpay(?:ing)?\s+for\s+(?:your|the|their)\s+(?:own\s+)?(?:training|course|uniform|equipment|visa|medical)\b/gi,
];
const NEGATION = /\b(?:no|not|never|without|zero|free of|don't|doesn't|won't)\b/i;

export const asksApplicantsToPay = (text: string): boolean =>
  PAYS_PATTERNS.some((pattern) =>
    [...text.matchAll(pattern)].some(
      (m) => !NEGATION.test(text.slice(Math.max(0, m.index - 30), m.index + m[0].length)),
    ),
  );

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
 * Whether search engines may be told about the job at `now`: open for applications and not held by the payment rule.
 * The one decision behind the page's `noindex` and its JobPosting data.
 */
export const offeredToSearch = (job: PublicJob, now: Date): boolean =>
  applicationsState(job, APPLICATIONS_TIME_ZONE, now) === 'open' && !listingAsksToPay(job);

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
 * The country the listing is in, from its place or else its pay currency; null when neither says, so a posting never
 * guesses one. shortcut: UAE and Saudi Arabia only; add the other Gulf states with their first listing.
 */
export function countryOf(job: Pick<PublicJob, 'location' | 'payBand'>): 'AE' | 'SA' | null {
  if (job.location && /\b(?:dubai|abu dhabi|sharjah|ajman|uae|emirates|difc)\b/i.test(job.location)) return 'AE';
  if (job.location && /\b(?:riyadh|jeddah|dammam|khobar|saudi|ksa)\b/i.test(job.location)) return 'SA';
  return ({ AED: 'AE', SAR: 'SA' } as const)[job.payBand?.currency as 'AED' | 'SAR'] ?? null;
}

/**
 * schema.org JobPosting from the public read model only (no weight, no client name). `hiringOrganization.name` is
 * `employer` when the listing names one, otherwise the exact value "confidential", never the descriptor. null when
 * the job is not open for applications at `now`, or Google could not read it (no place and not remote, or no country).
 */
export function jobPosting(job: PublicJob, o: { origin: string; now: Date; employer?: string }) {
  if (applicationsState(job, APPLICATIONS_TIME_ZONE, o.now) !== 'open') return null;
  const country = countryOf(job);
  if (!country || (!job.location && job.workPattern !== 'remote')) return null;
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
      ? { jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: { '@type': 'Country', name: country } }
      : {
          jobLocation: {
            '@type': 'Place',
            address: { '@type': 'PostalAddress', addressLocality: job.location, addressCountry: country },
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
