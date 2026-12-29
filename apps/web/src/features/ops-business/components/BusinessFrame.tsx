'use client';

// The heading and tabs every business page shares (A-Biz*.dc.html). The section's layout draws them, so they stay in place
// from page to page and while one loads (owner, 29 Dec 2026, AIV-P1-770). Deviations: no "Example numbers" note, as the
// pages show real rows only; the page's own actions sit in the page, not the heading.
import { useTranslations } from '@credalent/i18n/react';
import { PageHeader } from '@credalent/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { BUSINESS_PAGES, type BusinessPage } from '../domain/shown.ts';

export function BusinessFrame({ tabs, children }: { tabs: BusinessPage[]; children: ReactNode }) {
  const t = useTranslations('ops.business');
  const path = usePathname();
  const page = tabs.find((id) => BUSINESS_PAGES[id] === path) ?? 'home';
  return (
    <>
      <PageHeader
        title={t(`tabs.${page}`)}
        tabs={
          <nav
            aria-label={t('title')}
            className="flex gap-1 border-b border-border max-md:overflow-x-auto max-md:scroll-fade-end md:flex-wrap print:hidden"
          >
            {tabs.map((id) => (
              <Link
                key={id}
                href={BUSINESS_PAGES[id]}
                aria-current={id === page ? 'page' : undefined}
                className={`-mb-px inline-flex min-h-11 flex-none items-center border-b-2 px-3 text-label font-bold ${
                  id === page ? 'border-action text-text' : 'border-transparent text-text-2'
                }`}
              >
                {t(`tabs.${id}`)}
              </Link>
            ))}
          </nav>
        }
      />
      {/* Only what a figure rests on or what the page changes (AIV-P1-764), under the tabs so it never moves them. */}
      {(page === 'sales' || page === 'whatIf') && <p className="text-meta text-text-3">{t(`about.${page}`)}</p>}
      {children}
    </>
  );
}
