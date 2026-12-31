// Groups (AIV-P2-216, R-Groups artboard, ADR-029 point 11). Pure: no React, no I/O (ADR-003). Only types come from the
// module packages: a value would pull the module into the page's script.
import type { Role } from '@credalent/workspaces';
import { z } from 'zod';
import { JOB_SCOPED, type Option } from './members.ts';

/** Someone who may be in a group, with how many groups they are in now. */
export type GroupPerson = Option & { role: Role; groups: number };

/** One group as its card shows it. `targets`: an agency's clients, or an in-house team's jobs. */
export type GroupCard = {
  id: string;
  name: string;
  /** Null only after the leader left the company, until an admin names another. */
  leader: Option | null;
  people: Option[];
  targets: Option[];
  /** The titles of its open jobs. */
  jobs: string[];
};

export type GroupsData = {
  groups: GroupCard[];
  /** The owner and admins make and change groups; a leader only adds people to their own. */
  manages: boolean;
  /** An agency's groups hold clients, an in-house team's hold jobs. */
  agency: boolean;
  /** Who the viewer may put in a group: any active member for an admin, recruiters and interviewers for a leader. */
  people: GroupPerson[];
  /** The clients or jobs no group holds yet. */
  free: Option[];
  /** There is no open job (or current client) at all, which is not the same as every one being held (AIV-P1-786). */
  noTargets?: boolean;
};

export const GROUP_NAME_MAX = 80;

/** Who may lead a group: the owner, an admin or a recruiter (ADR-029); the workspaces module refuses anyone else. */
export const mayLead = ({ role }: Pick<GroupPerson, 'role'>) => !JOB_SCOPED.includes(role);

/** What the group form holds. `people` are the ones who stay; new people come through "Add someone". */
export type GroupDraft = { name: string; leaderId: string; people: string[]; targets: string[] };

const ids = z.array(z.uuid()).max(200);
const name = z.string().trim().min(1).max(GROUP_NAME_MAX);
export const makeGroupSchema = z.strictObject({ name, leaderId: z.uuid(), targets: ids });
/** Only what changed since the page was read, so a colleague's change to the rest stays. */
export const changeGroupSchema = z.strictObject({
  groupId: z.uuid(),
  name: name.optional(),
  leaderId: z.uuid().optional(),
  removePeople: ids,
  addTargets: ids,
  removeTargets: ids,
});
export const groupIdSchema = z.strictObject({ groupId: z.uuid() });
export const addToGroupSchema = z.strictObject({ groupId: z.uuid(), userId: z.uuid() });
export type MakeGroupInput = z.infer<typeof makeGroupSchema>;
export type ChangeGroupInput = z.infer<typeof changeGroupSchema>;

export type GroupError = 'nameTaken' | 'taken' | 'changed' | 'failed';
export type GroupResult = { ok: true } | { ok: false; error: GroupError };

export const changesOf = (group: GroupCard, draft: GroupDraft): ChangeGroupInput => {
  const held = group.targets.map((target) => target.value);
  return {
    groupId: group.id,
    ...(draft.name.trim() !== group.name && { name: draft.name.trim() }),
    ...(draft.leaderId !== group.leader?.value && { leaderId: draft.leaderId }),
    // The new leader is never taken out by the same save.
    removePeople: group.people
      .map((person) => person.value)
      .filter((id) => id !== draft.leaderId && !draft.people.includes(id)),
    addTargets: draft.targets.filter((id) => !held.includes(id)),
    removeTargets: held.filter((id) => !draft.targets.includes(id)),
  };
};

export const changesNothing = ({ name: to, leaderId, removePeople, addTargets, removeTargets }: ChangeGroupInput) =>
  to === undefined && leaderId === undefined && removePeople.length + addTargets.length + removeTargets.length === 0;

/**
 * What joining or leaving one group does to what a person sees, said before confirming (ADR-029 point 11). `narrows`:
 * they see every job now and then only this group's work. `widens`: this is their last group, so they see every job
 * again. The owner and admins are never narrowed; hiring owners and interviewers keep the jobs they are given.
 * `ownAccess`: someone paused, whom the page cannot say more about.
 */
export type GroupEffect = 'narrows' | 'also' | 'widens' | 'less' | 'everything' | 'ownJobs' | 'ownAccess';
export const effectOf = ({ role, groups }: Pick<GroupPerson, 'role' | 'groups'>, joins: boolean): GroupEffect =>
  JOB_SCOPED.includes(role)
    ? 'ownJobs'
    : role !== 'recruiter'
      ? 'everything'
      : joins
        ? groups === 0
          ? 'narrows'
          : 'also'
        : groups <= 1
          ? 'widens'
          : 'less';

export type GroupPanel = { kind: 'new' } | { kind: 'edit' | 'add'; group: GroupCard };

/** The page's view model; `useGroupsController` builds it, `Groups` renders it. */
export type GroupsView = GroupsData & {
  panel: GroupPanel | null;
  onPanel: (panel: { kind: 'new' } | { kind: 'edit' | 'add'; groupId: string } | null) => void;
  draft: GroupDraft;
  onDraft: (change: Partial<GroupDraft>) => void;
  /** The colleague picked in "Add someone". */
  picked: string;
  onPicked: (userId: string) => void;
  /** The name or the leader is missing, shown once Save was tried. */
  missing: { name: boolean; leader: boolean };
  /** The open preview: the panel's own change, or deleting the group. */
  preview: 'save' | 'delete' | null;
  onPreview: (preview: 'save' | 'delete' | null) => void;
  /** Whose view changes, and how, in the open preview. */
  effects: { person: string; effect: GroupEffect }[];
  /** The clients or jobs the open preview adds and takes out, by name. */
  added: string[];
  removed: string[];
  /** Resolves to `false` when the server refused: the preview then says why and stays open. */
  onConfirm: () => Promise<boolean>;
  error: GroupError | null;
  done: boolean;
};
