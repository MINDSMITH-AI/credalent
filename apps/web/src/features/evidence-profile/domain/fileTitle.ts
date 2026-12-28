// Words a CV's file name may use that name nobody.
const CV_WORDS = new Set(['cv', 'resume', 'résumé', 'curriculum', 'vitae']);
// Short words of Arabic and European names that a job title can hold too ("Nurse, Al Ain").
const NAME_PARTS = new Set(['al', 'el', 'bin', 'bint', 'ben', 'ibn', 'abu', 'umm', 'van', 'von', 'de', 'di', 'da']);
const wordsOf = (text: string) => text.normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/**
 * What a CV's file name says that is not about the person (AIV-P1-705): the words of the job's title and "CV", as the
 * file writes them ("QA Engineer CV"). Null when no job word is left, and the row then says "Unnamed applicant".
 * SAFETY: only words known to be safe stay, so a name, email, phone or employer is left out without being recognised.
 * shortcut: a job title that itself holds a person's name lets that name through; leave names out of job titles.
 */
export function fileTitle(fileName: string, jobTitle: string): string | null {
  const job = new Set(
    wordsOf(jobTitle)
      .map((word) => word.toLowerCase())
      .filter((word) => /\p{L}/u.test(word) && !NAME_PARTS.has(word)),
  );
  const kept = wordsOf(fileName.replace(/\.[^.]*$/, '')).filter(
    (word) => job.has(word.toLowerCase()) || CV_WORDS.has(word.toLowerCase()),
  );
  return kept.some((word) => job.has(word.toLowerCase())) ? kept.join(' ') : null;
}
