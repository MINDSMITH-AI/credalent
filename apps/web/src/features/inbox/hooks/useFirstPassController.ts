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
  // Queued from this page: left out until a reload, so the same people are not queued and audited again while their
  // first pass runs. shortcut: a reload offers them again until the worker stores it; read the queued mappings
  // (evidence's open `EvidenceMappingRequested.v1`) into the Inbox if recruiters press it twice.
  const [queued, setQueued] = useState<ReadonlySet<string>>(new Set());
  const pending = notYetAssessed(rows.filter((row) => !queued.has(row.personId)));
  const [preview, setPreview] = useState<readonly InboxRow[] | null>(null);
  const [opened, setOpened] = useState(0);
  const [done, setDone] = useState<number | null>(null);
  const [refused, setRefused] = useState(false);
  return {
    people: pending.map(person),
    everyoneDone: everyoneDone(rows),
    preview: preview && preview.map(person),
    opened,
    onPreview() {
      setPreview(pending);
      setOpened((n) => n + 1);
      setDone(null);
      setRefused(false);
    },
    async onConfirm() {
      if (!preview) return;
      const result = await services.runFirstPass({
        targets: preview.map((row) => ({ candidateId: row.personId, jobId: row.jobId })),
      });
      // Someone left the job since the preview: nothing ran; the rows are read again so a new preview leaves them out.
      if (!result.ok && result.error === 'refused') {
        setPreview(null);
        setRefused(true);
        router.refresh();
        return;
      }
      // Rejecting shows the card's "Nothing was changed" message and keeps the preview open.
      if (!result.ok) throw new Error(result.error);
      setDone(preview.length);
      setQueued(new Set([...queued, ...preview.map((row) => row.personId)]));
      setPreview(null);
      router.refresh();
    },
    onCancel: () => setPreview(null),
    done,
    refused,
  };
}
