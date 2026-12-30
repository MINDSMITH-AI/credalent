'use client';

import { useTranslations } from '@credalent/i18n/react';
import { ButtonRow, Button, Field, Input, PreviewConfirmCard, SuccessBanner, Textarea } from '@credalent/ui';
import { useEffect, useRef } from 'react';
import { AI_DAILY_TOKEN_BUDGET, type AiBudgetView } from '../domain/aiBudget.ts';

const BUDGET_INPUT = 'ops-ai-budget';
const bounds = { min: AI_DAILY_TOKEN_BUDGET.min, max: AI_DAILY_TOKEN_BUDGET.max };

/**
 * Deviations from the artboard: the reason sits in the page form, and its preview is the shared preview-confirm card.
 * Buttons: primary "Preview change" first, then "Reset to default" (page forms: primary, then secondary).
 *
 * Sets the workspace's daily AI budget, or resets it to the platform default, with a reason (AIV-P2-038). The change
 * is shown in the shared preview and applied only on Confirm (AGENTS.md 1.5).
 */
export function AiBudgetForm({ overridden, view }: { overridden: boolean; view: AiBudgetView }) {
  const t = useTranslations('ops.workspaces.ai');
  const { error, preview } = view;
  const inputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // The shared field error has no live region: a failed preview moves focus to the field, which then reads its error.
  useEffect(() => {
    if (error) formRef.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus();
  }, [error]);

  return (
    <section aria-labelledby={`${BUDGET_INPUT}-title`} className="flex max-w-xl flex-col gap-3">
      <h3 id={`${BUDGET_INPUT}-title`} className="text-card text-text">
        {t('change')}
      </h3>
      <SuccessBanner>
        {view.saved !== undefined && (view.saved === null ? t('savedDefault') : t('saved', { budget: view.saved }))}
      </SuccessBanner>
      <form
        ref={formRef}
        noValidate
        className="flex flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          view.onPreview();
        }}
      >
        <Field
          label={t('newBudget')}
          help={t('hint', bounds)}
          error={error === 'bounds' ? t('bounds', bounds) : undefined}
        >
          {(control) => (
            <Input
              {...control}
              ref={inputRef}
              inputMode="numeric"
              autoComplete="off"
              value={view.budget}
              onChange={(event) => view.onBudgetChange(event.target.value)}
            />
          )}
        </Field>
        <Field label={t('reason')} error={error === 'reason' ? t('reasonRequired') : undefined}>
          {(control) => (
            <Textarea
              {...control}
              rows={2}
              maxLength={500}
              aria-required="true"
              value={view.reason}
              onChange={(event) => view.onReasonChange(event.target.value)}
            />
          )}
        </Field>
        <ButtonRow
          secondary={
            overridden && (
              <Button type="button" variant="secondary" onClick={view.onPreviewReset}>
                {t('reset')}
              </Button>
            )
          }
          main={
            <Button type="submit" variant="primary">
              {t('preview')}
            </Button>
          }
        />
      </form>
      <PreviewConfirmCard
        open={preview !== null}
        onOpenChange={(open) => !open && view.onCancel()}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
        title={t('previewTitle')}
        consequence={t('consequence')}
        confirmLabel={t('confirm')}
        pendingLabel={t('pending')}
        cancelLabel={t('cancel')}
        closeLabel={t('close')}
        errorMessage={t('failed')}
        onConfirm={view.onConfirm}
        onCancel={view.onCancel}
      >
        {preview && t(preview.reset ? 'previewReset' : 'previewBody', { from: preview.from, to: preview.to })}
      </PreviewConfirmCard>
    </section>
  );
}
