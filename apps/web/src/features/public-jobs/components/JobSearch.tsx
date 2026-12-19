import { useTranslations } from '@credalent/i18n/react';
import { ArrowRightIcon, buttonClassName, Input, Label, ToolbarSearch } from '@credalent/ui';
import { useId } from 'react';
import { Search } from 'lucide-react';
import type { City, Family } from '../domain/jobs-list.ts';

export type JobSearchProps = {
  /** The words already searched; the input follows it when the page navigates without remounting. */
  q?: string;
  /** Kept across a new search; "all" sends nothing. */
  family?: Family | 'all';
  city?: City | 'all';
  className?: string;
  hero?: boolean;
};

/**
 * The one jobs search, on the candidate home and /jobs (AIV-P1-377): a plain GET form, so it works before any script
 * runs and the URL holds the query. The hero uses a compact integrated field with a screen-reader label and a visible search hint.
 */
export function JobSearch({ q = '', family = 'all', city = 'all', className = '', hero = false }: JobSearchProps) {
  const t = useTranslations('candidate.jobs');
  const id = useId();
  return (
    <search className={className}>
      <form action="/jobs" className={hero ? 'mk-search' : 'flex max-w-140 flex-wrap items-center gap-2'}>
        {hero && <Search size={20} aria-hidden />}
        {/* Keyed on the query: a client navigation (Clear filters, paging) keeps this input, so its value must follow q. */}
        {hero ? (
          <>
            <Label htmlFor={id} className="sr-only">
              {t('searchLabel')}
            </Label>
            <Input
              key={q}
              id={id}
              type="search"
              name="q"
              defaultValue={q}
              maxLength={100}
              placeholder={t('searchHint')}
              className="min-h-11 min-w-0 flex-[1_1_240px]"
            />
          </>
        ) : (
          <ToolbarSearch
            key={q}
            label={t('searchLabel')}
            name="q"
            defaultValue={q}
            maxLength={100}
            placeholder={t('searchHint')}
          />
        )}
        {family !== 'all' && <input type="hidden" name="family" value={family} />}
        {city !== 'all' && <input type="hidden" name="city" value={city} />}
        <button
          type="submit"
          className={`group ${buttonClassName(hero ? 'primary' : 'secondary', hero ? 'large' : 'touch')}`}
        >
          {t(hero ? 'find' : 'search')}
          <ArrowRightIcon className="size-4.5 flex-none transition-transform duration-motion ease-case group-hover:translate-x-1 rtl:group-hover:-translate-x-1 motion-reduce:transition-none rtl:-scale-x-100" />
        </button>
      </form>
    </search>
  );
}
