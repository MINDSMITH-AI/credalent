'use client';

import { useTranslations } from '@credalent/i18n/react';
import { buttonClassName, Card } from '@credalent/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { SubscriptionOverview } from '../domain/account.ts';

const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`);

/**
 * The "Account actions" card of artboard 2.2 (AWorkspace): what the workspace is on, then the actions. Deviations: the
 * card also states the plan, seats, renewal, pending change and trial end the actions change (the artboard lists plan and
 * members under "Account", which this page does not draw yet), and the day a subscription ends (AIV-P5-079, on no
 * artboard), and "Start a subscription" for a workspace without one (the form had no link to it); "Export workspace data" is AIV-P5-058 (#1368), and
 * Suspend stays in the page header (AIV-P2-037).
 */
export function AccountActions({
  workspaceId,
  subscription,
  trialEndsOn,
  children,
}: {
  workspaceId: string;
  subscription: SubscriptionOverview | null;
  trialEndsOn: string | null;
  children?: ReactNode;
}) {
  const t = useTranslations('ops.workspaces.account');
  const pending = subscription?.pending;
  return (
    <Card title={t('title')} level={2}>
      <div className="flex flex-col items-start gap-3">
        {subscription ? (
          <p className="text-body text-text tabular-nums">
            {/* An ended subscription has no renewal to name. */}
            {subscription.endsOn
              ? t('currentEnding', { plan: subscription.planName, seats: subscription.members })
              : t('current', {
                  plan: subscription.planName,
                  seats: subscription.members,
                  date: dayOf(subscription.renewsOn),
                })}
          </p>
        ) : (
          <>
            <p className="text-body text-text-2">{t('noSubscription')}</p>
            {/* The form opens with this workspace chosen: the link carries its opaque id only (AIV-P2-238). */}
            <Link href={`/ops/billing/new?workspace=${workspaceId}`} className={buttonClassName('secondary')}>
              {t('subscribe')}
            </Link>
          </>
        )}
        {pending && (
          <p className="text-body text-text">
            {t('pending', { plan: pending.planName, seats: pending.members, date: dayOf(pending.effectiveOn) })}
          </p>
        )}
        {subscription?.endsOn && (
          <p className="text-body text-text">{t('ends', { date: dayOf(subscription.endsOn) })}</p>
        )}
        {trialEndsOn && <p className="text-body text-text">{t('trialEnds', { date: dayOf(trialEndsOn) })}</p>}
        {children}
      </div>
    </Card>
  );
}
