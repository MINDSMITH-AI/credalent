'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Input, SegmentedControl } from '@credalent/ui';
import { useId, type ReactNode } from 'react';
import type { Feature, FormErrors, PlanFormValues } from '../domain/plans.ts';
import { FieldRow } from './FieldRow.tsx';

/**
 * A workspace plan's features, one row per feature of the master (AIV-P5-040): a number for a limit or a monthly quota,
 * Off or On for a switch, and Add-on with its price where the feature can be sold apart. Members and Live jobs are the
 * plan's own fields above, so they are not repeated here.
 */
export function PlanFeatureFields({
  features,
  values,
  errors,
  masterCount,
  onFeatureChange,
  onAddonPriceChange,
  masterLink,
}: {
  features: Feature[];
  values: Pick<PlanFormValues, 'features' | 'addonPrices'>;
  errors: NonNullable<FormErrors['features']> | undefined;
  masterCount: number;
  onFeatureChange: (key: string, value: string) => void;
  onAddonPriceChange: (key: string, value: string) => void;
  masterLink: (chunks: ReactNode) => ReactNode;
}) {
  const t = useTranslations('ops.plans');
  const base = useId();
  if (features.length === 0) return null;
  return (
    <fieldset className="flex flex-col gap-3 sm:col-span-2">
      <legend className="text-body font-semibold text-text">{t('form.features.legend')}</legend>
      <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
        {features.map((feature) => {
          const id = `${base}-${feature.key}`;
          const code = errors?.[feature.key];
          const message = code && t(`form.errors.${code}`);
          const monthly = feature.type === 'monthly_quota';
          const keyLine = (
            <>
              <span className="font-mono">{feature.key}</span>
              {monthly && ` · ${t('form.features.monthly')}`}
            </>
          );
          if (feature.type === 'limit' || monthly)
            return (
              <FieldRow key={feature.key} id={id} label={feature.label} error={message || undefined}>
                {(describedBy) => (
                  <>
                    <Input
                      id={id}
                      inputMode="numeric"
                      value={values.features[feature.key] ?? ''}
                      onChange={(e) => onFeatureChange(feature.key, e.target.value)}
                      aria-invalid={message ? true : undefined}
                      aria-describedby={[`${id}-key`, describedBy].filter(Boolean).join(' ')}
                    />
                    <p id={`${id}-key`} className="text-meta text-text-2">
                      {keyLine}
                    </p>
                  </>
                )}
              </FieldRow>
            );
          const choice = values.features[feature.key] ?? 'off';
          const options = [
            { value: 'off', label: t('form.features.choices.off') },
            { value: 'on', label: t('form.features.choices.on') },
            ...(feature.type === 'on_off' ? [] : [{ value: 'addon', label: t('form.features.choices.addon') }]),
          ];
          return (
            <div key={feature.key} className="flex flex-col gap-1.5">
              <SegmentedControl
                legend={feature.label}
                value={choice}
                onValueChange={(value) => onFeatureChange(feature.key, value)}
                options={options}
                {...(message ? { 'aria-invalid': true } : {})}
                aria-describedby={[`${id}-key`, message ? `${id}-error` : ''].filter(Boolean).join(' ')}
              />
              <p id={`${id}-key`} className="text-meta text-text-2">
                {keyLine}
              </p>
              {choice === 'addon' && (
                <FieldRow id={`${id}-price`} label={t('form.features.addonPrice')}>
                  {(describedBy) => (
                    <Input
                      id={`${id}-price`}
                      inputMode="decimal"
                      value={values.addonPrices[feature.key] ?? ''}
                      onChange={(e) => onAddonPriceChange(feature.key, e.target.value)}
                      aria-invalid={code === 'feature_addon_price' ? true : undefined}
                      aria-describedby={
                        [describedBy, code === 'feature_addon_price' ? `${id}-error` : ''].filter(Boolean).join(' ') ||
                        undefined
                      }
                    />
                  )}
                </FieldRow>
              )}
              {message && (
                <p id={`${id}-error`} role="alert" className="text-meta font-semibold text-err-text">
                  {message}
                </p>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-meta text-text-2">{t.rich('form.features.note', { count: masterCount, link: masterLink })}</p>
    </fieldset>
  );
}
