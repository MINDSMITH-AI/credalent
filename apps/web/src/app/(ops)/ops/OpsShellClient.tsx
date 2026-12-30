'use client';

import { useTranslations } from '@credalent/i18n/react';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { ConsoleSearch } from '@/features/ops/components/ConsoleSearch.tsx';
import { OperatorBell } from '@/features/ops/components/OperatorBell.tsx';
import { opsNavIcons } from '@/features/ops/components/opsNavIcons.tsx';
import {
  activeOpsSection,
  type BillingSection,
  type OpsSection,
  isBillingSection,
  OPS_NAV_GROUPS,
  OPS_PAGES,
} from '@/features/ops/domain/ops.ts';
import { useConsoleSearchController } from '@/features/ops/hooks/useConsoleSearchController.ts';
import { useOperatorBell } from '@/features/ops/hooks/useOperatorBell.ts';
import { AppShell } from '@/features/shell/components/AppShell.tsx';
import { ArrivalToast } from '@/features/polling/components/ArrivalToast.tsx';
import { initials } from '@credalent/ui/initials';
import type { ThemeChoice } from '@/features/shell/domain/shell.ts';
import { useShellController } from '@/features/shell/hooks/useShellController.ts';
import { signOut } from '@/features/sign-in/services/signOut.ts';

// The console is the recruiter shell's frame with the operator's own navigation (AIV-P1-335): the current section comes
// from the path and the theme switch shares the recruiter app's cookie.
export function OpsShellClient({
  operator,
  billing,
  sections: allowed,
  theme,
  supportOpen,
  canSearch,
  children,
}: {
  operator: { name: string; email: string };
  /** Whether the billing screens exist here: false while the pilot runs, and then they are not linked. */
  billing: boolean;
  /** The sections this operator's role may open (AIV-P2-199); the others are not linked. */
  sections: readonly (OpsSection | BillingSection)[];
  theme: ThemeChoice;
  /** Open support requests, beside "Support"; null when they could not be read, which shows no count. */
  supportOpen: number | null;
  /** The role may find something with the top bar's search (AIV-P5-063); else there is no box. */
  canSearch: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('ops');
  const controller = useShellController(theme);
  const bell = useOperatorBell();
  const search = useConsoleSearchController();
  const activeId = activeOpsSection(usePathname());
  const item = (id: OpsSection | BillingSection | 'home') => ({
    id,
    href: OPS_PAGES[id],
    label: t(id === 'home' ? 'nav.overview' : `nav.${id}`),
    icon: opsNavIcons[id],
    ...(id === 'support' && { count: supportOpen ?? undefined }),
    ...(id === 'approvals' && { count: bell.count?.approvals ?? undefined }),
  });
  const shown = (id: (typeof OPS_NAV_GROUPS)[number]['items'][number]) =>
    id === 'home' || (allowed.includes(id) && (billing || !isBillingSection(id)));
  return (
    <>
      <AppShell
        {...controller}
        activeId={undefined}
        screens={[]}
        counts={{}}
        workspaces={null}
        search={canSearch ? <ConsoleSearch view={search} onChoose={controller.onCloseNav} /> : null}
        bell={<OperatorBell view={bell} />}
        signOutAction={signOut}
        operator={{
          home: '/ops',
          title: t('nav.label'),
          navLabel: t('nav.label'),
          activeId,
          // A group with no page this operator may open is left out, heading included.
          groups: OPS_NAV_GROUPS.map((group) => ({
            id: group.id,
            label: t(`nav.groups.${group.id}`),
            items: group.items.filter(shown).map(item),
          })).filter((group) => group.items.length > 0),
          // Who is acting, on every page: the operator's own name and email (AIV-P2-052).
          who: { ...operator, initials: initials(operator.name) || '·' },
        }}
      >
        {children}
      </AppShell>
      <ArrivalToast count={bell.arrived} onSeen={bell.onSeen} onView={() => bell.onOpenChange(true)} />
    </>
  );
}
