import { z } from 'zod';
import { jobPageHref } from '@/features/job-header/domain/jobHeader.ts';
import type { InboxRow } from './inbox.ts';

// AIV-P1-333: "Run first pass on N", always after a preview (AGENTS.md 1.5). It assesses; it rejects, moves and contacts
// nobody.

/** The most people one confirm runs; a bigger Inbox runs its first `FIRST_PASS_MAX` (strongest first), then the rest. */
export const FIRST_PASS_MAX = 100;

export const firstPassSchema = z.strictObject({
  targets: z
    .array(z.strictObject({ candidateId: z.uuid(), jobId: z.uuid() }))
    .min(1)
    .max(FIRST_PASS_MAX)
    // Each person and job once: a repeat would be queued and audited twice.
    .refine((targets) => new Set(targets.map((t) => `${t.candidateId}:${t.jobId}`)).size === targets.length),
});

export type FirstPassResult = { ok: true } | { ok: false; error: 'invalid' | 'refused' | 'failed' };

/**
 * The people whose first pass has not run on their best-fit job (its scoring guide approved), as many as one run takes.
 * A CV that needs a look (unreadable, or its mapping failed or was refused) is a person's to read, not to run again.
 */
export const notYetAssessed = (rows: readonly InboxRow[]) =>
  rows.filter((row) => row.firstPass.status === 'pending' && !row.needsLook).slice(0, FIRST_PASS_MAX);

/** Where "Everyone has a first pass" points, or null while anyone has none (or there is nobody). */
export function everyoneDone(rows: readonly InboxRow[]): { href: string; several: boolean } | null {
  if (rows.length === 0 || rows.some((row) => row.firstPass.status !== 'done')) return null;
  const jobs = new Set(rows.map((row) => row.jobId));
  const [only] = jobs;
  return jobs.size === 1 && only
    ? { href: jobPageHref(only, 'candidates'), several: false }
    : { href: '/app/candidates', several: true };
}

/** What the first-pass controller gives the Inbox. */
export type FirstPassView = {
  /** The people "Run first pass on N" would run, in row order. */
  people: { id: string; name: string | null }[];
  /**
   * The Inbox has people, every one with a first pass: "Everyone has a first pass" links to their job's ranking, or to
   * Candidates when they are on several jobs (`several`); null otherwise.
   */
  everyoneDone: { href: string; several: boolean } | null;
  /** The preview is open: the people it lists were frozen when it opened. */
  preview: { id: string; name: string | null }[] | null;
  opened: number;
  onPreview: () => void;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
  /** How many the last confirmed run queued; null before one. */
  done: number | null;
  /** The last run was refused (someone's application changed since the preview): open it again. */
  refused: boolean;
};
