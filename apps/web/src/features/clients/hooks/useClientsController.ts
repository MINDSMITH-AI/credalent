import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { ClientResult, ClientRow, ClientsView } from '../domain/clients.ts';
import * as actions from '../services/clients.ts';

/**
 * Settings > Clients (AIV-P1-056): add, rename and archive (after confirming). After each change the page reloads the
 * list from the server.
 */
export function useClientsController(rows: ClientRow[], services = actions): ClientsView {
  const router = useRouter();
  const [name, setName] = useState('');
  const [error, setError] = useState<ClientsView['error']>(null);
  const [pending, run] = usePending();
  const [renaming, setRenaming] = useState<ClientsView['renaming']>(null);
  const [archiving, setArchiving] = useState<ClientRow | null>(null);
  const [done, setDone] = useState<ClientsView['done']>(null);

  /** Resolves to nothing for a second press while one is sent. */
  const send = (work: () => Promise<ClientResult>) =>
    run(() => {
      setDone(null);
      return work().catch((): ClientResult => ({ ok: false, error: 'failed' }));
    });

  return {
    rows,
    name,
    onNameChange: setName,
    error,
    pending,
    async onAdd() {
      const result = await send(() => services.addClient(name));
      if (!result) return;
      setError(result.ok ? null : result.error);
      if (!result.ok) return;
      setName('');
      setDone('added');
      router.refresh();
    },
    renaming,
    onRenameOpen: (row) => setRenaming({ id: row.id, name: row.name, error: null }),
    onRenameChange: (next) => setRenaming((r) => r && { ...r, name: next }),
    async onRename() {
      if (!renaming) return;
      const result = await send(() => services.renameClient(renaming.id, renaming.name));
      if (!result) return;
      if (!result.ok) return setRenaming({ ...renaming, error: result.error });
      setRenaming(null);
      setDone('renamed');
      router.refresh();
    },
    archiving,
    onArchiveOpen: setArchiving,
    async onArchive() {
      if (!archiving) return;
      const result = await send(() => services.archiveClient(archiving.id));
      if (!result) return;
      setArchiving(null);
      setDone(result.ok ? 'archived' : null);
      if (!result.ok) setError(result.error);
      router.refresh();
    },
    onClose: () => {
      setRenaming(null);
      setArchiving(null);
    },
    done,
  };
}
