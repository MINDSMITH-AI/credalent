// One user per verified email; each sign-in method (issuer + subject) maps to that user (ADR-009 point 4).

export type User = {
  id: string;
  /** Always verified and stored lower-case: a user is only ever created from a verified email. */
  email: string;
  displayName: string | null;
  createdAt: Date;
};

export const DISPLAY_NAME_MAX = 120;

/** "h***@example.com": the first letter and the domain, enough to tell two people apart without showing the address. */
export const maskEmail = (email: string): string => {
  const at = email.lastIndexOf('@');
  return at < 1 ? '***' : `${[...email][0]}***${email.slice(at)}`;
};

/**
 * How a person is named on screen (AIV-P1-381): their display name, else a masked email; never the part of the email
 * before the "@" shown whole, which is a login handle.
 */
export const personLabel = (user: Pick<User, 'displayName' | 'email'>): string =>
  user.displayName?.trim() || maskEmail(user.email);

/** The claims of a validated ID token that identity needs. */
export type IdTokenIdentity = {
  issuer: string;
  subject: string;
  email: string;
  /** The `email_verified` claim as sent; `undefined` when absent (see `trustedEmail`). */
  emailVerified: boolean | undefined;
  displayName: string | null;
  /** Google's `hd` claim: the Workspace domain the account belongs to (absent for gmail.com and for non-Workspace accounts). */
  hostedDomain?: string | undefined;
  /** The tenant's `idp` claim: who authenticated the person when it was not the tenant itself (a federated sign-in). */
  idp?: string | undefined;
  /** The tenant's `oid`: the person in the tenant, the same under every app registration (`sub` is per app). */
  objectId?: string | undefined;
};

/** The issuers this app tells apart (ADR-009): its own External ID tenant, and Google when signed into directly. */
export type Issuers = { tenant: string; google: string };

/** Where a sign-in came from; decides how its email is trusted and whether it may join an existing user. */
export type SignInKind = 'local' | 'google' | 'sso' | 'other';

export const signInKind = (token: IdTokenIdentity, { tenant, google }: Issuers): SignInKind =>
  token.issuer === google
    ? 'google'
    : token.issuer !== tenant
      ? 'other'
      : token.idp && token.idp !== token.issuer
        ? 'sso'
        : 'local';

const MESSAGES = {
  unverified_email: 'Verify your email to continue.',
  email_not_confirmed: 'We could not confirm this email. Use the sign-in you used before.',
  invalid_display_name: 'Enter a name of 1 to 120 characters.',
} as const;

export type IdentityErrorCode = keyof typeof MESSAGES;

/** A refused sign-in. The message is safe to show and carries no personal data. */
export class IdentityError extends Error {
  readonly code: IdentityErrorCode;
  constructor(code: IdentityErrorCode) {
    super(MESSAGES[code]);
    this.name = 'IdentityError';
    this.code = code;
  }
}

/**
 * Whether the token's email may create or identify a user (ADR-009 point 4, AIV-P1-397):
 * - local account of our tenant: `email_verified` true, or absent (the tenant verifies every email with a code and sends
 *   no claim); an explicit `false` never.
 * - Google: `email_verified` true, and only for gmail.com or when `hd` is the email's own domain. Any other domain may
 *   lapse and be registered again, so Google's word about it proves nothing.
 * - SSO (federated through the tenant) and any other issuer: `email_verified` true; a missing claim is never enough,
 *   because the IdP's admin can assert any address.
 */
export const trustedEmail = (token: IdTokenIdentity, issuers: Issuers): boolean => {
  switch (signInKind(token, issuers)) {
    case 'local':
      return token.emailVerified !== false;
    case 'google': {
      // shortcut: a Workspace user on a secondary domain (`hd` is the primary) and googlemail.com are refused; accept them
      // when a pilot user reports it.
      const domain = normalizeEmail(token.email).split('@')[1];
      return token.emailVerified === true && (domain === 'gmail.com' || token.hostedDomain?.toLowerCase() === domain);
    }
    default:
      return token.emailVerified === true;
  }
};

/**
 * The method key of a tenant sign-in is the tenant's `oid`, not `sub`: `sub` is per app registration, so the recruiter and
 * candidate apps would otherwise be two methods (the issuer already names the tenant, so oid + issuer is oid + tid).
 */
export const methodSubject = (token: IdTokenIdentity, issuers: Issuers): string =>
  token.objectId && token.issuer === issuers.tenant ? token.objectId : token.subject;

/** Emails compare case-insensitively; the database enforces the lower-case form (check constraint). */
// shortcut: JS toLowerCase and PostgreSQL lower() can differ for some non-ASCII letters (e.g. U+0130), so such an email
// could fail the lower-case check; normalise the same way in both (or compare in SQL) if internationalised emails appear
export const normalizeEmail = (email: string): string => email.trim().toLowerCase();
