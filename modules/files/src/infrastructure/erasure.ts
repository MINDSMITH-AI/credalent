import type { Tx } from '@credalent/db/client';
import type { ErasureParticipant } from '@credalent/db/consumer';
import { and, eq, inArray } from 'drizzle-orm';
import type { BlobStore } from '../application/files.ts';
import { file } from './schema.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The files module's erasure participant (AIV-P1-406). This module does not know whose a file is, so the app wires
 * `fileIdsOf` from the modules that do (intake's CVs, evidence's uploads and answers); they run `after` it, so their
 * rows still name the files. `prepare` deletes the blobs first, outside any transaction (a repeat finds them gone),
 * then `erase` deletes the records. Without `blobs` (no Blob storage configured) only the records go.
 */
// shortcut: with no blob store wired (an environment without AZURE_STORAGE_BLOB_URL) the file records go and any blob
// stays; every environment that stores files has the URL, so give the worker the store wherever one is added.
export function createFilesErasure({
  blobs,
  fileIdsOf,
}: {
  blobs: Pick<BlobStore, 'delete'> | undefined;
  fileIdsOf(tx: Tx, workspaceId: string, personId: string): Promise<string[]>;
}): ErasureParticipant {
  const filesOf = async (tx: Tx, workspaceId: string, personId: string) => {
    // A source's file reference is text: only a file id is looked up.
    const ids = [...new Set(await fileIdsOf(tx, workspaceId, personId))].filter((id) => UUID.test(id));
    return ids.length
      ? tx
          .select({ id: file.id, blobPath: file.blobPath })
          .from(file)
          .where(and(eq(file.workspaceId, workspaceId), inArray(file.id, ids)))
      : [];
  };
  return {
    name: 'files',
    async prepare(read, workspaceId, personId) {
      if (!blobs) return;
      for (const { blobPath } of await read((tx) => filesOf(tx, workspaceId, personId))) await blobs.delete(blobPath);
    },
    async erase(tx, workspaceId, personId) {
      const ids = (await filesOf(tx, workspaceId, personId)).map((f) => f.id);
      if (!ids.length) return { file: 0 };
      const gone = await tx
        .delete(file)
        .where(and(eq(file.workspaceId, workspaceId), inArray(file.id, ids)))
        .returning({ id: file.id });
      return { file: gone.length };
    },
  };
}
