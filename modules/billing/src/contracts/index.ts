// The only public surface of @credalent/billing (ADR-002): whether a candidate is on Free or Plus. Recruiter-side
// modules never import it, and assessment and ranking never read it (AGENTS.md 1.8).
import type { Entitlements } from '../domain/subscription.ts';

export type { Entitlements, PlusFeature } from '../domain/subscription.ts';

export interface BillingContract {
  /**
   * The entitlements of `candidateAccountId`. `sessionAccountId` is the signed-in candidate's id from the server-side
   * session, never client input; null (a 403 for the caller) when the two differ, reading nothing.
   */
  getEntitlements(sessionAccountId: string, candidateAccountId: string): Promise<Entitlements | null>;
}
