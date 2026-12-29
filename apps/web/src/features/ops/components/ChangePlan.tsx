'use client';

import { defaultLocale, formatMoney } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import { Button, Input, SegmentedControl, Select } from '@credalent/ui';
import { useId } from 'react';
import type { ChangePlanView, PlanChangePreview } from '../domain/account.ts';
import { FieldRow } from './FieldRow.tsx';
import { ReasonedChange } from './ReasonedChange.tsx';

// shortcut: English only, as the other money on screen; use the viewer's locale when Arabic ships.
const money = (m: PlanChangePreview['next']) => formatMoney(m, defaultLocale);
const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * "Change plan or seats" on a workspace (AIV-P5-057), from artboard 2.2 (AWorkspace), "Account actions". The artboard
 * draws the button only, so deviations (listed here and to be copied into the PR body):
 * - The button reads "Change plan or seats" (the ticket), not "Change plan or members".
 * - The fields, the preview and the reason are not drawn: they sit in the shared preview-confirm dialog.
 * - "Nothing changes until you confirm." is not written: the shared card never says so (AGENTS.md 4).
 * - "The workspace admin is emailed" is not said and no email is sent: no email artboard exists for it.
 */
export function ChangePlan(view: ChangePlanView) {
  const t = useTranslations('ops.workspaces.account.plan');
  const c = useTranslations('ops.workspaces.change');
  const prefix = useId();
  const { preview, refusal } = view;
  return (
    <ReasonedChange
      labels={{
        open: t('open'),
        title: t('title'),
        body: t('body'),
        confirm: c('confirm'),
        pending: t('pending'),
        cancel: c('cancel'),
        close: c('close'),
        failed: c('failed'),
        reason: c('reason'),
      }}
      open={view.open}
      onOpenChange={view.onOpenChange}
      {...(preview && { reason: { value: view.reason, onChange: view.onReasonChange, hint: t('hint') } })}
      canConfirm={view.canConfirm}
      onConfirm={view.onConfirm}
      done={view.done && t('done')}
    >
      <div className="mt-4 flex flex-col items-start gap-4">
        <FieldRow id={`${prefix}-plan`} label={t('plan')}>
          {() => (
            <Select id={`${prefix}-plan`} value={view.planId} onChange={(e) => view.onPlanChange(e.target.value)}>
              {view.plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name}
                </option>
              ))}
            </Select>
          )}
        </FieldRow>
        <FieldRow id={`${prefix}-seats`} label={t('seats')}>
          {() => (
            <Input
              id={`${prefix}-seats`}
              inputMode="numeric"
              value={view.members}
              onChange={(e) => view.onMembersChange(e.target.value)}
            />
          )}
        </FieldRow>
        <SegmentedControl
          legend={t('when')}
          value={view.when}
          onValueChange={(value) => view.onWhenChange(value === 'now' ? 'now' : 'renewal')}
          options={[
            { value: 'renewal', label: t('atRenewal', { date: dayOf(view.renewsOn) }) },
            { value: 'now', label: t('now') },
          ]}
        />
        <Button variant="secondary" disabled={view.previewing} onClick={view.onPreview}>
          {t(view.previewing ? 'previewing' : 'preview')}
        </Button>
        {refusal && (
          <p role="alert" className="text-body text-err-text">
            {t(`refusals.${refusalKey(refusal.error)}`, { count: refusal.seats ?? 0 })}
          </p>
        )}
        <div aria-live="polite" className="flex flex-col gap-1">
          {preview && (
            <>
              <p>
                {t('change', {
                  plans: preview.from.planName === preview.to.planName ? 'same' : 'other',
                  from: preview.from.planName,
                  to: preview.to.planName,
                  fromSeats: preview.from.members,
                  toSeats: preview.to.members,
                  date: dayOf(preview.effectiveOn),
                })}
              </p>
              <p className="tabular-nums">
                {t('nextInvoice', { next: money(preview.next), current: money(preview.currentNext) })}
              </p>
              {preview.replaces && (
                <p>
                  {t(preview.replaces.cancels ? 'cancels' : 'replaces', {
                    plan: preview.replaces.planName,
                    seats: preview.replaces.members,
                    date: dayOf(preview.replaces.effectiveOn),
                  })}
                </p>
              )}
              {preview.endedAddOns.length > 0 && (
                <p>{t('endedAddOns', { plan: preview.to.planName, addOns: preview.endedAddOns.join(', ') })}</p>
              )}
            </>
          )}
        </div>
      </div>
    </ReasonedChange>
  );
}

const REFUSALS = [
  'seats_in_use',
  'unchanged',
  'changed',
  'members_invalid',
  'period_invalid',
  'plan_not_on_sale',
  'already_ended',
  'vat_missing',
  'reason_required',
  'reason_has_contact',
] as const;
const refusalKey = (code: string) => REFUSALS.find((known) => known === code) ?? 'other';
