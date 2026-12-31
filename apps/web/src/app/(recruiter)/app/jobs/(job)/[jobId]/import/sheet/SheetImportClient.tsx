'use client';

import { SheetImport, useSheetImportController } from '@/features/sheet-import';
import type { SheetImportView } from '@/features/sheet-import/domain/sheetImport.ts';

export function SheetImportClient(props: { jobId: string; jobTitle: string; view: SheetImportView | null }) {
  const controller = useSheetImportController(props.jobId, props.view);
  return <SheetImport {...controller} jobTitle={props.jobTitle} />;
}
