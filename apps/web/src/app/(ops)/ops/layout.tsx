import { defaultLocale, defaultTimeZone, getTranslations, intlConfig } from '@credalent/i18n';
import { operatorMay } from '@credalent/ops';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { readTheme } from '@/features/shell/services/request.ts';
import { sectionsFor } from '@/features/ops/domain/ops.ts';
import { billingScreens, platformOperator, supportOpenCount } from '@/server/operator';
import { ConsoleOpened } from './ConsoleOpened.tsx';
import { RootIntl } from '@/features/shell/components/RootIntl.tsx';
import { OpsShellClient } from './OpsShellClient.tsx';

// The console is never indexed; its pages add their title to "· Credalent operations" (AIV-P1-336).
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations(defaultLocale, defaultTimeZone);
  const robots = { index: false, follow: false };
  // A refusal here would leave the 403 page untitled; the layout and every page still enforce the policy themselves.
  if (
    !(await platformOperator('console.open').then(
      () => true,
      () => false,
    ))
  )
    return { title: t('pageTitles.noAccess'), robots };
  return {
    title: { template: t('pageTitles.opsTemplate'), default: t('ops.title') },
    robots,
  };
}

// The operator console (AIV-P2-035, ADR-012). The layout and every page await the policy: Next.js renders them in
// parallel, so the layout's check alone would not stop a page.
export default async function OpsLayout({ children }: { children: ReactNode }) {
  const operator = await platformOperator('console.open');
  // Operators have no workspace, so dates show in the platform's default time zone, stated beside them.
  const [intl, theme, supportOpen] = await Promise.all([
    intlConfig(defaultLocale, defaultTimeZone),
    readTheme(),
    supportOpenCount(),
  ]);
  return (
    <RootIntl {...intl}>
      <OpsShellClient
        // Who is acting, on every page: the operator's own name and email (AIV-P2-052).
        operator={{ name: operator.name, email: operator.email }}
        billing={billingScreens()}
        sections={sectionsFor(operator.role)}
        theme={theme}
        supportOpen={supportOpen}
        canSearch={operatorMay(operator.role, 'workspaces.view')}
      >
        <ConsoleOpened />
        {children}
      </OpsShellClient>
    </RootIntl>
  );
}
