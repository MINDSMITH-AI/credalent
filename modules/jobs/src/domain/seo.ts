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
    String.raw`\b(?:applicants?|candidates?|you|hires?|recruits?)\b(?: [\w']+){0,5}? pays?\b[^.]{0,40}?\b${MONEY}`,
    'gi',
  ),
  // "processing fee", "interview fee"; visa, medical and onboarding costs are the employer's to cover, so not here.
  /\b(?:processing|application|registration|administration|admin|joining|placement|recruitment|interview|assessment|security|training) (?:fees?|charges?)\b/gi,
  /\bfees? of (?:aed|usd|sar|\d)|\bfees?\b[^.]{0,30}\b(?:payable|applies)\b|\bcharged?\b[^.]{0,20}\b(?:aed|usd|sar|\d)/gi,
  /\bpayment of\b[^.]{0,20}\d[^.]{0,30}\brequired\b|\bpay (?:aed|usd|sar) ?[\d,]+ to\b/gi,
  // A deposit the applicant puts down; "direct deposit" is how a salary is paid.
  /\b(?:refundable|security|upfront|up-front|returnable) deposit\b|(?<!direct )\bdeposit\b[^.]{0,20}\b(?:required|payable)\b/gi,
  // Training the applicant buys: "paid training course", "pay for your own training".
  /\bpaid training (?:course|programme|program|fee)s?\b|\bpay(?:ing)? for (?:your|the|their) (?:own )?(?:training|course|uniform|equipment|visa|medical)\b/gi,
];
const NEGATION = /\b(?:no|not|never|without|zero|free of|don't|doesn't|won't)\b/i;

/**
 * `text` with every run of spaces, tabs and line breaks as one space. Every rule here and in fair-wording.ts reads text
 * through it, and its patterns ask for one space (" ", or " ?" where it may be missing), never an open-ended run: a
 * pattern with two such runs side by side took time that grew with the cube of a run of tabs (AIV-P1-773).
 */
export const oneSpaced = (text: string): string => text.replace(/\s+/g, ' ');

// A "no" excuses a match within 30 characters of it and in the same sentence: "We are not an agency. A processing fee
// of AED 200 applies." asks for a fee.
const matches = (patterns: readonly RegExp[], raw: string): boolean => {
  const text = oneSpaced(raw);
  return patterns.some((pattern) =>
    [...text.matchAll(pattern)].some((m) => {
      const before = text.slice(Math.max(0, m.index - 30), m.index).replace(/^.*[.!?] /, '');
      return !NEGATION.test(before + m[0]);
    }),
  );
};

export const asksApplicantsToPay = (text: string): boolean => matches(PAYS_PATTERNS, text);

// The photo and age-limit rules (#530) in the same style: phrasings, with the same negation window, so "photo editing",
// "photo ID", "product photos", "minimum age 18", "under 30 minutes" and "a team of up to 30" do not match.
// A photo of something else is not a request (AIV-P1-773): "a photo of the damage", "photos required for each asset";
// so "Send a photo of the full body" is missed.
// shortcut: English phrasings only; a match only puts the listing in the moderation queue, never takes it down.
// "Upload photos to the product catalogue" still matches: a thing's photo worded as a person's would be. Extend the
// lists as the queue shows real cases.
const PHOTO = String.raw`(?:photo(?:graph)?|picture|headshot|selfie)s?\b(?![ -]{0,3}(?:id|identification|editing|retouching|library|editor|desk)\b)(?! per\b)(?! of (?!you\b|your|(?:(?:the|an?|each|every|job) ){0,3}(?:applicants?|candidates?)\b))`;
const ADJECTIVES = String.raw`(?:(?:a|an|your|one|two|recent|current|clear|passport|passport[ -]sized?|full[ -]length|colou?r|professional|personal) ){0,3}`;
const PHOTO_PATTERNS = [
  // "Send your CV with a recent photo", "attach a passport-size photo", "share your photo".
  new RegExp(
    String.raw`\b(?:attach|send|include|upload|submit|enclose|provide|with|add|share) ${ADJECTIVES}${PHOTO}`,
    'gi',
  ),
  // "Photo required", "a photograph is mandatory", "photo must be attached"; not "photos required for each asset".
  new RegExp(
    String.raw`\b${PHOTO} (?:is |are )?(?:required|mandatory|needed|a must|must be (?:attached|included|enclosed|provided|submitted|sent))\b(?! (?:for|on|in) (?:each|every|all) (?!(?:applicants?|candidates?|applications?|cvs?)\b))`,
    'gi',
  ),
  // "Send CV and photo".
  new RegExp(String.raw`\b(?:cv|resume|résumé) (?:and|with|plus|&) ${ADJECTIVES}${PHOTO}`, 'gi'),
];

export const asksForPhoto = (text: string): boolean => matches(PHOTO_PATTERNS, text);

// An upper age only: a legal minimum ("minimum age 18", "aged 18 or over") is not a limit on who may apply.
// Not the age of the people or things the work is about (AIV-P1-773): "Teach adults aged 18 to 65", "buildings under
// 30 years old". So "Adults aged 21 to 35 may apply", "Young adults aged 18 to 25 wanted", "Residents aged 21 to 40
// may apply" and "University students aged 18 to 24" are missed. Extend the list when the queue shows another.
const NOT_OTHERS = String.raw`(?<!\b(?:adults?|children|kids|minors|pupils|students|learners|patients|residents|customers|clients|guests|users|classes|groups|buildings|vehicles|properties|assets) ?,? )`;
const RANGE = String.raw`(?:between )?\d{2} ?(?:-|–|to|and) ?(\d{2})`;
const AGE_PATTERNS = [
  // "age limit of 30", "Age limit: 30", "maximum age 35", "Age: below 30".
  /\bage ?(?:limit|max(?:imum)?) ?(?:of|is|:)? ?(\d{2})\b/gi,
  /\bmax(?:imum|\.)? age ?(?:of|is|:)? ?(\d{2})\b/gi,
  /\bage ?:? ?(?:below|under|less than|up to) ?(\d{2})\b/gi,
  // "under the age of 30", "not older than 35 years", "below 30 years old".
  new RegExp(
    String.raw`\b${NOT_OTHERS}(?:under|below|younger than|no older than|not older than|not over) (?:the age of (\d{2})\b|(\d{2}) ?(?:years?|yrs?)(?: (?:old|of age))?\b)`,
    'gi',
  ),
  // "30 years or under", "35 years old or younger".
  /\b(\d{2}) ?(?:years?|yrs?)(?: old)? or (?:under|younger|below|less)\b/gi,
  // "Aged 22-30", "staff aged between 25 and 35": the upper end.
  new RegExp(String.raw`\b${NOT_OTHERS}aged? ?${RANGE}\b`, 'gi'),
  // "Age: 25 to 35 years", "Age range: 20-30", "Age should be between 25 and 35", "Preferred age 25-30".
  new RegExp(String.raw`\bage(?: (?:range|group|bracket))? ?(?:[:–-]|(?:should|must) be) ?${RANGE}\b`, 'gi'),
  // "Between 25 and 35 years old", "candidates should be 25-35 years old".
  new RegExp(String.raw`\b${NOT_OTHERS}${RANGE} ?(?:years?|yrs?) (?:old|of age)\b`, 'gi'),
  // "Must be under 35.", and nothing after the number: "replies must be under 30 minutes" is not an age.
  /(?<=^|\b(?:candidates?|applicants?) )(?:must|should) be (?:under|below|younger than) (\d{2})\b(?= ?(?:[.,;)]|$))/gi,
];

/** The upper age one line of a listing states for applicants (18 to 70, so "pupils aged 11 to 14" is not one), or null. */
export function ageLimitIn(raw: string): number | null {
  const text = oneSpaced(raw);
  for (const pattern of AGE_PATTERNS)
    for (const m of text.matchAll(pattern)) {
      const age = Number(m.slice(1).find(Boolean));
      if (age >= 18 && age <= 70 && !NEGATION.test(text.slice(Math.max(0, m.index - 30), m.index))) return age;
    }
  return null;
}

/** What the rules need of a job, published or not. */
export type PublicWords = Pick<PublicJob, 'title' | 'descriptor' | 'description' | 'competencies'>;

/** Every public word of the listing the rules read. */
export const publicWords = (job: PublicWords): string =>
  [
    job.title,
    job.descriptor,
    job.description ?? '',
    ...job.competencies.flatMap((c) => [c.name, c.candidateEvidence ?? '']),
  ].join('\n');

export const listingAsksToPay = (job: PublicJob): boolean => asksApplicantsToPay(publicWords(job));

/**
 * Held from search engines: the payment rule matches and no person has chosen "No problem" in moderation (#530) for the
 * listing as it reads now (`searchCleared`, reset by every listing write).
 */
const heldFromSearch = (job: PublicJob): boolean => listingAsksToPay(job) && job.searchCleared !== true;

/**
 * Whether search engines may be told about the job at `now`: open for applications and not held by the payment rule.
 * The one decision behind the page's `noindex` and its JobPosting data.
 */
export const offeredToSearch = (job: PublicJob, now: Date): boolean =>
  applicationsState(job, APPLICATIONS_TIME_ZONE, now) === 'open' && !job.unlisted && !heldFromSearch(job);

/**
 * The jobs a sitemap may list: none while the pilot runs (the candidate site is closed), and never one held by the
 * payment rule. `jobs` is `listPublicJobs()`: published, not paused, open for applications.
 */
export const indexableJobs = (jobs: readonly PublicJob[], pilotMode: boolean): PublicJob[] =>
  pilotMode ? [] : jobs.filter((job) => !heldFromSearch(job));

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
