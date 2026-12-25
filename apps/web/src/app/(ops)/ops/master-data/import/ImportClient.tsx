'use client';

import { CatalogueImport } from '@/features/ops/components/CatalogueImport.tsx';
import { useCatalogueImportController } from '@/features/ops/hooks/useCatalogueImportController.ts';

/** Import and export, with its controller (ADR-003: the page composes, the hook holds the state). */
export function ImportClient({ version }: { version: number }) {
  return <CatalogueImport version={version} {...useCatalogueImportController()} />;
}
