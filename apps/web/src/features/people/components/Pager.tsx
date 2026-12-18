import { useTranslations } from '@credalent/i18n/react';
import { Button } from '@credalent/ui';

/** Previous, "Page N of M" and Next: the one pager of both Candidates views, so it reads the `people.all` words. */
export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  const t = useTranslations('people.all');
  return (
    <nav aria-label={t('pageLabel')} className="ms-auto flex flex-wrap items-center gap-2">
      <Button variant="secondary" disabled={page === 0} onClick={() => onPage(page - 1)}>
        {t('previous')}
      </Button>
      <span aria-live="polite">{t('range', { page: page + 1, pages })}</span>
      <Button variant="secondary" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>
        {t('next')}
      </Button>
    </nav>
  );
}
