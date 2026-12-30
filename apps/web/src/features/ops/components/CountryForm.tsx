'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Button, Card, Field, FormFooter, Input, Note, SegmentedControl, Textarea } from '@credalent/ui';
import { HOME_COUNTRY, type CountriesView, type CountryField } from '../domain/countries.ts';
import { atNoon } from '../domain/invoices.ts';
import { useTreatment } from './CountryParts.tsx';

/** Add a country, a new rate, or retire one (A-CountriesAdd, A-CountriesRate, A-CountriesRetire). Nothing is saved here. */
export function CountryForm({
  choice,
  current,
  name,
  values,
  errors,
  today,
  onChange,
  onCancel,
  onPreview,
}: CountriesView) {
  const t = useTranslations('ops.countries.form');
  const e = useTranslations('ops.countries.errors');
  const treatment = useTreatment();
  const wrong = Object.values(errors).filter(Boolean).length;
  const error = (field: CountryField) => errors[field] && e(errors[field]);
  return (
    <form
      className="flex max-w-3xl flex-col gap-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onPreview();
      }}
    >
      {wrong > 0 && <Note tone="err" role="alert" lead={t('fix', { count: wrong })} />}
      <Card>
        <div className="flex flex-col gap-4">
          {current ? (
            <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-body">
              <dt className="text-text-2">{t('country')}</dt>
              <dd className="font-bold">{current.label}</dd>
              <dt className="text-text-2">{t('today')}</dt>
              <dd>
                {t(current.status === 'scheduled' ? 'ruleLater' : 'rule', {
                  treatment: treatment(current),
                  version: current.version,
                  date: atNoon(current.effectiveFrom),
                })}
              </dd>
            </dl>
          ) : (
            <Field label={t('code')} help={name ?? t('codeHint')} error={error('countryKey')}>
              {(control) => (
                <Input
                  {...control}
                  className="max-w-32"
                  autoComplete="off"
                  maxLength={2}
                  value={values.countryKey}
                  onChange={(event) => onChange('countryKey', event.target.value.toUpperCase())}
                />
              )}
            </Field>
          )}
          {choice.kind !== 'retire' && (
            <>
              {current?.countryKey !== HOME_COUNTRY && (
                <SegmentedControl
                  legend={t('treatment')}
                  value={values.treatment}
                  onValueChange={(value) => onChange('treatment', value)}
                  options={[
                    { value: 'standard', label: t('standard') },
                    { value: 'reverse_charge', label: t('reverse_charge') },
                  ]}
                />
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                {values.treatment === 'standard' && (
                  <Field label={t('percent')} error={error('rate')}>
                    {(control) => (
                      <Input
                        {...control}
                        inputMode="decimal"
                        maxLength={7}
                        value={values.rate}
                        onChange={(event) => onChange('rate', event.target.value)}
                      />
                    )}
                  </Field>
                )}
                <dl className="flex flex-col gap-2">
                  <dt className="text-label">{t('currency')}</dt>
                  <dd className="flex min-h-11 items-center text-body">{current?.currency ?? 'AED'}</dd>
                </dl>
                <Field
                  label={t('effectiveFrom')}
                  help={t('todayIs', { date: atNoon(today) })}
                  error={error('effectiveFrom')}
                >
                  {(control) => (
                    <Input
                      {...control}
                      type="date"
                      min={today}
                      value={values.effectiveFrom}
                      onChange={(event) => onChange('effectiveFrom', event.target.value)}
                    />
                  )}
                </Field>
              </div>
            </>
          )}
          <Field label={t('reason')} help={t('reasonHint')} error={error('reason')}>
            {(control) => (
              <Textarea
                {...control}
                rows={2}
                maxLength={500}
                value={values.reason}
                onChange={(event) => onChange('reason', event.target.value)}
              />
            )}
          </Field>
        </div>
      </Card>
      <FormFooter
        cancel={
          <Button variant="ghost" onClick={onCancel}>
            {t('cancel')}
          </Button>
        }
        main={
          <Button type="submit" variant="primary">
            {t('preview')}
          </Button>
        }
      />
    </form>
  );
}
