import type { Tx } from '@credalent/db';
import {
  CandidateAccountError,
  checkLinkConsent,
  checkNewConsent,
  signUpName,
  withdrawalAt,
  type Account,
  type ApplicationTarget,
  type Consent,
  type ConsentPurpose,
  type GuestApplication,
  type LinkReason,
  type SignUpInput,
  type WorkspaceLink,
} from '../domain/account.ts';
import { LINK_CODE_TTL_MS, linkCodeHash, redeemable, type LinkCodeState } from '../domain/linkCode.ts';

/** One candidate's request: the account-scoped transaction and its account id, never from client input. */
export type CandidateAccountContext = { accountId: string; tx: Tx };

/** The store over one account-scoped transaction. Every method filters by `accountId`. */
export type AccountStore = {
  /** Creates the account (and its empty profile) unless it exists. */
  ensureAccount(accountId: string, now: Date): Promise<void>;
  getAccount(accountId: string): Promise<Account | null>;
  /** Deletes the account with its profile, consents, links and link codes. */
  deleteAccount(accountId: string): Promise<void>;
  /** Sets full name and work type unless the account is signed up, in one statement; false when it was. */
  setSignUp(accountId: string, input: SignUpInput, now: Date): Promise<boolean>;
  insertConsent(consent: Consent): Promise<void>;
  /** The consent, locked for update so a link and a withdrawal of it never interleave; null when not this account's. */
  getConsentForUpdate(accountId: string, consentId: string): Promise<Consent | null>;
  setWithdrawn(accountId: string, consentId: string, at: Date): Promise<void>;
  /** Inserts the link; the existing one when the account is already linked to that candidate by that consent. */
  insertLink(link: WorkspaceLink): Promise<WorkspaceLink>;
  listLinks(accountId: string): Promise<WorkspaceLink[]>;
  listApplicationTargets(accountId: string): Promise<ApplicationTarget[]>;
  /** Deletes and returns the guest's applications in one statement, so two sign-ins never link one twice. */
  takeGuestApplications(guestKey: string): Promise<GuestApplication[]>;
  insertLinkCode(row: LinkCodeRow): Promise<void>;
  /** The account's unused link codes, locked for update, so two tries never both count or both link. */
  openLinkCodesForUpdate(accountId: string): Promise<LinkCodeRow[]>;
  /** One more wrong try on each of the codes. */
  countWrongTry(accountId: string, ids: string[]): Promise<void>;
  markLinkCodeUsed(accountId: string, id: string, at: Date): Promise<void>;
};

/** The answered request a link code waits to link (AIV-P1-409); `sentAt` is when the request was sent. */
export type LinkTarget = { workspaceId: string; workspaceCandidateId: string; jobId: string; sentAt: Date };
export type LinkCodeRow = LinkTarget & { id: string; accountId: string } & LinkCodeState;

export type Ports = {
  storeFor(tx: Tx): AccountStore;
  /** Runs `work` in a transaction scoped to the account (`withCandidateAccount`). */
  inAccount<T>(accountId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  /** Runs `work` in `tx` scoped to `accountId`, then puts the transaction's own scope back. */
  scopedIn<T>(tx: Tx, accountId: string, work: (tx: Tx) => Promise<T>): Promise<T>;
  /** Where a guest's applications wait: an id derived from the email, never an account's. */
  guestKey(email: string): string;
  /** Writes `ConsentWithdrawn.v1` to the outbox in `tx`, so it commits only with the withdrawal (AIV-P0-014). */
  publishConsentWithdrawn(
    tx: Tx,
    consent: { id: string; workspaceId: string; jobId: string },
    withdrawnAt: Date,
  ): Promise<void>;
  newId(): string;
  /** Six random digits, from a cryptographic source. */
  newCode(): string;
  now(): Date;
};

/** What the candidate agreed to. Its caller (a server action) validates the shape with zod (AGENTS.md 3.7). */
export type RecordConsentInput = {
  purpose: ConsentPurpose;
  workspaceId: string | null;
  jobId: string | null;
  textVersion: string;
};

export type LinkToWorkspaceInput = {
  consentId: string;
  workspaceId: string;
  workspaceCandidateId: string;
  reason: LinkReason;
};

export function accountsUseCases(ports: Ports) {
  const { storeFor, inAccount, scopedIn, guestKey, publishConsentWithdrawn, newId, newCode, now } = ports;
  async function getMyAccount(ctx: CandidateAccountContext): Promise<Account> {
    const account = await storeFor(ctx.tx).getAccount(ctx.accountId);
    if (!account) throw new Error('candidate account missing inside withAccount');
    return account;
  }

  return {
    /** `identityUserId` comes from the server-side candidate session only; it is also the account id. */
    withAccount<T>(identityUserId: string, work: (ctx: CandidateAccountContext) => Promise<T>): Promise<T> {
      return inAccount(identityUserId, async (tx) => {
        await storeFor(tx).ensureAccount(identityUserId, now());
        return work({ accountId: identityUserId, tx });
      });
    },

    getMyAccount,

    async signUp(ctx: CandidateAccountContext, input: SignUpInput): Promise<Account> {
      const fullName = signUpName(input.fullName);
      if (!(await storeFor(ctx.tx).setSignUp(ctx.accountId, { ...input, fullName }, now())))
        throw new CandidateAccountError('already_signed_up');
      return getMyAccount(ctx);
    },

    // shortcut: the caller checks the job is published in that workspace (public jobs read model); this module cannot
    // read jobs. AIV-P3-008 (apply) does it before calling.
    async recordConsent(ctx: CandidateAccountContext, input: RecordConsentInput): Promise<Consent> {
      checkNewConsent(input);
      const consent: Consent = {
        id: newId(),
        accountId: ctx.accountId,
        ...input,
        textVersion: input.textVersion.trim(),
        grantedAt: now(),
        withdrawnAt: null,
      };
      await storeFor(ctx.tx).insertConsent(consent);
      return consent;
    },

    async withdrawConsent(ctx: CandidateAccountContext, consentId: string): Promise<Consent> {
      const store = storeFor(ctx.tx);
      const consent = await store.getConsentForUpdate(ctx.accountId, consentId);
      if (!consent) throw new CandidateAccountError('consent_not_found');
      const withdrawnAt = withdrawalAt(consent, now());
      await store.setWithdrawn(ctx.accountId, consentId, withdrawnAt);
      // A consent with no workspace (a CV check) reaches none, so there is nobody to tell.
      if (consent.workspaceId && consent.jobId)
        await publishConsentWithdrawn(
          ctx.tx,
          { id: consent.id, workspaceId: consent.workspaceId, jobId: consent.jobId },
          withdrawnAt,
        );
      return { ...consent, withdrawnAt };
    },

    async linkToWorkspace(ctx: CandidateAccountContext, input: LinkToWorkspaceInput): Promise<WorkspaceLink> {
      const store = storeFor(ctx.tx);
      checkLinkConsent(
        await store.getConsentForUpdate(ctx.accountId, input.consentId),
        input.workspaceId,
        input.reason,
      );
      return store.insertLink({ id: newId(), accountId: ctx.accountId, ...input, createdAt: now() });
    },

    async linkGuestApplications(ctx: CandidateAccountContext, verifiedEmail: string) {
      const key = guestKey(verifiedEmail);
      const waiting = await scopedIn(ctx.tx, key, (tx) => storeFor(tx).takeGuestApplications(key));
      const store = storeFor(ctx.tx);
      const { accountId } = ctx;
      for (const { workspaceId, workspaceCandidateId, jobId, grantedAt, textVersion } of waiting) {
        const consentId = newId();
        await store.insertConsent({
          id: consentId,
          accountId,
          purpose: 'apply_to_job',
          workspaceId,
          jobId,
          grantedAt,
          textVersion,
          withdrawnAt: null,
        });
        await store.insertLink({
          id: newId(),
          accountId,
          workspaceId,
          workspaceCandidateId,
          reason: 'applied',
          consentId,
          createdAt: now(),
        });
      }
      return waiting.map(({ workspaceId, workspaceCandidateId }) => ({ workspaceId, workspaceCandidateId }));
    },

    listMyApplicationTargets(ctx: CandidateAccountContext): Promise<ApplicationTarget[]> {
      return storeFor(ctx.tx).listApplicationTargets(ctx.accountId);
    },

    async issueLinkCode(ctx: CandidateAccountContext, target: LinkTarget): Promise<{ id: string; code: string }> {
      const id = newId();
      const code = newCode();
      await storeFor(ctx.tx).insertLinkCode({
        id,
        accountId: ctx.accountId,
        ...target,
        codeHash: linkCodeHash(ctx.accountId, code),
        expiresAt: new Date(now().getTime() + LINK_CODE_TTL_MS),
        attempts: 0,
        usedAt: null,
      });
      return { id, code };
    },

    async checkLinkCode(
      ctx: CandidateAccountContext,
      code: string,
    ): Promise<{ workspaceId: string } | 'wrong' | 'expired'> {
      const store = storeFor(ctx.tx);
      const hash = linkCodeHash(ctx.accountId, code);
      const open = await store.openLinkCodesForUpdate(ctx.accountId);
      const match = open.find((row) => row.codeHash === hash);
      if (match) return redeemable(match, hash, now()) === 'ok' ? { workspaceId: match.workspaceId } : 'expired';
      // A wrong code counts against every live code of the account, so guessing across them gains nothing.
      const live = open.filter((row) => redeemable(row, hash, now()) === 'wrong');
      if (live.length === 0) return 'expired';
      await store.countWrongTry(
        ctx.accountId,
        live.map((row) => row.id),
      );
      return 'wrong';
    },

    async useLinkCode(ctx: CandidateAccountContext, code: string, workspaceId: string): Promise<LinkTarget | null> {
      const store = storeFor(ctx.tx);
      const hash = linkCodeHash(ctx.accountId, code);
      const row = (await store.openLinkCodesForUpdate(ctx.accountId)).find(
        (r) => r.codeHash === hash && r.workspaceId === workspaceId,
      );
      if (!row || redeemable(row, hash, now()) !== 'ok') return null;
      await store.markLinkCodeUsed(ctx.accountId, row.id, now());
      return { workspaceId, workspaceCandidateId: row.workspaceCandidateId, jobId: row.jobId, sentAt: row.sentAt };
    },

    async eraseMyAccount(ctx: CandidateAccountContext): Promise<void> {
      await storeFor(ctx.tx).deleteAccount(ctx.accountId);
    },

    /** Every workspace this account reached, oldest first: what erasure (AIV-P3-014) propagates to. */
    listMyWorkspaceLinks(ctx: CandidateAccountContext): Promise<WorkspaceLink[]> {
      return storeFor(ctx.tx).listLinks(ctx.accountId);
    },
  };
}
