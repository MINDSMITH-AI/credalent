'use client';

import type { ComponentProps } from 'react';
import { DefinitionForm } from '@/features/workspace-library/components/DefinitionForm.tsx';
import { LibraryOverview } from '@/features/workspace-library/components/LibraryOverview.tsx';
import { TemplateForm } from '@/features/workspace-library/components/TemplateForm.tsx';
import type {
  DefinitionIdentity,
  DefinitionValues,
  PlatformValues,
} from '@/features/workspace-library/domain/definitionForm.ts';
import type { TemplateValues } from '@/features/workspace-library/domain/templateForm.ts';
import { useDefinitionFormController } from '@/features/workspace-library/hooks/useDefinitionFormController.ts';
import { usePolicyController } from '@/features/workspace-library/hooks/usePolicyController.ts';
import { useRemoveController } from '@/features/workspace-library/hooks/useRemoveController.ts';
import { useTemplateFormController } from '@/features/workspace-library/hooks/useTemplateFormController.ts';

// The library pages' controllers (ADR-003): each client component holds one controller and gives its view to the
// presentational component.

export function LibraryOverviewClient(props: Pick<ComponentProps<typeof LibraryOverview>, 'library' | 'canManage'>) {
  const remove = useRemoveController();
  const policy = usePolicyController(props.library.policy);
  return <LibraryOverview {...props} remove={remove} policy={policy} />;
}

export function DefinitionFormClient({
  identity,
  initial,
  platform,
  stored,
  backHref,
}: {
  identity: DefinitionIdentity;
  initial: DefinitionValues;
  platform: PlatformValues | null;
  stored: boolean;
  backHref: string;
}) {
  const form = useDefinitionFormController({ identity, initial, platform, backHref });
  return <DefinitionForm kind={identity.kind} mode={identity.mode} stored={stored} form={form} />;
}

export function TemplateFormClient({
  id,
  initial,
  backHref,
  ...options
}: { id: string | undefined; initial: TemplateValues; backHref: string } & Pick<
  ComponentProps<typeof TemplateForm>,
  'competencies' | 'skills'
>) {
  const form = useTemplateFormController({ id, initial, backHref });
  return <TemplateForm form={form} {...options} />;
}
