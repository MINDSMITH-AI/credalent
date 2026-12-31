// The AI reading of the candidate's own code (AIV-P1-194): what a reading may back, decided by code. Pure.
import type { CodePurpose } from '@credalent/ai';
import { LEVEL_CAP } from './mapping.ts';
import { strengthCapOf, type AuthorshipClass } from './repository.ts';
import type { Strength } from './evidence.ts';

/** The reading's own label: its evidence item's `excerptSpan`, which no file path can be (it holds spaces, no dot). */
export const CODE_READING_SPAN = 'AI reading of code';
export const CODE_READING_LIMIT = 'An AI reading of the code, not a verified result.';

export const CODE_READING_STATUSES = ['pending', 'read', 'not_enough_code', 'failed', 'budget'] as const;
export type CodeReadingStatus = (typeof CODE_READING_STATUSES)[number];

export type CodeFinding = {
  anchorLevel: 1 | 3 | 5;
  observation: string;
  path: string;
  startLine: number;
  endLine: number;
  /** The cited lines, with text aimed at the AI cut out; never a whole file (AGENTS.md 1.9). */
  excerpt: string;
};

/** One reading of one repository source for one competency of a job's rubric. */
export type CodeReading = {
  workspaceId: string;
  candidateId: string;
  jobId: string;
  competencyId: string;
  sourceId: string;
  status: CodeReadingStatus;
  commitSha: string;
  /** The level the model read, held to what its findings support (`supportedLevel`), 1 to 5; null unless `read`. The score counts `linkLevel` of it. */
  level: number | null;
  purpose: CodePurpose | null;
  language: string | null;
  findings: CodeFinding[];
  limit: string | null;
  filesRead: number;
  filesEligible: number;
  promptVersion: string | null;
  model: string | null;
  itemId: string | null;
  updatedAt: Date;
};

/**
 * An answer the same commit is not asked for again: a level, or too little in files that were read. Anything else (a
 * failure, a spent budget, files that did not come back) is tried again on the next request.
 */
export const isSettled = ({ status, filesRead }: { status: CodeReadingStatus; filesRead: number }) =>
  status === 'read' || (status === 'not_enough_code' && filesRead > 0);

/**
 * SAFETY: a reading is at most Medium (AGENTS.md 1.6): one model's opinion of files the candidate supplied, never checked
 * by a second source. Less when the authorship caps the repository lower.
 */
export const readingStrength = (authorship: Exclude<AuthorshipClass, 'unmatched'>, hasLogin: boolean): Strength =>
  strengthCapOf(authorship, hasLogin) === 'supporting' ? 'supporting' : 'medium';

export const linkLevel = (level: number, strength: Strength) => Math.min(level, LEVEL_CAP[strength]);

/**
 * SAFETY: a reading's level is never above what its findings show (AIV-P1-790, AGENTS.md 1.6): a finding at the level-5
 * anchor supports 5, at the level-3 anchor up to 4, at the level-1 anchor up to 2 (2 and 4 sit between the anchors).
 */
// shortcut: applied when a reading is stored, so one stored before keeps the model's level until its repository is
// read again at a new commit; re-read them if pilot readings from before this rule are compared with new ones.
export const supportedLevel = (level: number, findings: readonly Pick<CodeFinding, 'anchorLevel'>[]) =>
  Math.min(level, Math.max(0, ...findings.map((f) => f.anchorLevel)) + 1, 5);

/** The evidence item's text: the level and where it was read, never the code itself. */
export const readingExcerpt = (competency: string, level: number, findings: readonly CodeFinding[]) =>
  `Level ${level} of 5 on ${competency}, read from ${findings
    .map((f) => `${f.path} lines ${f.startLine}–${f.endLine}`)
    .join('; ')}`;

/** The README up to its second heading: what the repository is for, and no more. */
export const readmeFirstSection = (text: string) => {
  const [first = '', second] = text.split(/\n(?=#{1,6} )/);
  return (first.length < 80 && second ? `${first}\n${second}` : first).slice(0, 2_000);
};
