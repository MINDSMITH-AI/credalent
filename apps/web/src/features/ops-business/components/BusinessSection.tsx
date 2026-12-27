'use client';

// The headed card every part of My business uses, and its links.
import { Card, buttonClassName } from '@credalent/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { BUSINESS_PAGES, type BusinessPage } from '../domain/shown.ts';
import { Basis } from './SalesParts.tsx';

export const useHref = (real: boolean) => (page: BusinessPage) => ({
  pathname: BUSINESS_PAGES[page],
  ...(real && { query: { real: '1' } }),
});

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card as="section" level={2} title={title} contentClassName="flex flex-col gap-3">
      {children}
    </Card>
  );
}
export const Meta = ({ children }: { children?: ReactNode }) => (
  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-text-2">
    <Basis />
    {children}
  </p>
);
export const More = ({ href, children }: { href: ReturnType<ReturnType<typeof useHref>>; children: ReactNode }) => (
  <Link href={href} className={buttonClassName('ghost')}>
    {children}
  </Link>
);
