/**
 * The one initials rule (AIV-P1-519): the first letter of the first word and of the last, upper-cased
 * ("Sara Al Qahtani" is "SQ"); one word gives one letter; a blank name gives none.
 */
export function initials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const ends = words.length > 1 ? [words[0], words.at(-1)] : words;
  // By code point, so a letter outside the basic plane is never cut in half.
  return ends.map((word) => [...(word ?? '')][0]?.toUpperCase()).join('');
}
