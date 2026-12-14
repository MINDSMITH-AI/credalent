// Reads the benchmark set and renders each job's ranking sheet. Candidates are always in name (folder) order, so the
// order says nothing about them.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';

export const JOBS_DIR = resolve(import.meta.dirname, '../jobs');

export type Job = {
  title: string;
  team: string;
  location: string;
  repository: boolean;
  description: string;
  successStatement: string;
  competencies: { name: string; evidence: string; weight: number; level: number; type: string }[];
};

export const read = (...path: string[]) => readFileSync(join(...path), 'utf8');
export const list = (...path: string[]) => readdirSync(join(...path)).toSorted();
export const jobOf = (dir: string): Job => parse(read(dir, 'job.yaml'));

/** Every file under a directory, as paths relative to it. */
export const files = (dir: string): string[] =>
  list(dir).flatMap((name) =>
    statSync(join(dir, name)).isDirectory() ? files(join(dir, name)).map((f) => `${name}/${f}`) : [name],
  );

/** Pushes a document's headings below the candidate's own heading and drops the layout markers. */
const nest = (markdown: string) =>
  markdown
    .split('\n')
    // A layout marker or comment is always one whole line here.
    .filter((line) => !line.startsWith('<!--'))
    .join('\n')
    .replace(/^(#+) /gm, '##$1 ')
    .trim();

function candidate(dir: string, slug: string): string {
  const at = join(dir, 'candidates', slug);
  const parts = [`## ${slug}`, `[CV as PDF](candidates/${slug}/cv.pdf)`, '### CV', nest(read(at, 'cv.md'))];
  for (const doc of list(at, 'documents')) parts.push(`### Document: ${doc}`, nest(read(at, 'documents', doc)));
  if (existsSync(join(at, 'repo'))) {
    for (const file of files(join(at, 'repo')))
      parts.push(`### Repository: ${file}`, '````', read(at, 'repo', file).trim(), '````');
  }
  parts.push('### Round 1 interview', nest(read(at, 'transcript.md').replace(/^# .*\n/, '')).replace(/\n/g, '\n\n'));
  return parts.join('\n\n');
}

export function renderSheet(dir: string): string {
  const job = jobOf(dir);
  const slugs = list(dir, 'candidates');
  return (
    [
      `# Ranking sheet: ${job.title}`,
      'Rank every candidate (1 is the one you would put first), mark your top 3 and give one line of reason for each. Do this before you look at any result from Credalent. Candidates are listed by name.',
      `## The job\n\n${job.team}, ${job.location}\n\n${job.description.trim()}\n\nSuccess: ${job.successStatement}`,
      [
        '| Competency | Evidence that counts | Weight | Level (1-5) | Type |',
        '| --- | --- | --- | --- | --- |',
        ...job.competencies.map((c) => `| ${c.name} | ${c.evidence} | ${c.weight}% | ${c.level} | ${c.type} |`),
      ].join('\n'),
      [
        '| Candidate | Rank | Top 3 | One-line reason |',
        '| --- | --- | --- | --- |',
        ...slugs.map((s) => `| ${s} | | | |`),
      ].join('\n'),
      ...slugs.map((s) => candidate(dir, s)),
    ].join('\n\n') + '\n'
  );
}
