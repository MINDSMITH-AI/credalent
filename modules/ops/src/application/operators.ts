import type { NewPlatformEntry } from '@credalent/audit';
import { activeRole, isActiveOwner, MIN_OWNERS, OperatorError, type Operator } from '../domain/operators.ts';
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
};

export type OperatorPorts = {
  inTransaction<T>(work: (store: OperatorStore) => Promise<T>): Promise<T>;
  /** PLATFORM_OPERATOR_EMAILS, lower-case: the first owners and the way back in. Empty: nobody is an operator. */
  configuredOwners(): ReadonlySet<string>;
  now(): Date;
};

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

// Audit values: the role, paused and the last day only, never the email (AGENTS.md 1.2). A day key holds a day or is left out.
const values = ({ role, paused, lastDay }: Pick<Operator, 'role' | 'paused' | 'lastDay'>) => ({
  operatorRole: role,
  operatorPaused: paused,
  ...(lastDay !== null && { operatorLastDay: lastDay }),
});

export function operatorUseCases({ inTransaction, configuredOwners, now }: OperatorPorts) {
  /**
   * The row to change, locked; never an Owner named in configuration (ADR-029 point 2). The Owner rows are locked
   * first, in one order, so two changes that each would leave one Owner wait for each other and the second sees the first.
   */
  const changeable = async (store: OperatorStore, operatorId: string) => {
    const ownerRows = await store.lockOwners();
    const target = await store.byId(operatorId);
    if (!target) throw new OperatorError('not_found');
    if (configuredOwners().has(target.email) || target.fromConfig) throw new OperatorError('configured_owner');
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
    // A configured Owner's row gives nothing once their email has left the list (ADR-029 point 2).
    return row && !row.fromConfig ? activeRole(row, now()) : null;
  };

  return {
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

    async add({ actorId, email, role, lastDay }: AddOperatorInput): Promise<string> {
      if (role === 'owner' && lastDay !== null) throw new OperatorError('owner_no_last_day');
      return inTransaction(async (store) => {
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
      });
    },

    async change({ actorId, operatorId, ...fields }: ChangeOperatorInput): Promise<void> {
      await inTransaction(async (store) => {
        const { target: before, keepTwoOwners } = await changeable(store, operatorId);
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
      });
    },

    async remove({ actorId, operatorId }: RemoveOperatorInput): Promise<void> {
      await inTransaction(async (store) => {
        const { target: before, keepTwoOwners } = await changeable(store, operatorId);
        if (isActiveOwner(before)) keepTwoOwners();
        await store.remove(operatorId);
        await store.recordPlatform({
          actorId,
          action: 'operator.removed',
          subject: { type: 'operator', id: operatorId },
          before: values(before),
        });
      });
    },
  };
}
