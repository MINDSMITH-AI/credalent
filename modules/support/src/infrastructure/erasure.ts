import type { ErasureParticipant } from '@credalent/db/consumer';

/**
 * Support's erasure participant: there is nothing to delete by id, because a request stores no candidate id (ADR-028
 * point 7). A name somebody typed is removed by the asker or a workspace admin ("Removed"), and closed requests are
 * deleted after 24 months. Candidate questions (#1944) bring rows keyed on an account, and their own deletion.
 */
export const supportErasure: ErasureParticipant = {
  name: 'support',
  erase: async () => ({}),
};
