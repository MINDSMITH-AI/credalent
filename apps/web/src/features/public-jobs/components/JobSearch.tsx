import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Input, Label } from '@credalent/ui';
import { useId, type CSSProperties } from 'react';
import type { City, Family } from '../domain/jobs-list.ts';

export type JobSearchProps = {
  /** The words already searched; the input follows it when the page navigates without remounting. */
  q?: string;
  /** Kept across a new search; "all" sends nothing. */
  family?: Family | 'all';
  city?: City | 'all';
  className?: string;
  style?: CSSProperties;
};

/**
 * The one jobs search, on the candidate home and /jobs (AIV-P1-377): a plain GET form, so it works before any script
 * runs and the URL holds the query. A visible label, the same input and the same "Search" button with its arrow.
 */
export function JobSearch({ q = '', family = 'all', city = 'all', className = '', style }: JobSearchProps) {
  const t = useTranslations('candidate.jobs');
  const id = useId();
  return (
    <search className={className} style={style}>
      <form action="/jobs" className="flex max-w-140 flex-wrap items-end gap-3">
        <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1.5">
          <Label htmlFor={id}>{t('searchLabel')}</Label>
          {/* Keyed on the query: a client navigation (Clear filters, paging) keeps this input, so its value must follow q. */}
          <Input
            key={q}
            id={id}
            type="search"
            name="q"
            defaultValue={q}
            maxLength={100}
            placeholder={t('searchHint')}
            className="min-h-11"
          />
        </div>
        {family !== 'all' && <input type="hidden" name="family" value={family} />}
        {city !== 'all' && <input type="hidden" name="city" value={city} />}
        <button type="submit" className={`group ${buttonClassName('primary', 'touch')}`}>
          {t('search')}
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-4.5 flex-none transition-transform duration-motion ease-case group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 motion-reduce:transition-none rtl:-scale-x-100"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
      </form>
    </search>
  );
}
