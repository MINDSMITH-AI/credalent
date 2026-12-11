'use client';

import { formatMoney, defaultLocale } from '@credalent/i18n';
import { useTranslations } from '@credalent/i18n/react';
import {
  Button,
  buttonClassName,
  Card,
  Input,
  PageHeader,
  SegmentedControl,
  Select,
  SuccessBanner,
} from '@credalent/ui';
import Link from 'next/link';
import { useId } from 'react';
import {
  idEnding,
  INVOICE_DUE_DAYS,
  periodsOf,
  type FormField,
  type SubscriptionFormView,
} from '../domain/subscriptions.ts';
import { shortId } from '../domain/workspaces.ts';
import { FieldRow } from './FieldRow.tsx';

const SEPARATOR = '/';
// shortcut: English only, as the other money on screen (decision pack, job cards); use the viewer's locale when Arabic ships.
const money = (m: { amountMinor: number; currency: 'AED' }) => formatMoney(m, defaultLocale);
const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * "Create a subscription" at /ops/billing/new (AIV-P5-028), from artboard 2.5 (ASubNew). Deviations from it, each with
 * its reason (the same list is in the PR body):
 * - The preview's four lines are cut to what is true today. Not drawn: "Members can join at once" (workspace entitlements,
 *   AIV-P5-042, #1356, read no subscription yet); "The workspace admin, or the candidate, receives a confirmation email"
 *   and "The candidate is emailed that Plus is active" (no email template or artboard exists for it: no ticket); "The first
 *   invoice or receipt is created on the start date and listed below" (invoices are AIV-P5-047, #1374). The page says
 *   "No email is sent and no invoice is created yet." instead, and the sent state does not say "the customer has been
 *   emailed".
 * - "See it in Billing" is not a link: the Billing page is AIV-P5-053 (#1380) and subscriptions list AIV-P5-017 (#298).
 * - Amounts read "AED 1,450" and "AED 1,522.50", not the board's "AED 1,450.00": the shared money format prints a whole amount
 *   without decimals ("AED 49"), as everywhere else on screen.
 * - The "First invoice" panel appears after "Preview", not live above it: the server computes it (it never trusts a
 *   client number) and the preview is the one call that asks it.
 * - The workspace hint reads "Search by name." without the board's "Its trial ends on 28 Nov.", and "Starts on" has no
 *   "The day after the trial ends." default: the directory holds no trial dates. It starts today unless changed.
 * - The workspace field is a search box with a list of matches to pick from, not the board's single text field.
 * - Billing period reads "Monthly" and "Yearly" without the board's "Yearly, 2 months free": a free-months claim is not
 *   stored and would be invented. Only the periods the chosen plan is sold for are offered.
 * - Payment offers "Invoice, due in 30 days" only: a card on file needs Stripe (AIV-P4-004, AIV-P4-005), which is not built.
 *   The VAT field reads "UAE", not "UAE, 5%": the rate is read from the master data on the server, and the preview shows it.
 * - Not drawn: the discount code (no discount master exists: no ticket); "Enterprise, priced by agreement" in the plan
 *   list and "Plus, monthly, charged to their card" (#1405, AIV-P5-076; Stripe); the "Ask Credalent" panel (AIV-P5-064).
 * - The candidate is chosen by account id, not the board's `candidate.4471@example.com`: the console never takes or shows
 *   a candidate's name or email (ADR-012 point 7). After creating, the account is shown by its last four characters only.
 * - Dates are native date fields, not the board's text "1 Dec 2026".
 * - The breadcrumb's "Billing" is text, and "Cancel" goes to Plans, not Billing: the Billing page is AIV-P5-053 (#1380).
 * - The preview opens under the form and closes when a field changes, so a stale preview is never the one created; after
 *   creating, the message replaces the form, so a second click cannot create twice. The form shows the first problem only.
 */
export function SubscriptionForm(view: SubscriptionFormView) {
  const t = useTranslations('ops.subscriptions');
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
        <nav aria-label={t('breadcrumb.label')} className="flex flex-wrap gap-1.5 text-meta text-text-2">
          <span>{t('breadcrumb.billing')}</span>
          <span aria-hidden="true">{SEPARATOR}</span>
          <span aria-current="page">{t('title')}</span>
        </nav>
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
            ? t('created.workspace')
            : t('created.candidate', { ending: idEnding(values.accountId.trim()), date: dayOf(values.endsOn) })}
        </SuccessBanner>
      </>
    );

  const previewing = view.step === 'preview';
  const { invoice } = view;
  return (
    <>
      {header}
      <form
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
                        <Input
                          id={id('workspace')}
                          type="search"
                          value={view.search.query}
                          placeholder={t('form.searchLabel')}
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
                    <p role="alert" className="text-meta font-semibold text-err-text">
                      {t('form.searchFailed')}
                    </p>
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
                            {t('form.planOption', { name: option.name, count: option.membersIncluded ?? 0 })}
                          </option>
                        ))}
                      </Select>
                    )
                  }
                </FieldRow>
                <FieldRow
                  id={id('members')}
                  label={t('form.members')}
                  hint={plan ? t('form.membersHint', { plan: plan.name, count: plan.membersIncluded ?? 0 }) : undefined}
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
                <FieldRow id={id('vat')} label={t('form.vat')} hint={t('form.vatHint')}>
                  {(d) => (
                    <Select id={id('vat')} value="ae" onChange={() => undefined} aria-describedby={d}>
                      <option value="ae">{t('form.vatUae')}</option>
                    </Select>
                  )}
                </FieldRow>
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
                <FieldRow id={id('reason')} label={t('form.reason')} error={error('reason')}>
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
          <section
            aria-label={t('previewTitle')}
            className="flex flex-col gap-3 rounded-control border border-text p-4"
          >
            <h2 className="text-body font-semibold text-text">{t('previewTitle')}</h2>
            {invoice && (
              <dl aria-label={t('invoice.title')} className="flex max-w-96 flex-col gap-1.5">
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
                    <dt className="text-meta text-text-2">{t('invoice.extra', { count: invoice.extra.count })}</dt>
                    <dd className="font-mono text-body text-text">{money(invoice.extra.amount)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <dt className="text-meta text-text-2">{t('invoice.vat', { rate: invoice.vatRateBp / 10_000 })}</dt>
                  <dd className="font-mono text-body text-text">{money(invoice.vat)}</dd>
                </div>
                <div className="flex justify-between gap-4 border-t border-border pt-1.5">
                  <dt className="text-body font-semibold text-text">
                    {t('invoice.total', { date: dayOf(invoice.dueOn) })}
                  </dt>
                  <dd className="font-mono text-body font-semibold text-text">{money(invoice.total)}</dd>
                </div>
              </dl>
            )}
            <ul className="flex list-disc flex-col gap-1 ps-5 text-body text-text">
              <li>
                {workspace
                  ? t('previewItems.starts', { date: dayOf(values.startsOn) })
                  : t('previewItems.plus', { ending: idEnding(values.accountId.trim()), date: dayOf(values.endsOn) })}
              </li>
              <li>{t('previewItems.audit')}</li>
              <li>{t('previewItems.notYet')}</li>
            </ul>
            {view.failure && (
              <p role="alert" className="text-meta font-semibold text-err-text">
                {t(`errors.${view.failure}`)}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="primary" disabled={view.creating} onClick={() => void view.onCreate()}>
                {view.creating ? t('creating') : t('create')}
              </Button>
              <Button type="button" variant="ghost" onClick={view.onBack}>
                {t('back')}
              </Button>
            </div>
          </section>
        ) : (
          <>
            {view.failure && (
              <p role="alert" className="text-meta font-semibold text-err-text">
                {t(`errors.${view.failure}`)}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="primary" disabled={view.previewing}>
                {view.previewing ? t('previewing') : t('preview')}
              </Button>
              <Link href="/ops/billing/plans" className={buttonClassName('ghost')}>
                {t('cancel')}
              </Link>
            </div>
          </>
        )}
      </form>
    </>
  );
}
