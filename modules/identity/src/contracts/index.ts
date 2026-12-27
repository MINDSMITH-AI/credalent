// The only public surface of @credalent/identity (ADR-002).
import type { Tx } from '@credalent/db/client';
import type { ApiKey } from '../application/apiKeys.ts';
import type { ConnectedGrant, GrantChoice, TokenHolder, Tokens } from '../application/oauth.ts';
import type { AuthorizeRequest, RefreshRequest, TokenRequest } from '../domain/oauth.ts';
import type { IdTokenIdentity, User } from '../domain/user.ts';

export { API_KEY_NAME_MAX, apiKeyNameSchema } from '../domain/apiKey.ts';
export type { ApiKey } from '../application/apiKeys.ts';
export { DISPLAY_NAME_MAX, IdentityError, maskEmail, personLabel } from '../domain/user.ts';
export type { IdTokenIdentity, User } from '../domain/user.ts';
export {
  checkAuthorizeRequest,
  checkClientMetadata,
  clientHost,
  HOST_REDIRECTS,
  isLoopbackRedirect,
  OAuthError,
  parseRegistration,
  parseRevokeRequest,
  parseTokenRequest,
  SCOPES,
  stampAuthorize,
  stampFresh,
} from '../domain/oauth.ts';
export type { AuthorizeRequest, OAuthServer, RefreshRequest, Scope, TokenRequest } from '../domain/oauth.ts';
export type { ConnectedGrant, GrantChoice, TokenHolder, Tokens } from '../application/oauth.ts';

/** Credalent's OAuth authorization server for MCP clients (AIV-P1-224, ADR-021 point 9). */
export interface OAuthContract {
  /**
   * Stores a grant for the signed-in user who allowed the client, bound to the workspace and scope they chose
   * (AIV-P1-417), and returns its id and single-use code; in the caller's transaction when given, for its audit entry.
   */
  issueCode(
    userId: string,
    request: AuthorizeRequest,
    choice: GrantChoice,
    within?: { tx: Tx },
  ): Promise<{ grantId: string; code: string }>;
  /**
   * The code exchanged once for a 10-minute access token and a refresh token. Refusals are
   * `OAuthError('invalid_target')` for another resource and `OAuthError('invalid_grant')` for anything else.
   */
  exchangeCode(request: TokenRequest): Promise<Tokens>;
  /**
   * Rotates a refresh token: new tokens, and the presented one stops working. A used one presented again revokes the
   * grant. Refusals as for `exchangeCode`; `invalid_grant` also 30 days after the code's exchange (AIV-P1-225), and
   * once the grant was unused for 7 days (AIV-P1-417).
   */
  refresh(request: RefreshRequest): Promise<Tokens>;
  /** Revokes the grant an access or refresh token belongs to (RFC 7009); an unknown token changes nothing. */
  revokeToken(token: string): Promise<void>;
  /**
   * Revokes every live grant of the user inside the caller's transaction (`{ tx }`), when their membership ends;
   * returns their ids, for the caller's audit entries.
   */
  revokeGrantsOf(userId: string, within: { tx: Tx }): Promise<string[]>;
  /**
   * The user's live connections, oldest first, read in the caller's transaction (AIV-P1-228): when each was connected
   * and last used (when its latest token was issued). Name each by `HOST_REDIRECTS[redirectUri]`, never a client's own.
   */
  listGrantsOf(userId: string, within: { tx: Tx }): Promise<ConnectedGrant[]>;
  /**
   * Revokes one live grant of the user's own inside the caller's transaction, for the caller's audit entry: its access
   * token and refresh token stop working. False, changing nothing, for another person's grant, a revoked, ended or
   * unknown one.
   */
  revokeGrantOf(userId: string, grantId: string, within: { tx: Tx }): Promise<boolean>;
  /** Registers a public client for redirects `parseRegistration` allowed (RFC 7591); returns its opaque id. */
  registerClient(redirectUris: string[]): Promise<string>;
  /** A registered client's id and redirects, the shape `checkClientMetadata` takes, marking it used; or null. */
  findClient(id: string): Promise<{ client_id: string; redirect_uris: string[] } | null>;
  /** Who a live access token acts for, on which grant, when its audience is `resource`; otherwise null. */
  findAccessToken(token: string, resource: string): Promise<TokenHolder | null>;
  /**
   * Records that the grant's user chose a workspace on it, so the MCP guard stops asking on this grant (AIV-P1-245),
   * and binds the grant to it (AIV-P1-417); false, changing nothing, when the grant is bound to another workspace.
   */
  bindWorkspace(grantId: string, workspaceId: string): Promise<boolean>;
}

export interface IdentityContract {
  /**
   * Finds the user by sign-in method, or by trusted email (attaching the method), or creates one; updates the display
   * name. Throws `IdentityError('unverified_email')` for an unknown method whose email is not verified, and
   * `IdentityError('email_not_confirmed')` for a Google email whose domain is not proven (`hd`) or an SSO email that
   * already has a user (AIV-P1-397, `trustedEmail`).
   */
  upsertUserFromIdToken(token: IdTokenIdentity): Promise<User>;
  /**
   * Whether a user has this email (trimmed, lower-cased). It reveals that an address has an account: the caller must
   * rate-limit it and return nothing but the boolean.
   */
  emailExists(email: string): Promise<boolean>;
  /**
   * Pass the request context (`{ tx }`) when one is open, so the read shares its connection instead of taking a second
   * one from the pool while the first is held (AIV-P2-061).
   */
  getUser(id: string, within?: { tx: Tx }): Promise<User | null>;
  /** `getUser` for several users in one read of the open request context, by id; an unknown one is absent (AIV-P1-574). */
  getUsers(ids: readonly string[], within: { tx: Tx }): Promise<Map<string, User>>;
  /**
   * The users who have any of these emails (trimmed, lower-cased); an email nobody signed in with is absent. For the
   * platform's own operator list and a member an operator names (AIV-P2-187): never return an email it did not need.
   */
  findUsersByEmails(emails: readonly string[]): Promise<User[]>;
  /**
   * Sets a person's display name (AIV-P1-381): trimmed, 1 to `DISPLAY_NAME_MAX` characters, else
   * `IdentityError('invalid_display_name')`. With `onlyIfEmpty` a name already set stays, so an invitation's name never
   * overwrites the person's own. Pass `{ tx }` to share the caller's transaction. The caller authorises: only the
   * person themselves, or the invitation they accept.
   */
  setDisplayName(userId: string, displayName: string, options?: { tx?: Tx; onlyIfEmpty?: boolean }): Promise<void>;
  /**
   * Ends every session of the user signed in before now (AIV-P1-398): "Sign out everywhere" (a password reset or a disable, when the app can see one). The
   * session check refuses an older one on its next request (`sessionsValidAfter`). Pass `{ tx }` to share the caller's
   * transaction (an admin's "Sign out everywhere" for a member, AIV-P2-212); the caller authorises.
   */
  revokeSessions(userId: string, within?: { tx: Tx }): Promise<void>;
  /** When the user's sessions were last revoked, or null: a session signed in before it is refused. */
  sessionsValidAfter(userId: string): Promise<Date | null>;
  /**
   * Records that the user made a signed-in request now (AIV-P2-201): one guarded update, no read first, that moves
   * `identity.user.last_active_at` only when none is stored or the stored time is 5 minutes old or more.
   */
  markActive(userId: string): Promise<void>;
  /** When each of these users was last active, by id; a user never seen since the column exists is absent. */
  lastActive(ids: readonly string[]): Promise<Map<string, Date>>;
}

/**
 * Workspace API keys another system sends CVs with (AIV-P2-171). A key can only add applicants: no action, screen or
 * MCP tool accepts one; the route that will is the only caller `resolve` may have. The caller authorises create, list
 * and revoke (admins create and revoke) and audits create and revoke last in the same transaction.
 */
export interface ApiKeyContract {
  /** A new key, returned here and never again; only its SHA-256 is stored. */
  create(workspaceId: string, userId: string, name: string, within: { tx: Tx }): Promise<{ id: string; key: string }>;
  /** The workspace's keys not revoked, oldest first. */
  list(workspaceId: string, within: { tx: Tx }): Promise<ApiKey[]>;
  /** False, changing nothing, for another workspace's key, a revoked or an unknown one. */
  revoke(workspaceId: string, id: string, within: { tx: Tx }): Promise<boolean>;
  /**
   * Which workspace a presented key belongs to, marking it used; null for an unknown or revoked one. It does not check
   * the workspace's status: the caller refuses one that is not active or no longer exists, and opens
   * `withWorkspace(workspaceId)` for its own work.
   */
  resolve(key: string): Promise<{ keyId: string; workspaceId: string } | null>;
}
