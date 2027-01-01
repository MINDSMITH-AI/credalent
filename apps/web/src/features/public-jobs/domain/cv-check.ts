// Only return words from the public requirements. CV text must never travel with an application.
const words = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+(?:\+\+|#)?/gu) ?? [];
const common = new Set([
  'a',
  'an',
  'in',
  'of',
  'on',
  'the',
  'for',
  'and',
  'with',
  'to',
  'or',
  'use',
  'using',
  'at',
  'from',
  'by',
  'how',
  'work',
  // Words any CV holds: none of them shows the skill on its own (AIV-P1-802).
  'experience',
  'experienced',
  'knowledge',
  'skill',
  'skills',
  'ability',
  'strong',
  'good',
  'understanding',
  'working',
  'system',
  'systems',
  'text',
  'set',
  'sets',
]);

export function checkWording(text: string, skills: readonly { name: string }[]) {
  const vocabulary = new Set(words(text));
  return skills.map(({ name }) => {
    const terms = [...new Set(words(name).filter((word) => !common.has(word)))];
    return terms.filter((word) => vocabulary.has(word));
  });
}
