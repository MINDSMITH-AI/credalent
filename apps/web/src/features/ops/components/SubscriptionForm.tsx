'use client';

import { formatMoney, defaultLocale } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import {
  ButtonRow,
  Breadcrumb,
  Button,
  buttonClassName,
  Card,
  FieldError,
  Input,
  PageHeader,
  PreviewBanner,
  SegmentedControl,
  Select,
  SuccessBanner,
  ToolbarSearch,
} from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import {
  idEnding,
  INVOICE_DUE_DAYS,
  periodsOf,
  type FormField,
  type SubscriptionFormView,
} from '../domain/subscriptions.ts';
import type { Plan } from '../domain/plans.ts';
import { shortId, companyTabHref } from '../domain/workspaces.ts';
import { FieldRow } from './FieldRow.tsx';
import { revealHeading } from './reveal.tsx';
import { ReverseChargePlaceholder } from './ReverseChargePlaceholder.tsx';
import { WhatTheyGet } from './WhatTheyGet.tsx';

// shortcut: English only, as the other money on screen (decision pack, job cards); use the viewer's locale when Arabic ships.
const money = (m: { amountMinor: number; currency: 'AED' }) => formatMoney(m, defaultLocale);
const sellsChecksAbove = (plan: Pick<Plan, 'features'> | undefined) => {
  const checks = plan?.features['evidence.checks'];
  return checks?.kind === 'number' && !!checks.overage;
};
const seeWorkspace = (id: string) => (chunks: ReactNode) => (
  <Link href={companyTabHref(id, 'subscription') as Route} className="font-bold underline">
    {chunks}
  </Link>
);
const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * "Create a subscription" at /ops/billing/new (AIV-P5-028), from artboards A-SubNew and A-SubNewRC. Deviations from it, each with
 * its reason (the same list is in the PR body):
 * - Preview lines. "The subscription starts on the date shown. Members can join at once." keeps its first sentence only
 *   ("Members can join at once": workspace entitlements, AIV-P5-042, #1356, read no subscription yet). Not drawn:
 *   "The workspace admin, or the candidate, receives a confirmation email with the plan and price." (the workspace admin's
 *   email: #1413, AIV-P5-078, which also covers the sent state's "and the customer has been emailed"; the candidate's: no
 *   ticket); "The candidate is emailed that Plus is active and when it ends." (no email template or artboard exists for it:
 *   no ticket); "The first invoice or receipt is created on the start date and listed below." (invoices are AIV-P5-047,
 *   #1374). The page says "No email is sent and no invoice is created yet." instead, and the sent state says
 *   "Subscription created." without "and the customer has been emailed", so the ticket's Gherkin "the workspace admin is
 *   emailed" is not met (#1413, AIV-P5-078). A candidate's first line reads "Plus is on for the account ending {ending}
 *   through {date}." (the account is named by its id ending, never by name or email).
 * - The sent state links to the workspace ("See the workspace", AIV-P2-238), not the board's "See it in Billing", and
 *   "Cancel" goes to Plans. The console sidebar group "Billing and plans" is AIV-P5-053 (#1380).
 * - The "First invoice" panel appears after "Preview", not live above it: the server computes it (it never trusts a client
 *   number) and the preview is the one call that asks it. Amounts read "AED 1,450" and "AED 1,522.50", not "AED 1,450.00":
 *   the shared money format prints a whole amount without decimals ("AED 49").
 * - No "Its trial ends on 28 Nov." after "Search by name." and no "The day after the trial ends." under "Starts on": the
 *   directory holds no trial dates (no ticket). "Starts on" defaults to today.
 * - The workspace field is a search box with a list of matches to pick from, not the board's single text field.
 * - Billing period reads "Monthly" and "Yearly" without the board's "Yearly, 2 months free": a free-months claim is not
 *   stored and would be invented. Only the periods the chosen plan is sold for are offered.
 * - Payment offers "Invoice, due in 30 days" only: "Card on file" needs Stripe (AIV-P4-004, AIV-P4-005), which is not built.
 * - The VAT is not chosen: the server reads it from the workspace's billing country (AIV-P5-074), so the "VAT:" line under the
 *   workspace says where it comes from, and the preview names the country and the treatment. It reads "Reverse charge",
 *   not "Outside the GCC, reverse charge": the master does not say who is in the GCC.
 * - Not drawn: the discount code (no discount master exists: no ticket); "Enterprise, priced by agreement" in the plan list
 *   and "Plus, monthly, charged to their card" (#1405, AIV-P5-076; Stripe); the "Ask Credalent" panel (AIV-P5-064).
 * - The candidate is chosen by account id: the label reads "Candidate account id", not "Candidate account", and the field
 *   takes an id, not the board's `candidate.4471@example.com`, because the console never takes or shows a candidate's name
 *   or email (ADR-012 point 7). The hint "The account must already exist." is the board's. The reason has a hint the
 *   board lacks, "Do not write the candidate’s name or email: the
 *   reason is kept in the audit log.", because an audit note outlives a deletion request.
 * - "Plus stops on the end date" reads "Plus stops after the end date": Plus is on through its last day (the end date is
 *   the last day), and stops at the start of the next. Complimentary Plus is the only Plus plan offered.
 * - The reason's error reads "Reason (required, kept in the audit log). At least 10 characters." (the ticket's text and the
 *   shared minimum length of a reason). A reason with an email address or a phone number is refused with "Do not
 *   write a name, an email address or a phone number: the reason is kept in the audit log." (the board has no such
 *   check: an audit note outlives a deletion request).
 * - Dates are native date fields, not the board's text "1 Dec 2026". The breadcrumb starts at "Plans", the menu's section (AIV-P1-764); "Billing" was text, not a link (#1380).
 * - The preview is the shared PreviewBanner under the form and closes when a field changes, so a stale preview is never the
 *   one created; after creating, the message replaces the form, so a second click cannot create twice. The form shows the
 *   first problem only.
 *
 * "What they get" and "What changes on the next invoice" (AIV-P5-041, artboard 5.3 APlanFeatures) are in `WhatTheyGet`,
 * with their own deviations there. The reason is required for every workspace subscription (ADR-023 point 8), a field the
 * artboard does not draw.
 */
export function SubscriptionForm(view: SubscriptionFormView) {
  const t = useTranslations('ops.subscriptions');
  const treatment = useTranslations('ops.countries.treatment');
  const placeholder = useTranslations('ops.countries.placeholder');
  const held = useTranslations('ops.countries.preview');
  const base = useId();
  const { values, errors } = view;
  const workspace = values.kind === 'workspace';
  const id = (field: string) => `${base}-${field}`;
  const error = (field: FormField) => {
    const code = errors[field];
    return code ? t(`errors.${code}`) : undefined;
  };
  const aria = (field: FormField, describedBy: string) => ({
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': describedBy || undefined,
  });
  const plan = view.plans.find((candidate) => candidate.id === values.planId);

  const header = (
    <PageHeader
      breadcrumb={
        <Breadcrumb
          label={t('breadcrumb.label')}
          items={[
            <Link key="1" href="/ops/billing/plans">
              {t('breadcrumb.plans')}
            </Link>,
            t('title'),
          ]}
        />
      }
      title={t('title')}
      description={t('description')}
    />
  );

  if (view.step === 'created')
    return (
      <>
        {header}
        <SuccessBanner>
          {workspace
            ? t.rich('created.workspace', {
                link: seeWorkspace(values.workspace?.id ?? ''),
              })
            : t('created.candidate', { ending: idEnding(values.accountId.trim()), date: dayOf(values.endsOn) })}
        </SuccessBanner>
      </>
    );

  const previewing = view.step === 'preview';
  const { invoice } = view;
  const reverseCharge = invoice?.vatTreatment === 'reverse_charge';
  return (
    <>
      {header}
      <form
        ref={view.formRef}
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!previewing) void view.onPreview();
        }}
      >
        <Card title={t('details')} level={2}>
          <div className="flex flex-col gap-4">
            <SegmentedControl
              legend={t('for')}
              value={values.kind}
              onValueChange={(value) => view.onKindChange(value === 'candidate' ? 'candidate' : 'workspace')}
              options={[
                { value: 'workspace', label: t('kinds.workspace') },
                { value: 'candidate', label: t('kinds.candidate') },
              ]}
            />
            {workspace ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2 sm:col-span-2">
                  <FieldRow
                    id={id('workspace')}
                    label={t('form.workspace')}
                    hint={
                      values.workspace ? t('form.chosen', { name: values.workspace.name }) : t('form.workspaceHint')
                    }
                    error={error('workspace')}
                  >
                    {(d) => (
                      <div className="flex gap-2">
                        <ToolbarSearch
                          id={id('workspace')}
                          label={t('form.workspace')}
                          value={view.search.query}
                          onChange={(e) => view.search.onQueryChange(e.target.value)}
                          onKeyDown={(e) => {
                            // Enter searches; it must not preview the form.
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void view.search.onSearch();
                            }
                          }}
                          {...aria('workspace', d)}
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={view.search.searching}
                          onClick={() => void view.search.onSearch()}
                        >
                          {view.search.searching ? t('form.searching') : t('form.search')}
                        </Button>
                      </div>
                    )}
                  </FieldRow>
                  {view.search.failed && (
                    <div role="alert">
                      <FieldError id="subscription-search-failed">{t('form.searchFailed')}</FieldError>
                    </div>
                  )}
                  {view.search.results &&
                    (view.search.results.length === 0 ? (
                      <output className="block text-meta text-text-2">{t('form.noResults')}</output>
                    ) : (
                      <ul aria-label={t('form.resultsLabel')} className="flex flex-wrap gap-2">
                        {view.search.results.map((result) => (
                          <li key={result.id}>
                            <Button type="button" variant="secondary" onClick={() => view.search.onPick(result)}>
                              {`${result.name} · ${shortId(result.id)}`}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    ))}
                </div>
                <FieldRow id={id('plan')} label={t('form.plan')} error={error('plan')}>
                  {(d) =>
                    view.plans.length === 0 ? (
                      <p className="text-meta text-text-2">{t('form.noPlans')}</p>
                    ) : (
                      <Select
                        id={id('plan')}
                        value={values.planId}
                        onChange={(e) => view.onPlanChange(e.target.value)}
                        {...aria('plan', d)}
                      >
                        {view.plans.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.membersIncluded === 'unlimited'
                              ? t('form.planOptionAny', { name: option.name })
                              : t('form.planOption', { name: option.name, count: option.membersIncluded ?? 0 })}
                          </option>
                        ))}
                      </Select>
                    )
                  }
                </FieldRow>
                <FieldRow
                  id={id('members')}
                  label={t('form.members')}
                  hint={
                    plan && plan.membersIncluded !== 'unlimited'
                      ? t('form.membersHint', { plan: plan.name, count: plan.membersIncluded ?? 0 })
                      : undefined
                  }
                  error={error('members')}
                >
                  {(d) => (
                    <Input
                      id={id('members')}
                      required
                      inputMode="numeric"
                      value={values.members}
                      onChange={(e) => view.onChange('members', e.target.value)}
                      {...aria('members', d)}
                    />
                  )}
                </FieldRow>
                <FieldRow id={id('period')} label={t('form.period')} error={error('period')}>
                  {(d) => (
                    <Select
                      id={id('period')}
                      value={values.period}
                      onChange={(e) => view.onChange('period', e.target.value === 'yearly' ? 'yearly' : 'monthly')}
                      {...aria('period', d)}
                    >
                      {(periodsOf(plan).length > 0 ? periodsOf(plan) : (['monthly', 'yearly'] as const)).map(
                        (period) => (
                          <option key={period} value={period}>
                            {t(`form.periods.${period}`)}
                          </option>
                        ),
                      )}
                    </Select>
                  )}
                </FieldRow>
                <FieldRow id={id('startsOn')} label={t('form.startsOn')} error={error('startsOn')}>
                  {(d) => (
                    <Input
                      id={id('startsOn')}
                      type="date"
                      required
                      value={values.startsOn}
                      onChange={(e) => view.onChange('startsOn', e.target.value)}
                      {...aria('startsOn', d)}
                    />
                  )}
                </FieldRow>
                <FieldRow id={id('payment')} label={t('form.payment')} error={error('payment')}>
                  {(d) => (
                    <Select id={id('payment')} value="invoice" onChange={() => undefined} {...aria('payment', d)}>
                      <option value="invoice">{t('form.paymentInvoice', { days: INVOICE_DUE_DAYS })}</option>
                    </Select>
                  )}
                </FieldRow>
                <div className="flex flex-col gap-2">
                  <span className="text-label text-text">{t('form.vat')}</span>
                  <span className="text-body text-text">{t('form.vatAuto')}</span>
                  <Link
                    href="/ops/billing/countries"
                    className="inline-flex min-h-11 items-center self-start font-bold text-action-text underline"
                  >
                    {t('form.vatLink')}
                  </Link>
                </div>
                <WhatTheyGet
                  {...view}
                  name={values.workspace?.name ?? null}
                  planName={plan?.name ?? null}
                  error={error}
                />
                <div className="sm:col-span-2">
                  <FieldRow
                    id={id('reason')}
                    label={t('form.reason')}
                    hint={t('form.workspaceReasonHint')}
                    error={error('reason')}
                  >
                    {(d) => (
                      <Input
                        id={id('reason')}
                        required
                        maxLength={500}
                        value={values.reason}
                        onChange={(e) => view.onChange('reason', e.target.value)}
                        {...aria('reason', d)}
                      />
                    )}
                  </FieldRow>
                </div>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <FieldRow
                  id={id('accountId')}
                  label={t('form.accountId')}
                  hint={t('form.accountHint')}
                  error={error('accountId')}
                >
                  {(d) => (
                    <Input
                      id={id('accountId')}
                      required
                      autoComplete="off"
                      value={values.accountId}
                      onChange={(e) => view.onChange('accountId', e.target.value)}
                      {...aria('accountId', d)}
                    />
                  )}
                </FieldRow>
                <FieldRow id={id('candidatePlan')} label={t('form.candidatePlan')}>
                  {(d) => (
                    <Select id={id('candidatePlan')} value="plus" onChange={() => undefined} aria-describedby={d}>
                      <option value="plus">{t('form.plusComplimentary')}</option>
                    </Select>
                  )}
                </FieldRow>
                <FieldRow
                  id={id('endsOn')}
                  label={t('form.endsOn')}
                  hint={t('form.endsOnHint')}
                  error={error('endsOn')}
                >
                  {(d) => (
                    <Input
                      id={id('endsOn')}
                      type="date"
                      required
                      value={values.endsOn}
                      onChange={(e) => view.onChange('endsOn', e.target.value)}
                      {...aria('endsOn', d)}
                    />
                  )}
                </FieldRow>
                <FieldRow
                  id={id('reason')}
                  label={t('form.reason')}
                  hint={t('form.reasonHint')}
                  error={error('reason')}
                >
                  {(d) => (
                    <Input
                      id={id('reason')}
                      required
                      maxLength={500}
                      value={values.reason}
                      onChange={(e) => view.onChange('reason', e.target.value)}
                      {...aria('reason', d)}
                    />
                  )}
                </FieldRow>
                <p className="text-meta text-text-2 sm:col-span-2">{t('form.candidateNote')}</p>
              </div>
            )}
          </div>
        </Card>
        {previewing ? (
          <div ref={revealHeading}>
            <PreviewBanner
              level={2}
              title={t('previewTitle')}
              confirmLabel={t('create')}
              pendingLabel={t('creating')}
              cancelLabel={t('back')}
              errorMessage={t('errors.failed')}
              onConfirm={view.onCreate}
              onCancel={view.onBack}
            >
              <div className="flex flex-col gap-3">
                {invoice && (
                  <>
                    <h3 id={`${base}-invoice`} className="text-card text-text">
                      {t('invoice.title')}
                    </h3>
                    <dl aria-labelledby={`${base}-invoice`} className="flex max-w-96 flex-col gap-2">
                      <div className="flex justify-between gap-4">
                        <dt className="text-meta text-text-2">{t('invoice.country')}</dt>
                        <dd className="text-body text-text">{invoice.country}</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-meta text-text-2">{t('invoice.vatLabel')}</dt>
                        <dd className="text-body text-text">
                          {treatment(invoice.vatTreatment, { rate: invoice.vatRateBp / 10_000 })}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-meta text-text-2">
                          {t('invoice.line', {
                            plan: invoice.planName,
                            period: t(`periodShort.${invoice.period}`),
                            count: invoice.members,
                          })}
                        </dt>
                        <dd className="font-mono text-body text-text">{money(invoice.base)}</dd>
                      </div>
                      {invoice.extra && (
                        <div className="flex justify-between gap-4">
                          <dt className="text-meta text-text-2">
                            {t('invoice.extra', { count: invoice.extra.count })}
                          </dt>
                          <dd className="font-mono text-body text-text">{money(invoice.extra.amount)}</dd>
                        </div>
                      )}
                      {invoice.addOns.map((line) => (
                        <div key={line.key} className="flex justify-between gap-4">
                          <dt className="text-meta text-text-2">{line.label}</dt>
                          <dd className="font-mono text-body text-text">{money(line.amount)}</dd>
                        </div>
                      ))}
                      <div className="flex justify-between gap-4">
                        <dt className="text-meta text-text-2">{t('invoice.net')}</dt>
                        <dd className="font-mono text-body text-text">{money(invoice.net)}</dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-meta text-text-2">
                          {reverseCharge
                            ? t('invoice.vatReverseCharge')
                            : t('invoice.vat', { rate: invoice.vatRateBp / 10_000 })}
                        </dt>
                        <dd className="font-mono text-body text-text">{money(invoice.vat)}</dd>
                      </div>
                      <div className="flex justify-between gap-4 border-t border-border pt-2">
                        <dt className="text-body font-bold text-text">
                          {t('invoice.total', { date: dayOf(invoice.dueOn) })}
                        </dt>
                        <dd className="font-mono text-body font-bold text-text">{money(invoice.total)}</dd>
                      </div>
                    </dl>
                    {reverseCharge && (
                      <>
                        <ReverseChargePlaceholder label={placeholder('label')} text={placeholder('text')} />
                        <p className="text-body text-text">{held('held', { country: invoice.country })}</p>
                      </>
                    )}
                    <h3 className="text-card text-text">{t('next.title')}</h3>
                    <p className="text-body text-text">
                      {[
                        t('next.part', { label: invoice.planName, amount: money(invoice.base) }),
                        ...(invoice.extra
                          ? [t('next.extra', { count: invoice.extra.count, amount: money(invoice.extra.amount) })]
                          : []),
                        ...invoice.addOns.map((line) =>
                          t('next.part', { label: line.label, amount: money(line.amount) }),
                        ),
                      ].join(' · ')}{' '}
                      {t(`next.total.${invoice.period}`, {
                        // What the lines add up to: the price as the plan states it, with or without VAT.
                        amount: money(plan?.vat === 'included' ? invoice.total : invoice.net),
                        vat: plan?.vat ?? 'excluded',
                        // Only a plan that sells checks above the quota can add them to an invoice (AIV-P5-081).
                        overage: String(sellsChecksAbove(plan)),
                      })}
                    </p>
                    {Object.entries(values.overrides).length > 0 && (
                      <ul
                        aria-label={t('next.agreed')}
                        className="flex list-disc flex-col gap-1 ps-5 text-body text-text"
                      >
                        {Object.entries(values.overrides).map(([key, draft]) => (
                          <li key={key}>
                            {t('next.override', {
                              label: view.rows.find((row) => row.key === key)?.label ?? key,
                              value: draft.value,
                              date: dayOf(draft.endsOn),
                            })}
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
                <ul className="flex list-disc flex-col gap-1 ps-5 text-body text-text">
                  <li>
                    {workspace
                      ? t('previewItems.starts')
                      : t('previewItems.plus', {
                          ending: idEnding(values.accountId.trim()),
                          date: dayOf(values.endsOn),
                        })}
                  </li>
                  <li>{t('previewItems.audit')}</li>
                  <li>{t('previewItems.notYet')}</li>
                </ul>
                {view.failure && (
                  <div role="alert">
                    <FieldError id="subscription-failure">{t(`errors.${view.failure}`)}</FieldError>
                  </div>
                )}
              </div>
            </PreviewBanner>
          </div>
        ) : (
          <>
            {view.failure && (
              <div role="alert">
                <FieldError id="subscription-failure">{t(`errors.${view.failure}`)}</FieldError>
              </div>
            )}
            <ButtonRow
              cancel={
                <Link href="/ops/billing/plans" className={buttonClassName('ghost')}>
                  {t('cancel')}
                </Link>
              }
              main={
                <Button type="submit" variant="primary" disabled={view.previewing}>
                  {view.previewing ? t('previewing') : t('preview')}
                </Button>
              }
            />
          </>
        )}
      </form>
    </>
  );
}
