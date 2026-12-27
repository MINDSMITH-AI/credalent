'use client';

// The heading, tabs and "Example numbers" note every business page shares (A-Biz*.dc.html). Deviations: the note says
// what is example data and offers "Real numbers only", where the artboards say the pages fill later; the page's own
// actions sit in the page, not the heading.
import { useTranslations } from '@credalent/i18n/react';
import { Card, PageHeader } from '@credalent/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { BUSINESS_PAGES, type BusinessPage } from '../domain/shown.ts';

export function BusinessFrame({
  page,
  tabs,
  real,
  examples,
  children,
}: {
  page: BusinessPage;
  tabs: BusinessPage[];
  /** Whether the example rows are left out. */
  real: boolean;
  /** Whether there are any example rows. */
  examples: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('ops.business');
  const href = (to: BusinessPage, onlyReal = real) => ({
    pathname: BUSINESS_PAGES[to],
    ...(onlyReal && { query: { real: '1' } }),
  });
  return (
    <>
      <PageHeader
        title={t(`tabs.${page}`)}
        // Only what a figure rests on or what the page changes (AIV-P1-764); no line saying what the page is.
        description={page === 'sales' || page === 'whatIf' ? t(`about.${page}`) : undefined}
      />
      <nav
        aria-label={t('title')}
        className="flex gap-1 border-b border-border max-md:overflow-x-auto max-md:scroll-fade-end md:flex-wrap print:hidden"
      >
        {tabs.map((id) => (
          <Link
            key={id}
            href={href(id)}
            aria-current={id === page ? 'page' : undefined}
            className={`-mb-px inline-flex min-h-11 flex-none items-center border-b-2 px-3 text-label font-bold ${
              id === page ? 'border-action text-text' : 'border-transparent text-text-2'
            }`}
          >
            {t(`tabs.${id}`)}
          </Link>
        ))}
      </nav>
      {examples && (
        <Card tone="info" contentClassName="flex flex-wrap items-center justify-between gap-3 text-body">
          <span>{real ? t('examples.off') : t('examples.on')}</span>
          <Link href={href(page, !real)} className="font-bold underline underline-offset-2 print:hidden">
            {real ? t('examples.show') : t('examples.hide')}
          </Link>
        </Card>
      )}
      {children}
    </>
  );
}
