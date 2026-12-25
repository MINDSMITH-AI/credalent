'use client';

import { useState, useTransition } from 'react';
import { importReasonSchema, type ImportRefusal, type ImportStep } from '../domain/catalogueImport.ts';
import { confirmImportAction, previewImportAction } from '../services/catalogueImport.ts';

/** The catalogue import (AIV-P1-567): choose a file, see what it changes, give a reason, confirm. Cancel forgets the file. */
export function useCatalogueImportController() {
  const [state, setState] = useState<ImportStep>({ step: 'empty' });
  const [reason, setReason] = useState('');
  const [checking, startCheck] = useTransition();
  const [importing, startImport] = useTransition();

  const onSelect = ([file]: File[]) => {
    if (!file) return;
    startCheck(async () => {
      const form = new FormData();
      form.set('file', file);
      const { ok, ...result } = await previewImportAction(form);
      setState(
        ok && 'changes' in result
          ? { step: 'preview', file, version: result.version, changes: result.changes }
          : { step: 'empty', refusal: result as ImportRefusal },
      );
    });
  };

  const onConfirm = () => {
    if (state.step !== 'preview' || importing) return;
    if (!importReasonSchema.safeParse(reason).success) return setState({ ...state, refusal: { error: 'reason' } });
    startImport(async () => {
      const form = new FormData();
      form.set('file', state.file);
      form.set('version', String(state.version));
      form.set('reason', reason);
      const result = await confirmImportAction(form);
      if (result.ok) {
        setReason('');
        return setState({ step: 'done', result });
      }
      const { ok: _ok, ...refusal } = result;
      setState({ ...state, refusal });
    });
  };

  const onCancel = () => {
    setReason('');
    setState({ step: 'empty' });
  };

  return { state, reason, onReason: setReason, checking, importing, onSelect, onConfirm, onCancel };
}
