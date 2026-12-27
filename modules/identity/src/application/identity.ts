import {
  DISPLAY_NAME_MAX,
  IdentityError,
  methodSubject,
  normalizeEmail,
  signInKind,
  trustedEmail,
  type IdTokenIdentity,
  type Issuers,
  type User,
} from '../domain/user.ts';

/** The store a use case sees inside one transaction. `identity` tables are global, not workspace-owned. */
export type IdentityStore = {
  /** The user of the method with this issuer and any of these subjects (the current key, then the one before it). */
  findByMethod(issuer: string, subjects: string[]): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  findByIds(ids: readonly string[]): Promise<User[]>;
  findByEmail(email: string): Promise<User | null>;
  findByEmails(emails: readonly string[]): Promise<User[]>;
  /**
   * Inserts the user unless one with this email exists (a concurrent first sign-in), then returns the stored user and
   * whether this call created it.
   */
  findOrInsertByEmail(user: Omit<User, 'createdAt'>): Promise<{ user: User; created: boolean }>;
  /** Attaches the method; a method that is already attached is left as it is. */
  attachMethod(userId: string, issuer: string, subject: string): Promise<void>;
  setDisplayName(userId: string, displayName: string): Promise<void>;
  setSessionsValidAfter(userId: string, at: Date): Promise<void>;
  sessionsValidAfter(userId: string): Promise<Date | null>;
  /** One guarded update, no read first: sets the time only when none is stored or the stored one is `before` or older. */
  markActive(userId: string, at: Date, before: Date): Promise<void>;
  lastActive(ids: readonly string[]): Promise<{ id: string; at: Date }[]>;
};

/** A person's last-active time moves at most this often (AIV-P2-201). */
export const ACTIVE_EVERY_MS = 5 * 60_000;

export type Ports<Tx> = {
  inTransaction<T>(work: (store: IdentityStore) => Promise<T>): Promise<T>;
  /** The store over a transaction the caller already holds. */
  storeFor(tx: Tx): IdentityStore;
  newId(): string;
  issuers: Issuers;
  now(): Date;
};

export function identityUseCases<Tx>({ inTransaction, storeFor, newId, issuers, now }: Ports<Tx>) {
  return {
    upsertUserFromIdToken(token: IdTokenIdentity): Promise<User> {
      return inTransaction(async (store) => {
        const subject = methodSubject(token, issuers);
        // `sub` is looked up too: methods stored before the key moved to `oid` are still keyed on it.
        const known = await store.findByMethod(token.issuer, [subject, token.subject]);
        // An untrusted email never creates or joins a user, so no one can claim an address before its owner does.
        if (!known && !trustedEmail(token, issuers))
          throw new IdentityError(token.emailVerified === true ? 'email_not_confirmed' : 'unverified_email');
        const found = known
          ? { user: known, created: false }
          : await store.findOrInsertByEmail({
              id: newId(),
              email: normalizeEmail(token.email),
              displayName: token.displayName,
            });
        // A federated IdP can assert any email, so SSO only ever creates a user: it never joins one that exists.
        if (!known && !found.created && signInKind(token, issuers) === 'sso')
          throw new IdentityError('email_not_confirmed');
        const { user } = found;
        if (!known || subject !== token.subject) await store.attachMethod(user.id, token.issuer, subject);
        if (token.displayName && token.displayName !== user.displayName) {
          await store.setDisplayName(user.id, token.displayName);
          return { ...user, displayName: token.displayName };
        }
        return user;
      });
    },

    async setDisplayName(
      userId: string,
      displayName: string,
      { tx, onlyIfEmpty = false }: { tx?: Tx; onlyIfEmpty?: boolean } = {},
    ): Promise<void> {
      const name = displayName.trim();
      if (name.length === 0 || [...name].length > DISPLAY_NAME_MAX) throw new IdentityError('invalid_display_name');
      const set = async (store: IdentityStore) => {
        if (onlyIfEmpty && (await store.findById(userId))?.displayName) return;
        await store.setDisplayName(userId, name);
      };
      await (tx ? set(storeFor(tx)) : inTransaction(set));
    },

    /** Whether a user has this email (normalised). Public callers must rate-limit it: it tells whether an address has an account. */
    async emailExists(email: string): Promise<boolean> {
      return (await inTransaction((store) => store.findByEmail(normalizeEmail(email)))) !== null;
    },

    getUser(id: string, within?: { tx: Tx }): Promise<User | null> {
      return within ? storeFor(within.tx).findById(id) : inTransaction((store) => store.findById(id));
    },

    async getUsers(ids: readonly string[], within: { tx: Tx }): Promise<Map<string, User>> {
      return new Map((await storeFor(within.tx).findByIds(ids)).map((u) => [u.id, u]));
    },

    findUsersByEmails(emails: readonly string[]): Promise<User[]> {
      return inTransaction((store) => store.findByEmails(emails.map(normalizeEmail)));
    },

    revokeSessions(userId: string, within?: { tx: Tx }): Promise<void> {
      const revoke = (store: IdentityStore) => store.setSessionsValidAfter(userId, now());
      return within ? revoke(storeFor(within.tx)) : inTransaction(revoke);
    },

    sessionsValidAfter(userId: string): Promise<Date | null> {
      return inTransaction((store) => store.sessionsValidAfter(userId));
    },

    markActive(userId: string): Promise<void> {
      const at = now();
      return inTransaction((store) => store.markActive(userId, at, new Date(at.getTime() - ACTIVE_EVERY_MS)));
    },

    async lastActive(ids: readonly string[]): Promise<Map<string, Date>> {
      const rows = ids.length === 0 ? [] : await inTransaction((store) => store.lastActive(ids));
      return new Map(rows.map((row) => [row.id, row.at]));
    },
  };
}
