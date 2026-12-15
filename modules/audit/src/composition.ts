// Builds the audit module for an app (ADR-002: only apps import this).
// Not the @credalent/db index: it also exports the migrator, whose module paths do not resolve inside a Next.js bundle.
import type { Db } from '@credalent/db/client';
import type { ErasureParticipant } from '@credalent/db/consumer';
import { uuidv7 } from '@credalent/db/uuidv7';
import { withWorkspace } from '@credalent/db/with-workspace';
import { auditUseCases } from './application/audit.ts';
import type { AuditContract } from './contracts/index.ts';
import {
  auditStore,
  deletePersonNotes,
  insertPlatformEntry,
  selectPlatformEntries,
} from './infrastructure/repository.ts';

/** `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one. */
export function createAudit(db: Db, now: () => Date = () => new Date()): AuditContract {
  return auditUseCases({
    storeFor: auditStore,
    inWorkspace: (workspaceId, work) => withWorkspace(db, workspaceId, (tx) => work(auditStore(tx))),
    insertPlatform: (entry, tx) =>
      tx ? insertPlatformEntry(tx, entry) : db.transaction((t) => insertPlatformEntry(t, entry)),
    // Repository functions take a Tx, never the pool (scoped-tx-only).
    readPlatform: (filter) => db.transaction((t) => selectPlatformEntries(t, filter)),
    newId: () => uuidv7(),
    now,
  });
}

/**
 * Deletes the text of every audit note about a person (ADR-025), in the caller's `withWorkspace` transaction: their
 * entries stay with actor, time, action and opaque ids, and read "Removed on request". Not authorised itself: erasure
 * (AIV-P1-406) calls it once a person approved the request. Returns how many notes went.
 */
export const eraseNotesOf = deletePersonNotes;

/** The audit module's erasure participant (AIV-P1-406): the text of the person's notes; their entries stay. */
export const personErasure: ErasureParticipant = {
  name: 'audit',
  erase: async (tx, workspaceId, personId) => ({ note: await deletePersonNotes(tx, workspaceId, personId) }),
};
