import { anyOf } from '@credalent/db/any-of';
import type { Tx } from '@credalent/db/client';
import { and, desc, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { IdentityStore } from '../application/identity.ts';
import { signInMethod, user } from './schema.ts';

const userColumns = { id: user.id, email: user.email, displayName: user.displayName, createdAt: user.createdAt };

export function identityStore(tx: Tx): IdentityStore {
  const findBy = async (where: ReturnType<typeof eq>) =>
    (await tx.select(userColumns).from(user).where(where))[0] ?? null;
  return {
    async findByMethod(issuer, subjects) {
      const [row] = await tx
        .select(userColumns)
        .from(signInMethod)
        .innerJoin(user, eq(user.id, signInMethod.userId))
        .where(and(eq(signInMethod.issuer, issuer), inArray(signInMethod.subject, subjects)))
        // The current key (first) wins over an older one.
        .orderBy(desc(sql`${signInMethod.subject} = ${subjects[0]}`));
      return row ?? null;
    },
    findById: (id) => findBy(eq(user.id, id)),
    findByIds: (ids) => tx.select(userColumns).from(user).where(anyOf(user.id, ids)),
    findByEmail: (email) => findBy(eq(user.email, email)),
    // A short list (the operators), and `anyOf` casts to uuid[].
    findByEmails: (emails) =>
      tx
        .select(userColumns)
        .from(user)
        .where(inArray(user.email, [...emails])),
    async findOrInsertByEmail(values) {
      const inserted = await tx
        .insert(user)
        .values(values)
        .onConflictDoNothing({ target: user.email })
        .returning({ id: user.id });
      const found = await findBy(eq(user.email, values.email));
      if (!found) throw new Error('identity.user insert returned no row');
      return { user: found, created: inserted.length > 0 };
    },
    async attachMethod(userId, issuer, subject) {
      await tx.insert(signInMethod).values({ userId, issuer, subject }).onConflictDoNothing();
    },
    async setDisplayName(userId, displayName) {
      await tx.update(user).set({ displayName }).where(eq(user.id, userId));
    },
    async setSessionsValidAfter(userId, at) {
      await tx.update(user).set({ sessionsValidAfter: at }).where(eq(user.id, userId));
    },
    async sessionsValidAfter(userId) {
      const [row] = await tx.select({ at: user.sessionsValidAfter }).from(user).where(eq(user.id, userId));
      return row?.at ?? null;
    },
    async markActive(userId, at, before) {
      await tx
        .update(user)
        .set({ lastActiveAt: at })
        .where(and(eq(user.id, userId), or(isNull(user.lastActiveAt), lte(user.lastActiveAt, before))));
    },
    async lastActive(ids) {
      const rows = await tx
        .select({ id: user.id, at: user.lastActiveAt })
        .from(user)
        .where(and(anyOf(user.id, ids), isNotNull(user.lastActiveAt)));
      return rows.flatMap(({ id, at }) => (at ? [{ id, at }] : []));
    },
  };
}
