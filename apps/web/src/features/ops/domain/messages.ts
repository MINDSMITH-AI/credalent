// The operator's messages and automatic rules (AIV-P2-190 to AIV-P2-192). Pure: no React, no I/O (ADR-003).
import {
  rolesReached,
  SECOND_PERSON_OVER,
  targetsFor,
  type AudienceRole,
  type BroadcastErrorCode,
  type BroadcastStatus,
  type ComposeInput,
  type NotificationKind,
  type RuleErrorCode,
  type RuleKey,
  type Scope,
  type Target,
} from '@credalent/notifications';

export type MessageRowView = {
  id: string;
  title: string;
  body: string;
  kind: NotificationKind;
  roles: AudienceRole[];
  scope: Scope;
  /** For a chosen list, up to three names and how many more; absent for a role that may not see workspaces. */
  companies?: { names: string[]; more: number };
  status: BroadcastStatus;
  live: boolean;
  sendAt: Date;
  expected: number;
  sent: number;
  /** Null for an audience too small to show a figure for. */
  seen: number | null;
  pressed: number | null;
};

export type MessagesView = {
  rows: MessageRowView[];
  filter: MessageFilter;
  page: number;
  total: number;
  /** `counted`: the people of the messages whose seen and pressed are summed (the small ones are left out).
   * Absent on a company's tab: the week's figures are everyone's. */
  week?: { messages: number; sent: number; counted: number; seen: number | null; pressed: number | null };
  /** A held message, on this page or another: one nobody was told yet, and one that stopped part way. */
  held: boolean;
  stopped: boolean;
};

export const MESSAGE_FILTERS = ['all', 'live', 'planned', 'sent'] as const;
export type MessageFilter = (typeof MESSAGE_FILTERS)[number];
/** `base`: the console's list, or one company's Messages tab. */
export const messagesHref = (filter: MessageFilter, page = 1, base = '/ops/notifications') => {
  const query = new URLSearchParams({ ...(filter !== 'all' && { filter }), ...(page > 1 && { page: String(page) }) });
  return `${base}${query.size ? `?${query}` : ''}`;
};
export const composeHref = (how: 'edit' | 'from', id: string) => `/ops/notifications/new?${how}=${id}`;

export type ComposeFacts = {
  /** Each role's members as numbers made up for this page, so a member of two workspaces counts once. */
  workspaces: { id: string; admin: number[]; recruiter: number[]; hiring_owner: number[] }[];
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

/** The workspaces the form's choice covers: all, the chosen ones, or those a problem hit. */
export function inScope(facts: ComposeFacts, form: ComposeForm): ComposeFacts['workspaces'] {
  if (form.scope === 'all') return facts.workspaces;
  const ids = new Set(
    form.scope === 'chosen' ? form.workspaceIds : facts.problems.find((p) => p.id === form.problemId)?.workspaceIds,
  );
  return facts.workspaces.filter((workspace) => ids.has(workspace.id));
}

/** How many people the form reaches now, each once; the server counts again and is the control. */
export function audienceCount(facts: ComposeFacts, form: ComposeForm): number {
  const roles = rolesReached(toInput(form));
  const people = new Set<number>();
  for (const workspace of inScope(facts, form))
    for (const role of roles) if (role !== 'candidate') for (const person of workspace[role]) people.add(person);
  return people.size;
}

/** The fields still empty: while there are any, nothing can be sent or tested. */
export const missingFields = (f: ComposeForm) =>
  (['title', 'body', 'button', ...(f.when === 'later' ? (['day', 'time'] as const) : [])] as const).filter(
    (field) => !f[field].trim(),
  );

/** A saved message, as the write page needs it. */
export type SavedMessage = Omit<ComposeForm, 'when' | 'day' | 'time' | 'problemId'> & {
  problemId: string | null;
  sendAt: Date;
  status: BroadcastStatus;
};

/**
 * The write page filled from a saved message: to change a planned one, or "Send again". What this operator may not
 * pick is not carried over, so their send is never refused after the words are typed; an audience they cannot name is
 * left empty rather than widened.
 */
export function formFrom(
  m: SavedMessage,
  how: 'edit' | 'from',
  can: { mayActNow: boolean; chooseWorkspaces: boolean },
): ComposeForm {
  const lostScope = m.scope === 'chosen' && !can.chooseWorkspaces;
  const roles = lostScope ? [] : m.roles.filter((r) => r !== 'candidate');
  return {
    roles,
    scope: lostScope ? 'all' : m.scope,
    problemId: m.problemId ?? '',
    workspaceIds: lostScope ? [] : m.workspaceIds,
    service: m.service,
    kind: m.kind === 'act_now' && !can.mayActNow ? 'needs_you' : m.kind,
    title: m.title,
    body: m.body,
    button: m.button,
    target: targetsFor(roles).includes(m.target) ? m.target : 'notifications',
    // A held one's time has passed: it goes now unless a new one is chosen.
    ...(how === 'edit' && m.status !== 'held'
      ? { when: 'later', ...gulfFields(m.sendAt) }
      : { when: 'now', day: '', time: '' }),
  };
}

export const needsSecondPerson = (count: number) => count > SECOND_PERSON_OVER;

export type MessageError = BroadcastErrorCode | 'invalid' | 'failed';
/** `waiting`: nothing was stored or sent; a second person was asked to agree (AIV-P2-226). */
export type MessageResult = { error?: MessageError; waiting?: true };

export type RuleRowView = { key: RuleKey; enabled: boolean; words: string | null };
export type RuleResult = { error?: RuleErrorCode | 'failed' };

export type ComposeView = {
  form: ComposeForm;
  count: number;
  missing: ReturnType<typeof missingFields>;
  busy: boolean;
  error: MessageError | null;
  /** The field a past time is said on; null unless the send was refused for one. */
  past: 'day' | 'time' | null;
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
