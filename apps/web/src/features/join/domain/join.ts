import { filterJobs } from '@/features/jobs-list/domain/jobsList.ts';
import type { Action } from '@credalent/workspaces';

// Joining from an invitation (AIV-P2-217, R-Join). Pure: no React, no I/O (ADR-003).

/**
 * "As a <role> you can": each line (an i18n key under `join.can.lines`) with the actions it claims. join.test.ts holds
 * every claim against the workspaces module's own `authorize`, so a line cannot outlive the permission behind it.
 * Recruiters approve scoring guides and record decisions (ADR-029 point 9). `owner` is ADR-029's role: an Owner can do
 * everything an Admin can.
 */
const ADMIN_CAN = [
  { line: 'createJobs', actions: ['job.create', 'candidate.create'] },
  { line: 'people', actions: ['member.invite'] },
  { line: 'settings', actions: ['workspace.settings'] },
] as const satisfies readonly RoleLine[];

export const ROLE_CAN = {
  owner: ADMIN_CAN,
  admin: ADMIN_CAN,
  recruiter: [
    { line: 'createJobs', actions: ['job.create', 'candidate.create'] },
    // Asking a candidate for evidence is authorised as `candidate.create`, as adding a CV is (the evidence module).
    { line: 'evidence', actions: ['candidate.create', 'interview.schedule'] },
    { line: 'decide', actions: ['rubric.approve', 'decision.record'] },
  ],
  hiring_owner: [
    { line: 'approveSent', actions: ['rubric.approve'] },
    { line: 'interview', actions: ['interview.conduct', 'scorecard.submit'] },
    { line: 'notes', actions: ['candidate.note'] },
  ],
  interviewer: [
    { line: 'interviewGiven', actions: ['interview.conduct'] },
    { line: 'scorecards', actions: ['scorecard.submit'] },
    { line: 'notesGiven', actions: ['candidate.note'] },
  ],
} as const satisfies Record<string, readonly RoleLine[]>;

type RoleLine = { line: string; actions: readonly Action[] };
export type KnownRole = keyof typeof ROLE_CAN;

/** The role's lines, or null for a role this page does not know yet: it then says only that the person is a member. */
export const roleCan = (role: string): { role: KnownRole; lines: (typeof ROLE_CAN)[KnownRole] } | null =>
  Object.hasOwn(ROLE_CAN, role) ? { role: role as KnownRole, lines: ROLE_CAN[role as KnownRole] } : null;

/**
 * "Look at your N jobs": the number and the tab it opens must agree. The jobs page opens on its Open tab; a member whose
 * only jobs are still drafts (a hiring owner asked to approve a scoring guide) is sent to Drafts with that count.
 */
export const jobsStep = (jobs: Parameters<typeof filterJobs>[0]): { count: number; href: string } => {
  const open = filterJobs(jobs, 'active').length;
  return open > 0
    ? { count: open, href: '/app/jobs' }
    : { count: filterJobs(jobs, 'drafts').length, href: '/app/jobs?filter=drafts' };
};

export type FirstStep = { id: 'jobs' | 'score' | 'notify'; href: string };

/**
 * The welcome step's links, in order. Jobs opens to every role; the score explainer is the public website's; the
 * notification choices are listed only when the member may open that page (the caller asks the shell's `mayOpen`).
 */
export const firstSteps = (mayOpenNotifications: boolean, jobsHref: string = '/app/jobs'): FirstStep[] => [
  { id: 'jobs', href: jobsHref },
  { id: 'score', href: '/#why-trust-it' },
  ...(mayOpenNotifications ? [{ id: 'notify' as const, href: '/app/notifications' }] : []),
];

/** "Hana" of "Hana Nasser"; null when the only name known is an email, which is never shown as a name. */
export const firstName = (name: string | null): string | null =>
  !name || name.includes('@') ? null : (name.trim().split(/\s+/)[0] ?? null) || null;

/** The accept page of an invitation to Credalent's own operator team (AIV-P2-202): the token travels in its query string. */
export const TEAM_INVITE = '/invite/team';

/** Why joining the operator team did not happen: the link, the second step at sign-in, or a failure to try again. */
export type JoinTeamState = { error: 'invalid' | 'secondFactor' | 'failed' | null };
