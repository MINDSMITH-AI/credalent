import { useTranslations } from '@credalent/i18n/react';
import { Pager as SharedPager } from '@credalent/ui';

/** The shared pager in the `people.all` words, for both Candidates views. */
export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  const t = useTranslations('people.all');
  return (
    <SharedPager
      page={page}
      pages={pages}
      onPage={onPage}
      label={t('pageLabel')}
      previousLabel={t('previous')}
      nextLabel={t('next')}
      status={t('range', { page: page + 1, pages })}
    />
  );
}
