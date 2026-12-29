import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { usePending } from '@/features/pending';
import {
  checkCountry,
  countryKeyOf,
  EMPTY_VALUES,
  FIELD_OF,
  ROWS_PER_PAGE,
  type CountriesPage,
  type CountriesView,
  type CountryChoice,
  type CountryErrors,
  type CountryRequest,
  type StaleBy,
} from '../domain/countries.ts';
import { addCountry, addRate, retireCountry } from '../services/countries.ts';

/** One page of a list that is whole in the browser; a page past the end is the last one. */
function usePage<Row>(all: Row[]) {
  const [asked, setAsked] = useState(0);
  const page = Math.min(asked, Math.max(0, Math.ceil(all.length / ROWS_PER_PAGE) - 1));
  return {
    page,
    total: all.length,
    rows: all.slice(page * ROWS_PER_PAGE, (page + 1) * ROWS_PER_PAGE),
    onPage: setAsked,
  };
}

/** Countries and VAT (AIV-P5-074): the list, then one form at a time, its preview, and Save. */
export function useCountriesController({
  rows,
  history,
  version,
  names,
  today,
  operator,
}: CountriesPage): CountriesView {
  const router = useRouter();
  const [step, setStep] = useState<CountriesView['step']>('list');
  const [choice, setChoice] = useState<CountryChoice>({ kind: 'add' });
  const [values, setValues] = useState(EMPTY_VALUES);
  const [errors, setErrors] = useState<CountryErrors>({});
  const [request, setRequest] = useState<CountryRequest | null>(null);
  const [done, setDone] = useState<CountriesView['done']>(null);
  const [failed, setFailed] = useState(false);
  const [staleBy, setStaleBy] = useState<StaleBy | null>(null);
  const [saving, run] = usePending();

  const current =
    choice.kind === 'add'
      ? null
      : (rows.find(({ countryKey, changeable }) => changeable && countryKey === choice.countryKey) ?? null);
  // Someone else retired the country while its form was open: there is nothing left to change.
  const gone = choice.kind !== 'add' && current === null;
  const name = current?.label ?? names[request?.countryKey ?? countryKeyOf(values.countryKey)] ?? null;
  const back = () => {
    setStep('form');
    setFailed(false);
    setStaleBy(null);
  };

  return {
    step: gone ? 'list' : step,
    countries: usePage(rows),
    history: usePage(history),
    done,
    choice,
    current,
    scheduled: rows.filter((r) => r.status === 'scheduled' && r.countryKey === current?.countryKey),
    name,
    values,
    errors,
    request,
    nextVersion: version + 1,
    today,
    operator,
    saving,
    failed,
    staleBy,
    onOpen: (next) => {
      setChoice(next);
      setValues(EMPTY_VALUES);
      setErrors({});
      setRequest(null);
      setDone(null);
      back();
    },
    onChange: (field, value) => {
      setValues((now) => ({ ...now, [field]: value }));
      setErrors((now) => ({ ...now, [field === 'treatment' ? 'rate' : field]: undefined }));
      setRequest(null);
    },
    onCancel: () => setStep('list'),
    onPreview: () => {
      const checked = checkCountry(choice, values, { names, taken: new Set(rows.map((r) => r.countryKey)), today });
      setErrors(checked.ok ? {} : checked.errors);
      if (!checked.ok) return;
      setRequest(checked.request);
      setFailed(false);
      setStep('preview');
    },
    onBack: back,
    onSave: () =>
      void run(async () => {
        if (!request) return;
        setFailed(false);
        const { countryKey, reason } = request;
        const result = await (
          choice.kind === 'retire'
            ? retireCountry({ expectedVersion: version, countryKey, reason })
            : (choice.kind === 'add' ? addCountry : addRate)({ expectedVersion: version, ...request })
        ).catch(() => null);
        if (!result) return setFailed(true);
        if (result.ok) {
          const status = choice.kind === 'retire' ? 'retired' : request.effectiveFrom > today ? 'scheduled' : 'active';
          setDone({ status, country: name ?? countryKey, version: version + 1, date: request.effectiveFrom });
          return setStep('list');
        }
        if (result.error === 'stale' && result.by) return setStaleBy(result.by);
        const field = FIELD_OF[result.error];
        if (!field) return setFailed(true);
        setErrors({ [field[0]]: field[1] });
        setStep('form');
      }),
    // What was typed stays, to be checked and previewed again against the list as it is now.
    onLoadLatest: () => {
      router.refresh();
      back();
    },
  };
}
