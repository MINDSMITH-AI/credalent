import type { RuleKey } from '@credalent/notifications';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import type { RuleResult, RuleRowView, RulesActions } from '../domain/messages.ts';
import { saveRule } from '../services/messages.ts';

export function useRulesController(): RulesActions {
  const [editing, setEditing] = useState<{ row: RuleRowView; text: string } | null>(null);
  const [error, setError] = useState<NonNullable<RuleResult['error']> | null>(null);
  const [busy, run] = usePending();

  const save = (input: { rule: RuleKey; enabled?: boolean; words?: string }, done: () => void = () => {}) =>
    void run(async () => {
      setError(null);
      const result = await saveRule(input).catch(() => ({ error: 'failed' as const }));
      // A refused or failed save keeps the typed text.
      if (result.error) setError(result.error);
      else done();
    });

  return {
    editing,
    error,
    busy,
    onSwitch: (row: RuleRowView, enabled: boolean) => save({ rule: row.key, enabled }),
    onEdit(row: RuleRowView, current: string) {
      setError(null);
      setEditing({ row, text: row.words ?? current });
    },
    onText: (text: string) => setEditing((old) => old && { ...old, text }),
    onClose: () => setEditing(null),
    onSave: () => editing && save({ rule: editing.row.key, words: editing.text }, () => setEditing(null)),
  };
}
