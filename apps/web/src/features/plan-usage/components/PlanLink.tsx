import { useTranslations } from '@credalent/i18n/react';
import type { Route } from 'next';
import Link from 'next/link';

/** Plan and usage, from an upgrade note or Settings; only for the member who may open it. */
export function PlanLink() {
  return (
    <Link
      href={'/app/settings/plan' as Route}
      className="inline-flex min-h-11 items-center text-body font-bold text-action-text underline underline-offset-2"
    >
      {useTranslations('planUsage')('see')}
    </Link>
  );
}
