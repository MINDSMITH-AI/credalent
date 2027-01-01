import { z } from 'zod';
import type { Apart } from '@/features/ranking/domain/ranking.ts';
import type { ShownProvenance } from '@/features/evidence-profile/domain/evidenceCards.ts';

// AIV-P1-049: the top-bar search over the workspace's jobs and candidates; AIV-P1-162: and evidence.

/** What the palette posts: the typed text, trimmed. It travels in the request body, never a URL, and is never logged. */
export const searchSchema = z.strictObject({ query: z.string().trim().min(1).max(100) });

/** At most this many results per group ("Jobs", "Candidates"). */
export const MAX_PER_GROUP = 5;

export type JobResult = { id: string; title: string; href: string };
/** One person, on the first of their jobs that matched: "Sara Al Qahtani · Senior AI Engineer". */
export type CandidateResult = {
  personId: string;
  name: string;
  job: string;
  href: string;
  /** What tells them from someone else of the same name, as the lists say it (AIV-P1-799). */
  apart?: Apart;
};
/**
 * One evidence item found by its words (AIV-P1-162): its source label, its own excerpt (`preview`), its provenance, whose it is
 * (null for an applicant not named yet), and the link to it on their evidence profile.
 */
export type EvidenceResult = {
  itemId: string;
  name: string | null;
  label: string;
  excerpt: string;
  provenance: ShownProvenance;
  href: string;
};
export type SearchResults = {
  jobs: JobResult[];
  candidates: CandidateResult[];
  evidence: EvidenceResult[];
  /** More jobs or people matched than are listed. */
  more?: boolean;
};

/** Lower case with accents removed, so "hessa" finds "Hessa" and "jose" finds "José". */
const folded = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('en');

export const matches = (text: string, query: string) => folded(text).includes(folded(query.trim()));

/** One typing slip apart: a letter missing, added or wrong, or two swapped. */
function oneSlip(a: string, b: string): boolean {
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  const [x, y] = [a.slice(start, a.length - end), b.slice(start, b.length - end)];
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && x[0] === y[1] && x[1] === y[0] && y.length === 2);
}

/** Letters a word needs before a slip in it is forgiven: in a shorter one it makes another word. */
const SLIP_FROM = 5;

/**
 * Every word of the query is in the title, one slip each allowed (AIV-P1-782: "machne learning"). Titles only: a near
 * name is another person's.
 */
export function nearlyMatches(title: string, query: string): boolean {
  const words = folded(title).split(/[^\p{L}\p{N}]+/u);
  const asked = folded(query).match(/[\p{L}\p{N}]+/gu) ?? [];
  return (
    asked.length > 0 &&
    asked.every((q) =>
      words.some(
        (word) =>
          word.startsWith(q) ||
          // A word still being typed is compared with as much of the title's word.
          (q.length >= SLIP_FROM && [-1, 0, 1].some((by) => oneSlip(q, word.slice(0, q.length + by)))),
      ),
    )
  );
}

type JobInput = { id: string; title: string; applicants: { personId: string; displayName: string | null }[] };

/** The matching jobs by title and people by name, at most `MAX_PER_GROUP` each, in the jobs' order. */
export function searchResults(
  query: string,
  jobs: JobInput[],
  hrefs: { job: (jobId: string) => string; person: (personId: string, jobId: string) => string },
): Omit<SearchResults, 'evidence'> {
  const candidates = new Map<string, CandidateResult>();
  for (const job of jobs)
    for (const { personId, displayName } of job.applicants)
      if (displayName && !candidates.has(personId) && matches(displayName, query))
        candidates.set(personId, { personId, name: displayName, job: job.title, href: hrefs.person(personId, job.id) });
  const exact = jobs.filter((job) => matches(job.title, query));
  const titled = exact.length > 0 ? exact : jobs.filter((job) => nearlyMatches(job.title, query));
  return {
    ...((titled.length > MAX_PER_GROUP || candidates.size > MAX_PER_GROUP) && { more: true }),
    jobs: titled.slice(0, MAX_PER_GROUP).map((job) => ({ id: job.id, title: job.title, href: hrefs.job(job.id) })),
    candidates: [...candidates.values()].slice(0, MAX_PER_GROUP),
  };
}

/** The results' links in reading order: jobs, people, then evidence. Enter in the search box opens the first. */
export const resultHrefs = ({ jobs, candidates, evidence }: SearchResults) => [
  ...jobs.map((job) => job.href),
  ...candidates.map((person) => person.href),
  ...evidence.map((item) => item.href),
];

/** At most this many characters of an excerpt reach the palette: a link's item can hold a whole page of text. */
export const PREVIEW_CHARS = 240;
export const preview = (text: string) =>
  text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS).trimEnd()}…` : text;

/**
 * Where the query's words (three letters or more, any case) occur as whole words in `text`, for the highlighter:
 * "harness" in "llm-eval-harness". None when no word occurs.
 */
export function queryMarks(text: string, query: string): { start: number; end: number }[] {
  const words = [...new Set(query.toLocaleLowerCase('en').match(/[\p{L}\p{N}]{3,}/gu) ?? [])];
  if (words.length === 0) return [];
  // Letters and digits only, so no word needs escaping.
  const word = new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  return [...text.matchAll(word)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
}

/**
 * Where the highlighter marks an Evidence result (DESIGN.md, AIV-P1-162): the query's words in its source label (at
 * `labelAt` in the shown title) and its excerpt; nothing on a claim or a point to check in interview, which stay plain,
 * and never on the candidate's name.
 */
export function evidenceMarks(
  item: Pick<EvidenceResult, 'label' | 'excerpt' | 'provenance'>,
  query: string,
  labelAt: number,
) {
  if (item.provenance === 'claim' || item.provenance === 'awaiting-defence' || labelAt < 0)
    return { title: [], excerpt: [] };
  return {
    title: queryMarks(item.label, query).map(({ start, end }) => ({ start: start + labelAt, end: end + labelAt })),
    excerpt: queryMarks(item.excerpt, query),
  };
}

export type SearchView = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  /** `idle` before anything is typed; `done` with the results of the query shown. */
  status: 'idle' | 'searching' | 'done' | 'error';
  /** The Evidence group's own state: `unavailable` when the search failed. */
  evidenceStatus: 'idle' | 'searching' | 'done' | 'unavailable';
  results: SearchResults;
  /** Enter in the search box opens the first result. */
  onKeyDown: (event: { key: string; preventDefault: () => void }) => void;
  /** A result was followed: the palette closes. */
  onChosen: () => void;
};
