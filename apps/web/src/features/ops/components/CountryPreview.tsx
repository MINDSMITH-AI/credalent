'use client';

import { zoneLabel } from '@credalent/i18n';
import { useTimeZone, useTranslations } from '@credalent/i18n/react';
import { Button, Card, Chip, FormFooter, Note } from '@credalent/ui';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import type { CountriesView } from '../domain/countries.ts';
import { atNoon } from '../domain/invoices.ts';
import { CountryStatus, useTreatment, useWho } from './CountryParts.tsx';
import { ReverseChargePlaceholder } from './ReverseChargePlaceholder.tsx';

/** What one save changes, before it is saved (A-CountriesPreview), and who saved first when someone did (A-CountriesConflict). */
export function CountryPreview({ choice, current, name, request, ...view }: CountriesView) {
  const t = useTranslations('ops.countries');
  const treatment = useTreatment();
  const who = useWho();
  const zone = zoneLabel(useTimeZone());
  if (!request) return null;
  const { staleBy } = view;
  const country = name ?? request.countryKey;
  const date = atNoon(request.effectiveFrom);
  const before = current && treatment(current);
  const reverseCharge = choice.kind !== 'retire' && request.treatment === 'reverse_charge';
  const status = choice.kind === 'retire' ? 'retired' : request.effectiveFrom > view.today ? 'scheduled' : 'active';
  const rows: [string, ReactNode][] = [
    [t('form.country'), t('preview.country', { name: country, code: request.countryKey.toUpperCase() })],
    ...(choice.kind === 'retire'
      ? ([
          [t('preview.now'), current && t(`status.${current.status}`)],
          [t('preview.after'), t('preview.retired')],
        ] as [string, ReactNode][])
      : ([
          [t('preview.now'), before ?? t('preview.notListed')],
          [t('preview.after'), treatment(request)],
          [t('form.effectiveFrom'), t('date', { date })],
        ] as [string, ReactNode][])),
    [t('form.currency'), current?.currency ?? 'AED'],
    [t('preview.status'), <CountryStatus key="status" status={status} />],
    [t('preview.version'), view.nextVersion],
    [t('form.reason'), request.reason],
    [t('preview.savedBy'), view.operator || t('preview.you')],
  ];
  const lines = {
    add: [t('preview.addUses', { date, country }), t('preview.others')],
    rate: [
      t('preview.rateKeeps', { date, before: before ?? '' }),
      t('preview.rateStays', { version: current?.version ?? 0 }),
    ],
    retire: [
      t('preview.retireNone', { country }),
      ...view.scheduled.map((row) =>
        t('preview.retireDrops', { rate: treatment(row), date: atNoon(row.effectiveFrom) }),
      ),
      t('preview.retireKeeps'),
    ],
  }[choice.kind];
  return (
    <div className="flex max-w-3xl flex-col gap-4">
      {staleBy && (
        <Note tone="err" role="alert" lead={t('stale.title')}>
          {t('stale.body', { name: who(staleBy.name), version: staleBy.version, at: staleBy.at, zone })}
        </Note>
      )}
      <Card
        level={2}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {t('preview.title')}
            <Chip>{t('preview.notSaved')}</Chip>
          </span>
        }
      >
        <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-body wrap-anywhere">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-text-2">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card level={2} title={t('preview.what')}>
        <div className="flex flex-col gap-4">
          <ul className="flex flex-col gap-2 text-body">
            {[...lines, ...(reverseCharge ? [t('preview.held', { country })] : []), t('preview.audit')].map((line) => (
              <li key={line} className="flex items-start gap-2">
                <Check aria-hidden="true" className="mt-1 size-4 shrink-0 text-ok-text" />
                {line}
              </li>
            ))}
          </ul>
          {reverseCharge && <ReverseChargePlaceholder label={t('placeholder.label')} text={t('placeholder.text')} />}
        </div>
      </Card>
      <FormFooter
        error={view.failed && t('errors.failed')}
        cancel={
          <Button variant="ghost" onClick={view.onBack}>
            {t('preview.back')}
          </Button>
        }
        main={
          staleBy ? (
            <Button variant="primary" onClick={view.onLoadLatest}>
              {t('stale.load')}
            </Button>
          ) : (
            <Button variant="primary" disabled={view.saving} onClick={view.onSave}>
              {t(view.saving ? 'preview.saving' : 'preview.save')}
            </Button>
          )
        }
      />
    </div>
  );
}
