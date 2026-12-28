'use client';

import { useTranslations } from '@credalent/i18n/react';
import { Chip, StatusBadge, type StatusBadgeStatus } from '@credalent/ui';
import { listedStatus, type ListedStatus } from '@credalent/workspaces';
import type { WorkspaceRow } from '../domain/workspaces.ts';

const badges: Record<ListedStatus, StatusBadgeStatus> = {
  active: 'supported',
  suspended: 'needsValidation',
  pending_approval: 'informational',
  rejected: 'contradiction',
  trial_ended: 'needsValidation',
};

/** The workspace's status with its icon and word, never colour alone (AGENTS.md 4); "Trial ended" among them. */
export function WorkspaceStatus({ workspace }: { workspace: Pick<WorkspaceRow, 'status' | 'trialEnded' | 'trial'> }) {
  const t = useTranslations('ops.workspaces');
  const status = listedStatus(workspace);
  // A running trial says how long is left (AIV-P5-056).
  return workspace.trial ? (
    <StatusBadge status="informational" label={t('trialLeft', { days: workspace.trial.daysLeft })} />
  ) : (
    <StatusBadge status={badges[status]} label={t(`status.${status}`)} />
  );
}

/** Marks a demo or test workspace that holds only synthetic people (AGENTS.md 1.1). */
export function SyntheticBadge({ className }: { className?: string }) {
  const t = useTranslations('ops.workspaces');
  return <Chip className={className}>{t('synthetic')}</Chip>;
}

/** The page header's tags for one workspace: its status, its type and, for demo data, "Synthetic". */
export function WorkspaceTags({
  workspace,
}: {
  workspace: Pick<WorkspaceRow, 'status' | 'type' | 'synthetic' | 'trialEnded'>;
}) {
  const t = useTranslations('ops.workspaces');
  return (
    <span className="flex flex-wrap items-center gap-2">
      <WorkspaceStatus workspace={workspace} />
      <span>{t(`type.${workspace.type}`)}</span>
      {workspace.synthetic && <SyntheticBadge />}
    </span>
  );
}
