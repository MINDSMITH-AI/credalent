import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { everyoneDone, notYetAssessed, type FirstPassView } from '../domain/firstPass.ts';
import type { InboxRow } from '../domain/inbox.ts';
import * as actions from '../services/runFirstPass.ts';

const person = (row: InboxRow) => ({ id: row.personId, name: row.name });

/**
 * "Run first pass on N" (AIV-P1-333): the people with no first pass, the preview of them (frozen when it opened), and
 * Confirm, the only thing that writes. A failed run keeps the preview open with "Nothing was changed".
 */
export function useFirstPassController(
  rows: readonly InboxRow[],
  services: Pick<typeof actions, 'runFirstPass'> = actions,
): FirstPassView {
  const router = useRouter();
  const pending = notYetAssessed(rows);
  const [preview, setPreview] = useState<readonly InboxRow[] | null>(null);
  const [opened, setOpened] = useState(0);
  const [done, setDone] = useState<number | null>(null);
  return {
    people: pending.map(person),
    everyoneDone: everyoneDone(rows),
    preview: preview && preview.map(person),
    opened,
    onPreview() {
      setPreview(pending);
      setOpened((n) => n + 1);
      setDone(null);
    },
    async onConfirm() {
      if (!preview) return;
      const result = await services.runFirstPass({
        targets: preview.map((row) => ({ candidateId: row.personId, jobId: row.jobId })),
      });
      // Rejecting shows the card's "Nothing was changed" message and keeps the preview open.
      if (!result.ok) throw new Error(result.error);
      setDone(preview.length);
      setPreview(null);
      router.refresh();
    },
    onCancel: () => setPreview(null),
    done,
  };
}
