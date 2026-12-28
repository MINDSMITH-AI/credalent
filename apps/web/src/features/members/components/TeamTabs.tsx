'use client';

import { useTranslations } from '@credalent/i18n/react';
import type { Route } from 'next';
import Link from 'next/link';

const TABS = [
  { id: 'people', href: '/app/settings/members', label: 'team.people' },
  { id: 'groups', href: '/app/settings/groups', label: 'groups.tab' },
  { id: 'roles', href: '/app/settings/members/roles', label: 'team.rolesTab' },
] as const;
export type TeamTab = (typeof TABS)[number]['id'];

/**
 * "People", "Groups" and "Roles" (R-Team, R-Groups and R-Roles artboards): three pages of one section, so links, with
 * the current one marked. A group's leader has no team list, so no "People".
 * shortcut: the same markup as the operator console's `TeamTabs` (features/ops/components/OperatorTeam.tsx), as
 * `@credalent/ui` has no link component of the router's; make one shared tabs-as-links there when another section
 * needs them.
 */
export function TeamTabs({ current, manages }: { current: TeamTab; manages: boolean }) {
  const t = useTranslations('members');
  return (
    <nav aria-label={t('team.tabsLabel')} className="flex gap-1 border-b border-border">
      {TABS.filter(({ id }) => manages || id !== 'people').map(({ id, href, label }) => (
        <Link
          key={id}
          href={href as Route}
          aria-current={current === id ? 'page' : undefined}
          className="-mb-px inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-label font-bold text-text-2 hover:text-text aria-[current=page]:border-brand aria-[current=page]:text-brand-text"
        >
          {t(label)}
        </Link>
      ))}
    </nav>
  );
}
