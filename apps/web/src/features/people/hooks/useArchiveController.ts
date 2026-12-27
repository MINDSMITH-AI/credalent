import type { ArchiveBlock } from '@credalent/candidates';
import { useState } from 'react';
import { splitBlocked, type ArchiveMode, type ArchiveTarget, type ArchiveView } from '../domain/archive.ts';
import * as actions from '../services/archivePeople.ts';

/**
 * Archive and restore (AIV-P2-140): the preview of the people chosen when it opened (who the server says cannot be
 * archived now, with why), a required reason, and Confirm, the only thing that writes. The server checks everyone
 * again on confirm; whoever it refused then is named in the outcome. `onDone` runs after a confirmed change.
 */
export function useArchiveController(
  onDone: () => void,
  services: Pick<typeof actions, 'previewArchive' | 'archivePeople' | 'restorePeople'> = actions,
): ArchiveView {
  const [preview, setPreview] = useState<ArchiveView['preview']>(null);
  const [opened, setOpened] = useState(0);
  const [reason, setReason] = useState('');
  const [reasonMissing, setReasonMissing] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const [askAdmin, setAskAdmin] = useState(false);
  const [done, setDone] = useState<ArchiveView['done']>(null);

  return {
    preview,
    opened,
    reason,
    onReasonChange(next) {
      setReason(next);
      setReasonMissing(false);
    },
    reasonMissing,
    checkFailed,
    askAdmin,
    done,
    async onPreview(mode: ArchiveMode, people: readonly ArchiveTarget[]) {
      setDone(null);
      setCheckFailed(false);
      setAskAdmin(false);
      let blocks: { personId: string; block: ArchiveBlock }[] = [];
      if (mode === 'archive') {
        try {
          const checked = await services.previewArchive({ personIds: people.map((p) => p.id) });
          if ('askAdmin' in checked) return setAskAdmin(true);
          blocks = checked;
        } catch {
          setCheckFailed(true);
          return;
        }
      }
      setPreview({ mode, ...splitBlocked(people, blocks) });
      setReason('');
      setReasonMissing(false);
      setOpened((n) => n + 1);
    },
    async onConfirm() {
      if (!preview) return;
      if (!reason.trim()) {
        setReasonMissing(true);
        return false;
      }
      const input = { personIds: preview.people.map((p) => p.id), reason };
      // A rejection shows the card's "Nothing was changed" message and keeps the preview open.
      const result = await (preview.mode === 'archive' ? services.archivePeople : services.restorePeople)(input);
      if ('askAdmin' in result) setAskAdmin(true);
      else if ('archived' in result)
        setDone({
          mode: 'archive',
          done: result.archived.length,
          blocked: splitBlocked(preview.people, result.blocked).blocked,
        });
      else setDone({ mode: 'restore', done: result.restored.length, blocked: [] });
      setPreview(null);
      // Nothing changed, so there is nothing to read again.
      if ('askAdmin' in result) return undefined;
      onDone();
      return undefined;
    },
    onCancel: () => setPreview(null),
  };
}
