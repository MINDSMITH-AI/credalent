'use client';

import { useTranslations } from '@credalent/i18n/react';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { opsNavIcons } from '@/features/ops/components/opsNavIcons.tsx';
import {
  activeOpsSection,
  type BillingSection,
  type OpsSection,
  BILLING_SECTION_PAGES,
  BILLING_SECTIONS,
  OPS_SECTION_PAGES,
  OPS_SECTIONS,
} from '@/features/ops/domain/ops.ts';
import { AppShell } from '@/features/shell/components/AppShell.tsx';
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
  children: ReactNode;
}) {
  const t = useTranslations('ops');
  const controller = useShellController(theme);
  const activeId = activeOpsSection(usePathname());
  const sections = OPS_SECTIONS.filter((id) => allowed.includes(id)).map((id) => ({
    id,
    href: OPS_SECTION_PAGES[id],
    label: t(`nav.${id}`),
    icon: opsNavIcons[id],
    ...(id === 'support' && { count: supportOpen ?? undefined }),
  }));
  return (
    <AppShell
      {...controller}
      activeId={undefined}
      screens={[]}
      counts={{}}
      workspaces={null}
      search={null}
      signOutAction={signOut}
      operator={{
        home: '/ops',
        title: t('nav.label'),
        navLabel: t('nav.label'),
        activeId,
        items: [
          { id: 'home', href: '/ops', label: t('nav.overview'), icon: opsNavIcons.home },
          // The artboard's order: the billing screens follow Workspaces.
          ...sections.filter(({ id }) => id === 'workspaces'),
          ...(billing ? BILLING_SECTIONS : [])
            .filter((id) => allowed.includes(id))
            .map((id) => ({
              id,
              href: BILLING_SECTION_PAGES[id],
              label: t(`nav.${id}`),
              icon: opsNavIcons[id],
            })),
          ...sections.filter(({ id }) => id !== 'workspaces'),
        ],
        // Who is acting, on every page: the operator's own name and email (AIV-P2-052).
        who: { ...operator, initials: initials(operator.name) || '·' },
        notice: t('metadataOnly'),
      }}
    >
      {children}
    </AppShell>
  );
}
