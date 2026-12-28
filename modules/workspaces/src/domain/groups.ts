// Groups of people, clients and jobs (ADR-029 point 11, AIV-P2-214), and what a recruiter in a group reaches
// (AIV-P2-215). Pure: ids in, a decision out.

import { isAdmin, JOB_SCOPED_ROLES, recruits, type JobResource } from './permissions.ts';
import type { Role } from './workspace.ts';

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

/** The kinds of open work a person leaves to someone else (AIV-P2-213). */
export const WORK_KINDS = ['job', 'interview', 'evidence_request', 'support_request'] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

/**
 * Who may be given each kind of work (AIV-P2-213), for an active member with this role and reach: a job's hiring owner is
 * an owner, admin or hiring owner; an interview goes to anyone, less a recruiter whose group keeps them off the job or
 * to looking (a hiring owner or interviewer is given the job with it); an evidence request to those who send them, under
 * the same reach; a support request to any member.
 */
export function mayHold(kind: WorkKind, role: Role, reach: Reach | null, job: JobResource | null): boolean {
  if (kind === 'support_request') return true;
  if (kind === 'job') return isAdmin(role) || role === 'hiring_owner';
  if (JOB_SCOPED_ROLES.includes(role)) return kind === 'interview';
  return recruits(role) && (!reach || (!!job && reachCovers(reach, job) && !reach.lookJobIds.includes(job.jobId)));
}

/** The roles a group's leader may bring into it (AIV-P2-216): never an admin, the owner or a hiring owner. */
export const LEADER_ADDS: readonly Role[] = ['recruiter', 'interviewer'];

/** A group's name as stored: trimmed, 1 to 80 characters; null when it is not one. */
export const groupName = (name: string): string | null => {
  const trimmed = name.trim();
  return trimmed.length >= 1 && trimmed.length <= 80 ? trimmed : null;
};
