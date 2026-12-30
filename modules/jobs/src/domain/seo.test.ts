import { describe, expect, it } from 'vitest';
import type { PublicJob } from './public-job.ts';
import {
  ageLimitIn,
  asksApplicantsToPay,
  asksForPhoto,
  indexableJobs,
  jobPosting,
  listingAsksToPay,
  offeredToSearch,
} from './seo.ts';

const NOW = new Date('2026-12-10T08:00:00Z');
const origin = 'https://credalent.example';
const job: PublicJob = {
  slug: 'senior-ai-engineer-3f9a1c0b2d4e',
  title: 'Senior AI Engineer',
  jobType: 'ai_llm_engineering',
  descriptor: 'A BNPL fintech',
  location: 'DIFC, Dubai',
  payBand: { minMinor: 3_500_000, maxMinor: 4_800_000, currency: 'AED' },
  description: 'Build the assistant that answers merchant questions.',
  contract: 'permanent',
  workPattern: 'hybrid',
  competencies: [{ name: 'LLM systems in production', candidateEvidence: 'An assistant you shipped', levelNeeded: 4 }],
  postedAt: new Date('2026-11-12T09:00:00.000Z'),
  applicationsOpenOn: null,
  applicationsCloseOn: '2026-12-31',
};

// The fields Google lists for a JobPosting: required (title, description, datePosted, hiringOrganization.name, a place
// or TELECOMMUTE) and the recommended ones this builder fills (validThrough, baseSalary, employmentType).
// shortcut: checked here against the documented fields, not by Google's Rich Results test, which needs the network;
// run that test by hand when the builder's shape changes.
type Posting = NonNullable<ReturnType<typeof jobPosting>>;
const nonEmpty = (v: unknown) => typeof v === 'string' && v.trim() !== '';
function googleProblems(ld: Posting): string[] {
  const bad: string[] = [];
  const place = 'jobLocation' in ld ? ld.jobLocation.address : undefined;
  if (ld['@context'] !== 'https://schema.org' || ld['@type'] !== 'JobPosting') bad.push('type');
  if (!nonEmpty(ld.title)) bad.push('title');
  if (!nonEmpty(ld.description)) bad.push('description');
  if (Number.isNaN(Date.parse(ld.datePosted))) bad.push('datePosted');
  if (!nonEmpty(ld.hiringOrganization.name)) bad.push('hiringOrganization.name');
  if (!(nonEmpty(place?.addressLocality) && nonEmpty(place?.addressCountry)) && !('jobLocationType' in ld))
    bad.push('jobLocation');
  if ('validThrough' in ld && !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/.test(String(ld.validThrough)))
    bad.push('validThrough');
  if ('baseSalary' in ld) {
    const { currency, value } = ld.baseSalary;
    if (!/^[A-Z]{3}$/.test(currency) || typeof value.minValue !== 'number' || value.unitText !== 'MONTH')
      bad.push('baseSalary');
  }
  return bad;
}

describe('Scenario: JobPosting data uses public fields only', () => {
  const ld = jobPosting(job, { origin, now: NOW });
  it('has the title, place and salary, and the exact name "confidential", never the descriptor', () => {
    expect(ld).toMatchObject({
      title: 'Senior AI Engineer',
      hiringOrganization: { name: 'confidential' },
      jobLocation: { address: { addressLocality: 'DIFC, Dubai' } },
      baseSalary: { currency: 'AED', value: { minValue: 35_000, maxValue: 48_000, unitText: 'MONTH' } },
      url: `${origin}/jobs/${job.slug}`,
    });
    expect(JSON.stringify(ld)).not.toContain('BNPL');
  });
  it('carries no weight, client or workspace', () => {
    expect(JSON.stringify(ld)).not.toMatch(/weight|client|workspace/i);
  });
  it('validates against the fields Google lists', () => {
    expect(ld && googleProblems(ld)).toEqual([]);
  });
  it('the check itself fails on a posting with no employer name', () => {
    if (!ld) throw new Error('expected a posting');
    const noName = { ...ld, hiringOrganization: { '@type': 'Organization', name: '' } };
    expect(googleProblems(noName)).toEqual(['hiringOrganization.name']);
  });
});

describe('Scenario: A listing that names its employer', () => {
  it('uses the name given', () => {
    expect(jobPosting(job, { origin, now: NOW, employer: 'Meridian Digital' })?.hiringOrganization.name).toBe(
      'Meridian Digital',
    );
  });
});

describe('validThrough and openness (AIV-P3-017)', () => {
  it('is the end of the close day in Dubai, and left out with no close day', () => {
    expect(jobPosting(job, { origin, now: NOW })).toHaveProperty('validThrough', '2026-12-31T23:59:59+04:00');
    expect(jobPosting({ ...job, applicationsCloseOn: null }, { origin, now: NOW })).not.toHaveProperty('validThrough');
  });
  it('a job not open today has no posting; the close day itself is still open', () => {
    expect(jobPosting({ ...job, applicationsCloseOn: '2026-12-09' }, { origin, now: NOW })).toBeNull();
    expect(jobPosting({ ...job, applicationsOpenOn: '2026-12-11' }, { origin, now: NOW })).toBeNull();
    expect(jobPosting({ ...job, applicationsCloseOn: '2026-12-10' }, { origin, now: NOW })).not.toBeNull();
  });
  it('a remote job needs no place; a job with no place and not remote has no posting', () => {
    const remote = jobPosting({ ...job, location: null, workPattern: 'remote' }, { origin, now: NOW });
    expect(remote && googleProblems(remote)).toEqual([]);
    expect(jobPosting({ ...job, location: null }, { origin, now: NOW })).toBeNull();
  });
  it('the country follows the listing, never a guess: Riyadh is SA, an unplaced job in no known currency has no posting', () => {
    const riyadh = { ...job, location: 'Riyadh', payBand: null };
    expect(jobPosting(riyadh, { origin, now: NOW })).toMatchObject({
      jobLocation: { address: { addressCountry: 'SA' } },
    });
    expect(jobPosting({ ...riyadh, location: 'Somewhere' }, { origin, now: NOW })).toBeNull();
  });
});

describe('Scenario: A job that asks applicants to pay (the payment rule, #530)', () => {
  it.each([
    'Applicants pay a AED 200 processing fee',
    'Candidates must pay an application fee before the interview',
    'You will pay a refundable deposit of AED 500',
    'A security deposit is required',
    'Paid training course, AED 1,500, before you start',
    'You pay for your own training',
    'Registration fee: AED 100',
    'The candidate pays AED 300 before the interview',
    'Applicants are charged AED 200',
    'A fee of AED 200 is payable before your interview',
    'Candidates will be required to pay AED 500',
    'Applicants must first pay AED 200',
    'An interview fee of AED 100 applies',
    'Pay AED 500 to book your interview',
    'Payment of AED 300 required to secure your slot',
    'We charge a one-time fee of AED 250 to applicants',
  ])('matches "%s"', (phrase) => expect(asksApplicantsToPay(phrase)).toBe(true));

  it.each([
    'Senior Product Manager, Payments',
    'Competitive pay range, AED 38,000 to 50,000',
    '25 days paid leave',
    'Salary paid by direct deposit on the 25th',
    'You pay nothing to apply',
    'There is no application fee',
    'Applicants never pay anything',
    'Paid training from day one',
    'You pay close attention to detail',
    'Candidates pay attention to user needs',
    'You will pay down technical debt',
    'We cover your visa and medical costs',
    'Visa fees paid by the company',
    'Training costs are covered by us',
    'Onboarding costs reimbursed',
    'No application or processing fees',
    'We never charge recruitment fees',
    'Free of any application fee',
  ])('does not match "%s"', (phrase) => expect(asksApplicantsToPay(phrase)).toBe(false));

  // SAFETY: mutation check: dropped the cut at the last sentence end -> these failed
  it.each([
    'We are not an agency.\r\n\r\nA processing fee of AED 200 applies.',
    'Weekend work is not required.\n  - A processing fee of AED 200 applies.',
    'No remote work. A processing fee of AED 200 applies.',
  ])('a "no" in the sentence before does not excuse a fee: "%s"', (text) =>
    expect(asksApplicantsToPay(text)).toBe(true),
  );

  it('reads the description, and keeps a flagged listing out of the sitemap', () => {
    const flagged = { ...job, slug: 'x-1', description: 'Applicants pay a AED 200 processing fee' };
    expect(listingAsksToPay(flagged)).toBe(true);
    expect(indexableJobs([job, flagged], false)).toEqual([job]);
  });
  // SAFETY: mutation check: offeredToSearch without the payment rule -> the flagged assertion failed
  it('a flagged or closed job is not offered to search engines (the noindex and the JobPosting)', () => {
    const flagged = { ...job, description: 'Applicants pay a AED 200 processing fee' };
    expect(offeredToSearch(job, NOW)).toBe(true);
    expect(offeredToSearch(flagged, NOW)).toBe(false);
    expect(offeredToSearch({ ...job, applicationsCloseOn: '2026-12-09' }, NOW)).toBe(false);
  });
  it('the job titled "Payments" is not flagged', () => {
    expect(listingAsksToPay({ ...job, title: 'Senior Product Manager, Payments' })).toBe(false);
  });
});

describe('Scenario: "No problem" in moderation releases a payment-flagged listing (#530)', () => {
  // SAFETY: mutation check: heldFromSearch ignored searchCleared -> this test failed
  it('a cleared listing is offered to search engines and listed in the sitemap', () => {
    const flagged = { ...job, description: 'Applicants pay a AED 200 processing fee' };
    const cleared = { ...flagged, searchCleared: true as const };
    expect(offeredToSearch(cleared, NOW)).toBe(true);
    expect(indexableJobs([flagged, cleared], false)).toEqual([cleared]);
  });
});

describe('Scenario: A listing that asks for a photo (#530)', () => {
  it.each([
    'Send your CV with a recent photo',
    'Please attach a passport-size photo',
    'Include a professional headshot with your application',
    'Photo required',
    'A colour photograph is mandatory',
    'Upload your picture with the form',
    'Please share your photo',
    'Photo must be attached',
    'Please send CV and photo',
    // Review 2: demands main caught, kept.
    'Send your CV with photos.',
    'Include your photos.',
    'Attach a photo of yourself.',
    'Send a full length photo of you.',
    'Include a photo of the applicant.',
    'Provide passport-size photographs',
    'Send two passport photos.',
    // Review 3: demands main caught, kept.
    'Photo required for all applicants.',
    'Photo is mandatory for all candidates.',
    'Photos needed for every application.',
    'Photo required on every CV.',
    'Picture required on all CVs.',
    'Attach a photo of applicant.',
    'Include a recent photo of the candidates.',
    'Send a photo of each applicant.',
    'Provide a photo of the job applicant.',
    // Known false flags, as on main: a photo of a thing, worded as a person's would be.
    'Upload photos to the product catalogue',
    'Attach photos to inspection reports',
  ])('matches "%s"', (phrase) => expect(asksForPhoto(phrase)).toBe(true));

  it.each([
    'Photographer for product shoots',
    'Experience with photo editing in Photoshop',
    'Help with photo - editing and retouching.',
    'Bring photo ID on your first day',
    'Upload product photos to the catalogue',
    'Do not send a photo',
    'No photo needed',
    'You will manage our picture library',
    'Good with a picture library',
    'Attach a photo of the damage to each report',
    'Photos required for each asset inspection',
  ])('does not match "%s"', (phrase) => expect(asksForPhoto(phrase)).toBe(false));
});

describe('Scenario: A listing that states an age limit (#530)', () => {
  it.each([
    ['Age limit of 30', 30],
    ['Age limit: 35', 35],
    ['Maximum age 40', 40],
    ['Age: below 30', 30],
    ['Candidates under the age of 30 only', 30],
    ['Not older than 35 years', 35],
    ['30 years or under', 30],
    ['Aged 22-30', 30],
    ['Aged between 25 and 35', 35],
    ['Age: 25 to 35 years', 35],
    ['Between 25 and 35 years old', 35],
    ['Candidates should be 25-35 years old', 35],
    ['Must be under 35.', 35],
    // Review 2: demands main caught, kept.
    ['Staff aged 25 to 35 preferred', 35],
    ['We want someone aged 25 to 35.', 35],
    ['The ideal candidate is a female aged 22 to 30.', 30],
    ['Looking for a driver aged between 25 and 40.', 40],
    ['Waiters aged 21 to 30 required.', 30],
    ['Only candidates who are aged 25 to 35.', 35],
    ['You are aged 18 to 30.', 30],
    ['Ladies aged 20-30 needed.', 30],
    ['- Aged 25 to 35', 35],
    ['• Aged 25-35', 35],
    ['Age range: 20-30', 30],
    ['Age should be between 25 and 35.', 35],
    ['Preferred age 25-30.', 30],
    // Review 3: "members" are staff as often as the people served.
    ['Crew members aged 21 to 30 required.', 30],
    ['Team members aged 20-30 preferred.', 30],
    ['We hire staff members under 35 years old.', 35],
  ])('"%s" states %i', (phrase, age) => expect(ageLimitIn(phrase)).toBe(age));

  it.each([
    'Minimum age 18 (UAE labour law)',
    'Aged 18 or over',
    '5+ years of experience',
    'Replies in under 30 minutes',
    'Manage a team of up to 30',
    'Teach pupils aged 11 to 14',
    'Teach adults aged 18 to 65',
    'Replies must be under 30 minutes',
    'Serve customers 25 to 35 years old',
    'Teach mixed classes, aged 14 to 18.',
    'Buildings under 30 years old need a different survey.',
    "Applications for minors under 18 years need both parents' consent.",
    'Average 20-30 tickets a day',
    'There is no age limit',
  ])('does not match "%s"', (phrase) => expect(ageLimitIn(phrase)).toBeNull());
});

describe('Scenario: while PILOT_MODE is on no job is listed', () => {
  it('returns none', () => expect(indexableJobs([job], true)).toEqual([]));
});
