'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Kpi } from '@credalent/ui';
import Link from 'next/link';
import { AI_SORTED_HREF, STATUS_TILES, statusHref, type DashboardView } from '../domain/dashboard.ts';

const link = 'text-text underline underline-offset-2';

/**
 * The console home's stat tiles (AIV-P2-051): workspaces by status, AI tokens today against budgets and the catalogue
 * version, each with its basis marker and a link to act. Platform counts only, never a name or candidate value; a
 * failed read shows its error in its own tile and the others still show. A figure the operator's role may not see
 * (undefined) has no tile (AIV-P2-199).
 * Deviations from operator-console.md Home: no "Needs an operator" rows and no approval-mode tile (not in the ticket);
 * a failed tile's "Try again" is a link to /ops,
 * not the States table's button: the page is a server render, so reloading it re-runs the reads with no client code.
 */
export function OpsDashboard({
  statuses,
  oldestWaitingDays,
  ai,
  catalogue,
  privacy,
  mayApprove,
}: DashboardView & {
  /** Whether the role may open the approvals page; without it the waiting tile leads to the workspaces list. */
  mayApprove: boolean;
}) {
  const t = useTranslations('ops');
  const basis = {
    basis: 'observed',
    basisLabel: t('home.observed'),
    notAvailableLabel: t('home.notAvailable'),
  } as const;
  const retry = (
    <Link href="/ops" className={link}>
      {t('home.retry')}
    </Link>
  );
  if (statuses === undefined && ai === undefined && catalogue === undefined && privacy === undefined) return null;
  return (
    <section aria-labelledby="ops-tiles" className="flex flex-col gap-3">
      <h2 id="ops-tiles" className="font-display text-section text-text">
        {t('home.tiles')}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {statuses !== undefined &&
          STATUS_TILES.map((status) => {
            const count = statuses?.find((s) => s.status === status)?.count ?? 0;
            return (
              <Kpi
                key={status}
                label={t(`workspaces.status.${status}`)}
                value={t('home.count', { count })}
                {...basis}
                {...(statuses === null && { error: t('home.workspacesError') })}
                detail={
                  status === 'pending_approval' &&
                  oldestWaitingDays !== null &&
                  t('home.oldest', { days: oldestWaitingDays })
                }
                action={
                  statuses === null ? (
                    retry
                  ) : (
                    <Link href={statusHref(status, mayApprove)} className={link}>
                      {t(`home.view.${status}`)}
                    </Link>
                  )
                }
              />
            );
          })}
        {ai !== undefined && (
          <Kpi
            label={t('home.ai.label')}
            value={ai && ai.tokens !== null ? t('home.count', { count: ai.tokens }) : null}
            {...basis}
            {...(ai === null && { error: t('home.ai.error') })}
            detail={ai && ai.tokens !== null && t('home.ai.budgets', { near: ai.nearBudget, at: ai.atBudget })}
            action={
              ai === null ? (
                retry
              ) : (
                <Link href={AI_SORTED_HREF} className={link}>
                  {t('home.ai.view')}
                </Link>
              )
            }
          />
        )}
        {privacy !== undefined && (
          <Kpi
            label={t('home.privacy.label')}
            value={privacy && t('home.count', { count: privacy.open })}
            {...basis}
            {...(privacy === null && { error: t('home.privacy.error') })}
            detail={privacy && t('home.privacy.overdue', { count: privacy.overdue })}
            action={
              privacy === null ? (
                retry
              ) : (
                <Link href="/ops/privacy" className={link}>
                  {t('home.privacy.view')}
                </Link>
              )
            }
          />
        )}
        {catalogue !== undefined && (
          <Kpi
            label={t('home.catalogue.label')}
            value={catalogue && t('home.count', { count: catalogue.version })}
            {...basis}
            {...(catalogue === null && { error: t('home.catalogue.error') })}
            detail={catalogue && t('home.catalogue.live', { version: catalogue.version })}
            action={
              catalogue === null ? (
                retry
              ) : (
                <Link href="/ops/master-data" className={link}>
                  {t('home.catalogue.view')}
                </Link>
              )
            }
          />
        )}
      </div>
    </section>
  );
}
