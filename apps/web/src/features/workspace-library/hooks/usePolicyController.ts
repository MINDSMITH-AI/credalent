import type { EvidencePolicy } from '@credalent/jobs';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import { toggle } from '../domain/policy.ts';
import type { Refusal } from '../domain/outcome.ts';
import { savePolicy } from '../services/saveLibrary.ts';

/** The evidence policy's dialog: its two lists as ticked, saved on "Save evidence policy", then the library refreshes. */
export function usePolicyController(saved: EvidencePolicy) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [policy, setPolicy] = useState(saved);
  const [error, setError] = useState<Refusal | null>(null);
  const [pending, run] = usePending();
  return {
    open,
    policy,
    error,
    pending,
    onOpen: () => {
      setPolicy(saved);
      setError(null);
      setOpen(true);
    },
    onClose: () => setOpen(false),
    onToggle: (side: 'askByDefault' | 'neverAsk', kind: string, on: boolean) =>
      setPolicy((p) => toggle(p, side, kind, on)),
    onSave: async () => {
      await run(async () => {
        try {
          const result = await savePolicy(policy);
          if (result.ok) {
            setOpen(false);
            router.refresh();
          } else setError(result.error);
        } catch {
          setError('failed');
        }
      });
    },
  };
}
