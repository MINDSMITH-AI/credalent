import { initials as personInitials } from '@credalent/ui/initials';
import type { Role, WorkspaceStatus } from '@credalent/workspaces';
import type { Capability } from './navigation.ts';

export type Member = {
  name: string;
  initials: string;
  capabilities: readonly Capability[];
  workspace: { id: string; name: string; synthetic: boolean; status: WorkspaceStatus };
  /** The server sets it for a workspace admin only (AIV-P5-057): a notice, never a lock. */
  trialEnded?: boolean;
};

/** One workspace in the top bar's switcher (AIV-P1-055); `current` marks the one open. */
export type SwitcherOption = { id: string; name: string; role: Role; current: boolean };

/** The switcher's options, or null with fewer than two workspaces: the top bar then shows only the name. */
export const switcherOptions = (
  currentId: string,
  mine: readonly { id: string; name: string; role: Role }[],
): SwitcherOption[] | null =>
  mine.length > 1 ? mine.map(({ id, name, role }) => ({ id, name, role, current: id === currentId })) : null;

/**
 * The shell's view of a member. Everyone opens the desk and the jobs they are granted; only admins and recruiters get
 * the other recruiter screens. The server still authorises every action (job.view and the job grants decide).
 */
export function shellMember({
  name,
  role,
  workspaceId,
  workspaceName,
  synthetic,
  status,
  trialEnded,
}: {
  name: string;
  role: Role;
  workspaceId: string;
  workspaceName: string;
  synthetic: boolean;
  status: WorkspaceStatus;
  trialEnded?: boolean;
}): Member {
  // The owner, admins and recruiters: everyone but the two job-scoped roles. Written here and not with the module's
  // `recruits`: this file is in the browser bundle of every page (the theme switch), and a value imported from
  // `@credalent/workspaces` brings the whole module with it (about 32 kB on the candidate site).
  const recruiting = role !== 'hiring_owner' && role !== 'interviewer';
  const capabilities: Capability[] = recruiting ? ['member', 'recruiter'] : ['member'];
  // The owner and admins (the module's `isAdmin`, written here for the same reason): "Team" is in their sidebar.
  if (role === 'owner' || role === 'admin') capabilities.push('admin');
  return {
    name,
    initials: personInitials(name),
    capabilities,
    workspace: { id: workspaceId, name: workspaceName, synthetic, status },
    ...(trialEnded && { trialEnded }),
  };
}

export type Theme = 'light' | 'dark';
/** The person's choice: "system" has no cookie and follows prefers-color-scheme (AIV-P1-355). */
export type ThemeChoice = Theme | 'system';
export const themeChoices = ['system', 'light', 'dark'] as const satisfies readonly ThemeChoice[];
export const themeCookie = 'theme';
/** Set only while the person has hidden the assistant strip (AIV-P1-530): a flag, no personal data. */
export const agentHiddenCookie = 'cr_agent_banner';
/** Anything but "light" or "dark" is system, so a tampered cookie cannot put another value into data-theme. */
export const parseTheme = (value: unknown): ThemeChoice => (value === 'dark' || value === 'light' ? value : 'system');

/**
 * A company tile's initials, the first two words ("Gulf Talent Partners" -> "GT"), as the emails it sends draw them
 * (notifications' render.ts). A person's initials are `@credalent/ui`'s (AIV-P1-519).
 */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('');
