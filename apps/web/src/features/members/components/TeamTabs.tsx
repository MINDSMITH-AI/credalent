'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { Route } from 'next';
import Link from 'next/link';

/**
 * "People" and "Roles" (R-Team and R-Roles artboards): two pages of one section, so links, with the current one marked.
 * Deviation: no "Groups" tab, which is AIV-P2-216.
 * shortcut: the same markup as the operator console's `TeamTabs` (features/ops/components/OperatorTeam.tsx), as
 * `@credalent/ui` has no link component of the router's; make one shared tabs-as-links there when a third section
 * needs them.
 */
export function TeamTabs({ current }: { current: 'people' | 'roles' }) {
  const t = useTranslations('members.team');
  const tab = (id: 'people' | 'roles', href: Route, label: string) => (
    <Link
      href={href}
      aria-current={current === id ? 'page' : undefined}
      className="-mb-px inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-label font-bold text-text-2 hover:text-text aria-[current=page]:border-brand aria-[current=page]:text-brand-text"
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label={t('tabsLabel')} className="flex gap-1 border-b border-border">
      {tab('people', '/app/settings/members', t('people'))}
      {tab('roles', '/app/settings/members/roles', t('rolesTab'))}
    </nav>
  );
}
