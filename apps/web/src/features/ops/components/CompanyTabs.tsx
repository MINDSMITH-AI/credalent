'use client';

import { PageTabs } from '@credalent/ui';
import type { Route } from 'next';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** A company page's tabs (AIV-P2-245): only those the operator's role may open are given. */
export function CompanyTabs({ label, tabs }: { label: string; tabs: { href: string; label: string }[] }) {
  return (
    <PageTabs
      label={label}
      tabs={tabs}
      current={usePathname()}
      // Not fetched ahead: a tab is read, and its view recorded, only when it is opened.
      renderLink={(href, props) => <Link href={href as Route} prefetch={false} {...props} />}
    />
  );
}
