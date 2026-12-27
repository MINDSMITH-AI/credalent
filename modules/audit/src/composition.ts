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
  selectPlatformNews,
} from './infrastructure/repository.ts';

/** `now` is the injected clock (AGENTS.md 3.9); tests pass a fixed one. */
export function createAudit(db: Db, now: () => Date = () => new Date()): AuditContract {
  return auditUseCases({
    storeFor: auditStore,
    inWorkspace: (workspaceId, work) => withWorkspace(db, workspaceId, (tx) => work(auditStore(tx))),
    insertPlatform: (entry, tx) =>
      tx ? insertPlatformEntry(tx, entry) : db.transaction((t) => insertPlatformEntry(t, entry)),
    // Repository functions take a Tx, never the pool (scoped-tx-only).
    readPlatformNews: (actions, since) => db.transaction((t) => selectPlatformNews(t, actions, since)),
    readPlatform: (filter) => db.transaction((t) => selectPlatformEntries(t, filter)),
    newId: () => uuidv7(),
    now,
  });
}

/** The audit module's erasure participant (AIV-P1-406): the text of the person's notes; their entries stay. */
export const personErasure: ErasureParticipant = {
  name: 'audit',
  erase: async (tx, workspaceId, personId) => ({ note: await deletePersonNotes(tx, workspaceId, personId) }),
};
