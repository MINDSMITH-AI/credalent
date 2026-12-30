'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Dialog, DialogFooter, Field, RadioGroup, Textarea } from '@credalent/ui';
import type { FormEvent } from 'react';
import { stateTargets, type EditorViewModel } from '../domain/catalogueEditor.ts';
import { RefusalText } from './CatalogueFormParts.tsx';

// Change a definition's lifecycle state (AIV-P1-555, AIV-P1-568): two fields (the new state and the reason), so a dialog
// by the Forms rule in DESIGN.md. It is also the second confirmation of Archive on a record form.

/** "Change state": the allowed states for the entry, and the reason the audit log keeps. */
export function CatalogueStateDialog({ view }: { view: EditorViewModel }) {
  const t = useTranslations('ops.catalogue.editor');
  const ta = useTranslations('ops.secondPerson.ask');
  const form = view.stateForm;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void view.onSave();
  };
  const targets = form ? stateTargets(form.from) : [];
  // A competency job types use cannot be archived: the refusal says how many use it.
  const competency = form?.target.entry === 'platformCompetency' ? form.target.competency : undefined;
  const jobTypes = view.draft.competencyEntries.find((c) => c.key === competency)?.jobTypes.length;
  // A refusal of the reason is under it; the rest is the first line of the footer.
  const reasonRefused =
    view.error?.field === 'reason' || (view.error?.error === 'invalid' && view.error.field === 'to');
  return (
    <Dialog
      open={form !== null}
      onOpenChange={(open) => !open && view.onClose()}
      title={t('state.title', { name: form?.name ?? '' })}
      closeLabel={t('close')}
    >
      {form && (
        <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
          {form.use && form.use.jobs > 0 && (
            <p className="text-body text-text">{t('state.usedBy', { jobs: form.use.jobs })}</p>
          )}
          <RadioGroup
            legend={t('state.to')}
            options={targets.map((state) => ({ value: state, label: t(`state.names.${state}`) }))}
            value={form.to}
            onValueChange={(value) => view.onStateChange({ to: targets.find((s) => s === value) ?? '' })}
          />
          <Field
            label={t('state.reason')}
            help={t('state.reasonHint')}
            error={reasonRefused && view.error ? <RefusalText error={view.error} /> : undefined}
          >
            {(control) => (
              <Textarea
                {...control}
                rows={3}
                maxLength={500}
                value={form.reason}
                onChange={(event) => view.onStateChange({ reason: event.target.value })}
              />
            )}
          </Field>
          <DialogFooter
            cancel={<Button onClick={view.onClose}>{t('cancel')}</Button>}
            main={
              <Button type="submit" variant="primary" disabled={view.pending}>
                {view.draft.asks
                  ? view.pending
                    ? ta('asking')
                    : ta('changeState')
                  : view.pending
                    ? t('state.saving')
                    : t('state.save')}
              </Button>
            }
          >
            {view.error && !reasonRefused && (
              <div role="alert" className="w-full text-body font-bold text-err-text">
                <RefusalText error={view.error} jobTypes={jobTypes} />
              </div>
            )}
          </DialogFooter>
        </form>
      )}
    </Dialog>
  );
}
