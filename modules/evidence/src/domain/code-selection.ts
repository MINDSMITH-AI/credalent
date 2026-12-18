import { createHash } from 'node:crypto';
import { canonicalize, MAX_FILE_BYTES, type SkillSignal, targetSkills } from './skill-signals/classify.ts';

// AIV-P1-193: which of the candidate's own files are read, by one deterministic rule, so the same repository at the same
// commit always yields the same files and two candidates are never read differently by chance.

const FILES_PER_COMPETENCY = 4;
export const FILES_PER_REPOSITORY = 12;
export const BYTES_PER_REPOSITORY = 256 * 1024;
// shortcut: who wrote a file is judged from the newest 100 commits' changed paths only (one GitHub call each), so a
// file last touched before them is not eligible; raise it, or page the file history, if pilot repositories are older.
export const AUTHORSHIP_COMMITS = 100;

/** What a read recorded: the commit the files were read at and, per competency, the paths read and those skipped. */
export type CodeSelection = {
  commitSha: string;
  competencies: { competencyId: string; read: string[]; skipped: number }[];
};

/** Each competency with the skills it names or implies; one that asks for none can have no file credited, so is left out. */
export const askedSkills = (competencies: readonly { id: string; name: string; evidenceExpected: string }[]) =>
  competencies
    .map((c) => ({ competencyId: c.id, skills: targetSkills([c]).map((t) => t.skill) }))
    .filter((c) => c.skills.length > 0);

/**
 * The files the candidate wrote most of: more than half of the inspected commits that touched each are theirs. A tie
 * is not a majority.
 */
export function ownFiles(commits: readonly { mine: boolean; paths: readonly string[] }[]): Set<string> {
  const lead = new Map<string, number>();
  for (const { mine, paths } of commits)
    for (const path of new Set(paths)) lead.set(path, (lead.get(path) ?? 0) + (mine ? 1 : -1));
  return new Set([...lead].filter(([, n]) => n > 0).map(([path]) => path));
}

const seed = (commitSha: string, path: string) => createHash('sha256').update(`${commitSha}:${path}`).digest('hex');

/**
 * The files to read at `commitSha` for one job's competencies, in the order given: of the files `credits` gives a skill the
 * competency asks for and the candidate wrote (`own`), the first 4 by sha256(commit + ":" + path), within 12 files and
 * 256 KB per repository. A file over 64 KB is skipped, never truncated; one already read for an earlier competency
 * counts again at no cost. A file of unknown size counts as 64 KB.
 */
export function selectCode(
  commitSha: string,
  listing: readonly { path: string; size?: number | undefined }[],
  credits: readonly SkillSignal[],
  own: ReadonlySet<string>,
  competencies: readonly { competencyId: string; skills: readonly string[] }[],
): CodeSelection {
  const sizes = new Map(listing.map((e) => [e.path, e.size ?? MAX_FILE_BYTES]));
  const taken = new Set<string>();
  let bytes = 0;
  return {
    commitSha,
    competencies: competencies.map(({ competencyId, skills }) => {
      const wanted = new Set(skills.map(canonicalize));
      const eligible = [...new Set(credits.filter((s) => wanted.has(s.skill) && own.has(s.path)).map((s) => s.path))]
        .map((path) => ({ path, key: seed(commitSha, path) }))
        .toSorted((a, b) => (a.key < b.key ? -1 : 1));
      const read: string[] = [];
      for (const { path } of eligible) {
        if (read.length === FILES_PER_COMPETENCY) break;
        const size = sizes.get(path) ?? MAX_FILE_BYTES;
        if (!taken.has(path)) {
          if (size > MAX_FILE_BYTES || taken.size === FILES_PER_REPOSITORY || bytes + size > BYTES_PER_REPOSITORY)
            continue;
          taken.add(path);
          bytes += size;
        }
        read.push(path);
      }
      return { competencyId, read, skipped: eligible.length - read.length };
    }),
  };
}
