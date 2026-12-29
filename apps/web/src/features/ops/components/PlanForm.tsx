'use client';

import { useTranslations } from '@credalent/i18n/react';
import {
  Breadcrumb,
  Button,
  buttonClassName,
  Card,
  Checkbox,
  Chip,
  FormFooter,
  Input,
  PageHeader,
  SegmentedControl,
  Select,
  SuccessBanner,
  onePress,
} from '@credalent/ui';
import { ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import {
  CANDIDATE_PERIODS,
  PLAN_ELIGIBILITY,
  PLAN_PRICING,
  PLAN_VAT,
  PLAN_VISIBILITY,
  TRIAL_DAYS,
  WORKSPACE_PERIODS,
  type FormField,
  type PlanFormView,
} from '../domain/plans.ts';
import { FieldRow } from './FieldRow.tsx';
import { PlanFeatureFields } from './PlanFeatureFields.tsx';

const masterLink = (chunks: ReactNode) => (
  <Link href="/ops/billing/features" className="font-bold underline">
    {chunks}
  </Link>
);
const seeIt = (chunks: ReactNode) => (
  <Link href="/ops/billing/plans" className="font-bold underline">
    {chunks}
  </Link>
);

// The preview opens below a long form: take the reader to it. Module level, so it runs only as the preview opens.
const reveal = (node: HTMLElement | null) => {
  node?.focus({ preventScroll: true });
  node?.scrollIntoView?.({ block: 'center' });
};

/**
 * "Create a plan" at /ops/billing/plans/new (AIV-P5-027), from artboard 2.6 (APlanNew). Deviations from it, each with its
 * reason (the same list is in PlansList.tsx and the PR body):
 * - Features (AIV-P5-040, #1354): the artboard draws a checkbox per feature (APlanNew) and a "Features" step with Off, On and
 *   Add-on controls (APlanFeatures). The form follows the second's controls inside the first's single form, as a section
 *   of the workspace fields, not a separate step: one preview and one save for the whole plan. Add-on asks its price in
 *   AED a month (the artboard draws no field for it). Members and Live jobs stay the plan's own fields above, stored
 *   once, so they are not repeated in the list (APlanFeatures repeats them). "Evidence checks" is a number field in the
 *   list, not a separate "Evidence checks a month" field. The artboard's "Above it, AED 5 each." is built from the price
 *   the plan stores (AIV-P5-081); the choice between selling checks above the quota and making new ones wait, its price
 *   field and "Above it, new checks wait." are on no artboard (the ticket's). No feature of the list can be "Unlimited"
 *   yet (only Members and Live jobs can).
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
 *   artboard keeps it), so a second save cannot store the plan twice.
 * - APlanNew draws none of these (AIV-P5-076): the "Price" choice (a price in AED, free for a trial period, by
 *   agreement), which hides "Price in AED", "Billing period" and "Extra member" (and "Free trial" by agreement), and the
 *   "Unlimited" box beside "Members included" and "Live jobs", which hides "Extra member" for members.
 * - APlanNew draws create mode only (AIV-P5-077). Editing a draft reuses it with the title "Edit {name}", its own
 *   description, "Who buys it" as plain text, a "Reason" field, the list of changes under the card, and the same Save.
 * - The breadcrumb starts at "Plans", the menu's section (AIV-P1-764); the Billing page and sidebar group are AIV-P5-053
 *   (#1380). No Credalent assistant panel (AIV-P5-064).
 * - The intake features (AIV-P2-176) are on no artboard; the list draws them as the other features.
 */
export function PlanForm(view: PlanFormView) {
  const t = useTranslations('ops.plans');
  const tForm = useTranslations('forms');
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

  const { editing } = view;
  // A candidate plan always has a list price.
  const pricing = workspace ? values.pricing : 'list';
  const title = editing ? t('edit.title', { name: editing.name }) : t('new.title');
  const unlimited = (name: 'members' | 'liveJobs', label: string) => (
    <FieldRow {...field(name)} label={label}>
      {(d) => (
        <>
          <Input
            id={id(name)}
            required
            inputMode="numeric"
            disabled={values[name] === 'unlimited'}
            {...aria(name, d)}
            value={values[name] === 'unlimited' ? '' : values[name]}
            onChange={(e) => view.onChange(name, e.target.value)}
          />
          <Checkbox
            label={t('form.unlimited')}
            aria-label={t('form.unlimitedOf', { field: label })}
            checked={values[name] === 'unlimited'}
            onChange={(e) => view.onChange(name, e.target.checked ? 'unlimited' : '')}
          />
        </>
      )}
    </FieldRow>
  );
  const header = (
    <PageHeader
      breadcrumb={
        <Breadcrumb
          label={t('breadcrumb.label')}
          items={[
            <Link key="2" href="/ops/billing/plans">
              {t('title')}
            </Link>,
            <span key="3">{title}</span>,
          ]}
        />
      }
      title={title}
      // Said once, on the form and on its preview alike: nobody can buy a draft (AIV-P1-764).
      description={t(editing ? 'edit.description' : 'new.draftNote')}
    />
  );

  if (view.step === 'saved')
    return (
      <>
        {header}
        <SuccessBanner>{t.rich(editing ? 'edit.saved' : 'new.saved', { link: seeIt })}</SuccessBanner>
      </>
    );

  const plan = view.step === 'preview' ? view.preview : null;
  const card = plan && { ...text.price(plan), includes: text.includes(plan) };
  return (
    <>
      {header}
      <form
        ref={view.formRef}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          view.onPreview();
        }}
      >
        <Card title={t('new.details')} level={2}>
          <div className="flex flex-col gap-4">
            {editing ? (
              // The two audiences have different fields: switching means a new plan.
              <dl className="flex flex-col gap-1">
                <dt className="text-meta font-bold text-text">{t('form.audience')}</dt>
                <dd className="text-body text-text">{t(workspace ? 'tabs.workspaces' : 'tabs.candidates')}</dd>
              </dl>
            ) : (
              <SegmentedControl
                legend={t('form.audience')}
                value={values.audience}
                onValueChange={(value) => view.onAudienceChange(value === 'candidate' ? 'candidate' : 'workspace')}
                options={[
                  { value: 'workspace', label: t('tabs.workspaces') },
                  { value: 'candidate', label: t('tabs.candidates') },
                ]}
              />
            )}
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
              {workspace && (
                <FieldRow {...field('pricing')} label={t('form.pricing')}>
                  {(d) => (
                    <Select id={id('pricing')} {...bind('pricing')} {...aria('pricing', d)}>
                      {PLAN_PRICING.map((option) => (
                        <option key={option} value={option}>
                          {t(`form.pricingOptions.${option}`)}
                        </option>
                      ))}
                    </Select>
                  )}
                </FieldRow>
              )}
              {pricing === 'list' && (
                <>
                  <FieldRow
                    {...field('price', workspace ? undefined : t('form.priceVatIncluded'))}
                    label={t('form.price')}
                  >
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
                </>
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
                  {pricing !== 'by_agreement' && (
                    <FieldRow {...field('trial')} label={t('form.trial')}>
                      {(d) => (
                        <Select id={id('trial')} {...bind('trial')} {...aria('trial', d)}>
                          {TRIAL_DAYS.filter((days) => pricing === 'list' || days > 0).map((days) => (
                            <option key={days} value={String(days)}>
                              {days === 0 ? t('form.trialNone') : t('form.trialDays', { days })}
                            </option>
                          ))}
                        </Select>
                      )}
                    </FieldRow>
                  )}
                  {unlimited('members', t('form.members'))}
                  {unlimited('liveJobs', t('form.liveJobs'))}
                  {pricing === 'list' && values.members !== 'unlimited' && (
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
                  )}
                  <PlanFeatureFields
                    features={view.features}
                    values={values}
                    errors={errors.features}
                    masterCount={view.masterCount}
                    onFeatureChange={view.onFeatureChange}
                    onAddonPriceChange={view.onAddonPriceChange}
                    onOverageChange={view.onOverageChange}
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
                        {/* A draft saved with another length keeps it. */}
                        {!['12', 'none'].includes(values.endsAfter) && (
                          <option value={values.endsAfter}>
                            {t('terms.endsAfter', { months: Number(values.endsAfter) })}
                          </option>
                        )}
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
            {editing && (
              <FieldRow {...field('reason', t('onSale.hint'))} label={t('edit.reason')}>
                {(d) => <Input id={id('reason')} required maxLength={500} {...bind('reason')} {...aria('reason', d)} />}
              </FieldRow>
            )}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 border-y border-border py-3.5">
              <div className="flex min-w-0 flex-[1_1_320px] flex-col">
                <span className="text-body font-bold text-text">{t('new.ranking.title')}</span>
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
            <h2 ref={reveal} tabIndex={-1} className="font-display text-section text-text">
              {t('new.previewTitle')}
            </h2>
            <Card className="max-w-80" contentClassName="flex flex-col gap-2">
              <span className="text-section font-bold text-text">{plan.name}</span>
              <span className="text-meta text-text-2">{plan.description}</span>
              {card.card ? (
                <span className="font-display text-stat font-bold text-text">{card.card}</span>
              ) : (
                <span>
                  <span className="font-display text-stat font-bold text-text">{card.amount}</span>{' '}
                  <span className="text-meta text-text-2">{card.rest}</span>
                </span>
              )}
              <span className="text-meta text-text-2">{card.includes}</span>
            </Card>
            {view.changes &&
              (view.changes.length === 0 ? (
                <p className="text-body text-text">{t('edit.nothingChanged')}</p>
              ) : (
                <ul className="flex flex-col gap-1 text-body text-text">
                  {view.changes.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ))}
            {/* The page's bottom bar (AIV-P1-761): a failed save on its left, back to the form, then the one primary, Save. */}
            <FormFooter error={view.failure ? t(`form.errors.${view.failure}`) : undefined}>
              <Button type="button" variant="ghost" onClick={view.onBack}>
                {t('new.back')}
              </Button>
              <Button
                type="button"
                variant="primary"
                disabled={view.saving || view.changes?.length === 0}
                // The preview opens at once and this takes its button's place (AIV-P1-767).
                {...onePress(() => void view.onSave())}
              >
                {view.saving ? t('new.saving') : tForm('save')}
              </Button>
            </FormFooter>
          </section>
        ) : (
          <FormFooter>
            <Link href="/ops/billing/plans" className={buttonClassName('ghost')}>
              {t('new.cancel')}
            </Link>
            <Button type="submit" variant="primary">
              {t('new.preview')}
            </Button>
          </FormFooter>
        )}
      </form>
    </>
  );
}
