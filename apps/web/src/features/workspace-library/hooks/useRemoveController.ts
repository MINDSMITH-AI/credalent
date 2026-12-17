import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Refusal } from '../domain/outcome.ts';
import type { RemoveTarget } from '../domain/policy.ts';
import { deleteDefinition, deleteTemplate } from '../services/saveLibrary.ts';

/** "Remove X?" for a definition or a template: asks first, says why when a rule refuses, and refreshes the library after. */
export function useRemoveController() {
  const router = useRouter();
  const [target, setTarget] = useState<RemoveTarget | null>(null);
  const [error, setError] = useState<Refusal | null>(null);
  const [pending, setPending] = useState(false);
  return {
    target,
    error,
    pending,
    onAsk: (next: RemoveTarget) => {
      setError(null);
      setTarget(next);
    },
    onCancel: () => setTarget(null),
    onConfirm: async () => {
      if (!target) return;
      setPending(true);
      try {
        const result = await (target.kind === 'definition' ? deleteDefinition(target.id) : deleteTemplate(target.id));
        if (result.ok) {
          setTarget(null);
          router.refresh();
        } else setError(result.error);
      } catch {
        setError('failed');
      } finally {
        setPending(false);
      }
    },
  };
}
