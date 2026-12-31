// A language the product answers in is not one the person must speak (AIV-P1-781, AGENTS.md 1.5): asking for it would
// turn away people the work does not. Pure. Reads the description, not the model's answer.
//
// shortcut: English phrasings and the languages listed here. A language is dropped only when every sentence naming it
// says the product uses it ("the models answer merchants in Arabic", "Arabic NLP"); anything unclear stays for the
// recruiter to read. Ask it in the extraction prompt (with a live eval recording) when one slips through.
import { sentences } from './fair-wording.ts';

/** Languages by their English names, as one alternation; `job.ts` reads suggestions with the same list. */
export const LANGUAGE_NAMES = 'english|arabic|french|hindi|urdu|german|spanish|mandarin|tagalog|malayalam|tamil';

const PRODUCT =
  '(?:models?|products?|apps?|websites?|chat ?bots?|bots?|copilots?|software|systems?|platforms?|(?:ai|virtual|digital|voice|chat) (?:assistants?|agents?))';
const SERVES =
  '(?:answers?|responds?|repl(?:y|ies)|serves?|supports?|handles?|talks?|understands?|reads?|writes?|process(?:es)?|generates?|translates?|works?|chats?)';
// Up to the language, in the same clause; only a list of languages may cross a comma.
const PRODUCT_BEFORE = new RegExp(
  `\\b${PRODUCT}(?: (?:that|which))?(?: (?:to|must|will|can|should|also))* ${SERVES}\\b([^,;:]*(?:\\b(?:${LANGUAGE_NAMES})(?:, and |, | and | or ))*)$`,
  'i',
);
// "Our team and platform work in English." says how the people work too.
const WITH_PEOPLE =
  /\b(?:we|teams?|staff|colleagues|people|employees|engineers|managers|members|departments?|company|offices?) (?:and|or|&) (?:(?:our|the|its|their) )?$/i;
const PRODUCT_AFTER =
  /^[ -](?:NLP|NLU|OCR|language models?|speech recognition|datasets?|corpus|corpora|tokeni[sz]ers?)\b/i;
const PERSON =
  /\b(?:you|your|who|people|person|candidates?|fluent|fluency|native|speak\w*|spoken|written|verbal|proficien\w*|command|bilingual|good|strong|clear|excellent|professional|business|must|need\w*|requir\w*)\b/i;
const PERSON_AFTER =
  /^ (?:(?:is|are) )?(?:a must|required|needed|essential|mandatory|preferred|skills?|fluency|speak)/i;

function onlyTheProduct(language: string, description: string): boolean {
  const mentions = sentences(description).flatMap(({ line }) =>
    [...line.matchAll(new RegExp(`\\b${language}\\b`, 'gi'))].map((m) => {
      const after = line.slice(m.index + language.length);
      const product = PRODUCT_BEFORE.exec(line.slice(0, m.index));
      const alone = product && !WITH_PEOPLE.test(line.slice(0, product.index));
      const used = alone && !PERSON.test(product[1] ?? '') && !PERSON_AFTER.test(after);
      return used || PRODUCT_AFTER.test(after);
    }),
  );
  return mentions.length > 0 && mentions.every(Boolean);
}

/** The languages the work asks of the person: without those the description gives only to the product (F73). */
export const askedOfPerson = (languages: readonly string[], description: string): string[] =>
  languages.filter((language) => {
    const named = language.match(new RegExp(`\\b(?:${LANGUAGE_NAMES})\\b`, 'gi')) ?? [];
    return named.length !== 1 || !onlyTheProduct(String(named[0]), description);
  });
