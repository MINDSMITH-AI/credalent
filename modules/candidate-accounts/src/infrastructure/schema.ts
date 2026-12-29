import { accountOutboxTable } from '@credalent/db/outbox';
import { candidateAccountPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { CONSENT_PURPOSES, LINK_REASONS } from '../domain/account.ts';

export const candidateAccounts = pgSchema('candidate_accounts');

// No workspace_id: the account belongs to the person (ADR-009). Full name is personal data: never log a row.
export const account = candidateAccounts
  .table(
    'account',
    {
      // The identity user's id (opaque, from @credalent/identity): one account per identity user.
      identityUserId: uuid('identity_user_id').primaryKey(),
      fullName: text('full_name'),
      workType: text('work_type'),
      // From the injected clock (AGENTS.md 3.9).
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      // A job type key of the jobs catalogue, by format (ADR-013 points 5 and 7); the application checks the catalogue.
      check(
        'account_work_type_key_check',
        sql`${t.workType} ~ '^[a-z][a-z0-9_]{2,47}$' and ${t.workType} not in ('none', 'several', 'other')`,
      ),
      candidateAccountPolicy('account_owner_isolation', t.identityUserId),
    ],
  )
  .enableRLS();

// Headline and location are personal data.
export const profile = candidateAccounts
  .table(
    'profile',
    {
      accountId: uuid('account_id')
        .primaryKey()
        .references(() => account.identityUserId),
      headline: text(),
      location: text(),
    },
    (t) => [candidateAccountPolicy('profile_owner_isolation', t.accountId)],
  )
  .enableRLS();

export const consent = candidateAccounts
  .table(
    'consent',
    {
      id: uuid().primaryKey(),
      accountId: uuid('account_id')
        .notNull()
        .references(() => account.identityUserId),
      purpose: text({ enum: CONSENT_PURPOSES }).notNull(),
      // Opaque ids from workspaces and jobs; no foreign key across modules (ADR-004).
      workspaceId: uuid('workspace_id'),
      jobId: uuid('job_id'),
      grantedAt: timestamp('granted_at', { withTimezone: true }).notNull(),
      textVersion: text('text_version').notNull(),
      withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    },
    (t) => [
      unique('consent_account_id_key').on(t.accountId, t.id),
      index('consent_account_granted_idx').on(t.accountId, t.grantedAt),
      // Must list exactly CONSENT_PURPOSES (domain/account.ts); changing it needs a new migration.
      check('consent_purpose_check', sql`${t.purpose} in ('apply_to_job', 'answer_evidence_request', 'cv_check')`),
      check('consent_text_version_check', sql`btrim(${t.textVersion}) <> ''`),
      // The domain's checkNewConsent rule: a workspace and job exactly when the consent reaches a workspace.
      check(
        'consent_target_check',
        sql`case when ${t.purpose} = 'cv_check' then ${t.workspaceId} is null and ${t.jobId} is null else ${t.workspaceId} is not null and ${t.jobId} is not null end`,
      ),
      check('consent_withdrawn_check', sql`${t.withdrawnAt} is null or ${t.withdrawnAt} >= ${t.grantedAt}`),
      candidateAccountPolicy('consent_owner_isolation', t.accountId),
    ],
  )
  .enableRLS();

export const workspaceLink = candidateAccounts
  .table(
    'workspace_link',
    {
      id: uuid().primaryKey(),
      accountId: uuid('account_id').notNull(),
      workspaceId: uuid('workspace_id').notNull(),
      // The workspace's candidates.person id (opaque; no foreign key across modules).
      workspaceCandidateId: uuid('workspace_candidate_id').notNull(),
      reason: text({ enum: LINK_REASONS }).notNull(),
      consentId: uuid('consent_id').notNull(),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    },
    (t) => [
      // Includes the account, so a link can only cite the same account's consent (FK checks skip RLS).
      foreignKey({
        name: 'workspace_link_consent_fk',
        columns: [t.accountId, t.consentId],
        foreignColumns: [consent.accountId, consent.id],
      }),
      // One link per consent, so an application's consent leads only to the record it was filed under (AIV-P3-012): after
      // a wrong duplicate merge is undone, an account can hold links to two different people in one workspace.
      unique('workspace_link_consent_candidate_key').on(t.accountId, t.consentId, t.workspaceCandidateId),
      // Must list exactly LINK_REASONS (domain/account.ts); changing it needs a new migration.
      check('workspace_link_reason_check', sql`${t.reason} in ('applied', 'answered_evidence_request')`),
      candidateAccountPolicy('workspace_link_owner_isolation', t.accountId),
    ],
  )
  .enableRLS();

// Written only before applying needed an account (AIV-P3-016); read since, so those applications are still found.
// A guest's application, kept until a person signs in with the email they typed (AIV-P3-009): then it becomes that account's
// consent and link, and the row goes. `guest_key` is derived from the email (guestKey.ts) and stands where an account id
// does, so the same policy isolates it, and it has no foreign key to `account`. It is an unsalted hash, so whoever reads it
// can test a known address: pseudonymous personal data, never logged.
// A candidate who deletes their account claims their rows first (AIV-P3-014), so they go with the account's links.
// shortcut: a guest who never signs up leaves their row, also after a recruiter-approved erasure of the person; that
// erasure must derive the key from the record's email before it erases that email, and delete in that key's scope: by
// workspace candidate alone the policy shows no row.
export const guestApplication = candidateAccounts
  .table(
    'guest_application',
    {
      guestKey: uuid('guest_key').notNull(),
      workspaceId: uuid('workspace_id').notNull(),
      workspaceCandidateId: uuid('workspace_candidate_id').notNull(),
      jobId: uuid('job_id').notNull(),
      // What the guest agreed to on the form, and when: the consent row's own values once linked.
      grantedAt: timestamp('granted_at', { withTimezone: true }).notNull(),
      textVersion: text('text_version').notNull(),
    },
    (t) => [
      primaryKey({
        name: 'guest_application_pkey',
        columns: [t.guestKey, t.workspaceId, t.workspaceCandidateId, t.jobId],
      }),
      candidateAccountPolicy('guest_application_owner_isolation', t.guestKey),
    ],
  )
  .enableRLS();

// A link waiting for the code emailed to the address on file (AIV-P1-409): the account's verified email is not on the
// answered request's person record. The code is stored as SHA-256 salted with the account id; it lives 15 minutes and
// 5 wrong tries (domain/linkCode.ts). `sent_at` is the request's, so the merge check is repeated when the code is used.
export const linkCode = candidateAccounts
  .table(
    'link_code',
    {
      id: uuid().primaryKey(),
      accountId: uuid('account_id')
        .notNull()
        .references(() => account.identityUserId),
      // Opaque ids from workspaces, candidates and jobs; no foreign key across modules (ADR-004).
      workspaceId: uuid('workspace_id').notNull(),
      workspaceCandidateId: uuid('workspace_candidate_id').notNull(),
      jobId: uuid('job_id').notNull(),
      sentAt: timestamp('sent_at', { withTimezone: true }).notNull(),
      codeHash: text('code_hash').notNull(),
      expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
      attempts: integer().notNull().default(0),
      usedAt: timestamp('used_at', { withTimezone: true }),
    },
    (t) => [
      index('link_code_account_idx').on(t.accountId),
      candidateAccountPolicy('link_code_owner_isolation', t.accountId),
    ],
  )
  .enableRLS();

// A "Correct my data" description (AIV-P5-061), here only until the identity check copies it to the workspaces that hold
// the candidate (`candidates.correction_task`); `id` is the request's. Personal data: never log a row.
export const dataRequest = candidateAccounts
  .table(
    'data_request',
    {
      id: uuid().primaryKey(),
      accountId: uuid('account_id')
        .notNull()
        .references(() => account.identityUserId),
      description: text().notNull(),
    },
    (t) => [
      index('data_request_account_idx').on(t.accountId),
      candidateAccountPolicy('data_request_owner_isolation', t.accountId),
    ],
  )
  .enableRLS();

// Events written in the same transaction as the change; the relay sends them to Service Bus (AIV-P0-014).
export const outbox = accountOutboxTable(candidateAccounts);
