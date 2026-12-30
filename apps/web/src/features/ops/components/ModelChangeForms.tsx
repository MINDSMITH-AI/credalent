'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogFooter,
  Field,
  FieldError,
  Input,
  PreviewBanner,
  Textarea,
} from '@credalent/ui';
import { MODEL_SENTENCE_MAX, type ModelChange, type ModelChangeRefusal } from '@credalent/ops';
import {
  MODEL_VERSION_EXAMPLE,
  refusedField,
  type ModelChangeView,
  type ModelCorrectionView,
} from '../domain/modelChanges.ts';
import { useReleaseDay } from './ModelChangeLog.tsx';
import { ReasonedChange } from './ReasonedChange.tsx';

// AIV-P5-073: "Add a change" (form, then the entry as it will appear) and "Correct" (the shared preview card). The card
// does not say that nothing changes until you confirm (DESIGN.md), which the ticket's preview scenario asks for.

/** The preview takes the form's place, so it takes the focus too. Defined once, so it runs on mount only. */
const focusOnMount = (node: HTMLElement | null) => node?.focus();

export function AddModelChange({ view, released }: { view: ModelChangeView; released: readonly string[] }) {
  const t = useTranslations('ops.quality.modelLog');
  const { values, preview, refused } = view;
  const error = (field: ReturnType<typeof refusedField>) =>
    refused && refusedField(refused) === field
      ? t(`refused.${refused}`, { example: MODEL_VERSION_EXAMPLE })
      : undefined;
  const versionsError = error('templateVersions');
  const day = useReleaseDay();
  return (
    <Dialog
      title={t('add.title')}
      closeLabel={t('add.close')}
      closeDisabled={view.confirming}
      trigger={<Button variant="secondary">{t('add.open')}</Button>}
      open={view.open}
      onOpenChange={view.onOpenChange}
    >
      {preview ? (
        <div ref={focusOnMount} tabIndex={-1}>
          <PreviewBanner
            title={t('heading', { version: preview.version, date: day(preview.releasedOn) })}
            confirmLabel={t('add.confirm')}
            pendingLabel={t('add.pending')}
            cancelLabel={t('add.cancel')}
            editLabel={t('add.edit')}
            errorMessage={t('failed')}
            onConfirm={view.onConfirm}
            onEdit={view.onEdit}
            onCancel={() => view.onOpenChange(false)}
          >
            <p>{preview.sentence}</p>
            {preview.templateVersions.length > 0 && (
              <ul className="mt-2 font-mono text-meta break-all text-text-2">
                {preview.templateVersions.map((version) => (
                  <li key={version}>{version}</li>
                ))}
              </ul>
            )}
          </PreviewBanner>
        </div>
      ) : (
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            view.onPreview();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t('fields.version')}
              help={t('fields.versionHelp', { example: MODEL_VERSION_EXAMPLE })}
              error={error('version')}
            >
              {(control) => (
                <Input
                  {...control}
                  required
                  value={values.version}
                  onChange={(e) => view.onChange({ version: e.target.value })}
                />
              )}
            </Field>
            <Field label={t('fields.date')} error={error('releasedOn')}>
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  required
                  value={values.releasedOn}
                  onChange={(e) => view.onChange({ releasedOn: e.target.value })}
                />
              )}
            </Field>
          </div>
          <Field label={t('fields.sentence')} help={t('fields.sentenceHelp')} error={error('sentence')}>
            {(control) => (
              <Textarea
                {...control}
                required
                rows={3}
                maxLength={MODEL_SENTENCE_MAX}
                value={values.sentence}
                onChange={(e) => view.onChange({ sentence: e.target.value })}
              />
            )}
          </Field>
          <fieldset
            className="flex flex-col gap-2"
            aria-describedby={versionsError ? 'model-log-templates' : undefined}
          >
            <legend className="text-label text-text">{t('fields.templates')}</legend>
            <div className="flex max-h-48 flex-col overflow-y-auto rounded-control border border-border px-3">
              {released.map((version) => (
                <Checkbox
                  key={version}
                  label={<span className="min-w-0 font-mono text-meta break-all">{version}</span>}
                  checked={values.templateVersions.includes(version)}
                  onChange={(e) =>
                    view.onChange({
                      templateVersions: e.target.checked
                        ? [...values.templateVersions, version]
                        : values.templateVersions.filter((v) => v !== version),
                    })
                  }
                />
              ))}
            </div>
            {versionsError && <FieldError id="model-log-templates">{versionsError}</FieldError>}
          </fieldset>
          {view.failed && (
            <div role="alert">
              <FieldError id="model-log-failed">{t('failed')}</FieldError>
            </div>
          )}
          <DialogFooter
            cancel={
              <Button variant="ghost" onClick={() => view.onOpenChange(false)}>
                {t('add.cancel')}
              </Button>
            }
            main={
              <Button type="submit" variant="primary" aria-busy={view.previewing || undefined}>
                {t('add.preview')}
              </Button>
            }
          />
        </form>
      )}
    </Dialog>
  );
}

export function CorrectModelChange({ entry, view }: { entry: ModelChange; view: ModelCorrectionView }) {
  const t = useTranslations('ops.quality.modelLog');
  const refusal = (code: ModelChangeRefusal) => t(`refused.${code}`, { example: MODEL_VERSION_EXAMPLE });
  const refused = view.refused ? refusal(view.refused) : undefined;
  const who = { version: entry.version };
  return (
    <ReasonedChange
      size="compact"
      labels={{
        open: t('correct.open'),
        openLabel: t('correct.openName', who),
        title: t('correct.title', who),
        body: t('correct.body'),
        confirm: t('correct.confirm'),
        pending: t('correct.pending'),
        cancel: t('add.cancel'),
        close: t('add.close'),
        failed: t('failed'),
        reason: t('correct.reason'),
      }}
      open={view.open}
      onOpenChange={view.onOpenChange}
      reason={{
        value: view.reason,
        onChange: view.onReasonChange,
        hint: t('correct.reasonHelp'),
        error: view.refusedReason ? refused : undefined,
      }}
      canConfirm={view.canCorrect}
      onConfirm={view.onConfirm}
      done={view.done ? t('correct.done') : null}
    >
      <Field
        className="mt-4"
        label={t('fields.sentence')}
        help={t('fields.sentenceHelp')}
        error={view.refusedReason ? undefined : refused}
      >
        {(control) => (
          <Textarea
            {...control}
            required
            rows={3}
            maxLength={MODEL_SENTENCE_MAX}
            value={view.sentence}
            onChange={(e) => view.onSentenceChange(e.target.value)}
          />
        )}
      </Field>
    </ReasonedChange>
  );
}
