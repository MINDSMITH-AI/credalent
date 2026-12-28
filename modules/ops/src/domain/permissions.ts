// The operator role table (ADR-029 point 6), the only copy in code. Pure: no I/O. The roles page is generated from it.

export const OPERATOR_ROLES = ['owner', 'admin', 'sales', 'marketing', 'support', 'quality', 'view_only'] as const;
export type OperatorRole = (typeof OPERATOR_ROLES)[number];

/** `true`: the role may do it alone. `'second_person'`: only when a second person agrees (ADR-029 point 8). */
type Cell = true | 'second_person';
const Y = true;
const TWO = 'second_person';

/** Each operator action and the roles that may do it; a role that is not named is refused. Rows in the ADR's order. */
export const OPERATOR_PERMISSIONS = {
  'console.open': { owner: Y, admin: Y, sales: Y, marketing: Y, support: Y, quality: Y, view_only: Y },
  'workspaces.view': { owner: Y, admin: Y, sales: Y, support: Y, quality: Y, view_only: Y },
  'workspaces.set_up': { owner: Y, admin: Y, sales: Y },
  'workspaces.approve': { owner: Y, admin: Y },
  'ai_limit.change': { owner: Y, admin: Y },
  'workspaces.suspend': { owner: TWO, admin: TWO },
  'workspaces.reactivate': { owner: Y, admin: Y },
  'approval_mode.switch': { owner: Y, admin: Y },
  'listings.moderate': { owner: Y, admin: Y },
  'role_requests.answer': { owner: Y, admin: Y, sales: Y },
  'privacy.handle': { owner: Y, admin: Y },
  'events.requeue': { owner: Y, admin: Y },
  'news.write': { owner: Y, admin: Y, marketing: Y },
  'news.send_many': { owner: TWO, admin: TWO, marketing: TWO },
  'news.act_now': { owner: Y, admin: Y },
  'support.answer': { owner: Y, admin: Y, support: Y },
  'workspace.look_inside': { owner: Y, support: Y },
  'master_data.view': { owner: Y, admin: Y, quality: Y, view_only: Y },
  'master_data.edit': { owner: Y, quality: Y },
  'master_data.publish': { owner: TWO, quality: TWO },
  'quality.view': { owner: Y, admin: Y, quality: Y, view_only: Y },
  'quality.run': { owner: Y, admin: Y, quality: Y },
  'team.manage': { owner: Y, admin: Y },
  'team.owner': { owner: TWO },
  'audit.read': { owner: Y, admin: Y, quality: Y, view_only: Y },
  'plans.manage': { owner: Y },
  'subscription.change': { owner: Y },
  'places.give': { owner: Y, admin: TWO },
  'trial.extend': { owner: Y },
  'company.people_view': { owner: Y, admin: Y, sales: Y, support: Y },
  'company.people': { owner: Y, admin: Y, support: Y },
  'company.owner': { owner: TWO },
  'business.view': { owner: Y, admin: Y, sales: Y, marketing: Y, view_only: Y },
  'business.money': { owner: Y },
} as const satisfies Record<string, Partial<Record<OperatorRole, Cell>>>;

export type OperatorAction = keyof typeof OPERATOR_PERMISSIONS;
export const OPERATOR_ACTIONS = Object.keys(OPERATOR_PERMISSIONS) as OperatorAction[];

const cell = (role: OperatorRole, action: OperatorAction): Cell | undefined =>
  (OPERATOR_PERMISSIONS[action] as Partial<Record<OperatorRole, Cell>>)[role];

/** Whether the role may do the action at all, alone or with a second person's OK. */
export const operatorMay = (role: OperatorRole, action: OperatorAction): boolean => cell(role, action) !== undefined;

/** Whether this role needs a second person to agree before the action is applied. */
export const needsSecondPerson = (role: OperatorRole, action: OperatorAction): boolean =>
  cell(role, action) === 'second_person';
