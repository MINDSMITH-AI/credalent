'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Input, PreviewConfirmCard, RadioGroup, SuccessBanner } from '@credalent/ui';
import { useId } from 'react';
import { TRIAL_LENGTH_DAYS, TRIAL_SEATS, WORKSPACE_TYPES, type NewWorkspaceView } from '../domain/newWorkspace.ts';
import { FieldRow } from './FieldRow.tsx';

/**
 * "Create workspace" on the workspaces list (AIV-P5-056), from artboard 2.1 (AWorkspaces). The artboard draws only the
 * button (deviation, also in the PR body): the fields and their preview sit in the shared preview-confirm dialog, which
 * does not say "Nothing changes until you confirm" (AGENTS.md 4). The plan and the region are stated, not chosen.
 */
export function NewWorkspace(view: NewWorkspaceView) {
  const t = useTranslations('ops.workspaces.create');
  const types = useTranslations('ops.workspaces.type');
  const prefix = useId();
  const { errors, previewing } = view;
  return (
    <div className="flex flex-col items-start gap-3">
      <PreviewConfirmCard
        title={t('title')}
        trigger={<Button variant="primary">{t('open')}</Button>}
        open={view.open}
        onOpenChange={view.onOpenChange}
        closeLabel={t('close')}
        confirmLabel={t(previewing ? 'confirm' : 'preview')}
        pendingLabel={t(previewing ? 'creating' : 'checking')}
        cancelLabel={t('cancel')}
        errorMessage={t('failed')}
        {...(previewing && { editLabel: t('back'), onEdit: view.onBack })}
        onConfirm={view.onConfirm}
        onCancel={() => {}}
      >
        {previewing ? (
          <p aria-live="polite">
            {t('summary', { name: view.name.trim(), days: TRIAL_LENGTH_DAYS, seats: TRIAL_SEATS })}
          </p>
        ) : (
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void view.onConfirm();
            }}
          >
            <FieldRow id={`${prefix}-name`} label={t('name')} error={errors.name && t(`errors.name_${errors.name}`)}>
              {(describedBy) => (
                <Input
                  id={`${prefix}-name`}
                  maxLength={200}
                  value={view.name}
                  onChange={(e) => view.onNameChange(e.target.value)}
                  aria-invalid={errors.name ? true : undefined}
                  aria-describedby={describedBy}
                />
              )}
            </FieldRow>
            <RadioGroup
              legend={t('kind')}
              name={`${prefix}-kind`}
              options={WORKSPACE_TYPES.map((type) => ({ value: type, label: types(type) }))}
              value={view.type}
              onValueChange={(type) => view.onTypeChange(type as NewWorkspaceView['type'])}
            />
            <FieldRow
              id={`${prefix}-email`}
              label={t('adminEmail')}
              error={errors.adminEmail && t('errors.adminEmail')}
            >
              {(describedBy) => (
                <Input
                  id={`${prefix}-email`}
                  type="email"
                  autoComplete="off"
                  maxLength={254}
                  value={view.adminEmail}
                  onChange={(e) => view.onAdminEmailChange(e.target.value)}
                  aria-invalid={errors.adminEmail ? true : undefined}
                  aria-describedby={describedBy}
                />
              )}
            </FieldRow>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body">
              <dt className="text-text-2">{t('plan')}</dt>
              <dd>{t('trial')}</dd>
              <dt className="text-text-2">{t('dataIn')}</dt>
              <dd>{t('uae')}</dd>
            </dl>
            {/* Enter submits a form only when it holds a submit control; the dialog's button is outside it. */}
            <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true" />
          </form>
        )}
      </PreviewConfirmCard>
      <SuccessBanner>
        {view.done && (
          <>
            {t(view.done.link ? 'doneLink' : 'done', { name: view.done.name })}
            {view.done.link && <span className="block wrap-anywhere">{view.done.link}</span>}
          </>
        )}
      </SuccessBanner>
    </div>
  );
}
