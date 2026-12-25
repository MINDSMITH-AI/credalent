import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { ApiKeyRow, ApiKeysView } from '../domain/apiKeys.ts';
import * as actions from '../services/apiKeys.ts';
import * as clipboard from '../services/clipboard.ts';

/**
 * The "API keys" row (AIV-P2-171): name a key, see it once, revoke one after its preview. The key lives only in this
 * state until its dialog closes: never in storage or a URL (AGENTS.md 1.2).
 */
export function useApiKeysController(services = { ...actions, ...clipboard }): ApiKeysView {
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState(false);
  const [pending, run] = usePending();
  const [failed, setFailed] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [revoking, setRevoking] = useState<ApiKeyRow | null>(null);

  return {
    createOpen,
    onCreateOpenChange(open) {
      if (pending) return;
      setCreateOpen(open);
      setName('');
      setNameError(false);
      setFailed(false);
      setCreated(null);
      setCopied(null);
    },
    name,
    onNameChange: setName,
    nameError,
    pending,
    failed,
    async onCreate() {
      if (pending) return;
      setNameError(!name.trim());
      if (!name.trim()) return;
      await run(async () => {
        setFailed(false);
        try {
          const key = await services.createApiKey({ name });
          if (typeof key === 'string') setCreated(key);
          else setFailed(true);
        } catch {
          setFailed(true);
        }
      });
    },
    created,
    copied,
    async onCopy() {
      if (!created) return;
      setCopied(
        await services.copyText(created).then(
          () => true,
          () => false,
        ),
      );
    },
    revoking,
    onRevoke: setRevoking,
    onRevokeClose: () => setRevoking(null),
    // Rejecting shows the card's "nothing was changed" message and keeps the dialog open.
    async onConfirmRevoke() {
      if (!revoking) return;
      await services.revokeApiKey({ keyId: revoking.id });
      setRevoking(null);
    },
  };
}
