'use client';

import { useTranslations } from '@credalent/i18n/react';
import { IntegrationsSection } from '@/features/settings/components/IntegrationsSection.tsx';
import { SettingsSection } from '@/features/settings/components/SettingsSection.tsx';
import { useConnectorController } from '@/features/settings/hooks/useConnectorController.ts';

export function IntegrationsClient(props: { connectorEnabled: boolean; canEdit: boolean; workspace: string }) {
  const t = useTranslations('integrations');
  return (
    <SettingsSection id="integrations" title={t('title')} lead={t('intro')}>
      <IntegrationsSection
        view={useConnectorController(props.connectorEnabled)}
        canEdit={props.canEdit}
        workspace={props.workspace}
      />
    </SettingsSection>
  );
}
