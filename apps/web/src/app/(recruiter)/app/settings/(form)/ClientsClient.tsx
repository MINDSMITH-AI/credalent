'use client';

import { useTranslations } from '@credalent/i18n/react';
import { ClientsList } from '@/features/clients/components/ClientsList.tsx';
import type { ClientRow } from '@/features/clients/domain/clients.ts';
import { useClientsController } from '@/features/clients/hooks/useClientsController.ts';
import { SettingsSection } from '@/features/settings/components/SettingsSection.tsx';

export function ClientsClient({ rows }: { rows: ClientRow[] }) {
  const t = useTranslations('clients');
  return (
    <SettingsSection id="clients" title={t('title')} lead={t('intro')}>
      <ClientsList view={useClientsController(rows)} />
    </SettingsSection>
  );
}
