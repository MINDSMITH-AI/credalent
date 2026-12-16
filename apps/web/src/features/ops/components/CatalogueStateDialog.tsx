'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Dialog, DialogFooter, Label, RadioGroup, Textarea } from '@credalent/ui';
import type { FormEvent } from 'react';
import { stateTargets, type EditorViewModel } from '../domain/catalogueEditor.ts';
import { RefusalText } from './CatalogueForms.tsx';

// Change a definition's lifecycle state (AIV-P1-555): two fields (the new state and the reason), so a dialog by the
// Forms rule in DESIGN.md. Deviation: the reason box shows its error as a line above the buttons, not under the box,
// until the shared Field of #1612 lands.

/** "Change state": the allowed states for the entry, and the reason the audit log keeps. */
export function CatalogueStateDialog({ view }: { view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue.editor');
  const form = view.stateForm;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void view.onSave();
  };
  const targets = form ? stateTargets(form.from) : [];
  return (
    <Dialog
      open={form !== null}
      onOpenChange={(open) => !open && view.onClose()}
      title={t('state.title', { name: form?.name ?? '' })}
      closeLabel={t('close')}
    >
      {form && (
        <form noValidate className="flex flex-col gap-4" onSubmit={submit}>
          <RadioGroup
            legend={t('state.to')}
            options={targets.map((state) => ({ value: state, label: t(`state.names.${state}`) }))}
            value={form.to}
            onValueChange={(value) => view.onStateChange({ to: targets.find((s) => s === value) ?? '' })}
          />
          <div className="flex flex-col gap-1">
            <Label htmlFor="catalogue-state-reason">{t('state.reason')}</Label>
            <Textarea
              id="catalogue-state-reason"
              rows={3}
              maxLength={500}
              aria-invalid={view.error?.field === 'reason' || undefined}
              aria-describedby="catalogue-state-reason-hint"
              value={form.reason}
              onChange={(event) => view.onStateChange({ reason: event.target.value })}
            />
            <p id="catalogue-state-reason-hint" className="text-meta text-text-2">
              {t('state.reasonHint')}
            </p>
          </div>
          <DialogFooter>
            {view.error && (
              <div role="alert" className="w-full text-body font-bold text-err-text">
                <RefusalText error={view.error} />
              </div>
            )}
            <Button onClick={view.onClose}>{t('cancel')}</Button>
            <Button type="submit" variant="primary" disabled={view.pending}>
              {view.pending ? t('state.saving') : t('state.save')}
            </Button>
          </DialogFooter>
        </form>
      )}
    </Dialog>
  );
}
