'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Dialog, DialogFooter, Field, RadioGroup, Textarea } from '@credalent/ui';
import type { FormEvent } from 'react';
import { stateTargets, type EditorViewModel } from '../domain/catalogueEditor.ts';
import { RefusalText } from './CatalogueFormParts.tsx';

// Change a definition's lifecycle state (AIV-P1-555, AIV-P1-568): two fields (the new state and the reason), so a dialog
// by the Forms rule in DESIGN.md. It is also the second confirmation of Archive on a record form, and Restore of an
// archived entry (AIV-P2-244), which has one target (draft) and so no choice to draw.
// Deviations: Restore has no artboard (it follows the ticket's picture), and the lists keep their columns, so the
// "Used by" column drawn there is not added; the count is in this dialog.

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
  const restoring = form?.from === 'archived';
  const asks = view.draft.asks ?? false;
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
      title={t(restoring ? 'state.restoreTitle' : 'state.title', { name: form?.name ?? '' })}
      closeLabel={t('close')}
    >
      {form && (
        <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
          {restoring && <p className="text-body text-text">{t('state.restoreAs')}</p>}
          <p className="text-body text-text">
            {form.use
              ? t(restoring ? 'state.restoreUsedBy' : 'state.usedBy', { jobs: form.use.jobs })
              : t('state.usedByUnknown')}
          </p>
          {/* Rubrics keep a competency's name, not its key, so a rename leaves older jobs out of the count. */}
          {form.use && (form.target.entry === 'platformCompetency' || form.target.entry === 'competency') && (
            <p className="text-meta text-text-2">{t('state.countByName')}</p>
          )}
          {!restoring && (
            <RadioGroup
              legend={t('state.to')}
              options={targets.map((state) => ({ value: state, label: t(`state.names.${state}`) }))}
              value={form.to}
              onValueChange={(value) => view.onStateChange({ to: targets.find((s) => s === value) ?? '' })}
            />
          )}
          <Field
            label={t('state.reason')}
            help={t('state.reasonHint')}
            error={
              !reasonRefused || !view.error ? undefined : view.error.error === 'invalid' &&
                view.error.field === 'reason' ? (
                t('problems.reason')
              ) : (
                <RefusalText error={view.error} />
              )
            }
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
          {restoring && asks && <p className="text-meta text-text-2">{t('state.secondPerson')}</p>}
          <DialogFooter
            cancel={<Button onClick={view.onClose}>{t('cancel')}</Button>}
            main={
              <Button type="submit" variant="primary" disabled={view.pending}>
                {asks
                  ? view.pending
                    ? ta('asking')
                    : ta(restoring ? 'restore' : 'changeState')
                  : view.pending
                    ? t(restoring ? 'state.restoring' : 'state.saving')
                    : t(restoring ? 'restore' : 'state.save')}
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
