'use client';

import { useTranslations } from '@credalent/i18n/react';
import { OutlookRow, useDisconnectController, type OutlookView } from '@/features/outlook';
import { connectOutlook, disconnectOutlook } from '@/features/outlook/services/connectOutlook.ts';
import { ApiKeysSection } from '@/features/settings/components/ApiKeysSection.tsx';
import { IntegrationsSection } from '@/features/settings/components/IntegrationsSection.tsx';
import { SettingsSection } from '@/features/settings/components/SettingsSection.tsx';
import type { ApiKeyRow } from '@/features/settings/domain/apiKeys.ts';
import { useApiKeysController } from '@/features/settings/hooks/useApiKeysController.ts';
import { useConnectorController } from '@/features/settings/hooks/useConnectorController.ts';

export function IntegrationsClient(props: {
  connectorEnabled: boolean;
  canEdit: boolean;
  workspace: string;
  /** Null for a member who may not see the keys (`api_key.view`). */
  apiKeys: ApiKeyRow[] | null;
  /** Why turning the connector on, or creating a key, is locked by the plan (AIV-P5-070); null when it is not. */
  connectorLocked?: string | null;
  keysLocked?: string | null;
  outlook: OutlookView;
}) {
  const t = useTranslations('integrations');
  const apiKeys = useApiKeysController();
  const outlook = useDisconnectController(disconnectOutlook);
  return (
    <SettingsSection id="integrations" title={t('title')}>
      <IntegrationsSection
        view={useConnectorController(props.connectorEnabled)}
        canEdit={props.canEdit}
        workspace={props.workspace}
        locked={props.connectorLocked ?? null}
      />
      <OutlookRow view={props.outlook} onConnect={connectOutlook} disconnect={outlook} />
      {props.apiKeys && (
        <ApiKeysSection view={apiKeys} rows={props.apiKeys} canEdit={props.canEdit} locked={props.keysLocked ?? null} />
      )}
    </SettingsSection>
  );
}
