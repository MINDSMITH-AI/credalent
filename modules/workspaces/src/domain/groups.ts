// Groups of people, clients and jobs (ADR-029 point 11, AIV-P2-214), and what a recruiter in a group reaches
// (AIV-P2-215). Pure: ids in, a decision out.

import type { JobResource } from './permissions.ts';

/** A group: its people, one leader among them, and an agency's clients or an in-house team's jobs. Job ids are opaque. */
export type Group = {
  id: string;
  name: string;
  /** Null only after the leader was removed from the workspace, until an admin names another. */
  leaderUserId: string | null;
  memberUserIds: string[];
  clientIds: string[];
  jobIds: string[];
};

/**
 * An admin's choice for one recruiter on one job (AIV-P2-215): "Not on it", "Can look" (reads only), "Works on it".
 * Mirrored by `recruiter_job_choice_check`.
 */
export const JOB_CHOICES = ['hidden', 'look', 'work'] as const;
export type JobChoice = (typeof JOB_CHOICES)[number];

/** The jobs a recruiter in a group reaches: their groups' jobs and clients, and the per-job choices. */
export type Reach = {
  jobIds: string[];
  clientIds: string[];
  /** "Not on it": wins over a group's job and over a client match. */
  hiddenJobIds: string[];
  /** "Can look": reads only. */
  lookJobIds: string[];
};

/**
 * What a recruiter reaches, or null for one in no group, who sees every job as before and whose per-job choices do
 * nothing (ADR-029 point 11).
 */
export function recruiterReach(
  groups: Pick<Group, 'clientIds' | 'jobIds'>[],
  choices: { jobId: string; choice: JobChoice }[],
): Reach | null {
  if (groups.length === 0) return null;
  const chosen = (choice: JobChoice) => choices.filter((c) => c.choice === choice).map((c) => c.jobId);
  return {
    jobIds: [...new Set([...groups.flatMap((g) => g.jobIds), ...chosen('work'), ...chosen('look')])],
    clientIds: [...new Set(groups.flatMap((g) => g.clientIds))],
    hiddenJobIds: chosen('hidden'),
    lookJobIds: chosen('look'),
  };
}

/** A hiring owner's or interviewer's grants as a reach: nothing hidden, nothing read-only. */
export const grantReach = (grants: { jobId: string | null; clientId: string | null }[]): Reach => ({
  jobIds: grants.flatMap((g) => g.jobId ?? []),
  clientIds: grants.flatMap((g) => g.clientId ?? []),
  hiddenJobIds: [],
  lookJobIds: [],
});

/** Whether the reach covers the job: named, or its client's, and never one marked "Not on it". */
export const reachCovers = (reach: Reach, { jobId, clientId }: JobResource): boolean =>
  !reach.hiddenJobIds.includes(jobId) &&
  (reach.jobIds.includes(jobId) || (!!clientId && reach.clientIds.includes(clientId)));

/** A group's name as stored: trimmed, 1 to 80 characters; null when it is not one. */
export const groupName = (name: string): string | null => {
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= 80 ? trimmed : null;
};
