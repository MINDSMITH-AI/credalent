// Builds the identity module for an app (ADR-002: only apps import this).
// Not the @credalent/db index: it also exports the migrator, whose module paths do not resolve inside a Next.js bundle.
import type { Db } from '@credalent/db';
import { uuidv7 } from '@credalent/db/uuidv7';
import { randomBytes } from 'node:crypto';
import { apiKeyUseCases } from './application/apiKeys.ts';
import { identityUseCases } from './application/identity.ts';
import { oauthUseCases } from './application/oauth.ts';
import type { ApiKeyContract, IdentityContract, OAuthContract } from './contracts/index.ts';
import { apiKeyStore } from './infrastructure/apiKeyRepository.ts';
import { oauthStore } from './infrastructure/oauthRepository.ts';
import { identityStore } from './infrastructure/repository.ts';

/**
 * `trustedIssuer` is the app's own External ID tenant issuer; `googleIssuer` is Google's, for "Continue with Google"
 * (ADR-009 point 4, AIV-P1-397).
 */
export function createIdentity(
  db: Db,
  {
    trustedIssuer,
    googleIssuer = 'https://accounts.google.com',
    now = () => new Date(),
  }: { trustedIssuer: string; googleIssuer?: string; now?: () => Date },
): IdentityContract {
  return identityUseCases({
    issuers: { tenant: trustedIssuer, google: googleIssuer },
    inTransaction: (work) => db.transaction((tx) => work(identityStore(tx))),
    storeFor: identityStore,
    newId: () => uuidv7(),
    now,
  });
}

/** The OAuth authorization server's store and secrets (AIV-P1-224); `now` is the clock, injectable for tests. */
export function createOAuth(db: Db, { now = () => new Date() }: { now?: () => Date } = {}): OAuthContract {
  return oauthUseCases({
    inTransaction: (work) => db.transaction((tx) => work(oauthStore(tx))),
    storeFor: oauthStore,
    newId: () => uuidv7(),
    newSecret: () => randomBytes(32).toString('base64url'),
    now,
  });
}

/** Workspace API keys (AIV-P2-171): 32 random bytes each. */
export function createApiKeys(db: Db, { now = () => new Date() }: { now?: () => Date } = {}): ApiKeyContract {
  return apiKeyUseCases({
    inTransaction: (work) => db.transaction((tx) => work(apiKeyStore(tx))),
    storeFor: apiKeyStore,
    newId: () => uuidv7(),
    newSecret: () => randomBytes(32).toString('base64url'),
    now,
  });
}

/** Read only while a workspace's admin allows support in (AIV-P5-083): called only from server/operator.ts. */
export { supportApiKeysAsSystem } from './infrastructure/supportReads.ts';
