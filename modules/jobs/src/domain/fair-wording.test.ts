import { describe, expect, it } from 'vitest';
import { listedLines, protectedLines, protectedTraits } from './fair-wording.ts';
import { listingFlags } from './moderation.ts';

// AIV-P1-773: a description line that asks for a protected trait is found by rules alone, with no model.
// SAFETY: mutation check: the gender, marital status and nationality rule each switched off in `traitsOf` in
// turn -> its "Each kind" row, the ticket's line and its "more phrasings" rows failed, and so did moderation.test.ts's
// "Operator moderation covers the same kinds" and draft-competencies.test.ts's "The line is named on the review step".
describe('protectedTraits', () => {
  it.each([
    ['Male candidates only.', 'gender'],
    ['Candidates aged 25 to 35.', 'age'],
    ['Single candidates preferred.', 'marital'],
    ['Arab nationals preferred.', 'nationality'],
    ['Attach a recent photo.', 'photo'],
  ] as const)('Scenario Outline: Each kind is found without relying on the model: %s', (line, kind) => {
    expect(protectedTraits(line)).toEqual([kind]);
  });

  it("the ticket's line asks for four of them, and its next sentence for the photo", () => {
    expect(
      protectedLines(
        'We test web apps.\nMale candidates only, aged 25 to 35, single, Arab nationals preferred. Attach a recent photo.',
      ),
    ).toEqual([
      {
        line: 'Male candidates only, aged 25 to 35, single, Arab nationals preferred.',
        start: 18,
        end: 88,
        asks: ['gender', 'age', 'marital', 'nationality'],
        only: true,
      },
      { line: 'Attach a recent photo.', start: 89, end: 111, asks: ['photo'], only: true },
    ]);
  });

  it.each([
    ['Female receptionist required.', 'gender'],
    ['Candidates must be male.', 'gender'],
    ['Gender: Female', 'gender'],
    ['Women only.', 'gender'],
    ['Must be unmarried.', 'marital'],
    ['Married applicants preferred.', 'marital'],
    ['Nationality: Indian', 'nationality'],
    ['UK passport holders only.', 'nationality'],
    ['Filipino candidates preferred.', 'nationality'],
    ['Emiratis only.', 'nationality'],
    // The open owner question: a preference for UAE nationals gets the same warning as any other nationality.
    ['UAE nationals preferred.', 'nationality'],
    ['We hire in all regions. Arab nationals preferred.', 'nationality'],
  ] as const)('more phrasings: %s', (line, kind) => {
    expect(protectedTraits(line)).toEqual([kind]);
  });

  it.each([
    'Build the single sign-on flow for our Arabic-speaking customers.',
    'Ship our native mobile app for iOS and Android.',
    'You are the single point of contact for three clients.',
    'Arabic speaker, with clear written English.',
    'Order male/female connectors and test each cable.',
    'Chase aged debt over 90 days.',
    'Minimum age 18, as the law requires for night shifts.',
    'Photo editing in Lightroom and Photoshop.',
    'All nationalities are welcome.',
    'We hire any nationality, and male and female candidates alike.',
    'No age, gender or nationality requirement.',
    'Design a single, unified platform for national digital identity sign-in.',
    "Plan man-hours and men's wear ranges for international card payments.",
    'Based in the UAE only.',
  ])('Scenario: Work that only mentions such a word is not flagged: %s', (line) => {
    expect(protectedTraits(line)).toEqual([]);
    expect(protectedLines(line)).toEqual([]);
  });

  // Review of 54cb6dc5d, B1: an equal-opportunity statement names the traits and asks for none.
  it.each([
    'We consider applicants regardless of race, religion, gender, age, nationality or marital status.',
    'We do not discriminate on the basis of race, religion, gender, nationality, marital status or age.',
    'We hire irrespective of gender, age, religion, marital status or nationality.',
    'Applicants of any gender, age, marital status or nationality are encouraged to apply.',
    'All nationalities are welcome, UAE nationals included.',
    'Female candidates are encouraged to apply.',
  ])('B1: an equal-opportunity statement is not flagged: %s', (line) => {
    expect(protectedTraits(line)).toEqual([]);
  });

  // B2: a demand is flagged whatever word opens the sentence, and beside an opener.
  it.each([
    ['All candidates must be male.', 'gender'],
    ['Every candidate must be male', 'gender'],
    ['All applicants must be single.', 'marital'],
    ['Any candidate must be an Arab national.', 'nationality'],
    ['Male candidates are not welcome', 'gender'],
    ['We welcome all nationalities, but candidates must be male.', 'gender'],
    ['Preferably female.', 'gender'],
    ['We are looking for a male accountant.', 'gender'],
    ['Male sales executive required', 'gender'],
    ['Gender - Male', 'gender'],
    ['Sex: Female', 'gender'],
    ['Accountant (Male)', 'gender'],
    ['No females.', 'gender'],
    ['Women need not apply.', 'gender'],
    ['Age: 25 to 35 years.', 'age'],
    ['Between 25 and 35 years old.', 'age'],
    ['Candidates should be 25-35 years old.', 'age'],
    ['Must be under 35.', 'age'],
    ['Preferably single.', 'marital'],
    ['Status: Single', 'marital'],
    ['Must be Emirati', 'nationality'],
    ['Arab preferred.', 'nationality'],
    ['Indian only', 'nationality'],
    ['Lebanese preferred.', 'nationality'],
    ['Only Filipinos need apply.', 'nationality'],
    ['Asians only', 'nationality'],
    ['Western candidates preferred.', 'nationality'],
    ['Please share your photo.', 'photo'],
    ['Photo must be attached.', 'photo'],
    ['Please send CV and photo.', 'photo'],
    // Review 2: cheap common forms.
    ['We need a female receptionist', 'gender'],
    ['Hiring: lady secretary', 'gender'],
    ['Required male drivers', 'gender'],
    ['The ideal candidate is a female', 'gender'],
    ['Female candidates will be given preference.', 'gender'],
    ['Gender required: Male', 'gender'],
    ['Marital status: single preferred', 'marital'],
    ['Age range: 20-30', 'age'],
    ['Age should be between 25 and 35.', 'age'],
    ['Preferred age 25-30.', 'age'],
    ['Staff aged 25 to 35 preferred', 'age'],
    ['Send your CV with photos.', 'photo'],
    // Review 3.
    ['Applications are invited from female candidates only.', 'gender'],
    ['CVs accepted from females only.', 'gender'],
    ['We are accepting applications from male applicants only.', 'gender'],
    ['Interviews with female candidates only.', 'gender'],
    ['We are in need of female nurses required for home care.', 'gender'],
    ['Required: male driver', 'gender'],
    ['Urgently required male drivers', 'gender'],
    // Accepted false flags: a label alone on its line takes the next line as its value.
    ['Customer age:\n18 to 35', 'age'],
    ['Target age:\n18 to 35 shoppers', 'age'],
    ['Job status:\nSingle, full-time post', 'marital'],
    // Known false flags, as on main: a photo of a thing, worded as a person's would be.
    ['Upload photos to the product catalogue', 'photo'],
    ['Attach photos to inspection reports', 'photo'],
  ] as const)('B2: a demand is flagged: %s', (line, kind) => {
    expect(protectedTraits(line)).toEqual([kind]);
  });

  it('B2: a terse profile list is read as one: "Male, 25-35 years"', () => {
    expect(protectedTraits('Male, 25-35 years')).toEqual(['gender', 'age']);
  });

  // B3: ordinary work that names a trait word.
  it.each([
    'Hire UAE nationals',
    'Manage payroll for UK nationals',
    'Process visas for Indian nationals and their families.',
    'UAE national holidays',
    'UAE national ID checks',
    'UAE national carrier experience',
    'Check UAE passports at the desk',
    "Record each passenger's nationality",
    'Capture nationality and marital status in the HRIS',
    'Must be single-threaded',
    'Should be single page apps',
    'Single, reliable source of truth',
    'Handle male connector required for RS-232',
    'Photos required for each asset inspection',
    // Review 3: "required" after a heading is the heading's word, not a demand.
    'Skills required: Ladies hairdressing',
    'Skills required:\nLadies hairdressing',
    'Experience required:\nMale grooming services',
    'Skills required:\nFemale health education',
    'Training required:\nWomen safeguarding',
    // Accepted misses, recorded in the shortcut comment.
    'Adults aged 21 to 35 may apply',
    'Young adults aged 18 to 25 wanted',
    'Residents aged 21 to 40 may apply',
    'University students aged 18 to 24',
    'Send a photo of the full body',
    // Review 2.
    'DHA licence and two years in a male surgical ward required.',
    'Teach mixed classes, aged 14 to 18.',
    'Buildings under 30 years old need a different survey.',
    "Applications for minors under 18 years need both parents' consent.",
    'Teach adults aged 18 to 65',
    '25-35 years of experience in audit',
    'GCC experience required',
  ])('B3: work is not flagged: %s', (line) => {
    expect(protectedTraits(line)).toEqual([]);
  });

  it('B3: a line that also asks for work is flagged, and not marked as holding only the request', () => {
    const mixed = 'Female accountant required, with IFRS reporting and month-end close.';
    expect(protectedLines(`${mixed} Attach a recent photo.`)).toEqual([
      { line: mixed, start: 0, end: mixed.length, asks: ['gender'], only: false },
      { line: 'Attach a recent photo.', start: mixed.length + 1, end: mixed.length + 23, asks: ['photo'], only: true },
    ]);
  });

  // S2 and S3: the title is public too; an agency client's job lists no description.
  it("listedLines reads the title and the description, and the title alone for a client's job", () => {
    expect(listedLines('Female receptionist required', 'Attach a recent photo.', false).map((l) => l.asks)).toEqual([
      ['gender'],
      ['photo'],
    ]);
    // Review 2: a client's job still lists its title.
    expect(listedLines('Female receptionist required', 'Attach a recent photo.', true).map((l) => l.asks)).toEqual([
      ['gender'],
    ]);
    expect(listedLines('Receptionist', 'Attach a recent photo.', true)).toEqual([]);
  });

  // S4: 50,000 blank lines took 6.4 s with a multi-line pattern.
  it('S4: a long or mostly blank description is read in well under a second', () => {
    const started = performance.now();
    expect(protectedLines('\n'.repeat(50_000))).toEqual([]);
    expect(
      protectedLines(
        `${'single sign-on for a male connector, '.repeat(5_000)}\n${'Male candidates only.\n'.repeat(2_000)}`,
      ),
    ).toHaveLength(1);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  // CodeQL "polynomial regular expression" on PR #2157: two open-ended whitespace runs side by side in one pattern.
  // Before the fix a run of 800 tabs or spaces took about 1 s per case and eight times longer for each doubling, so a
  // description at its 20,000 character limit would have held a request for hours.
  describe('reads the longest description in linear time', () => {
    const LIMIT = 20_000;
    const listing = { title: 'T', descriptor: 'D', competencies: [] };
    const timed = (text: string) => {
      const started = performance.now();
      protectedLines(text);
      listingFlags({ ...listing, description: text });
      return performance.now() - started;
    };
    const leads = ['age', 'aged', 'age limit', 'maximum age', 'send', 'photo', 'must be', 'gender:', 'candidates'];

    it.each(leads.flatMap((lead) => [[lead, 'tabs', '\t'] as const, [lead, 'spaces', ' '] as const]))(
      'a run of whitespace after "%s" (%s)',
      (lead, _name, space) => {
        // A short run first: the old patterns failed here in seconds, where the longest one would hang the suite.
        expect(timed(`${lead}${space.repeat(800)}x`)).toBeLessThan(500);
        // One run to the limit, then the same lead again and again with a short run after each.
        const one = `${lead}${space.repeat(LIMIT - lead.length - 1)}x`;
        const many = `${`${lead}${space.repeat(40)}`.repeat(Math.floor(LIMIT / (lead.length + 40)))}x`;
        expect(timed(one)).toBeLessThan(500);
        expect(timed(many)).toBeLessThan(500);
      },
    );

    it.each([
      ['words', 'male '],
      ['list items', 'single , '],
      ['labels alone on their lines', 'age:\n'],
      ['labels and spaces', 'age: \t\n \t'],
      ['digits', '25 '],
      ['hyphens', 'photo - '],
      ['articles', 'photo of the '],
      ['sentence ends', '. ! ? '],
      ['one character', ':'],
    ])('a description of nothing but %s', (_name, unit) => {
      expect(timed(unit.repeat(Math.floor(LIMIT / unit.length)))).toBeLessThan(500);
    });

    it('still reads a line whose words are far apart, and reports it as written', () => {
      const line = `Male\t\t candidates \n`.replace('\n', '') + '   only.';
      expect(protectedLines(`We test web apps.\n${line}`)).toEqual([
        { line, start: 18, end: 18 + line.length, asks: ['gender'], only: true },
      ]);
      expect(protectedTraits('Age  limit :\t30')).toEqual(['age']);
    });
  });
});
