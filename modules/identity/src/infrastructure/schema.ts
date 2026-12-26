import { tenantPolicy } from '@credalent/db/tenant-policy';
import { sql } from 'drizzle-orm';
import { check, index, pgPolicy, pgSchema, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

export const identity = pgSchema('identity');

// Global, not workspace-owned: a person signs in before any workspace is chosen, and one user belongs to many
// workspaces (ADR-009). No row-level security; workspaces reach a user only through workspaces.member.user_id.
export const user = identity.table(
  'user',
  {
    id: uuid().primaryKey(),
    // Lower-case text with a check instead of citext: the citext extension needs an allow-list change on Azure.
    email: text().notNull().unique('user_email_unique'),
    displayName: text('display_name'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // AIV-P1-398: a session signed in before this time is refused (sign out everywhere); null, none is.
    sessionsValidAfter: timestamp('sessions_valid_after', { withTimezone: true }),
    // AIV-P2-201: when the person last made a signed-in request, written at most once every 5 minutes; null until then.
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }),
  },
  (t) => [check('user_email_lower_case', sql`${t.email} = lower(${t.email})`)],
);

export const signInMethod = identity.table(
  'sign_in_method',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id),
    issuer: text().notNull(),
    subject: text().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ name: 'sign_in_method_pkey', columns: [t.issuer, t.subject] })],
);

// One row per authorization an MCP client obtained (AIV-P1-224): the code, then the access token it was exchanged for
// (the latest only) and the grant's 30-day end (AIV-P1-225). Codes and tokens are stored as SHA-256 only. A row whose
// code expired unused, or which ended, is deleted when the next code is issued (issueCode); the list of connected apps
// (AIV-P1-228) builds on it.
// shortcut: the user_id key has no ON DELETE; a person's deletion removes their grants when the identity module gains one.
export const oauthGrant = identity.table(
  'oauth_grant',
  {
    id: uuid().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id),
    clientId: text('client_id').notNull(),
    redirectUri: text('redirect_uri').notNull(),
    resource: text().notNull(),
    codeChallenge: text('code_challenge').notNull(),
    codeHash: text('code_hash').notNull().unique('oauth_grant_code_hash_unique'),
    codeExpiresAt: timestamp('code_expires_at', { withTimezone: true }).notNull(),
    codeUsedAt: timestamp('code_used_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    accessTokenHash: text('access_token_hash').unique('oauth_grant_access_token_hash_unique'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    // When the user answered "which workspace?" on this grant (AIV-P1-245); a new grant (a reconnect) asks again.
    workspaceChosenAt: timestamp('workspace_chosen_at', { withTimezone: true }),
    // AIV-P1-417: the one workspace the grant reaches, chosen at consent (or at the first run when the person had none
    // then), an opaque id with no foreign key (another module's table); and what it may do: read, or also prepare
    // changes the person confirms. A requested scope is never taken from the client.
    workspaceId: uuid('workspace_id'),
    scope: text().notNull().default('read'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // A token exists only for a code already presented, and always with its expiry.
    check('oauth_grant_scope', sql`${t.scope} in ('read', 'write')`),
    check(
      'oauth_grant_token_after_code',
      sql`${t.accessTokenHash} is null or (${t.codeUsedAt} is not null and ${t.accessTokenExpiresAt} is not null)`,
    ),
  ],
);

// Every refresh token a grant was given (AIV-P1-225), as SHA-256: the live one, and the used ones, kept so that a used
// one presented again is recognised and revokes the grant. Deleted with the grant.
export const oauthRefreshToken = identity.table(
  'oauth_refresh_token',
  {
    tokenHash: text('token_hash').primaryKey(),
    grantId: uuid('grant_id')
      .notNull()
      .references(() => oauthGrant.id, { onDelete: 'cascade' }),
    usedAt: timestamp('used_at', { withTimezone: true }),
  },
  (t) => [
    index('oauth_refresh_token_grant_id').on(t.grantId),
    // A grant has one live refresh token at a time.
    uniqueIndex('oauth_refresh_token_one_live')
      .on(t.grantId)
      .where(sql`${t.usedAt} is null`),
  ],
);

// A client registered dynamically (RFC 7591, AIV-P1-225): an opaque id and redirects from the hosts' allowlist only.
// Deleted after 30 days unused (registerClient).
export const oauthClient = identity.table('oauth_client', {
  id: text().primaryKey(),
  redirectUris: text('redirect_uris').array().notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull(),
});

// Workspace API keys (AIV-P2-171): another system sends CVs with one. Workspace-owned, unlike the rest of this schema.
// Only the key's SHA-256 is stored; a revoked key keeps its row.
// shortcut: the synthetic purge leaves a purged demo workspace's keys behind; they open nothing, since the route that
// accepts a key refuses a workspace that does not exist (AIV-P2-172). Delete them there if a purge must leave no row.
export const apiKey = identity
  .table(
    'api_key',
    {
      id: uuid().primaryKey(),
      workspaceId: uuid('workspace_id').notNull(),
      name: text().notNull(),
      tokenHash: text('token_hash').notNull().unique('api_key_token_hash_unique'),
      // An opaque user id, as workspaces.member.user_id: a key outlives its creator, so nothing may tie it to them.
      createdBy: uuid('created_by').notNull(),
      createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
      lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
      revokedAt: timestamp('revoked_at', { withTimezone: true }),
    },
    (t) => [
      index('api_key_workspace_id').on(t.workspaceId),
      // Must match API_KEY_NAME_MAX (domain/apiKey.ts).
      check('api_key_name_check', sql`btrim(${t.name}) <> '' and char_length(${t.name}) <= 80`),
      tenantPolicy('api_key_tenant_isolation', t.workspaceId),
      // The named cross-workspace read (ADR-005 point 4): before a workspace is open, only the row whose hash the
      // transaction put in `app.api_key_hash`, so keys can never be listed this way (apiKeyRepository.ts).
      pgPolicy('api_key_by_hash', {
        for: 'select',
        to: 'aivera_app',
        using: sql`${t.tokenHash} = nullif(current_setting('app.api_key_hash', true), '')`,
      }),
    ],
  )
  .enableRLS();
