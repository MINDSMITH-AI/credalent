import type { NewPlatformEntry } from '@credalent/audit';
import type { Tx } from '@credalent/db/client';
import type { OperatorInvitation } from '../domain/invitations.ts';
import { activeRole, isActiveOwner, MIN_OWNERS, OperatorError, teamRole, type Operator } from '../domain/operators.ts';
import { isConfiguredOwner } from '../domain/teamRules.ts';
import { operatorMay, type OperatorAction, type OperatorRole } from '../domain/permissions.ts';

/** The operator table and the platform audit write, in one transaction. */
export type OperatorStore = {
  byEmail(email: string): Promise<Operator | null>;
  all(): Promise<Operator[]>;
  /** The row, locked for the change. */
  byId(id: string): Promise<Operator | null>;
  /** Every Owner row, locked in id order, so two changes that each would leave one Owner cannot both pass. */
  lockOwners(): Promise<Operator[]>;
  /** Null when the email is already on the team. */
  insert(operator: Pick<Operator, 'email' | 'role' | 'lastDay' | 'fromConfig'>): Promise<string | null>;
  update(
    id: string,
    fields: Partial<Pick<Operator, 'userId' | 'role' | 'paused' | 'lastDay' | 'mfaAt' | 'fromConfig'>>,
  ): Promise<void>;
  remove(id: string): Promise<void>;
  /** The platform audit log, in this transaction (last statement before commit, AGENTS.md 3.6). */
  recordPlatform(entry: NewPlatformEntry): Promise<void>;
  /** The transaction itself, for what must commit with a team change: its email, a second person's agreement, a hand-over. */
  tx: Tx;
  /**
   * The person's row by identity user id, locked `for share` until commit: their role cannot change under the check.
   * `'read'` takes no lock, for a page that only shows.
   */
  byUserId(userId: string, lock?: 'read'): Promise<Operator | null>;
  /** When the row was made: the day the person joined. */
  joinedAt(id: string): Promise<Date | null>;
  /** Null when the address already holds a pending invitation (the unique index). */
  insertInvitation(
    invitation: Pick<OperatorInvitation, 'email' | 'role' | 'lastDay' | 'invitedBy' | 'createdAt' | 'expiresAt'> & {
      tokenHash: string;
    },
  ): Promise<OperatorInvitation | null>;
  /** One invitation, locked for the change, by id or by its link's hash. */
  invitation(
    by: { id: string } | { tokenHash: string } | { pendingEmail: string },
    lock?: 'read',
  ): Promise<OperatorInvitation | null>;
  /** Invitations neither accepted nor taken back, oldest first; expired ones included. */
  pendingInvitations(): Promise<OperatorInvitation[]>;
  /** Marks a pending invitation accepted or taken back. False when it was no longer pending. */
  closeInvitation(id: string, as: 'acceptedAt' | 'revokedAt', at: Date): Promise<boolean>;
  /** A new link for a pending invitation: the old hash is replaced, so the old link opens nothing. False when not pending. */
  replaceInvitationLink(id: string, link: { tokenHash: string; expiresAt: Date; invitedBy: string }): Promise<boolean>;
};

export type OperatorPorts = {
  inTransaction<T>(work: (store: OperatorStore) => Promise<T>): Promise<T>;
  /** PLATFORM_OPERATOR_EMAILS, lower-case: the first owners and the way back in. Empty: nobody is an operator. */
  configuredOwners(): ReadonlySet<string>;
  now(): Date;
  /**
   * The open work a person holds (support requests, AIV-P2-203), in the removal's transaction: moves it to `toUserId`
   * when one is named and answers how many the person held. Without it there is no work to hand over.
   */
  handOver?(tx: Tx, input: { actorId: string; fromUserId: string; toUserId: string | null }): Promise<number>;
};

/**
 * Runs on the locked row before a change is written, in its transaction: the team rules for the person who acts, and
 * what must commit with the change. Throws to refuse it.
 */
export type Allowed = (target: Operator) => Promise<void>;

/** The operator's id comes from the session, never the form. */
export type AddOperatorInput = { actorId: string; email: string; role: OperatorRole; lastDay: string | null };
export type ChangeOperatorInput = {
  actorId: string;
  operatorId: string;
  role?: OperatorRole;
  paused?: boolean;
  lastDay?: string | null;
};
export type RemoveOperatorInput = { actorId: string; operatorId: string };

/**
 * One person as the team list shows them (AIV-P2-201). `id` is their row's id, or their email while a configured Owner
 * has not signed in yet. `configured`: named in PLATFORM_OPERATOR_EMAILS, so always an Owner and never changed here.
 */
export type TeamMember = Omit<Operator, 'fromConfig'> & { configured: boolean };

// Audit values: the role, paused and the last day only, never the email (AGENTS.md 1.2). A day key holds a day or is left out.
const values = ({ role, paused, lastDay }: Pick<Operator, 'role' | 'paused' | 'lastDay'>) => ({
  operatorRole: role,
  operatorPaused: paused,
  ...(lastDay !== null && { operatorLastDay: lastDay }),
});

/** A row as the team list shows it: a configured Owner is an Owner, never paused and with no last day. */
const member = (row: Omit<Operator, 'fromConfig'>, isConfigured: boolean): TeamMember => ({
  id: row.id,
  email: row.email,
  userId: row.userId,
  role: isConfigured ? 'owner' : row.role,
  paused: !isConfigured && row.paused,
  lastDay: isConfigured ? null : row.lastDay,
  mfaAt: row.mfaAt,
  configured: isConfigured,
});

export function operatorUseCases({ inTransaction, configuredOwners, now }: OperatorPorts) {
  /**
   * The row to change, locked, once `allowed` (the team rules, with who acts) lets it be changed; a write with no actor
   * (the seed, a test) still never changes an Owner named in configuration (ADR-029 point 2). The Owner rows are locked
   * first, in one order, so two changes that each would leave one Owner wait for each other and the second sees the first.
   */
  const changeable = async (store: OperatorStore, operatorId: string, allowed?: Allowed) => {
    const ownerRows = await store.lockOwners();
    const target = await store.byId(operatorId);
    if (!target) throw new OperatorError('not_found');
    if (allowed) await allowed(target);
    else if (isConfiguredOwner(target, configuredOwners())) throw new OperatorError('configured_owner');
    /** Refuses a change that takes the target out of the active Owners when fewer than two would be left. */
    const keepTwoOwners = () => {
      const owners = new Set(configuredOwners());
      for (const row of ownerRows) if (isActiveOwner(row) && row.id !== target.id) owners.add(row.email);
      if (owners.size < MIN_OWNERS) throw new OperatorError('two_owners');
    };
    return { target, keepTwoOwners };
  };

  /** The one rule of who holds which role now; the caller has checked that the configured list is not empty. */
  const roleNow = (email: string, row: Operator | null): OperatorRole | null => {
    if (configuredOwners().has(email)) return 'owner';
    return row && teamRole(row, configuredOwners(), now());
  };

  const within = {
    async add(store: OperatorStore, { actorId, email, role, lastDay }: AddOperatorInput): Promise<string> {
      if (role === 'owner' && lastDay !== null) throw new OperatorError('owner_no_last_day');
      let id = await store.insert({ email, role, lastDay, fromConfig: false });
      if (!id) {
        // The left-over row of an Owner since taken off the configured list is theirs to be added again on.
        const old = await store.byEmail(email);
        if (!old?.fromConfig || configuredOwners().has(email)) throw new OperatorError('already_on_team');
        await store.update(old.id, { role, lastDay, paused: false, fromConfig: false });
        id = old.id;
      }
      await store.recordPlatform({
        actorId,
        action: 'operator.added',
        subject: { type: 'operator', id },
        after: values({ role, paused: false, lastDay }),
      });
      return id;
    },

    async change(
      store: OperatorStore,
      { actorId, operatorId, ...fields }: ChangeOperatorInput,
      allowed?: Allowed,
    ): Promise<void> {
      const { target: before, keepTwoOwners } = await changeable(store, operatorId, allowed);
      const after = { ...before, ...fields };
      if (after.role === before.role && after.paused === before.paused && after.lastDay === before.lastDay)
        throw new OperatorError('unchanged');
      if (after.role === 'owner' && after.lastDay !== null) throw new OperatorError('owner_no_last_day');
      if (isActiveOwner(before) && !isActiveOwner(after)) keepTwoOwners();
      await store.update(operatorId, { role: after.role, paused: after.paused, lastDay: after.lastDay });
      await store.recordPlatform({
        actorId,
        action: 'operator.changed',
        subject: { type: 'operator', id: operatorId },
        before: values(before),
        after: values(after),
      });
    },

    async remove(store: OperatorStore, { actorId, operatorId }: RemoveOperatorInput, allowed?: Allowed): Promise<void> {
      const { target: before, keepTwoOwners } = await changeable(store, operatorId, allowed);
      if (isActiveOwner(before)) keepTwoOwners();
      await store.remove(operatorId);
      await store.recordPlatform({
        actorId,
        action: 'operator.removed',
        subject: { type: 'operator', id: operatorId },
        before: values(before),
      });
    },
  };

  /**
   * Everyone on the team, oldest row first, then the configured Owners who have not signed in yet. A configured
   * Owner's row shows only while the list names them (ADR-029 point 2); nobody is on the team without a list.
   */
  const list = async (): Promise<TeamMember[]> => {
    const configured = configuredOwners();
    if (configured.size === 0) return [];
    const rows = await inTransaction((store) => store.all());
    const listed = rows.filter((row) => configured.has(row.email) || !row.fromConfig);
    const seen = new Set(listed.map((row) => row.email));
    return [
      ...listed.map((row) => member(row, configured.has(row.email))),
      ...[...configured]
        .filter((email) => !seen.has(email))
        .map((email) =>
          member({ id: email, email, userId: null, role: 'owner', paused: false, lastDay: null, mfaAt: null }, true),
        ),
    ];
  };

  return {
    list,

    async roleOf(email: string): Promise<OperatorRole | null> {
      // No list, an empty list or an invalid one: nobody is an operator, whatever the table holds (ADR-012 point 2).
      if (configuredOwners().size === 0) return null;
      if (configuredOwners().has(email)) return 'owner';
      return roleNow(email, await inTransaction((store) => store.byEmail(email)));
    },

    async emailsWhoMay(action: OperatorAction): Promise<string[]> {
      const configured = configuredOwners();
      if (configured.size === 0) return [];
      const rows = await inTransaction((store) => store.all());
      const byEmail = new Map(rows.map((row) => [row.email, row]));
      return [...new Set([...configured, ...byEmail.keys()])].filter((email) => {
        const role = roleNow(email, byEmail.get(email) ?? null);
        return role !== null && operatorMay(role, action);
      });
    },

    /** Everyone on the team whose role is in force now: `list` without who is paused or past their last day. */
    async inForce(): Promise<TeamMember[]> {
      return (await list()).filter((each) => activeRole(each, now()) !== null);
    },

    async signedIn({ email, userId, mfaAt }: { email: string; userId: string; mfaAt: Date | null }): Promise<boolean> {
      const configured = configuredOwners();
      if (configured.size === 0) return false;
      return inTransaction(async (store) => {
        let row = await store.byEmail(email);
        // A configured Owner gets a row at their first sign-in so the team list shows them. Not a change to the team
        // (configuration made them an Owner), so nothing is audited.
        if (!row && configured.has(email)) {
          await store.insert({ email, role: 'owner', lastDay: null, fromConfig: true });
          row = await store.byEmail(email);
        }
        if (!row) return false;
        await store.update(row.id, { userId, ...(mfaAt && { mfaAt }) });
        return configured.has(email) || (!row.fromConfig && activeRole(row, now()) !== null);
      });
    },

    add: (input: AddOperatorInput): Promise<string> => inTransaction((store) => within.add(store, input)),
    change: (input: ChangeOperatorInput): Promise<void> => inTransaction((store) => within.change(store, input)),
    remove: (input: RemoveOperatorInput): Promise<void> => inTransaction((store) => within.remove(store, input)),
    /** The same three writes on a transaction the caller holds (application/team.ts): one copy of each. */
    within,
  };
}
