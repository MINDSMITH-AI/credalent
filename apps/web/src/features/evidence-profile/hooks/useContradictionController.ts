'use client';

import { useState, useTransition } from 'react';
import { BOTH_STAND, type ContradictionForm, type ContradictionView } from '../domain/contradictions.ts';
import * as actions from '../services/resolveContradiction.ts';

const EMPTY: ContradictionForm = { standing: '', note: '', limit: '' };

/**
 * "Resolve" on a flagged contradiction (AIV-P2-063): choose what stands, say why, then Confirm, the only thing that
 * writes. A refused or failed confirm keeps the dialog open with what was typed.
 */
export function useContradictionController(
  services: Pick<typeof actions, 'resolveContradiction'> = actions,
): ContradictionView {
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const ready = Boolean(form.standing && form.note.trim() && form.limit.trim());
  return {
    openId,
    onOpenChange(id, open) {
      if (pending) return;
      setOpenId(open ? id : null);
      setForm(EMPTY);
      setFailed(false);
    },
    form,
    onChange: setForm,
    ready,
    pending,
    failed,
    onConfirm: () =>
      start(async () => {
        if (!openId || !ready) return;
        // A throw would reach the error boundary and close the dialog with nothing said.
        const result = await services
          .resolveContradiction({
            comparisonId: openId,
            standingItemId: form.standing === BOTH_STAND ? null : form.standing,
            note: form.note,
            limit: form.limit,
          })
          .catch(() => ({ ok: false }));
        setFailed(!result.ok);
        if (result.ok) setOpenId(null);
      }),
  };
}
