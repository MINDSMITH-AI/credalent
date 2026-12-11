'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  buttonClassName,
  Button,
  Card,
  Chip,
  Input,
  PageHeader,
  SegmentedControl,
  Select,
  SuccessBanner,
} from '@credalent/ui';
import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import {
  CANDIDATE_PERIODS,
  PLAN_ELIGIBILITY,
  PLAN_VAT,
  PLAN_VISIBILITY,
  TRIAL_DAYS,
  WORKSPACE_PERIODS,
  type FormField,
  type PlanFormView,
} from '../domain/plans.ts';
import { FieldRow } from './FieldRow.tsx';
import { PlanFeatureFields } from './PlanFeatureFields.tsx';

const SEPARATOR = '/';
const masterLink = (chunks: ReactNode) => (
  <Link href="/ops/billing/features" className="font-semibold underline">
    {chunks}
  </Link>
);
const seeIt = (chunks: ReactNode) => (
  <Link href="/ops/billing/plans" className="font-semibold underline">
    {chunks}
  </Link>
);

/**
 * "Create a plan" at /ops/billing/plans/new (AIV-P5-027), from artboard 2.6 (APlanNew). Deviations from it, each with its
 * reason (the same list is in PlansList.tsx and the PR body):
 * - Features (AIV-P5-040, #1354): the artboard draws a checkbox per feature (APlanNew) and a "Features" step with Off, On and
 *   Add-on controls (APlanFeatures). The form follows the second's controls inside the first's single form, as a section
 *   of the workspace fields, not a separate step: one preview and one save for the whole plan. Add-on asks its price in
 *   AED a month (the artboard draws no field for it). Members and Live jobs stay the plan's own fields above, stored
 *   once, so they are not repeated in the list (APlanFeatures repeats them). "Evidence checks" is a number field in the
 *   list, not a separate "Evidence checks a month" field, and the artboard's "Above it, AED 5 each" is left out: the
 *   overage price belongs to metering (AIV-P5-045, #1359) and no price is invented here. "Unlimited" is not offered
 *   until #1405 (AIV-P5-076).
 * - APlanFeatures' heading ("Team plan · features") and footer ("12 of 13 features shown. API access is Enterprise only.") are
 *   not drawn. The section's note is APlanNew's reworded: "Members and live jobs are set above. All N features come from
 *   Feature master." (APlanNew says "Members, live jobs and evidence checks are set above"; Evidence checks is in the
 *   list here, as APlanFeatures draws it.) The form lists every feature for every plan: no rule says which features a plan cannot
 *   have, so "Enterprise only" would be an invented rule, and the section does not know the plan's name.
 * - Candidate plans have no feature list: APlanNew draws a "Features" fieldset for a candidate plan (portfolio, tailored
 *   CV, gap report, and so on), but those are the fixed Plus features in code (`PlusFeature`), not the workspace master,
 *   and a candidate plan stores none. No ticket.
 * - The buyer card lists "N features" beside the limits, not the artboard's named highlights (such as "Your logo and
 *   colours on candidate emails"): which features to name is not stored.
 * - "Monthly and yearly" asks a second price, "Yearly price in AED": the list draws both prices of such a plan and the
 *   artboard's single price field cannot give them.
 * - "Extra member" is an amount in AED a month, not the artboard's free text "AED 120 a month", so it is stored as money.
 * - Each audience has its own fields (the artboard draws a form per audience on one frame); changing "Who buys it"
 *   starts the other audience's fields fresh and keeps the name, description, price and visibility.
 * - "On sale from" is a native date field, not the artboard's text "1 Dec 2026", and it is on candidate plans only: the
 *   artboard draws it for both audiences beside Visibility, but the ticket names it for candidate plans and a workspace
 *   plan has nothing to start until subscriptions exist (AIV-P5-028, #532), so the domain refuses it there.
 * - "Who buys it" is the shared SegmentedControl, not the artboard's pressed buttons, and the fields sit in a two-column
 *   grid, not the artboard's rows (name and description; price, period, VAT and trial; members, live jobs and extra
 *   member; visibility and on sale from).
 * - The preview opens under the form and closes when a field changes, so a stale card is never the one saved; it shows
 *   the card of the audience chosen, where the artboard draws both. After saving, the message replaces the form (the
 *   artboard keeps it), so a second save cannot store the plan twice. The form shows the first problem only.
 * - Prices the model cannot store or draw: "Free" with "14 days", "By agreement" with "invoiced yearly", "unlimited
 *   jobs" and "Any number of members": #1405 (AIV-P5-076).
 * - The breadcrumb's "Billing" is text, not a link: the Billing page and the console sidebar group are AIV-P5-053
 *   (#1380). No Credalent assistant panel (AIV-P5-064).
 */
export function PlanForm(view: PlanFormView) {
  const t = useTranslations('ops.plans');
  const { text } = view;
  const base = useId();
  const { values, errors } = view;
  const workspace = values.audience === 'workspace';
  const id = (field: FormField) => `${base}-${field}`;
  const error = (field: FormField) => {
    const code = errors[field];
    return code ? t(`form.errors.${code}`) : undefined;
  };
  const aria = (field: FormField, describedBy: string) => ({
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': describedBy || undefined,
  });
  const bind = (field: FormField) => ({
    value: values[field],
    onChange: (e: { target: { value: string } }) => view.onChange(field, e.target.value),
  });
  const periods = workspace ? WORKSPACE_PERIODS : CANDIDATE_PERIODS;
  const field = (name: FormField, hint?: string) => ({ id: id(name), hint, error: error(name) });

  const header = (
    <PageHeader
      breadcrumb={
        <nav aria-label={t('breadcrumb.label')} className="flex flex-wrap gap-1.5 text-meta text-text-2">
          <span>{t('breadcrumb.billing')}</span>
          <span aria-hidden="true">{SEPARATOR}</span>
          <Link href="/ops/billing/plans" className="underline">
            {t('title')}
          </Link>
          <span aria-hidden="true">{SEPARATOR}</span>
          <span aria-current="page">{t('new.title')}</span>
        </nav>
      }
      title={t('new.title')}
      description={t('new.description')}
    />
  );

  if (view.step === 'saved')
    return (
      <>
        {header}
        <SuccessBanner>{t.rich('new.saved', { link: seeIt })}</SuccessBanner>
      </>
    );

  const plan = view.step === 'preview' ? view.preview : null;
  const card = plan && { ...text.price(plan), includes: text.includes(plan) };
  return (
    <>
      {header}
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          view.onPreview();
        }}
      >
        <Card title={t('new.details')} level={2}>
          <div className="flex flex-col gap-4">
            <SegmentedControl
              legend={t('form.audience')}
              value={values.audience}
              onValueChange={(value) => view.onAudienceChange(value === 'candidate' ? 'candidate' : 'workspace')}
              options={[
                { value: 'workspace', label: t('tabs.workspaces') },
                { value: 'candidate', label: t('tabs.candidates') },
              ]}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FieldRow
                {...field('name', t(workspace ? 'form.nameHint' : 'form.nameHintCandidate'))}
                label={t('form.name')}
              >
                {(d) => <Input id={id('name')} required maxLength={60} {...bind('name')} {...aria('name', d)} />}
              </FieldRow>
              <FieldRow {...field('description')} label={t('form.description')}>
                {(d) => (
                  <Input
                    id={id('description')}
                    required
                    maxLength={160}
                    {...bind('description')}
                    {...aria('description', d)}
                  />
                )}
              </FieldRow>
              <FieldRow {...field('price', workspace ? undefined : t('form.priceVatIncluded'))} label={t('form.price')}>
                {(d) => (
                  <Input id={id('price')} required inputMode="decimal" {...bind('price')} {...aria('price', d)} />
                )}
              </FieldRow>
              <FieldRow {...field('period')} label={t('form.period')}>
                {(d) => (
                  <Select id={id('period')} {...bind('period')} {...aria('period', d)}>
                    {periods.map((period) => (
                      <option key={period} value={period}>
                        {t(`periods.${period}`)}
                      </option>
                    ))}
                  </Select>
                )}
              </FieldRow>
              {values.period === 'monthly_and_yearly' && (
                <FieldRow {...field('yearlyPrice')} label={t('form.yearlyPrice')}>
                  {(d) => (
                    <Input
                      id={id('yearlyPrice')}
                      required
                      inputMode="decimal"
                      {...bind('yearlyPrice')}
                      {...aria('yearlyPrice', d)}
                    />
                  )}
                </FieldRow>
              )}
              {workspace && (
                <>
                  <FieldRow {...field('vat', t('form.vatHint'))} label={t('form.vat')}>
                    {(d) => (
                      <Select id={id('vat')} {...bind('vat')} {...aria('vat', d)}>
                        {PLAN_VAT.map((vat) => (
                          <option key={vat} value={vat}>
                            {t(`form.vatOptions.${vat}`)}
                          </option>
                        ))}
                      </Select>
                    )}
                  </FieldRow>
                  <FieldRow {...field('trial')} label={t('form.trial')}>
                    {(d) => (
                      <Select id={id('trial')} {...bind('trial')} {...aria('trial', d)}>
                        {TRIAL_DAYS.map((days) => (
                          <option key={days} value={String(days)}>
                            {days === 0 ? t('form.trialNone') : t('form.trialDays', { days })}
                          </option>
                        ))}
                      </Select>
                    )}
                  </FieldRow>
                  <FieldRow {...field('members')} label={t('form.members')}>
                    {(d) => (
                      <Input
                        id={id('members')}
                        required
                        inputMode="numeric"
                        {...bind('members')}
                        {...aria('members', d)}
                      />
                    )}
                  </FieldRow>
                  <FieldRow {...field('liveJobs')} label={t('form.liveJobs')}>
                    {(d) => (
                      <Input
                        id={id('liveJobs')}
                        required
                        inputMode="numeric"
                        {...bind('liveJobs')}
                        {...aria('liveJobs', d)}
                      />
                    )}
                  </FieldRow>
                  <FieldRow {...field('extraMember', t('form.extraMemberHint'))} label={t('form.extraMember')}>
                    {(d) => (
                      <Input
                        id={id('extraMember')}
                        inputMode="decimal"
                        {...bind('extraMember')}
                        {...aria('extraMember', d)}
                      />
                    )}
                  </FieldRow>
                  <PlanFeatureFields
                    features={view.features}
                    values={values}
                    errors={errors.features}
                    masterCount={view.masterCount}
                    onFeatureChange={view.onFeatureChange}
                    onAddonPriceChange={view.onAddonPriceChange}
                    masterLink={masterLink}
                  />
                </>
              )}
              {!workspace && (
                <>
                  <FieldRow {...field('eligibility')} label={t('form.eligibility')}>
                    {(d) => (
                      <Select id={id('eligibility')} {...bind('eligibility')} {...aria('eligibility', d)}>
                        {PLAN_ELIGIBILITY.map((eligibility) => (
                          <option key={eligibility} value={eligibility}>
                            {t(`eligibility.${eligibility}`)}
                          </option>
                        ))}
                      </Select>
                    )}
                  </FieldRow>
                  <FieldRow {...field('endsAfter')} label={t('form.endsAfter')}>
                    {(d) => (
                      <Select id={id('endsAfter')} {...bind('endsAfter')} {...aria('endsAfter', d)}>
                        <option value="12">{t('form.endsAfterOptions.12')}</option>
                        <option value="none">{t('form.endsAfterOptions.none')}</option>
                      </Select>
                    )}
                  </FieldRow>
                  <FieldRow {...field('onSaleFrom')} label={t('form.onSaleFrom')}>
                    {(d) => (
                      <Input id={id('onSaleFrom')} type="date" {...bind('onSaleFrom')} {...aria('onSaleFrom', d)} />
                    )}
                  </FieldRow>
                </>
              )}
              <FieldRow {...field('visibility')} label={t('form.visibility')}>
                {(d) => (
                  <Select id={id('visibility')} {...bind('visibility')} {...aria('visibility', d)}>
                    {PLAN_VISIBILITY.map((visibility) => (
                      <option key={visibility} value={visibility}>
                        {t(`visibility.${visibility}`)}
                      </option>
                    ))}
                  </Select>
                )}
              </FieldRow>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 border-y border-border py-3.5">
              <div className="flex min-w-0 flex-[1_1_320px] flex-col">
                <span className="text-body font-semibold text-text">{t('new.ranking.title')}</span>
                <span className="text-meta text-text-2">{t('new.ranking.body')}</span>
              </div>
              <Chip tone="neutral" icon={<ShieldCheck aria-hidden="true" className="size-3.5" />}>
                {t('new.ranking.fixed')}
              </Chip>
            </div>
          </div>
        </Card>
        {plan && card ? (
          <section
            aria-label={t('new.previewTitle')}
            className="flex flex-col gap-3 rounded-control border border-text p-4"
          >
            <h2 className="text-body font-semibold text-text">{t('new.previewTitle')}</h2>
            <div className="flex max-w-80 flex-col gap-2 rounded-card border border-border bg-surface p-5">
              <span className="text-[18px] font-bold text-text">{plan.name}</span>
              <span className="text-meta text-text-2">{plan.description}</span>
              <span>
                <span className="font-display text-[28px] font-bold text-text">{card.amount}</span>{' '}
                <span className="text-meta text-text-2">{card.rest}</span>
              </span>
              <span className="text-meta text-text-2">{card.includes}</span>
            </div>
            <p className="text-meta text-text-2">{t('new.draftNote')}</p>
            {view.failure && (
              <p role="alert" className="text-meta font-semibold text-err-text">
                {t(`form.errors.${view.failure}`)}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="primary" disabled={view.saving} onClick={() => void view.onSave()}>
                {view.saving ? t('new.saving') : t('new.save')}
              </Button>
              <Button type="button" variant="ghost" onClick={view.onBack}>
                {t('new.back')}
              </Button>
            </div>
          </section>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary">
              {t('new.preview')}
            </Button>
            <Link href="/ops/billing/plans" className={buttonClassName('ghost')}>
              {t('new.cancel')}
            </Link>
          </div>
        )}
      </form>
    </>
  );
}
