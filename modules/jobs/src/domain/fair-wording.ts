// A job description line that asks who a person is, not what they can do (AIV-P1-773, AGENTS.md 1.5): a gender, an
// age, a marital status, a nationality or a photo. Pure. A match only tells a person (the recruiter in Add a job, on
// approval and in "Edit job details", an operator in the moderation queue): nothing here rewrites the text, blocks it
// or hides anyone.
//
// How a line is read. Naming a trait is never enough ("regardless of gender, age or nationality", "record each
// passenger's nationality", "Hire UAE nationals"): a line is flagged only where a value (male, single, Emirati) stands
// in a demand. `demands` builds the same two shapes for gender, marital status and nationality:
//   lead-in or label + value     "Must be unmarried.", "Preferably female.", "The ideal candidate is a female",
//                                "Gender: Female", "Nationality: Indian"
//   value + marker               "Male candidates only", "Arab nationals preferred", "Women need not apply"
// and a bare value counts only as one item of a profile list that asks for two traits or more ("Male, 25-35 years").
// No word before a demand excuses it ("All candidates must be male."). Age and photo are `seo.ts`'s rules.
//
// shortcut: English phrasings, not a classifier; precision before reach, because a wrong warning costs trust and a
// person decides either way. Known misses: a gendered job title ("salesman", "waitress"), "young", "native Arabic
// speaker", "Bachelors only" (it also reads as a degree), "Looking for an Indian accountant", "Vacancy in a female
// team only" (after "in", "at" or "on" the value describes a place or a thing), "Not older than 35" with no "years",
// "Applicants are required to be single", a nationality not in COUNTRIES, and seo.ts's own ("Adults aged 21 to 35 may
// apply", "Young adults aged 18 to 25 wanted", "Residents aged 21 to 40 may apply", "University students aged 18 to
// 24", "Send a photo of the full body"). Known false matches: work for a group ("Run payroll for UK nationals only",
// "Customer support for female customers only", "Ladies only gym trainer"), "The list must be single.", a thing
// called male or female that is not in HARDWARE, a thing's photo worded as a person's ("Upload photos to the product
// catalogue"), and a label alone on its line with another subject's value under it ("Customer age:" then "18 to 35",
// "Target age:" then "18 to 35 shoppers", "Job status:" then "Single, full-time post"). Extend the lists as the
// moderation queue shows real cases, each with a near miss in fair-wording.test.ts.
// Every nationality is treated alike, UAE nationals included: how a lawful nationalisation preference may be stated
// is the owner's to decide, so it gets the same warning and no rule of its own.
import { COUNTRIES } from './catalogue-draft.ts';
import { ageLimitIn, asksForPhoto, oneSpaced } from './seo.ts';

export const PROTECTED_TRAITS = ['gender', 'age', 'marital', 'nationality', 'photo'] as const;
type ProtectedTrait = (typeof PROTECTED_TRAITS)[number];

const PEOPLE = String.raw`(?:candidates?|applicants?)`;
// What comes before a value: "must be", "preferably", "the ideal candidate is a".
const LEAD = String.raw`\b(?:(?:must|should|has to|have to) be (?:an? )?|preferably |${PEOPLE} (?:is|are|will be) (?:an? )?)`;
// What comes after one: "only", "preferred", "need not apply", "will be given preference".
const MARKER = String.raw`(?:only|preferred|required|wanted|needed|(?:(?:is|are) )?not welcome|need not apply|will be (?:preferred|given preference))\b`;
// The value ends the phrase: "must be single." and "single preferred", but not "should be single page apps".
const END = String.raw`(?= ?(?:[,.;)]|$|(?:and|or|only|preferred|required)\b))`;

/** The two demand shapes of one trait: its value after a lead-in or its label, and its value before a marker. */
const demands = (label: string, led: string, marked: string) => [
  new RegExp(String.raw`(?:${LEAD}|\b(?:${label})(?: (?:required|preferred))? ?[:–-] ?)(?:${led})`, 'i'),
  new RegExp(String.raw`\b(?:${marked}) ${MARKER}`, 'i'),
];
// A whole item of a comma list: "Male, 25-35 years", "aged 25 to 35, single, ...".
const item = (value: string) => new RegExp(String.raw`(?:^|[,;(]) ?${value} ?(?=[,;.)]|$)`, 'i');

// Not "men's wear", "man-hours", "women-led" or a "male connector": the word on its own, about a person.
const HARDWARE = 'connector|plug|socket|adapter|adaptor|thread|fitting|pin|header|port|jack|coupling|end|terminal';
const SEX = String.raw`(?:males?|females?|men|women|lad(?:y|ies))\b(?!['’-])(?! (?:${HARDWARE})s?\b)`;
// "Male or female", "men and women": both named together asks for neither.
const BOTH = new RegExp(String.raw`\b${SEX} ?(?:\/|or|and|&) ?${SEX}`, 'gi');
// "Two years in a male surgical ward required" describes the ward, not the applicant.
const NOT_A_PLACE = String.raw`(?<!\b(?:in|at|on) (?:an? |the |our )?)`;
const GENDER = [
  // "Candidates must be male", "Gender required: Male"; "Male sales executive required", "Women need not apply".
  ...demands('gender|sex', SEX, String.raw`${NOT_A_PLACE}${SEX}(?: [\w-]+){0,2}?`),
  // "Looking for a male accountant", "We need a female receptionist", "Hiring: lady secretary", "No females", "only
  // women", "Accountant (Male)"; "Required male drivers" at the start of a line or after "urgently" only ("Skills
  // required: Ladies hairdressing" is a heading).
  new RegExp(
    String.raw`(?:\b(?:looking for (?:an? )?|(?:need|want|seeking) an? |hiring ?: ?|(?:no|only) )|(?:^|\burgently )required ?:? )${SEX}|\( ?${SEX}(?: only)? ?\)`,
    'i',
  ),
];
const SEX_ITEM = item(SEX);

const STATUS = String.raw`(?:single|(?:un)?married)\b(?!['’-])`;
// "Must be unmarried.", "Status: Single", "Marital status: single preferred"; "Single candidates preferred".
const MARITAL = demands(String.raw`(?:marital )?status`, `${STATUS}${END}`, String.raw`${STATUS} (?:${PEOPLE}|${SEX})`);
const STATUS_ITEM = item(STATUS);

// A people, never a place on its own: "Indian only" asks for a nationality, "based in the UAE only" does not.
const DEMONYMS =
  'emirati|saudi|qatari|kuwaiti|omani|bahraini|indian|pakistani|egyptian|jordanian|lebanese|syrian|filipino|bangladeshi|sri lankan|nepali|british|american|european|african|arab|asian|western';
const ORIGIN = `${COUNTRIES}|asian|western`;
const HOLDER = String.raw`(?:nationals?|citizens?|passport holders?|${PEOPLE})`;
const NATIONALITY = [
  // "Must be an Arab national", "Must be Emirati", "Nationality: Indian"; "Arab nationals preferred", "UK passport
  // holders only", "Emiratis only".
  ...demands(
    'nationality',
    String.raw`(?:${ORIGIN}) (?:national|citizen|passport holder)\b|(?:${DEMONYMS})\b${END}`,
    String.raw`(?:${ORIGIN}) ${HOLDER}|(?:${DEMONYMS})s?`,
  ),
  // "Only Filipinos need apply".
  new RegExp(String.raw`\bonly (?:${DEMONYMS})s? (?:${HOLDER}|need|may|can)\b`, 'i'),
];

// "25-35 years" as a list item, never "25-35 years of experience".
const AGE_ITEM = item(String.raw`\d{2} ?(?:-|–|to) ?(\d{2}) ?(?:years?|yrs?)\b(?! (?:old|of)\b)`);
const itemAge = (line: string): number | null => {
  const age = Number(AGE_ITEM.exec(line)?.[1]);
  return age >= 18 && age <= 70 ? age : null;
};

/**
 * What one line asks for, in `PROTECTED_TRAITS` order, and the upper age it states (`ageLimitIn`'s, or a profile
 * list's). `line` is one sentence: the rules never look across a line break.
 */
export function traitsOf(raw: string): { asks: ProtectedTrait[]; ageLimit: number | null } {
  // One space between words, as the patterns expect (`oneSpaced`).
  const line = oneSpaced(raw).trim();
  const people = line.replace(BOTH, ' ');
  const stated = ageLimitIn(line);
  const listed = itemAge(line);
  const strong: Record<ProtectedTrait, boolean> = {
    gender: GENDER.some((pattern) => pattern.test(people)),
    age: stated !== null,
    marital: MARITAL.some((pattern) => pattern.test(line)),
    nationality: NATIONALITY.some((pattern) => pattern.test(line)),
    photo: asksForPhoto(line),
  };
  const bare: Record<ProtectedTrait, boolean> = {
    ...strong,
    gender: strong.gender || SEX_ITEM.test(people),
    age: strong.age || listed !== null,
    marital: strong.marital || STATUS_ITEM.test(line),
  };
  // A bare value is a demand only in a profile: "Male, 25-35 years", never "Single, reliable source of truth".
  const found = PROTECTED_TRAITS.filter((trait) => bare[trait]).length >= 2 ? bare : strong;
  return { asks: PROTECTED_TRAITS.filter((trait) => found[trait]), ageLimit: found.age ? (stated ?? listed) : null };
}

/** Which protected traits one line asks for; empty when none. */
export const protectedTraits = (line: string): ProtectedTrait[] => traitsOf(line).asks;

// Every word a request for a trait is made of, beside the names in ORIGIN and DEMONYMS. A flagged line with any other
// word ("accountant", "IFRS") also says something about the work.
const REQUEST_WORDS = new Set(
  `male female men women lady ladies single married unmarried candidate applicant national citizen passport holder
   only preferred required wanted needed not welcome need apply will be given preference must should has have to
   preferably is are a an the and or of we all every any no your please kindly looking for hiring want seeking
   gender sex marital status nationality age aged range between year yr old under below younger than limit
   maximum max over attach send include upload submit enclose provide add share with recent current clear size
   sized full length colour color professional personal photo photograph picture headshot selfie cv resume
   mandatory attached ${`${ORIGIN}|${DEMONYMS}`.replaceAll('|', ' ')}`.split(/\s+/),
);

/** Whether `text` is made of nothing but the words of a request: "Attach a recent photo.", "Female", "Arab nationals". */
export const onlyRequestWords = (text: string): boolean =>
  // At least one word: "24/7" quoted from a flagged line is not a request.
  /\p{L}/u.test(text) &&
  (text.toLowerCase().match(/\p{L}+/gu) ?? []).every((word) =>
    [word, word.replace(/s$/, '')].some((form) => REQUEST_WORDS.has(form)),
  );

/**
 * A description line as it is written, where it sits in the text, and what it asks for. `only`: it holds nothing but
 * the request ("Attach a recent photo."), so nothing may rest on it; a line that also names work ("Female accountant
 * required, with IFRS reporting.") is flagged all the same, and the work in it still counts.
 */
export type ProtectedLine = { line: string; start: number; end: number; asks: ProtectedTrait[]; only: boolean };

/**
 * `text` cut into sentences, each as it is written and where it starts. A sentence ends at a line break, or at a full
 * stop, "!" or "?" before a space. A label alone on its line keeps the value on the next one: "Age limit:" then "30".
 * Plain string steps, not one pattern, so the time grows with the length of the text and no faster.
 */
export function sentences(text: string): { line: string; start: number }[] {
  const found: { line: string; start: number }[] = [];
  const keep = (from: number, to: number) => {
    const raw = text.slice(from, to);
    const line = raw.trim();
    if (line) found.push({ line, start: from + raw.length - raw.trimStart().length });
  };
  const lineEnd = (from: number) => {
    const at = text.indexOf('\n', from);
    return at < 0 ? text.length : at;
  };
  for (let from = 0; from < text.length;) {
    let last = from;
    let to = lineEnd(from);
    while (to < text.length && text.slice(last, to).trimEnd().endsWith(':')) {
      const next = lineEnd(to + 1);
      if (!text.slice(to + 1, next).trim()) break;
      last = to + 1;
      to = next;
    }
    const chunk = text.slice(from, to);
    let at = 0;
    for (const stop of chunk.matchAll(/[.!?](?=\s|$)/g)) {
      keep(from + at, from + stop.index + 1);
      at = stop.index + 1;
    }
    keep(from + at, to);
    from = to + 1;
  }
  return found;
}

/** Each sentence or line of `text` that asks for a protected trait, in order; a repeated line is listed once. */
export function protectedLines(text: string): ProtectedLine[] {
  const seen = new Set<string>();
  const found: ProtectedLine[] = [];
  for (const { line, start } of sentences(text)) {
    if (seen.has(line)) continue;
    seen.add(line);
    const { asks } = traitsOf(line);
    if (asks.length) found.push({ line, start, end: start + line.length, asks, only: onlyRequestWords(line) });
  }
  return found;
}

/**
 * The lines candidates would read where the job is listed: its title and description, or its title alone for an
 * agency client's job, whose description is never listed (`toPublicListing`).
 */
export const listedLines = (title: string, description: string, forClient: boolean): ProtectedLine[] =>
  protectedLines(forClient ? title : `${title}\n${description}`);
