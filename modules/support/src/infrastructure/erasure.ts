import type { ErasureParticipant } from '@credalent/db/consumer';

/**
 * Support's erasure participant: there is nothing to delete by id, because a request stores no candidate id (ADR-028
 * point 7). A name somebody typed is removed by the asker or a workspace admin ("Removed"), and closed requests are
 * deleted after 24 months. A candidate's questions are keyed on their account and go when they delete it (AIV-P2-194).
 */
export const supportErasure: ErasureParticipant = {
  name: 'support',
  erase: async () => ({}),
};
