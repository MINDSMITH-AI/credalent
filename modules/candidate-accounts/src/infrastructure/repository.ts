import type { Tx } from '@credalent/db/client';
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { AccountStore } from '../application/accounts.ts';
import { account, consent, dataRequest, guestApplication, linkCode, profile, workspaceLink } from './schema.ts';

/**
 * The store over an account-scoped transaction. The `account_id` filter here is the first layer; row-level security
 * on the transaction's `app.candidate_account_id` is the second (ADR-009).
 */
export function accountStore(tx: Tx): AccountStore {
  return {
    async ensureAccount(accountId, now) {
      await tx
        .insert(account)
        .values({ identityUserId: accountId, createdAt: now, updatedAt: now })
        .onConflictDoNothing();
      await tx.insert(profile).values({ accountId }).onConflictDoNothing();
    },
    async deleteAccount(accountId) {
      // Children first: their foreign keys name the account (and a link its consent).
      await tx.delete(linkCode).where(eq(linkCode.accountId, accountId));
      // SAFETY: mutation check: removed this delete -> "deleting the account removes its privacy requests, tasks, description and emails" failed
      await tx.delete(dataRequest).where(eq(dataRequest.accountId, accountId));
      await tx.delete(workspaceLink).where(eq(workspaceLink.accountId, accountId));
      await tx.delete(consent).where(eq(consent.accountId, accountId));
      await tx.delete(profile).where(eq(profile.accountId, accountId));
      await tx.delete(account).where(eq(account.identityUserId, accountId));
    },
    async getAccount(accountId) {
      const [row] = await tx
        .select({
          id: account.identityUserId,
          fullName: account.fullName,
          workType: account.workType,
          headline: profile.headline,
          location: profile.location,
          createdAt: account.createdAt,
          updatedAt: account.updatedAt,
        })
        .from(account)
        .leftJoin(profile, eq(profile.accountId, account.identityUserId))
        .where(eq(account.identityUserId, accountId));
      return row ?? null;
    },
    async setSignUp(accountId, { fullName, workType }, now) {
      const updated = await tx
        .update(account)
        .set({ fullName, workType, updatedAt: now })
        // The negation of isSignedUp (domain/account.ts), so the page, the action and this guard agree.
        .where(and(eq(account.identityUserId, accountId), or(isNull(account.fullName), isNull(account.workType))))
        .returning({ id: account.identityUserId });
      return updated.length === 1;
    },
    async insertConsent(values) {
      await tx.insert(consent).values(values);
    },
    async getConsentForUpdate(accountId, consentId) {
      const [row] = await tx
        .select()
        .from(consent)
        .where(and(eq(consent.accountId, accountId), eq(consent.id, consentId)))
        .for('update');
      return row ?? null;
    },
    async setWithdrawn(accountId, consentId, at) {
      await tx
        .update(consent)
        .set({ withdrawnAt: at })
        .where(and(eq(consent.accountId, accountId), eq(consent.id, consentId), isNull(consent.withdrawnAt)));
    },
    async insertLink(link) {
      const [inserted] = await tx.insert(workspaceLink).values(link).onConflictDoNothing().returning();
      if (inserted) return inserted;
      const [existing] = await tx
        .select()
        .from(workspaceLink)
        .where(
          and(
            eq(workspaceLink.accountId, link.accountId),
            eq(workspaceLink.consentId, link.consentId),
            eq(workspaceLink.workspaceCandidateId, link.workspaceCandidateId),
          ),
        );
      if (!existing) throw new Error('workspace link conflict but no link found');
      return existing;
    },
    listLinks(accountId) {
      return tx
        .select()
        .from(workspaceLink)
        .where(eq(workspaceLink.accountId, accountId))
        .orderBy(asc(workspaceLink.createdAt), asc(workspaceLink.id));
    },
    async insertLinkCode(row) {
      await tx.insert(linkCode).values(row);
    },
    openLinkCodesForUpdate(accountId) {
      return tx
        .select()
        .from(linkCode)
        .where(and(eq(linkCode.accountId, accountId), isNull(linkCode.usedAt)))
        .orderBy(desc(linkCode.expiresAt))
        .for('update');
    },
    async countWrongTry(accountId, ids) {
      await tx
        .update(linkCode)
        .set({ attempts: sql`${linkCode.attempts} + 1` })
        .where(and(eq(linkCode.accountId, accountId), inArray(linkCode.id, ids)));
    },
    async markLinkCodeUsed(accountId, id, at) {
      await tx
        .update(linkCode)
        .set({ usedAt: at })
        .where(and(eq(linkCode.accountId, accountId), eq(linkCode.id, id)));
    },
    takeGuestApplications(guestKey) {
      return tx.delete(guestApplication).where(eq(guestApplication.guestKey, guestKey)).returning();
    },
    listApplicationTargets(accountId) {
      return (
        tx
          .select({
            workspaceId: workspaceLink.workspaceId,
            // Never null: filtered below.
            jobId: sql<string>`${consent.jobId}`,
            workspaceCandidateId: workspaceLink.workspaceCandidateId,
            grantedAt: consent.grantedAt,
          })
          .from(consent)
          // SAFETY: by consent, never by workspace: another link there can name another person (schema.ts).
          .innerJoin(
            workspaceLink,
            and(eq(workspaceLink.accountId, consent.accountId), eq(workspaceLink.consentId, consent.id)),
          )
          .where(and(eq(consent.accountId, accountId), isNull(consent.withdrawnAt), isNotNull(consent.jobId)))
      );
    },
  };
}

// A correction's description (AIV-P5-061), under the account's row-level security.

export const saveCorrectionText = (tx: Tx, accountId: string, requestId: string, description: string) =>
  tx.insert(dataRequest).values({ id: requestId, accountId, description });

/** The description, deleted as it is read: it lives on in the workspaces' correction tasks only. */
export async function takeCorrectionText(tx: Tx, accountId: string, requestId: string): Promise<string | undefined> {
  const [row] = await tx
    .delete(dataRequest)
    .where(and(eq(dataRequest.accountId, accountId), eq(dataRequest.id, requestId)))
    .returning({ description: dataRequest.description });
  return row?.description;
}

/** Descriptions of requests that lapsed unconfirmed: a new request leaves only its own. */
export const clearCorrectionTexts = (tx: Tx, accountId: string) =>
  tx.delete(dataRequest).where(eq(dataRequest.accountId, accountId));
