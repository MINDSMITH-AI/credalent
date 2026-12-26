// The operator's messages and automatic rules (AIV-P2-190 to AIV-P2-192). Pure: no React, no I/O (ADR-003).
import {
  rolesReached,
  SECOND_PERSON_OVER,
  type AudienceRole,
  type BroadcastStatus,
  type ComposeInput,
  type RuleErrorCode,
  type RuleKey,
  type Scope,
  type Target,
  type BroadcastErrorCode,
} from '@credalent/notifications';
import type { NotificationKind } from '@credalent/notifications';

export type MessageRowView = {
  id: string;
  title: string;
  body: string;
  kind: NotificationKind;
  roles: AudienceRole[];
  scope: Scope;
  status: BroadcastStatus;
  live: boolean;
  sendAt: Date;
  expected: number;
  sent: number;
  seen: number;
  pressed: number;
};

export type MessagesView = {
  rows: MessageRowView[];
  filter: MessageFilter;
  page: number;
  total: number;
  week: { messages: number; sent: number; seen: number; pressed: number };
};

export const MESSAGE_FILTERS = ['all', 'live', 'planned', 'sent'] as const;
export type MessageFilter = (typeof MESSAGE_FILTERS)[number];
export const messagesHref = (filter: MessageFilter, page = 1) => {
  const query = new URLSearchParams({ ...(filter !== 'all' && { filter }), ...(page > 1 && { page: String(page) }) });
  return `/ops/notifications${query.size ? `?${query}` : ''}`;
};
export const composeHref = (how: 'edit' | 'from', id: string) => `/ops/notifications/new?${how}=${id}`;

export type ComposeFacts = {
  workspaces: { id: string; admin: number; recruiter: number; hiring_owner: number }[];
  candidates: number;
  /** Null for a role that may not see workspaces: it cannot choose from a list. */
  names: { id: string; name: string }[] | null;
  problems: { id: string; title: string; workspaceIds: string[] }[];
  mayActNow: boolean;
  testOn: boolean;
};

export type ComposeForm = {
  roles: AudienceRole[];
  scope: Scope;
  problemId: string;
  workspaceIds: string[];
  service: boolean;
  kind: NotificationKind;
  title: string;
  body: string;
  button: string;
  target: Target;
  when: 'now' | 'later';
  day: string;
  time: string;
};

export const emptyForm: ComposeForm = {
  roles: [],
  scope: 'all',
  problemId: '',
  workspaceIds: [],
  service: false,
  kind: 'good_to_know',
  title: '',
  body: '',
  button: '',
  target: 'notifications',
  when: 'now',
  day: '',
  time: '',
};

export const toInput = (f: ComposeForm): ComposeInput => ({
  roles: f.roles,
  scope: f.scope,
  problemId: f.scope === 'problem' && f.problemId ? f.problemId : null,
  workspaceIds: f.scope === 'chosen' ? f.workspaceIds : [],
  service: f.service,
  kind: f.kind,
  title: f.title,
  body: f.body,
  button: f.button,
  target: f.target,
  at: f.when === 'later' ? { day: f.day, time: f.time } : null,
});

/** A time as the form's Gulf day and hour (UTC+4, no summer time). */
export const gulfFields = (at: Date) => {
  const iso = new Date(at.getTime() + 4 * 3_600_000).toISOString();
  return { day: iso.slice(0, 10), time: iso.slice(11, 16) };
};

/** How many people the form reaches now; the server counts again and is the control. */
export function audienceCount(facts: ComposeFacts, form: ComposeForm): number {
  const roles = rolesReached(toInput(form));
  const ids =
    form.scope === 'all'
      ? null
      : new Set(
          form.scope === 'chosen'
            ? form.workspaceIds
            : facts.problems.find((p) => p.id === form.problemId)?.workspaceIds,
        );
  let total = roles.includes('candidate') ? facts.candidates : 0;
  for (const workspace of facts.workspaces)
    if (!ids || ids.has(workspace.id)) for (const role of roles) if (role !== 'candidate') total += workspace[role];
  return total;
}

export const needsSecondPerson = (count: number) => count > SECOND_PERSON_OVER;

export type MessageError = BroadcastErrorCode | 'invalid' | 'failed';
export type MessageResult = { error?: MessageError };

export type RuleRowView = { key: RuleKey; enabled: boolean; words: string | null };
export type RuleResult = { error?: RuleErrorCode | 'failed' };

export type ComposeView = {
  form: ComposeForm;
  count: number;
  complete: boolean;
  busy: boolean;
  error: MessageError | null;
  tested: boolean;
  confirming: boolean;
  onChange: (change: Partial<ComposeForm>) => void;
  onTest: () => void;
  onReview: () => void;
  onCancel: () => void;
  onConfirm: () => Promise<unknown> | void;
};

export type MessagesActions = {
  ending: MessageRowView | null;
  error: MessageError | null;
  busy: boolean;
  onFilterChange: (filter: string) => void;
  onEnd: (row: MessageRowView) => void;
  onCancelEnd: () => void;
  onConfirmEnd: () => Promise<unknown> | void;
};

export type RulesActions = {
  editing: { row: RuleRowView; text: string } | null;
  error: NonNullable<RuleResult['error']> | null;
  busy: boolean;
  onSwitch: (row: RuleRowView, enabled: boolean) => void;
  onEdit: (row: RuleRowView, current: string) => void;
  onText: (text: string) => void;
  onClose: () => void;
  onSave: () => void;
};
