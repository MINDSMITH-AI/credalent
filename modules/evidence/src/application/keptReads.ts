import type { Tx } from '@credalent/db';
import type { LinkVia } from '../domain/link.ts';
import type { queueProfileExpansion } from './profileExpansion.ts';
import type { RequestLinkReadInput } from './linkRead.ts';
import type { RequestRepositoryReadInput } from './repositoryRead.ts';

/**
 * A repository, link or profile found while the person is held (AIV-P2-160): kept, not read, and no source or pending
 * read exists for it. The input is what queuing the read takes; candidate personal data, never logged.
 */
export type KeptRead =
  | { kind: 'repository'; input: RequestRepositoryReadInput }
  | { kind: 'link'; input: RequestLinkReadInput & { via?: LinkVia } }
  | { kind: 'profile'; input: Parameters<typeof queueProfileExpansion>[3] };

export type KeptReadStore = {
  /** Keeps it once per candidate, kind and address. */
  keep(workspaceId: string, read: KeptRead, at: Date): Promise<void>;
  /** Removes and returns everything kept for the candidate, oldest first. */
  take(workspaceId: string, candidateId: string): Promise<KeptRead[]>;
};

export type HoldPorts = {
  keptStoreFor(tx: Tx): KeptReadStore;
  /** Whether only this person's CV is read (intake's `readPersonHeldAsSystem`); locks their applications until commit. */
  personHeld(tx: Tx, workspaceId: string, personId: string): Promise<boolean>;
};

/** Queues the read, or keeps it while the person is held. */
export async function readOrKeep(
  ports: HoldPorts & { now(): Date },
  tx: Tx,
  workspaceId: string,
  read: KeptRead,
  queue: () => Promise<unknown>,
): Promise<void> {
  // SAFETY: mutation check: queued without asking -> held-applications.test.ts "arrives by" failed
  if (!(await ports.personHeld(tx, workspaceId, read.input.candidateId))) await queue();
  else await ports.keptStoreFor(tx).keep(workspaceId, read, ports.now());
}
